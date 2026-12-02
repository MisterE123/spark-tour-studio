import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
import {sogLodFixture} from '../tests/sog-fixtures.mjs';

// Controlled timestamps belong to this isolated fixture only. The production
// frame loop, controller, LoD selection, GPU resources and renderer run normally.
// Long cadence histories call the real runtime feedback method directly, then
// render their result; this avoids thousands of redundant software-GPU draws.
// A separate half-FPS probe goes through every production frame, proving that
// locomotion's capped dt is not substituted for the actual feedback interval.
// This proves feedback integration, not hardware FPS or headset comfort.
const {startServer}=createRequire(import.meta.url)('../desktop/server.cjs');
const output=path.resolve('test-output','radix adaptive '+Date.now());await fs.mkdir(output,{recursive:true});
const fixture=sogLodFixture(),metadata=JSON.parse(new TextDecoder().decode(fixture.files['lod-meta.json']));
// Repeat genuine decoded ranges in 128 leaves. This bounded synthetic scene
// crosses the authored 50k budget and its adaptive floor without conversion or
// user assets; overlapping ranges are intentional, not a performance benchmark.
metadata.tree={bound:metadata.tree.bound,children:Array.from({length:128},()=>structuredClone(metadata.tree))};
metadata.counts=metadata.counts.map(n=>n*128);metadata.count=metadata.counts.reduce((a,b)=>a+b,0);
fixture.files['lod-meta.json']=Buffer.from(JSON.stringify(metadata));
for(const[name,bytes]of Object.entries(fixture.files)){
 const file=path.join(output,'scan',name);await fs.mkdir(path.dirname(file),{recursive:true});
 if(name.endsWith('/meta.json')){const meta=JSON.parse(new TextDecoder().decode(bytes));meta.scales.codebook.fill(-6);await fs.writeFile(file,JSON.stringify(meta));}
 else await fs.writeFile(file,bytes);
}
// Real but tiny SOG files on opposite sides of the tracked head. Their
// different heights let the projection images identify the rendered side.
const opposedLeavesPerSide=64,opposedFiles=sogLodFixture().files;
const opposedMetadata=JSON.parse(new TextDecoder().decode(opposedFiles['lod-meta.json']));
// Keep one intermediate level affordable after a single healthy recovery
// step even though all repeated ranges switch bands at the same distance.
opposedMetadata.tree.lods[1].count=96;
const opposedLevels=Object.values(opposedMetadata.tree.lods).map(({count})=>count*opposedLeavesPerSide);
{
 const files=opposedFiles,original=opposedMetadata;
 const filenames=[],children=[];
 for(const [side,y,z] of [['front',-.85,-5],['back',.85,5]]){
  const leaf=structuredClone(original.tree),offset=filenames.length;
  leaf.bound.min[1]+=y;leaf.bound.max[1]+=y;
  leaf.bound.min[2]+=z;leaf.bound.max[2]+=z;
  for(const range of Object.values(leaf.lods))range.file+=offset;
  filenames.push(...original.filenames.map(file=>side+'/'+file));
  for(let i=0;i<opposedLeavesPerSide;i++)children.push(leaf);
  for(const [name,bytes] of Object.entries(files)){
   if(name==='lod-meta.json')continue;
   const file=path.join(output,'opposed',side,name);await fs.mkdir(path.dirname(file),{recursive:true});
   if(name.endsWith('/meta.json')){
    const meta=JSON.parse(new TextDecoder().decode(bytes));meta.scales.codebook.fill(-4);
    for(const bound of [meta.means.mins,meta.means.maxs])for(const [axis,shift] of [[1,y],[2,z]]){
     const world=Math.sign(bound[axis])*Math.expm1(Math.abs(bound[axis]))+shift;
     bound[axis]=Math.sign(world)*Math.log1p(Math.abs(world));
    }
    await fs.writeFile(file,JSON.stringify(meta));
   }else await fs.writeFile(file,bytes);
  }
 }
 const bound={min:children[0].bound.min,max:children.at(-1).bound.max};
 const counts=opposedLevels.map(n=>2*n);
 await fs.writeFile(path.join(output,'opposed','lod-meta.json'),JSON.stringify({...original,filenames,tree:{bound,children},counts,count:counts.reduce((a,b)=>a+b,0)}));
}
await fs.writeFile(path.join(output,'index.html'),'<!doctype html><link rel="icon" href="data:,"><style>html,body,#stage{width:100%;height:100%;margin:0;overflow:hidden}</style><div id="stage"></div><script type="module" src="./harness.js"></script>');
await fs.writeFile(path.join(output,'harness.ts'),String.raw`
import * as THREE from 'three';
import {TourRuntime} from '../../src/runtime';
import {blankProject,newScene,ProjectSchema} from '../../shared/project.mjs';
import {PerformanceSettingsSchema} from '../../shared/performance.mjs';
const state=window.test={ready:false,time:performance.now(),changes:[],statuses:[],sessions:[]};
Object.defineProperty(globalThis,'XRWebGLBinding',{configurable:true,value:undefined});
globalThis.XRWebGLLayer=class {
 constructor(session,gl){this.framebufferWidth=256;this.framebufferHeight=128;this.ignoreDepthValues=true;this.fixedFoveation=0;
  this.framebuffer=gl.createFramebuffer();this.texture=gl.createTexture();this.depth=gl.createRenderbuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER,this.framebuffer);gl.bindTexture(gl.TEXTURE_2D,this.texture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,256,128,0,gl.RGBA,gl.UNSIGNED_BYTE,null);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,this.texture,0);gl.bindRenderbuffer(gl.RENDERBUFFER,this.depth);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,256,128);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,this.depth);gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.bindTexture(gl.TEXTURE_2D,null);gl.bindRenderbuffer(gl.RENDERBUFFER,null);
 }
 getViewport(view){return{x:view.eye==='left'?0:128,y:0,width:128,height:128};}
};
class Session extends EventTarget {
 frameRate=90;inputSources=[];enabledFeatures=[];environmentBlendMode='opaque';visibilityState='visible';referenceSpace=new EventTarget();renderState={};callback=null;
 requestAnimationFrame(callback){this.callback=callback;return 1;}cancelAnimationFrame(){this.callback=null;}
 updateRenderState(value){Object.assign(this.renderState,value);}async requestReferenceSpace(){return this.referenceSpace;}
 async end(){this.dispatchEvent(new Event('end'));}
}
Object.defineProperty(navigator,'xr',{configurable:true,value:{isSessionSupported:async()=>true,requestSession:async()=>{const session=new Session();state.sessions.push(session);return session;}}});
const runtime=state.runtime=await TourRuntime.create(document.querySelector('#stage'));
runtime.onStatus=(text,error)=>state.statuses.push({text,error});
const authored=state.authored=PerformanceSettingsSchema.parse({adaptiveDetail:true,adaptiveTargetFps:30,pixelRatio:.5,radix:{selectedSplatBudget:50000,residentSplatBudget:200000,lodBaseDistance:1000,lodRangeMax:2}});
state.authoredBefore=JSON.stringify(authored);runtime.applyPerformance(authored);
const scene=newScene('test','Adaptive fixture','scan/lod-meta.json');scene.modes=['jumps','fly'];scene.background={type:'solid',color:'#183340'};scene.viewpoints[0].description='An actual viewpoint description remains part of the immersive tour while automatic detail adapts.';
const opposed=newScene('opposed','Two sides','opposed/lod-meta.json');opposed.viewpoints[0].position=[0,1.7,0];
const project=state.project=ProjectSchema.parse({...blankProject(),startScene:'test',scenes:[scene,opposed]});state.projectBefore=JSON.stringify(project);
await runtime.load(project,{assetBaseUrl:'./',sceneUrls:{}},location.href);
runtime.subscribePerformance(s=>state.changes.push(structuredClone(s)));
const sampleDetail=runtime.adaptiveDetail.sample.bind(runtime.adaptiveDetail);
runtime.adaptiveDetail.sample=input=>{
 state.observedTargetFps=input.targetFps;
 return sampleDetail(input);
};
state.snapshot=()=>({observedTargetFps:state.observedTargetFps,ready:runtime.ready,scale:runtime.adaptiveDetailScale,backend:runtime.backend.stats.backend,settings:runtime.backend.settings,budget:runtime.mesh?.stream?.settings.splatBudget,selected:runtime.backend.stats.selected,shown:runtime.backend.stats.shown,loading:runtime.backend.stats.loading,phase:runtime.mesh?.stats.phase,base:runtime.basePerformanceSettings,effective:runtime.performanceSettings,quality:runtime.quality,session:runtime.renderer.xr.getSession()===state.sessions[0],manager:runtime.renderer.xr.constructor.name,eyes:runtime.renderer.xr.getCamera().cameras.length,xrIdentity:state.xrRefs?{renderer:runtime.renderer===state.xrRefs.renderer,camera:runtime.camera===state.xrRefs.camera,rig:runtime.rig===state.xrRefs.rig,manager:runtime.renderer.xr===state.xrRefs.manager}:undefined,menuOpen:runtime.menuOpen,contentOpen:!!runtime.currentPage,sort:{applied:runtime.backend.node.view?.order?.collection===runtime.backend.node.collection,collection:runtime.backend.node.collection.count,order:runtime.backend.node.view?.order?.collection.count,visible:runtime.backend.node.view?.order?.visible,autoSorting:runtime.backend.node.view?.autoSorting,pending:runtime.backend.node.view?.pending?.size,instances:runtime.backend.node.geometry.instanceCount,preparedAt:runtime.backend.node.preparedAt,renderCalls:runtime.renderer.info.render.calls,drawCalls:runtime.renderer.info.render.drawCalls},controller:{average:runtime.adaptiveDetail.average,settledSince:runtime.adaptiveDetail.settledSince,lastTime:runtime.adaptiveDetail.lastTime,context:runtime.adaptiveDetail.context}});
state.alignClock=()=>{
 runtime.last=state.time;
 // Explicit clock jumps already account for elapsed time in feedback.
 // Keep the desktop draw clock aligned so settle() does not count it again.
 if(!runtime.renderer.xr.isPresenting)runtime.lastDesktopDraw=state.time;
};
state.halt=()=>{runtime.renderer.setAnimationLoop(null);state.time=performance.now();state.alignClock();};
state.tick=async(duration,fps)=>{
 const step=1000/fps,frames=Math.ceil(duration/step),before=runtime.adaptiveDetailScale;
 for(let i=0;i<frames;i++){
  state.time+=step;const session=runtime.renderer.xr.getSession();
  if(session){
   const near=session.renderState.depthNear||.05,far=session.renderState.depthFar||20000,head=new THREE.Vector3(0,1.6,0),orientation=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),state.headYaw||0),unit=new THREE.Vector3(1,1,1),views=['left','right'].map((eye,index)=>({eye,transform:{matrix:new THREE.Matrix4().compose(head.clone().add(new THREE.Vector3(index?.032:-.032,0,0).applyQuaternion(orientation)),orientation,unit).elements},projectionMatrix:new THREE.Matrix4().makePerspective(-(index?1.15:1)*near,(index?1:1.15)*near,near,-near,near,far).elements}));
   const pose={views,transform:{matrix:new THREE.Matrix4().compose(head,orientation,unit).elements,position:{x:0,y:1.6,z:0,w:1},orientation:{x:0,y:0,z:0,w:1}}},frame={session,getViewerPose:()=>state.tracking===false?null:pose,getPose:()=>null},callback=session.callback;session.callback=null;if(!callback)throw Error('Actual XR manager callback missing');callback(state.time,frame);
  }else runtime.frame(state.time);
  // CPU sorting completes through a worker/readback. Yield the fixture's task
  // periodically so it is not artificially starved by a synchronous test loop.
  if(i%16===15)await new Promise(resolve=>setTimeout(resolve,0));
 }
 await new Promise(resolve=>setTimeout(resolve,0));
 return {before,after:runtime.adaptiveDetailScale,...state.snapshot()};
};
state.settle=async()=>{
 for(let i=0;i<3;i++){
  await state.tick(1000/60,60);
  const started=performance.now();while(runtime.backend.node.view?.autoSorting){if(performance.now()-started>10000)throw Error('CPU sort did not publish during adaptive fixture');await new Promise(resolve=>setTimeout(resolve,5));}
 }
 return state.snapshot();
};
state.feedback=async(duration,fps,fadeEvery=0)=>{
 const start=state.time;while(state.time-start<duration){const step=1000/(typeof fps==='function'?fps(runtime.adaptiveDetailScale):fps);state.time+=step;const opacity=fadeEvery&&(state.time-start)%fadeEvery<220?.95:0;runtime.updateAdaptivePerformance(state.time,step,runtime.renderer.xr.isPresenting,runtime.xrInputSuspended,opacity);}
 if(!runtime.renderer.xr.isPresenting)state.alignClock();
 return state.settle();
};
state.feedbackMisses=async(duration,period)=>{
 const start=state.time;let nextMiss=start+period;
 while(state.time-start<duration){let step=1000/90;if(state.time>=nextMiss){step*=2;nextMiss+=period;}state.time+=step;runtime.updateAdaptivePerformance(state.time,step,runtime.renderer.xr.isPresenting,runtime.xrInputSuspended,0);}
 return state.settle();
};
state.opposedSelection=()=>{
 const stream=runtime.mesh?.stream;
 const objects=stream?.inspect().objects.map(({file,level,count})=>({file:new URL(stream.tree.files[file]).pathname,level,count}))??[];
 return {objects,presented:runtime.mesh?runtime.backend.hasPresented(runtime.mesh):false,visible:runtime.backend.stats.visible,guardedFloor:runtime.backend.stats.guardedCoverageSplats};
};
state.opposedPixels=async()=>{
 const {gl}=runtime.renderer.backend,layer=runtime.renderer.xr.getSession().renderState.baseLayer;
 const {framebufferWidth:width,framebufferHeight:height}=layer;
 const read=()=>{
  const previous=gl.getParameter(gl.READ_FRAMEBUFFER_BINDING),pixels=new Uint8Array(width*height*4);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER,layer.framebuffer);
  try{gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);}
  finally{gl.bindFramebuffer(gl.READ_FRAMEBUFFER,previous);}
  return pixels;
 };
 // The arrival fade runs on the wall clock while this fixture's frames do not.
 // Let it finish and draw once more, or a fast renderer is sampled mid-fade.
 while(performance.now()<runtime.fadeUntil)await new Promise(resolve=>setTimeout(resolve,10));
 await state.tick(1000/90,90);
 const shown=read();
 runtime.backend.node.visible=false;
 let hidden;
 try{await state.tick(1000/90,90);hidden=read();}
 finally{runtime.backend.node.visible=true;await state.tick(1000/90,90);}
 return runtime.renderer.xr.getCamera().cameras.map(({viewport})=>{
  let count=0,sumY=0;
  for(let y=viewport.y;y<viewport.y+viewport.w;y++)for(let x=viewport.x;x<viewport.x+viewport.z;x++){
   const at=(y*width+x)*4;
   if(Math.abs(shown[at]-hidden[at])+Math.abs(shown[at+1]-hidden[at+1])+Math.abs(shown[at+2]-hidden[at+2])<24)continue;
   count++;sumY+=y+.5;
  }
  return {count,relativeY:sumY/count-viewport.y-viewport.w/2};
 });
};
state.startXR=async()=>{runtime.renderer.backend.makeXRCompatible=async()=>{};runtime.renderer.setAnimationLoop((time,frame)=>runtime.frame(time,frame));await runtime.enterXR();state.xrRefs={renderer:runtime.renderer,camera:runtime.camera,rig:runtime.rig,manager:runtime.renderer.xr};const before=state.time;state.time=Math.max(state.time,performance.now());if(state.time<before||state.time<(runtime.mesh?.stream?.selectedAt||0))throw Error('The isolated cadence clock must remain monotonic across XR entry');runtime.last=state.time;};
state.reset=patch=>{runtime.adaptiveDesktop=false;runtime.desktopSustainedBudget=undefined;runtime.applyPerformance({...state.authored,...patch,radix:{...state.authored.radix,...patch?.radix}});runtime.loading=null;runtime.firstDisplay=undefined;runtime.fadeUntil=0;runtime.blocked=false;runtime.menuOpen=false;runtime.setEditing(false);runtime.flight=undefined;runtime.currentPage=null;runtime.preparingMode=false;runtime.colliderLoading=false;state.time=Math.max(state.time,performance.now());state.alignClock();};
state.ready=true;
`);
await build({entryPoints:{harness:path.join(output,'harness.ts'),'navigation.worker':'src/navigation.worker.ts','paged-physics.worker':'src/paged-physics.worker.ts'},outdir:output,bundle:true,splitting:true,format:'esm',platform:'browser',target:'es2022',logLevel:'silent',plugins:[{name:'isolated-urls',setup(builder){
 builder.onResolve({filter:/^@dimforge\/rapier3d-compat\?url&no-inline$/},()=>({path:'physics-url',namespace:'fixture'}));
 builder.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export default "./unused-physics.mjs"',loader:'js'}));
 builder.onLoad({filter:/[\\/](walking-routes|paged-collider)\.ts$/},async({path:source})=>({contents:(await fs.readFile(source,'utf8')).replaceAll('./navigation.worker.ts','./navigation.worker.js').replaceAll('./paged-physics.worker.ts','./paged-physics.worker.js'),loader:'ts',resolveDir:path.dirname(source)}));
 }}]});
