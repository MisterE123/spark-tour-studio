// Walk on voxel collision in the exported viewer, on the desktop: the
// keyboard on a floor with a step, a block, a wall, a doorway and a low beam;
// jumping and crouching; and click to walk, around an obstacle, to a spot
// with no route, and interrupted by the visitor.
//
// Run `npx vite build` first. SPARK_TEST_BROWSER_CHANNEL selects the browser.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {arena,writeCollider,tourScene,writeTour,openViewer,checkFolder,identity} from './voxel-runtime-harness.mjs';

const root=await checkFolder('Voxel walk'),scene=tourScene('arena','Arena');
scene.collider=await writeCollider(root,'arena',arena(),identity());
await writeTour(root,[scene]);
const viewer=await openViewer(root),{page}=viewer,report={};
const near=(actual,expected,tolerance,label)=>assert.ok(Math.abs(actual-expected)<=tolerance,`${label}: ${actual} should be within ${tolerance} of ${expected}`);
/** Stand somewhere facing a direction, hold keys for some seconds of the tour's time, and say where that led. */
async function walk({from,face,keys,seconds,until}){
 await page.evaluate(({from,face})=>{tourSteps.stand(...from);tourSteps.face(...face);tourSteps.run(.3);},{from,face});
 for(const key of keys)await page.keyboard.down(key);
 const result=await page.evaluate(({seconds,until})=>{
  const r=window.tourRuntime,stop=until?new Function('feet','return '+until):undefined;let highest=-Infinity;
  const ran=tourSteps.run(seconds,()=>{const feet=tourSteps.feet();highest=Math.max(highest,feet[1]);return stop?stop(feet):false;});
  return {feet:tourSteps.feet(),eye:tourSteps.eye(),highest,ran,held:r.walker.held,grounded:r.walker.grounded,crouched:r.crouched};
 },{seconds,until});
 for(const key of keys)await page.keyboard.up(key);
 await page.evaluate(()=>tourSteps.run(.5));
 return result;
}
try{
 // --- The collision is fetched behind the first view; entering Walk stands the visitor at the walking start ---
 const entered=await page.evaluate(async()=>{
  const r=window.tourRuntime;await r.collisionLoad?.promise;
  const before={mode:r.mode,state:r.collisionState,collision:!!r.voxels};
  r.setMode('explore');const preparing=r.preparingMode,blocked=r.collisionMovementBlocked;await r.modeTransition;tourSteps.take();tourSteps.run(.5);
  return {before,preparing,blocked,mode:r.mode,state:r.collisionState,status:r.status,feet:tourSteps.feet(),eye:tourSteps.eye(),held:r.walker.held,grounded:r.walker.grounded,options:{...r.walker.options}};
 });
 assert.deepEqual(entered.before,{mode:'jumps',state:'ready',collision:true},'a scene that offers Walk fetches its collision once the first view is shown');
 assert.equal(entered.preparing,false,'with the collision here the switch is immediate');
 assert.equal(entered.mode,'explore');assert.equal(entered.state,'ready');assert.equal(entered.status,'');assert.equal(entered.held,false);assert.equal(entered.grounded,true);
 near(entered.feet[0],0,1e-6,'feet x');near(entered.feet[1],0,.01,'feet on the floor');near(entered.feet[2],3,1e-6,'feet z');near(entered.eye[1],1.7,.01,'eye at the walking height');
 near(entered.options.radius,.2,1e-9,'capsule radius');near(entered.options.height,1.8,1e-9,'capsule height: eye height and headroom');near(entered.options.hover,.3,1e-9,'step height');
 report.entered=entered;

 // --- The keyboard: speed, a wall, a step, a block, a doorway ---
 const start=await walk({from:[0,0,3],face:[0,-1],keys:['KeyW'],seconds:1});
 assert.ok(start.feet[2]<3-1.5&&start.feet[2]>3-2.05,`a second of W covers most of 2 m: ${3-start.feet[2]}`);near(start.feet[0],0,1e-3,'straight ahead');
 const pillar=await walk({from:[0,0,0],face:[0,-1],keys:['KeyW'],seconds:4});
 near(pillar.feet[2],-3+.2,.01,'stopped a capsule radius from the pillar');near(pillar.feet[1],0,.01,'on the floor');assert.equal(pillar.held,false);
 const slide=await walk({from:[.3,0,-2],face:[-.6,-1],keys:['KeyW'],seconds:4});
 assert.ok(slide.feet[2]<-4.2&&slide.feet[0]<-.65,`slides along the pillar and past it: ${slide.feet}`);
 const step=await walk({from:[1,0,-4],face:[1,0],keys:['KeyW'],seconds:2});
 assert.ok(step.feet[0]>2.6,`walked onto the 25 cm step: x = ${step.feet[0]}`);near(step.feet[1],.25,.02,'standing on it');near(step.eye[1],.25+1.7,.03,'the eye rose with it');
 const off=await walk({from:[3,.25,-4],face:[-1,0],keys:['KeyW'],seconds:2});
 assert.ok(off.feet[0]<1.6);near(off.feet[1],0,.02,'and back down');
 const block=await walk({from:[1,0,4],face:[1,0],keys:['KeyW'],seconds:3});
 near(block.feet[0],2-.2,.01,'a 60 cm block is an obstacle');near(block.feet[1],0,.02,'not climbed');
 const doorway=await walk({from:[0,0,0],face:[-1,0],keys:['KeyW'],seconds:3});
 assert.ok(doorway.feet[0]<-3,`through the doorway: x = ${doorway.feet[0]}`);near(doorway.feet[2],0,.05,'straight through');
 const beside=await walk({from:[0,0,1.5],face:[-1,0],keys:['KeyW'],seconds:3});
 near(beside.feet[0],-1.8+.2,.01,'the wall beside the doorway stops the visitor');
 const strafe=await walk({from:[0,0,1.5],face:[0,-1],keys:['KeyA'],seconds:3});
 near(strafe.feet[0],-1.6,.01,'strafing into the wall too');near(strafe.feet[2],1.5,.02,'without drifting');
 // the edge of the collision area is a wall although no voxel stands there
 const edge=await walk({from:[0,0,5.4],face:[0,1],keys:['KeyW'],seconds:2});
 near(edge.feet[2],6-.2,.01,'the grid\'s side stops the visitor');assert.equal(edge.held,false);
 report.keyboard={start,pillar,slide,step,off,block,doorway,beside,strafe,edge};

 // --- Jump and crouch ---
 const jump=await walk({from:[0,0,2],face:[0,-1],keys:['Space'],seconds:1.5});
 assert.ok(jump.highest>.8&&jump.highest<1.5,`a jump lifts the feet about 1.2 m: ${jump.highest}`);near(jump.feet[1],0,.02,'and lands');assert.equal(jump.grounded,true);
 const beam=await walk({from:[0,0,3.5],face:[0,1],keys:['KeyW'],seconds:2});
 near(beam.feet[2],4.5-.2,.02,'standing, the beam is in the way');
 const duck=await walk({from:[0,0,3.5],face:[0,1],keys:['KeyW','ShiftLeft'],seconds:5,until:'feet[2]>4.75'});
 assert.ok(duck.feet[2]>4.75,`crouching goes under it: z = ${duck.feet[2]}`);assert.equal(duck.crouched,true);near(duck.eye[1],1.7-.6,.03,'the eye is 60 cm lower');
 const under=await page.evaluate(()=>{const r=window.tourRuntime;tourSteps.run(.5);return {crouched:r.crouched,eye:tourSteps.eye()};});
 assert.equal(under.crouched,true,'no standing up under the beam, though the key is released');
 const out=await walk({from:[0,0,4.75],face:[0,1],keys:['KeyW'],seconds:2});
 assert.equal(out.crouched,false,'standing again beyond it');near(out.eye[1],1.7,.03,'at full height');assert.ok(out.feet[2]>5.2);
 report.jump={jump,beam,duck,under,out};

 // --- Click to walk: over a low wall to the floor behind it, which is reached around its end ---
 const click=async world=>{const at=await page.evaluate(world=>{const r=window.tourRuntime,v=new r.rig.position.constructor(...world).project(r.camera),box=r.renderer.domElement.getBoundingClientRect();return {x:box.left+(v.x+1)/2*box.width,y:box.top+(1-v.y)/2*box.height,inView:Math.abs(v.x)<1&&Math.abs(v.y)<1&&v.z<1};},world);assert.ok(at.inView,'the spot is in view');await page.mouse.click(at.x,at.y);};
 await page.evaluate(()=>{tourSteps.stand(2.5,0,0);tourSteps.face(1,0);const r=window.tourRuntime;r.camera.rotation.x=-.45;tourSteps.run(.3);});
 await click([5.5,0,0]);
 const route=await page.evaluate(()=>{const r=window.tourRuntime;return {active:r.routes.active,points:r.routes.points.map(p=>p.toArray()),ribbon:!!r.routes.line&&r.routes.line.parent===r.overlay,yaw:r.rig.rotation.y};});
 assert.equal(route.active,true,'the click started a route');assert.equal(route.ribbon,true,'drawn as a ribbon');
 assert.ok(route.points.length>=2,'around the wall, not through it: '+JSON.stringify(route.points));near(route.points.at(-1)[0],5.5,.1,'ending at the spot clicked');near(route.points.at(-1)[2],0,.1,'z');
 const walked=await page.evaluate(()=>{
  const r=window.tourRuntime,yaw=r.rig.rotation.y;let crossed=false,turned=0;
  const ran=tourSteps.run(12,()=>{const [x,,z]=tourSteps.feet();if(Math.hypot(Math.max(Math.abs(x-4)-.1,0),Math.max(Math.abs(z)-1,0))<.19)crossed=true;turned=Math.max(turned,Math.abs(r.rig.rotation.y-yaw));return !r.routes.active;});
  tourSteps.run(.6);return {ran,crossed,turned,feet:tourSteps.feet(),active:r.routes.active,ribbon:!!r.routes.line,held:r.walker.held};
 });
 assert.equal(walked.active,false,'the route ended');assert.equal(walked.ribbon,false,'and its ribbon went');assert.equal(walked.crossed,false,'the walker never entered the wall');
 near(walked.feet[0],5.5,.25,'arrived at the spot');near(walked.feet[2],0,.25,'z');assert.ok(walked.ran>1.5&&walked.ran<8,`in ${walked.ran} s`);assert.ok(walked.turned>.5,'the view turned along the route');
 report.route={route,walked};

 // --- A click interrupted: steering ends the route at once ---
 await page.evaluate(()=>{tourSteps.stand(5.5,0,0);tourSteps.face(-1,0);window.tourRuntime.camera.rotation.x=-.45;tourSteps.run(.3);});
 await click([2.5,0,0]);
 assert.equal(await page.evaluate(()=>{tourSteps.run(.5);return window.tourRuntime.routes.active;}),true);
 await page.keyboard.down('KeyS');
 const interrupted=await page.evaluate(()=>{tourSteps.run(.1);const r=window.tourRuntime;return {active:r.routes.active,ribbon:!!r.routes.line};});
 await page.keyboard.up('KeyS');
 assert.deepEqual(interrupted,{active:false,ribbon:false},'a key press cancels the route');
 await page.evaluate(()=>{tourSteps.run(.5);});

 // --- Clicks with no route: a closed cell, the top of a block too high to climb, the sky ---
 const refused=await page.evaluate(()=>{
  const r=window.tourRuntime,V=r.rig.position.constructor,ray=(origin,direction)=>({origin:new V(...origin),direction:new V(...direction).normalize()}),out={};
  tourSteps.stand(0,0,3);tourSteps.run(.3);
  for(const [name,origin,direction]of [['cell',[-5,3.5,5],[0,-1,0]],['block',[4,3.5,4],[0,-1,0]],['sky',[0,1.7,3],[0,1,0]]]){
   const before=tourSteps.feet(),started=performance.now();r.walkTo(ray(origin,direction));const ms=performance.now()-started,mark=r.overlay.getObjectByName('walking-refusal');
   out[name]={ms,active:r.routes.active,mark:mark?mark.position.toArray():null};tourSteps.run(1.2);out[name].moved=Math.hypot(tourSteps.feet()[0]-before[0],tourSteps.feet()[2]-before[2]);out[name].markGone=!r.overlay.getObjectByName('walking-refusal');
  }
  return out;
 });
 for(const name of ['cell','block']){assert.equal(refused[name].active,false,name+': no route');assert.ok(refused[name].mark,name+': the spot is marked');assert.ok(refused[name].moved<.01,name+': the visitor stays');assert.equal(refused[name].markGone,true,name+': the mark fades');}
 near(refused.cell.mark[0],-5,.01,'the mark is where the click landed');near(refused.block.mark[1],.6+.04,.01,'on the block');
 assert.equal(refused.sky.active,false);assert.equal(refused.sky.mark,null,'a click on nothing marks nothing');
 assert.ok(refused.cell.ms<1000,`a click with no route is answered in ${refused.cell.ms} ms`);
 report.refused=refused;

 // --- Leaving Walk ---
 const left=await page.evaluate(()=>{const r=window.tourRuntime;tourSteps.stand(1,0,1);tourSteps.run(.2);const eye=tourSteps.eye();r.setMode('fly');const fly=tourSteps.eye();r.setMode('jumps');return {eye,fly,mode:r.mode,view:r.currentViewpoint,state:r.collisionState,collision:!!r.voxels};});
 for(let axis=0;axis<3;axis++)near(left.fly[axis],left.eye[axis],1e-6,'Walk to Free fly keeps the eye where it is');
 assert.equal(left.mode,'jumps');assert.ok(left.view);assert.equal(left.state,'ready','the collision stays loaded for the next switch');
 assert.deepEqual(viewer.errors,[]);
 report.warnings=viewer.warnings.filter(text=>/collision/i.test(text));assert.deepEqual(report.warnings,[],'a good collider warns of nothing');
 await fs.writeFile(path.join(root,'report.json'),JSON.stringify(report,null,2));
 console.log('Voxel walk check passed: keyboard, step, block, wall, doorway, grid edge, jump, crouch, click to walk around a wall, interrupted and refused routes.',JSON.stringify({route:walked.ran,refusedMs:{cell:Math.round(refused.cell.ms),block:Math.round(refused.block.ms)}}));
}catch(error){await fs.writeFile(path.join(root,'report.json'),JSON.stringify({report,errors:viewer.errors,error:String(error?.stack||error)},null,2)).catch(()=>{});throw error;}
finally{await viewer.close();}
