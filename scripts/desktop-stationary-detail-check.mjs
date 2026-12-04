import assert from 'node:assert/strict';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {chromium} from '@playwright/test';
import {build} from 'vite';
import {createRequire} from 'node:module';
import {blankProject,newScene} from '../shared/project.mjs';
import {defaultPerformance} from '../shared/performance.mjs';
import {stationaryDetailLabel} from '../shared/visitor-preferences.mjs';
import {sogLodFixture} from '../tests/sog-fixtures.mjs';

const {startServer}=createRequire(import.meta.url)('../desktop/server.cjs');
const work=await mkdtemp(path.join(tmpdir(),'radix-still-view-'));
const project=blankProject(),fixture=sogLodFixture();
const frame=JSON.parse(Buffer.from(fixture.files['lod-meta.json']));
const assets=new Map();
const rawLeaves=[];
const filenames=[];
for(const [region,z] of [['near',0],['far',-3]]){
 const bounds={min:[...frame.tree.bound.min],max:[...frame.tree.bound.max]};
 bounds.min[2]+=z;bounds.max[2]+=z;
 const levels={};
 for(const [level,{file,offset,count}] of Object.entries(frame.tree.lods)){
  levels[level]={file:filenames.length,offset,count};
  filenames.push(region+'/'+frame.filenames[file]);
 }
 for(const [name,bytes] of Object.entries(fixture.files)){
  if(name==='lod-meta.json')continue;
  if(!name.endsWith('/meta.json')){assets.set('/scan/'+region+'/'+name,bytes);continue;}
  const meta=JSON.parse(Buffer.from(bytes));
  for(const name of ['mins','maxs']){
   const encoded=meta.means[name][2];
   const moved=Math.sign(encoded)*Math.expm1(Math.abs(encoded))+z;
   meta.means[name][2]=Math.sign(moved)*Math.log1p(Math.abs(moved));
  }
  assets.set('/scan/'+region+'/'+name,JSON.stringify(meta));
 }
 rawLeaves.push({bound:bounds,lods:levels});
}
assets.set('/scan/lod-meta.json',JSON.stringify({...frame,count:2*frame.count,counts:frame.counts.map(value=>2*value),filenames,tree:{
 bound:{min:rawLeaves[1].bound.min,max:rawLeaves[0].bound.max},children:[...rawLeaves].reverse()}}));
const scene=newScene('room','SOGS stationary room','scan/lod-meta.json');
project.scenes=[scene];project.startScene=scene.id;
project.performance=defaultPerformance();
const adaptiveDisabled=process.env.SPARK_STATIONARY_ADAPTIVE_OFF==='1';
project.performance.defaultSettings={...project.performance.presets[0].settings,
 ...(adaptiveDisabled?{adaptiveDetail:false}:{}),
 pixelRatio:1,radix:{lodBaseDistance:.1,selectedSplatBudget:50000,residentSplatBudget:50000,lodBehindPenalty:1}};
assets.set('/config/tour.json',JSON.stringify(project));assets.set('/config/hosting.json','{}');

