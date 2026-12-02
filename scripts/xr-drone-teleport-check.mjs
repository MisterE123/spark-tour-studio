import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {chromium} from '@playwright/test';
import {blankProject,newScene} from '../shared/project.mjs';
import {encodeCollisionTile,collisionCellId,collisionTileBounds,collisionSha256} from '../shared/paged-collision.mjs';
import {sogLodFixture} from '../tests/sog-fixtures.mjs';

const require=createRequire(import.meta.url),{startServer}=require('../desktop/server.cjs'),{PagedCollisionWriter}=require('../desktop/paged-collision.cjs');
const root=path.resolve('test-output','XR Free fly teleport '+Date.now());await fs.mkdir(path.join(root,'config'),{recursive:true});
// The raised floor obstructs a standing capsule below the picked splat while
// the actual Free fly camera sphere is clear. The tall room also gives a scaled
// headset a genuinely cold destination above the current physics window.
const coord=[0,0,0],occupied=[];for(let x=0;x<40;x++)for(let y=7;y<40;y++)for(let z=0;z<40;z++)occupied.push(collisionCellId(x,y,z,40));
const bytes=encodeCollisionTile({coord,tileCells:40,occupied}),entry={key:'0,0,0',coord,url:'tiles/0_0_0.scv',bytes:bytes.length,sha256:await collisionSha256(bytes),bounds:collisionTileBounds(coord,8),voxels:occupied.length};
const manifest={format:'spark-tour-collision',version:1,representation:'allowed-space',detail:.2,tileCells:40,tileSize:8,coordinateSystem:'generation',sourceTransform:{position:[0,0,0],rotation:[0,0,0],scale:1},bounds:{min:[0,0,0],max:[8,8,8]},tiles:[entry]},writer=await PagedCollisionWriter.create(root);await writer.writeTile(entry,bytes);const ref=await writer.finalize(manifest);
const project=blankProject(),scene=newScene('first','Free fly clearance','scan/lod-meta.json');scene.collider=ref;scene.modes=['jumps','fly','explore'];scene.walkStart=scene.entry;project.scenes=[scene];project.startScene=scene.id;
// Center the synthetic cluster on the low aiming target. Viewpoints and the
// collider are children of the scene transform, so compensate in both.
const sceneOrigin=[2.3,-.01,4.964],sceneScale=.3;
scene.transform={position:sceneOrigin,rotation:[0,0,0],scale:sceneScale};
scene.colliderTransform={position:sceneOrigin.map(value=>-value/sceneScale),rotation:[0,0,0],scale:1/sceneScale};
scene.viewpoints[0].position=[2.3,2.1,3].map((value,axis)=>(value-sceneOrigin[axis])/sceneScale);
for(const [name,bytes] of Object.entries(sogLodFixture().files)){
 const file=path.join(root,'scan',name);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,bytes);
}
await fs.writeFile(path.join(root,'config/tour.json'),JSON.stringify(project));await fs.writeFile(path.join(root,'config/hosting.json'),'{}');
const {server,url}=await startServer({root:process.env.SPARK_PACKAGE_DIR?path.resolve(process.env.SPARK_PACKAGE_DIR,'resources/viewer'):path.resolve(process.env.SPARK_PACKAGED?'release/win-unpacked/resources/viewer':'dist'),resolve:name=>/^(config|colliders|scan)\//.test(name)?{root,relative:name}:undefined});
const browserServer=await chromium.launchServer({channel:process.env.SPARK_TEST_BROWSER_CHANNEL==='bundled'?undefined:process.env.SPARK_TEST_BROWSER_CHANNEL||'msedge',headless:true,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']}),browser=await chromium.connect(browserServer.wsEndpoint());let page;const errors=[],reports=[];
// A page-side timeout cannot stop a microtask-starved XR loop. This deadline
// lives in Node and kills only the browser owned by this test.
const watchdog=setTimeout(async()=>{await fs.writeFile(path.join(root,'watchdog.json'),JSON.stringify({error:'Free fly teleport exceeded the 90 second external deadline.'}));await browserServer.kill().catch(()=>{});},90000);
try{
 page=await browser.newPage({viewport:{width:1000,height:750}});page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(()=>{Object.defineProperty(window,'XRWebGLBinding',{configurable:true,value:undefined});window.XRWebGLLayer=class{constructor(session,gl){
  this.framebufferWidth=1000;this.framebufferHeight=750;this.ignoreDepthValues=true;
  this.framebuffer=gl.createFramebuffer();const color=gl.createTexture(),depth=gl.createRenderbuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER,this.framebuffer);
  gl.bindTexture(gl.TEXTURE_2D,color);gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,1000,750);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,color,0);
  gl.bindRenderbuffer(gl.RENDERBUFFER,depth);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,1000,750);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Incomplete XR test framebuffer');
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
 }getViewport(view){return {x:view.eye==='left'?0:500,y:0,width:500,height:750};}};});
 await page.goto(url+'?diagnostics=1&radixBackend=webgpu-gl');await page.getByRole('button',{name:'Enter tour',exact:true}).click();await page.waitForFunction(()=>window.tourRuntime?.ready);
 await page.evaluate(async()=>{
  const r=window.tourRuntime;r.setMode('fly');await r.modeTransition;r.renderer.backend.makeXRCompatible=async()=>{};
  const V=r.rig.position.constructor,M=r.rig.matrix.constructor,Q=r.rig.quaternion.constructor,head=new V(.2,1.6,.1),orientation=new Q(),unit=new V(1,1,1),up=new V(0,1,0);
  class Session extends EventTarget{
   inputSources=['left','right'].map(handedness=>({handedness,targetRaySpace:{},gamepad:{axes:[0,0,0,0]}}));enabledFeatures=[];environmentBlendMode='opaque';visibilityState='visible';referenceSpace=new EventTarget();renderState={};active=true;
   requestAnimationFrame(callback){return requestAnimationFrame(time=>{if(this.active)callback(time,state.frame());});}cancelAnimationFrame(id){cancelAnimationFrame(id);}updateRenderState(state){Object.assign(this.renderState,state);}async requestReferenceSpace(){return this.referenceSpace;}async end(){this.active=false;this.dispatchEvent(new Event('end'));}
  }
  const session=new Session(),poses=[new M(),new M()],tracking=[true,true],state=window.xrDrone={session,head,orientation,poses,tracking,frames:0,timers:0,jobs:[],splatHits:0,ended:false,hold:false};
  state.frame=()=>{const near=session.renderState.depthNear||.05,far=session.renderState.depthFar||20000,projection=new M().makePerspective(-near,near,near,-near,near,far),views=['left','right'].map((eye,index)=>({eye,transform:{matrix:new M().compose(head.clone().add(new V(index?.032:-.032,0,0).applyQuaternion(orientation)),orientation,unit).elements},projectionMatrix:projection.elements}));return {session,getViewerPose:()=>({views,transform:{matrix:new M().compose(head,orientation,unit).elements,position:{x:head.x,y:head.y,z:head.z,w:1},orientation:{x:orientation.x,y:orientation.y,z:orientation.z,w:orientation.w}}}),getPose:space=>{const index=session.inputSources.findIndex(source=>source.targetRaySpace===space);return index>=0&&tracking[index]?{transform:{matrix:poses[index].elements}}:null;}};};
  state.aim=(index,target=[2.3,.5,5])=>{const eye=r.trackedHeadPosition(),worldOrigin=new V(eye.x,eye.y-.15,eye.z-.2),origin=r.rig.worldToLocal(worldOrigin),local=r.rig.worldToLocal(new V(...target)),q=new Q().setFromRotationMatrix(new M().lookAt(origin,local,up));poses[index].compose(origin,q,unit);orientation.setFromRotationMatrix(new M().lookAt(head,local,up));};
  state.nextFrames=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  state.event=(type,index=0)=>{const event=new Event(type);Object.assign(event,{inputSource:session.inputSources[index],frame:state.frame()});session.dispatchEvent(event);};
  const nativeRay=r.mesh.raycast.bind(r.mesh);r.mesh.raycast=(raycaster,hits)=>{const count=hits.length;nativeRay(raycaster,hits);state.splatHits+=hits.length-count;};
  const nativePrepare=r.pagedCollider.prepare.bind(r.pagedCollider);r.pagedCollider.prepare=async function(point,radius,options={}){if(!options.signal)return nativePrepare(point,radius,options);const job={id:state.jobs.length,point:[point.x,point.y,point.z],signal:options.signal,settled:false};state.jobs.push(job);try{if(state.hold)await new Promise(resolve=>job.release=resolve);if(state.rejectNext){state.rejectNext=false;throw Error('Deliberate preparation rejection for retry/backoff regression.');}return await nativePrepare(point,radius,options);}finally{job.settled=true;}};
  state.snapshot=()=>{const manager=r.renderer.xr,camera=manager.getCamera(),eyes=camera.cameras.map(camera=>new V().setFromMatrixPosition(camera.matrixWorld)),midpoint=eyes[0].clone().add(eyes[1]).multiplyScalar(.5),expected=r.rig.localToWorld(head.clone());return {frames:state.frames,timers:state.timers,mode:r.mode,unit:r.xrUnit,position:r.rig.position.toArray(),head:r.trackedHeadPosition().toArray(),point:r.teleportPoint?.toArray(),aimPoint:r.teleportAim?.point?.toArray(),aimHead:r.teleportAim?.head?.toArray(),state:r.teleportAim?.state,query:r.teleportQuery?.id,ring:r.teleportRing.visible,color:r.teleportRing.material.color.getHex(),jobs:state.jobs.map(job=>({id:job.id,point:job.point,aborted:job.signal.aborted,settled:job.settled})),splatHits:state.splatHits,eyeError:midpoint.distanceTo(expected),eyeDeterminants:camera.cameras.map(camera=>camera.matrixWorld.determinant()),session:manager.getSession()===session,renderer:r.renderer===state.renderer,canvas:r.renderer.domElement===state.canvas,manager:manager===state.manager,camera:r.camera===state.camera,rig:r.rig===state.rig,stereo:camera===state.stereo,eyes:camera.cameras.every((eye,index)=>eye===state.eyes[index]),ended:state.ended};};
  // Three submits Radix with an ArrayCamera, then issues a separate WebGL
  // draw for each eye. Observe that submission with its active viewport.
  // Derive the expected pose directly without refreshing any matrices.
  const drawAudit=state.drawAudit={draws:0,perEye:[0,0],maxEyeError:0,maxHeadError:0,maxDeterminantError:0,badCount:0,bad:[],postRelease:false,firstAfter:[null,null]};
  const backend=r.renderer.backend,nativeDraw=backend._draw,gl=backend.gl;
  backend._draw=function(object,buffer,first,vertices,instances,program){
   nativeDraw.call(this,object,buffer,first,vertices,instances,program);
   if(object!==r.backend.node||!r.renderer.xr.isPresenting||instances<=0||vertices<=0)return;
   const views=r.renderer.xr.getCamera().cameras,viewportX=gl.getParameter(gl.VIEWPORT)[0];
   const index=views.findIndex(eye=>eye.viewport.x===viewportX);
   if(index<0)throw Error('Unrecognized viewport for Radix XR draw');
   const camera=views[index];
   const expected=head.clone().add(new V(index?.032:-.032,0,0).applyQuaternion(orientation)).multiply(r.rig.scale).applyQuaternion(r.rig.quaternion).add(r.rig.position),actual=new V().setFromMatrixPosition(camera.matrixWorld),expectedHead=head.clone().multiply(r.rig.scale).applyQuaternion(r.rig.quaternion).add(r.rig.position),actualHead=new V().setFromMatrixPosition(views[0].matrixWorld).add(new V().setFromMatrixPosition(views[1].matrixWorld)).multiplyScalar(.5),eyeError=actual.distanceTo(expected),headError=actualHead.distanceTo(expectedHead),determinantError=Math.abs(camera.matrixWorld.determinant()-1),sample={draw:drawAudit.draws,frame:state.frames,eye:index,instances,position:r.rig.position.toArray(),eyeError,headError,determinantError};
   drawAudit.draws++;drawAudit.perEye[index]++;drawAudit.maxEyeError=Math.max(drawAudit.maxEyeError,eyeError);drawAudit.maxHeadError=Math.max(drawAudit.maxHeadError,headError);drawAudit.maxDeterminantError=Math.max(drawAudit.maxDeterminantError,determinantError);if(!(eyeError<1e-6&&headError<1e-6&&determinantError<1e-6&&object.parent===r.scene)){drawAudit.badCount++;if(drawAudit.bad.length<8)drawAudit.bad.push(sample);}if(drawAudit.postRelease&&!drawAudit.firstAfter[index])drawAudit.firstAfter[index]=sample;
  };
  state.setScale=async scale=>{r.active.vrScale=scale;await state.nextFrames();await r.pagedCollider.ensure(r.trackedHeadPosition());await state.nextFrames();state.aim(0);state.aim(1);await state.nextFrames();};
  session.addEventListener('end',()=>state.ended=true);state.interval=setInterval(()=>state.timers++,5);r.renderer.setAnimationLoop((time,frame)=>{r.frame(time,frame);state.frames++;});await r.renderer.xr.setSession(session);const changed=new Event('inputsourceschange');Object.assign(changed,{added:session.inputSources,removed:[]});session.dispatchEvent(changed);
  state.renderer=r.renderer;state.canvas=r.renderer.domElement;state.manager=r.renderer.xr;state.camera=r.camera;state.rig=r.rig;state.stereo=r.renderer.xr.getCamera();state.eyes=[...state.stereo.cameras];state.aim(0);state.aim(1);
 });
 await page.waitForFunction(()=>xrDrone.frames>3&&window.tourRuntime.controllers[0].visible);await page.evaluate(async()=>{xrDrone.eyes=[...window.tourRuntime.renderer.xr.getCamera().cameras];await window.tourRuntime.pagedCollider.ensure(window.tourRuntime.trackedHeadPosition());xrDrone.aim(0);xrDrone.aim(1);await xrDrone.nextFrames();});
 // The original bug: a low obstacle intersects an irrelevant standing body,
 // while real paged coverage and Rapier accept the destination camera sphere.
 await page.evaluate(()=>xrDrone.event('selectstart'));await page.waitForFunction(()=>window.tourRuntime.teleportPoint);
 const valid=await page.evaluate(()=>{const r=window.tourRuntime,p=r.teleportPoint,head=r.droneTeleportHead(p),center=p.clone().add(new r.rig.position.constructor(0,.87,0));return {...xrDrone.snapshot(),standing:r.pagedCollider.allows(center,.6,.24),camera:r.clearXRFeetPosition(p,r.flyRadius),known:r.pagedCollider.probeHeadMotion(head,head,r.flyRadius)};});assert.equal(valid.standing,false);assert.equal(valid.camera,true);assert.equal(valid.known,'clear');assert.equal(valid.color,0x9fffc8);assert.ok(valid.splatHits>0,'the target is obtained through actual Radix surface raycasting');
 const reached=await page.evaluate(()=>{const r=window.tourRuntime,point=r.teleportPoint.toArray(),height=r.trackedHeadPosition().y-r.rig.position.y;xrDrone.event('selectend');return {point,height,position:r.rig.position.toArray(),head:r.trackedHeadPosition().toArray()};});assert.ok(Math.abs(reached.head[0]-reached.point[0])<1e-6&&Math.abs(reached.head[2]-reached.point[2])<1e-6,'feet anchor preserves the physical horizontal headset offset');assert.ok(Math.abs(reached.head[1]-reached.point[1]-reached.height)<1e-6);reports.push({case:'camera-clear-standing-body-blocked',valid,reached});
 // Use real VR scale to put the destination head outside the currently baked
 // vertical window. Hold only its real prepare call, leaving all geometry and
 // coverage checks intact, so neutral pending cannot masquerade as valid.
 await page.evaluate(async()=>{xrDrone.hold=true;await xrDrone.setScale(.25);xrDrone.event('selectstart');});await page.waitForFunction(()=>xrDrone.jobs.some(job=>job.release&&!job.settled));
 const pending=await page.evaluate(()=>xrDrone.snapshot());assert.equal(pending.state,'pending');assert.equal(pending.color,0xc2d9e4);assert.ok(!pending.point&&pending.query);assert.ok(pending.jobs.at(-1).point[1]>6,'preparation targets the actual scaled head, not feet or standing torso');assert.ok(Math.abs(pending.jobs.at(-1).point[1]-pending.aimHead[1])<1e-6);
 await page.evaluate(()=>{xrDrone.hold=false;xrDrone.jobs.at(-1).release();});await page.waitForFunction(()=>window.tourRuntime.teleportPoint);
 const scaled=await page.evaluate(()=>xrDrone.snapshot());assert.equal(scaled.unit,4);assert.equal(scaled.color,0x9fffc8);await page.evaluate(()=>xrDrone.event('selectend'));reports.push({case:'cold-scaled-head-neutral-pending',pending,scaled});
 // A physically oversized head destination really crosses the room roof. It
 // must be red, not green just because the walking body happens to fit below.
 await page.evaluate(async()=>{await xrDrone.setScale(.2);xrDrone.event('selectstart');});await page.waitForFunction(()=>window.tourRuntime.teleportAim?.state==='invalid');const blocked=await page.evaluate(()=>xrDrone.snapshot());assert.equal(blocked.color,0xff665e);assert.ok(!blocked.point);const blockedRelease=await page.evaluate(()=>{const r=window.tourRuntime,before=r.rig.position.toArray();xrDrone.event('selectend');return {before,after:r.rig.position.toArray()};});assert.deepEqual(blockedRelease.after,blockedRelease.before);reports.push({case:'blocked-head-rejected',blocked,blockedRelease});
 // Cancel and restart the exact same half-metre target while the old call is
 // held. Its late finally must not clear the replacement request's ownership.
 await page.evaluate(async()=>{await xrDrone.setScale(1);xrDrone.hold=true;xrDrone.event('selectstart');});await page.waitForFunction(()=>xrDrone.jobs.at(-1)?.release&&!xrDrone.jobs.at(-1).settled);
 const old=await page.evaluate(()=>{xrDrone.oldJob=xrDrone.jobs.at(-1);xrDrone.oldQuery=window.tourRuntime.teleportQuery.id;xrDrone.event('selectend');xrDrone.event('selectstart');return {query:xrDrone.oldQuery,point:xrDrone.oldJob.point};});await page.waitForFunction(()=>xrDrone.jobs.at(-1)!==xrDrone.oldJob&&xrDrone.jobs.at(-1).release);
 const replacement=await page.evaluate(()=>({query:window.tourRuntime.teleportQuery.id,point:xrDrone.jobs.at(-1).point}));assert.notEqual(replacement.query,old.query);assert.deepEqual(replacement.point,old.point);await page.evaluate(()=>xrDrone.oldJob.release());await page.waitForFunction(()=>xrDrone.oldJob.settled);const survived=await page.evaluate(()=>xrDrone.snapshot());assert.equal(survived.query,replacement.query,'stale same-target finally cannot clear the new pending request');assert.equal(survived.state,'pending');assert.ok(!survived.point);await page.evaluate(()=>{xrDrone.hold=false;xrDrone.jobs.at(-1).release();});await page.waitForFunction(()=>window.tourRuntime.teleportPoint);await page.evaluate(()=>xrDrone.event('selectend'));reports.push({case:'same-target-stale-finalizer',old,replacement,survived});
 for(const kind of ['blocked','tracking','moved','mode']){
  await page.evaluate(async()=>{const r=window.tourRuntime;if(r.mode!=='fly'){r.setMode('fly');await r.modeTransition;}await xrDrone.setScale(.25);xrDrone.hold=true;xrDrone.event('selectstart');});await page.waitForFunction(()=>xrDrone.jobs.at(-1)?.release&&!xrDrone.jobs.at(-1).settled);
  await page.evaluate(kind=>{const r=window.tourRuntime;xrDrone.heldJob=xrDrone.jobs.at(-1);if(kind==='blocked')r.blocked=true;else if(kind==='tracking')xrDrone.tracking[0]=false;else if(kind==='moved')xrDrone.aim(0,[7,.5,7]);else r.setMode('jumps');},kind);await page.waitForFunction(()=>!window.tourRuntime.teleportQuery||window.tourRuntime.teleportQuery.abort.signal.aborted);
  const canceled=await page.evaluate(()=>{const before=window.tourRuntime.rig.position.toArray();xrDrone.heldJob.release();return {before,job:xrDrone.heldJob.id};});await page.waitForFunction(()=>xrDrone.heldJob.settled);await page.waitForTimeout(50);const after=await page.evaluate(()=>xrDrone.snapshot());assert.ok(!after.point,'canceled '+kind+' preparation cannot publish a landing');assert.deepEqual(after.position,canceled.before,'canceled '+kind+' preparation cannot move the rig');reports.push({case:'pending-'+kind,canceled,after});
  await page.evaluate(async()=>{const r=window.tourRuntime;xrDrone.hold=false;r.blocked=false;xrDrone.tracking[0]=true;xrDrone.event('selectend');r.cancelTeleport();xrDrone.jobs.forEach(job=>job.release?.());await xrDrone.nextFrames();});
 }
 await page.evaluate(async()=>{const r=window.tourRuntime;r.setMode('fly');await r.modeTransition;await xrDrone.setScale(.25);xrDrone.rejectNext=true;xrDrone.event('selectstart');});await page.waitForFunction(()=>xrDrone.jobs.at(-1)?.settled&&!window.tourRuntime.teleportQuery);const failed=await page.evaluate(()=>xrDrone.snapshot());assert.equal(failed.state,'pending');assert.equal(failed.color,0xc2d9e4);assert.ok(!failed.point);await page.waitForTimeout(350);const backedOff=await page.evaluate(()=>xrDrone.snapshot());assert.equal(backedOff.jobs.length,failed.jobs.length,'a failed preparation observes backoff instead of retrying every XR frame');assert.ok(backedOff.frames>failed.frames+2&&backedOff.timers>failed.timers+5);await page.evaluate(()=>xrDrone.event('selectend'));reports.push({case:'preparation-rejection-backoff',failed,backedOff});
 await page.evaluate(()=>xrDrone.event('selectstart'));await page.waitForFunction(()=>window.tourRuntime.teleportPoint);const start=await page.evaluate(()=>xrDrone.snapshot());await page.waitForTimeout(350);const held=await page.evaluate(()=>xrDrone.snapshot());assert.ok(held.frames>start.frames+2&&held.timers>start.timers+5);assert.equal(held.jobs.length,start.jobs.length,'a stationary verified Free fly target does not repeatedly prepare');
 const release=await page.evaluate(()=>{const before=xrDrone.snapshot(),drawsBefore=xrDrone.drawAudit.draws;xrDrone.event('selectend');xrDrone.drawAudit.postRelease=true;return {before,immediate:xrDrone.snapshot(),drawsBefore};});
 const report={case:'stationary-target-liveness',start,held,release};reports.push(report);
 assert.equal(release.immediate.frames,release.before.frames,'native release and its immediate sample run in the same task');
 assert.ok(Math.hypot(...release.immediate.position.map((value,index)=>value-release.before.position[index]))>.01,'the final native release actually moves the rig');
 assert.ok(!release.immediate.point&&!release.immediate.state,'native release clears the completed target');
 // selectend moves the rig synchronously. Three updates the rendered stereo
 // matrices in the next XR frame; sampling between those events compares the
 // new head position with the previous frame's eyes. Wait for that actual frame,
 // rather than depending on one arriving between two Playwright commands.
 await page.waitForFunction(frame=>xrDrone.frames>frame,release.immediate.frames);
 const final=await page.evaluate(()=>xrDrone.snapshot());report.final=final;
 const rendered=await page.evaluate(()=>xrDrone.drawAudit);report.rendered=rendered;
 assert.ok(rendered.draws>0&&rendered.perEye.every(count=>count>0),'both stereo eyes actually render loaded splats');assert.equal(rendered.badCount,0,JSON.stringify(rendered.bad));assert.ok(rendered.maxEyeError<1e-6&&rendered.maxHeadError<1e-6&&rendered.maxDeterminantError<1e-6,'every actual splat draw uses coherent rigid stereo views');
 for(const [index,draw] of rendered.firstAfter.entries()){assert.ok(draw&&draw.eye===index&&draw.instances>0&&draw.draw>=release.drawsBefore&&draw.frame===release.immediate.frames,'the first post-release splat draw is observed for each eye');assert.deepEqual(draw.position,release.immediate.position,'the first rendered eye already uses the native landing');assert.ok(draw.eyeError<1e-6&&draw.headError<1e-6&&draw.determinantError<1e-6,'the first rendered eye is coherent without waiting for later convergence');}
 assert.ok(final.frames>release.immediate.frames,'stereo validation samples a completed post-teleport XR frame');assert.deepEqual(final.position,release.immediate.position,'the completed XR frame preserves the native landing');assert.ok(final.eyeError<1e-6&&final.eyeDeterminants.every(value=>Math.abs(value-1)<1e-6));assert.ok(final.session&&final.renderer&&final.canvas&&final.manager&&final.camera&&final.rig&&final.stereo&&final.eyes&&!final.ended);assert.deepEqual(errors,[]);await fs.writeFile(path.join(root,'result.json'),JSON.stringify({reports,final,errors},null,2));console.log('PASS actual Three XR Free fly camera clearance, scaled neutral preparation, native release, canceled same-target ownership, blocked/tracking/moved/mode invalidation, stereo continuity and frame/timer liveness. '+root);
}catch(error){if(page){await fs.writeFile(path.join(root,'failure.json'),JSON.stringify({error:String(error),errors,reports,state:await page.evaluate(()=>window.xrDrone?.snapshot()).catch(()=>null),rendered:await page.evaluate(()=>window.xrDrone?.drawAudit).catch(()=>null)},null,2));await page.screenshot({path:path.join(root,'failure.png'),timeout:3000}).catch(()=>{});}throw error;}finally{if(page)await page.evaluate(async()=>{if(window.xrDrone){xrDrone.jobs.forEach(job=>job.release?.());clearInterval(xrDrone.interval);await xrDrone.session.end();}window.tourRuntime?.dispose();}).catch(()=>{});clearTimeout(watchdog);await browser.close().catch(()=>{});await browserServer.close().catch(()=>{});server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
