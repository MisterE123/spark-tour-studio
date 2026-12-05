// Shared by the checks of the runtime on voxel collision: a small tour whose
// colliders are written with the test octree builder (no GPU needed), the
// exported viewer opened on it in a headless browser, and an emulated headset.
//
// SPARK_TEST_BROWSER_CHANNEL selects the browser (default msedge, as the other
// viewer checks; `chrome` or `chromium` elsewhere). SPARK_PACKAGE_DIR or
// SPARK_PACKAGED serve the packaged viewer instead of `dist`.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {chromium} from '@playwright/test';
import {blankProject,newScene} from '../shared/project.mjs';
import {voxelStudioBlock} from '../shared/voxel-generation.mjs';
import {VOXEL_JSON_NAME,VOXEL_BIN_NAME} from '../shared/voxel-collision-files.mjs';
import {voxelScene} from '../tests/voxel-fixture.mjs';
import {sogLodFixture} from '../tests/sog-fixtures.mjs';

const require=createRequire(import.meta.url),{startServer}=require('../desktop/server.cjs');
export const identity=()=>({position:[0,0,0],rotation:[0,0,0],scale:1});

/**
 * The scene the checks walk and fly in, in world metres, floor top at y = 0.
 * The grid is 12 x 4 x 12 m around the origin and open above.
 *
 *  - a wall along x = -2 (2.5 m high) from z = -6 to 3, with a doorway 1 m wide at z = 0;
 *  - a step 0.25 m high over x 2..6, z -6..-2, which the walker climbs;
 *  - a block 0.6 m high over x 2..6, z 2..6, which it does not;
 *  - a pillar 1 m square and 2 m high at x 0, z -3.5;
 *  - a low wall 0.6 m high and 0.2 m wide at x 4, z -1..1: seen over, walked around, not stood on;
 *  - a beam over z 4.5..5, x -1.5..1.5 with 1.4 m under it: room to crouch, not to stand;
 *  - a closed cell over x -6..-4, z 4..6: floor nobody can walk to.
 */
export function arena(){
 return voxelScene({size:[12,4.4,12],origin:[-6,-.4,-6]})
  .box(-6,-.4,-6,6,0,6)
  .box(-2,0,-6,-1.8,2.5,3).carve(-2,0,-.5,-1.8,2.2,.5)
  .box(2,0,-6,6,.25,-2)
  .box(2,0,2,6,.6,6)
  .box(-.5,0,-4,.5,2,-3)
  .box(3.9,0,-1,4.1,.6,1)
  .box(-1.5,1.4,4.5,1.5,2.5,5)
  .box(-4.2,0,4,-4,2.5,6).box(-6,0,4,-4,2.5,4.2);
}
/**
 * A bare floor 20 m square with its top at y = 0 under 4 m of open air, at 10 cm voxels: the
 * collision of checks that only need something to walk on.
 */
export function floorVoxels(){return voxelScene({size:[20,4.4,20],origin:[-10,-.4,-10],res:.1}).box(-10,-.4,-10,10,0,10);}
/** The walking capsule the runtime uses at the default eye height and step height. */
export const WALK_CAPSULE={height:1.8,radius:.2,hover:.3};

/** Write a collider pair and return the scene's reference to it. `studio` is the transform recorded as the one it was generated in. */
export async function writeCollider(root,id,scene,studio){
 const {metadata,buffer}=scene.octree();
 if(studio)metadata.studio=voxelStudioBlock({transform:studio,scope:'selected',volumes:[],options:{detail:.05,sceneType:'open',opacityCutoff:.1},seed:[0,1,0],capsule:{height:1.7,radius:.2}});
 const folder=path.join(root,'colliders',id);await fs.mkdir(folder,{recursive:true});
 await fs.writeFile(path.join(folder,VOXEL_JSON_NAME),JSON.stringify(metadata));await fs.writeFile(path.join(folder,VOXEL_BIN_NAME),new Uint8Array(buffer));
 return `colliders/${id}/${VOXEL_JSON_NAME}`;
}

/** A scene on the shared splat fixture with one viewpoint, which is also its walking start. */
export function tourScene(id,name,{position=[0,1.7,3],rotation=[0,0,0],modes=['jumps','explore','fly']}={}){
 const scene=newScene(id,name,'scan/lod-meta.json');
 scene.modes=modes;scene.viewpoints[0].position=position;scene.viewpoints[0].rotation=rotation;scene.walkStart=scene.entry;
 return scene;
}

/** Write the tour's configuration and its splat files under `root`. */
export async function writeTour(root,scenes,edit=project=>project){
 const project=blankProject();project.scenes=scenes;project.startScene=scenes[0].id;edit(project);
 await fs.mkdir(path.join(root,'config'),{recursive:true});
 for(const [name,bytes]of Object.entries(sogLodFixture().files)){const file=path.join(root,'scan',name);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,bytes);}
 await fs.writeFile(path.join(root,'config/tour.json'),JSON.stringify(project));await fs.writeFile(path.join(root,'config/hosting.json'),'{}');
 return project;
}

