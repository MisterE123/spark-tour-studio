// The runtime's handling of a scene's voxel collision in the exported viewer:
// Free fly stopped by collision and kept inside the collision area; switching
// modes; what a scene change loads and unloads; a download slower than the
// visitor; collision that is stale, from
// before voxels, missing or broken; bubbles hidden behind a voxel wall and
// visits to them; and the editor's collision display.
//
// Run `npx vite build` first. SPARK_TEST_BROWSER_CHANNEL selects the browser.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {arena,writeCollider,tourScene,writeTour,openViewer,checkFolder,identity} from './voxel-runtime-harness.mjs';
import {VOXEL_BIN_NAME} from '../shared/voxel-collision-files.mjs';

const root=await checkFolder('Voxel collision runtime');
const reference=await writeCollider(root,'arena',arena(),identity());
const main=tourScene('arena','Arena');main.collider=reference;
// Two bubbles west of the wall along x = -2: one behind the wall, one seen through its doorway.
// (Link bubbles: a visit to one goes to the marker and opens nothing.)
main.hotspots=[{id:'hidden',label:'Behind the wall',position:[-3.5,1.5,2],kind:'viewpoint',target:main.entry},{id:'seen',label:'Through the doorway',position:[-3.5,1.5,0],kind:'viewpoint',target:main.entry}];
// The same collision under a scene that has since been moved half a metre: stale.
const moved=tourScene('moved','Moved since');moved.collider=reference;moved.transform={position:[.5,0,0],rotation:[0,0,0],scale:1};moved.viewpoints[0].position=[-.5,1.7,3];
// A collider from before voxel collision.
const old=tourScene('old','Old collider');old.collider='colliders/old/scene.collision.json';
await fs.mkdir(path.join(root,'colliders/old'),{recursive:true});await fs.writeFile(path.join(root,'colliders/old/scene.collision.json'),'{"format":"spark-tour-collision"}');
// No collider: project validation allows such a scene Viewpoints and Free fly only.
const bare=tourScene('bare','No collider',{modes:['jumps','fly']});
// A description without its binary.
const broken=tourScene('broken','Broken collider');broken.collider=await writeCollider(root,'broken',arena(),identity());await fs.rm(path.join(root,'colliders/broken',VOXEL_BIN_NAME));
// A scene that opens in Walk, with an old collider: there is nothing to walk on.
const walkOnly=tourScene('walk-only','Walk first',{modes:['explore','jumps']});walkOnly.collider=old.collider;
// The arena again, for a download that the check holds half way.
// The arena's wall and bubbles in a scene that offers Viewpoints only: its collision is fetched for the bubbles alone.
const viewpointsOnly=tourScene('vp-only','Viewpoints only',{modes:['jumps']});viewpointsOnly.collider=main.collider;viewpointsOnly.hotspots=structuredClone(main.hotspots);
const slow=tourScene('slow','Slow download');slow.collider=await writeCollider(root,'slow',arena(),identity());
await writeTour(root,[main,moved,old,bare,broken,walkOnly,slow,viewpointsOnly],project=>{project.bubbles={occlusion:true};});

