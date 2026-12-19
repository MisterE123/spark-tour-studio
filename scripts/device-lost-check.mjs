// A lost graphics device never leaves a dead page (src/ui.tsx Stage, TourRuntime.resumeFrom). The loss is forced in
// the page the way a driver reset, a GPU switch or a reclaimed background tab causes it: on WebGPU the live device is
// destroyed (device.destroy()), on WebGL 2 the context is lost through WEBGL_lose_context (and restored after a moment,
// as a browser may). On each renderer it asserts, within RECOVER_MS:
//  - before the first view (the scene still loading behind "Preparing first view…"): the viewer comes back with that
//    scene showing, not stuck on the loading card;
//  - after it, in Free fly at a place of the visitor's own and in Walk: the same scene, mode and place;
//  - a loss while the page is hidden restarts nothing until the page is visible again;
//  - a loss in a VR session (WebGL 2, an emulated headset) ends the session, comes back in the page, and says so;
//  - losses in a row end in the error with "Retry 3D viewer", not a loop, and Retry brings the scene back.
// Every replaced renderer's canvas is gone from the page. SPARK_TEST_RENDERER=webgpu|webgl2 runs one renderer; unset
// runs both. Run after `npm run build` (uses dist/).
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {chromium} from '@playwright/test';
import {blankProject,newScene} from '../shared/project.mjs';
import {singleSogFixture} from '../tests/sog-fixtures.mjs';
import {floorVoxels,identity,writeCollider,startHeadset,xrLayerShim} from './voxel-runtime-harness.mjs';
import {launchWithRenderer,checkRenderer} from './test-renderer.mjs';

const RECOVER_MS=+(process.env.SPARK_RECOVER_MS||45000);
const renderers=process.env.SPARK_TEST_RENDERER?[process.env.SPARK_TEST_RENDERER]:['webgpu','webgl2'];
const {startServer}=createRequire(import.meta.url)('../desktop/server.cjs');
const root=path.resolve('test-output','device-lost-'+Date.now());await fs.mkdir(path.join(root,'config'),{recursive:true});
const p=blankProject(),floor=await writeCollider(root,'floor',floorVoxels(),identity());
const scenes=[newScene('a','Harbour','test.sog'),newScene('b','Lamp room','test.sog')];
for(const s of scenes){s.collider=floor;s.modes=['jumps','fly','explore'];s.walkStart=s.entry;s.viewpoints.push({id:'side',name:'Side',position:[1,1.7,2],rotation:[0,.6,0]});}
p.title='Device loss';p.scenes=scenes;p.startScene='a';
await fs.writeFile(path.join(root,'test.sog'),singleSogFixture());await fs.writeFile(path.join(root,'config/tour.json'),JSON.stringify(p));await fs.writeFile(path.join(root,'config/hosting.json'),'{}');
const {server,url}=await startServer({root:path.resolve(process.env.SPARK_PACKAGED?'release/win-unpacked/resources/viewer':'dist'),resolve:name=>name.startsWith('config/')||name==='test.sog'||name.startsWith('colliders/')?{root,relative:name}:undefined});
const channel=process.env.SPARK_TEST_BROWSER_CHANNEL||'msedge',args=['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader'];

/** In the page: lose the live runtime's device the way the renderer it runs on loses it. */
function loseDevice(restoreAfter){
 const r=window.tourRuntime,backend=r.renderer.backend;r.lostMark=true;
 if(backend.isWebGPUBackend){backend.device.destroy();return 'device.destroy()';}
 const extension=backend.gl.getExtension('WEBGL_lose_context');extension.loseContext();
 if(restoreAfter>=0)setTimeout(()=>{try{extension.restoreContext();}catch{}},restoreAfter);
 return 'WEBGL_lose_context.loseContext()';
}
const state=page=>page.evaluate(()=>{const r=window.tourRuntime;return {backend:r.renderer.backend.isWebGPUBackend?'WebGPU':'WebGL 2',replaced:!r.lostMark,dead:r.dead,scene:r.active?.id,mode:r.mode,view:r.currentViewpoint,ready:r.ready,shown:r.backend.stats.shown,rig:r.rig.position.toArray(),yaw:r.rig.rotation.y,pitch:r.camera.rotation.x,canvases:document.querySelectorAll('.stage canvas').length,xrIssue:r.xrSessionIssue?.phase,phase:r.loading?.phase,loadingCard:!!document.querySelector('.scene-loading'),restoring:document.querySelector('.stage-startup')?.textContent||''};});
/** Wait for a replacement runtime showing a scene; fail with what the page shows. */
let pageLogs=[];
async function recovered(page,label,started=Date.now()){
 try{await page.waitForFunction(()=>{const r=window.tourRuntime;return r&&!r.lostMark&&r.ready&&r.backend.stats.shown>0&&!document.querySelector('.scene-loading');},null,{timeout:RECOVER_MS,polling:100});}
 catch{assert.fail(`${label}: no scene ${RECOVER_MS/1000} s after the loss. Page: ${JSON.stringify(await state(page).catch(e=>String(e)))}\nConsole:\n${pageLogs.slice(-15).join('\n')}`);}
 const s=await state(page);
 assert.equal(s.canvases,1,`${label}: the lost renderer's canvas is gone (one canvas on the stage)`);
 return {...s,seconds:((Date.now()-started)/1000).toFixed(1)};
}
const near=(a,b,tolerance,label)=>assert.ok(a.every((value,i)=>Math.abs(value-b[i])<=tolerance),`${label}: ${JSON.stringify(a)} is within ${tolerance} of ${JSON.stringify(b)}`);

