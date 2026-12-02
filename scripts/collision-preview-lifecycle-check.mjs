import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
import {sogLodFixture} from '../tests/sog-fixtures.mjs';
import {encodeCollisionTile,collisionCellId,collisionTileBounds,collisionSha256} from '../shared/paged-collision.mjs';
const {startServer}=createRequire(import.meta.url)('../desktop/server.cjs'),baseline=process.env.SPARK_COLLISION_LIFECYCLE_BASELINE==='1';
const output=path.resolve('test-output','collision preview lifecycle '+Date.now());await fs.mkdir(output,{recursive:true});
for(const[name,bytes]of Object.entries(sogLodFixture().files)){const file=path.join(output,'scan',name);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,bytes);}
await fs.mkdir(path.join(output,'physics'),{recursive:true});
const manifest={format:'spark-tour-collision',version:1,representation:'allowed-space',detail:.2,tileCells:40,tileSize:8,coordinateSystem:'generation',sourceTransform:{position:[0,0,0],rotation:[0,0,0],scale:1},bounds:{min:[0,0,0],max:[32,8,8]},tiles:[]};
for(let x=0;x<4;x++){const coord=[x,0,0],occupied=[];for(let a=0;a<40;a++)for(let b=0;b<15;b++)for(let c=0;c<40;c++)occupied.push(collisionCellId(a,b,c,40));const bytes=encodeCollisionTile({coord,tileCells:40,occupied}),url=x+'_0_0.scv';await fs.writeFile(path.join(output,'physics',url),bytes);manifest.tiles.push({key:coord.join(','),coord,url,bytes:bytes.length,sha256:await collisionSha256(bytes),bounds:collisionTileBounds(coord,8),voxels:occupied.length});}
await fs.writeFile(path.join(output,'physics/scene.collision.json'),JSON.stringify(manifest));
await fs.copyFile(path.resolve('node_modules/@dimforge/rapier3d-compat/dist/rapier.mjs'),path.join(output,'rapier.mjs'));await fs.copyFile(path.resolve('node_modules/@recast-navigation/wasm/dist/recast-navigation.wasm.wasm'),path.join(output,'recast-navigation.wasm.wasm'));
await fs.writeFile(path.join(output,'index.html'),'<!doctype html><link rel="icon" href="data:,"><style>html,body,#stage{width:100%;height:100%;margin:0;overflow:hidden}</style><div id="stage"></div><script type="module" src="./harness.js"></script>');
await fs.writeFile(path.join(output,'harness.ts'),String.raw`
import * as THREE from 'three';
import {TourRuntime} from '../../src/runtime';
import {blankProject,newScene,ProjectSchema} from '../../shared/project.mjs';
const state=window.test={ready:false,statuses:[],held:[],hold:false,steps:0,workerReplies:0};
Object.defineProperty(globalThis,'XRWebGLBinding',{configurable:true,value:undefined});
const NativeWorker=globalThis.Worker;
// Hold replies from a REAL surface worker, after it has computed valid meshes.
// This models entering Preview while a previously requested patch finishes.
globalThis.Worker=class extends NativeWorker {
 constructor(url,options){super(url,options);this.surface=String(url).includes('paged-physics.worker');}
 set onmessage(listener){super.onmessage=event=>{if(this.surface&&event.data?.id){state.workerReplies++;if(state.hold){state.held.push(()=>listener(event));return;}}listener(event);};}
};
const runtime=state.runtime=await TourRuntime.create(document.querySelector('#stage'));runtime.onStatus=(text,error)=>state.statuses.push({text,error});runtime.setEditing(true);
const scene=newScene('a','Collision lifecycle','scan/lod-meta.json');scene.collider='physics/scene.collision.json';scene.modes=['jumps','fly','explore'];scene.viewpoints[0].position=[4,1.7,4];scene.viewpoints.push({...structuredClone(scene.viewpoints[0]),id:'far',name:'Far view',position:[20,1.7,4]});scene.background={type:'solid',color:'#183340'};
state.project=ProjectSchema.parse({...blankProject(),scenes:[scene],startScene:'a'});await runtime.load(state.project,{assetBaseUrl:'./',sceneUrls:{}},location.href);runtime.showCollider(true);
state.identity={renderer:runtime.renderer,canvas:runtime.renderer.domElement,camera:runtime.camera,rig:runtime.rig,world:runtime.world,paged:runtime.pagedCollider};
const nativeStep=runtime.world.step.bind(runtime.world);runtime.world.step=(...args)=>{state.steps++;return nativeStep(...args);};
state.release=()=>{const replies=state.held.splice(0);for(const reply of replies)reply();return replies.length;};
state.pick=async()=>{const hit=await runtime.pagedCollider.raycast(new THREE.Ray(new THREE.Vector3(4,1.7,4),new THREE.Vector3(0,-1,0)));return hit?.point.toArray();};
state.snapshot=()=>({mode:runtime.mode,editing:runtime.editing,steps:state.steps,held:state.held.length,replies:state.workerReplies,paused:runtime.pagedCollider.paused,pending:runtime.pagedCollider.requests.size,leaseCount:runtime.pagedCollider.leases.size,physicsChunks:runtime.pagedCollider.physicsChunks,triangles:runtime.pagedCollider.physicsTriangles,wireVisible:runtime.collider.visible,overviewVisible:runtime.pagedCollider.overview.group.visible,status:runtime.status,identities:Object.fromEntries(Object.entries(state.identity).map(([key,value])=>[key,key==='paged'?runtime.pagedCollider===value:key==='canvas'?runtime.renderer.domElement===value:runtime[key]===value]))});
state.startXR=async()=>{
 globalThis.XRWebGLLayer=class {
  constructor(session,gl,options){this.framebufferWidth=800;this.framebufferHeight=600;this.ignoreDepthValues=true;this.fixedFoveation=0;this.framebuffer=gl.createFramebuffer();this.texture=gl.createTexture();this.depth=gl.createRenderbuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,this.framebuffer);gl.bindTexture(gl.TEXTURE_2D,this.texture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,800,600,0,gl.RGBA,gl.UNSIGNED_BYTE,null);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,this.texture,0);gl.bindRenderbuffer(gl.RENDERBUFFER,this.depth);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,800,600);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,this.depth);if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('XR framebuffer incomplete');gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.bindTexture(gl.TEXTURE_2D,null);gl.bindRenderbuffer(gl.RENDERBUFFER,null);}
  getViewport(view){return{x:view.eye==='left'?0:400,y:0,width:400,height:600};}
 };
 class Session extends EventTarget {inputSources=[];enabledFeatures=[];environmentBlendMode='opaque';visibilityState='visible';referenceSpace=new EventTarget();renderState={};callback=null;ended=0;requestAnimationFrame(callback){this.callback=callback;return 1;}cancelAnimationFrame(){this.callback=null;}updateRenderState(value){Object.assign(this.renderState,value);}async requestReferenceSpace(){return this.referenceSpace;}async end(){this.ended++;this.dispatchEvent(new Event('end'));}}
 Object.defineProperty(navigator,'xr',{configurable:true,value:{isSessionSupported:async()=>true,requestSession:async()=>state.session=new Session()}});
 // Only the absent physical headset boundary is simulated. Three's XRManager,
 // getSession/getCamera/updateCamera, stereo rendering and physics stay real.
 runtime.renderer.backend.makeXRCompatible=async()=>{};runtime.renderer.setAnimationLoop((time,frame)=>runtime.frame(time,frame));await runtime.enterXR();state.xrManager=runtime.renderer.xr;state.xrArray=runtime.renderer.xr.getCamera();
};
state.tickXR=(frames=1)=>{for(let i=0;i<frames;i++){const session=runtime.renderer.xr.getSession(),callback=session?.callback;if(!callback)throw Error('Missing actual XRManager frame callback');session.callback=null;const near=session.renderState.depthNear||.05,far=session.renderState.depthFar||20000,projection=new THREE.Matrix4().makePerspective(-near,near,near,-near,near,far),quaternion=new THREE.Quaternion(),scale=new THREE.Vector3(1,1,1),head=new THREE.Vector3(.1,1.6,.15),views=['left','right'].map((eye,index)=>({eye,transform:{matrix:new THREE.Matrix4().compose(head.clone().add(new THREE.Vector3(index?.032:-.032,0,0)),quaternion,scale).elements},projectionMatrix:projection.elements})),pose={views,transform:{matrix:new THREE.Matrix4().compose(head,quaternion,scale).elements,position:{...head,w:1},orientation:{...quaternion}}};callback(Math.max(runtime.last,performance.now())+1000/72,{session,getViewerPose:()=>pose,getPose:()=>null});}return{session:runtime.renderer.xr.getSession()===state.session,manager:runtime.renderer.xr===state.xrManager,array:runtime.renderer.xr.getCamera()===state.xrArray,eyes:runtime.renderer.xr.getCamera().cameras.length,ended:state.session.ended};};
state.ready=true;
`);
await build({entryPoints:{harness:path.join(output,'harness.ts'),'navigation.worker':'src/navigation.worker.ts','paged-physics.worker':'src/paged-physics.worker.ts'},outdir:output,bundle:true,splitting:true,format:'esm',platform:'browser',target:'es2022',logLevel:'silent',plugins:[{name:'isolated-urls',setup(builder){builder.onResolve({filter:/^@dimforge\/rapier3d-compat\?url&no-inline$/},()=>({path:'physics-url',namespace:'fixture'}));builder.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export default "./rapier.mjs"',loader:'js'}));if(baseline)builder.onLoad({filter:/[\\/]runtime\.ts$/},({path:source})=>({contents:execFileSync('git',['show','HEAD:src/runtime.ts'],{encoding:'utf8'}),loader:'ts',resolveDir:path.dirname(source)}));builder.onLoad({filter:/[\\/](walking-routes|paged-collider)\.ts$/},async({path:source})=>({contents:(baseline&&source.endsWith('paged-collider.ts')?execFileSync('git',['show','HEAD:src/paged-collider.ts'],{encoding:'utf8'}):await fs.readFile(source,'utf8')).replaceAll('./navigation.worker.ts','./navigation.worker.js').replaceAll('./paged-physics.worker.ts','./paged-physics.worker.js'),loader:'ts',resolveDir:path.dirname(source)}));}}]});
const {server,url}=await startServer({root:output}),errors=[],report={output,cases:[]};let browser,page;
try{
 browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL==='bundled'?undefined:process.env.SPARK_TEST_BROWSER_CHANNEL||'msedge',headless:true,timeout:30000,args:['--enable-webgl','--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--use-angle=swiftshader']});page=await browser.newPage({viewport:{width:800,height:600}});page.setDefaultTimeout(30000);page.on('pageerror',error=>errors.push(error.message));await page.goto(url+'index.html?radixBackend=webgpu-gl');await page.waitForFunction(()=>window.test?.ready);
 const record=async name=>{const state=await page.evaluate(()=>test.snapshot());assert.ok(Object.values(state.identities).every(Boolean),name+': runtime identities survive');report.cases.push({name,state});return state;};
 let state=await record('Editor has real nearby collision surfaces and visible wireframe');assert.ok(state.physicsChunks>0&&state.triangles>0&&state.wireVisible&&!state.paused);
 if(baseline){await page.evaluate(()=>{test.runtime.setEditing(false);test.runtime.applyViewPose({position:[12,1.7,4],rotation:[0,0,0]});});const before=await page.evaluate(()=>({steps:test.steps,replies:test.workerReplies}));await page.evaluate(()=>test.runtime.jump('far',false));await page.waitForFunction(before=>test.workerReplies>before.replies,before);await page.waitForFunction(()=>!test.runtime.pagedCollider.work);state=await record('Original HEAD reproduces unnecessary physics work from Preview Go to view after authored-camera movement');assert.equal(state.mode,'jumps');assert.equal(state.editing,false);assert.ok(state.steps>before.steps,'original Viewpoints jump must reproduce the unwanted full physics steps');report.reproduced=true;
 }else{
 let releaseNetwork;const transfer=new Promise(resolve=>releaseNetwork=resolve);let heldNetwork=false;const routeNetwork=async route=>{heldNetwork=true;await transfer;await route.continue().catch(()=>{});};await page.route('**/physics/1_0_0.scv',routeNetwork);
 await page.evaluate(()=>{test.networkBefore=test.steps;test.networkPreparation=test.runtime.pagedCollider.prepare({x:12,y:1.7,z:4}).then(lease=>{lease.release();return{prepared:true};},error=>({prepared:false,name:error.name}));});for(let i=0;i<200&&!heldNetwork;i++)await page.waitForTimeout(10);assert.ok(heldNetwork,'a real missing collision page is held');await page.evaluate(()=>test.runtime.setEditing(false));const interrupted=await page.evaluate(()=>test.networkPreparation);assert.deepEqual(interrupted,{prepared:false,name:'AbortError'},'paused network-phase preparation must not publish a false successful lease');releaseNetwork();await page.unroute('**/physics/1_0_0.scv',routeNetwork);await page.waitForTimeout(25);state=await record('Pausing a held real network preparation rejects its lease without physics');assert.ok(state.paused);assert.equal(state.steps,await page.evaluate(()=>test.networkBefore));
 await page.evaluate(async()=>{test.runtime.setEditing(true);await test.runtime.pagedCollider.ensure({x:12,y:1.7,z:4});});
 await page.evaluate(()=>{test.hold=true;test.runtime.rig.position.set(20,1.7,4);test.runtime.pagedCollider.update(test.runtime.rig.position,performance.now()+1000);});await page.waitForFunction(()=>test.held.length>0);const before=await page.evaluate(()=>test.steps);
 await page.evaluate(()=>test.runtime.setEditing(false));await page.waitForFunction(()=>!test.runtime.pagedCollider.work);state=await record('Preview Viewpoints retires pending surface work before its late reply');assert.ok(state.paused);assert.equal(state.pending,0);await page.evaluate(()=>{test.hold=false;test.release();});await page.waitForTimeout(75);assert.equal(await page.evaluate(()=>test.steps),before,'late real-worker reply must not install surfaces or step physics behind authored preview');
 await page.evaluate(()=>{test.runtime.jump('far',false);test.runtime.rig.position.set(24,1.7,4);});await page.waitForTimeout(100);state=await record('Moving authored preview camera does not resume physics');assert.ok(state.paused);assert.equal(state.steps,before);
 report.pausedPick=await page.evaluate(()=>test.pick());assert.ok(report.pausedPick&&Math.abs(report.pausedPick[1])<.001,'verified collision surface picking stays available while physics is paused');assert.equal(await page.evaluate(()=>test.steps),before);
 await page.evaluate(async()=>{test.runtime.setEditing(true);await test.runtime.pagedCollider.ensure(test.runtime.rig.position);});state=await record('Returning to Edit rebuilds the current visible mesh and fresh physics');assert.ok(!state.paused&&state.steps>before&&state.triangles>0&&state.wireVisible);
 await page.evaluate(()=>test.runtime.setEditing(false));await page.evaluate(async()=>{test.runtime.setMode('explore');await test.runtime.modeTransition;});state=await record('Walk resumes collision preparation and finds a valid floor');assert.equal(state.mode,'explore');assert.ok(!state.paused&&state.triangles>0);assert.equal(state.status,'');
 // Actual movement, against the freshly installed world, cannot tunnel through
 // the floor; this also catches replacing step with stale query propagation.
 const walking=await page.evaluate(()=>{const runtime=test.runtime;runtime.renderer.setAnimationLoop(null);const start=runtime.rig.position.y;for(let i=0;i<30;i++)runtime.frame(runtime.last+20);return {start,end:runtime.rig.position.y,allowed:runtime.pagedCollider.allows(runtime.body.translation(),.6,.24)};});assert.ok(walking.allowed&&Math.abs(walking.end-walking.start)<.2);report.walking=walking;
 await page.evaluate(async()=>{test.runtime.setMode('fly');await test.runtime.modeTransition;test.runtime.jump('far',false);});await page.waitForFunction(()=>test.runtime.currentViewpoint==='far'&&!test.runtime.preparingMode);state=await record('Free fly retains real collision and destination preparation');assert.equal(state.mode,'fly');assert.ok(!state.paused);assert.equal(state.status,'');
 await page.evaluate(()=>{test.runtime.setMode('jumps');test.hold=true;test.runtime.setEditing(true);test.runtime.rig.position.set(4,1.7,4);test.runtime.pagedCollider.update(test.runtime.rig.position,performance.now()+2000);});await page.waitForFunction(()=>test.held.length>0);await page.evaluate(()=>{test.runtime.setEditing(false);test.runtime.setEditing(true);test.hold=false;test.release();});await page.evaluate(()=>test.runtime.pagedCollider.ensure(test.runtime.rig.position));state=await record('Rapid pause/resume discards old replies and completes fresh coverage');assert.ok(!state.paused&&state.triangles>0);assert.equal(state.pending,0);
 // Resume must retain the same bounded-planning error behavior as focus().
 // A very small authored collider scale makes a local window exceed its cap;
 // this is a recoverable navigation/configuration error, not a frame exception.
 await page.evaluate(()=>{const runtime=test.runtime;test.validScene=structuredClone(runtime.active);runtime.setEditing(false);runtime.updateScene({...runtime.active,transform:{...runtime.active.transform,scale:.001}});runtime.setEditing(true);});
 report.invalidScale=await page.evaluate(async()=>{const runtime=test.runtime;let frameError='',ensureError='';try{runtime.frame(runtime.last+16);}catch(error){frameError=String(error);}try{await runtime.pagedCollider.ensure(runtime.rig.position);}catch(error){ensureError=String(error);}return{frameError,ensureError,statuses:test.statuses.slice(-4),paused:runtime.pagedCollider.paused};});
 assert.equal(report.invalidScale.frameError,'','invalid resume must not throw through a render callback');assert.match(report.invalidScale.ensureError,/local collision scale exceeds its bounded physics window/i,'ensure must reject the oversized window rather than claim prepared coverage');assert.ok(report.invalidScale.statuses.some(value=>/bounded physics window/i.test(value.text)),'the bounded failure remains available as a navigation notice');
 await page.evaluate(()=>test.runtime.setEditing(false));await page.waitForFunction(()=>!test.runtime.pagedCollider.work);
 await page.evaluate(async()=>{const runtime=test.runtime;runtime.updateScene(test.validScene);runtime.setEditing(true);await runtime.pagedCollider.ensure(runtime.rig.position);runtime.setEditing(false);runtime.setMode('explore');await runtime.modeTransition;});state=await record('Oversized resume windows report locally and recover fresh Walk coverage after alignment is restored');assert.equal(state.mode,'explore');assert.ok(!state.paused&&state.triangles>0);assert.equal(state.status,'');assert.equal(state.pending,0);
 await page.evaluate(async()=>{test.runtime.setEditing(false);test.runtime.setMode('jumps');await test.startXR();test.tickXR(2);test.runtime.jump('far',false);});let xr=await page.evaluate(()=>test.tickXR(2));assert.deepEqual(xr,{session:true,manager:true,array:true,eyes:2,ended:0});state=await record('Authored preview keeps the actual Three XR session and stereo cameras');assert.ok(state.paused);
 await page.evaluate(async()=>{test.runtime.setMode('fly');await test.runtime.modeTransition;test.hold=true;test.runtime.rig.position.set(12,0,4);test.runtime.focusCollision();});await page.waitForFunction(()=>test.held.length>0);const xrBefore=await page.evaluate(()=>test.steps);await page.evaluate(()=>test.runtime.setMode('jumps'));await page.waitForFunction(()=>!test.runtime.pagedCollider.work);await page.evaluate(()=>{test.hold=false;test.release();});xr=await page.evaluate(()=>test.tickXR(2));assert.deepEqual(xr,{session:true,manager:true,array:true,eyes:2,ended:0});assert.equal(await page.evaluate(()=>test.steps),xrBefore,'late Free fly patch cannot step physics after XR switches to Viewpoints');
 await page.evaluate(async()=>{test.runtime.setMode('explore');await test.runtime.modeTransition;});state=await record('Walk resumes fresh paged collision inside the same actual XR session');assert.equal(state.mode,'explore');assert.ok(!state.paused);assert.equal(state.status,'');xr=await page.evaluate(()=>test.tickXR(2));assert.deepEqual(xr,{session:true,manager:true,array:true,eyes:2,ended:0});report.xr=xr;
 await page.evaluate(async()=>{
  const live=test.runtime.pagedCollider,pager=new live.constructor(live.manifest,live.url,test.runtime.world);
  const from={x:21.5,y:1.5,z:4.5},to={x:23.45,y:1.5,z:4.5},radius=.415;
  await pager.ensure({x:20,y:1.5,z:4.5});
  test.emptyMotion={pager,from,to,radius};
  test.hold=true;
  pager.update(from,performance.now());
 });
 await page.waitForFunction(()=>test.held.length>0);
 const unknownHalo=await page.evaluate(()=>{
  const {pager,from,to,radius}=test.emptyMotion;
  const allowed=pager.allowsMotion(from,to,radius,true);
  test.hold=false;test.release();
  return allowed;
 });
 assert.equal(unknownHalo,false);
 await page.waitForFunction(()=>!test.emptyMotion.pager.work);
 await page.evaluate(async()=>{
  const {pager}=test.emptyMotion;
  test.emptyMotion.oldSurface=pager.surfaces.get('23,1,4');
  test.hold=true;
  await pager.stream.load(pager.stream.entries.get('3,0,0'));
 });
 await page.waitForFunction(()=>test.held.length>0);
 report.emptyMotion=await page.evaluate(()=>{
  const {pager,from,to,radius}=test.emptyMotion;
  const prepared=pager.physicsChunks;
  const drone=pager.allowsMotion(from,to,radius,true),standard=pager.allowsMotion(from,to,radius);
  const nearWallFrom={...from,y:2.2},nearWallTo={...to,y:2.2};
  const nearWallVoxels=pager.probeHeadMotion(nearWallFrom,nearWallTo,radius);
  const mixedHalo=pager.allowsMotion(nearWallFrom,nearWallTo,radius,true);
  const outsideWindow=pager.allowsMotion(from,{...to,x:25.45},radius,true);
  const unchanged=pager.physicsChunks===prepared;
  const retainedSurface=!!test.emptyMotion.oldSurface&&pager.surfaces.get('23,1,4')===test.emptyMotion.oldSurface;
  test.hold=false;test.release();
  return {drone,standard,nearWallVoxels,mixedHalo,outsideWindow,unchanged,retainedSurface};
 });
 assert.deepEqual(report.emptyMotion,{drone:true,standard:false,nearWallVoxels:'clear',mixedHalo:false,outsideWindow:false,unchanged:true,retainedSurface:true});
 await page.waitForFunction(()=>!test.emptyMotion.pager.work);
 assert.equal(await page.evaluate(()=>{const {pager,from,to,radius}=test.emptyMotion;const allowed=pager.allowsMotion(from,to,radius);pager.dispose();return allowed;}),true);
 await record('Immersive Free fly can cross a certified empty pending block while mixed and unknown blocks stay closed');
 }
 assert.deepEqual(errors,[]);report.errors=errors;report.pass=true;await fs.writeFile(path.join(output,'result.json'),JSON.stringify(report,null,2));console.log('PASS: '+report.cases.length+' real collision lifecycle cases; '+output);
}catch(error){report.error=String(error);report.errors=errors;report.failureState=await page?.evaluate(()=>({state:test.snapshot(),statuses:test.statuses,session:!!test.session,callback:!!test.session?.callback,actualSession:!!test.runtime.renderer.xr.getSession()})).catch(()=>null);await fs.writeFile(path.join(output,'result.json'),JSON.stringify(report,null,2));console.error(JSON.stringify(report.failureState));throw error;}
finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