/**
 * Serve the viewer with the tour under `root` and open it. The returned page
 * has entered the tour (unless `enter` is false: the page stays on the welcome
 * screen) and its runtime is `window.tourRuntime`. A deadline
 * outside the page kills the browser if the check hangs.
 */
export async function openViewer(root,{viewport={width:1000,height:750},seconds=240,xr=false,enter=true}={}){
 const viewer=process.env.SPARK_PACKAGE_DIR?path.resolve(process.env.SPARK_PACKAGE_DIR,'resources/viewer'):path.resolve(process.env.SPARK_PACKAGED?'release/win-unpacked/resources/viewer':'dist');
 const {server,url}=await startServer({root:viewer,resolve:name=>/^(config|colliders|scan|media)\//.test(name)?{root,relative:name}:undefined});
 const channel=process.env.SPARK_TEST_BROWSER_CHANNEL;
 const browserServer=await chromium.launchServer({channel:channel==='bundled'?undefined:channel||'msedge',headless:true,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const browser=await chromium.connect(browserServer.wsEndpoint()),errors=[],warnings=[];
 const watchdog=setTimeout(()=>{console.error(`The check exceeded its ${seconds} second deadline.`);browserServer.kill().catch(()=>{});},seconds*1000);
 const close=async()=>{clearTimeout(watchdog);await browser.close().catch(()=>{});await browserServer.close().catch(()=>{});await new Promise(resolve=>server.close(resolve));};
 try{
  const page=await browser.newPage({viewport});page.setDefaultTimeout(30000);
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='warning')warnings.push(message.text());});
  if(xr)await page.addInitScript(xrLayerShim);
  await page.goto(url+'?diagnostics=1&radixBackend=webgpu-gl');
  if(enter){
   await page.getByRole('button',{name:'Enter tour',exact:true}).click();
   await page.waitForFunction(()=>window.tourRuntime?.ready);
  }else await page.waitForFunction(()=>!!window.tourRuntime);
  await page.evaluate(installSteps);
  return {page,url,errors,warnings,close};
 }catch(error){await close();throw error;}
}

/**
 * In the page: `tourSteps` runs the runtime's own frame function on a clock of
 * the check's making, so that walking a given time is the same on a slow
 * software renderer as on a real one. Keys pressed through Playwright are
 * read by those frames as on any other.
 */
function installSteps(){
 const r=window.tourRuntime;let clock=performance.now();
 window.tourSteps={
  /** Stop the browser's own frames; from here on only `run` advances the tour. */
  take(){r.renderer.setAnimationLoop(null);clock=performance.now();r.last=clock;},
  /** Advance by `seconds` at 60 frames a second, or until `until()` holds. Returns the seconds run. */
  run(seconds,until){const frames=Math.round(seconds*60);for(let i=0;i<frames;i++){clock+=1000/60;r.frame(clock);if(until&&until())return (i+1)/60;}return seconds;},
  feet(){const p=r.walker.position;return [p.x,p.y,p.z];},
  eye(){return r.camera.getWorldPosition(r.rig.position.clone()).toArray();},
  /** Face along a direction on the ground plan, looking level. */
  face(x,z){r.rig.rotation.set(0,Math.atan2(-x,-z),0);r.camera.rotation.set(0,0,0);},
  /** Stand at a place, as a teleport would. */
  stand(x,y,z){r.routes.cancel();r.placeFeet({x,y,z});}
 };
}

/** Before any page script: the WebGL layer of a headset, enough for three.js to render stereo into. */
export function xrLayerShim(){
 Object.defineProperty(window,'XRWebGLBinding',{configurable:true,value:undefined});
 window.XRWebGLLayer=class{
  constructor(session,gl){
   this.framebufferWidth=1000;this.framebufferHeight=750;this.ignoreDepthValues=true;
   this.framebuffer=gl.createFramebuffer();const color=gl.createTexture(),depth=gl.createRenderbuffer();
   gl.bindFramebuffer(gl.FRAMEBUFFER,this.framebuffer);
   gl.bindTexture(gl.TEXTURE_2D,color);gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,1000,750);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,color,0);
   gl.bindRenderbuffer(gl.RENDERBUFFER,depth);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,1000,750);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
   if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Incomplete XR test framebuffer');
   gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  }
  getViewport(view){return {x:view.eye==='left'?0:500,y:0,width:500,height:750};}
 };
}

/**
 * In the page: start an emulated headset session with two tracked controllers
 * and leave `window.xr` to drive it. The head is at `head` in the headset's
 * own floor space (metres above its floor), looking level along -Z.
 *
 *  - `xr.point(hand, origin, direction)`: hold a controller at a world position, pointing along a world direction;
 *  - `xr.trigger(hand, down)`: press or release its trigger;
 *  - `xr.frames(n)`: let n frames pass;
 *  - `xr.teleport()`: what the runtime shows for the teleport just now.
 */
