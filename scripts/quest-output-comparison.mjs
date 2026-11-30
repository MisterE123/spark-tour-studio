// Stationary headset, one live WebGPU session. Compare output work while
// retaining the same projected scene, pose, sorting policy and eye size.
import fs from 'node:fs/promises';
import path from 'node:path';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {installQuestPoseProbe} from './quest-pose-probe.mjs';

const [port,origin]=process.argv.slice(2);
const helper=await build({entryPoints:['src/rendering/radix/xr-frame-output.ts'],bundle:true,format:'iife',globalName:'questFrameOutputTest',write:false});
const browser=await chromium.connectOverCDP('http://127.0.0.1:'+port);
try{
 const page=browser.contexts().flatMap(context=>context.pages()).find(p=>new URL(p.url()).origin===origin);
 if(!page)throw Error('No matching tour');
 await page.evaluate(helper.outputFiles[0].text+';globalThis.questFrameOutputTest=questFrameOutputTest');
 await page.evaluate('globalThis.questBenchPose=('+installQuestPoseProbe.toString()+')(tourRuntime,1800);void 0');
 const result=await page.evaluate(async()=>{
  const r=window.tourRuntime,renderer=r.renderer,xr=renderer.xr,session=xr.getSession();
  if(session?.visibilityState!=='visible'||r.backend.stats.backend!=='webgpu'||!r.ready)throw Error('Requires a ready visible WebGPU XR scene');
  const original=r.frame,normal=r.backend.renderFrame,renderOutput=renderer._renderOutput;
  const rows=[];let outputs=0;
  renderer._renderOutput=function(...args){outputs++;return renderOutput.apply(this,args);};
  try{
   for(const combined of [false,true,true,false]){
    if(normal)r.backend.renderFrame=combined?normal:draw=>draw();
    else r.frame=combined?function(...args){return questFrameOutputTest.renderRadixXRFrame(renderer,()=>original.apply(this,args));}:original;
    await new Promise(resolve=>setTimeout(resolve,1200));
    const start=performance.now();outputs=0;
    await new Promise(resolve=>setTimeout(resolve,6000));
    const end=performance.now(),count=outputs;
    const frames=questBenchPose.snapshot().frames.filter(f=>f.timeMs>=start&&f.timeMs<=end);
    if(session.visibilityState!=='visible'||!frames.length)throw Error('Lost immersive frames');
    rows.push({combined,startEpoch:performance.timeOrigin+start,endEpoch:performance.timeOrigin+end,frames,outputs:count,
     shown:r.backend.stats.shown,eyeWidths:xr.getCamera().cameras.map(c=>c.viewport.z)});
   }
   return rows;
  }finally{renderer._renderOutput=renderOutput;r.frame=original;if(normal)r.backend.renderFrame=normal;}
 });
 const file=path.resolve('test-output','quest-output-'+Date.now()+'.json');
 await fs.writeFile(file,JSON.stringify(result));
 console.log(file,result.map(r=>({combined:r.combined,fps:Math.round(1000*r.frames.length/(r.endEpoch-r.startEpoch)),outputs:r.outputs,shown:r.shown,widths:r.eyeWidths})));
}finally{
 for(const p of browser.contexts().flatMap(c=>c.pages()).filter(p=>new URL(p.url()).origin===origin))await p.evaluate(()=>{window.questBenchPose?.uninstall();delete window.questBenchPose;delete window.questFrameOutputTest;}).catch(()=>{});
 await browser.close();
}