const {server,url}=await startServer({root:output}),report={output,scope:'Controlled cadence through actual production feedback and Radix backend, with raw-interval production-frame probe; synthetic assets and headset hardware boundary only.',backends:[]};let browser;
const watchdog=setTimeout(()=>{console.error('Adaptive regression exceeded its180-second bound');void browser?.close();},180000);
try{
 // Windows headless ANGLE's automatic SwiftShader path can leave Dawn with no
 // WebGPU adapters. Keep the two software APIs explicit: D3D11 WARP for ANGLE,
 // Vulkan SwiftShader for actual WebGPU. These flags affect this fixture only.
 const launchOptions={...(process.env.SPARK_BROWSER_EXECUTABLE?{executablePath:process.env.SPARK_BROWSER_EXECUTABLE}:{channel:process.env.SPARK_TEST_BROWSER_CHANNEL==='bundled'?undefined:process.env.SPARK_TEST_BROWSER_CHANNEL||'msedge'}),headless:true,timeout:30000,args:['--enable-automation','--enable-webgl','--enable-unsafe-webgpu',...(process.env.RADIX_BACKEND_HARDWARE==='1'?[]:['--enable-unsafe-swiftshader','--use-webgpu-adapter=swiftshader',...(process.platform==='win32'?['--use-angle=d3d11-warp']:[])])]};
 report.launch={selection:launchOptions.executablePath?'explicit executable':launchOptions.channel||'bundled Chromium',channel:launchOptions.channel??null,requestedExecutable:launchOptions.executablePath??(launchOptions.channel?null:chromium.executablePath()),headless:launchOptions.headless,args:launchOptions.args,hardwareAllowed:process.env.RADIX_BACKEND_HARDWARE==='1'};
 browser=await chromium.launch(launchOptions);report.browser=browser.version();
 // Capture the browser's own GPU diagnosis before constructing any renderer.
 // This distinguishes a missing test adapter from a feedback regression while
 // retaining the strict actual-backend assertions below.
 let browserCdp;
 try{
  browserCdp=await browser.newBrowserCDPSession();
  try{const command=await browserCdp.send('Browser.getBrowserCommandLine');report.launch.actualExecutable=command.arguments?.[0]??null;}
  catch(error){report.commandLineDiagnosticsError={name:error.name??'Error',message:error.message??String(error)};}
  try{report.gpuSystemInfo=(await browserCdp.send('SystemInfo.getInfo')).gpu;}
  catch(error){report.gpuSystemInfoError={name:error.name??'Error',message:error.message??String(error)};}
 }catch(error){report.browserDiagnosticsError={name:error.name??'Error',message:error.message??String(error)};}
 finally{await browserCdp?.detach().catch(()=>{});}
 await fs.writeFile(path.join(output,'result.json'),JSON.stringify(report,null,2));
 console.log('Adaptive browser: '+JSON.stringify({version:report.browser,...report.launch}));
 for(const backend of ['webgpu','webgpu-gl']){
  const page=await browser.newPage({viewport:{width:256,height:128}});page.setDefaultTimeout(30000);const errors=[],messages=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(['warning','error'].includes(m.type()))messages.push(m.text());});const results={backend,cases:[],messages};report.backends.push(results);
  const record=async(name,result)=>{results.cases.push({name,...result});console.log(backend+': '+name+'; scale='+result.scale+', budget='+result.budget+', selected='+result.selected);return result;};
  await page.goto(url+'index.html?radixBackend='+backend);await page.waitForFunction(()=>test?.ready&&test.runtime.ready&&test.runtime.backend.stats.loading===0);await page.evaluate(()=>test.halt());
  results.gpu=await page.evaluate(async()=>{
   const info=value=>value?{vendor:value.vendor,architecture:value.architecture,device:value.device,description:value.description,isFallbackAdapter:value.isFallbackAdapter}:null;
   const actual=test.runtime.renderer.backend,device=actual.device,gl=actual.gl;
   const renderer={backend:test.runtime.backend.stats.backend,isWebGPUBackend:actual.isWebGPUBackend===true,device:device?{adapterInfo:info(device.adapterInfo),features:[...device.features],limits:{maxBufferSize:device.limits.maxBufferSize,maxStorageBufferBindingSize:device.limits.maxStorageBufferBindingSize,maxComputeWorkgroupStorageSize:device.limits.maxComputeWorkgroupStorageSize}}:null};
   if(gl){const debug=gl.getExtension('WEBGL_debug_renderer_info');renderer.webgl={vendor:gl.getParameter(gl.VENDOR),renderer:gl.getParameter(gl.RENDERER),unmaskedVendor:debug?gl.getParameter(debug.UNMASKED_VENDOR_WEBGL):null,unmaskedRenderer:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):null};}
   const adapters=[];
   for(const options of [{featureLevel:'compatibility',xrCompatible:true},{featureLevel:'compatibility',xrCompatible:false},{}]){
    const result={options};adapters.push(result);
    try{
     const adapter=await navigator.gpu?.requestAdapter(options);result.adapter=info(adapter?.info);
     if(adapter){let candidate;try{candidate=await adapter.requestDevice();result.requestDevice={success:true,adapterInfo:info(candidate.adapterInfo),features:[...candidate.features]};}catch(error){result.requestDevice={success:false,name:error.name??'Error',message:error.message??String(error)};}finally{candidate?.destroy();}}
    }catch(error){result.error={name:error.name??'Error',message:error.message??String(error)};}
   }
   return {available:!!navigator.gpu,renderer,adapters};
  });
  await fs.writeFile(path.join(output,'result.json'),JSON.stringify(report,null,2));
  let state=await page.evaluate(async()=>{test.reset({});return test.settle();});await record('Initial actual backend and coverage',state);assert.equal(state.backend,backend,'This fixture requires the actual '+backend+' renderer; received '+state.backend+'. Browser, GPU service, renderer device and candidate-adapter diagnostics are recorded in result.json.');assert.equal(state.scale,1);const original=state.selected;assert.ok(original>12500,'actual scene exceeds adaptive minimum budget');
  await record('Real SOG scene starts at authored budget',state);
  // The fixture holds 32,768 splats under a 50,000 budget. A cut is taken from
  // what is drawn, so the first one removes a quarter of the scene.
  const firstCut=32768/50000*.75,secondCut=firstCut*.75;
  state=await page.evaluate(()=>test.feedback(7000,20));assert.equal(state.scale,firstCut);assert.equal(state.budget,24576);assert.equal(state.base.radix.selectedSplatBudget,50000);await record('20 FPS below30 target reduces actual stream budget',state);
  assert.deepEqual(await page.evaluate(()=>test.runtime.mesh.stream.settings.coverage),{mode:'whole-scene-with-allowance',authoredBudget:50000},'reduced desktop selection receives the authored ceiling');
  // Exercise the reported-pending-work gate independently of network timing;
  // all fixture files are local. Initial-cover loading is checked separately.
  state=await page.evaluate(()=>{test.runtime.mesh.stream.stats.loading=3;return test.feedback(9000,24);});assert.equal(state.scale,secondCut,'reported refinement does not suppress a beneficial adjustment');assert.ok(state.selected<original,'actual LoD selection decreases, not just UI metadata');await record('Pending refinement count is not a feedback eligibility gate',state);
  state=await page.evaluate(()=>test.feedback(20000,24));assert.equal(state.scale,firstCut);assert.equal(state.budget,24576);await record('An ineffective second cut restores the last beneficial budget',state);
  // The budget a device sustained belongs to the device. Changed settings or
  // another scene start from it instead of from the full authored budget.
  state=await page.evaluate(()=>{test.runtime.applyPerformance({...test.authored,radix:{...test.authored.radix,selectedSplatBudget:80000}});return test.snapshot();});
  assert.equal(state.budget,24576);assert.ok(Math.abs(state.scale-24576/80000)<1e-9);await record('A larger authored budget starts at the budget the device sustained',state);
  state=await page.evaluate(()=>{test.runtime.applyPerformance(test.authored);return test.snapshot();});
  assert.equal(state.budget,24576);assert.ok(Math.abs(state.scale-firstCut)<1e-9);await record('Changed settings keep the sustained budget',state);
  state=await page.evaluate(async()=>{
   // Let the selection return to the whole scene: a cut is taken from what is drawn.
   test.reset({});
   for(let i=0;i<400&&test.snapshot().shown<32768;i++){await test.tick(50,60);await new Promise(resolve=>setTimeout(resolve,10));}
   const trial=await test.feedback(7000,20);
   Object.defineProperty(document,'hidden',{configurable:true,value:true});
   try{
    document.dispatchEvent(new Event('visibilitychange'));
    return {...test.snapshot(),trialBudget:trial.budget};
   }finally{
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
   }
  });
  assert.equal(state.trialBudget,24576);
  assert.equal(state.scale,1);
  assert.equal(state.budget,50000,'losing visibility during a trial immediately restores the last verified stream budget');
  await record('Desktop visibility loss rolls back an unfinished budget trial before the next frame',state);
  state=await page.evaluate(async()=>{test.reset({});await test.tick(14000,.5);return test.settle();});assert.ok(state.scale<1,'repeated two-second render intervals must trial a detail reduction');assert.ok(state.budget<50000);await record('Sustained visible half-FPS cadence trials a reduced budget',state);
  // Restore each individual gate and restart feedback before the next probe.
  for(const gate of ['loading','editing','blocked','menuOpen']){
   state=await page.evaluate(gate=>{test.reset({});if(gate==='loading')test.runtime.loading={sceneId:'test'};else test.runtime[gate]=true;return test.feedback(8000,20);},gate);assert.equal(state.scale,1,gate+' excludes the sample window');await record('Excludes '+gate,state);
  }
  state=await page.evaluate(()=>{test.reset({adaptiveDetail:false});return test.feedback(15000,20);});assert.equal(state.scale,1);assert.equal(state.budget,50000);await record('Opt-out retains authored budget',state);
  state=await page.evaluate(()=>{test.reset({});return test.feedback(60000,scale=>10/scale**.65);});assert.equal(state.scale,.25);assert.equal(state.budget,12500);assert.ok(state.selected>=8192,'mandatory available coarse coverage remains visible');await record('Bounded beneficial reductions retain source coverage',state);
  state=await page.evaluate(()=>test.feedback(55000,60));assert.equal(state.scale,1);assert.equal(state.budget,50000);await record('Healthy cadence cautiously restores authored budget',state);
  assert.deepEqual(await page.evaluate(()=>test.runtime.mesh.stream.settings.coverage),{mode:'whole-scene'},'full desktop detail clears the temporary allowance');
  state=await page.evaluate(()=>{test.reset({radix:{lodRangeMin:0,lodRangeMax:0}});return test.feedback(60000,20);});assert.equal(state.scale,1);assert.equal(state.budget,50000);assert.equal(state.selected,32768,'authored sole available level retains coverage');await record('A reduction with no frame-time benefit restores authored detail',state);
  assert.deepEqual(await page.evaluate(()=>[JSON.stringify(test.authored)===test.authoredBefore,JSON.stringify(test.project)===test.projectBefore]),[true,true],'feedback never edits saved preset or scene data');
  if(backend==='webgpu-gl'){
   state=await page.evaluate(async()=>{test.reset({radix:{selectedSplatBudget:5000000,residentSplatBudget:8000000}});await test.startXR();return test.snapshot();});assert.equal(state.scale,.15);assert.equal(state.budget,750000);assert.equal(state.base.radix.selectedSplatBudget,5000000);assert.equal(state.session,true);await record('Entering actual XR from High detail immediately seeds750k before its first frame',state);
   state=await page.evaluate(()=>{test.reset({});return test.feedback(8000,60);});assert.equal(state.manager,'XRManager');assert.equal(state.eyes,2);assert.equal(state.session,true);assert.ok(state.scale<1,'60 FPS meets desktop30 goal but not the real90Hz session goal');assert.equal(state.observedTargetFps,90);await record('Actual Three stereo session uses headset90Hz goal',state);
   state=await page.evaluate(()=>{test.reset({});test.sessions[0].frameRate=undefined;return test.feedback(8000,50);});assert.ok(state.scale<1);assert.equal(state.observedTargetFps,72);assert.equal(state.session,true);await record('Headset without reported refresh uses72Hz goal in the same session',state);
   state=await page.evaluate(()=>{test.reset({radix:{selectedSplatBudget:5000000,residentSplatBudget:8000000}});return test.snapshot();});assert.equal(state.scale,.15);assert.equal(state.budget,750000);assert.equal(state.base.radix.selectedSplatBudget,5000000);assert.equal(state.settings.residentSplatBudget,8000000);await record('High detail during XR starts at temporary750k selection instead of a full5M request',state);
   state=await page.evaluate(()=>test.feedback(2000,20));assert.ok(state.scale<=.075);assert.ok(state.budget<=375000);await record('Sustained immersive overload reduces the seeded ceiling within two seconds',state);
   assert.deepEqual(await page.evaluate(()=>test.runtime.mesh.stream.settings.coverage),{mode:'guarded-view'},'immersive feedback retains its stereo coverage policy');
   state=await page.evaluate(()=>test.feedback(12000,20));assert.equal(state.scale,.01);assert.equal(state.budget,50000);assert.equal(state.session,true);assert.deepEqual(state.xrIdentity,{renderer:true,camera:true,rig:true,manager:true});await record('XR feedback passes the old quarter-budget floor without replacing its session or renderer',state);
   state=await page.evaluate(()=>{test.reset({});test.runtime.toggleMenu();return test.feedback(2300,20);});assert.equal(state.menuOpen,true);assert.ok(state.scale<1,'immersive menu rendering remains actual headset load');assert.equal(state.session,true);await record('Automatic detail remains active behind an open XR menu',state);
   state=await page.evaluate(()=>{test.reset({});test.runtime.jump(test.runtime.active.entry,false);test.runtime.openViewDetails();return test.feedback(2300,20);});assert.equal(state.contentOpen,true);assert.equal(state.menuOpen,true);assert.ok(state.scale<1,'immersive description rendering must not indefinitely suspend automatic detail');assert.equal(state.session,true);await record('Automatic detail remains active behind actual XR viewpoint content',state);
   state=await page.evaluate(()=>{test.reset({});test.sessions[0].frameRate=90;return test.feedback(20000,20);});await record('XR budget feedback stops at the whole-scene coarse reference',state);assert.equal(state.scale,8192/50000);assert.equal(state.budget,8192);assert.ok(state.selected<original);assert.ok(state.shown>=8192,'this all-forward fixture retains every coarse range');
   state=await page.evaluate(()=>test.feedback(55000,90,5000));assert.ok(state.budget>8192,'brief teleport-sized fades cannot erase all recovery evidence');assert.ok(state.selected>8192,'healthy delivery with repeated fades must refine actual production LoD selection');assert.equal(state.session,true);assert.deepEqual(state.xrIdentity,{renderer:true,camera:true,rig:true,manager:true});await record('Healthy XR recovery refines real imagery despite repeated220ms fades',state);
   state=await page.evaluate(()=>{test.reset({});return test.feedback(20000,20);});assert.equal(state.budget,8192);
   state=await page.evaluate(()=>test.feedbackMisses(65000,2000));assert.ok(state.budget>8192,'occasional missed refreshes cannot hold the source at its entry floor');assert.ok(state.selected>8192,'actual LoD selection must refine without requiring perfect refresh delivery');assert.equal(state.session,true);assert.deepEqual(state.xrIdentity,{renderer:true,camera:true,rig:true,manager:true});await record('One missed90Hz refresh every two seconds still permits actual detail recovery',state);
   state=await page.evaluate(()=>{test.reset({radix:{lodRangeMin:0,lodRangeMax:0}});return test.feedback(20000,20);});assert.equal(state.budget,32768);assert.equal(state.selected,32768);await record('Authored single-level XR range uses its effective coverage floor',state);
   state=await page.evaluate(()=>{test.reset({});test.sessions[0].visibilityState='visible-blurred';return test.feedback(10000,20);});assert.equal(state.scale,1,'system-menu suspension cannot lower scene budget');await record('XR system-menu suspension excludes samples',state);
   // At 100 FPS, 800 ms of real tracked callbacks would complete the next
   // recovery window. Run the same timeline with the viewer pose missing.
   // The last tracked frames and both sides of the interruption go through
   // Three's actual XR animation callback and the production runtime loop.
   for(const loseTracking of [false,true]){
    const sample=await page.evaluate(async loseTracking=>{
     test.sessions[0].visibilityState='visible';
     test.reset({radix:{selectedSplatBudget:4_000_000,residentSplatBudget:8_000_000}});
     const runtime=test.runtime;
     const read=()=>({
      scale:runtime.adaptiveDetailScale,
      drawn:runtime.backend.stats.frames,
      history:runtime.framePerformance.snapshot(test.time),
     });
     await test.tick(10,100);
     for(let elapsed=0;elapsed<8370;elapsed+=10){
      test.time+=10;
      runtime.updateAdaptivePerformance(test.time,10,true,false,0);
     }
     runtime.last=test.time;
     await test.tick(20,100);
     const before=read();
     test.tracking=!loseTracking;
     await test.tick(800,100);
     const during=read();
     test.tracking=true;
     await test.tick(10,100);
     const first=read();
     await test.tick(10,100);
     return {before,during,first,second:read(),...test.snapshot()};
    },loseTracking);
    assert.equal(sample.before.scale,.1875);
    assert.equal(sample.before.history.recording,true);
    assert.equal(sample.session,true);
    if(loseTracking){
     assert.equal(sample.during.drawn,sample.before.drawn);
     assert.equal(sample.during.history.recording,false);
     assert.equal(sample.first.drawn,sample.before.drawn+1);
     assert.equal(sample.first.history.sampleCount,sample.before.history.sampleCount);
     assert.equal(sample.second.history.sampleCount,sample.before.history.sampleCount+1);
     assert.equal(sample.first.scale,.1875,'untracked callbacks cannot fund a detail increase on return');
     assert.equal(sample.second.scale,.1875);
    }else{
     assert.ok(sample.during.drawn>sample.before.drawn);
     assert.equal(sample.first.scale,.2375,'the same interval with tracking earns a recovery step');
    }
    await record(loseTracking?'Tracking loss interrupts both the frame graph and automatic detail':'Continuous tracked delivery earns recovery at the same cadence',sample);
   }
   await page.evaluate(()=>{test.sessions[0].visibilityState='visible';test.reset({});void test.runtime.selectScene('opposed');});
   async function pumpUntil(check,label){
    const deadline=Date.now()+15000;
    do{
     // A neutral 85 FPS lies within the 90 Hz controller's hold band. The
     // stream and worker can settle without earning another recovery step.
     await page.evaluate(()=>test.tick(1000/85,85));
     if(await page.evaluate(check))return;
    }while(Date.now()<deadline);
    const last=await page.evaluate(()=>({snapshot:test.snapshot(),selection:test.opposedSelection(),status:test.runtime.status}));
    throw Error('Stereo selection timed out: '+label+' '+JSON.stringify(last));
   }
   await pumpUntil(()=>test.runtime.ready&&test.runtime.active?.id==='opposed','new scene');
   const guardedFloor=opposedLevels[2],wholeSceneFloor=2*guardedFloor;
   state=await page.evaluate(()=>test.feedback(20000,20));
   assert.equal(state.budget,guardedFloor,'sustained overload reaches the retained side’s coarse floor');
   assert.equal(state.selected,guardedFloor);
   await record('Opposed geometry under overload reaches the guarded side’s coarse floor',state);
   state=await page.evaluate(()=>test.feedback(11000,90));
   const tightBudget=state.budget;
   assert.ok(tightBudget>guardedFloor&&tightBudget<wholeSceneFloor,'one healthy recovery step leaves a tight budget for visible fine detail');
   for(const [side,yaw] of [['front',0],['back',Math.PI]]){
    await page.evaluate(yaw=>test.headYaw=yaw,yaw);
    await pumpUntil(()=>{
     const {objects,presented,visible}=test.opposedSelection(),side=test.headYaw?'back':'front';
     const sidePath='/'+side+'/';
     return objects.some(o=>o.level<2&&o.file.includes(sidePath))&&objects.every(o=>o.file.includes(sidePath))&&presented&&visible>0&&test.runtime.backend.stats.loading===0;
    },side);
    state=await page.evaluate(()=>({...test.snapshot(),selection:test.opposedSelection()}));
    assert.equal(state.budget,tightBudget);assert.ok(state.selected<=state.budget);assert.ok(state.shown<=state.budget);
    assert.equal(state.selection.guardedFloor,guardedFloor);
    assert.equal(state.session,true);assert.equal(state.eyes,2);assert.equal(state.sort.applied,true);
    state.projectedPixels=await page.evaluate(()=>test.opposedPixels());
    assert.equal(state.projectedPixels.length,2);
    assert.ok(state.projectedPixels.every(eye=>eye.count>20&&eye.relativeY*(side==='front'?-1:1)>3),JSON.stringify({side,pixels:state.projectedPixels}));
    await record('A tight immersive budget draws finer detail facing '+side+' in the same session',state);
   }
   await page.evaluate(async()=>{test.sessions[0].visibilityState='visible';await test.sessions[0].end();test.runtime.renderer.setAnimationLoop(null);});
  }
  assert.deepEqual(errors,[]);results.errors=errors;results.pass=true;await page.evaluate(()=>test.runtime.dispose());await page.close();
 }
 report.pass=true;await fs.writeFile(path.join(output,'result.json'),JSON.stringify(report,null,2));console.log('PASS: adaptive Radix production-frame/selection/coverage and headset goal integration; '+output);
}catch(error){report.error=String(error);report.failure={name:error.name??'Error',message:error.message??String(error),...(error.code?{code:error.code}:{}),...(error.actual!==undefined?{actual:error.actual}:{}),...(error.expected!==undefined?{expected:error.expected}:{})};await fs.writeFile(path.join(output,'result.json'),JSON.stringify(report,null,2));throw error;}
finally{clearTimeout(watchdog);await browser?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
