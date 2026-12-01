// Attach to a visible, stationary Hungars Aerial XR session. The alternate
// local test asset must include the original fine levels and a coarser one.
// Changes live only in this diagnostic page; restore the authored scene on exit.
import fs from 'node:fs/promises';
import path from 'node:path';
import {chromium} from 'playwright';
import {installQuestPoseProbe} from './quest-pose-probe.mjs';

const [port,origin,asset,firstText,secondText]=process.argv.slice(2);
const first=Number(firstText),second=Number(secondText);
const refreshTrial=process.argv.includes('--refresh');
const nativeTiers=process.argv.includes('--native-tiers');
if(nativeTiers&&refreshTrial)throw Error('Run refresh and native tier comparisons separately');
if(!Number.isInteger(first)||!Number.isInteger(second)||first<0||second<=first||second>31)throw Error('Expected two ordered LoD levels in the supported range 0–31');
const browser=await chromium.connectOverCDP('http://127.0.0.1:'+port);
const output=path.resolve('test-output','quest-geometry-'+Date.now());
await fs.mkdir(output);
let page;
try{
 page=browser.contexts().flatMap(c=>c.pages()).find(p=>new URL(p.url()).origin===origin);
 if(!page)throw Error('Tour tab missing');
 await page.evaluate(async({asset,first})=>{
  const r=window.tourRuntime,session=r.renderer.xr.getSession();
  if(session?.visibilityState!=='visible'||r.active?.name!=='Hungars Aerial')throw Error('Open Hungars Aerial in immersive VR');
  window.questGeometryOriginal={source:r.active.source,settings:r.performanceBase,scene:r.active,session,refresh:session.frameRate};
  r.active.source=asset;
  const settings=r.performanceBase;
  r.applyPerformance({...settings,adaptiveDetail:false,radix:{...settings.radix,lodRangeMin:first,lodRangeMax:first}});
  await r.selectScene(r.active.id);
 },{asset,first});
 await page.evaluate('window.questGeometryPose=('+installQuestPoseProbe.toString()+')(tourRuntime,1800);void 0');
 const levels=Array.from({length:second-first+1},(_,index)=>first+index);
 const phases=nativeTiers?[...levels,...levels.slice(0,-1).reverse()].map(level=>[level,1]):
  refreshTrial?[[second,.25,90],[second,.25,72],[second,.25,90]]:[[first,.25],[second,.25],[second,.5],[first,.5],[first,.25],[second,.25]];
 for(const [level,scale,refresh] of phases){
  const result=await page.evaluate(async({level,scale,refresh})=>{
   const r=tourRuntime,session=questGeometryOriginal.session;
   if(refresh&&session.frameRate!==refresh)await session.updateTargetFrameRate(refresh);
   const settings=questGeometryOriginal.settings;
   r.applyPerformance({...settings,adaptiveDetail:false,radix:{...settings.radix,lodRangeMin:level,lodRangeMax:level}});
   if(scale!==1)r.backend.xrViewport.setScale(scale);
   const limit=performance.now()+45000;
   let settled=0,lastShown=-1;
   while(performance.now()<limit){
    await new Promise(resolve=>setTimeout(resolve,250));
    const s=r.backend.stats;
    if(r.ready&&s.shown>0&&s.loading===0&&s.shown===lastShown&&s.shown===s.selected){if(++settled>=5)break;}else settled=0;
    lastShown=s.shown;
   }
   if(settled<5)throw Error('The requested detail level did not settle: '+JSON.stringify(r.backend.stats));
   const start=performance.now();
   await new Promise(resolve=>setTimeout(resolve,6500));
   const end=performance.now(),frames=questGeometryPose.snapshot().frames.filter(f=>f.timeMs>=start&&f.timeMs<=end);
   if(r.renderer.xr.getSession()!==session||session.visibilityState!=='visible'||frames.length<5)throw Error('Lost visible stereo frames');
   return {level,scale,startEpoch:start+performance.timeOrigin,endEpoch:end+performance.timeOrigin,frames,
    selected:r.backend.stats.selected,shown:r.backend.stats.shown,visible:r.backend.stats.visible,loading:r.backend.stats.loading,mode:r.mode,
    refresh:session.frameRate,widths:r.renderer.xr.getCamera().cameras.map(c=>c.viewport.z)};
  },{level,scale,refresh});
  await fs.appendFile(path.join(output,'phases.ndjson'),JSON.stringify(result)+'\n');
  if(nativeTiers&&result.frames.some(frame=>frame.eyes.length!==2||frame.eyes.some(eye=>eye.viewport?.[0]!==1680||eye.viewport?.[1]!==1760)))throw Error('Expected native 1680 × 1760 stereo frames throughout the geometry comparison');
  console.log(output,{level,scale,fps:Math.round(result.frames.length*1000/(result.endEpoch-result.startEpoch)),shown:result.shown,widths:result.widths});
 }
}finally{
 try{await page?.evaluate(async()=>{
  window.questGeometryPose?.uninstall();delete window.questGeometryPose;
  const snapshot=window.questGeometryOriginal;if(!snapshot)return;
  delete window.questGeometryOriginal;
  snapshot.scene.source=snapshot.source;
  const r=window.tourRuntime;
  if(r.renderer.xr.getSession()===snapshot.session&&snapshot.refresh&&snapshot.refresh!==snapshot.session.frameRate)await snapshot.session.updateTargetFrameRate(snapshot.refresh);
  r.applyPerformance(snapshot.settings);
  if(r.active===snapshot.scene)await r.selectScene(r.active.id);
 });}finally{await browser.close();}
}