let releaseFine,farAttempts=0;
const requests=[];
const delays=path.join(work,'fixture');
for(const [name,bytes] of assets){
 const file=path.join(delays,name.slice(1));
 await mkdir(path.dirname(file),{recursive:true});
 await writeFile(file,bytes);
}
const built=path.join(work,'site');
await build({logLevel:'error',build:{outDir:built,emptyOutDir:true}});
const {server,url}=await startServer({root:built,resolve:name=>{
 if(!assets.has('/'+name))return;
 return {root:delays,relative:name};
}});
const slowFrameMs=Number(process.env.SPARK_STATIONARY_FRAME_MS)||0;
const errors=[],report={slowFrameMs,adaptiveDetail:adaptiveDisabled?'explicitly disabled':'unset'};
let browser;
try{
 browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL||'chromium',headless:true,args:['--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--use-webgpu-adapter=swiftshader',...(process.platform==='win32'?['--use-angle=d3d11-warp']:[])]});
 const page=await browser.newPage({viewport:{width:1000,height:750}});
 page.setDefaultTimeout(30000);
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/scan/**',async route=>{
  const name=new URL(route.request().url()).pathname;requests.push(name);
  if(name==='/scan/far/1_0/meta.json'){
   farAttempts++;
   if(farAttempts===1)await new Promise(resolve=>releaseFine=resolve);
   // A failure the loader does not retry (issue #26 retries 408, 429, 5xx and network errors
   // within the download, and records only what is left): the still view records it at once.
   if(farAttempts===2)return route.fulfill({status:404,body:'Intentional optional detail failure'});
  }
  await route.continue().catch(()=>{});
 });
 await page.goto(url+'?diagnostics=1&radixBackend=webgpu');
 await page.getByRole('button',{name:'Enter tour',exact:true}).click();
 await page.waitForFunction(()=>window.tourRuntime?.ready&&window.tourRuntime.mesh?.stream?.baseReady);
 assert.equal(await page.evaluate(()=>tourRuntime.performanceSettings.adaptiveDetail),adaptiveDisabled?false:undefined);
 assert.equal(await page.evaluate(()=>tourRuntime.stationaryDetail),true,'a fresh viewer enables stationary detail');
 report.adapter=await page.evaluate(async()=>{
  const adapter=await navigator.gpu.requestAdapter();
  const {vendor,architecture,device,description,isFallbackAdapter}=adapter.info;
  return {vendor,architecture,device,description,isFallbackAdapter};
 });
 await page.evaluate(frameMs=>{
  const runtime=window.tourRuntime,renderer=runtime.renderer,node=runtime.backend.node;
  const state=window.detailProbe={draws:[],pendingMove:null,first:null};
  const finish=node.onAfterRender;
  node.onAfterRender=function(...args){
   finish.apply(this,args);
   const {stats}=runtime.mesh,collection=node.collection;
   if(node.geometry.instanceCount<=0||renderer.info.render.drawCalls<=runtime.backend.beforeDrawCalls)return;
   const sample={time:performance.now(),camera:runtime.camera.matrixWorld.elements.slice(),
    detail:stats.stationaryDetailSplats||0,shown:stats.shown,count:collection.count,
    instanceCount:node.geometry.instanceCount,resolution:[renderer.domElement.width,renderer.domElement.height],
    stationary:runtime.backend.desktopIdle,selections:runtime.mesh.stream.stats.selections,
    levels:[...runtime.mesh.stream.inspect().shown],desired:[...runtime.mesh.stream.inspect().desired]};
   state.draws.push(sample);
   if(state.pendingMove&&!state.first){
    state.first={...sample,submittedMs:sample.time-state.pendingMove.at};
    renderer.backend.device.queue.onSubmittedWorkDone().then(()=>state.first.fencedMs=performance.now()-state.pendingMove.at);
   }
  };
  if(frameMs){
   renderer.setAnimationLoop(null);
   // Hold the test clock at the requested cadence. Actual frame submission
   // spacing and fence latency are measured separately against wall time.
   let time=Math.max(runtime.last,performance.now());
   setInterval(()=>runtime.frame(time+=frameMs),frameMs);
  }
  state.move=()=>{
   state.pendingMove={at:performance.now()};
   state.first=null;
   runtime.rig.position.x+=.01;
  };
 },slowFrameMs);
 await page.waitForFunction(()=>detailProbe.draws.some(draw=>draw.shown===128));
 await page.waitForFunction(()=>detailProbe.draws.some(draw=>draw.detail>0));
 const {before,firstPromoted}=await page.evaluate(()=>({
  before:detailProbe.draws.find(draw=>draw.shown===128),
  firstPromoted:detailProbe.draws.find(draw=>draw.detail>0),
 }));
 assert.deepEqual(firstPromoted.levels,[1,2]);
 assert.equal(firstPromoted.detail,64);
 assert.ok(firstPromoted.count>before.count);
 await page.waitForFunction(()=>detailProbe.draws.at(-1)?.detail>0);
 const trialSelection=await page.evaluate(()=>{
  detailProbe.trialStart=detailProbe.draws.length;
  const stream=tourRuntime.mesh.stream,previous=stream.stats.selections;
  detailProbe.trialClears=[];
  const clear=stream.clearStationaryDetail;
  stream.clearStationaryDetail=function(){
   if(this.stationaryLevels.size)detailProbe.trialClears.push({trace:new Error().stack,base:[...this.baseShown],
    desired:[...this.desired],levels:[...this.stationaryLevels],rangeMin:this.settings.rangeMin});
   return clear.call(this);
  };
  tourRuntime.backend.applySettings({selectedSplatBudget:37500});
  return previous;
 });
 await page.waitForFunction(previous=>detailProbe.draws.slice(detailProbe.trialStart)
  .some(draw=>draw.stationary&&draw.selections>previous),trialSelection);
 const trialDraw=await page.evaluate(previous=>detailProbe.draws.slice(detailProbe.trialStart)
  .find(draw=>draw.stationary&&draw.selections>previous),trialSelection);
 assert.ok(trialDraw.detail>0,'an unchanged moving selection preserves finer ranges while the view remains eligible: '+JSON.stringify({firstPromoted,trialDraw,clears:await page.evaluate(()=>detailProbe.trialClears)}));
 await new Promise((resolve,reject)=>{
  const started=Date.now();
  async function poll(){
   if(releaseFine)return resolve();
   if(Date.now()-started>8000)return reject(Error('Stationary far range was never requested'));
   setTimeout(poll,30);
  }
  void poll();
 });
 assert.deepEqual(before.levels,[2,2]);
 assert.ok(requests.indexOf('/scan/near/1_0/meta.json')<requests.indexOf('/scan/far/1_0/meta.json'));
 await page.evaluate(()=>detailProbe.move());
 await page.waitForFunction(()=>detailProbe.first?.fencedMs);
 const firstMoving=await page.evaluate(()=>detailProbe.first);
 releaseFine();
 assert.notDeepEqual(firstMoving.camera,firstPromoted.camera);
 assert.deepEqual(firstMoving.levels,[2,2]);
 assert.equal(firstMoving.detail,0);
 assert.equal(firstMoving.count,before.count);
 assert.deepEqual(firstMoving.resolution,before.resolution);
 assert.ok(firstMoving.instanceCount>0);
 assert.deepEqual(errors,[]);
 await page.waitForFunction(()=>tourRuntime.mesh.stream.stationaryFailures.size>0);
 const failure=await page.evaluate(()=>({failed:tourRuntime.mesh.stats.failed,error:tourRuntime.mesh.stats.error,
  shown:[...tourRuntime.mesh.stream.inspect().shown],draw:detailProbe.draws.at(-1)}));
 assert.equal(failure.failed,0,'an optional refinement failure does not fail the current scene');
 assert.equal(failure.error,'');
 assert.ok(failure.draw?.count);
 assert.equal(failure.shown[1],2);
 await page.evaluate(()=>{
  detailProbe.retryStart=detailProbe.draws.length;
  detailProbe.move();
 });
 await page.waitForFunction(()=>detailProbe.first?.fencedMs);
 const firstAfterFailure=await page.evaluate(()=>detailProbe.first);
 assert.deepEqual(firstAfterFailure.levels,[2,2]);
 assert.notDeepEqual(firstAfterFailure.camera,firstMoving.camera);
 try{
  await page.waitForFunction(()=>detailProbe.draws.slice(detailProbe.retryStart).some(draw=>draw.levels[1]>=0&&draw.levels[1]<2));
 }catch(error){
  const state=await page.evaluate(()=>{
   const runtime=tourRuntime,stream=runtime.mesh.stream;
   return {levels:[...stream.shown],details:[...stream.stationaryLevels],failures:stream.stationaryFailures.size,
    jobs:[...stream.jobs.values()].map(job=>[job.file.level,job.file.state,job.stationary]),
    idle:runtime.backend.desktopIdle,cadence:runtime.frameMs,gate:{...runtime.backend.desktopDetail,camera:undefined,projection:undefined,transform:undefined,asset:undefined},
    recent:detailProbe.draws.slice(-5).map(draw=>[draw.time,draw.levels])};
  });
  throw Error('Optional range did not return after movement: '+JSON.stringify({farAttempts,state}),{cause:error});
 }
 assert.ok(farAttempts>=3,'the next stable view can retry the previously failed file');
 const retry=await page.evaluate(()=>detailProbe.draws.slice(detailProbe.retryStart).find(draw=>draw.levels[1]>=0&&draw.levels[1]<2));
 assert.ok(retry.detail>0);
 const intervals=await page.evaluate(()=>detailProbe.draws.slice(1).map((draw,index)=>draw.time-detailProbe.draws[index].time).sort((a,b)=>a-b));
 const cadence=intervals[Math.floor(intervals.length/2)];
 if(slowFrameMs)assert.ok(cadence>=slowFrameMs*.9,'the test maintained the requested slow cadence');
 const settings=page.locator('[data-guide="settings"]');
 await settings.click();
 const stationaryOption=page.getByRole('checkbox',{name:stationaryDetailLabel,exact:true});
 assert.equal(await stationaryOption.isChecked(),true);
 await stationaryOption.uncheck();
 assert.equal(await page.evaluate(()=>tourRuntime.stationaryDetail),false);
 await page.getByRole('button',{name:'Close settings',exact:true}).click();
 await page.evaluate(()=>{detailProbe.controlStart=detailProbe.draws.length;});
 await page.waitForFunction(()=>detailProbe.draws.length>=detailProbe.controlStart+8&&
  detailProbe.draws.at(-1).time-detailProbe.draws[detailProbe.controlStart].time>=650);
 assert.ok(await page.evaluate(()=>detailProbe.draws.slice(detailProbe.controlStart)
  .every(draw=>!draw.stationary&&draw.detail===0&&draw.levels.every(level=>level===2))),
  'the dedicated opt-out restores coarse selection while the camera stays stationary');
 await page.evaluate(()=>detailProbe.move());
 await page.waitForFunction(()=>detailProbe.first?.fencedMs);
 const firstMovingControl=await page.evaluate(()=>detailProbe.first);
 assert.deepEqual(firstMovingControl.levels,[2,2]);
 assert.deepEqual(firstMovingControl.resolution,firstMoving.resolution);
 await page.reload();
 await page.getByRole('button',{name:'Enter tour',exact:true}).click();
 await page.waitForFunction(()=>tourRuntime?.ready);
 assert.equal(await page.evaluate(()=>tourRuntime.stationaryDetail),false,'the visitor opt-out persists when the export is reopened');
 Object.assign(report,{before,firstPromoted,trialDraw,firstMoving,failure,firstAfterFailure,retry,firstMovingControl,requests,drawCadenceMs:cadence});
 console.log(JSON.stringify({adapter:report.adapter,adaptiveDetail:report.adaptiveDetail,drawCadenceMs:cadence,firstPromoted:report.firstPromoted.levels,firstMoving:report.firstMoving.levels,firstMovingSubmittedMs:firstMoving.submittedMs,firstMovingFencedMs:firstMoving.fencedMs,controlMovingFencedMs:firstMovingControl.fencedMs,optionalFailureRecovered:farAttempts>=3},null,2));
 if(process.env.SPARK_STATIONARY_REPORT)await writeFile(process.env.SPARK_STATIONARY_REPORT,JSON.stringify(report,null,2));
}finally{
 releaseFine?.();
 await browser?.close();
 server.closeAllConnections();
 await new Promise(resolve=>server.close(resolve));
 await rm(work,{recursive:true,force:true});
}