const viewer=await openViewer(root),{page}=viewer,report={};
const near=(actual,expected,tolerance,label)=>assert.ok(Math.abs(actual-expected)<=tolerance,`${label}: ${actual} should be within ${tolerance} of ${expected}`);
const state=()=>page.evaluate(()=>{const r=window.tourRuntime;return {scene:r.active?.id,mode:r.mode,state:r.collisionState,message:r.collisionMessage,collision:!!r.voxels,status:r.status,blocked:r.collisionMovementBlocked};});
// A scene that opens in Viewpoints fetches its collision behind the first view; `settle` waits for that.
const select=async(id,settle=true)=>{await page.evaluate(async id=>{const r=window.tourRuntime;r.renderer.setAnimationLoop((time,frame)=>r.frame(time,frame));await r.selectScene(id);},id);await page.waitForFunction(()=>window.tourRuntime.ready);if(settle)await page.evaluate(()=>window.tourRuntime.collisionLoad?.promise);await page.evaluate(()=>tourSteps.take());return state();};
const statuses=()=>page.evaluate(()=>{const r=window.tourRuntime;if(!window.statusLog){window.statusLog=[];const prior=r.onStatus;r.onStatus=(text,error,notice)=>{if(text)window.statusLog.push(notice?.text??text);prior(text,error,notice);};}const seen=window.statusLog.slice();window.statusLog.length=0;return seen;});
/** Fly from a place with keys held for some seconds of the tour's time. */
async function fly({from,face,keys,seconds}){
 await page.evaluate(({from,face})=>{const r=window.tourRuntime;r.rig.position.set(...from);tourSteps.face(...face);tourSteps.run(.1);},{from,face});
 for(const key of keys)await page.keyboard.down(key);
 const eye=await page.evaluate(seconds=>{tourSteps.run(seconds);return tourSteps.eye();},seconds);
 for(const key of keys)await page.keyboard.up(key);
 await page.evaluate(()=>tourSteps.run(.2));
 return eye;
}
try{
 await statuses();
 // --- Free fly: stops at the collision, and stays inside the collision area ---
 const entered=await page.evaluate(async()=>{const r=window.tourRuntime,before=tourSteps.eye();r.setMode('fly');await r.modeTransition;tourSteps.take();tourSteps.run(.2);return {before,eye:tourSteps.eye(),mode:r.mode,state:r.collisionState};});
 assert.equal(entered.mode,'fly');assert.equal(entered.state,'ready');for(let axis=0;axis<3;axis++)near(entered.eye[axis],entered.before[axis],1e-6,'entering Free fly from a clear view keeps the view');
 const pillar=await fly({from:[0,1.7,0],face:[0,-1],keys:['KeyW'],seconds:4});
 near(pillar[2],-3+.2,.01,'stopped a camera radius from the pillar');near(pillar[1],1.7,1e-3,'level');
 const wall=await fly({from:[0,1.2,2],face:[-1,0],keys:['KeyW'],seconds:4});
 near(wall[0],-1.8+.2,.01,'stopped at the wall');
 const through=await fly({from:[0,1.2,0],face:[-1,0],keys:['KeyW'],seconds:2});
 assert.ok(through[0]<-3,`through the doorway: x = ${through[0]}`);
 const up=await fly({from:[0,1.7,2],face:[0,-1],keys:['KeyE'],seconds:4});
 near(up[1],4-.2,.01,'the open top of the collision area is a ceiling');
 const side=await fly({from:[0,3,2],face:[1,0],keys:['KeyW'],seconds:6});
 near(side[0],6-.2,.01,'and its side a wall, above everything in it');
 const corner=await fly({from:[4,3,4],face:[1,1],keys:['KeyW','KeyE'],seconds:4});
 near(corner[0],5.8,.01,'into the top corner: x');near(corner[1],3.8,.01,'y');near(corner[2],5.8,.01,'z');
 const down=await fly({from:[1,1.7,1],face:[0,-1],keys:['KeyQ'],seconds:3});
 near(down[1],.2,.01,'down onto the floor');
 report.fly={entered,pillar,wall,through,up,side,corner,down};

 // --- Entering Free fly where the camera clips a surface, and where it is deep inside geometry ---
 const clip=await page.evaluate(()=>{
  const r=window.tourRuntime,out={};
  r.setMode('jumps');r.rig.position.set(.6,1,-3.5);r.setMode('fly');out.clipped={mode:r.mode,eye:tourSteps.eye(),status:r.status};
  r.setMode('jumps');r.rig.position.set(0,1,-3.5);window.statusLog.length=0;r.setMode('fly');out.inside={mode:r.mode,eye:tourSteps.eye(),said:window.statusLog.slice()};
  r.setMode('jumps');r.rig.position.set(0,9,0);window.statusLog.length=0;r.setMode('fly');out.outside={mode:r.mode,said:window.statusLog.slice()};
  return out;
 });
 assert.equal(clip.clipped.mode,'fly');near(clip.clipped.eye[0],.5+.2,.051,'a camera that clips the pillar is moved clear of it');
 assert.equal(clip.inside.mode,'jumps','deep inside geometry Free fly is refused');assert.match(clip.inside.said.join(' '),/^There’s no room to fly from here\. Choose a view, then try Free fly again\.$/);
 assert.equal(clip.outside.mode,'jumps','and outside the collision area');assert.match(clip.outside.said.join(' '),/^There’s no room to fly from here\. Choose a view, then try Free fly again\.$/);
 report.clip=clip;

 // --- Mode switches ---
 const modes=await page.evaluate(()=>{
  const r=window.tourRuntime,out={};
  r.setMode('jumps');out.jumps={mode:r.mode,view:r.currentViewpoint,eye:tourSteps.eye()};
  r.rig.position.set(1,3,1);r.setMode('fly');r.setMode('explore');tourSteps.run(.3);out.grounded={mode:r.mode,feet:tourSteps.feet(),eye:tourSteps.eye(),held:r.walker.held};
  // above the pillar there is its top to stand on; over the low wall there is not, and the floor beside it is found
  r.setMode('fly');r.rig.position.set(4,3,0);r.setMode('explore');tourSteps.run(.3);out.overWall={feet:tourSteps.feet()};
  // arriving in Walk afresh uses the walking start
  r.setMode('explore',true);tourSteps.run(.3);out.start={feet:tourSteps.feet()};
  r.setMode('jumps');out.back={mode:r.mode,view:r.currentViewpoint};
  return out;
 });
 assert.equal(modes.jumps.mode,'jumps');assert.equal(modes.grounded.mode,'explore');near(modes.grounded.feet[0],1,1e-6,'Free fly to Walk lands under the camera');near(modes.grounded.feet[1],0,.01,'on the floor');near(modes.grounded.eye[1],1.7,.01,'at walking height');assert.equal(modes.grounded.held,false);
 near(modes.overWall.feet[1],0,.01,'beside the low wall, not on it');assert.ok(Math.abs(modes.overWall.feet[0]-4)>=.3-1e-6&&Math.abs(modes.overWall.feet[0]-4)<1,'next to it: '+modes.overWall.feet);
 near(modes.start.feet[0],0,1e-6,'the walking start');near(modes.start.feet[2],3,1e-6,'z');assert.equal(modes.back.mode,'jumps');
 report.modes=modes;

 // --- Bubbles: hidden behind the voxel wall, shown through its doorway, and never hidden in Viewpoints ---
 const bubbles=await page.evaluate(()=>{
  const r=window.tourRuntime,shown=()=>Object.fromEntries(r.bubbles.children.map(bubble=>[bubble.userData.id,bubble.visible])),out={};
  r.setMode('explore',true);tourSteps.stand(0,0,0);tourSteps.face(-1,0);tourSteps.run(1);out.walk=shown();
  r.setMode('fly');tourSteps.run(1);out.fly=shown();
  r.setMode('jumps');tourSteps.run(5,()=>!r.flight);r.rig.position.set(0,1.7,0);tourSteps.face(-1,0);tourSteps.run(1);out.jumps=shown();
  return out;
 });
 assert.deepEqual(bubbles.walk,{hidden:false,seen:true},'Walk: the wall hides the bubble behind it');assert.deepEqual(bubbles.fly,{hidden:false,seen:true},'Free fly too');assert.deepEqual(bubbles.jumps,{hidden:false,seen:true},'Viewpoints: the wall hides the bubble behind it too');
 // a visit to the hidden bubble stands the visitor where it can be seen: not straight in front of it, where the wall is
 const visit=await page.evaluate(async()=>{
  const r=window.tourRuntime;r.setMode('explore',true);tourSteps.stand(0,0,2);tourSteps.run(.2);
  const ok=await r.visit({kind:'bubble',sceneId:'arena',id:'hidden'});tourSteps.run(.3);
  const feet=tourSteps.feet(),eye=tourSteps.eye(),V=r.rig.position.constructor,bubble=new V(-3.5,1.5,2);
  const out={ok,feet,held:r.walker.held,distance:Math.hypot(feet[0]+3.5,feet[2]-2),blocked:r.checkBubbleOcclusion(bubble,new V(...eye)),facing:new V(0,0,-1).applyQuaternion(r.camera.getWorldQuaternion(r.rig.quaternion.clone())).dot(bubble.clone().sub(new V(...eye)).normalize())};
  out.direct=r.checkBubbleOcclusion(bubble,new V(-1,1.7,2));
  r.setMode('fly');r.rig.position.set(0,1.7,2);const flew=await r.visit({kind:'bubble',sceneId:'arena',id:'hidden'});const at=tourSteps.eye();out.fly={ok:flew,eye:at,blocked:r.checkBubbleOcclusion(bubble,new V(...at)),clear:!r.voxels.querySphere(at[0],at[1],at[2],.2,{x:0,y:0,z:0})};
  return out;
 });
 assert.equal(visit.ok,true);assert.equal(visit.direct,true,'the spot facing the visitor is behind the wall');near(visit.feet[1],0,.01,'standing on the floor');assert.equal(visit.held,false);near(visit.distance,2.5,1.05,'about 2.5 m from it');assert.equal(visit.blocked,false,'with the bubble in sight');assert.ok(visit.facing>.9,'and facing it');
 assert.equal(visit.fly.ok,true);assert.equal(visit.fly.blocked,false,'a flying visitor is put in sight of it too');assert.equal(visit.fly.clear,true,'clear of collision');
 report.bubbles={bubbles,visit};

 // --- The collision display of the editor ---
 const display=await page.evaluate(()=>{
  const r=window.tourRuntime,view=r.collisionView,out={hiddenAtFirst:!view.group.visible&&view.quads===0};
  // back to Viewpoints from Free fly is a flight to the view, which takes its time on the tour's clock however slow the machine
  r.setMode('jumps');out.flight={started:!!r.flight,seconds:tourSteps.run(5,()=>!r.flight)};
  r.showCollider(true);let frames=0,slowest=0;
  // Time the display's own work in each frame, not the whole frame: on a CI runner's software
  // GPU a single render can take seconds, which says nothing about how the surface is built.
  const update=view.update.bind(view);view.update=(...args)=>{const started=performance.now();try{return update(...args);}finally{slowest=Math.max(slowest,performance.now()-started);}};
  while(view.quads===0&&frames<600){tourSteps.run(1/60);frames++;}
  view.update=update;
  const mesh=view.group.getObjectByName('voxel-collision-surface'),bounds=view.group.getObjectByName('voxel-collision-bounds');
  out.shown={frames,slowest,quads:view.quads,capped:view.capped,mesh:!!mesh,inOverlay:view.group.parent===r.overlay,triangles:mesh?mesh.geometry.index.count/3:0,bounds:!!bounds,transparent:mesh?.material.transparent,textured:!!mesh?.material.map};
  // moving on by more than two metres builds it again around the new place
  const first=mesh,from=tourSteps.eye();r.rig.position.x+=3;frames=0;while((view.building||view.group.getObjectByName('voxel-collision-surface')===first)&&frames<600){tourSteps.run(1/60);frames++;}
  const eye=tourSteps.eye();
  out.rebuilt={frames,different:view.group.getObjectByName('voxel-collision-surface')!==first,quads:view.quads,moved:Math.hypot(eye[0]-from[0],eye[1]-from[1],eye[2]-from[2])};
  const picture=r.thumbnail();out.thumbnail={length:picture.length,stillShown:view.group.visible};
  r.showCollider(false);tourSteps.run(.1);out.hidden={visible:view.group.visible,quads:view.quads,mesh:!!view.group.getObjectByName('voxel-collision-surface')};
  return out;
 });
 assert.equal(display.flight.started,true);assert.ok(display.flight.seconds>=.85-1e-9&&display.flight.seconds<=2.6+1/60,`the flight back to the view lasts its 0.85 to 2.6 s of the tour's time: ${display.flight.seconds} s`);
 assert.equal(display.hiddenAtFirst,true);assert.ok(display.shown.mesh&&display.shown.inOverlay&&display.shown.bounds&&display.shown.transparent&&display.shown.textured,'a translucent, gridded surface and the edges of the collision area, in the overlay');
 assert.ok(display.shown.quads>500&&display.shown.triangles===display.shown.quads*2,`${display.shown.quads} quads`);assert.equal(display.shown.capped,false);
 assert.ok(display.shown.slowest<250,`building it never holds a frame for long: ${display.shown.slowest} ms`);near(display.rebuilt.moved,3,1e-6,'the camera moved on by 3 m');assert.equal(display.rebuilt.different,true,'built again after moving on');
 assert.equal(display.thumbnail.stillShown,true);assert.deepEqual(display.hidden,{visible:false,quads:0,mesh:false});
 report.display=display;

 // --- A download slower than the visitor: fetched behind the first view, and waited for visibly ---
 await page.evaluate(()=>{
  const real=window.fetch.bind(window),gate=window.gate={requested:0};gate.open=new Promise(resolve=>{gate.release=resolve;});
  window.fetch=async(input,init)=>{
   if(!/colliders\/slow\/scene\.voxel\.bin/.test(String(input?.url||input)))return real(input,init);
   gate.requested++;
   const bytes=new Uint8Array(await(await real(input,init)).arrayBuffer()),half=bytes.length>>1;
   return new Response(new ReadableStream({async start(stream){stream.enqueue(bytes.slice(0,half));await gate.open;stream.enqueue(bytes.slice(half));stream.close();}}),{status:200,headers:{'content-length':String(bytes.length)}});
  };
 });
 const waiting={};
 waiting.opened=await select('slow',false);
 await page.waitForFunction(()=>window.gate.requested===1&&window.tourRuntime.collisionProgress>.4);
 waiting.ahead=await state();
 const detailHeld=()=>page.evaluate(()=>window.tourRuntime.mesh.stream.loadsHeld);
 assert.deepEqual([waiting.ahead.mode,waiting.ahead.state,waiting.ahead.status,waiting.ahead.blocked,await detailHeld()],['jumps','loading','',false,false],'the collision is asked for once the first view is shown, with no click, and holds nothing up');
 const dock=page.locator('.mode-tabs'),notice=page.locator('.status'),busy=dock.locator('button[aria-busy="true"]');
 assert.equal(await notice.count(),0,'nothing is said while the visitor has not asked for it');
 await dock.getByRole('button',{name:'Free fly',exact:true}).click();
 await busy.waitFor();
 waiting.asked={button:(await busy.textContent()).trim(),notice:(await notice.textContent()).trim(),mode:(await state()).mode};
 assert.equal(waiting.asked.button,'Free fly','the chosen mode is marked as waiting');assert.equal(waiting.asked.mode,'jumps');
 assert.equal(await detailHeld(),true,'while the visitor waits, the scene\'s detail gives the connection to the collision');
 const percent=Number(/^Getting Free fly ready · (\d+)%$/.exec(waiting.asked.notice)?.[1]);assert.ok(percent>=40&&percent<=60,'the wait is shown with how far the download is: '+waiting.asked.notice);
 // going back to Viewpoints gives up the wait, not the download
 await dock.getByRole('button',{name:'Viewpoints',exact:true}).click();
 await busy.waitFor({state:'detached'});assert.equal(await notice.count(),0);assert.equal(await detailHeld(),false,'and takes it back when the visitor gives up the wait');
 await dock.getByRole('button',{name:'Walk',exact:true}).click();
 await busy.waitFor();assert.match((await notice.textContent()).trim(),/^Getting Walk ready · \d+%$/);
 await page.evaluate(async()=>{const r=window.tourRuntime;window.gate.release();await r.modeTransition;tourSteps.run(.3);});
 await busy.waitFor({state:'detached'});
 waiting.entered={...await state(),pressed:await dock.getByRole('button',{name:'Walk',exact:true}).getAttribute('aria-pressed'),notices:await notice.count(),requested:await page.evaluate(()=>window.gate.requested)};
 assert.deepEqual([waiting.entered.mode,waiting.entered.state,waiting.entered.collision,waiting.entered.pressed,waiting.entered.notices,waiting.entered.requested,await detailHeld()],['explore','ready',true,'true',0,1,false],'the mode is entered when the download ends, from the one download, and detail resumes');
 // with the collision here, the next choice is immediate
 waiting.after=await page.evaluate(()=>{const r=window.tourRuntime;r.setMode('fly');const out={mode:r.mode,preparing:r.preparingMode};r.setMode('jumps');return out;});
 assert.deepEqual(waiting.after,{mode:'fly',preparing:false});
 report.waiting=waiting;

 // --- Scene changes: what each kind of collider reference comes to ---
 await statuses();viewer.warnings.length=0;
 const scenes={};
 // moved since: fetched behind the first view, found stale, and not used
 scenes.moved=await select('moved');
 assert.deepEqual([scenes.moved.mode,scenes.moved.state,scenes.moved.collision,scenes.moved.status],['jumps','stale',false,''],'fetched behind the first view; a visitor in Viewpoints is told nothing');
 const stale=await page.evaluate(async()=>{
  const r=window.tourRuntime,out={};window.statusLog.length=0;
  r.setMode('explore');await r.modeTransition;out.walk={mode:r.mode,state:r.collisionState,message:r.collisionMessage,collision:!!r.voxels,said:window.statusLog.slice(),blocked:r.collisionMovementBlocked};
  r.setMode('fly');await r.modeTransition;out.fly={mode:r.mode,state:r.collisionState,blocked:r.collisionMovementBlocked};
  return out;
 });
 assert.equal(stale.walk.state,'stale');assert.equal(stale.walk.collision,false,'stale collision is not used');assert.equal(stale.walk.mode,'jumps','Walk is unavailable');assert.match(stale.walk.message,/moved, turned or scaled since its collision was generated/);assert.match(stale.walk.said.join(' '),/Walk isn’t available in this scene/);assert.doesNotMatch(stale.walk.said.join(' '),/Generate collision/,'the reason is for the author: a visitor is not told to generate collision');
 assert.equal(stale.fly.mode,'fly','Free fly is available, unconfined');assert.equal(stale.fly.blocked,false);
 const unconfined=await fly({from:[0,1.7,0],face:[0,-1],keys:['KeyW'],seconds:4});
 assert.ok(unconfined[2]<-6.5,`nothing stops the flight where the stale pillar and the grid's edge would be: z = ${unconfined[2]}`);
 // the scene put back where its collision was generated: in use again, without loading anything
 const restored=await page.evaluate(async()=>{
  const r=window.tourRuntime,requests=performance.getEntriesByType('resource').length,scene=structuredClone(r.active),out={};
  scene.transform={position:[0,0,0],rotation:[0,0,0],scale:1};r.updateScene(scene);out.back={state:r.collisionState,collision:!!r.voxels,message:r.collisionMessage};
  r.setMode('explore');await r.modeTransition;tourSteps.take();tourSteps.run(.3);out.walk={mode:r.mode,feet:tourSteps.feet()};
  const again=structuredClone(scene);again.transform.rotation=[0,.2,0];r.updateScene(again);out.turned={state:r.collisionState,collision:!!r.voxels,mode:r.mode,held:r.walker.held};
  out.requests=performance.getEntriesByType('resource').length-requests;
  return out;
 });
 assert.deepEqual(restored.back,{state:'ready',collision:true,message:''});assert.equal(restored.walk.mode,'explore');near(restored.walk.feet[1],0,.01,'walking on it');
 assert.deepEqual([restored.turned.state,restored.turned.collision],['stale',false],'turning the scene makes it stale again');assert.equal(restored.requests,0,'the judgement needs no new download');
 scenes.staleWarnings=viewer.warnings.filter(text=>/collision/i.test(text));assert.equal(scenes.staleWarnings.length,2,'one warning each time the collision goes stale: '+JSON.stringify(scenes.staleWarnings));

 // an old collider: ignored, with one warning
 viewer.warnings.length=0;scenes.old=await select('old');
 const ignored=await page.evaluate(async()=>{
  const r=window.tourRuntime,out={};window.statusLog.length=0;
  r.setMode('explore');await r.modeTransition;out.walk={mode:r.mode,state:r.collisionState,message:r.collisionMessage,said:window.statusLog.slice()};
  r.setMode('fly');await r.modeTransition;out.fly={mode:r.mode,blocked:r.collisionMovementBlocked};
  out.requests=performance.getEntriesByType('resource').filter(entry=>/collision\.json|\.glb/.test(entry.name)).length;
  return out;
 });
 assert.equal(ignored.walk.state,'none');assert.equal(ignored.walk.mode,'jumps');assert.match(ignored.walk.message,/earlier version/);assert.match(ignored.walk.said.join(' '),/Walk isn’t available in this scene\./);
 assert.equal(ignored.fly.mode,'fly');assert.equal(ignored.fly.blocked,false);assert.equal(ignored.requests,0,'the old collider is not even requested');
 const flewOld=await fly({from:[0,1.7,0],face:[0,-1],keys:['KeyW'],seconds:4});assert.ok(flewOld[2]<-6.5,'unconfined');
 scenes.oldWarnings=viewer.warnings.filter(text=>/collision/i.test(text));assert.equal(scenes.oldWarnings.length,1,'exactly one warning: '+JSON.stringify(scenes.oldWarnings));

 // no collider at all
 scenes.bare=await select('bare');
 const none=await page.evaluate(()=>{const r=window.tourRuntime,out={};r.setMode('fly');out.fly={mode:r.mode,synchronous:!r.preparingMode,state:r.collisionState,message:r.collisionMessage};return out;});
 assert.equal(none.fly.mode,'fly');assert.equal(none.fly.synchronous,true,'with nothing to load the switch is immediate');assert.equal(none.fly.state,'none');assert.equal(none.fly.message,'');
 const flewBare=await fly({from:[0,1.7,0],face:[0,-1],keys:['KeyW'],seconds:4});assert.ok(flewBare[2]<-6.5,'unconfined');

 // the editor generates collision for this scene: it comes into use, and the visitor in Walk stands on it
 const activated=await page.evaluate(async reference=>{
  const r=window.tourRuntime,out={};r.setEditing(true);
  const scene=structuredClone(r.active);scene.collider=reference;scene.modes=['jumps','fly','explore'];await r.activateCollider(scene);out.ready={state:r.collisionState,collision:!!r.voxels};
  r.setMode('explore');await r.modeTransition;tourSteps.take();tourSteps.run(.3);out.walk={mode:r.mode,feet:tourSteps.feet()};
  // generated again under another name while the visitor walks: the walker moves onto the new collision
  const replaced=structuredClone(scene);replaced.collider=reference+'?again';const before=r.voxels;await r.activateCollider(replaced);tourSteps.run(.3);out.replaced={state:r.collisionState,different:r.voxels!==before,mode:r.mode,held:r.walker.held,feet:tourSteps.feet()};
  // a scene moved while its collision was being generated is told so
  const shifted=structuredClone(replaced);shifted.transform={position:[0,0,2],rotation:[0,0,0],scale:1};out.stale=await r.activateCollider(shifted).then(()=>'activated',error=>error.message);
  // and one whose collider cannot be read
  const missing=structuredClone(scene);missing.collider='colliders/nowhere/scene.voxel.json';out.missing=await r.activateCollider(missing).then(()=>'activated',error=>error.message);out.after={state:r.collisionState,mode:r.mode};
  // removing the collider leaves the scene without collision
  const cleared=structuredClone(scene);cleared.collider='';r.updateScene(cleared);await r.colliderTransition;out.cleared={state:r.collisionState,collision:!!r.voxels,mode:r.mode};
  r.setEditing(false);return out;
 },reference);
 assert.deepEqual(activated.ready,{state:'ready',collision:true});assert.equal(activated.walk.mode,'explore');near(activated.walk.feet[1],0,.01,'on the generated floor');
 assert.deepEqual([activated.replaced.state,activated.replaced.different,activated.replaced.mode,activated.replaced.held],['ready',true,'explore',false]);
 assert.match(activated.stale,/could not be activated: This scene has been moved/);assert.match(activated.missing,/could not be activated: Collision request failed \(404\)/);assert.equal(activated.after.state,'failed');
 assert.deepEqual([activated.cleared.state,activated.cleared.collision],['none',false]);assert.notEqual(activated.cleared.mode,'explore','Walk is left when its collision is taken away');

 // the editor tests walking where the scene does not offer it; the runtime keeps what it loaded; a visitor is still refused
 const tested=await page.evaluate(async reference=>{
  const r=window.tourRuntime,out={};r.setEditing(true);
  const scene=structuredClone(r.active);scene.collider=reference;scene.modes=['jumps','fly'];await r.activateCollider(scene);
  const info=r.collisionInfo;out.info=info&&{voxelSize:info.voxelSize,json:info.bytes.json,bin:info.bytes.bin,studio:!!info.studio};
  out.canStand=r.canStandAtWalkingStart();
  r.setMode('fly');await r.modeTransition;out.before=r.mode;
  out.entered=await r.walkTest();tourSteps.take();tourSteps.run(.3);out.walk={mode:r.mode,feet:tourSteps.feet()};out.modes=[...r.active.modes];
  r.stopWalkTest();await r.modeTransition;out.after=r.mode;out.modesAfter=[...r.active.modes];
  // framing the area from above runs without error (the frustum maths is covered by the outline unit test)
  out.framed=r.frameCollisionArea({above:true});
  r.setEditing(false);r.setMode('explore');await r.modeTransition;out.visitor=r.mode;
  return out;
 },reference);
 const onDisk=async name=>(await fs.stat(path.join(root,path.dirname(reference),name))).size;
 assert.ok(tested.info.voxelSize>0,'the runtime knows the voxel size');assert.ok(tested.info.studio,'and the Studio record');
 assert.equal(tested.info.json,await onDisk(path.basename(reference)),'and the size of the description');assert.equal(tested.info.bin,await onDisk(VOXEL_BIN_NAME),'and of the voxels');
 assert.equal(tested.canStand,true,'there is a floor at the walking start');
 assert.equal(tested.before,'fly');assert.equal(tested.entered,true,'the editor can test Walk where the scene does not offer it');assert.equal(tested.walk.mode,'explore');near(tested.walk.feet[1],0,.01,'on the floor at the walking start');
 assert.deepEqual(tested.modes,['jumps','fly'],'the scene still offers no Walk');assert.equal(tested.after,'fly','stopping the test returns to Free fly');assert.deepEqual(tested.modesAfter,['jumps','fly']);
 assert.notEqual(tested.visitor,'explore','a visitor is still refused Walk in a scene without it');
 scenes.activated=activated;

 // a collider that cannot be loaded: Walk and Free fly are refused with the reason, Viewpoints goes on
 await statuses();scenes.broken=await select('broken');
 const failed=await page.evaluate(async()=>{
  const r=window.tourRuntime,out={};window.statusLog.length=0;
  r.setMode('fly');await r.modeTransition;out.fly={mode:r.mode,state:r.collisionState,message:r.collisionMessage,said:window.statusLog.slice()};
  window.statusLog.length=0;r.setMode('explore');await r.modeTransition;out.walk={mode:r.mode,said:window.statusLog.slice()};
  r.jump(r.active.entry,false);out.view=r.currentViewpoint;
  return out;
 });
 assert.equal(failed.fly.state,'failed');assert.equal(failed.fly.mode,'jumps');assert.match(failed.fly.message,/Collision data request failed \(404\)/);assert.match(failed.fly.said.join(' '),/Free fly isn’t available in this scene\./);assert.doesNotMatch(failed.fly.said.join(' '),/Navigation area|Collision data request failed/,'the technical reason is not the visitor sentence');
 assert.equal(failed.walk.mode,'jumps');assert.match(failed.walk.said.join(' '),/Walk isn’t available in this scene\./);assert.doesNotMatch(failed.walk.said.join(' '),/Navigation area/);assert.ok(failed.view);

 // a scene that opens in Walk without collision to walk on falls back to the mode it has left
 scenes.walkOnly=await select('walk-only');assert.equal(scenes.walkOnly.mode,'jumps','Viewpoints, since Walk has nothing to stand on');assert.equal(scenes.walkOnly.status,'');

 // a scene that offers Viewpoints only still loads its collision (behind the first view) so geometry hides its bubbles
 scenes.viewpointsOnly=await select('vp-only');
 assert.deepEqual([scenes.viewpointsOnly.mode,scenes.viewpointsOnly.state,scenes.viewpointsOnly.collision,scenes.viewpointsOnly.status,scenes.viewpointsOnly.blocked],['jumps','ready',true,'',false],'a Viewpoints-only scene fetches its collision for bubble occlusion and is held up by nothing');
 scenes.viewpointsOnly.bubbles=await page.evaluate(()=>{const r=window.tourRuntime;r.rig.position.set(0,0,0);tourSteps.face(-1,0);tourSteps.run(1);return Object.fromEntries(r.bubbles.children.map(bubble=>[bubble.userData.id,bubble.visible]));});
 assert.deepEqual(scenes.viewpointsOnly.bubbles,{hidden:false,seen:true},'Viewpoints only: the wall hides a bubble, the doorway shows one');

 // back to the good scene in Walk: loaded with the scene, and unloaded with it
 await page.evaluate(()=>{window.tourRuntime.preferredMode='explore';});
 scenes.again=await select('arena');
 assert.deepEqual([scenes.again.mode,scenes.again.state,scenes.again.collision],['explore','ready',true],'a visitor who walks gets the next scene\'s collision with the scene');
 const unloaded=await page.evaluate(()=>{const r=window.tourRuntime,walkerCollision=!!r.walker.collision;r.unload();return {walkerCollision,state:r.collisionState,collision:!!r.voxels,walker:!!r.walker.collision,flyer:!!r.flyer.collision,route:r.routes.active};});
 assert.deepEqual(unloaded,{walkerCollision:true,state:'none',collision:false,walker:false,flyer:false,route:false});
 report.scenes=scenes;
 assert.deepEqual(viewer.errors,[]);
 await fs.writeFile(path.join(root,'report.json'),JSON.stringify(report,null,2));
 console.log('Voxel collision runtime check passed: Free fly and the collision area, mode switches, bubbles, the collision display, a slow download, stale, old, missing, broken and replaced colliders.',JSON.stringify({displayQuads:display.shown.quads,displayFrames:display.shown.frames,slowestFrameMs:Math.round(display.shown.slowest)}));
}catch(error){await fs.writeFile(path.join(root,'report.json'),JSON.stringify({report,errors:viewer.errors,warnings:viewer.warnings,error:String(error?.stack||error)},null,2)).catch(()=>{});throw error;}
finally{await viewer.close();}