try{
 for(const renderer of renderers){
  const browser=await launchWithRenderer(chromium,{channel,headless:true,args},renderer);
  try{
   const context=await browser.newContext({viewport:{width:1100,height:760}}),page=await context.newPage(),errors=[],logs=[];
   page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>logs.push(m.type()+': '+m.text()));pageLogs=logs;
   // The scene file can be held back, to lose the device while the scene is still loading.
   let hold;const held=new Promise(resolve=>{hold=resolve;});let holding=false;
   await context.route(/\/test\.sog$/,async route=>{if(holding)await held;await route.continue().catch(()=>{});});
   await page.goto(url+'?diagnostics=1');
   const enter=page.getByRole('button',{name:'Enter tour',exact:true});
   await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>/Enter tour/.test(b.textContent)&&!b.disabled),null,{timeout:60000});
   const got=await checkRenderer(page,'viewer',renderer);
   // Each case starts on a fresh page: the automatic recoveries are counted per page (src/ui.tsx DEVICE_LOSS_LIMIT).
   const fresh=async()=>{await page.reload();await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>/Enter tour/.test(b.textContent)&&!b.disabled),null,{timeout:60000});await enter.click();await page.waitForFunction(()=>window.tourRuntime?.ready&&window.tourRuntime.backend.stats.shown>0);};

   // 1. Before the first view: lost while the scene loads behind its loading card.
   holding=true;await enter.click();
   await page.waitForFunction(()=>!!document.querySelector('.scene-loading'));
   let t=Date.now(),how=await page.evaluate(loseDevice,200);
   await page.waitForFunction(()=>!window.tourRuntime||!window.tourRuntime.lostMark||window.tourRuntime.dead,null,{timeout:RECOVER_MS}).catch(()=>{});
   holding=false;hold();
   let s=await recovered(page,`${got}, before the first view`,t);
   assert.equal(s.scene,'a',`${got}, before the first view: the scene that was loading`);
   console.log(`ok ${got} ${how} before the first view: scene ${s.scene} showing again in ${s.seconds} s`);

   // 2. After the first view, in another scene, flying at a place of the visitor's own.
   await fresh();
   await page.evaluate(()=>window.tourRuntime.selectScene('b'));
   await page.waitForFunction(()=>window.tourRuntime.active?.id==='b'&&window.tourRuntime.ready);
   await page.evaluate(()=>window.tourRuntime.setMode('fly'));
   await page.waitForFunction(()=>window.tourRuntime.mode==='fly');
   const flying=await page.evaluate(()=>{const r=window.tourRuntime;r.rig.position.set(1.25,2.1,.5);r.rig.rotation.y=.8;r.camera.rotation.x=-.2;return {rig:r.rig.position.toArray(),yaw:r.rig.rotation.y,pitch:r.camera.rotation.x};});
   await page.waitForTimeout(300);
   t=Date.now();how=await page.evaluate(loseDevice,200);
   s=await recovered(page,`${got}, flying after the first view`,t);
   assert.equal(s.scene,'b','the same scene');assert.equal(s.mode,'fly','the same mode');
   near(s.rig,flying.rig,.02,'the same place');assert.ok(Math.abs(s.yaw-flying.yaw)<1e-3&&Math.abs(s.pitch-flying.pitch)<1e-3,'the same heading and pitch');
   console.log(`ok ${got} ${how} while flying: scene ${s.scene}, ${s.mode}, at ${s.rig.map(n=>n.toFixed(2)).join(', ')} in ${s.seconds} s on ${s.backend}`);

   // 3. Walking: the visitor stands where they stood.
   await fresh();await page.evaluate(()=>window.tourRuntime.selectScene('b'));await page.waitForFunction(()=>window.tourRuntime.active?.id==='b'&&window.tourRuntime.ready);
   await page.evaluate(()=>window.tourRuntime.setMode('explore'));
   await page.waitForFunction(()=>window.tourRuntime.mode==='explore');
   const walking=await page.evaluate(()=>{const r=window.tourRuntime;r.placeFeet({x:-1.5,y:0,z:1});r.rig.rotation.y=-.5;const f=r.walker.position;return [f.x,f.y,f.z];});
   await page.waitForTimeout(300);
   t=Date.now();how=await page.evaluate(loseDevice,-1);
   s=await recovered(page,`${got}, walking`,t);
   const feet=await page.evaluate(()=>{const f=window.tourRuntime.walker.position;return [f.x,f.y,f.z];});
   assert.equal(s.scene,'b');assert.equal(s.mode,'explore','still walking');near(feet,walking,.15,'standing where they stood');
   console.log(`ok ${got} ${how} while walking: ${s.mode}, feet at ${feet.map(n=>n.toFixed(2)).join(', ')} in ${s.seconds} s`);

   // 4. In Viewpoints at a viewpoint, lost while the page is hidden: nothing restarts until it is visible.
   await fresh();await page.evaluate(()=>window.tourRuntime.selectScene('b'));await page.waitForFunction(()=>window.tourRuntime.active?.id==='b'&&window.tourRuntime.ready);
   await page.evaluate(()=>window.tourRuntime.setMode('jumps'));await page.evaluate(()=>window.tourRuntime.jump('side',false));
   await page.waitForFunction(()=>window.tourRuntime.mode==='jumps'&&window.tourRuntime.currentViewpoint==='side');
   await page.evaluate(()=>{window.hiddenPage=true;Object.defineProperty(document,'hidden',{configurable:true,get:()=>window.hiddenPage});Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>window.hiddenPage?'hidden':'visible'});document.dispatchEvent(new Event('visibilitychange'));});
   const original=await page.evaluateHandle(()=>window.tourRuntime);
   how=await page.evaluate(loseDevice,-1);
   // GPUDevice.lost and webglcontextlost are asynchronous. Start the full
   // no-restart interval only once the lost canvas and its runtime are gone.
   // Use timer polling because a hidden tab can suspend animation frames.
   const hiddenState=()=>page.evaluate(old=>({
    hidden:document.hidden,dead:old.dead,reported:!!old.rendererLoss,
    restarted:!!window.tourRuntime&&window.tourRuntime!==old,
    canvases:document.querySelectorAll('.stage canvas').length,
    sign:document.querySelector('.stage-startup')?.textContent||''
   }),original);
   try{
    await page.waitForFunction(old=>
     (window.tourRuntime&&window.tourRuntime!==old)||
     (old.dead&&!document.querySelector('.stage canvas')&&document.querySelector('.stage-startup')?.textContent.includes('Restoring the 3D view')),
     original,{timeout:RECOVER_MS,polling:100});
   }catch{
    assert.fail(`${got}: hidden renderer failed to shut down in ${RECOVER_MS/1000} s. Page: ${JSON.stringify(await hiddenState())}\nConsole:\n${logs.slice(-15).join('\n')}`);
   }
   assert.equal((await hiddenState()).restarted,false,'no replacement before hidden cleanup');
   await page.waitForTimeout(3000);
   const hidden=await hiddenState();await original.dispose();
   assert.ok(hidden.hidden&&hidden.reported&&hidden.dead,'the original renderer reported the loss and was disposed while hidden');
   assert.ok(!hidden.restarted,'no renderer is started while the page is hidden');
   assert.equal(hidden.canvases,0,'the lost renderer is released while the page is hidden');
   assert.match(hidden.sign,/Restoring the 3D view/,'the loading sign says what is happening');
   t=Date.now();await page.evaluate(()=>{window.hiddenPage=false;document.dispatchEvent(new Event('visibilitychange'));});
   s=await recovered(page,`${got}, hidden then shown`,t);
   assert.equal(s.scene,'b');assert.equal(s.mode,'jumps');assert.equal(s.view,'side','the same viewpoint');
   console.log(`ok ${got} ${how} while hidden: nothing restarted for 3 s; shown again, ${s.scene} at viewpoint ${s.view} in ${s.seconds} s`);

   // 5. Losses in a row: the limit's worth of automatic recoveries, then the error with Retry, not a loop.
   await fresh();
   for(let i=1;i<=2;i++){t=Date.now();await page.evaluate(loseDevice,-1);s=await recovered(page,`${got}, loss ${i} in a row`,t);console.log(`  loss ${i} in a row: back on ${s.backend} in ${s.seconds} s`);}
   await page.evaluate(loseDevice,-1);
   const retry=page.getByRole('button',{name:'Retry 3D viewer',exact:true});
   await retry.waitFor({timeout:RECOVER_MS});
   await page.waitForTimeout(2500);
   const stopped=await page.evaluate(()=>({runtime:!!window.tourRuntime&&!window.tourRuntime.lostMark,canvases:document.querySelectorAll('.stage canvas').length,alert:document.querySelector('.stage-startup[role=alert]')?.textContent||''}));
   assert.ok(!stopped.runtime&&stopped.canvases===0,'after the limit nothing is started again on its own');
   assert.match(stopped.alert,/graphics device was lost/,'the error says why');
   const browserOffers=await page.evaluate(async()=>{const gl=!!document.createElement('canvas').getContext('webgl2');let adapter=false;try{adapter=!!await navigator.gpu?.requestAdapter();}catch{}return {gl,adapter};});
   console.log('  the browser now offers',JSON.stringify(browserOffers));
   t=Date.now();await retry.click();
   if(browserOffers.gl||browserOffers.adapter){
    s=await recovered(page,`${got}, Retry 3D viewer`,t);assert.equal(s.scene,'a');
    console.log(`ok ${got}: two losses recovered, the third showed "Retry 3D viewer" and nothing restarted; Retry brought scene ${s.scene} back in ${s.seconds} s`);
   }else{
    // Software WebGPU in headless Chrome: after this many destroyed devices the browser itself refuses both WebGPU and
    // WebGL 2 to the page (a real browser does the same after repeated GPU resets). Retry then has nothing to start on:
    // it settles on the error with Retry again, never on an endless loading sign.
    await page.waitForFunction(()=>[...document.querySelectorAll('.stage-startup[role=alert] button')].some(b=>b.textContent==='Retry 3D viewer'),null,{timeout:RECOVER_MS});
    console.log(`ok ${got}: two losses recovered, the third showed "Retry 3D viewer" and nothing restarted; the browser now refuses WebGPU and WebGL 2 to the page, and Retry settles on the error with Retry again`);
   }
   // When the browser drops its GPU instance (above), three.js's WebGPU pipeline code rejects popErrorScope() promises
   // it never handles (three/src/renderers/webgpu/utils/WebGPUPipelineUtils.js). They come from the browser's
   // refusal, not from the recovery; any other page error fails.
   const refused=!browserOffers.gl&&!browserOffers.adapter;
   assert.deepEqual(errors.filter(message=>!(refused&&/^Instance dropped in popErrorScope$/.test(message))),[],`${got}: no page errors`);
   await context.close();
  }finally{await browser.close();}
 }

 // 6. A VR session (an emulated headset on WebGL 2): the session ends, the tour comes back in the page and says why.
 if(renderers.includes('webgl2')){
  const browser=await launchWithRenderer(chromium,{channel,headless:true,args},'webgl2');
  try{
   const page=await browser.newPage({viewport:{width:1000,height:750}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.addInitScript(xrLayerShim);
   await page.goto(url+'?diagnostics=1&radixBackend=webgpu-gl');
   await page.getByRole('button',{name:'Enter tour',exact:true}).click();
   await page.waitForFunction(()=>window.tourRuntime?.ready);
   await startHeadset(page);
   assert.ok(await page.evaluate(()=>window.tourRuntime.renderer.xr.isPresenting),'in the headset');
   const t=Date.now(),how=await page.evaluate(loseDevice,-1);
   const s=await recovered(page,'WebGL 2, in VR',t);
   assert.equal(s.scene,'a');assert.equal(s.xrIssue,'lost','the replacement knows VR ended because of the loss');
   assert.ok(!await page.evaluate(()=>window.tourRuntime.renderer.xr.isPresenting),'back in the page');
   const alert=await page.getByRole('alert').filter({hasText:'VR ended because the graphics device stopped'}).textContent();
   assert.ok(alert,'the page says VR ended and why');
   assert.deepEqual(errors,[],'VR: no page errors');
   console.log(`ok WebGL 2 ${how} in VR: session ended, scene ${s.scene} back in the page in ${s.seconds} s, "${alert.trim().slice(0,70)}…"`);
  }finally{await browser.close();}
 }
 console.log(`PASS: a lost graphics device (${renderers.join(', ')}) is recovered before and after the first view, flying, walking, at a viewpoint after the page is shown again${renderers.includes('webgl2')?' and from VR':''}; losses in a row end in "Retry 3D viewer". ${root}`);
}finally{server.closeAllConnections?.();await new Promise(r=>server.close(r));}