export async function startHeadset(page,head=[0,1.6,0]){
 await page.evaluate(async head=>{
  const r=window.tourRuntime;r.renderer.backend.makeXRCompatible=async()=>{};
  const V=r.rig.position.constructor,M=r.rig.matrix.constructor,Q=r.rig.quaternion.constructor,headPosition=new V(...head),orientation=new Q(),unit=new V(1,1,1);
  class Session extends EventTarget{
   inputSources=['left','right'].map(handedness=>({handedness,targetRayMode:'tracked-pointer',targetRaySpace:{},gamepad:{axes:[0,0,0,0]}}));
   enabledFeatures=[];environmentBlendMode='opaque';visibilityState='visible';referenceSpace=new EventTarget();renderState={};active=true;
   requestAnimationFrame(callback){return requestAnimationFrame(time=>{if(this.active)callback(time,state.frame());});}
   cancelAnimationFrame(id){cancelAnimationFrame(id);}
   updateRenderState(next){Object.assign(this.renderState,next);}
   async requestReferenceSpace(){return this.referenceSpace;}
   async end(){this.active=false;this.dispatchEvent(new Event('end'));}
  }
  const session=new Session(),poses=[new M(),new M()],state=window.xr={session,head:headPosition,orientation,poses,frameCount:0};
  state.frame=()=>{
   const near=session.renderState.depthNear||.05,far=session.renderState.depthFar||20000,projection=new M().makePerspective(-near,near,near,-near,near,far);
   const views=['left','right'].map((eye,index)=>({eye,transform:{matrix:new M().compose(headPosition.clone().add(new V(index?.032:-.032,0,0).applyQuaternion(orientation)),orientation,unit).elements},projectionMatrix:projection.elements}));
   return {session,getViewerPose:()=>({views,transform:{matrix:new M().compose(headPosition,orientation,unit).elements,position:{x:headPosition.x,y:headPosition.y,z:headPosition.z,w:1},orientation:{x:orientation.x,y:orientation.y,z:orientation.z,w:orientation.w}}}),
    getPose:space=>{const index=session.inputSources.findIndex(source=>source.targetRaySpace===space);return index>=0?{transform:{matrix:poses[index].elements}}:null;}};
  };
  state.frames=(count=2)=>new Promise(resolve=>{const next=()=>--count>0?requestAnimationFrame(next):resolve();requestAnimationFrame(next);});
  state.point=(hand,origin,direction)=>{
   // The pose is given in the headset's floor space, which the rig places and scales in the world.
   r.rig.updateMatrixWorld(true);
   const from=r.rig.worldToLocal(new V(...origin)),to=r.rig.worldToLocal(new V(...origin).add(new V(...direction).normalize()));
   poses[hand].compose(from,new Q().setFromRotationMatrix(new M().lookAt(from,to,new V(0,1,0))),unit);
  };
  state.trigger=(hand,down)=>{const event=new Event(down?'selectstart':'selectend');Object.assign(event,{inputSource:session.inputSources[hand],frame:state.frame()});session.dispatchEvent(event);};
  state.stick=(hand,x,y)=>{const axes=session.inputSources[hand].gamepad.axes;axes[2]=x;axes[3]=y;};
  state.teleport=()=>({feet:r.teleportPoint?.toArray(),head:r.teleportHead?.toArray(),ring:r.teleportRing.visible?r.teleportRing.position.toArray():undefined,colour:r.teleportRing.material.color.getHex(),
   arc:r.teleportLine.visible,arcColour:r.teleportLine.material.color.getHex(),arcPoints:r.teleportLine.geometry.drawRange.count,
   arcEnd:(()=>{const a=r.teleportLine.geometry.getAttribute('position').array,i=(r.teleportLine.geometry.drawRange.count-1)*3;return [a[i],a[i+1],a[i+2]];})()});
  r.renderer.setAnimationLoop((time,frame)=>{r.frame(time,frame);state.frameCount++;});
  await r.renderer.xr.setSession(session);
  const changed=new Event('inputsourceschange');Object.assign(changed,{added:session.inputSources,removed:[]});session.dispatchEvent(changed);
  // out of the way until a check points them somewhere
  state.point(0,[0,-50,0],[0,-1,0]);state.point(1,[0,-50,0],[0,-1,0]);
 },head);
 await page.waitForFunction(()=>window.xr.frameCount>3&&window.tourRuntime.controllers.every(controller=>controller.visible));
}

/** A folder for one run of a check, under test-output. */
export async function checkFolder(name){const root=path.resolve('test-output',`${name} ${Date.now()}`);await fs.mkdir(root,{recursive:true});return root;}
