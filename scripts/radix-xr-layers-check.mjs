import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {checkXrStationaryDetail} from './check-xr-stationary-detail.mjs';
import {checkFirstXRViewport,checkXRViewport} from './check-xr-viewport.mjs';
import {checkXrComfortShield} from './check-xr-comfort-shield.mjs';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
import {zipSync} from 'fflate';
import {sogLodFixture} from '../tests/sog-fixtures.mjs';
import {installQuestPoseProbe} from './quest-pose-probe.mjs';
import {installQuestImageWitness} from './quest-image-witness.mjs';
import {installQuestImageBurst} from './quest-image-burst.mjs';
import {findPreMotionReturns} from './quest-pre-motion.mjs';

// Synthetic native session/binding boundary only. The projection textures,
// production TourRuntime/Radix, common Three XRManager and draw calls are real.
// OVR_multiview2 is used only when the actual browser exposes the extension.
const require=createRequire(import.meta.url),{startServer}=require('../desktop/server.cjs');
const output=path.resolve('test-output','radix XR layers '+Date.now());await fs.mkdir(output,{recursive:true});
const inspectObject=process.env.SPARK_XR_OBJECT_INSPECTOR==='1',vertexColor=process.env.SPARK_XR_VERTEX_COLOR==='1',fixtureFiles=Object.entries(sogLodFixture().files);
for(const folder of ['scan','second-scan'])for(const[name,bytes]of fixtureFiles){const file=path.join(output,folder,name);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,bytes);}
if(inspectObject)await fs.writeFile(path.join(output,'object.sog'),zipSync(Object.fromEntries(fixtureFiles.filter(([name])=>name.startsWith('0_0/')).map(([name,bytes])=>[name.slice(4),bytes]))));
await fs.writeFile(path.join(output,'index.html'),'<!doctype html><link rel="icon" href="data:,"><style>html,body,#stage{width:100%;height:100%;margin:0;overflow:hidden}</style><div id="stage"></div><script type="module" src="./harness.js"></script>');
await fs.writeFile(path.join(output,'record.svg'),'<svg xmlns="http://www.w3.org/2000/svg" width="512" height="768"><rect width="512" height="768" fill="#dad7c6"/><path d="M48 96H464M48 216H396M48 286H464M48 356H410M48 426H444" stroke="#334753" stroke-width="20"/></svg>');
await fs.writeFile(path.join(output,'harness.ts'),String.raw`
import * as THREE from 'three';
import {WebGPURenderer} from 'three/webgpu';
import {TourRuntime} from '../../src/runtime';
import {createRadixBackend} from '../../src/rendering/radix';
import {blankProject,newScene,ProjectSchema} from '../../shared/project.mjs';
import {plainTextDocument} from '../../shared/rich-text.mjs';
const state=window.test={sessions:[],layers:[],errors:[],statuses:[],time:performance.now(),head:new THREE.Vector3(0,1.6,0),orientation:new THREE.Quaternion(),ready:false};
const params=new URL(location.href).searchParams,native=params.has('native');
if(native)globalThis.XRGPUBinding=class {
 constructor(session,device){this.device=device;}
 getPreferredColorFormat(){return navigator.gpu.getPreferredCanvasFormat();}
 createProjectionLayer(init){
  const layer={textureWidth:320,textureHeight:240,textureArrayLength:2,init};
  layer.texture=this.allocate(layer);
  state.layers.push(layer);
  state.replaceTexture=()=>{const previous=layer.texture;layer.texture=this.allocate(layer);previous.destroy();};
  state.rotationTextures=()=>[layer.texture,this.allocate(layer),this.allocate(layer)];
  return layer;
 }
 allocate(layer){return this.device.createTexture({size:[layer.textureWidth,layer.textureHeight,2],format:layer.init.colorFormat,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_DST|GPUTextureUsage.COPY_SRC|GPUTextureUsage.TEXTURE_BINDING});}
 getViewSubImage(layer,view){
  if(state.failAllLayers||(state.failedLayer===layer&&view.eye==='right'))throw new DOMException("Failed to execute 'getViewSubImage' on 'XRGPUBinding': Unable to acquire the WebGPU projection layer texture.",'OperationError');
  if(state.failOneFrame){state.failOneFrame=false;throw new DOMException('Unable to acquire the WebGPU projection layer texture.','OperationError');}
  return{colorTexture:layer.texture,viewport:{x:0,y:0,width:layer.textureWidth,height:layer.textureHeight},getViewDescriptor:()=>({dimension:'2d',baseArrayLayer:view.eye==='left'?0:1,arrayLayerCount:1})};
 }
};
globalThis.XRWebGLBinding=class {
 constructor(session,gl){this.session=session;this.gl=gl;}
 createProjectionLayer(init){
  const gl=this.gl,array=init.textureType==='texture-array',scale=init.scaleFactor;
  const layer={textureWidth:Math.round((array?400:800)*scale),textureHeight:Math.round(600*scale),ignoreDepthValues:false,fixedFoveation:0,scale,array,init};
  const target=array?gl.TEXTURE_2D_ARRAY:gl.TEXTURE_2D,previous=gl.getParameter(array?gl.TEXTURE_BINDING_2D_ARRAY:gl.TEXTURE_BINDING_2D);
  layer.texture=gl.createTexture();gl.bindTexture(target,layer.texture);
  if(array)gl.texStorage3D(target,1,gl.RGBA8,layer.textureWidth,layer.textureHeight,2);else gl.texStorage2D(target,1,gl.RGBA8,layer.textureWidth,layer.textureHeight);
  gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.texParameteri(target,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(target,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  layer.depth=gl.createTexture();gl.bindTexture(target,layer.depth);
  if(array)gl.texStorage3D(target,1,gl.DEPTH_COMPONENT24,layer.textureWidth,layer.textureHeight,2);else gl.texStorage2D(target,1,gl.DEPTH_COMPONENT24,layer.textureWidth,layer.textureHeight);
  gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.bindTexture(target,previous);state.layers.push(layer);return layer;
 }
 getViewSubImage(layer,view){return{colorTexture:layer.texture,depthStencilTexture:layer.depth,imageIndex:view.eye==='left'?0:1,viewport:{x:layer.array?0:view.eye==='left'?0:Math.floor(layer.textureWidth/2),y:0,width:layer.array?layer.textureWidth:Math.floor(layer.textureWidth/2),height:layer.textureHeight}};}
};
class Session extends EventTarget {
 inputSources=[];enabledFeatures=native?['local-floor','layers','webgpu']:['local-floor','layers'];environmentBlendMode='opaque';visibilityState='visible';referenceSpace=new EventTarget();renderState={};callback=null;ended=0;
 requestAnimationFrame(callback){this.callback=callback;return 1;}cancelAnimationFrame(){this.callback=null;}updateRenderState(value){Object.assign(this.renderState,value);}async requestReferenceSpace(){return this.referenceSpace;}async end(){this.ended++;this.dispatchEvent(new Event('end'));}
}
Object.defineProperty(navigator,'xr',{configurable:true,value:{isSessionSupported:async()=>true,requestSession:async()=>{const session=new Session();state.sessions.push(session);return session;}}});
const backend=await createRadixBackend({backend:native?'webgpu':'webgpu-gl',xr:true,multiview:new URL(location.href).searchParams.get('multiview')!=='0'});
const runtime=state.runtime=new TourRuntime(document.querySelector('#stage'),backend);runtime.onStatus=(text,error)=>state.statuses.push({text,error});
// Headless browsers have no native immersive context. No render/manager method
// above this context-compatibility boundary is replaced.
runtime.renderer.backend.makeXRCompatible=async()=>{};
const gl=runtime.renderer.backend.gl,debug=gl?.getExtension('WEBGL_debug_renderer_info');
const ovr=gl?.getExtension('OVR_multiview2');state.capabilities={nativeWebGPU:runtime.renderer.backend.isWebGPUBackend===true,ovr:!!ovr,ovrFramebufferMultisample:typeof ovr?.framebufferTextureMultisampleMultiviewOVR==='function',renderer:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl?.getParameter(gl.RENDERER),extensions:gl?.getSupportedExtensions(),multiviewRequested:new URL(location.href).searchParams.get('multiview')!=='0'};
state.visibility=value=>{
 const session=runtime.renderer.xr.getSession();
 session.visibilityState=value;
 session.dispatchEvent(new Event('visibilitychange'));
};
state.readNative=async(full=false)=>{
 const {texture,textureWidth:width,textureHeight:height}=state.layers.at(-1),device=runtime.renderer.backend.device;
 const bytesPerRow=Math.ceil(width*4/256)*256;
 const eyeBytes=bytesPerRow*height,buffer=device.createBuffer({size:eyeBytes*2,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
 try{
  const encoder=device.createCommandEncoder();
  encoder.copyTextureToBuffer({texture},{buffer,bytesPerRow,rowsPerImage:height},[width,height,2]);
  device.queue.submit([encoder.finish()]);
  await buffer.mapAsync(GPUMapMode.READ);
  const pixels=new Uint8Array(buffer.getMappedRange());
  return [0,1].map(eye=>{
   if(!full){const offset=eye*eyeBytes+(height-10)*bytesPerRow+10*4;return Array.from(pixels.slice(offset,offset+4));}
   const copy=new Uint8Array(width*height*4);
   for(let row=0;row<height;row++){
    const offset=eye*eyeBytes+row*bytesPerRow;
    copy.set(pixels.subarray(offset,offset+width*4),row*width*4);
   }
   return {width,height,pixels:copy};
  });
 }finally{buffer.destroy();}
};
state.identity={renderer:runtime.renderer,manager:runtime.renderer.xr,camera:runtime.camera,rig:runtime.rig,array:runtime.renderer.xr.getCamera(),canvas:runtime.renderer.domElement};
const scene=newScene('scene','Projection layer SOG','scan/lod-meta.json');scene.modes=['jumps','fly'];scene.background={type:'solid',color:'#183340'};scene.hotspots=[{id:'info',label:'Projection bubble',position:[0,1.6,-2],kind:'page',target:'bubble-page'}];
scene.viewpoints[0].extendedDescription={enabled:true,richText:plainTextDocument('Continue from the first stop.'),links:[{id:'visit-second',label:'Visit second scene',sceneId:'second'}]};
const second=newScene('second','Second scene','second-scan/lod-meta.json');second.hotspots=structuredClone(scene.hotspots);second.background=scene.background;
const project=blankProject();project.scenes=[scene,second];project.startScene=scene.id;project.pages=[{id:'bubble-page',title:'Projection bubble',html:'',blocks:[{type:'image',text:'',url:'record.svg'},{type:'text',text:'A story to scroll.\n'.repeat(32),url:''}]}];
if(params.has('stationaryXR')){
 runtime.applyPerformance({...runtime.performanceSettings,radix:{lodBaseDistance:.1,lodBudgetMode:'limit',selectedSplatBudget:50000,residentSplatBudget:50000}});
}
if(params.has('inspectObject')){
 const page=project.pages[0];
 page.objectSog='object.sog';
 page.blocks[1].richText=plainTextDocument(page.blocks[1].text);
}
state.loaded=runtime.load(ProjectSchema.parse(project),{assetBaseUrl:'./',sceneUrls:{}},location.href).catch(error=>state.errors.push(String(error)));
state.tick=(frames=1)=>{for(let n=0;n<frames;n++){
 const session=runtime.renderer.xr.getSession();if(!session?.callback)throw Error('Missing actual XRManager callback');state.time=(params.has('stationaryXR')?state.time:Math.max(state.time,performance.now()))+1000/72;
 const near=session.renderState.depthNear||.05,far=session.renderState.depthFar||20000,projection=new THREE.Matrix4().makePerspective(-near,near,near,-near,near,far),unit=new THREE.Vector3(1,1,1);
 const views=['left','right'].map((eye,index)=>{
  const offset=new THREE.Vector3(index?.032:-.032,0,0);if(params.has('stationaryXR'))offset.applyQuaternion(state.orientation);
  return {eye,transform:{matrix:new THREE.Matrix4().compose(state.head.clone().add(offset),state.orientation,unit).elements},projectionMatrix:projection.elements};
 });
 const {x,y,z,w}=state.orientation;
 const pose={views,transform:{matrix:new THREE.Matrix4().compose(state.head,state.orientation,unit).elements,position:{...state.head,w:1},orientation:{x,y,z,w}}};
 const frame={session,getViewerPose:()=>session.visibilityState==='hidden'?null:pose,getPose:space=>{const source=state.controls?.find(s=>s.targetRaySpace===space);return session.visibilityState!=='hidden'&&source&&!source.untracked?{transform:{matrix:source.pose.elements}}:null;}};state.frame=frame;const callback=session.callback;session.callback=null;callback(state.time,frame);
 }};
state.attach=()=>{const session=runtime.renderer.xr.getSession();state.controls=['left','right'].map((hand,index)=>({handedness:hand,targetRayMode:'tracked-pointer',targetRaySpace:{},profiles:['oculus-touch-v3'],gamepad:{mapping:'xr-standard',axes:[0,0,0,0],buttons:Array.from({length:6},()=>({pressed:false,touched:false,value:0}))},pose:new THREE.Matrix4().compose(new THREE.Vector3(index?.25:-.25,1.3,-.35),new THREE.Quaternion(),new THREE.Vector3(1,1,1))}));session.inputSources.push(...state.controls);const event=new Event('inputsourceschange');event.added=state.controls;event.removed=[];session.dispatchEvent(event);state.tick(3);};
state.event=(type,hand='left')=>{const event=new Event(type);event.inputSource=state.controls.find(s=>s.handedness===hand);event.frame=state.frame;runtime.renderer.xr.getSession().dispatchEvent(event);};
state.aimPoint=(point,hand='right',jitter=0)=>{
 const source=state.controls.find(item=>item.handedness===hand),origin=new THREE.Vector3().setFromMatrixPosition(source.pose),target=runtime.rig.worldToLocal(point.clone());
 const rotation=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(origin,target,new THREE.Vector3(0,1,0)));
 rotation.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),jitter));
 source.pose.compose(origin,rotation,new THREE.Vector3(1,1,1));state.tick(3);
 runtime.controllerRay(runtime.controllers.find(controller=>controller.userData.handedness===hand));
 return runtime.hitUI();
};
state.aim=(object,hand='right',jitter=0)=>state.aimPoint(object.getWorldPosition(new THREE.Vector3()),hand,jitter);
state.button=(label,y)=>runtime.hud.children.find(object=>object.userData.label===label&&(y===undefined||object.position.y===y));
state.click=(object,hand='right')=>{
 if(!object||state.aim(object,hand)!==object)return false;
 state.event('selectstart',hand);state.event('selectend',hand);state.tick(3);return true;
};
state.bubble=()=>runtime.bubbles.children.find(item=>item.userData.id==='info');
state.card=()=>runtime.hud.children.find(object=>object.userData.contentCard);
state.aimBubble=pitch=>{
 state.orientation.setFromEuler(new THREE.Euler(pitch,0,0));
 state.controls[0].pose.setPosition(new THREE.Vector3(-.24,-.25,-.55).applyQuaternion(state.orientation).add(state.head));state.tick(3);
 const eye=runtime.trackedHeadPosition(),direction=runtime.camera.getWorldDirection(new THREE.Vector3());
 const bubble=state.bubble();
 bubble.position.copy(runtime.bubbles.worldToLocal(eye.clone().addScaledVector(direction,3)));
 return state.aim(bubble)===bubble;
};
state.read=()=>{
 const layer=state.layers.at(-1),previousRead=gl.getParameter(gl.READ_FRAMEBUFFER_BINDING),previousDraw=gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING),readBuffer=gl.getParameter(gl.READ_BUFFER),framebuffer=gl.createFramebuffer(),eyes=[];
 try{gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);gl.readBuffer(gl.COLOR_ATTACHMENT0);for(let eye=0;eye<2;eye++){
  if(layer.array)gl.framebufferTextureLayer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,layer.texture,0,eye);else gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,layer.texture,0);
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Projection texture is not framebuffer complete');
  const width=layer.array?layer.textureWidth:Math.floor(layer.textureWidth/2),pixels=new Uint8Array(width*layer.textureHeight*4);gl.readPixels(layer.array?0:eye*width,0,width,layer.textureHeight,gl.RGBA,gl.UNSIGNED_BYTE,pixels);eyes.push({width,height:layer.textureHeight,pixels});
 }}finally{gl.bindFramebuffer(gl.READ_FRAMEBUFFER,previousRead);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,previousDraw);gl.readBuffer(readBuffer);gl.deleteFramebuffer(framebuffer);}return eyes;
};
state.compare=(regions)=>{const after=state.read(),before=state.before;return after.map((eye,index)=>{let changed=0,bright=0;for(let i=0;i<eye.pixels.length;i+=4){const pixel=i/4,x=(pixel%eye.width)/eye.width,y=Math.floor(pixel/eye.width)/eye.height;const bounds=regions?.[index];if(bounds&&(x<bounds[0]||x>bounds[1]||y<bounds[2]||y>bounds[3]))continue;const differs=Math.abs(eye.pixels[i]-before[index].pixels[i])+Math.abs(eye.pixels[i+1]-before[index].pixels[i+1])+Math.abs(eye.pixels[i+2]-before[index].pixels[i+2])>45;if(differs)changed++;if((!bounds||differs)&&eye.pixels[i]>120&&eye.pixels[i+1]>120&&eye.pixels[i+2]>120)bright++;}return{width:eye.width,height:eye.height,changed,bright};});};
state.content=()=>{
 const card=state.card(),{width,height}=card.geometry.parameters,eyes=runtime.renderer.xr.getCamera().cameras;
 const regions=eyes.map(eye=>{
  const corners=[[-1,-1],[-1,1],[1,-1],[1,1]].map(([x,y])=>card.localToWorld(new THREE.Vector3(x*width/2,y*height/2,0)).project(eye));
  return [Math.min(...corners.map(p=>p.x)),Math.max(...corners.map(p=>p.x)),Math.min(...corners.map(p=>p.y)),Math.max(...corners.map(p=>p.y))].map(v=>(v+1)/2);
 });
 return {page:runtime.currentPage?.id,visible:runtime.hud.visible,mount:runtime.hudMount,shade:runtime.readingShade.visible,anchor:runtime.hud.getWorldPosition(new THREE.Vector3()).toArray(),physicalWidth:width*card.getWorldScale(new THREE.Vector3()).x,center:eyes.map(eye=>runtime.hud.getWorldPosition(new THREE.Vector3()).project(eye).toArray()),regions,pixels:state.compare(regions),surfaces:runtime.hud.children.flatMap(object=>{const image=object.material?.map?.image;return image?[[image.width,image.height]]:[];}),images:runtime.hud.children.filter(object=>object.userData.imageState).map(object=>object.userData.imageState)};
};
state.mount=()=>({kind:runtime.hudMount,anchor:runtime.hud.position.toArray(),dock:runtime.wristDock.position.toArray(),relative:runtime.wristDock.worldToLocal(runtime.hud.position.clone()).toArray(),leftPointing:runtime.controllers.find(c=>c.userData.handedness==='left').userData.rayLine.visible,rightPointing:runtime.controllers.find(c=>c.userData.handedness==='right').userData.rayLine.visible});
state.tonePixels=()=>{
 const image=state.button('Enlarge image'),eyes=runtime.renderer.xr.getCamera().cameras;
 const samples=()=>state.read().map(({pixels,width,height},index)=>{
  const projected=image.getWorldPosition(new THREE.Vector3()).project(eyes[index]);
  const sample=(x,y)=>{const i=(Math.floor(y*height)*width+Math.floor(x*width))*4;return pixels[i]+pixels[i+1]+pixels[i+2];};
  return {content:sample((projected.x+1)/2,(projected.y+1)/2),world:[[.05,.05],[.95,.05],[.05,.95],[.95,.95]].map(([x,y])=>sample(x,y))};
 });
 const dimmed=samples();
 runtime.readingShade.visible=false;state.tick(2);const undimmed=samples();
 runtime.readingShade.visible=true;runtime.fadeUntil=performance.now()+1000;state.tick(2);
 const motionVisible=runtime.fade.visible,motion=samples();
 runtime.fadeUntil=0;state.tick(2);return {dimmed,undimmed,motion,motionVisible};
};
state.snapshot=()=>({capabilities:state.capabilities,actualManager:runtime.renderer instanceof WebGPURenderer&&runtime.renderer.xr.constructor.name==='XRManager',identities:{renderer:runtime.renderer===state.identity.renderer,manager:runtime.renderer.xr===state.identity.manager,camera:runtime.camera===state.identity.camera,rig:runtime.rig===state.identity.rig,array:runtime.renderer.xr.getCamera()===state.identity.array,canvas:runtime.renderer.domElement===state.identity.canvas,session:runtime.renderer.xr.getSession()===state.sessions[0]},presenting:runtime.renderer.xr.isPresenting,multiview:runtime.renderer.xr.useMultiview(),projectionLayer:runtime.renderer.xr._glProjLayer===state.layers.at(-1),output:runtime.renderer.getOutputRenderTarget()===runtime.renderer.xr._xrRenderTarget,eyes:runtime.renderer.xr.getCamera().cameras.map(eye=>({position:eye.getWorldPosition(new THREE.Vector3()).toArray(),viewport:eye.viewport.toArray(),determinant:eye.matrixWorld.determinant()})),hudVisible:runtime.hud.visible,menuOpen:runtime.menuOpen,wristVisible:runtime.wristDock.visible,controllers:runtime.controllers.map(c=>({visible:c.visible,hand:c.userData.handedness})),layers:state.layers.map(l=>({width:l.textureWidth,height:l.textureHeight,array:l.array,init:l.init})),stats:{...runtime.backend.stats},errors:state.errors,statuses:state.statuses,glError:gl.getError()});
state.ready=true;
`);
await build({entryPoints:{harness:path.join(output,'harness.ts'),'navigation.worker':'src/navigation.worker.ts','paged-physics.worker':'src/paged-physics.worker.ts'},outdir:output,bundle:true,splitting:true,format:'esm',platform:'browser',target:'es2022',logLevel:'silent',plugins:[{name:'fixture-worker-urls',setup(builder){
 if(vertexColor)builder.onLoad({filter:/[\\/]vendor[\\/]radix\.module\.js$/},async({path:source})=>{
  const original=await fs.readFile(source,'utf8'),anchor='const vertexColor = eyes > 1 &&';
  assert.equal(original.split(anchor).length,2,'find the stereo color shader selector');
  return {contents:original.replace(anchor,'const vertexColor = !globalThis.testFragmentColor && eyes > 1 &&'),loader:'js',resolveDir:path.dirname(source)};
 });
 if(process.env.SPARK_RADIX_XR_BASELINE==='1')builder.onLoad({filter:/[\\/]src[\\/]runtime\.ts$/},({path:source})=>({contents:execFileSync('git',['show','HEAD:src/runtime.ts'],{encoding:'utf8',windowsHide:true}),loader:'ts',resolveDir:path.dirname(source)}));
 builder.onResolve({filter:/^@dimforge\/rapier3d-compat\?url&no-inline$/},()=>({path:'physics-url',namespace:'fixture'}));builder.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export default "./unused-physics.mjs"',loader:'js'}));
 builder.onLoad({filter:/[\\/](walking-routes|paged-collider)\.ts$/},async({path:source})=>({contents:(await fs.readFile(source,'utf8')).replaceAll('./navigation.worker.ts','./navigation.worker.js').replaceAll('./paged-physics.worker.ts','./paged-physics.worker.js'),loader:'ts',resolveDir:path.dirname(source)}));
 }}]});
