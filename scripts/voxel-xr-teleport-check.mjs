// VR on voxel collision in the exported viewer, with an emulated headset:
// the teleport arc onto floor (valid), onto a wall top and out of the
// collision area (invalid), the trigger release that moves the visitor, the
// same for a scaled visitor and from Viewpoints into Walk, Free fly teleport,
// stick walking, and the view fading out when the head is inside geometry.
//
// What the runtime shows is compared with the voxel core run here in Node on
// the same collision, so the check holds for the wiring: the pose of the
// controller, the capsule, the scale and what a release does.
//
// Run `npx vite build` first. SPARK_TEST_BROWSER_CHANNEL selects the browser.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {arena,writeCollider,tourScene,writeTour,openViewer,startHeadset,checkFolder,identity,WALK_CAPSULE} from './voxel-runtime-harness.mjs';
import {walkTeleportArc,flyTeleportArc} from '../shared/voxel/teleport-arc.mjs';
import {standable} from '../shared/voxel/floor.mjs';
import {sphereFits} from '../shared/voxel/flyer.mjs';

const root=await checkFolder('Voxel XR teleport'),scene=tourScene('arena','Arena');
scene.collider=await writeCollider(root,'arena',arena(),identity());
await writeTour(root,[scene]);
const collision=arena().build(),VALID=0x9fffc8,INVALID=0xff665e,HEAD=1.6;
const near=(actual,expected,tolerance,label)=>assert.ok(Math.abs(actual-expected)<=tolerance,`${label}: ${actual} should be within ${tolerance} of ${expected}`);
const close=(actual,expected,tolerance,label)=>{assert.ok(actual,label+': missing');for(let axis=0;axis<3;axis++)near(actual[axis],[expected.x,expected.y,expected.z][axis],tolerance,`${label} ${'xyz'[axis]}`);};
const degrees=(angle,x=1,z=0)=>{const a=angle*Math.PI/180;return [Math.cos(a)*x,Math.sin(a),Math.cos(a)*z];};
const vector=([x,y,z])=>({x,y,z});
/** What the voxel core says of an aim, for a walking visitor of a given size. */
const expectWalk=(origin,direction,unit=1)=>walkTeleportArc(collision,vector(origin),vector(direction),WALK_CAPSULE,unit);

