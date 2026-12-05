// Stereo cards in VR (issue #21; specs/vr-home README section 6, plan T13), read eye by eye from the headset's own
// projection layer. The production TourRuntime, XRHome, XRLoadingCard, Three's XRManager and the WebGL 2 backend
// draw; only the native boundary is synthetic (the session and XRWebGLBinding, as in radix-xr-layers-check.mjs).
// The pictures are files beside the tour (scripts/stereo-test-picture.mjs): a pair whose left half is red with a
// white "L" and whose right half is blue with a white "R", a white square 24 px further right in the right half.
//
// Two paths, both drawn for real:
//  - one pass per eye (multiview off, a side-by-side projection layer): the card picks its half by three's `cameraIndex`;
//  - multiview on: both eyes in one pass into a two-layer texture array through the browser's OVR_multiview2, the card
//    picking its half by `gl_ViewID_OVR`. Desktop ANGLE has OVR_multiview2 but not the multisample entry point three
//    always calls; with this renderer's 0 samples that call is exactly framebufferTextureMultiviewOVR, so the check
//    supplies it as that (and fails if three ever asks for samples). What this cannot show: the Quest's own driver
//    and compositor.
//
// For each path, the home's stereo card and the loading card's preview, each read close up (a narrow field of view
// aimed at it) and at the normal 90 degrees: the left eye has the L on red and the right eye the R on blue (not
// swapped, not the same half in both, not the pair squeezed into the card), the square keeps its shape and is
// further right for the right eye by the pair's disparity, and the first and last pixel columns inside the picture
// have none of the other eye's colour (no bleed at the seam). A mono card is the same in both eyes. A pair that
// answers 404 and a 16:9 picture leave their cards mono, each said once in the console, with no page error. Only the
// page shown asks for pairs, once each. The card is still what a controller ray hits. Leaving a page, and the end of
// a load, release both textures of a stereo card. Outside a session the same material shows the left half. The wrist
// menu's scene gallery (createWristPanel) the same per eye; its 404 and 16:9 pairs are not asked for again. The wrist
// dock's saved views (createWristDock) the same, read above the shade under their names.
//   SPARK_TEST_BROWSER_CHANNEL=chrome node scripts/xr-stereo-cards-check.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
import {writePictures,POINTS,SQUARE,DISPARITY,isRed,isBlue,isWhite} from './stereo-test-picture.mjs';