if(process.env.SPARK_RADIX_PREPARE_ONLY==='1'){console.log('Prepared '+output);process.exit(0);}
const {server,url}=await startServer({root:output}),report={output,hardwareBoundary:'synthetic session and XRWebGLBinding; actual projection textures, Three XRManager, Radix, TourRuntime and GPU draws',rows:[]};let browser,page;
try{
 const stationary=process.env.SPARK_XR_STATIONARY_DETAIL==='1';
 const hardware=process.env.SPARK_XR_HARDWARE==='1',nativeResume=process.env.SPARK_XR_NATIVE_RESUME==='1',asyncOrder=process.env.SPARK_XR_ASYNC_ORDER==='1',comfort=process.env.SPARK_XR_COMFORT==='1';
 const software=stationary||nativeResume||asyncOrder||inspectObject||vertexColor||comfort?['--use-webgpu-adapter=swiftshader',...(process.platform==='win32'?['--use-angle=d3d11-warp']:[])]:['--use-angle=swiftshader'];
 const args=['--enable-webgl','--enable-unsafe-webgpu',...(process.env.SPARK_XR_DRAFT_EXTENSIONS==='1'?['--enable-webgl-draft-extensions']:[]),...(hardware?[]:['--enable-unsafe-swiftshader',...software])];
 browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL==='bundled'?undefined:process.env.SPARK_TEST_BROWSER_CHANNEL||'msedge',headless:true,timeout:30000,args});report.browser=browser.version();report.hardwareRequested=hardware;
 if(stationary){
  report.hardwareBoundary='synthetic tracked session and XRGPUBinding with actual WebGPU projection textures, TourRuntime and Radix draws';
  report.stationary=await checkXrStationaryDetail(browser,url,{overload:!hardware});
  await fs.writeFile(path.join(output,'result.json'),JSON.stringify(report,null,2));
  console.log((hardware?'PASS stereo streamed detail, first-frame tracking and first-draw fallback. ':'PASS live stereo while late frames hold optional detail. ')+output);
 }else if(comfort){
  for(const native of [false,true]){
   const errors=[];page=await browser.newPage();page.on('pageerror',error=>errors.push(error.message));
   await page.goto(url+'index.html?multiview=0'+(native?'&native':''));await page.waitForFunction(()=>window.test?.ready&&test.runtime.ready);
   assert.equal(await page.evaluate(()=>test.capabilities.nativeWebGPU),native);
   report.rows.push({native,comfort:await checkXrComfortShield(page)});
   assert.deepEqual(errors,[]);await page.evaluate(()=>test.runtime.dispose());await page.close();page=undefined;
  }
  await fs.writeFile(path.join(output,'result.json'),JSON.stringify(report,null,2));
  console.log('PASS VR movement comfort shield in both WebGL2 and WebGPU eye images. '+output);
 }else if(vertexColor){
  report.hardwareBoundary='synthetic XR session and XRGPUBinding with actual WebGPU draws into both projection textures';
  page=await browser.newPage();
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
   globalThis.testFragmentColor=true;
   globalThis.testColorShaderStages=[];
   const createShaderModule=GPUDevice.prototype.createShaderModule;
   GPUDevice.prototype.createShaderModule=function(descriptor){
    if(descriptor.code.includes('vSplatRgb'))globalThis.testColorShaderStages.push({
     stage:descriptor.code.includes('@vertex')?'vertex':'fragment',
     converts:descriptor.code.includes('sRGBTransferEOTF')
    });
    return createShaderModule.call(this,descriptor);
   };
  });
  await page.goto(url+'index.html?native&multiview=0');
  await page.waitForFunction(()=>window.test?.ready&&test.runtime.ready);
  await page.evaluate(async()=>{
   const r=test.runtime;
   if(!test.capabilities.nativeWebGPU)throw Error('This test requires the WebGPU backend');
   r.renderer.backend.device.addEventListener('uncapturederror',event=>test.errors.push(event.error.message));
   r.applyPerformance({...r.performanceSettings,adaptiveDetail:false,radix:{...r.performanceSettings.radix,sortMode:'gpu'}});
   await r.enterXR();
   r.rig.position.set(0,0,0);r.rig.rotation.set(0,0,0);
   r.mesh.position.set(0,0,-2);r.mesh.updateMatrixWorld(true);
   r.overlay.visible=false;
  });
  await page.waitForFunction(()=>{
   test.tick();
   const r=test.runtime;
   return r.backend.stats.loading===0&&r.backend.node.projected.eyes===2&&r.backend.node.encodeLinear.value===0&&r.backend.node.geometry.instanceCount>0;
  });
  report.color=await page.evaluate(async()=>{
   const node=test.runtime.backend.node;
   const read=async()=>{test.tick(2);return test.readNative(true);};
   node.visible=false;
   const background=await read();
   node.visible=true;
   const baseline=await read(),baselineShaderStages=globalThis.testColorShaderStages.splice(0);
   globalThis.testFragmentColor=false;
   node.buildMaterial(node.drawState.sorter);
   const candidate=await read(),candidateShaderStages=globalThis.testColorShaderStages;
   const eyeDifferences=candidate.map(({width,height,pixels},eye)=>{
    let pixelsWithSplats=0,maxRgbDelta=0,changedRgb=0,changedAlpha=0;
    for(let i=0;i<pixels.length;i+=4){
     if([0,1,2].some(c=>baseline[eye].pixels[i+c]!==background[eye].pixels[i+c]))pixelsWithSplats++;
     for(let c=0;c<3;c++){
      const delta=Math.abs(pixels[i+c]-baseline[eye].pixels[i+c]);
      if(delta)changedRgb++;
      maxRgbDelta=Math.max(maxRgbDelta,delta);
     }
     if(pixels[i+3]!==baseline[eye].pixels[i+3])changedAlpha++;
    }
    return {width,height,pixelsWithSplats,maxRgbDelta,changedRgb,changedAlpha};
   });
   return {linear:node.encodeLinear.value,eyeDifferences,baselineShaderStages,candidateShaderStages,errors:test.errors};
  });
  const {linear,eyeDifferences,baselineShaderStages,candidateShaderStages}=report.color;
  assert.equal(linear,0,'splats are drawn into the layer with their stored display colours');
  assert.ok(baselineShaderStages.some(shader=>shader.stage==='fragment'&&shader.converts));
  assert.ok(candidateShaderStages.some(shader=>shader.stage==='vertex'&&shader.converts));
  assert.ok(candidateShaderStages.some(shader=>shader.stage==='fragment'&&!shader.converts));
  assert.ok(candidateShaderStages.every(shader=>shader.stage!=='fragment'||!shader.converts));
  assert.ok(eyeDifferences.every(eye=>eye.pixelsWithSplats>100&&eye.maxRgbDelta<=1&&eye.changedAlpha===0),JSON.stringify(eyeDifferences));
  assert.deepEqual([...errors,...report.color.errors],[]);
  await fs.writeFile(path.join(output,'result.json'),JSON.stringify(report,null,2));
  console.log('PASS stereo vertex color conversion and complete projection texture parity. '+output);
 }else if(inspectObject){
  report.hardwareBoundary='synthetic immersive session and XRGPUBinding; production TourRuntime, Radix and WebGPU draws into both projection textures';
  page=await browser.newPage();const errors=[],mainRequests=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',request=>{const {pathname}=new URL(request.url());if(pathname.startsWith('/scan/'))mainRequests.push(pathname);});
  await page.goto(url+'index.html?native&multiview=0&inspectObject');
  await page.waitForFunction(()=>window.test?.ready&&test.runtime.ready);
  await page.evaluate(async()=>{
   const r=test.runtime;
   if(!test.capabilities.nativeWebGPU)throw Error('This test requires the real WebGPU backend');
   r.renderer.backend.device.addEventListener('uncapturederror',event=>test.errors.push(event.error.message));
   await r.enterXR();
   await r.setMode('fly');
   test.tick(3);test.attach();
  });
  await page.waitForFunction(()=>{test.tick();return test.runtime.backend.stats.shown>0&&test.runtime.backend.stats.loading===0;});
  const requestsBefore=mainRequests.length;
  const opened=await page.evaluate(()=>{
   const r=test.runtime,counters={mainSceneDraws:0,mainTileUpdates:0,objectSceneDraws:0},stream=r.mesh.stream;
   const beforeMainDraw=r.scene.onBeforeRender.bind(r.scene),beforeObjectDraw=r.inspection.scene.onBeforeRender.bind(r.inspection.scene),update=stream.update.bind(stream);
   r.scene.onBeforeRender=(...args)=>{counters.mainSceneDraws++;beforeMainDraw(...args);};
   r.inspection.scene.onBeforeRender=(...args)=>{counters.objectSceneDraws++;beforeObjectDraw(...args);};
   stream.update=(...args)=>{counters.mainTileUpdates++;return update(...args);};
   if(!test.aimBubble(0))throw Error('The right XR ray must target the inspection bubble');
   test.event('selectstart','right');
   test.inspectionProbe={counters,initial:{...counters},frames:r.backend.stats.frames,rigPosition:r.rig.position.toArray(),rigRotation:r.rig.quaternion.toArray(),mesh:r.mesh,scene:r.active,session:r.renderer.xr.getSession(),layer:test.layers.at(-1),mainCollection:r.backend.node.collection};
   test.event('selectend','right');test.tick(3);
   return {active:r.inspection.active,scene:r.active.id,mode:r.mode,mount:r.hudMount};
  });
  assert.deepEqual(opened,{active:true,scene:'scene',mode:'fly',mount:'hand'});
  await page.waitForFunction(()=>{
   test.tick();
   return test.runtime.getObjectInspectionStatus()==='error'||test.runtime.getObjectInspectionStatus()==='ready'&&test.runtime.hud.children.some(child=>child.userData.imageState==='ready');
  });
  report.objectInspector=await page.evaluate(async()=>{
   const r=test.runtime,p=test.inspectionProbe;
   if(r.getObjectInspectionStatus()!=='ready')throw Error(r.objectInspectionError);
   const asset=r.inspection.asset,node=r.inspection.pass.node,overlay=r.inspectionOverlay;
   const diff=(a,b)=>{
    let changed=0;
    for(let i=0;i<a.length;i+=4)if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>25)changed++;
    return changed;
   };
   const readObject=async()=>{
    overlay.visible=false;test.tick(2);const pixels=await test.readNative(true);overlay.visible=true;
    return pixels.map(eye=>eye.pixels);
   };
   const wrist={image:r.hud.children.some(child=>child.userData.imageState==='ready'),text:r.hud.children.some(child=>child.userData.contentText?.includes('A story to scroll.')),extent:r.xrContent.extent,position:r.hud.position.toArray()};
   test.tick(2);const withReader=(await test.readNative(true)).map(eye=>eye.pixels);
   const before=await readObject(),orientation=asset.quaternion.toArray(),scale=asset.scale.x;
   node.visible=false;const background=await readObject();node.visible=true;
   test.tick(2);
   const clicks=[];
   for(let i=0;i<2;i++)clicks.push(test.click(test.button('Turn object right')));
   clicks.push(test.click(test.button('Tilt object up')));
   const rotated=await readObject(),orbitChanged=orientation.some((value,i)=>value!==asset.quaternion.toArray()[i]);
   clicks.push(test.click(test.button('Zoom in')));
   const zoomed=await readObject(),zoomChanged=scale<asset.scale.x;
   const reset=test.click(test.button('Reset object view')),resetPixels=await readObject();
   const scrolled=test.click(test.button('Down'))&&r.xrContent.offset>0;
   const position=asset.matrixWorld.toArray(),eyes=r.renderer.xr.getCamera().cameras;
   const eyesBefore=eyes.map(eye=>eye.matrixWorld.elements[12]),wristBefore=r.hud.position.x;
   const left=r.controllers.find(controller=>controller.userData.handedness==='left'),leftBefore=left.matrixWorld.elements[12];
   test.controls[0].gamepad.axes[2]=.85;test.controls[0].gamepad.axes[3]=-.85;
   test.controls[1].gamepad.axes[2]=.85;test.controls[1].gamepad.axes[3]=-.85;
   test.head.x+=.08;test.controls[0].pose.elements[12]+=.07;
   test.aimPoint(r.rig.localToWorld(test.head.clone().set(1,.3,-2)));
   test.event('selectstart','right');test.tick(6);test.event('selectend','right');test.tick(4);
   const paused={...p.counters};
   const held={sameMesh:r.mesh===p.mesh,sameScene:r.active===p.scene,sameOrder:r.backend.node.collection===p.mainCollection,sameSession:r.renderer.xr.getSession()===p.session&&p.session.ended===0,sameLayer:test.layers.at(-1)===p.layer,sameRigPosition:r.rig.position.toArray(),sameRigRotation:r.rig.quaternion.toArray(),mainFrames:r.backend.stats.frames-p.frames,teleport:!!(r.teleportController||r.teleportPoint||r.teleportRing.visible),anchorStable:position.every((v,i)=>v===asset.matrixWorld.elements[i]),eyeMotion:eyes.map((eye,i)=>eye.matrixWorld.elements[12]-eyesBefore[i]),controllerMotion:left.matrixWorld.elements[12]-leftBefore,wristMotion:r.hud.position.x-wristBefore};
   test.head.x-=.08;
   for(const source of test.controls)source.gamepad.axes.fill(0);
   return {paused,initial:p.initial,held,wrist,clicks,reset,scrolled,orbitChanged,zoomChanged,position:p.rigPosition,rotation:p.rigRotation,resetPixels:resetPixels.map((pixels,i)=>diff(pixels,before[i])),readerPixels:withReader.map((pixels,i)=>diff(pixels,before[i])),objectPixels:before.map((pixels,i)=>diff(pixels,background[i])),orbitPixels:rotated.map((pixels,i)=>diff(pixels,before[i])),zoomPixels:zoomed.map((pixels,i)=>diff(pixels,rotated[i])),stereoPixels:diff(before[0],before[1])};
  });
  const result=report.objectInspector;
  assert.deepEqual(mainRequests.slice(requestsBefore),[],'inspection issues no further main-scene tile requests');
  Object.assign(result,await page.evaluate(()=>{
   const r=test.runtime,p=test.inspectionProbe,draws=p.counters.mainSceneDraws,updates=p.counters.mainTileUpdates;
   test.tick(3);const closed=test.click(test.button('Close content'));test.tick(4);
   return {closed,mainDrawsAfterClose:p.counters.mainSceneDraws-draws,mainTileUpdatesAfterClose:p.counters.mainTileUpdates-updates,closedPage:!r.currentPage&&!r.inspection.active&&!r.hud.visible,sameSessionAfterClose:r.renderer.xr.getSession()===p.session&&p.session.ended===0,sameLayerAfterClose:test.layers.at(-1)===p.layer,sameSceneAfterClose:r.active===p.scene&&r.mesh===p.mesh,positionAfterClose:r.rig.position.toArray(),rotationAfterClose:r.rig.quaternion.toArray(),errors:test.errors};
  }));
  assert.ok(result.wrist.text&&result.wrist.image&&result.wrist.extent>0&&result.scrolled&&result.readerPixels.every(count=>count>250),'rich text and photography draw in both eyes and scroll on the wrist reader');
  assert.ok(result.clicks.every(Boolean)&&result.reset&&result.closed,'controller rays activate object controls and close the reader');
  assert.ok(result.objectPixels.every(count=>count>50)&&result.stereoPixels>30,'both native projection textures contain different views of the splat: '+JSON.stringify(result.objectPixels));
  assert.ok(result.orbitChanged&&result.orbitPixels.every(count=>count>50),'orbit rotates the asset and changes its rendered shape in both eyes');
  assert.ok(result.zoomChanged&&result.zoomPixels.every(count=>count>50),'zoom scales the asset in both eyes');
  assert.ok(result.resetPixels.every(count=>count<10),'reset restores the opening pose');
  assert.deepEqual([result.paused.mainSceneDraws,result.paused.mainTileUpdates],[result.initial.mainSceneDraws,result.initial.mainTileUpdates]);
  assert.ok(result.paused.objectSceneDraws>20&&result.held.mainFrames===0);
  assert.ok(result.held.sameMesh&&result.held.sameScene&&result.held.sameOrder&&result.held.sameSession&&result.held.sameLayer&&result.held.anchorStable);
  assert.equal(result.held.teleport,false,'object inspection suppresses teleport');
  assert.ok(result.held.eyeMotion.every(delta=>Math.abs(delta-.08)<1e-5),'both projection eyes track the head: '+JSON.stringify(result.held.eyeMotion));
  assert.ok(Math.abs(result.held.controllerMotion-.07)<1e-5,'the tracked left controller follows the synthetic pose exactly: '+result.held.controllerMotion);
  // The viewer-facing wrist card's rotated vertical offset contributes a small
  // horizontal component when the relative head and controller poses change.
  const offsetMotion=result.held.wristMotion-result.held.controllerMotion;
  assert.ok(Math.abs(offsetMotion)<.001,'the wrist card tracks the controller within 1 mm of rotation drift: '+offsetMotion);
  assert.deepEqual(result.held.sameRigPosition,result.position);assert.deepEqual(result.held.sameRigRotation,result.rotation);
  assert.ok(result.closedPage&&result.sameSessionAfterClose&&result.sameLayerAfterClose&&result.sameSceneAfterClose&&result.mainDrawsAfterClose>0&&result.mainTileUpdatesAfterClose>0);
  assert.deepEqual(result.positionAfterClose,result.position);assert.deepEqual(result.rotationAfterClose,result.rotation);
  assert.deepEqual(result.errors,[]);assert.deepEqual(errors,[]);
  await fs.writeFile(path.join(output,'result.json'),JSON.stringify(report,null,2));
  console.log('PASS WebGPU stereo object inspection, wrist controls, frozen main scene, and in-session review. '+output);
 }else if(asyncOrder){
  report.hardwareBoundary='synthetic session and XRGPUBinding; actual WebGPU projection textures, Radix and background sort worker';
  report.firstViewport=await checkFirstXRViewport(browser,url);
  page=await browser.newPage();const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url+'index.html?native&multiview=0');await page.waitForFunction(()=>window.test?.ready&&test.runtime.ready);
  await page.evaluate(async()=>{
   const r=test.runtime;
   if(!test.capabilities.nativeWebGPU)throw Error('This test requires the real WebGPU backend');
   r.renderer.backend.device.addEventListener('uncapturederror',event=>test.errors.push(event.error.message));
   r.applyPerformance({...r.performanceSettings,adaptiveDetail:false,radix:{...r.performanceSettings.radix,sortMode:'xr-worker',sortGuard:1}});
   if(r.backend.node.sortMode!=='gpu')throw Error('The XR-worker preset must keep GPU sort on desktop');
   await r.enterXR();
   r.rig.position.set(0,0,0);r.rig.rotation.set(0,0,0);
   const node=r.backend.node;
   if(node.sortMode!=='cpu'||node.objectParams.sortGuard!==0||!node.sortWorker)throw Error('Fixture requires real all-angle CPU worker ordering');
   r.mesh.position.set(0,0,-3);r.mesh.updateMatrixWorld(true);
   const rear=r.backend.createAsset(new URL('second-scan/lod-meta.json',location.href).href,{maxSh:0,onProgress(){},onError(error){test.errors.push(String(error));}});
   rear.position.set(.55,0,3);r.content.add(rear);rear.updateMatrixWorld(true);
   test.orderProbe={node,rear};
  });
  await page.waitForFunction(()=>{
   test.tick();
   const {node,rear}=test.orderProbe,r=test.runtime;
   return rear.stats.shown>0&&r.backend.stats.loading===0&&node.collection.count===256&&node.view?.order?.collection===node.collection&&node.view.order.visible===node.collection.count;
  });
  report.swapchain=await page.evaluate(async()=>{
   const r=test.runtime,layer=test.layers.at(-1),textures=test.rotationTextures(),rows=[];
   const drawAt=yaw=>{
    test.orientation.set(0,Math.sin(yaw/2),0,Math.cos(yaw/2));
    test.tick();
   };
   const changed=(first,second)=>{
    let count=0;
    for(let i=0;i<first.pixels.length;i+=4){
     const distance=[0,1,2].reduce((sum,c)=>sum+Math.abs(first.pixels[i+c]-second.pixels[i+c]),0);
     if(distance>25)count++;
    }
    return count;
   };
   const settings=r.performanceSettings;
   r.overlay.visible=false;
   try{
    for(const sortMode of ['gpu','xr-worker']){
     r.applyPerformance({...settings,radix:{...settings.radix,sortMode}});
     const references=[];
     for(const yaw of [0,Math.PI]){
      // Give a newly selected ordering mode time to publish before measuring.
      for(let n=0;n<8;n++){drawAt(yaw);await new Promise(resolve=>setTimeout(resolve,10));}
      references.push(await test.readNative(true));
     }
     const distinct=references[0].map((eye,i)=>changed(eye,references[1][i]));
     const captures=[];
     for(let frame=0;frame<9;frame++){
      const target=frame%3,pose=frame%2;
      layer.texture=textures[target];drawAt(pose*Math.PI);
      // Copy each submission's image now; allow all frames to queue before
      // waiting for readback so an artificial per-frame fence cannot hide lag.
      captures.push(test.readNative(true).then(eyes=>({target,pose,eyes})));
     }
     for(const {target,pose,eyes} of await Promise.all(captures)){
      rows.push({sortMode,target,pose,distinct,current:eyes.map((eye,i)=>changed(eye,references[pose][i])),old:eyes.map((eye,i)=>changed(eye,references[1-pose][i]))});
     }
     // The roof-edge symptom also occurs across neighboring poses. Compare
     // the submitted pixels against each settled pose during a smooth sweep.
     const smallRefs=[],steps=[-1,-.5,0,.5,1];
     for(const deg of steps){drawAt(deg*Math.PI/180);smallRefs.push(await test.readNative(true));}
     const sweep=[];
     for(const pose of [0,1,2,3,4,3,2,1,0]){
      const target=sweep.length%3;
      layer.texture=textures[target];drawAt(steps[pose]*Math.PI/180);
      sweep.push(test.readNative(true).then(eyes=>({target,pose,eyes})));
     }
     let previous;
     for(const {target,pose,eyes} of await Promise.all(sweep)){
      if(previous!==undefined){
       const distinct=eyes.map((_,i)=>changed(smallRefs[previous][i],smallRefs[pose][i]));
       rows.push({sortMode,target,pose,stepDegrees:.5,distinct,current:eyes.map((eye,i)=>changed(eye,smallRefs[pose][i])),old:eyes.map((eye,i)=>changed(eye,smallRefs[previous][i]))});
      }
      previous=pose;
     }
    }
   }finally{
    layer.texture=textures[0];drawAt(0);await r.renderer.backend.device.queue.onSubmittedWorkDone();
    textures[1].destroy();textures[2].destroy();r.overlay.visible=true;
   }
   return rows;
  });
  assert.ok(report.swapchain.every(row=>row.distinct.every((delta,i)=>delta>20&&row.current[i]<delta*.1&&row.old[i]>delta*.9)),'both eyes must draw the current heading on every acquired image, including reused images: '+JSON.stringify(report.swapchain));
  report.outputPasses=await page.evaluate(async()=>{
   const r=test.runtime,renderer=r.renderer,draw=r.backend.renderFrame,output=renderer._renderOutput;
   let passes=0;
   renderer._renderOutput=function(...args){passes++;return output.apply(this,args);};
   try{
    r.backend.renderFrame=fn=>fn();
    test.tick();const before=await test.readNative(true),baseline=passes;
    r.backend.renderFrame=draw;passes=0;
    test.tick();const after=await test.readNative(true);
    return {baseline,combined:passes,eyeDifferences:after.map((eye,i)=>eye.pixels.reduce((n,v,j)=>n+Number(v!==before[i].pixels[j]),0))};
   }finally{r.backend.renderFrame=draw;renderer._renderOutput=output;}
  });
  // Splats and menus are drawn in display space straight into the layer, so no
  // separate output pass runs with or without the combined frame.
  assert.deepEqual(report.outputPasses,{baseline:0,combined:0,eyeDifferences:[0,0]});
  report.viewport=await checkXRViewport(page);
  await page.evaluate(async()=>{
   test.attach();test.event('squeezestart');test.tick(4);
   if(!test.runtime.hud.visible)throw Error('The headset menu must be visible during the order delay');
   test.orderProbe.bench=()=>{
    const r=test.runtime,{node}=test.orderProbe,left=test.controls[0],order=node.view.order,count=r.backend.stats.frames;
    const measures=[];
    for(let frame=0;frame<12;frame++){
     const yaw=(frame+1)*Math.PI/12;
     test.orientation.set(0,Math.sin(yaw/2),0,Math.cos(yaw/2));
     left.pose.setPosition(test.head.clone().set(-.28+frame*.012,1.3,-.35).applyQuaternion(test.orientation));
     const start=performance.now();
     test.tick();
     const eyes=r.renderer.xr.getCamera().cameras;
     measures.push({frames:r.backend.stats.frames-count,time:performance.now()-start,order:node.view.order===order,left:eyes[0].matrixWorld.elements[0],right:eyes[1].matrixWorld.elements[0],drawn:r.backend.stats.visible,hud:r.hud.matrixWorld.elements[12],hudVisible:r.hud.visible});
    }
    return measures;
   };
   test.orderProbe.baseline=test.orderProbe.bench();
   const overlay=test.runtime.overlay;
   overlay.visible=false;test.tick();test.orderProbe.reference=await test.readNative(true);overlay.visible=true;
   test.orientation.identity();test.tick();
  });
  await page.evaluate(()=>{
   const {node}=test.orderProbe,realSort=node.sortKeys.bind(node);
   test.orderProbe.calls=0;
   node.sortKeys=async(...args)=>{
    const call=++test.orderProbe.calls;
    const sorted=await realSort(...args);
    if(call===1)await new Promise(resolve=>{test.orderProbe.release=resolve;});
    return sorted;
   };
   node.view.requestSort();
   test.tick();
  });
  await page.waitForFunction(()=>!!test.orderProbe.release);
  await page.evaluate(()=>{
   const r=test.runtime,{node}=test.orderProbe;
   const incoming=r.backend.createAsset(new URL('scan/lod-meta.json?incoming=1',location.href).href,{maxSh:0,onProgress(){},onError(error){test.errors.push(String(error));}});
   incoming.position.set(2.5,0,3);r.content.add(incoming);incoming.updateMatrixWorld(true);
   test.orderProbe.incoming=incoming;
   test.orderProbe.oldCollection=node.view.order.collection;
  });
  await page.waitForFunction(()=>{
   test.tick();
   const {node,incoming,oldCollection}=test.orderProbe;
   return incoming.stats.shown>0&&node.collection!==oldCollection&&node.view.order?.collection===oldCollection;
  });
  report.asyncOrder=await page.evaluate(async()=>{
   const r=test.runtime,{node}=test.orderProbe;
   const order=node.view.order,collection=node.collection;
   const measures=test.orderProbe.bench();
   r.overlay.visible=false;test.tick();const projection=await test.readNative(true);
   node.visible=false;test.tick();test.before=await test.readNative(true);node.visible=true;r.overlay.visible=true;
   // Read the saved frame's splats against the same camera with just splats hidden.
   const changed=projection.map((eye,index)=>{
    const background=test.before[index].pixels;
    let count=0;
    for(let i=0;i<eye.pixels.length;i+=4){
     if(Math.abs(eye.pixels[i]-background[i])+Math.abs(eye.pixels[i+1]-background[i+1])+Math.abs(eye.pixels[i+2]-background[i+2])>25)count++;
    }
    return count;
   });
   const baselineDelta=projection.map((eye,index)=>{
    const reference=test.orderProbe.reference[index].pixels;
    let count=0;
    for(let i=0;i<eye.pixels.length;i+=4){
     const pixel=i/4,x=(pixel%eye.width)/eye.width,y=Math.floor(pixel/eye.width)/eye.height;
     if(x<.25||x>.75||y<.25||y>.75)continue;
     if(Math.abs(eye.pixels[i]-reference[i])+Math.abs(eye.pixels[i+1]-reference[i+1])+Math.abs(eye.pixels[i+2]-reference[i+2])>25)count++;
    }
    return count;
   });
   const stillHeld=!!test.orderProbe.release;
   test.orderProbe.release();test.orderProbe.release=null;
   return {baseline:test.orderProbe.baseline,measures,changed,baselineDelta,stillHeld,workerCalls:test.orderProbe.calls,ordered:order.visible,oldCollection:order.collection.count,streamedCollection:collection.count,errors:test.errors};
  });
  const result=report.asyncOrder;
  assert.equal(result.workerCalls,1);assert.ok(result.stillHeld);
  assert.equal(result.ordered,result.oldCollection);
  assert.ok(result.baseline.every(frame=>frame.drawn===result.ordered),'the matched baseline must draw the same retained collection');
  assert.ok(result.streamedCollection>result.oldCollection,'the arriving streamed asset was queued while the previous order was held');
  assert.ok(result.measures.every((frame,index)=>frame.frames===index+1&&frame.order&&frame.drawn===result.ordered&&Math.abs(frame.left-Math.cos((index+1)*Math.PI/12))<1e-6&&Math.abs(frame.right-frame.left)<1e-6));
  assert.ok(result.changed.every(count=>count>20),'both eyes draw previously rear-facing splats with the old all-angle order: '+JSON.stringify(result.changed));
  assert.deepEqual(result.baselineDelta,[0,0],'holding the worker result introduces no central pixel differences at the same final camera pose');
  assert.ok(result.measures.every(frame=>frame.hudVisible)&&new Set(result.measures.map(frame=>frame.hud.toFixed(4))).size>8,'tracked wrist UI continues to move during ordering and streaming');
  await page.waitForFunction(()=>{
   test.tick();
   const {node,oldCollection}=test.orderProbe;
   return node.view.order?.collection===node.collection&&node.collection!==oldCollection;
  });
  result.appliedAfterRelease=await page.evaluate(()=>test.orderProbe.node.view.order.visible);
  assert.equal(result.appliedAfterRelease,result.streamedCollection);
  // Install via serialization, just as a remote inspector does. Deliberately
  // draw one frame using the old left/right view matrices as a positive control.
  await page.evaluate('globalThis.installPoseProbe=('+installQuestPoseProbe.toString()+'); void 0');
  report.poseProbe=await page.evaluate(()=>{
   const r=test.runtime,node=r.backend.node,originalFrame=r.frame,originalDraw=node.onBeforeRender;
   const orientation=test.orientation.clone(),rigPosition=r.rig.position.clone(),rigRotation=r.rig.quaternion.clone(),rigScale=r.rig.scale.clone();
   const probe=globalThis.installPoseProbe(r,4);
   r.rig.scale.setScalar(.5);r.rig.rotation.y=.35;r.rig.position.set(1,2,-1);test.orientation.identity();
   test.tick();
   const eyes=r.renderer.xr.getCamera().cameras,previous=eyes.map(eye=>eye.matrixWorldInverse.clone());
   const measuredDraw=node.onBeforeRender;
   node.onBeforeRender=function(renderer,scene,camera,...args){
    camera.cameras.forEach((eye,i)=>eye.matrixWorldInverse.copy(previous[i]));
    return measuredDraw.call(this,renderer,scene,camera,...args);
   };
   test.orientation.set(0,Math.sin(Math.PI/6),0,Math.cos(Math.PI/6));test.head.x+=.1;test.tick();
   node.onBeforeRender=measuredDraw;test.tick();
   node.visible=false;test.tick();node.visible=true;
   test.visibility('hidden');test.tick();test.visibility('visible');
   const sample=probe.snapshot();probe.uninstall();probe.uninstall();
   r.rig.position.copy(rigPosition);r.rig.quaternion.copy(rigRotation);r.rig.scale.copy(rigScale);
   test.head.x-=.1;test.orientation.copy(orientation);test.tick();
   return {...sample,restored:r.frame===originalFrame&&node.onBeforeRender===originalDraw};
  });
  const probe=report.poseProbe;
  assert.equal(probe.frames.length,4);assert.ok(probe.restored);
  assert.deepEqual(probe.frames.map(frame=>frame.poseStatus),['sampled','sampled','no-splat-draw','no-tracked-pose']);
  assert.ok(probe.frames[0].eyes.every(eye=>Math.abs(eye.angleErrorDeg-60)<1e-4&&Math.abs(eye.positionErrorM-.1)<1e-5));
  assert.ok(probe.frames[1].eyes.every(eye=>eye.angleErrorDeg<1e-4&&eye.positionErrorM<1e-5));
  assert.ok(Math.abs(probe.frames[0].trackingPose.quaternion[1]-.5)<1e-6);
  const {startRigPose,drawRigPose}=probe.frames[0];
  assert.deepEqual(startRigPose.position,drawRigPose.position);
  assert.ok(startRigPose.quaternion.every((v,i)=>Math.abs(v-drawRigPose.quaternion[i])<1e-12));
  assert.deepEqual(probe.frames[0].trackingPose,probe.frames[1].trackingPose);
  assert.notDeepEqual(probe.frames[0].eyes[0].drawnPose,probe.frames[1].eyes[0].drawnPose);
  assert.ok(probe.frames.every(frame=>frame.intervalMs>0&&frame.durationMs>=0));
  await page.evaluate('globalThis.installImageWitness=('+installQuestImageWitness.toString()+'); void 0');
  report.imageWitness=await page.evaluate(async()=>{
   const r=test.runtime,backend=r.renderer.backend,device=backend.device,layer=test.layers.at(-1);
   const original=layer.texture,size=[layer.textureWidth,layer.textureHeight,2];
   const frozen=device.createTexture({size,format:original.format,usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.COPY_SRC});
   const noRead=device.createTexture({size,format:original.format,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING});
   const pose=globalThis.installPoseProbe(r),sampledFrame=r.frame;
   const initialHeading=test.orientation.clone(),background=r.scene.background,initialOverlay=r.overlay.visible,space=r.renderer.outputColorSpace,tone=r.renderer.toneMapping;
   r.overlay.visible=false;
   let replay=false;
   const copy=(source,destination)=>{const e=device.createCommandEncoder();e.copyTextureToTexture({texture:source},{texture:destination},size);device.queue.submit([e.finish()]);};
   r.frame=function(...args){const value=sampledFrame.apply(this,args);if(replay)copy(frozen,layer.texture);return value;};
   const witness=globalThis.installImageWitness(r,pose,{everyFrames:1});
   const tick=async()=>{test.tick();for(let i=0;i<100&&witness.snapshot().pending;i++)await new Promise(resolve=>setTimeout(resolve,5));if(witness.snapshot().pending)throw Error('projection sample timed out');};
   try{
    test.orientation.identity();r.scene.background=background.clone().set('#1b389a');await tick();copy(original,frozen);
    test.orientation.set(0,1,0,0);r.scene.background=background.clone().set('#a43816');await tick();
    replay=true;await tick();await tick();replay=false;await tick();
    layer.texture=noRead;r.renderer.outputColorSpace='srgb-linear';r.renderer.toneMapping=0;await tick();
    r.renderer.outputColorSpace='srgb';await tick();
    r.scene.background=background.clone().set('#1b389a');await tick();
    return witness.snapshot();
   }finally{
    witness.uninstall();r.frame=sampledFrame;pose.uninstall();
    layer.texture=original;r.scene.background=background;r.overlay.visible=initialOverlay;r.renderer.outputColorSpace=space;r.renderer.toneMapping=tone;
    test.orientation.copy(initialHeading);test.tick();await device.queue.onSubmittedWorkDone();frozen.destroy();noRead.destroy();
   }
  });
  const imageRows=report.imageWitness.rows;
  assert.deepEqual(imageRows.map(row=>row.status),['sampled','sampled','sampled','sampled','sampled','copy-src-unavailable','sampled','sampled']);
  for(const i of [6,7]){
   assert.equal(imageRows[i].stage,'before-output-color-conversion');
   assert.equal(imageRows[i].projectionReadback,'copy-src-unavailable');
  }
  assert.ok(imageRows[6].hashes.every((hash,i)=>hash!==imageRows[7].hashes[i]));
  for(const index of [2,3]){
   assert.deepEqual(imageRows[index].hashes,imageRows[0].hashes);
   assert.equal(imageRows[index].reversionCandidate?.oldFrame,imageRows[0].frame);
  }
  for(const index of [0,1,4])assert.equal(imageRows[index].reversionCandidate,undefined);
  await page.evaluate('globalThis.installImageBurst=('+installQuestImageBurst.toString()+'); void 0');
  report.imageBurst=await page.evaluate(async()=>{
   const r=test.runtime,layer=test.layers.at(-1),device=r.renderer.backend.device,original=layer.texture;
   const size=[layer.textureWidth,layer.textureHeight,2],texture=usage=>device.createTexture({size,format:original.format,usage});
   const saved=texture(GPUTextureUsage.COPY_SRC|GPUTextureUsage.COPY_DST),locked=texture(GPUTextureUsage.RENDER_ATTACHMENT);
   const heading=test.orientation.clone(),background=r.scene.background,overlay=r.overlay.visible;
   const pose=globalThis.installPoseProbe(r,8),sampledFrame=r.frame;let index=0;
   const flashes=[131,371],midFlashes=[211,212,215];
   const middle=texture(GPUTextureUsage.COPY_SRC|GPUTextureUsage.COPY_DST);
   r.frame=function(...args){
    const value=sampledFrame.apply(this,args);
    if(index===1||flashes.includes(index)){
     const e=device.createCommandEncoder();
     e.copyTextureToTexture({texture:index===1?original:saved},{texture:index===1?saved:original},size);device.queue.submit([e.finish()]);
    }
    if(index===85||midFlashes.includes(index)){
     const encoder=device.createCommandEncoder();
     encoder.copyTextureToTexture({texture:index===85?original:middle},{texture:index===85?middle:original},size);
     device.queue.submit([encoder.finish()]);
    }
    return value;
   };
   const burst=globalThis.installImageBurst(r,pose,{frames:516});r.overlay.visible=false;
   try{
    await burst.ready;if(!burst.progress().prepared)throw Error(burst.progress().setupError);
    for(index=1;index<=516;index++){
     const stable=index>=70&&index<=95;
     const yaw=index===1?0:stable?1:2.9+Math.sin(index*.05)*.1;
     test.orientation.set(0,Math.sin(yaw/2),0,Math.cos(yaw/2));
     r.scene.background=background.clone().set(index===1?'#1b389a':stable?'#1c9830':'#a43816');
     if(index===516)layer.texture=locked;
     test.tick();
     // Yield to browser tasks occasionally without waiting for GPU completion.
     if(index%32===0)await new Promise(resolve=>setTimeout(resolve,0));
    }
    return await burst.finish();
   }finally{
    burst.uninstall();r.frame=sampledFrame;pose.uninstall();layer.texture=original;
    r.scene.background=background;r.overlay.visible=overlay;test.orientation.copy(heading);test.tick();
    await device.queue.onSubmittedWorkDone();saved.destroy();middle.destroy();locked.destroy();
   }
  });
  const burst=report.imageBurst;
  assert.equal(burst.sampled,515);assert.equal(burst.rows.length,516);
  assert.equal(burst.rows.at(-1).status,'texture-binding-unavailable');
  assert.deepEqual(burst.rows.filter(row=>row.firstImageFlashCandidate).map(row=>row.frame),[131,371]);
  assert.deepEqual(burst.rows.filter(row=>row.oldViewFlashCandidate).map(row=>row.frame),[131,215,371]);
  const preMotion=findPreMotionReturns(burst);
  assert.deepEqual(preMotion.filter(row=>row.eyes.every(eye=>eye&&eye.referenceFrame>=70&&eye.referenceFrame<=95)).map(row=>row.frame),[211,212,215]);
  for(const row of burst.rows.filter(row=>row.firstImageFlashCandidate))assert.deepEqual(row.hashes,burst.rows[0].hashes);
  result.desktopSortAfterExit=await page.evaluate(async()=>{
   const r=test.runtime;await r.renderer.xr.getSession().end();return r.backend.node.sortMode;
  });
  assert.equal(result.desktopSortAfterExit,'gpu');
  assert.deepEqual(result.errors,[]);assert.deepEqual(errors,[]);
  await fs.writeFile(path.join(output,'result.json'),JSON.stringify(report,null,2));
  console.log('PASS stereo projection during delayed CPU sort. '+output);
 }else if(nativeResume){
  page=await browser.newPage();const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url+'index.html?native');await page.waitForFunction(()=>window.test?.ready&&test.runtime.ready);
  assert.ok(await page.evaluate(()=>test.capabilities.nativeWebGPU),'the browser must run the actual WebGPU backend');
  await page.evaluate(()=>test.runtime.enterXR());
  report.resume=await page.evaluate(async()=>{
   const runtime=test.runtime,device=runtime.renderer.backend.device,session=runtime.renderer.xr.getSession(),layer=test.layers[0],initial=layer.texture;
   const gpuErrors=[];device.addEventListener('uncapturederror',event=>gpuErrors.push(event.error.message));
   test.tick(5);const before=await test.readNative();
   test.visibility('hidden');test.tick(3);test.replaceTexture();test.time+=5000;
   test.visibility('visible');test.tick(5);const after=await test.readNative();
   const rotated={newTexture:layer.texture!==initial,sameSession:runtime.renderer.xr.getSession()===session,sameLayer:runtime.renderer.xr._glProjLayer===layer};
   test.failOneFrame=true;test.tick(4);
   const transientKeptLayer=runtime.renderer.xr._glProjLayer===layer;
   test.failedLayer=layer;layer.texture.destroy();test.tick(5);
   const recoveredLayer=test.layers.at(-1),recovered=await test.readNative();
   const inSession=runtime.renderer.xr.getSession()===session&&runtime.renderer.xr._glProjLayer===recoveredLayer&&recoveredLayer!==layer;
   for(let n=0;n<5;n++){test.time+=510;test.tick(1);}
   test.visibility('visible-blurred');test.failAllLayers=true;test.tick(5);
   const blurredKeptLayer=runtime.renderer.xr._glProjLayer===recoveredLayer&&session.ended===0;
   test.visibility('visible');
   for(let n=0;n<12&&runtime.renderer.xr.isPresenting;n++){test.time+=510;test.tick(1);}
   return {before,after,rotated,transientKeptLayer,recovered,inSession,blurredKeptLayer,attempts:test.layers.length-1,endCalls:session.ended,presenting:runtime.renderer.xr.isPresenting,gpuErrors};
  });
  report.hardwareBoundary='synthetic session and XRGPUBinding; actual WebGPU renderer, Radix, TourRuntime and GPU projection textures';
  assert.ok(Object.values(report.resume.rotated).every(Boolean));
  assert.ok(report.resume.before.every(pixel=>pixel.slice(0,3).some(value=>value>0)),'before hiding, both eyes contain rendered pixels');
  assert.deepEqual(report.resume.after,report.resume.before,'both eyes render to the replacement textures after resuming');
  assert.ok(report.resume.transientKeptLayer,'one failed compositor frame does not recreate the layer');
  assert.ok(report.resume.inSession,'a failed layer is replaced without restarting the immersive session');
  assert.deepEqual(report.resume.recovered,report.resume.before,'the new layer renders both eyes after acquisition fails');
  assert.ok(report.resume.blurredKeptLayer,'a blurred session never replaces its layer or ends');
  assert.deepEqual([report.resume.attempts,report.resume.endCalls,report.resume.presenting],[3,1,false],'stable rendering resets the budget and the next incident ends after two replacement attempts');
  assert.deepEqual(report.resume.gpuErrors,[]);assert.deepEqual(errors,[]);
  await fs.writeFile(path.join(output,'result.json'),JSON.stringify(report,null,2));
  console.log('PASS WebGPU XR visibility and replacement projection texture. '+output);
 }else{
 for(const multiview of [false,true]){
  const errors=[],messages=[];page=await browser.newPage({viewport:{width:800,height:600}});page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(['warning','error'].includes(m.type()))messages.push(m.text());});
  let failSecond=true;
  await page.route('**/second-scan/lod-meta.json',route=>failSecond?route.fulfill({status:404,body:'Intentional metadata failure before retry'}):route.continue());
  const row={multiviewRequested:multiview,errors,messages};report.rows.push(row);
  await page.goto(url+'index.html?multiview='+(multiview?'1':'0'));await page.waitForFunction(()=>window.test?.ready&&test.runtime.ready);
  row.capabilities=await page.evaluate(()=>test.capabilities);
  if(multiview&&row.capabilities.ovr&&!row.capabilities.ovrFramebufferMultisample){
   // Desktop ANGLE can advertise OVR_multiview2 without the multisample entry
   // required by this pinned Three backend. Do not emulate that native method
   // or claim this machine proves Quest multiview rendering.
   row.unavailable='Native OVR_multiview2 lacks framebufferTextureMultisampleMultiviewOVR; genuine multiview requires headset validation.';await page.evaluate(()=>test.runtime.dispose());await page.close();page=undefined;continue;
  }
  await page.evaluate(()=>test.runtime.enterXR());await page.evaluate(()=>{test.tick(5);test.attach();});
  // Pipeline compilation is asynchronous. Observe real subsequent draws before
  // comparing the two actual projection texture layers/eye viewports.
  await page.waitForTimeout(100);await page.evaluate(()=>{test.tick(5);test.before=test.read();test.event('squeezestart');test.tick(3);});await page.waitForTimeout(100);await page.evaluate(()=>test.tick(5));
  row.open=await page.evaluate(()=>({state:test.snapshot(),pixels:test.compare()}));
  assert.ok(row.open.state.actualManager&&row.open.state.projectionLayer&&row.open.state.output);assert.ok(Object.values(row.open.state.identities).every(Boolean));assert.ok(row.open.state.controllers.every(c=>c.visible));assert.ok(row.open.state.menuOpen&&row.open.state.hudVisible);
  assert.equal(row.open.state.layers[0].array,multiview&&row.open.state.capabilities.ovr,'only genuine OVR support enables texture-array multiview');assert.equal(row.open.state.multiview,row.open.state.layers[0].array);assert.ok(row.open.pixels.every(eye=>eye.changed>300&&eye.bright>30),'menu background and text must draw into both actual projection eye textures: '+JSON.stringify(row.open));assert.ok(row.open.state.eyes.every(e=>Math.abs(e.determinant-1)<1e-6));assert.equal(row.open.state.glError,0);
  row.mount=await page.evaluate(()=>{
   const initial=test.mount(),left=test.controls[0];left.pose.elements[12]+=.10;test.tick(3);const moved=test.mount();
   const scene=test.runtime.active.id;left.untracked=true;test.tick(3);const fallback=test.mount();
   const settings=test.click(test.button('Settings'));const settingsOpen=!!test.button('Movement');
   left.untracked=false;test.tick(3);const restored=test.mount();
   const right=test.controls[1];right.untracked=true;test.tick(3);const leftFallback=test.mount();
   const leftCanSelect=test.click(test.button('Movement'),'left');right.untracked=false;test.tick(3);
   return {initial,moved,fallback,settings,settingsOpen,restored,leftFallback,leftCanSelect,scene,closed:test.click(test.button('Close menu'))};
  });
  assert.deepEqual([row.mount.initial.kind,row.mount.initial.leftPointing,row.mount.initial.rightPointing],['hand',false,true]);
  assert.ok(Math.abs(row.mount.moved.anchor[0]-row.mount.initial.anchor[0]-.1)<1e-5&&row.mount.moved.relative.every((n,i)=>Math.abs(n-row.mount.initial.relative[i])<1e-5),'the menu tracks the left hand and retains its position above the dock while facing the headset');
  assert.equal(row.mount.fallback.kind,'fallback');assert.ok(row.mount.fallback.rightPointing&&row.mount.settings&&row.mount.settingsOpen);
  assert.equal(row.mount.restored.kind,'hand');assert.equal(row.mount.closed,true,'the right ray can close the hand menu');
  assert.deepEqual([row.mount.leftFallback.kind,row.mount.leftFallback.leftPointing,row.mount.leftCanSelect],['fallback',true,true],'single-left-hand tracking can operate the fallback menu');
  row.closed=await page.evaluate(()=>test.snapshot());assert.equal(row.closed.menuOpen,false);assert.equal(row.closed.hudVisible,false);assert.ok(Object.values(row.closed.identities).every(Boolean));
  const crossed=await page.evaluate(()=>{
   test.aimBubble(0);test.event('selectstart','right');test.event('squeezestart','left');test.tick(3);
   const overNewMenu=test.aim(test.button('Settings'))===test.button('Settings');
   test.event('selectend','right');test.tick(3);
   const untouched=test.runtime.wristNavigation.tab==='scenes'&&!test.runtime.currentPage;
   test.event('squeezestart','left');test.tick(3);return {overNewMenu,untouched};
  });
  assert.deepEqual(crossed,{overNewMenu:true,untouched:true},'a press on a bubble cannot activate a menu action that appears before release');
  row.bubble=[];
  for(const degrees of [-65,65]){
   const aimed=await page.evaluate(pitch=>test.aimBubble(pitch),degrees*Math.PI/180);assert.equal(aimed,true,'tracked right controller reaches the pitched bubble');
   const missed=await page.evaluate(()=>{test.before=test.read();test.event('selectstart','right');const missed=!test.aim(test.bubble(),'right',.043);test.event('selectend','right');test.tick(4);return missed;});
   assert.equal(missed,true,'the bubble is missed at release by 2.5 degrees');
   await page.waitForFunction(()=>test.runtime.xrContent.page&&test.runtime.hud.children.some(object=>object.userData.imageState==='ready'));
   await page.evaluate(()=>test.tick(5));
   const content=await page.evaluate(()=>test.content());row.bubble.push({degrees,...content});
   assert.equal(content.page,'bubble-page');assert.equal(content.visible,true);assert.equal(content.mount,'hand');assert.equal(content.shade,true);
   assert.ok(content.physicalWidth>=.33&&content.physicalWidth<=.36,'the reader is within the authored wrist reading size');
   assert.ok(content.surfaces.length>0&&content.surfaces.every(size=>Math.max(...size)<=2048),'all popup textures are bounded, including invisible controls: '+JSON.stringify(content.surfaces));
   assert.ok(content.images.includes('ready'),'the popup loads an actual photograph texture');
   assert.ok(content.regions.every(region=>region.every(edge=>edge>0&&edge<1)),'the compact raised-wrist card is entirely in both eyes at either viewing pitch: '+JSON.stringify(content));
   assert.ok(content.pixels.every(eye=>eye.changed>300&&eye.bright>30),'wrist content produces legible pixels in both eyes: '+JSON.stringify(content));
   const tone=await page.evaluate(()=>test.tonePixels());row.bubble.at(-1).tone=tone;
   assert.ok(tone.dimmed.every((eye,index)=>eye.content>140&&Math.abs(eye.content-tone.undimmed[index].content)<12&&eye.world.every((sample,corner)=>sample>0&&sample<tone.undimmed[index].world[corner]*.9)),'reading shade dims the visible world across both eyes while leaving the card bright: '+JSON.stringify(tone));
   assert.ok(tone.motionVisible&&tone.motion.every((eye,index)=>eye.content>140&&Math.abs(eye.content-tone.dimmed[index].content)<12&&eye.world.every((sample,corner)=>sample<tone.dimmed[index].world[corner])),'motion fades and content shade remain separate without dimming the card: '+JSON.stringify(tone));
   const returned=await page.evaluate(()=>{
    const r=test.runtime,initial=test.mount();
    test.controls[0].pose.elements[12]+=.08;test.tick(3);
    const moved=test.mount(),worldBlocked=test.aim(test.bubble())!==test.bubble();
    const viaMenu=test.click(test.button('Tour menu'));
    const returned={page:r.currentPage,visible:r.hud.visible,mount:r.hudMount,shade:r.readingShade.visible,fade:r.fade.visible};
    const back=test.click(test.button('Back to content')),resumed=r.currentPage?.id,shadeRestored=r.readingShade.visible;
    test.click(test.button('Close content'));return {initial,moved,worldBlocked,viaMenu,returned,back,resumed,shadeRestored};
   });
   assert.ok(Math.abs(returned.moved.anchor[0]-returned.initial.anchor[0]-.08)<1e-5&&returned.moved.relative.every((n,i)=>Math.abs(n-returned.initial.relative[i])<1e-5),'open content follows the left hand and remains positioned above the dock');
   assert.equal(returned.worldBlocked,true,'an open panel prevents activation of world bubbles');
   assert.equal(returned.viaMenu,true,'right ray selects the Tour menu action on the wrist');
   assert.deepEqual(returned.returned,{page:null,visible:true,mount:'hand',shade:false,fade:false},'Tour menu suspends the reading card and its dimming');
   assert.ok(returned.back&&returned.resumed==='bubble-page'&&returned.shadeRestored,'Back to content restores the same reader and its dimming');
  }
  row.scroll=await page.evaluate(()=>{
   const r=test.runtime,left=test.controls[0],right=test.controls[1],motion=()=>[r.rig.position.toArray(),r.rig.rotation.y];
   if(!test.aimBubble(0)||!test.click(test.bubble()))throw Error('Could not open scrollable wrist content');
   const before=motion(),start=r.xrContent.offset;
   const away=r.hud.position.clone();away.x+=4;away.y+=4;away.z-=3;test.aimPoint(away);
   right.gamepad.axes=[0,0,.9,.85];test.tick(12);const offCard=r.xrContent.offset;
   test.aim(test.card());left.gamepad.axes=[0,0,.85,-.9];test.tick(12);const onCard=r.xrContent.offset,after=motion();
   left.gamepad.axes=[0,0,0,0];right.gamepad.axes=[0,0,0,0];
   const samePage=r.xrContent.page;
   left.untracked=true;test.tick(3);
   const rightFallback={...test.mount(),offset:r.xrContent.offset,samePage:r.xrContent.page===samePage};
   left.untracked=false;test.tick(3);
   const restored={...test.mount(),offset:r.xrContent.offset,samePage:r.xrContent.page===samePage};
   right.untracked=true;test.tick(3);left.gamepad.axes=[0,0,0,.85];
   const leftFallback=test.mount();test.tick(12);const leftStick=r.xrContent.offset;
   left.gamepad.axes=[0,0,0,0];
   const down=test.click(test.button('Down'),'left'),afterDown=r.xrContent.offset;
   const closed=test.click(test.button('Close content'),'left'),shadeClosed=r.readingShade.visible;
   right.untracked=false;test.tick(3);
   return {start,offCard,onCard,before,after,rightFallback,restored,leftFallback,leftStick,down,afterDown,closed,shadeClosed};
  });
  assert.equal(row.scroll.offCard,row.scroll.start,'right stick away from card does not scroll');
  assert.ok(row.scroll.onCard>row.scroll.offCard+.12,'aiming the right ray at the card enables thumbstick scroll');
  assert.deepEqual(row.scroll.before,row.scroll.after,'the modal routes neither stick to locomotion or turning');
  assert.deepEqual([row.scroll.rightFallback.kind,row.scroll.rightFallback.rightPointing,row.scroll.rightFallback.samePage,row.scroll.rightFallback.offset],['fallback',true,true,row.scroll.onCard],'left tracking loss preserves the document and scroll in a right-ray fallback');
  assert.deepEqual([row.scroll.restored.kind,row.scroll.restored.leftPointing,row.scroll.restored.samePage,row.scroll.restored.offset],['hand',false,true,row.scroll.onCard],'left tracking recovery returns the same content to the wrist');
  assert.deepEqual([row.scroll.leftFallback.kind,row.scroll.leftFallback.leftPointing,row.scroll.leftStick],['fallback',true,row.scroll.onCard],'left-only fallback frees its ray without stealing its thumbstick');
  assert.ok(row.scroll.down&&row.scroll.afterDown>row.scroll.leftStick&&row.scroll.closed&&!row.scroll.shadeClosed,'left-only fallback can scroll with the on-card button and close');
  assert.ok(await page.evaluate(()=>test.aimBubble(0)&&test.click(test.bubble())));
  await page.waitForFunction(()=>test.button('Enlarge image')?.userData.imageState==='ready');
  assert.ok(await page.evaluate(()=>{
   const r=test.runtime,offset=r.xrContent.offset;
   return test.click(test.button('Enlarge image'))&&r.xrContent.focus===0&&r.readingShade.visible&&test.click(test.button('Back to content'))&&r.xrContent.focus===-1&&r.xrContent.offset===offset&&r.readingShade.visible;
  }),'the wrist photograph and Back to content retain the reading state');
  assert.ok(await page.evaluate(()=>{
   const r=test.runtime;test.event('squeezestart','right');test.tick(3);
   return !r.currentPage&&r.hudMount==='hand'&&r.menuOpen&&!r.readingShade.visible&&test.click(test.button('Close menu'));
  }),'grip returns from content to the wrist menu');
  const changed=await page.evaluate(()=>test.click(test.runtime.descriptionLabel)&&test.click(test.button('Visit second scene')));
  assert.equal(changed,true,'the right ray follows an authored scene link from the wrist card');
  await page.waitForFunction(()=>{test.tick();return test.runtime.active?.id==='second'&&!!test.button('Retry scene');},{},{timeout:45000,polling:35});
  assert.ok(await page.evaluate(()=>!test.runtime.currentPage&&!test.runtime.readingShade.visible&&test.runtime.hudMount==='hand'),'a failed content scene link opens an undimmed retry on the wrist');
  failSecond=false;
  assert.ok(await page.evaluate(()=>test.click(test.button('Retry scene'))),'the right ray can retry the linked scene');
  await page.waitForFunction(()=>{test.tick();return test.runtime.active?.id==='second'&&test.runtime.ready;},{},{timeout:45000,polling:35});
  row.afterRecovery=await page.evaluate(()=>test.snapshot());assert.ok(Object.values(row.afterRecovery.identities).every(Boolean));
  assert.ok(await page.evaluate(()=>test.runtime.ready&&!test.runtime.readingShade.visible));
  assert.ok(await page.evaluate(()=>!test.runtime.menuOpen||test.click(test.button('Close menu'))),'the retry result leaves the wrist navigation usable');
  assert.ok(await page.evaluate(()=>test.aimBubble(0)&&test.click(test.bubble())));
  assert.ok(await page.evaluate(()=>test.runtime.currentPage?.id==='bubble-page'&&test.click(test.button('Close content'))&&!test.runtime.currentPage),'the same bubble opens on a new scene and closes via the right ray');
  assert.ok(await page.evaluate(()=>test.aimBubble(0)&&test.click(test.bubble())&&test.runtime.readingShade.visible));
  assert.ok(await page.evaluate(async()=>{const r=test.runtime;await r.renderer.xr.getSession().end();return !r.currentPage&&!r.readingShade.visible&&!r.hud.visible;}),'leaving XR clears the open wrist content and reading shade');
  const ignored=messages.filter(s=>s.startsWith("THREE.TSL: Return statement used in an inline 'Fn()'. Define a layout struct to allow return values.")||/^\[\.WebGL-[^\]]+\]GL Driver Message \(OpenGL, Performance, GL_CLOSE_PATH_NV, High\): GPU stall due to ReadPixels(?: \(this message will no longer repeat\))?$/.test(s)||s==='Failed to load resource: the server responded with a status of 404 (Not Found)');row.ignoredObserverWarnings=ignored;assert.deepEqual(errors,[]);assert.deepEqual(messages.filter(s=>!ignored.includes(s)),[],'no unexpected GPU/browser errors');
  await page.evaluate(()=>test.runtime.dispose());await page.close();page=undefined;
 }
 await fs.writeFile(path.join(output,'result.json'),JSON.stringify(report,null,2));console.log('PASS actual projection-layer textures: binocular wrist menus, pitched content and reading shade, focused photo, right-stick and single-controller scrolling, scene retry, and retained renderer/session. '+output);
 }
}catch(error){report.error=String(error);report.stack=error.stack;if(page)report.state=await page.evaluate(()=>window.test?.snapshot()).catch(()=>null);await fs.writeFile(path.join(output,'failure.json'),JSON.stringify(report,null,2));throw error;}
finally{if(page)await page.evaluate(async()=>{await test.runtime.renderer.xr.getSession()?.end();test.runtime.dispose();}).catch(()=>{});await browser?.close();server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));}
