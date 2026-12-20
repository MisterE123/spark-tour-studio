// Exercise real foreground SOG samples, visitor input and collision together
// in the built viewer. Run after npm run build, or set SPARK_PACKAGE_DIR.
import assert from 'node:assert/strict';
import path from 'node:path';
import {arena,writeCollider,tourScene,writeTour,openViewer,checkFolder,identity,startHeadset} from './voxel-runtime-harness.mjs';

const root=await checkFolder('Collision hints'),scene=tourScene('room','Courtyard');
// The SOG fixture fills x +/- .42 at z 0..24 cm. The other wall has
// nothing on its face, though there are splats visible beyond it.
const room=arena().box(-1,0,0,1,4,.25).box(-1,0,1.45,1,4,1.5);
scene.collider=await writeCollider(root,'room',room,identity());
await writeTour(root,[scene]);
const {page,errors,close}=await openViewer(root);
const visible=async expected=>assert.equal(await page.evaluate(()=>!!tourRuntime.hintMesh?.visible),expected);
// The harness advances time in a single task. Draw the last frame of
// each interval so hundreds of queued software draws don't starve the
// browser's own animation clock. Input and physics run on every step.
const run=seconds=>page.evaluate(t=>{
 const backend=tourRuntime.backend,draw=backend.renderFrame;
 try{backend.renderFrame=()=>false;tourSteps.run(t-1/60);}
 finally{backend.renderFrame=draw;}
 tourSteps.run(1/60);
},seconds);
const stand=(x,z)=>page.evaluate(([x,z])=>{tourSteps.stand(x,0,z);tourSteps.face(0,-1);tourSteps.run(.2);},[x,z]);
try{
 await page.waitForFunction(()=>window.tourRuntime.mesh?.proxy?.count>0);
 await page.evaluate(async()=>{
  const r=window.tourRuntime;
  await r.collisionLoad.promise;r.setMode('explore');await r.modeTransition;
  tourSteps.take();
 });
 await stand(0,.6);
 await page.keyboard.down('KeyW');await run(1.8);
 assert.ok(Math.abs(await page.evaluate(()=>tourSteps.feet()[2])-.45)<.01);
 assert.ok(await page.evaluate(()=>tourRuntime.walker.wallContact.nz>0),'actually stopped by a visible wall');
 await visible(false);
 await page.keyboard.up('KeyW');
 await stand(0,1.82);
 await page.keyboard.down('KeyW');await run(.2);await visible(true);
 const early=await page.evaluate(()=>tourRuntime.hintMesh.material.opacity);
 assert.ok(early>0&&early<.4,'starts with a fade');
 await run(.35);
 assert.ok(Math.abs(await page.evaluate(()=>tourSteps.feet()[2])-1.7)<.01);
 assert.equal(await page.getByText('Path blocked',{exact:true}).count(),0);
 const contact=await page.evaluate(()=>{
  const r=tourRuntime,m=r.hintMesh,hits=[];
  r.ray.setFromCamera({x:0,y:0},r.camera);
  m.raycast(r.ray,hits);
  const p=m.geometry.attributes.position;
  return {onWall:Array.from({length:p.count},(_,i)=>p.getZ(i)).every(z=>Math.abs(z-1.5)<.001),
   hits:hits.length,geometry:m.geometry.uuid,opacity:m.material.opacity};
 });
 assert.ok(contact.onWall,'seams lie on the collision face');
 assert.equal(contact.hits,0);
 assert.ok(contact.opacity>.4&&contact.opacity<.65,'the surface is distinct and remains translucent');
 await page.screenshot({path:path.join(root,'desktop.png')});
 await page.evaluate(()=>{tourRuntime.camera.rotation.x+=.18;});
 await run(.1);
 assert.deepEqual(await page.evaluate(()=>tourRuntime.hintMesh.geometry.uuid),contact.geometry,'looking around leaves the surface still');
 await run(4);await visible(true);
 assert.equal(await page.evaluate(()=>tourRuntime.hintMesh.material.opacity),contact.opacity,'steady while blocked');
 await page.keyboard.down('KeyD');await run(.3);await page.keyboard.up('KeyD');
 await visible(true);
 const slide=await page.evaluate(()=>({point:tourRuntime.collisionHint.point.x,opacity:tourRuntime.hintMesh.material.opacity}));
 assert.ok(slide.point>.15,'the lit area follows the contact when sliding');
 assert.equal(slide.opacity,contact.opacity,'sliding does not restart the fade');
 await page.keyboard.up('KeyW');await run(1/60);await visible(false);
 await page.keyboard.down('KeyW');await run(.08);await visible(true);
 await page.keyboard.up('KeyW');await run(1/60);await visible(false);
 await page.keyboard.down('KeyW');await run(.5);await visible(true);
 await page.keyboard.up('KeyW');await page.keyboard.down('KeyS');
 await run(1/60);await visible(false);
 await page.keyboard.up('KeyS');
 // A wheel or right-drag nudge must not substitute for sustained controls.
 await stand(0,1.7);
 await page.evaluate(()=>{tourRuntime.pointerMove.z=-.25;});
 await run(.1);await visible(false);
 const cdp=await page.context().newCDPSession(page);
 await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
 await page.setViewportSize({width:390,height:844});
 await run(.5);
 await stand(0,1.7);
 const pad=page.locator('.touch-pad');
 await pad.waitFor();
 const touch=async type=>{
  const {x,y,width}=await pad.boundingBox();
  await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:x+width/2,y:y+6}]});
 };
 await touch('touchStart');await run(.1);await visible(true);
 await touch('touchEnd');await run(1/60);await visible(false);
 await touch('touchStart');await run(2);await visible(true);
 await page.screenshot({path:path.join(root,'phone.png')});
 await touch('touchEnd');await run(1/60);await visible(false);
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.evaluate(()=>tourRuntime.setMode('fly'));
 await run(.5);
 await page.keyboard.down('KeyW');await run(.35);await visible(true);
 const pattern=()=>page.evaluate(()=>Array.from(tourRuntime.hintMesh.geometry.attributes.color.array));
 const still=await pattern();
 await run(.15);
 await visible(true);
 assert.deepEqual(await pattern(),still,'the surface stays still under reduced motion');
 await page.keyboard.up('KeyW');await run(1/60);await visible(false);
 await page.keyboard.down('KeyW');await run(.2);await visible(true);
 await page.evaluate(()=>tourRuntime.setMode('jumps'));await visible(false);
 assert.deepEqual(errors,[]);
}finally{await close();}

const headset=await openViewer(root,{xr:true});
try{
 const page=headset.page;
 await page.evaluate(async()=>{const r=window.tourRuntime;r.setMode('explore');await r.modeTransition;});
 await startHeadset(page);
 await page.evaluate(()=>{tourSteps.stand(0,0,1.8);tourSteps.face(0,-1);xr.stick(0,0,-1);});
 await page.waitForFunction(()=>tourRuntime.hintMesh?.visible&&tourRuntime.hintMesh.material.opacity>.1);
 const anchored=await page.evaluate(async()=>{
  const m=tourRuntime.hintMesh,before=m.geometry.uuid;
  xr.orientation.setFromAxisAngle(tourRuntime.rig.up,.1);
  await xr.frames(2);
  return m.visible&&m.geometry.uuid===before&&Math.abs(m.geometry.attributes.position.getZ(0)-1.5)<.001;
 });
 assert.ok(anchored,'the same world-space contact stays on the wall in stereo');
 await page.evaluate(()=>xr.stick(0,1,0));
 await page.waitForFunction(()=>!tourRuntime.hintMesh.visible);
 assert.deepEqual(headset.errors,[]);
}finally{await headset.close();}
console.log('Collision hints passed. Screenshots in',root);