const require=createRequire(import.meta.url),{startServer}=require('../desktop/server.cjs');
const output=path.resolve('test-output','xr stereo cards '+Date.now());await fs.mkdir(output,{recursive:true});
await writePictures(output);await fs.copyFile(path.join(output,'pair.png'),path.join(output,'page-two-pair.png'));
await fs.writeFile(path.join(output,'index.html'),'<!doctype html><link rel="icon" href="data:,"><style>html,body,#stage{width:100%;height:100%;margin:0;overflow:hidden}</style><div id="stage"></div><script type="module" src="./harness.js"></script>');
await fs.writeFile(path.join(output,'harness.ts'),String.raw`
import * as THREE from 'three';
import {TourRuntime} from '../../src/runtime';
import {createRadixBackend} from '../../src/rendering/radix';
import {blankProject,newScene,ProjectSchema} from '../../shared/project.mjs';
import {stereoCardMaterial,stereoCardTexture} from '../../src/xr-stereo-card';
import {createWristPanel} from '../../src/wrist-panel';
import {createWristDock} from '../../src/wrist-dock';
import {releaseUI} from '../../src/spatial-ui';
const EYE=600;
const state=window.test={layers:[],head:new THREE.Vector3(0,1.6,0),orientation:new THREE.Quaternion(),tan:1,ready:false,samples:[],disposed:[]};
const params=new URL(location.href).searchParams,multiview=params.get('multiview')==='1';
// OVR_multiview2 as the browser has it; three's multisample call, with 0 samples, is the plain multiview call.
const getExtension=WebGL2RenderingContext.prototype.getExtension;
WebGL2RenderingContext.prototype.getExtension=function(name){
 const ext=getExtension.call(this,name);
 if(name==='OVR_multiview2'&&ext&&!ext.framebufferTextureMultisampleMultiviewOVR)ext.framebufferTextureMultisampleMultiviewOVR=(target,attachment,texture,level,samples,base,views)=>{state.samples.push(samples);if(samples>0)throw Error('multisampled multiview asked for');ext.framebufferTextureMultiviewOVR(target,attachment,texture,level,base,views);};
 return ext;
};
// The projection layer: square eyes of EYE pixels, side by side in one texture, or one layer each of a texture array.
globalThis.XRWebGLBinding=class {
 constructor(session,gl){this.session=session;this.gl=gl;}
 createProjectionLayer(init){
  const gl=this.gl,array=init.textureType==='texture-array',scale=init.scaleFactor;
  const layer={textureWidth:Math.round((array?EYE:2*EYE)*scale),textureHeight:Math.round(EYE*scale),ignoreDepthValues:false,fixedFoveation:0,scale,array,init};
  const target=array?gl.TEXTURE_2D_ARRAY:gl.TEXTURE_2D,previous=gl.getParameter(array?gl.TEXTURE_BINDING_2D_ARRAY:gl.TEXTURE_BINDING_2D);
  layer.texture=gl.createTexture();gl.bindTexture(target,layer.texture);
  if(array)gl.texStorage3D(target,1,gl.RGBA8,layer.textureWidth,layer.textureHeight,2);else gl.texStorage2D(target,1,gl.RGBA8,layer.textureWidth,layer.textureHeight);
  gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
  layer.depth=gl.createTexture();gl.bindTexture(target,layer.depth);
  if(array)gl.texStorage3D(target,1,gl.DEPTH_COMPONENT24,layer.textureWidth,layer.textureHeight,2);else gl.texStorage2D(target,1,gl.DEPTH_COMPONENT24,layer.textureWidth,layer.textureHeight);
  gl.bindTexture(target,previous);state.layers.push(layer);return layer;
 }
 getViewSubImage(layer,view){return{colorTexture:layer.texture,depthStencilTexture:layer.depth,imageIndex:view.eye==='left'?0:1,viewport:{x:layer.array?0:view.eye==='left'?0:Math.floor(layer.textureWidth/2),y:0,width:layer.array?layer.textureWidth:Math.floor(layer.textureWidth/2),height:layer.textureHeight}};}
};
class Session extends EventTarget {
 inputSources=[];enabledFeatures=['local-floor','layers'];environmentBlendMode='opaque';visibilityState='visible';referenceSpace=new EventTarget();renderState={};callback=null;
 requestAnimationFrame(callback){this.callback=callback;return 1;}cancelAnimationFrame(){this.callback=null;}updateRenderState(value){Object.assign(this.renderState,value);}async requestReferenceSpace(){return this.referenceSpace;}async end(){this.dispatchEvent(new Event('end'));}
}
Object.defineProperty(navigator,'xr',{configurable:true,value:{isSessionSupported:async()=>true,requestSession:async()=>new Session()}});
const backend=await createRadixBackend({backend:'webgpu-gl',xr:true,multiview});
const runtime=state.runtime=new TourRuntime(document.querySelector('#stage'),backend);
runtime.renderer.backend.makeXRCompatible=async()=>{};
const gl=runtime.renderer.backend.gl;

const project=blankProject();project.title='Stereo cards';
const scene=(id,name,edit)=>{const s=newScene(id,name,'none/lod-meta.json');s.thumbnail='mono.png';s.thumbnailMode='custom';edit?.(s);return s;};
project.scenes=[
 scene('stereo','Stereo',s=>{s.stereoThumbnail='pair.png';}),
 scene('mono','Mono'),
 scene('missing','Missing pair',s=>{s.stereoThumbnail='missing-pair.jpg';}),
 scene('wide','Not a pair',s=>{s.stereoThumbnail='wide.png';}),
 scene('e','Fifth'),scene('f','Sixth'),
 scene('g','Seventh',s=>{s.stereoThumbnail='page-two-pair.png';}),
];
project.startScene='mono';
runtime.setTour(ProjectSchema.parse(project),{assetBaseUrl:'./',sceneUrls:{}},location.href);runtime.setHomeVisible(true);
state.tick=(frames=1)=>{for(let n=0;n<frames;n++){
 const session=runtime.renderer.xr.getSession();if(!session?.callback)throw Error('Missing XRManager callback');
 const near=session.renderState.depthNear||.05,far=session.renderState.depthFar||20000,t=near*state.tan,projection=new THREE.Matrix4().makePerspective(-t,t,t,-t,near,far),unit=new THREE.Vector3(1,1,1);
 const views=['left','right'].map((eye,index)=>({eye,transform:{matrix:new THREE.Matrix4().compose(state.head.clone().add(new THREE.Vector3(index?.032:-.032,0,0).applyQuaternion(state.orientation)),state.orientation,unit).elements},projectionMatrix:projection.elements}));
 const {x,y,z,w}=state.orientation;
 const pose={views,transform:{matrix:new THREE.Matrix4().compose(state.head,state.orientation,unit).elements,position:{...state.head,w:1},orientation:{x,y,z,w}}};
 const frame={session,getViewerPose:()=>pose,getPose:space=>{const source=state.controls?.find(s=>s.targetRaySpace===space);return source?{transform:{matrix:source.pose.elements}}:null;}};state.frame=frame;
 const callback=session.callback;session.callback=null;callback(performance.now(),frame);
}};
state.read=()=>{
 const layer=state.layers.at(-1),previousRead=gl.getParameter(gl.READ_FRAMEBUFFER_BINDING),previousDraw=gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING),readBuffer=gl.getParameter(gl.READ_BUFFER),framebuffer=gl.createFramebuffer(),eyes=[];
 try{gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);gl.readBuffer(gl.COLOR_ATTACHMENT0);for(let eye=0;eye<2;eye++){
  if(layer.array)gl.framebufferTextureLayer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,layer.texture,0,eye);else gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,layer.texture,0);
  const width=layer.array?layer.textureWidth:Math.floor(layer.textureWidth/2),pixels=new Uint8Array(width*layer.textureHeight*4);gl.readPixels(layer.array?0:eye*width,0,width,layer.textureHeight,gl.RGBA,gl.UNSIGNED_BYTE,pixels);eyes.push({width,height:layer.textureHeight,pixels});
 }}finally{gl.bindFramebuffer(gl.READ_FRAMEBUFFER,previousRead);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,previousDraw);gl.readBuffer(readBuffer);gl.deleteFramebuffer(framebuffer);}return eyes;
};
const card=id=>runtime.xrHome.group.children.find(child=>child.userData.card&&child.userData.sceneId===id);
const preview=()=>runtime.loadingCard.group.children.find(child=>child.userData.stereo);
// The picture box of a target, as a mesh and the share of its height the picture takes (a card's name strip is under it).
// A wrist menu card's box is inset (box, shares of the mesh) and shows the middle of the picture that covers it (crop, the
// share of the picture seen, u across and v down).
const FULL={u0:0,u1:1,v0:0,v1:1};
const target=which=>{
 if(which==='loading')return {mesh:preview(),share:1,box:{left:0,top:0,width:1,height:1},crop:FULL};
 if(typeof which==='object')return which.dock?state.dockTarget(which):state.wristTarget(which);
 const mesh=card(which),model=runtime.xrHome.model.cards.find(c=>c.sceneId===which),share=model.imageHeight/model.h;return {mesh,share,box:{left:0,top:0,width:1,height:share},crop:FULL};
};
/** Where a picture point (u, v) of a target is on its mesh, in the mesh's own units. */
const onMesh=({mesh,box,crop},u,v)=>{const {width,height}=mesh.geometry.parameters,bu=(u-crop.u0)/(crop.u1-crop.u0),bv=(v-crop.v0)/(crop.v1-crop.v0);return new THREE.Vector3(-width/2+(box.left+bu*box.width)*width,height/2-(box.top+bv*box.height)*height,0);};
/** Turn the head to the middle of a target's picture and set the field of view (tan of half its angle). */
state.look=(which,tan)=>{
 const found=target(which),{mesh,crop}=found;mesh.updateWorldMatrix(true,false);runtime.rig.updateWorldMatrix(true,false);
 const middle=runtime.rig.worldToLocal(mesh.localToWorld(onMesh(found,(crop.u0+crop.u1)/2,(crop.v0+crop.v1)/2)));
 state.orientation.setFromRotationMatrix(new THREE.Matrix4().lookAt(state.head,middle,new THREE.Vector3(0,1,0)));state.tan=tan;state.tick(3);
};
// Each eye: where the picture box is, the colour at points of one eye's picture (u across, v down), the white square's
// box in the middle of the picture, and the first and last pixel columns inside the picture.
state.eyes=(which,points,range=3,rows=[.3,.5,.7])=>{
 state.tick(2);
 const found=target(which),{mesh,crop}=found;
 const eyes=state.read(),cameras=runtime.renderer.xr.getCamera().cameras;mesh.updateWorldMatrix(true,false);
 return eyes.map(({width:w,height:h,pixels},index)=>{
  const at=(u,v)=>{const p=mesh.localToWorld(onMesh(found,u,v)).project(cameras[index]);return [(p.x+1)/2*w,(p.y+1)/2*h];};
  const colour=([x,y])=>{const i=(Math.floor(y)*w+Math.floor(x))*4;return [pixels[i],pixels[i+1],pixels[i+2]];};
  const [x0,y0]=at(crop.u0,crop.v0),[x1,y1]=at(crop.u1,crop.v1),top=Math.max(y0,y1),bottom=Math.min(y0,y1);
  // the white square, measured in the picture's own units along the line through its middle, across and then down
  const white=c=>c[0]>170&&c[1]>170&&c[2]>170;
  const run=(from,to)=>{let start=NaN,end=NaN;for(let k=0;k<=2000;k++){const t=k/2000,[u,v]=[from[0]+(to[0]-from[0])*t,from[1]+(to[1]-from[1])*t];if(white(colour(at(u,v)))){if(Number.isNaN(start))start=t;end=t;}}return [start,end];};
  const across=run([.38,.5],[.7,.5]),u0=.38+.32*across[0],u1=.38+.32*across[1],down=run([(u0+u1)/2,.15],[(u0+u1)/2,.85]),v0=.15+.7*down[0],v1=.15+.7*down[1];
  const square={centre:(u0+u1)/2*640,width:(u1-u0)*640,height:(v1-v0)*360};
  // the picture's own outermost columns, row by row: the first lit pixel from outside, within range px of the
  // pixel whose centre is the first (last) inside the picture where its edge projects on that row
  const lit=c=>c[0]+c[1]+c[2]>150,seen={left:[],right:[]};
  const edge=(u,v,step)=>{const [x,y]=at(u,v),start=step>0?Math.ceil(x-.5):Math.floor(x-.5);for(let k=-range;k<=range;k++){const c=colour([start+step*k,y]);if(lit(c)){seen[step>0?'left':'right'].push(k);return c;}}return [0,0,0];};
  const edges={left:rows.map(v=>edge(crop.u0,v,1)),right:rows.map(v=>edge(crop.u1,v,-1))};
  const strip=v=>{const [xl,y]=at(crop.u0,v),[xr]=at(crop.u1,v),a=Math.ceil(xl-.5),b=Math.floor(xr-.5);return Array.from({length:9},(_,k)=>colour([a-4+k,y]).join(',')).concat(['|'],Array.from({length:9},(_,k)=>colour([b-4+k,y]).join(',')));};
  return {inside:Math.min(x0,x1)>=1&&Math.max(x0,x1)<=w-1&&bottom>=1&&top<=h-1,found:seen,strip:strip(.5),box:{x0,x1,y0,y1,width:x1-x0,height:top-bottom},square,samples:points.map(([u,v])=>colour(at(u,v))),edges};
 });
};
/** One frame, and whether the target has stopped moving (the loading card turns to follow the head). */
let lastMatrix='',still=0;
state.still=which=>{state.tick(1);const {mesh}=target(which);mesh.updateWorldMatrix(true,false);const m=mesh.matrixWorld.elements.map(v=>v.toFixed(5)).join();still=m===lastMatrix?still+1:0;lastMatrix=m;return still>=5;};
/** Both eyes as one PNG (data URL), for the record. */
state.picture=()=>{const eyes=state.read(),w=eyes[0].width,h=eyes[0].height,canvas=document.createElement('canvas');canvas.width=2*w;canvas.height=h;const ctx=canvas.getContext('2d');eyes.forEach((eye,index)=>{const image=ctx.createImageData(w,h);for(let y=0;y<h;y++)image.data.set(eye.pixels.subarray((h-1-y)*w*4,(h-y)*w*4),y*w*4);ctx.putImageData(image,index*w,0);});return canvas.toDataURL('image/png');};
state.isStereo=id=>!!card(id)?.material?.userData?.stereo;
state.requested=()=>[...runtime.xrHome.stereoPictures.requested];
state.turnPage=delta=>{const turned=runtime.xrHome.turnPage(delta);state.tick(2);return turned;};
/** Note when the textures of a stereo mesh are disposed: the pair, and the flat card it faded from. */
state.watch=mesh=>{const material=mesh.material,names=[];for(const [name,texture] of [['pair',material.map],['flat',material.userData.flat]])texture.addEventListener('dispose',()=>state.disposed.push(name));return material.userData.stereo===true;};
state.watchCard=id=>state.watch(card(id));
state.watchLoading=()=>state.watch(preview());
state.attach=()=>{const session=runtime.renderer.xr.getSession();state.controls=['left','right'].map((hand,index)=>({handedness:hand,targetRayMode:'tracked-pointer',targetRaySpace:{},profiles:['oculus-touch-v3'],gamepad:{mapping:'xr-standard',axes:[0,0,0,0],buttons:Array.from({length:6},()=>({pressed:false,touched:false,value:0}))},pose:new THREE.Matrix4().compose(new THREE.Vector3(index?.25:-.25,1.3,-.35),new THREE.Quaternion(),new THREE.Vector3(1,1,1))}));session.inputSources.push(...state.controls);session.dispatchEvent(Object.assign(new Event('inputsourceschange'),{added:state.controls,removed:[]}));state.tick(3);};
state.aimAt=id=>{
 const mesh=card(id),source=state.controls[1],origin=new THREE.Vector3().setFromMatrixPosition(source.pose),goal=runtime.rig.worldToLocal(mesh.getWorldPosition(new THREE.Vector3()));
 source.pose.compose(origin,new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(origin,goal,new THREE.Vector3(0,1,0))),new THREE.Vector3(1,1,1));state.tick(3);
 runtime.controllerRay(runtime.controllers.find(controller=>controller.userData.handedness==='right'));
 return runtime.hitUI()===mesh;
};
state.multiview=()=>runtime.renderer.xr._useMultiview===true;
state.loading=on=>{
 runtime.setHomeVisible(!on);
 const url=name=>new URL(name,location.href).href;
 runtime.setLoading(on?{sceneId:'stereo',name:'Stereo',cover:url('mono.png'),fallbackCover:'',stereo:url('pair.png'),phase:'Downloading scene',completed:0,total:1}:null);state.tick(3);
 return runtime.loadingCard.shown;
};
state.loadingStereo=()=>!!preview();
// Outside a session: the same material on a plane, drawn by the page's camera, shows the left half.
state.flat=async()=>{
 const image=new Image();image.src='pair.png';await image.decode();
 const {map,width}=stereoCardTexture(image,{w:320,h:180,imageH:180,radius:0},()=>{},()=>{}),flatMap=new THREE.Texture();
 const material=stereoCardMaterial(flatMap,map,width);material.userData.fade.value=1;
 const scene=new THREE.Scene(),camera=new THREE.OrthographicCamera(-1,1,1,-1,0,10),plane=new THREE.Mesh(new THREE.PlaneGeometry(2,2),material);plane.position.z=-1;scene.add(plane);
 const target=new THREE.RenderTarget(64,36);runtime.renderer.setRenderTarget(target);runtime.renderer.render(scene,camera);runtime.renderer.setRenderTarget(null);
 const pixels=await runtime.renderer.readRenderTargetPixelsAsync(target,0,0,64,36);target.dispose();material.map.dispose();material.dispose();
 const at=(x,y)=>{const i=(y*64+x)*4;return [pixels[i],pixels[i+1],pixels[i+2]];};
 return {field:at(60,18),corner:at(62,2)};
};
// The wrist menu's scene gallery (issue #21 follow-up B): the panel as the runtime builds it, four cards (a pair, mono, a
// pair answering 404, a 16:9 picture), placed 1.6 m ahead at half size so a card's picture is as wide as a home card's.
const wristCards=()=>state.wristGroup?.children.filter(child=>child.userData.galleryCard)??[];
const wristCard=label=>wristCards().find(child=>child.userData.label===label);
state.wrist=()=>{
 runtime.setHomeVisible(false);
 const url=name=>new URL(name,location.href).href,group=new THREE.Group();group.name='wrist-gallery-test';
 const row=(label,stereo)=>({label,icon:'image_arrow_up',thumbnail:url('mono.png'),stereo:stereo?url(stereo):undefined,action:()=>{}});
 createWristPanel(group,{title:'Scenes',subtitle:'Stereo cards',close:()=>{},gallery:true,rows:[row('Stereo','pair.png'),row('Mono'),row('Missing pair','missing-pair.jpg'),row('Not a pair','wide.png')]});
 group.scale.setScalar(.5);group.position.set(0,1.6,-1.6);runtime.rig.add(group);state.wristGroup=group;state.tick(3);
 return wristCards().length;
};
state.wristStereo=label=>!!wristCard(label)?.material?.userData?.stereo;
state.watchWrist=label=>state.watch(wristCard(label));
state.closeWrist=()=>{releaseUI(state.wristGroup);state.wristGroup=undefined;state.tick(2);};
// A gallery card's picture box: 7 px in from the card's sides and top, 51 px above its bottom (src/wrist-panel.ts galleryCard).
state.wristTarget=({wrist})=>{
 const mesh=wristCard(wrist),{width,height}=mesh.geometry.parameters,W=width*400,H=height*400,cw=Math.ceil(W),ch=Math.ceil(H),bw=W-14,bh=H-51;
 const ratio=Math.max(bw/640,bh/360),su=bw/ratio/640,sv=bh/ratio/360;
 return {mesh,box:{left:7/cw,top:7/ch,width:bw/cw,height:bh/ch},crop:{u0:(1-su)/2,u1:(1+su)/2,v0:(1-sv)/2,v1:(1+sv)/2}};
};
// The wrist dock's saved views (issue #21 follow-up C): two views a page, each with a plane over its card for the pair.
state.dock=(views)=>{
 runtime.setHomeVisible(false);
 if(state.dockGroup)releaseUI(state.dockGroup);
 const url=name=>new URL(name,location.href).href,group=new THREE.Group();group.name='wrist-dock-test';
 createWristDock(group,{modes:[],menu:()=>{},sceneName:'Stereo cards',open:false,views:views.map(([label,stereo])=>({label,icon:'photo',thumbnail:url('mono.png'),stereo:stereo?url(stereo):undefined,action:()=>{}}))});
 group.scale.setScalar(.5);group.position.set(0,1.6,-1.6);runtime.rig.add(group);state.dockGroup=group;state.tick(3);
 return group.children.filter(child=>child.userData.viewCard).length;
};
const dockPlane=label=>state.dockGroup?.children.find(child=>child.userData.viewCard===label);
state.dockStereo=label=>!!dockPlane(label)?.material?.userData?.stereo;
state.watchDock=label=>state.watch(dockPlane(label));
state.closeDock=()=>{releaseUI(state.dockGroup);state.dockGroup=undefined;state.tick(2);};
// A saved view's picture covers its whole card (a stereo plane, or for a flat view its hit box, which has the card's size).
state.dockTarget=({dock})=>{
 const mesh=dockPlane(dock)??state.dockGroup.children.find(child=>child.name===dock),{width,height}=mesh.geometry.parameters,bw=width*400,bh=height*400;
 const ratio=Math.max(bw/640,bh/360),su=bw/ratio/640,sv=bh/ratio/360;
 return {mesh,box:{left:0,top:0,width:1,height:1},crop:{u0:(1-su)/2,u1:(1+su)/2,v0:(1-sv)/2,v1:(1+sv)/2}};
};
state.ready=true;
`);
await build({entryPoints:{harness:path.join(output,'harness.ts')},outdir:output,bundle:true,splitting:true,format:'esm',platform:'browser',target:'es2022',logLevel:'silent'});
const {server,url}=await startServer({root:output});let browser;
const report={output,rows:[]};
const fmt=c=>c.join(',');
/** Everything T13 promises of one eye pair of a stereo picture box; returns the numbers for the report. */
// fringe: the picture box is inside a translucent card (the wrist menu's), so its outermost column may be the eye's own
// colour blended with that grey; it must still have none of the other half (no more of the other colour than of green).
function judge(label,[left,right],{fringe=false}={}){
 const where=`${label}: `;if(process.env.STEREO_DEBUG)console.log(label,JSON.stringify([left.box,left.found,right.found]),'\n',left.strip.join(' '),'\n',right.strip.join(' '));
 assert.ok(left.inside&&right.inside,where+'the whole picture is in view in both eyes');
 // the letters: L on red in the left eye, R on blue in the right
 const [lL,lR,lU]=left.samples,[rL,rR,rU]=right.samples;
 assert.ok(isWhite(lL)&&isRed(lR)&&isWhite(lU),where+`the left eye has the L (foot ${fmt(lL)}, R's top bar ${fmt(lR)}, upright ${fmt(lU)})`);
 assert.ok(isBlue(rL)&&isWhite(rR)&&isWhite(rU),where+`the right eye has the R (L's foot ${fmt(rL)}, top bar ${fmt(rR)}, upright ${fmt(rU)})`);
 const field=e=>e.samples.slice(3);
 assert.ok(field(left).every(isRed),where+'red across the left eye\'s picture: '+JSON.stringify(field(left)));
 assert.ok(field(right).every(isBlue),where+'blue across the right eye\'s picture (so not the pair squeezed into the card): '+JSON.stringify(field(right)));
 // the seam: the first and last columns inside the picture are wholly the eye's own colour
 for(const [eye,own,other] of [[left,isRed,2],[right,isBlue,0]])for(const side of ['left','right'])for(const c of eye.edges[side])assert.ok(fringe?c[2-other]>c[other]&&Math.abs(c[other]-c[1])<=20:own(c)&&c[other]<40,where+`${eye===left?'left':'right'} eye, ${side} edge column: ${fmt(c)} has none of the other half`);
 for(const eye of [left,right])assert.ok([...eye.found.left,...eye.found.right].length===6,where+'the picture\'s edges are where the box projects, within 3 px: '+JSON.stringify(eye.found));
 // the square: its size in the picture's own pixels (proportions kept, nothing squeezed), and its shift between the eyes
 for(const eye of [left,right]){const q=eye.square;assert.ok(Math.abs(q.width/SQUARE.size-1)<.1&&Math.abs(q.height/SQUARE.size-1)<.1,where+`the square keeps its size and shape: ${q.width.toFixed(1)} × ${q.height.toFixed(1)} picture px of ${SQUARE.size} × ${SQUARE.size}`);}
 const shift=right.square.centre-left.square.centre;
 assert.ok(Math.abs(shift-DISPARITY)<=4,where+`the right eye sees the square ${DISPARITY} px of the pair further right: ${shift.toFixed(1)}`);
 return {boxPx:[left.box.width.toFixed(0),left.box.height.toFixed(0)].join('×'),letters:{left:[lL,lR,lU].map(fmt),right:[rL,rR,rU].map(fmt)},edges:{left:left.edges,right:right.edges,offsetPx:[left.found,right.found]},strip:[left.strip.join(' '),right.strip.join(' ')],square:[left.square,right.square].map(q=>`${q.width.toFixed(1)}×${q.height.toFixed(1)}`),disparity:+shift.toFixed(1)};
}
// A saved view's card has its name over a shade on its lower half: the letters and colours are read where the shade has
// not begun (the R's top bar, which is white only in the right eye, and the background above the square), the square across
// its middle (its size across and its shift), the edges on rows above the shade.
const VIEW_POINTS=[POINTS.rOnly,[.8,.25],[.42,.15],[.95,.2],[.7,.12]];
function judgeView(label,[left,right]){
 const where=`${label}: `;
 assert.ok(left.inside&&right.inside,where+'the whole picture is in view in both eyes');
 const [lR,...lField]=left.samples,[rR,...rField]=right.samples;
 assert.ok(isRed(lR)&&isWhite(rR),where+`the R's top bar: red in the left eye (${fmt(lR)}), white in the right (${fmt(rR)})`);
 assert.ok(lField.every(isRed)&&rField.every(isBlue),where+'red across the left eye\'s picture, blue across the right\'s: '+JSON.stringify([lField,rField]));
 // (the outermost column may blend with the dock's own flat card under the plane; it must have no more of the other eye's colour than of green)
 for(const [eye,other] of [[left,2],[right,0]])for(const side of ['left','right'])for(const c of eye.edges[side])assert.ok(Math.abs(c[other]-c[1])<=20,where+`${eye===left?'left':'right'} eye, ${side} edge column: ${fmt(c)} has none of the other half`);
 for(const eye of [left,right])assert.ok([...eye.found.left,...eye.found.right].length===4,where+'the picture\'s edges are where the box projects, within 3 px: '+JSON.stringify(eye.found));
 for(const eye of [left,right])assert.ok(Math.abs(eye.square.width/SQUARE.size-1)<.1,where+`the square keeps its width: ${eye.square.width.toFixed(1)} of ${SQUARE.size}`);
 const shift=right.square.centre-left.square.centre;
 assert.ok(Math.abs(shift-DISPARITY)<=4,where+`the right eye sees the square ${DISPARITY} px of the pair further right: ${shift.toFixed(1)}`);
 return {boxPx:[left.box.width.toFixed(0),left.box.height.toFixed(0)].join('×'),disparity:+shift.toFixed(1)};
}
const record=async(page,name)=>fs.writeFile(path.join(output,name+'.png'),Buffer.from((await page.evaluate(()=>test.picture())).split(',')[1],'base64'));
const points=[POINTS.lOnly,POINTS.rOnly,POINTS.upright,...POINTS.field];
try{
 browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL==='bundled'?undefined:process.env.SPARK_TEST_BROWSER_CHANNEL||'msedge',headless:true,args:['--enable-webgl','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 for(const multiview of [false,true]){
  const page=await browser.newPage({viewport:{width:800,height:600}}),errors=[],warnings=[],row={multiview};report.rows.push(row);
  page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='warning'||message.type()==='error')warnings.push(message.text());});
  await page.goto(url+'index.html?multiview='+(multiview?'1':'0'));await page.waitForFunction(()=>window.test?.ready).catch(error=>{throw Error('the harness did not start: '+JSON.stringify(errors),{cause:error});});
  // outside a session (before it starts) the stereo material shows the left half
  row.flat=await page.evaluate(()=>test.flat());
  assert.ok(isRed(row.flat.field)&&isRed(row.flat.corner),'outside a session the material shows the left half: '+JSON.stringify(row.flat));
  await page.evaluate(()=>test.runtime.enterXR());
  await page.evaluate(()=>test.tick(5));
  await page.waitForFunction(()=>{test.tick(1);return test.isStereo('stereo');},null,{timeout:30000,polling:100}).catch(async error=>{throw Error('the stereo card did not turn stereo: '+JSON.stringify({errors,warnings,requested:await page.evaluate(()=>test.requested()).catch(()=>null),cards:await page.evaluate(()=>test.runtime.xrHome.group.children.filter(c=>c.userData.card).map(c=>c.userData.sceneId)).catch(()=>null)}),{cause:error});});
  // past the 0.15 s cross-fade
  await page.waitForTimeout(300);await page.evaluate(()=>test.tick(5));
  row.path=await page.evaluate(()=>({multiview:test.multiview(),array:test.layers.at(-1).array,samples:[...new Set(test.samples)]}));
  assert.equal(row.path.multiview,multiview,'the path asked for is the path drawn');assert.equal(row.path.array,multiview,'multiview draws into a texture array');
  if(multiview)assert.deepEqual(row.path.samples,[0],'three asked for no multisampling');
  // the home's stereo card, close up and at the normal field of view
  await page.evaluate(()=>test.look('stereo',.14));await page.waitForFunction(()=>test.still('stereo'),null,{polling:50});
  await record(page,`eyes-card-${multiview?'multiview':'per-eye'}`);
  row.card=judge('stereo card, close up',await page.evaluate(points=>test.eyes('stereo',points),points));
  await page.evaluate(()=>test.look('stereo',1));
  const wide=await page.evaluate(points=>test.eyes('stereo',points),points);
  // at 90 degrees the picture is ~70 px wide: letters, colours and edges only (the square is too small to measure to 4 px)
  for(const [eye,own,name] of [[wide[0],isRed,'left'],[wide[1],isBlue,'right']]){assert.ok(eye.samples.slice(3).every(own),`stereo card at 90 degrees, ${name} eye: `+JSON.stringify(eye.samples));for(const c of [...eye.edges.left,...eye.edges.right])assert.ok(own(c),`stereo card at 90 degrees, ${name} eye edge: ${fmt(c)}`);}
  row.cardAt90={boxPx:wide[0].box.width.toFixed(0),left:wide[0].samples.map(fmt),right:wide[1].samples.map(fmt)};
  // a mono card: the same picture in both eyes
  await page.evaluate(()=>test.look('mono',.14));
  const monoEyes=await page.evaluate(points=>test.eyes('mono',points),[[.25,.5],[.75,.5],[.05,.2],[.95,.8],[.4,.5],[.6,.5]]);row.mono=monoEyes.map(e=>e.samples.map(fmt));
  assert.ok(monoEyes[0].samples.every((c,i)=>c.every((v,k)=>Math.abs(v-monoEyes[1].samples[i][k])<=8)),'a mono card is the same in both eyes: '+JSON.stringify(row.mono));
  assert.ok(monoEyes[0].samples[0][1]>100&&monoEyes[0].samples[0][0]<60&&monoEyes[0].samples[1][0]>150,'and it is the mono picture, green then yellow: '+JSON.stringify(row.mono));
  assert.equal(await page.evaluate(()=>test.isStereo('mono')),false);
  // a pair that answers 404 and a 16:9 picture: mono, no error on the page
  assert.deepEqual(await page.evaluate(()=>[test.isStereo('missing'),test.isStereo('wide')]),[false,false],'a failed pair and a 16:9 picture stay mono');
  // only the page shown asks for pairs, each once
  const names=list=>list.map(r=>r.split('/').pop());
  row.requested=names(await page.evaluate(()=>test.requested()));
  assert.deepEqual(row.requested.sort(),['missing-pair.jpg','pair.png','wide.png'],'three stereo cards on the first page, three requests');
  await page.evaluate(()=>test.look('stereo',1));
  assert.equal(await page.evaluate(()=>test.watchCard('stereo')),true);
  assert.equal(await page.evaluate(()=>test.turnPage(1)),true);
  assert.deepEqual(await page.evaluate(()=>test.disposed.sort()),['flat','pair'],'leaving the page releases both textures of the stereo card');
  await page.waitForFunction(()=>{test.tick(1);return test.requested().some(r=>/page-two-pair/.test(r));},null,{polling:100});
  await page.evaluate(()=>test.turnPage(-1));await page.waitForFunction(()=>{test.tick(1);return test.isStereo('stereo');},null,{polling:100});
  assert.equal(names(await page.evaluate(()=>test.requested())).filter(n=>n==='pair.png').length,1,'a pair is fetched once a session');
  // the card is still what a controller ray hits
  await page.evaluate(()=>test.attach());
  assert.equal(await page.evaluate(()=>test.aimAt('stereo')),true,'the stereo card is the hit plane');
  // the loading card's preview
  assert.equal(await page.evaluate(()=>test.loading(true)),true,'the loading card is up');
  await page.waitForFunction(()=>{test.tick(1);return test.loadingStereo();},null,{timeout:30000,polling:100});
  await page.waitForTimeout(300);await page.evaluate(()=>test.tick(5));
  await page.evaluate(()=>test.look('loading',.17));await page.waitForFunction(()=>test.still('loading'),null,{polling:50});await page.evaluate(()=>test.look('loading',.17));await page.waitForFunction(()=>test.still('loading'),null,{polling:50});
  await record(page,`eyes-loading-${multiview?'multiview':'per-eye'}`);
  row.loading=judge('loading card preview, close up',await page.evaluate(([points,range])=>test.eyes('loading',points,range),[points,3]));
  assert.equal(await page.evaluate(()=>test.watchLoading()),true);
  await page.evaluate(()=>{test.disposed.length=0;test.loading(false);});
  assert.deepEqual(await page.evaluate(()=>test.disposed.sort()),['flat','pair'],'the end of the load releases both textures of the preview');
  // the wrist menu's gallery: the same per eye, the mono card the same in both eyes, the 404 and 16:9 pairs mono
  assert.equal(await page.evaluate(()=>test.wrist()),4,'four gallery cards');
  await page.waitForFunction(()=>{test.tick(1);return test.wristStereo('Stereo');},null,{timeout:30000,polling:100});
  await page.waitForTimeout(300);await page.evaluate(()=>test.tick(5));
  await page.evaluate(()=>test.look({wrist:'Stereo'},.17));
  await record(page,`eyes-wrist-${multiview?'multiview':'per-eye'}`);
  row.wrist=judge('wrist menu card, close up',await page.evaluate(points=>test.eyes({wrist:'Stereo'},points),points),{fringe:true});
  await page.evaluate(()=>test.look({wrist:'Mono'},.17));
  const wristMono=await page.evaluate(points=>test.eyes({wrist:'Mono'},points),[[.25,.5],[.75,.5],[.1,.3],[.9,.7],[.4,.5],[.6,.5]]);row.wristMono=wristMono.map(e=>e.samples.map(fmt));
  assert.ok(wristMono[0].samples.every((c,i)=>c.every((v,k)=>Math.abs(v-wristMono[1].samples[i][k])<=8)),'a mono wrist card is the same in both eyes: '+JSON.stringify(row.wristMono));
  assert.ok(wristMono[0].samples[0][1]>100&&wristMono[0].samples[0][0]<60&&wristMono[0].samples[1][0]>150,'and it is the mono picture, green then yellow: '+JSON.stringify(row.wristMono));
  assert.deepEqual(await page.evaluate(()=>['Mono','Missing pair','Not a pair'].map(label=>test.wristStereo(label))),[false,false,false],'mono, 404 and 16:9 wrist cards stay mono');
  assert.equal(await page.evaluate(()=>test.watchWrist('Stereo')),true);
  await page.evaluate(()=>{test.disposed.length=0;test.closeWrist();});
  assert.deepEqual(await page.evaluate(()=>test.disposed.sort()),['flat','pair'],'closing the wrist menu releases both textures of a stereo card');
  assert.equal(names(await page.evaluate(()=>test.requested())).filter(n=>n==='missing-pair.jpg'||n==='wide.png').length,2,'the 404 and the 16:9 pair are not asked for again by the wrist menu');
  // the wrist dock's saved views: a stereo view per eye, a flat view the same in both eyes; a 404 and a 16:9 pair flat
  assert.equal(await page.evaluate(()=>test.dock([['Stereo view','pair.png'],['Flat view']])),1,'one stereo plane, for the view with a pair');
  await page.waitForFunction(()=>{test.tick(1);return test.dockStereo('Stereo view');},null,{timeout:30000,polling:100});
  await page.waitForTimeout(300);await page.evaluate(()=>test.tick(5));
  await page.evaluate(()=>test.look({dock:'Stereo view'},.13));
  await record(page,`eyes-view-${multiview?'multiview':'per-eye'}`);
  row.view=judgeView('saved view card, close up',await page.evaluate(([points,rows])=>test.eyes({dock:'Stereo view'},points,3,rows),[VIEW_POINTS,[.25,.35]]));
  await page.evaluate(()=>test.look({dock:'Flat view'},.13));
  const viewMono=await page.evaluate(points=>test.eyes({dock:'Flat view'},points),[[.25,.3],[.75,.3],[.1,.2],[.9,.2],[.4,.3],[.6,.3]]);row.viewMono=viewMono.map(e=>e.samples.map(fmt));
  assert.ok(viewMono[0].samples.every((c,i)=>c.every((v,k)=>Math.abs(v-viewMono[1].samples[i][k])<=8)),'a flat saved view is the same in both eyes: '+JSON.stringify(row.viewMono));
  assert.ok(viewMono[0].samples[0][1]>100&&viewMono[0].samples[0][0]<60&&viewMono[0].samples[1][0]>150,'and it is the mono picture, green then yellow: '+JSON.stringify(row.viewMono));
  assert.equal(await page.evaluate(()=>test.watchDock('Stereo view')),true);
  await page.evaluate(()=>{test.disposed.length=0;test.closeDock();});
  assert.deepEqual(await page.evaluate(()=>test.disposed.sort()),['flat','pair'],'repainting the dock releases both textures of a stereo view card');
  assert.equal(await page.evaluate(()=>test.dock([['Missing view','missing-pair.jpg'],['Wide view','wide.png']])),2);
  await page.evaluate(async()=>{for(let i=0;i<20;i++){test.tick(1);await new Promise(r=>setTimeout(r,20));}});
  assert.deepEqual(await page.evaluate(()=>[test.dockStereo('Missing view'),test.dockStereo('Wide view')]),[false,false],'a 404 and a 16:9 pair leave saved views flat');
  await page.evaluate(()=>test.closeDock());
  // memory: leaving the home and coming back, and turning pages, five times over, leaves no textures behind
  const textures=()=>page.evaluate(()=>test.runtime.renderer.info.memory.textures);
  await page.evaluate(()=>{test.runtime.setHomeVisible(true);test.tick(3);});
  await page.waitForFunction(()=>{test.tick(1);return test.isStereo('stereo');},null,{timeout:30000,polling:100});
  row.textures=[await textures()];
  for(let visit=0;visit<5;visit++){
   await page.evaluate(()=>{test.runtime.setHomeVisible(false);test.tick(3);test.runtime.setHomeVisible(true);test.tick(3);test.turnPage(1);test.tick(3);test.turnPage(-1);});
   await page.waitForFunction(()=>{test.tick(1);return test.isStereo('stereo');},null,{timeout:30000,polling:100});
   row.textures.push(await textures());
  }
  assert.ok(row.textures.at(-1)<=row.textures[0],'no textures accumulate over repeated home visits and page turns: '+row.textures.join(' → '));
  row.warnings=warnings.filter(w=>/3D preview/.test(w));
  assert.equal(row.warnings.length,2,'the 404 and the 16:9 picture are each said once in the console: '+JSON.stringify(warnings));
  assert.deepEqual(errors,[],'no page errors');
  await page.close();
 }
 await fs.writeFile(path.join(output,'result.json'),JSON.stringify(report,null,2));
 for(const row of report.rows)console.log(`${row.multiview?'multiview (gl_ViewID_OVR)':'one pass per eye (cameraIndex)'}: card ${row.card.boxPx} px, square ${row.card.square.join(' / ')}, disparity ${row.card.disparity} px of ${DISPARITY}; loading preview ${row.loading.boxPx} px, disparity ${row.loading.disparity}; wrist card ${row.wrist.boxPx} px, disparity ${row.wrist.disparity}; saved view ${row.view.boxPx} px, disparity ${row.view.disparity}; textures over visits ${row.textures.join('→')}; letters L ${row.card.letters.left.join(' ')} | R ${row.card.letters.right.join(' ')}`);
 console.log(`PASS stereo cards: each eye its half on both paths. ${output}`);
}catch(error){await fs.writeFile(path.join(output,'result.json'),JSON.stringify({...report,error:String(error?.stack||error)},null,2)).catch(()=>{});throw error;}
finally{await browser?.close();server.close();}
