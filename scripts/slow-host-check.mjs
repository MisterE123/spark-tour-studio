// Walk and Free fly on a slow host, with a real tour: the viewer on an exported
// tour's files, the browser's download speed held down, and a visitor who
// chooses Free fly as soon as the first view is up.
//
// It reports how long the scene's collision takes to arrive and confirms what a
// visitor sees meanwhile: the download starts without a click; a click before
// it ends marks the mode button as waiting and shows "Getting Free fly ready ·
// N%", and the scene's detail downloads give way to the collision meanwhile;
// the mode is entered when it ends and detail then resumes; and a visitor who
// waits first enters at once.
//
// Resuming is judged by the stream going back to work and showing more than it
// did, within two minutes. Waiting for a real tour to finish all its detail at
// these speeds would take many minutes, and a moment with nothing downloading
// is not the end of it.
//
//   SPARK_TOUR_ROOT   an exported tour's folder (its config, colliders and scene
//                     files are used; the viewer comes from `dist`, or from
//                     SPARK_PACKAGE_DIR/resources/viewer). Without it, use the generated fixture.
//   SPARK_SLOW_KBPS   download speed in kB/s (default 500).
//   SPARK_VOXEL_HARDWARE=1  use the machine's GPU instead of software rendering.
//   SPARK_TEST_BROWSER_CHANNEL  msedge (default), chrome, or bundled.
//
// Run `npx vite build` first unless SPARK_PACKAGE_DIR is set. Private tour
// names stay out of the report: scenes are numbered.
import {blankProject,newScene} from '../shared/project.mjs';
import {floorVoxels} from './voxel-runtime-harness.mjs';
import {sogLodFixture} from '../tests/sog-fixtures.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {chromium} from '@playwright/test';

