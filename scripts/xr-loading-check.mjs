// Plan T3 / issue #22: the loading card stays with the visitor. A jump to a scene that is slow
// to load must show the card 1.5 m ahead of the head from the first frame, however far the
// visitor has been moved, follow the head the way the room anchor does (turn after 0.3 s, no
// reaction to a small turn, a step brings it back to 1.5 m, a lowered head lowers it), keep its
// size in the visitor's own units, change in place when the phase changes, and go away when the
// scene is ready.
//
// Run `npx vite build` first. SPARK_TEST_BROWSER_CHANNEL selects the browser. Pictures and a
// report are written under test-output. The panel measured is the card where there is one
// (`loadingCard`), and the old wrist panel (`hud`) where there is not, so that the same check
// fails on code from before the card.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {tourScene,writeTour,openViewer,startHeadset,checkFolder} from './voxel-runtime-harness.mjs';

const root=await checkFolder('XR loading card');
const a=tourScene('a','Alpha',{modes:['jumps']}),b=tourScene('b','Beta',{modes:['jumps'],position:[30,1.7,3],rotation:[0,Math.PI,0]}),c=tourScene('c','Gamma',{modes:['jumps'],position:[-30,1.7,3]});
c.vrScale=2;
await writeTour(root,[a,b,c],project=>{project.title='Saltmarsh Light';project.cover='scan/cover.png';});
// a 1 x 1 PNG, served from the scan folder but not held back with the scene
await fs.writeFile(path.join(root,'scan/cover.png'),Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64'));
const near=(actual,expected,tolerance,label)=>assert.ok(Math.abs(actual-expected)<=tolerance,`${label}: ${actual} should be within ${tolerance} of ${expected}`);

const viewer=await openViewer(root,{xr:true}),{page}=viewer,report={};
const covers=[];page.on('request',request=>{if(/cover\.png/.test(request.url()))covers.push(request.url());});
try{
 await startHeadset(page,[0,1.6,0]);
 // hold the scene files back until the check lets them go
 const held=[];let holding=true;await page.route(url=>/\/scan\//.test(url.pathname)&&!/cover\.png/.test(url.pathname),route=>{if(holding)held.push(route);else route.continue().catch(()=>{});});
 const release=async()=>{holding=false;for(const route of held.splice(0))await route.continue().catch(()=>{});};
 const hold=()=>{holding=true;};
 await page.evaluate(()=>{
  const r=window.tourRuntime,V=r.rig.position.constructor,rec=window.rec={frames:[],sim:0,last:undefined,on:false,shownAt:undefined};
  // the panel that carries the loading state
  window.panelObject=()=>r.loadingCard?r.loadingCard.group:r.hud;
  window.snap=()=>{
   const o=window.panelObject();o.updateWorldMatrix(true,false);
   const centre=o.getWorldPosition(new V()),head=r.trackedHeadPosition(),forward=r.camera.getWorldDirection(new V()),to=centre.clone().sub(head),unit=r.rig.scale.x;
   const flat=forward.clone().setY(0),toFlat=to.clone().setY(0);
   return {visible:o.visible,loading:!!r.loading,unit,horizontal:Math.hypot(to.x,to.z)/unit,dy:to.y/unit,distance:to.length()/unit,angle:forward.angleTo(to)*180/Math.PI,
    yawError:flat.lengthSq()&&toFlat.lengthSq()?flat.angleTo(toFlat)*180/Math.PI:0,centre:centre.toArray(),head:head.toArray(),sim:rec.sim};
  };
  const frame=r.frame.bind(r);
  r.frame=(time,xrFrame)=>{const dt=rec.last===undefined?0:Math.min(.05,(time-rec.last)/1000);rec.last=time;rec.sim+=dt;frame(time,xrFrame);if(rec.on)rec.frames.push(window.snap());};
 });
 const waitSim=seconds=>page.evaluate(async seconds=>{const until=window.rec.sim+seconds;while(window.rec.sim<until)await window.xr.frames(1);},seconds);
 const snap=async(frames=2)=>page.evaluate(async frames=>{await window.xr.frames(frames);return window.snap();},frames);
 assert.equal(await page.evaluate(()=>window.tourRuntime.active?.id),'a');

 // 1. the jump: from its first frame the card is in front of the head, 1.5 m away, wherever it is
 await page.evaluate(()=>{window.rec.frames=[];window.rec.on=true;window.jump=window.tourRuntime.selectScene('b').catch(error=>({error:String(error)}));});
 await page.evaluate(async()=>{await window.xr.frames(6);});
 const early=await page.evaluate(()=>window.rec.frames.slice());
 assert.ok(early.length>=4,'frames were drawn while loading');
 const stillLoading=early.filter(frame=>frame.loading);
 assert.ok(stillLoading.length>=4,'the scene is still held back');
 stillLoading.forEach((frame,index)=>{
  assert.ok(frame.visible,`frame ${index}: the loading panel is shown`);
  near(frame.horizontal,1.5,.02,`frame ${index}: the card's distance from the head`);
  assert.ok(frame.angle<=31,`frame ${index}: the card is ${frame.angle}° from the way the visitor faces`);
 });
 report.first={frames:stillLoading.length,horizontal:stillLoading[0].horizontal,dy:stillLoading[0].dy,distance:stillLoading[0].distance,angle:stillLoading[0].angle};
 await page.screenshot({path:path.join(root,'loading-1-jump.png')});

 // 2. the card follows like the room anchor
 const slowAtStart=await page.evaluate(()=>window.tourRuntime.loadingCard?.slow?.visible);
 if(slowAtStart!==undefined)assert.equal(slowAtStart,false,'no slow-loading note at first');
 await page.evaluate(()=>{window.xr.orientation.setFromAxisAngle(new window.tourRuntime.rig.position.constructor(0,1,0),Math.PI/2);});
 await waitSim(.2);const turned1=await snap(1);
 assert.ok(turned1.yawError>60,`0.2 s after a 90° turn the card has not moved (${turned1.yawError}° off)`);
 await waitSim(1.6);const turned2=await snap(1);
 assert.ok(turned2.yawError<=5,`1.8 s after the turn the card is in front again (${turned2.yawError}° off)`);near(turned2.horizontal,1.5,.02,'distance after the turn');
 report.turn={at02:turned1.yawError,at18:turned2.yawError};
 // a small turn does nothing
 await page.evaluate(()=>{const o=window.xr.orientation,V=window.tourRuntime.rig.position.constructor;o.premultiply(o.clone().setFromAxisAngle(new V(0,1,0),20*Math.PI/180));});
 const before=await snap();await waitSim(2);const after=await snap(1);
 near(Math.hypot(after.centre[0]-before.centre[0],after.centre[2]-before.centre[2]),0,.001,'a 20° turn moves the card');
 assert.ok(after.yawError>10&&after.yawError<=31,`after the small turn the card is ${after.yawError}° off to the side`);
 // a step of a metre and the card is back at 1.5 m
 await page.evaluate(()=>{window.xr.head.x+=1;});
 await waitSim(1.5);const stepped=await snap(1);near(stepped.horizontal,1.5,.02,'1.5 s after a metre step');report.step=stepped.horizontal;
 // a lowered head lowers the card (the drop below the eyes is kept)
 await page.evaluate(()=>{window.xr.head.y-=.5;});
 await waitSim(2);const lowered=await snap(1);
 near(lowered.dy,before.dy,.02,'the card is as far below the eyes after the head is lowered');report.lowered={dy:lowered.dy,wasDy:before.dy};
 near(lowered.head[1]+lowered.dy,lowered.centre[1],.001,'consistency');

 // 3. the phase changes in place: same meshes, same geometry count, no new picture request
 const covered=covers.length,shape=await page.evaluate(async()=>{
  const r=window.tourRuntime,object=window.panelObject();for(let wait=0;wait<200&&object.children.some(child=>child.userData.imageState==='loading'||child.userData.imageState==='idle');wait++)await window.xr.frames(2);r.setLoading({...r.loading,completed:1});/* the bar's fill is first drawn once there is some progress */await window.xr.frames(6);const children=object.children.slice(),geometries=r.renderer.info.memory.geometries,state=r.loading;
  window.sameness={children,geometries};
  for(let index=0;index<10;index++){r.setLoading({...state,phase:`Phase ${index}`,completed:index,total:10});await window.xr.frames(1);}
  await window.xr.frames(3);
  return {same:object.children.length===children.length&&object.children.every((child,index)=>child===children[index]),geometries:{before:geometries,after:r.renderer.info.memory.geometries}};
 });
 if(await page.evaluate(()=>!!window.tourRuntime.loadingCard)){
  assert.ok(shape.same,'the card keeps its meshes through ten phase changes');
  assert.equal(shape.geometries.after,shape.geometries.before,'no geometry is created or lost');
  assert.equal(covers.length,covered,'the cover picture is not asked for again');
 }
 report.updates={...shape,coverRequests:covers.length};
 // the slow-loading note arrives once the card has been up for ten seconds
 const slow=await page.evaluate(async()=>{const r=window.tourRuntime;if(!r.loadingCard)return undefined;const shown=r.loadingCard.shownAt;while(performance.now()-shown<10300)await window.xr.frames(5);await window.xr.frames(3);return r.loadingCard.slow.visible;});
 if(slow!==undefined)assert.equal(slow,true,'the slow-loading note is shown after ten seconds');
 // the card as drawn: each surface's canvas laid where the mesh is, on a plain ground (the headset's own frames are not readable after the first)
 const flat=await page.evaluate(()=>{
  const card=window.tourRuntime.loadingCard;if(!card)return null;
  const ppm=900,W=Math.round(1.04*ppm),H=Math.round(.48*ppm),canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;const ctx=canvas.getContext('2d');
  ctx.fillStyle='#37424b';ctx.fillRect(0,0,W,H);
  for(const mesh of card.group.children.filter(child=>child.visible).sort((x,y)=>x.renderOrder-y.renderOrder)){
   const image=mesh.material.map?.image;if(!image)continue;
   const w=mesh.geometry.parameters.width*ppm*mesh.scale.x,h=mesh.geometry.parameters.height*ppm;
   const centre=mesh.geometry.boundingBox?null:null,x=W/2+mesh.position.x*ppm,y=H/2-mesh.position.y*ppm;
   ctx.drawImage(image,x-(mesh.scale.x===1?w/2:0),y-h/2,w,h);
  }
  return canvas.toDataURL('image/png');
 });
 if(flat)await fs.writeFile(path.join(root,'loading-card-flat.png'),Buffer.from(flat.split(',')[1],'base64'));
 await page.screenshot({path:path.join(root,'loading-2-held.png')});

 // 4. the scene arrives: the card is gone and the wrist dock is back
 await release();await page.evaluate(()=>window.jump);
 await page.waitForFunction(()=>!window.tourRuntime.loading,undefined,{timeout:60000});await page.evaluate(()=>window.xr.frames(6));
 const done=await page.evaluate(()=>{const r=window.tourRuntime;return {panelVisible:window.panelObject().visible,hud:r.hud.visible,loading:!!r.loading};});
 assert.equal(done.loading,false);assert.equal(done.panelVisible,false,'the loading panel is gone once the scene is ready');report.done=done;

 // 5. a scene with its own VR scale: the card is the same size to the visitor before and after
 hold();await page.evaluate(()=>{window.rec.frames=[];window.jump=window.tourRuntime.selectScene('c').catch(error=>({error:String(error)}));});
 await page.evaluate(()=>window.xr.frames(6));
 const sizes=[];
 sizes.push(await page.evaluate(()=>{const r=window.tourRuntime;if(!r.loadingCard)return undefined;r.overlay.updateMatrixWorld(true);const back=r.loadingCard.group.children.find(child=>child.geometry?.parameters?.width>1);return back.getWorldScale(back.position.clone()).x*back.geometry.parameters.width/r.rig.scale.x;}));
 await release();await page.evaluate(()=>window.jump);await page.waitForFunction(()=>!window.tourRuntime.loading,undefined,{timeout:60000});await page.evaluate(()=>window.xr.frames(6));
 const unit=await page.evaluate(()=>window.tourRuntime.rig.scale.x);
 report.scale={unit,apparentWidth:sizes[0]};
 if(sizes[0]!==undefined)near(sizes[0],1.04,.01,'the card\u2019s width in the visitor\u2019s own metres');
 // every frame of the jump had the card at 1.5 m
 const frames=await page.evaluate(()=>window.rec.frames.filter(frame=>frame.loading));
 assert.ok(frames.length>=4);frames.forEach((frame,index)=>near(frame.horizontal,1.5,.02,`jump 2, frame ${index}: distance`));

 await fs.writeFile(path.join(root,'report.json'),JSON.stringify(report,null,1));
 console.log(JSON.stringify(report));console.log('XR loading card check passed:',root);
}finally{await viewer.close();}