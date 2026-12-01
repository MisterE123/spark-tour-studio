// USB debugging only. Starts the real visitor flow; no casting or screen recording.
// node scripts/quest-repro-check.mjs PORT ORIGIN SECONDS [--image] [--desk-flight] [--full-eyes] [--entry-stages] [--entry-gpu]
import fs from 'node:fs/promises';
import path from 'node:path';
import {chromium} from 'playwright';
import {installQuestPoseProbe} from './quest-pose-probe.mjs';
import {installRadixXREntryProbe} from './radix-xr-entry-probe.mjs';
import {findPreMotionReturns,findRecentMotionReturns} from './quest-pre-motion.mjs';

const [port, origin, rawSeconds] = process.argv.slice(2);
const seconds = Number(rawSeconds);
if (!/^\d+$/.test(port) || !origin || !Number.isInteger(seconds) || seconds < 1 || seconds > 1200)
 throw Error('Expected forwarded CDP port, tour origin and duration (1–1200 seconds)');
const burst = process.argv.includes('--burst'), image = !burst && process.argv.includes('--image'), flight = process.argv.includes('--desk-flight');
const deskTurn=flight&&process.argv.includes('--desk-turn');
const fullEyes=process.argv.includes('--full-eyes');
const entryGpu=process.argv.includes('--entry-gpu'),entryStages=entryGpu||process.argv.includes('--entry-stages');
const recover=process.argv.find(arg=>arg.startsWith('--recover='))?.slice(10);
if(recover&&!/^quest-repro-\d+$/.test(recover))throw Error('Expected a printed quest-repro directory name');
const dir = path.resolve('test-output',recover??('quest-repro-'+Date.now()));
async function saveBurst(capture){
 await fs.writeFile(path.join(dir,'burst.json'),JSON.stringify(capture));
 await fs.writeFile(path.join(dir,'pre-motion.json'),JSON.stringify(findPreMotionReturns(capture)));
 await fs.writeFile(path.join(dir,'recent-returns.json'),JSON.stringify(findRecentMotionReturns(capture)));
}
async function recoverFromUsb(page){
 const tail=await page.evaluate(async id=>{
  if(window.__questCaptureId!==id||!window.__questBurst)throw Error('No matching pending capture on this page');
  const tail={timeOrigin:performance.timeOrigin,at:Date.now(),pose:window.__questPoseProbe.snapshot(),burst:await window.__questBurst.finish(),entryStages:await window.__questEntryProbe?.finish()};
  window.__questBurst.uninstall();window.__questPoseProbe.uninstall();return tail;
 },recover);
 await saveBurst(tail.burst);delete tail.burst;
 if(tail.entryStages){await fs.writeFile(path.join(dir,'entry-stages.json'),JSON.stringify(tail.entryStages,null,2));delete tail.entryStages;}
 await fs.writeFile(path.join(dir,'recovered-tail.json'),JSON.stringify(tail));
}
if(recover)await fs.access(dir);else await fs.mkdir(dir,{recursive:true});
const browser = await chromium.connectOverCDP('http://127.0.0.1:'+port);
let page;
try {
 const pages=browser.contexts().flatMap(c=>c.pages());
 const option = name => process.argv.find(arg=>arg.startsWith(name+'='))?.slice(name.length+1);
 const from=option('--from'),relay=option('--relay');
 page = pages.find(p=>new URL(p.url()).origin===origin) ?? pages.find(p=>new URL(p.url()).origin===from);
 if (!page) throw Error('Tour tab not found');
 if(recover){await recoverFromUsb(page);}else{
 // A normal visitor refreshes in the browser, then enters VR again. Finish
 // the previous bench session explicitly before replacing its document.
 await page.evaluate(async()=>{const r=window.tourRuntime;if(r?.renderer.xr.isPresenting)await r.exitXR();});
 if(relay){
  if(new URL(relay).hostname!=='127.0.0.1')throw Error('USB relay requires a loopback tour server');
  // Keep the tested tour origin and permissions when the desk headset has
  // no Wi-Fi route. This mode is for rendering checks, not network timings.
  await page.route(url=>url.origin===origin,async route=>{
   try{
    const u=new URL(route.request().url()),range=route.request().headers().range;
    const res=await fetch(relay+u.pathname+u.search,{headers:range?{range}:{}});
    const headers=Object.fromEntries(res.headers);
    delete headers['content-encoding'];delete headers['content-length'];delete headers['transfer-encoding'];
    await route.fulfill({status:res.status,headers,body:Buffer.from(await res.arrayBuffer())});
   }catch{await route.abort().catch(()=>{});}
  });
 }
 const url=new URL('/?diagnostics=1',origin), backend=option('--backend');
 if(backend){
  if(!['webgpu','webgpu-gl'].includes(backend))throw Error('Invalid diagnostic backend');
  url.searchParams.set('radixBackend',backend);
 }
 if(page.url()===url.href)await page.reload({waitUntil:'domcontentloaded'});
 else await page.goto(url.href,{waitUntil:'domcontentloaded'});
 const enter=page.getByRole('button',{name:'Enter tour',exact:true});
 await enter.waitFor({state:'attached',timeout:60000});
 // An unworn but awake headset can throttle desktop-page animation frames.
 // A DOM click on the enabled visitor button avoids waiting for consecutive
 // 2D frames; immersive state and both eyes are checked below.
 await page.waitForFunction(button=>button.isConnected&&!button.disabled,await enter.elementHandle(),{polling:150,timeout:60000});
 if(fullEyes)await page.locator('.title-screen select').selectOption({label:'Hungars Aerial'},{force:true});
 await enter.evaluate(button=>button.click());
 await page.waitForFunction(()=>window.tourRuntime?.ready,null,{timeout:60000});
 await page.evaluate(async()=>{
  const r=window.tourRuntime,scene=r.project.scenes.find(s=>s.name==='Hungars Aerial');
  if(!scene)throw Error('Missing Hungars Aerial');
  if(r.active.id!==scene.id)await r.selectScene(scene.id);
  if(r.mode!=='jumps')await r.setMode('jumps');
 });
 if(deskTurn)await page.evaluate(()=>{
  const r=window.tourRuntime,frame=r.frame;let prior,start;
  r.frame=function(time,xr){
   if(xr&&Number.isFinite(time)){
    start??=time;
    const t=(time-start)/1000;
    if(prior!==undefined&&t>=8&&t<=30&&r.mode==='fly'&&r.renderer.xr.getSession()?.visibilityState==='visible'){
     r.turnXR(Math.min(time-prior,100)*Math.PI/180*.025*(t<19?1:-1));
    }
    prior=time;
   }
   return frame.apply(this,arguments);
  };
  window.questUndoDeskTurn=()=>{r.frame=frame;};
 });
 await page.evaluate('window.__questPoseProbe=('+installQuestPoseProbe.toString()+')(window.tourRuntime,600,'+fullEyes+');void 0');
 if(entryStages)await page.evaluate('window.__questEntryProbe=('+installRadixXREntryProbe.toString()+')(window.tourRuntime,{gpuTimestamps:'+entryGpu+'});void 0');
 if (image) {
  const {installQuestImageWitness} = await import('./quest-image-witness.mjs');
  const sampling = process.argv.includes('--all-images') ? {everyFrames:1,capacity:240} : {everyFrames:12,capacity:120};
  await page.evaluate('window.__questImageProbe=('+installQuestImageWitness.toString()+')(window.tourRuntime,window.__questPoseProbe,'+JSON.stringify(sampling)+');void 0');
 }
 if (burst){
  const {installQuestImageBurst}=await import('./quest-image-burst.mjs');
  await page.evaluate('window.__questBurst=('+installQuestImageBurst.toString()+')(window.tourRuntime,window.__questPoseProbe,{frames:1200});void 0');
  await page.evaluate(()=>window.__questBurst.ready);
  await page.evaluate(id=>{window.__questCaptureId=id;},path.basename(dir));
 }
 if(image||burst){
  await page.evaluate(burst=>{
   const binding=XRGPUBinding.prototype,create=binding.createProjectionLayer;
   binding.createProjectionLayer=function(init){
    try{return create.call(this,{...init,textureUsage:(init.textureUsage??GPUTextureUsage.RENDER_ATTACHMENT)|(burst?GPUTextureUsage.TEXTURE_BINDING:GPUTextureUsage.COPY_SRC)});}
    finally{binding.createProjectionLayer=create;}
   };
  },burst);
 }
 await page.evaluate(()=>{void window.tourRuntime.enterXR();});
 await page.waitForFunction(()=>window.tourRuntime.renderer.xr.getSession()?.visibilityState==='visible' &&
  window.__questPoseProbe.latest()?.eyes.length===2,null,{timeout:45000,polling:150});
 console.log('Verified Hungars Aerial, Viewpoints, visible immersive stereo. Evidence:',dir);
 const end=Date.now()+seconds*1000,start=Date.now();
 let last=-Infinity, lastImage=0;
 while(Date.now()<end){
  if(await fs.access(path.join(dir,'stop')).then(()=>true,()=>false))break;
  const elapsed=(Date.now()-start)/1000;
  const sample=await page.evaluate(async ({last,lastImage,elapsed,flight})=>{
   const r=window.tourRuntime,xr=r.renderer.xr;
   // Move through the app's normal locomotion path only for unattended bench runs.
   if(flight && elapsed>=8 && elapsed<30 && xr.getSession()?.visibilityState==='visible'){
    if(r.mode==='jumps')await r.setMode('fly');
    r.setTouch(.25,-1);
   } else if(flight){r.setTouch(0,0);}
   const texture=xr._xrRenderTarget && r.renderer.backend.get(xr._xrRenderTarget.texture).texture;
   const stats=r.getRenderStats(),sortFailure=r.backend.node.view?.sortFailure;
   return {at:Date.now(), backend:r.backend.stats.backend,visibility:xr.getSession()?.visibilityState,mode:r.mode,scene:r.active?.name,
    position:r.rig.position.toArray(),rotation:r.rig.quaternion.toArray(),selected:stats.selected,shown:stats.shown,
    selectedBudget:r.backend.settings.selectedSplatBudget,coarseCoverageSplats:stats.coarseCoverageSplats,guardedCoverageSplats:stats.guardedCoverageSplats,
    sortMode:r.backend.node.sortMode,sortFailure:sortFailure?{attempts:sortFailure.attempts,message:String(sortFailure.error),retryAt:sortFailure.retryAt}:null,
    refresh:xr.getSession()?.frameRate,adaptiveScale:r.adaptiveDetail.scale,reducedRefresh:r.adaptiveRefresh?.reduced,
    loading:stats.loading,frameMs:r.frameMs,textureUsage:texture?.usage,eyeWidths:xr.getCamera().cameras.map(c=>c.viewport.z),
    images:window.__questImageProbe?.snapshot().rows.filter(i=>i.frame>lastImage && i.status!=='pending'),
    burst:window.__questBurst?.progress(),frames:window.__questPoseProbe.snapshot().frames.filter(f=>f.timeMs>last)};
  },{last,lastImage,elapsed,flight});
  if(sample.frames.length)last=sample.frames.at(-1).timeMs;
  if(sample.images?.length)lastImage=sample.images.at(-1).frame;
  await fs.appendFile(path.join(dir,'frames.ndjson'),JSON.stringify(sample)+'\n');
  if(fullEyes&&sample.visibility==='visible'&&sample.frames.some(f=>f.eyes.some(e=>e.viewport?.[0]!==1680||e.viewport?.[1]!==1760)))throw Error('Quest eye size differed from the original 1680 × 1760. See frames.ndjson.');
  await new Promise(resolve=>setTimeout(resolve,1000));
 }
 if(image)await fs.writeFile(path.join(dir,'images.json'),JSON.stringify(await page.evaluate(()=>window.__questImageProbe.snapshot())));
 if(burst)await saveBurst(await page.evaluate(()=>window.__questBurst.finish()));
 }
} finally {
 try{if(!recover){
  if(entryStages)try{
   const stages=await page?.evaluate(()=>window.__questEntryProbe?.finish());
   if(stages)await fs.writeFile(path.join(dir,'entry-stages.json'),JSON.stringify(stages,null,2));
  }catch(error){console.warn('Entry stage capture unavailable:',error.message);}
  await page?.evaluate(flight=>{
  if(flight)window.tourRuntime?.setTouch(0,0);
  window.__questBurst?.uninstall();window.__questImageProbe?.uninstall();window.__questPoseProbe?.uninstall();
  window.questUndoDeskTurn?.();delete window.questUndoDeskTurn;
  },flight).catch(error=>console.warn('Probe cleanup unavailable:',error.message));
 }}finally{await browser.close();}
}