const require=createRequire(import.meta.url),{startServer}=require('../desktop/server.cjs');
const tour=process.env.SPARK_TOUR_ROOT&&path.resolve(process.env.SPARK_TOUR_ROOT);
async function checkFixture() {
 const floor=floorVoxels().octree(),{files}=sogLodFixture(),project=blankProject();
 const scene=newScene('shore','Shore path','scan/lod-meta.json');
 scene.collider='floor.voxel.json';scene.modes=['jumps','fly'];project.scenes=[scene];project.startScene=scene.id;
 const {server,url}=await startServer({root:path.resolve('dist')});
 const browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL||'msedge',headless:true,args:['--enable-webgl','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 let release;
 try {
  for(const compact of [false,true]){
   const page=await browser.newPage({viewport:compact?{width:390,height:844}:{width:1280,height:800},hasTouch:compact,isMobile:compact});
   const held=new Promise(done=>{release=done;});
   await page.route('**/config/tour.json',r=>r.fulfill({json:project}));
   await page.route('**/config/hosting.json',r=>r.fulfill({json:{}}));
   await page.route('**/scan/**',r=>{const file=new URL(r.request().url()).pathname.split('/scan/')[1],body=files[file];return body?r.fulfill({body:Buffer.from(body),contentType:file.endsWith('.json')?'application/json':'image/webp'}):r.fulfill({status:404});});
   await page.route('**/floor.voxel.json',r=>r.fulfill({json:floor.metadata}));
   await page.route('**/floor.voxel.bin',async r=>{await held;await r.fulfill({body:Buffer.from(floor.buffer),contentType:'application/octet-stream'});});
   await page.goto(url+'?diagnostics=1&radixBackend=webgpu-gl');
   await page.getByRole('button',{name:'Enter tour',exact:true}).click();
   const fly=page.getByRole('button',{name:'Free fly',exact:true}),handle=page.getByRole('button',{name:'Movement and views',exact:true});
   await fly.click();await page.locator('.mode-tabs .pending[aria-busy=true]').waitFor();
   await page.locator('.mode-tabs .pending .mode-progress').waitFor();
   assert.match(await page.locator('.status').innerText(),/^Getting Free fly ready · \d+%$/);
   assert.equal(await page.getByRole('button',{name:'Viewpoints',exact:true}).getAttribute('aria-pressed'),'true');
   if(compact){await page.touchscreen.tap(190,360);await page.waitForFunction(()=>document.querySelector('.dock-handle')?.getAttribute('aria-busy')==='true');assert.equal(await handle.getAttribute('aria-expanded'),'false');}
   release();await page.waitForFunction(()=>window.tourRuntime.mode==='fly'&&!window.tourRuntime.preparingMode);
   if(compact){assert.equal(await handle.getAttribute('aria-expanded'),'false');await handle.tap();}
   assert.equal(await fly.getAttribute('aria-pressed'),'true');assert.equal(await page.locator('.status').count(),0);
   await page.close();
  }
  console.log('PASS delayed fixture collision, pending bar and mode retention on desktop, pending handle and completion with phone row down');
 } finally {release?.();await browser.close();server.closeAllConnections();await new Promise(done=>server.close(done));}
}

if(!tour){await checkFixture();process.exit(0);}
if(!fs.existsSync(path.join(tour,'config/tour.json')))throw Error('Set SPARK_TOUR_ROOT to an exported tour folder (the one that holds config/tour.json).');
const viewer=process.env.SPARK_PACKAGE_DIR?path.resolve(process.env.SPARK_PACKAGE_DIR,'resources/viewer'):path.resolve('dist');
if(!fs.existsSync(path.join(viewer,'index.html')))throw Error('No viewer at '+viewer+'. Run `npx vite build`, or set SPARK_PACKAGE_DIR.');
const kbps=Number(process.env.SPARK_SLOW_KBPS)||500,hardware=process.env.SPARK_VOXEL_HARDWARE==='1',channel=process.env.SPARK_TEST_BROWSER_CHANNEL;
// The viewer's own files come from the build under test; everything else is the tour's.
const {server,url}=await startServer({root:viewer,resolve:name=>fs.existsSync(path.join(viewer,name))?undefined:{root:tour,relative:name}});
const browser=await chromium.launch({channel:channel==='bundled'?undefined:channel||'msedge',headless:true,args:hardware?['--enable-unsafe-webgpu','--ignore-gpu-blocklist']:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const report={kbps,hardware,runs:[]},errors=[];
const seconds=since=>Math.round((Date.now()-since)/100)/10;

/** Open the tour throttled and enter it. Resolves when the first view of the start scene is shown. */
async function open(){
 const context=await browser.newContext({viewport:{width:1280,height:800}}),page=await context.newPage();page.setDefaultTimeout(600000);
 page.on('pageerror',error=>errors.push(error.message));
 const collision={};page.on('request',request=>{if(/\.voxel\.(json|bin)(\?|$)/.test(request.url())&&!collision.requested)collision.requested=Date.now();});
 page.on('requestfinished',async request=>{if(/\.voxel\.bin(\?|$)/.test(request.url())&&!collision.finished){collision.finished=Date.now();collision.bytes=(await request.sizes().catch(()=>({}))).responseBodySize;}});
 const session=await context.newCDPSession(page);await session.send('Network.enable');
 await session.send('Network.emulateNetworkConditions',{offline:false,latency:40,downloadThroughput:kbps*1000,uploadThroughput:kbps*1000});
 await page.goto(url+'?diagnostics=1');
 await page.getByRole('button',{name:'Enter tour',exact:true}).click();
 await page.waitForFunction(()=>window.tourRuntime?.ready);
 return {context,page,collision,shown:Date.now()};
}
const state=page=>page.evaluate(()=>{const r=window.tourRuntime,stats=r.backend.stats;return {mode:r.mode,collision:r.collisionState,modes:r.active?.modes,progress:r.collisionProgress,loading:stats.loading,shown:stats.shown,held:r.mesh?.stream?.loadsHeld};});
/**
 * After a hold: the stream is released, downloads again, and the view shows more than it did at
 * `from`; or it already showed everything it wanted. Resolves with what was seen.
 */
const resumed=async(page,from)=>{
 const started=Date.now();
 await page.waitForFunction(from=>{const r=window.tourRuntime,stats=r.backend.stats;return !r.mesh?.stream?.loadsHeld&&(stats.shown>from||stats.loading===0&&stats.shown>=stats.selected);},from,{timeout:120000,polling:500});
 const now=await state(page);return {shownAtEntry:from,shownAfterResume:now.shown,resumedSeconds:seconds(started),downloading:now.loading};
};

try{
 // --- A visitor who chooses Free fly the moment the first view is up ---
 {
  const {context,page,collision,shown}=await open(),run={},first=await state(page);
  assert.equal(first.mode,'jumps','this check needs a start scene that opens in Viewpoints');
  assert.ok(first.modes.includes('fly'),'this check needs a start scene that offers Free fly');
  const dock=page.locator('.mode-tabs'),button=dock.getByRole('button',{name:'Free fly',exact:true}),notice=page.locator('.status');
  // the download is asked for with no click
  await page.waitForFunction(()=>window.tourRuntime.collisionState!=='none',null,{timeout:15000});
  run.requestedAfterFirstView=collision.requested?Math.round((collision.requested-shown)/100)/10:null;
  assert.ok(collision.requested,'the collision is requested once the first view is shown, without a click');
  const before=await state(page);run.stateAtClick=before.collision;run.percentAtClick=Math.round((before.progress||0)*100);run.detailDownloadsAtClick=before.loading;
  const clicked=Date.now();await button.click();
  if(before.collision==='loading'){
   await dock.locator('button[aria-busy="true"]').waitFor({timeout:5000});
   run.notice=(await notice.textContent()).trim();
   assert.match(run.notice,/^Getting Free fly ready · \d+%$/,'the wait is shown');
   const waiting=await state(page);assert.equal(waiting.mode,'jumps','still in Viewpoints while it waits');
   assert.equal(waiting.held,true,'detail gives the connection to the collision while the visitor waits');
   await page.waitForFunction(()=>window.tourRuntime.backend.stats.loading===0||window.tourRuntime.mode==='fly',null,{timeout:20000,polling:200});run.detailDownloadsWhileWaiting=(await state(page)).loading;
   // the percentage moves
   const seen=new Set();for(let i=0;i<40&&(await state(page)).mode!=='fly';i++){const text=await notice.textContent().catch(()=>'');if(text)seen.add(text.trim());await page.waitForTimeout(500);}
   run.noticesSeen=seen.size;
  }
  await page.waitForFunction(()=>window.tourRuntime.mode==='fly');
  run.waitedSeconds=seconds(clicked);run.collisionSecondsAfterFirstView=collision.finished?Math.round((collision.finished-shown)/100)/10:null;run.collisionBytes=collision.bytes;
  await dock.locator('button[aria-busy="true"]').waitFor({state:'detached',timeout:5000});
  assert.equal(await button.getAttribute('aria-pressed'),'true');assert.equal(await notice.count(),0,'the notice goes when the mode is entered');
  const entered=await state(page);assert.equal(entered.collision,'ready');assert.equal(entered.held,false,'detail resumes once the collision is in');
  Object.assign(run,await resumed(page,entered.shown));
  report.runs.push({visitor:'clicks at once',...run});await context.close();
 }
 // --- A visitor who looks around first ---
 {
  const {context,page,collision,shown}=await open(),run={};
  await page.waitForFunction(()=>window.tourRuntime.collisionState==='ready');
  run.collisionSecondsAfterFirstView=seconds(shown);run.collisionBytes=collision.bytes;
  const dock=page.locator('.mode-tabs'),clicked=Date.now();await dock.getByRole('button',{name:'Free fly',exact:true}).click();
  await page.waitForFunction(()=>window.tourRuntime.mode==='fly',null,{timeout:5000});
  run.waitedSeconds=seconds(clicked);assert.ok(run.waitedSeconds<2,'with the collision here the mode is entered at once: '+run.waitedSeconds+' s');
  assert.equal(await page.locator('.status').count(),0);
  report.runs.push({visitor:'waits first',...run});await context.close();
 }
 assert.deepEqual(errors,[]);
 console.log('Slow host check passed.',JSON.stringify(report));
}catch(error){console.error(JSON.stringify({report,errors}));throw error;}
finally{await browser.close().catch(()=>{});await new Promise(resolve=>server.close(resolve));}