const viewer=await openViewer(root,{xr:true}),{page}=viewer,report={};
/** Hold the right controller somewhere, press its trigger, and read what the runtime shows. */
const aim=async(origin,direction)=>page.evaluate(async({origin,direction})=>{xr.point(1,origin,direction);await xr.frames(2);xr.trigger(1,true);await xr.frames(3);return xr.teleport();},{origin,direction});
const release=()=>page.evaluate(async()=>{
 const r=window.tourRuntime,before={feet:[r.walker.position.x,r.walker.position.y,r.walker.position.z],head:r.trackedHeadPosition().toArray(),rig:r.rig.position.toArray()};
 xr.trigger(1,false);await xr.frames(3);
 const p=r.walker.position;return {before,feet:[p.x,p.y,p.z],head:r.trackedHeadPosition().toArray(),rig:r.rig.position.toArray(),view:r.currentViewpoint,fading:r.fadeUntil>performance.now()-400,held:r.walker.held,shown:xr.teleport(),controller:!!r.teleportController};
});
try{
 // --- Into the headset while walking: the rig's floor is the feet ---
 const started=await page.evaluate(async()=>{const r=window.tourRuntime;r.setMode('explore');await r.modeTransition;return {mode:r.mode,state:r.collisionState};});
 assert.deepEqual(started,{mode:'explore',state:'ready'});
 await startHeadset(page,[0,HEAD,0]);
 const inside=await page.evaluate(()=>{const r=window.tourRuntime,p=r.walker.position;return {presenting:r.renderer.xr.isPresenting,mode:r.mode,rig:r.rig.position.toArray(),head:r.trackedHeadPosition().toArray(),feet:[p.x,p.y,p.z],unit:r.xrUnit};});
 assert.equal(inside.presenting,true);assert.equal(inside.mode,'explore');near(inside.rig[1],0,.01,'the headset\'s floor is the walking floor');near(inside.head[1],HEAD,.01,'the head at its tracked height');near(inside.head[0],inside.feet[0],.01,'over the feet');near(inside.head[2],inside.feet[2],.01,'z');
 report.inside=inside;
 // The emulated hand sends the same select events as a real pinch.
 const handTurn=await page.evaluate(async()=>{
  const r=window.tourRuntime,source=xr.session.inputSources[0],oldSnap=r.snap,yaw=r.rig.rotation.y;
  r.snap=true;source.hand=new Map();
  xr.point(0,[-.30,1.1,2.8],[0,.2,1]);await xr.frames(2);xr.trigger(0,true);
  xr.point(0,[-.18,1.1,2.8],[0,.2,1]);await xr.frames(3);
  const right=r.rig.rotation.y-yaw,teleportWhileHeld=!!r.teleportController;
  await xr.frames(4);const still=r.rig.rotation.y-yaw;
  xr.trigger(0,false);xr.point(0,[.1,1.1,2.8],[0,.2,1]);await xr.frames(3);
  const released=r.rig.rotation.y-yaw,teleportAfter=!!r.teleportController;
  r.turnXR(yaw-r.rig.rotation.y);r.snap=oldSnap;delete source.hand;
  xr.point(0,[0,-50,0],[0,-1,0]);await xr.frames(2);
  return {right,still,released,teleportWhileHeld,teleportAfter};
 });
 near(handTurn.right,-Math.PI/6,1e-6,'a rightward left-hand pinch drag gives one right snap');
 near(handTurn.still,handTurn.right,1e-6,'holding still does not repeat');
 near(handTurn.released,handTurn.right,1e-6,'releasing ends the drag');
 assert.equal(handTurn.teleportWhileHeld,false);assert.equal(handTurn.teleportAfter,false);report.handTurn=handTurn;


 // --- The arc onto open floor: aimed a little down, and aimed up, which a straight pointer could not do ---
 const hand=[.2,1.1,2.8],downAim=[0,-.1,-1],down=expectWalk(hand,downAim);
 assert.ok(down.valid&&down.target.y===0,'the core lands this aim on the floor');
 await page.evaluate(()=>{xr.session.inputSources[1].hand=new Map();});
 const shownDown=await aim(hand,downAim); // right-hand pinch still aims the normal teleport arc
 await page.evaluate(()=>{delete xr.session.inputSources[1].hand;});
 close(shownDown.feet,down.target,.02,'landing of the aim down');close(shownDown.ring,{...down.target,y:down.target.y+.04},.02,'the ring is at the landing');
 assert.equal(shownDown.colour,VALID,'the ring is green');assert.equal(shownDown.arc,true,'the arc is drawn');assert.equal(shownDown.arcColour,VALID,'green');assert.equal(shownDown.arcPoints,down.count,'with the core\'s points');close(shownDown.arcEnd,down.surface,.02,'and ends at the surface');
 const upHand=[1.2,1.1,2.8],upAim=degrees(8,0,-1),up=expectWalk(upHand,upAim);
 assert.ok(up.valid&&upAim[1]>0&&Math.hypot(up.target.x-upHand[0],up.target.z-upHand[2])>6,'aimed above level, the arc comes down on floor more than 6 m away');
 const shownUp=await aim(upHand,upAim);
 close(shownUp.feet,up.target,.03,'landing of the aim up');assert.equal(shownUp.colour,VALID);
 report.floor={down:shownDown,up:shownUp,reach:Math.hypot(up.target.x-upHand[0],up.target.z-upHand[2])};

 // --- Invalid: the top of the low wall, and out of the collision area ---
 const wallHand=[2,1.1,0];let wallAim,wall;
 for(let angle=-25;angle<5&&!wall;angle+=.1){const candidate=expectWalk(wallHand,degrees(angle));if(candidate.hit&&Math.abs(candidate.surface.y-.6)<1e-6&&candidate.surface.x>3.9&&candidate.surface.x<4.1){wall=candidate;wallAim=degrees(angle);}}
 assert.ok(wall&&!wall.valid,'the core refuses the wall top');
 const shownWall=await aim(wallHand,wallAim);
 assert.equal(shownWall.feet,undefined,'no landing on the wall top');assert.equal(shownWall.colour,INVALID,'the ring is red');assert.equal(shownWall.arcColour,INVALID,'and so is the arc');close(shownWall.ring,{...wall.surface,y:wall.surface.y+.04},.02,'the ring shows where the arc ends');
 const refusedRelease=await release();
 for(let axis=0;axis<3;axis++)near(refusedRelease.feet[axis],refusedRelease.before.feet[axis],1e-9,'a release on an invalid target moves nobody');
 assert.equal(refusedRelease.shown.arc,false,'the arc goes with the release');assert.equal(refusedRelease.shown.ring,undefined);
 const outAim=[1,.5,.2],out=expectWalk(hand,outAim);assert.equal(out.hit,false,'this aim leaves the collision area');
 const shownOut=await aim(hand,outAim);
 assert.equal(shownOut.feet,undefined);assert.equal(shownOut.ring,undefined,'nothing to ring');assert.equal(shownOut.arc,true);assert.equal(shownOut.arcColour,INVALID,'a red arc into the open');
 await release();
 report.invalid={wall:shownWall,out:shownOut};

 // --- The release moves the visitor: onto the floor, and onto the step ---
 await aim(hand,downAim);
 const moved=await release();
 close(moved.feet,down.target,.02,'the feet are at the landing');near(moved.head[0],down.target.x,.02,'the head over them');near(moved.head[2],down.target.z,.02,'z');near(moved.rig[1],down.target.y,.02,'the headset\'s floor on the floor');
 assert.equal(moved.fading,true,'through a short fade');assert.equal(moved.held,false);assert.equal(moved.controller,false);assert.equal(moved.shown.arc,false);
 const stepHand=[1.5,1.1,-1.2],stepAim=[1,-.12,-1],onStep=expectWalk(stepHand,stepAim);assert.ok(onStep.valid&&Math.abs(onStep.target.y-.25)<1e-9,'the core lands this aim on the step');
 await aim(stepHand,stepAim);const stepped=await release();
 close(stepped.feet,onStep.target,.02,'on the step');near(stepped.rig[1],.25,.02,'the headset\'s floor rose with it');
 report.release={moved,stepped};

 // --- Walking with the stick: the rig follows the feet, down from the step ---
 const walkedFrom=stepped.feet;
 await page.evaluate(()=>{xr.point(1,[0,-50,0],[0,-1,0]);xr.orientation.setFromAxisAngle(new window.tourRuntime.rig.position.constructor(0,1,0),Math.PI/2);xr.stick(0,0,-1);});
 await page.waitForFunction(from=>{const p=window.tourRuntime.walker.position;return Math.hypot(p.x-from[0],p.z-from[2])>2.4;},walkedFrom,{timeout:60000});
 const sticks=await page.evaluate(async()=>{xr.stick(0,0,0);await xr.frames(20);const r=window.tourRuntime,p=r.walker.position,head=r.trackedHeadPosition();return {feet:[p.x,p.y,p.z],head:head.toArray(),rig:r.rig.position.toArray(),held:r.walker.held};});
 near(sticks.head[0],sticks.feet[0],.02,'the head stays over the feet');near(sticks.head[2],sticks.feet[2],.02,'z');near(sticks.rig[1],sticks.feet[1],.03,'the headset\'s floor follows the feet');assert.equal(sticks.held,false);
 assert.ok(sticks.feet[0]<walkedFrom[0]-2.4,`forward is where the head faces: ${sticks.feet}`);near(sticks.feet[2],walkedFrom[2],.1,'in a straight line');near(sticks.feet[1],0,.02,'down from the step');
 report.sticks=sticks;

 // --- A visitor twice the size reaches twice as far ---
 const scaled=await page.evaluate(async()=>{const r=window.tourRuntime;r.routes.cancel();r.placeFeet({x:0,y:0,z:3});xr.orientation.identity();r.active.vrScale=.5;await xr.frames(4);return {unit:r.xrUnit,headHeight:r.trackedHeadPosition().y-r.rig.position.y};});
 near(scaled.unit,2,1e-9,'a scene at half scale makes the visitor twice the size');
 // along a stretch of open floor, from a hand twice as high
 const bigHand=[1.2,2.2,4.2],bigAim=[0,-.1,-1],big=expectWalk(bigHand,bigAim,2),small=expectWalk([1.2,1.1,4.2],bigAim,1);
 assert.ok(big.valid&&small.valid);near(4.2-big.target.z,2*(4.2-small.target.z),.11,'the core doubles the reach');
 const shownBig=await aim(bigHand,bigAim);
 close(shownBig.feet,big.target,.03,'the scaled landing');near(shownBig.ring[1],big.target.y+.08,.02,'the ring is lifted in proportion');
 const bigMoved=await release();close(bigMoved.feet,big.target,.03,'and the release goes there');near(bigMoved.head[1]-bigMoved.rig[1],HEAD*2,.05,'standing twice as tall');
 await page.evaluate(async()=>{const r=window.tourRuntime;r.active.vrScale=1;await xr.frames(4);r.placeFeet({x:0,y:0,z:3});await xr.frames(2);});
 report.scaled={scaled,shownBig,bigMoved};

 // --- From Viewpoints into Walk: no teleport at a viewpoint, and at once after the switch ---
 const atView=await page.evaluate(async()=>{const r=window.tourRuntime;r.setMode('jumps');await xr.frames(3);return {mode:r.mode,view:r.currentViewpoint};});
 assert.equal(atView.mode,'jumps');assert.ok(atView.view);
 const noArc=await aim(hand,downAim);assert.equal(noArc.arc,false,'Viewpoints has no teleport');assert.equal(noArc.feet,undefined);await release();
 const switched=await page.evaluate(async()=>{const r=window.tourRuntime;r.setMode('explore');await r.modeTransition;await xr.frames(2);const p=r.walker.position;return {mode:r.mode,view:r.currentViewpoint,feet:[p.x,p.y,p.z],rig:r.rig.position.toArray(),head:r.trackedHeadPosition().toArray()};});
 assert.equal(switched.mode,'explore');near(switched.rig[1],switched.feet[1],.02,'standing on the floor after the switch');near(switched.head[0],switched.feet[0],.02,'head over feet');
 const fromHand=[switched.head[0]+.2,1.1,switched.head[2]-.2],after=expectWalk(fromHand,downAim);assert.ok(after.valid);
 const shownAfter=await aim(fromHand,downAim);close(shownAfter.feet,after.target,.02,'the arc works straight after the switch');
 const afterMoved=await release();close(afterMoved.feet,after.target,.02,'and so does the release');assert.equal(afterMoved.view,'');
 // a viewpoint chosen while walking stands the visitor there, and a teleport from it leaves the viewpoint
 const chosen=await page.evaluate(async()=>{const r=window.tourRuntime;r.jump(r.active.entry);await xr.frames(3);const p=r.walker.position;return {view:r.currentViewpoint,feet:[p.x,p.y,p.z],head:r.trackedHeadPosition().toArray()};});
 assert.ok(chosen.view,'at the viewpoint');near(chosen.feet[1],0,.02,'standing');near(chosen.feet[2],3,.3,'near where the view is');
 const viewHand=[chosen.head[0]+.2,1.1,chosen.head[2]-.2],fromView=expectWalk(viewHand,downAim);await aim(viewHand,downAim);const left=await release();
 close(left.feet,fromView.target,.02,'teleported from the viewpoint');assert.equal(left.view,'','which is left behind');
 report.transition={switched,afterMoved,chosen,left};

 // --- Free fly: the head lands clear of the surface ---
 const flying=await page.evaluate(async()=>{const r=window.tourRuntime;r.placeFeet({x:0,y:0,z:3});r.setMode('fly');await xr.frames(3);return {mode:r.mode,head:r.trackedHeadPosition().toArray(),rig:r.rig.position.toArray(),radius:r.flyRadius};});
 assert.equal(flying.mode,'fly');near(flying.radius,.2,1e-9,'the flying head\'s radius');
 const headHeight=flying.head[1]-flying.rig[1],flyHand=[flying.head[0]+.2,flying.head[1]-.5,flying.head[2]-.2];
 const expectFly=(origin,direction)=>flyTeleportArc(collision,vector(origin),vector(direction),{radius:.2,height:headHeight},1);
 const flyFloor=expectFly(flyHand,downAim);assert.ok(flyFloor.valid);near(flyFloor.target.y,headHeight,1e-6,'the core stands the flyer on the floor it points at');
 const shownFly=await aim(flyHand,downAim);
 close(shownFly.head,flyFloor.target,.02,'the head\'s landing');assert.equal(shownFly.feet,undefined,'Free fly has no feet to place');close(shownFly.ring,{...flyFloor.surface,y:flyFloor.surface.y+.04},.02,'the ring is on the surface');assert.equal(shownFly.colour,VALID);
 const flew=await release();
 close(flew.head,flyFloor.target,.02,'the release puts the head there');assert.equal(flew.fading,true);assert.ok(sphereFits(collision,flew.head[0],flew.head[1],flew.head[2],.2),'clear of collision');
 // at the pillar's face: beside it, at the height pointed at
 const faceHand=[.1,1.3,flew.head[2]-.2],faceAim=[0,.05,-1],flyFace=expectFly(faceHand,faceAim);
 assert.ok(flyFace.valid&&Math.abs(flyFace.surface.z+3)<1e-6,'the core lands this aim on the pillar\'s face');
 const shownFace=await aim(faceHand,faceAim);close(shownFace.head,flyFace.target,.02,'beside the pillar');const faced=await release();
 close(faced.head,flyFace.target,.02,'the head is put beside it');near(faced.head[2],-3+.25,.011,'a radius and a voxel off the face');
 const flyOut=await aim([0,1.3,-2],[0,.6,1]);assert.equal(flyOut.head,undefined);assert.equal(flyOut.arcColour,INVALID);await release();
 report.fly={shownFly,flew,shownFace,faced};

 // --- The head inside geometry blacks the view out, in Free fly and in Walk ---
 const fade=async()=>page.evaluate(async()=>{
  const r=window.tourRuntime,V=r.rig.position.constructor,home=xr.head.clone(),opacity=()=>r.fade.visible?r.fade.material.opacity:0,out={};
  await xr.frames(40);out.clear=opacity();
  // lean the tracked head into the pillar
  r.rig.updateMatrixWorld(true);xr.head.copy(r.rig.worldToLocal(new V(0,1.3,-3.3)));await xr.frames(4);out.inside=opacity();out.head=r.trackedHeadPosition().toArray();
  xr.head.copy(home);await xr.frames(4);out.back=opacity();
  return out;
 });
 const flyFade=await fade();assert.equal(flyFade.clear,0);near(flyFade.inside,.95,1e-6,'Free fly: black with the head in the pillar');assert.equal(flyFade.back,0,'and clear again on the way out');
 await page.evaluate(async()=>{const r=window.tourRuntime;r.setMode('explore');await r.modeTransition;r.placeFeet({x:0,y:0,z:-2.4});await xr.frames(3);});
 const walkFade=await fade();assert.equal(walkFade.clear,0);near(walkFade.inside,.95,1e-6,'Walk: black with the head in the pillar');assert.equal(walkFade.back,0);
 report.fade={flyFade,walkFade};

 // --- Leaving the headset while walking: on the desktop the eye is over the feet again, at walking height ---
 const ended=await page.evaluate(async()=>{const r=window.tourRuntime;r.placeFeet({x:1,y:0,z:1});await xr.frames(3);await xr.session.end();await new Promise(resolve=>setTimeout(resolve,300));const p=r.walker.position;return {presenting:r.renderer.xr.isPresenting,mode:r.mode,feet:[p.x,p.y,p.z],eye:r.camera.getWorldPosition(new r.rig.position.constructor()).toArray(),held:r.walker.held};});
 assert.equal(ended.presenting,false);assert.equal(ended.mode,'explore');near(ended.eye[1]-ended.feet[1],1.7,.02,'eye at walking height');near(ended.eye[0],ended.feet[0],.01,'over the feet');near(ended.eye[2],ended.feet[2],.01,'z');assert.ok(standable(collision,ended.feet[0],ended.feet[1],ended.feet[2],WALK_CAPSULE),'on a place to stand');assert.equal(ended.held,false);
 report.ended=ended;
 assert.deepEqual(viewer.errors,[]);
 await fs.writeFile(path.join(root,'report.json'),JSON.stringify(report,null,2));
 console.log('Voxel XR teleport check passed: arc onto floor aimed down and up, wall top and open air refused, release, step, sticks, scaled reach, Viewpoints to Walk, Free fly teleport, head fade, leaving the headset.',JSON.stringify({reachAimedUp:+report.floor.reach.toFixed(2)}));
}catch(error){await fs.writeFile(path.join(root,'report.json'),JSON.stringify({report,errors:viewer.errors,error:String(error?.stack||error)},null,2)).catch(()=>{});throw error;}
finally{await viewer.close();}
