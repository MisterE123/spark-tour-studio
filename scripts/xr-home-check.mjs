// The VR home (specs/vr-home, plan T1) in the exported viewer, with an emulated headset:
// Enter VR on the welcome screen (offered only where immersive VR is supported, a refused
// session shown there, the button busy while the request is out), then a session that starts
// at the welcome screen: no scene, the gradient shell, the title panel with Enter tour and
// Exit VR 1.6 m ahead and 0.225 m below the eyes, a draw-call budget, aiming and choosing
// with a controller, sticks that turn but do not move, Exit VR ending the session on the
// welcome screen, Enter tour entering the tour, and a session started inside a scene that
// shows neither shell nor panel.
//
// Run `npx vite build` first. SPARK_TEST_BROWSER_CHANNEL selects the browser. Pictures and a
// report are written under test-output.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {tourScene,writeTour,openViewer,startHeadset,checkFolder,arena,writeCollider,identity} from './voxel-runtime-harness.mjs';
import {writePictures,POINTS,isRed,isBlue,isWhite} from './stereo-test-picture.mjs';

// XR_HOME_ONLY=blockers runs only the issue #29 section (function declarations are hoisted).
if(process.env.XR_HOME_ONLY==='blockers'){await releaseBlockers();process.exit(0);}
if(process.env.XR_HOME_ONLY==='stereo'){await stereoCards();await stereoRetry();process.exit(0);}
const root=await checkFolder('XR home'),scene=tourScene('start','Start',{modes:['jumps']});
await writeTour(root,[scene],project=>{
 project.title='Saltmarsh Light';
 project.description='A walk around the lighthouse station, from the causeway to the lamp room, past the keeper\u2019s cottage and the boat shed, with a long description that needs a second line and then runs on past it.';
 project.branding={name:'Example Heritage Trust'};
});
const near=(actual,expected,tolerance,label)=>assert.ok(Math.abs(actual-expected)<=tolerance,`${label}: ${actual} should be within ${tolerance} of ${expected}`);
/** Before any page script: what `navigator.xr` answers, and what a session request does. */
const fakeXR=(supported,refuse=false)=>`(()=>{const xr=new EventTarget();xr.isSessionSupported=async()=>${supported};xr.requestSession=async()=>{${refuse?"throw Object.assign(new Error('The request was refused.'),{name:'SecurityError'})":"throw new Error('unused')"};};Object.defineProperty(navigator,'xr',{configurable:true,value:xr});})();`;

const viewer=await openViewer(root,{xr:true,enter:false}),{page}=viewer,report={};
const shot=(name)=>page.screenshot({path:path.join(root,name+'.png')});
const settle=(ms=400)=>new Promise(resolve=>setTimeout(resolve,ms));
const enterTourReady=()=>page.waitForFunction(()=>!!window.tourRuntime&&[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Enter tour'&&!b.disabled));
async function reload(script){if(script)await page.addInitScript(script);await page.reload();await enterTourReady();}
const vrButton=()=>page.getByRole('button',{name:/^(Enter VR|Starting VR…)$/});
const aimAt=(label)=>page.evaluate(async label=>{
 const r=window.tourRuntime,mesh=r.xrHome.group.children.find(child=>child.userData.label===label);
 r.overlay.updateMatrixWorld(true);
 const V=r.rig.position.constructor,target=mesh.getWorldPosition(new V()),head=r.trackedHeadPosition();
 const origin=[head.x+.25,head.y-.35,head.z-.15],direction=[target.x-origin[0],target.y-origin[1],target.z-origin[2]];
 xr.point(1,origin,direction);await xr.frames(3);
 return {hovered:r.hovered===mesh,tint:mesh.material.color.getHexString(),onlyOneTinted:r.xrHome.group.children.filter(c=>c.userData.action&&c.material.color.getHexString()!=='ffffff').length};
},label);
const press=()=>page.evaluate(async()=>{xr.trigger(1,true);await xr.frames(2);xr.trigger(1,false);await xr.frames(3);});
/** Both halves of the headset's framebuffer as a PNG file, for the record: read straight after the next draw, while it still holds it. */
async function eyes(name,target=page,folder=root){
 const data=await target.evaluate(async()=>{
  const r=window.tourRuntime,gl=r.renderer.backend?.gl;
  if(!gl)return null;
  const draw=r.renderer.render.bind(r.renderer);
  const grabbed=new Promise(resolve=>{
   r.renderer.render=(...args)=>{
    const out=draw(...args);r.renderer.render=draw;
    const layer=r.renderer.xr.getSession().renderState.baseLayer;
    const w=layer.framebufferWidth,h=layer.framebufferHeight,pixels=new Uint8Array(w*h*4);
    gl.bindFramebuffer(gl.FRAMEBUFFER,layer.framebuffer);gl.readBuffer(gl.COLOR_ATTACHMENT0);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    resolve({w,h,pixels});return out;
   };
  });
  const {w,h,pixels}=await grabbed;
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;const ctx=canvas.getContext('2d'),image=ctx.createImageData(w,h);
  for(let y=0;y<h;y++)image.data.set(pixels.subarray((h-1-y)*w*4,(h-y)*w*4),y*w*4);
  ctx.putImageData(image,0,0);return canvas.toDataURL('image/png');
 });
 if(!data)return false;
 await fs.writeFile(path.join(folder,name+'.png'),Buffer.from(data.split(',')[1],'base64'));return true;
}
const homeState=()=>page.evaluate(async()=>{
 await xr.frames(4);
 const r=window.tourRuntime,V=r.rig.position.constructor,panel=r.xrHome.group,head=r.trackedHeadPosition(),p=panel.getWorldPosition(new V());
 const countDrawn=root=>{let meshes=0,materials=0;root.traverseVisible(obj=>{
  if(!obj.isMesh)return;
  const mats=Array.isArray(obj.material)?obj.material:[obj.material];
  const drawn=mats.filter(m=>m&&m.visible!==false);
  if(!drawn.length)return;
  meshes++;materials+=drawn.length;
 });return {meshes,materials};};
 const panelCost=countDrawn(panel),shellCost=countDrawn(r.xrShell.group);
 return {active:r.active,presenting:r.renderer.xr.isPresenting,atHome:r.atXRHome,grid:r.scene.getObjectByName('empty-grid').visible,shell:r.xrShell.group.visible,
  shellOrder:r.xrShell.group.renderOrder,shellChildren:r.xrShell.group.children.map(c=>({order:c.renderOrder,depthTest:c.material.depthTest})),
  panelVisible:panel.visible,labels:panel.children.filter(c=>c.userData.action).map(c=>c.userData.label),
  horizontal:Math.hypot(p.x-head.x,p.z-head.z),drop:head.y-p.y,distance:p.distanceTo(head),facing:Math.hypot(...panel.getWorldDirection(new V()).toArray().slice(0,3))>0,
  panelMeshes:panelCost.meshes,panelMaterials:panelCost.materials,shellMeshes:shellCost.meshes,shellMaterials:shellCost.materials,calls:r.renderer.info.render.calls,meshes:panel.children.length,sample:!!panel.getObjectByName('xr-home-legibility-sample'),
  dock:r.wristDock.visible,hud:r.hud.visible,loading:r.loading,titleScreen:!!document.querySelector('.title-screen'),rig:r.rig.position.toArray(),yaw:r.rig.rotation.y,project:!!r.project};
});
try{
 // --- Enter VR on the welcome screen ---
 await reload(fakeXR(false));await settle();
 assert.equal(await vrButton().count(),0,'no Enter VR where immersive VR is not supported');
 await shot('welcome-no-vr');
 await reload(fakeXR(true,true));
 await vrButton().waitFor();
 assert.equal(await page.getByRole('button',{name:'Enter VR',exact:true}).getAttribute('title'),'Open this tour in your headset');
 await shot('welcome-enter-vr');

 // a session that is refused: the existing sentence and Retry VR, on the title screen
 await page.getByRole('button',{name:'Enter VR',exact:true}).click();
 await page.getByRole('alert').waitFor();
 const refused=await page.evaluate(()=>({alert:document.querySelector('[role=alert]').textContent,titleScreen:!!document.querySelector('.title-screen'),buttons:[...document.querySelectorAll('[role=alert] button')].map(b=>b.getAttribute('aria-label')||b.textContent.trim())}));
 assert.match(refused.alert,/The browser couldn\u2019t start VR\. Try again or continue the tour in your browser\./);
 assert.equal(refused.titleScreen,true);assert.deepEqual(refused.buttons,['Retry VR','Dismiss VR message']);
 assert.equal(await page.getByRole('button',{name:'Enter VR',exact:true}).isEnabled(),true,'the button is usable again once the request failed');
 await shot('welcome-vr-refused');report.refused=refused;
 await page.getByRole('button',{name:'Dismiss VR message'}).click();
 await settle(200);assert.equal(await page.getByRole('alert').count(),0,'the message is dismissed');

 // pressing Enter VR calls the runtime's enterXR once, and the button reads "Starting VR…" until it answers
 await reload(fakeXR(true));
 await page.evaluate(()=>{window.enterCalls=0;window.tourRuntime.enterXR=()=>{window.enterCalls++;return new Promise(resolve=>{window.answerEnter=()=>resolve(false);});};});
 await page.getByRole('button',{name:'Enter VR',exact:true}).click();
 await page.getByRole('button',{name:'Starting VR…',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>window.enterCalls),1,'enterXR called once');
 assert.equal(await page.getByRole('button',{name:'Starting VR…',exact:true}).isDisabled(),true);
 await shot('welcome-starting-vr');
 await page.evaluate(()=>window.answerEnter());
 await page.getByRole('button',{name:'Enter VR',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>window.enterCalls),1);

 // --- A session that starts at the welcome screen ---
 await startHeadset(page,[0,1.6,0]);
 const home=await homeState();report.home=home;
 assert.equal(home.active,null,'no scene');assert.equal(home.presenting,true);assert.equal(home.atHome,true);assert.equal(home.project,true,'the tour is known without loading a scene');
 assert.equal(home.grid,false,'the empty grid is hidden');assert.equal(home.shell,true,'the shell is shown');
 assert.ok(home.shellOrder<0&&home.shellChildren.every(c=>c.order<0&&c.depthTest===false),'the shell draws before every panel, ignoring depth');
 assert.equal(home.panelVisible,true);assert.deepEqual(home.labels.sort(),['Enter tour','Exit VR','Start']);
 near(home.horizontal,1.6,.01,'the panel is 1.6 m ahead of the head');near(home.drop,.225,.01,'the panel\u2019s centre is 0.225 m below the eyes');
 assert.equal(home.sample,true,'the legibility sample is there with ?diagnostics');
 // The panel's and the shell's own cost, not the renderer's last-frame total, which varies by backend.
 assert.ok(home.panelMeshes<=16,'drawn meshes at home (the panel\'s own cost, not the renderer\'s last-frame total): '+home.panelMeshes);
 assert.ok(home.panelMaterials<=16,'drawn materials at home (the panel\'s own cost): '+home.panelMaterials);
 assert.equal(home.shellMeshes,2,'the shell is the gradient and the floor (the shell\'s own meshes)');
 assert.equal(home.shellMaterials,2,'the shell is the gradient and the floor (the shell\'s own materials)');
 assert.equal(home.dock,false,'no wrist dock at home');assert.equal(home.hud,false);assert.equal(home.loading,null);assert.equal(home.titleScreen,true);
 report.eyesHome=await eyes('vr-home-eyes');

 // the controller on empty space does nothing; aimed at a button it tints that button alone
 const emptyBefore=await page.evaluate(async()=>{const r=window.tourRuntime;xr.point(1,[.3,1.3,-.2],[1,0,0]);await xr.frames(3);xr.trigger(1,true);await xr.frames(3);const during={teleport:!!r.teleportController,hovered:!!r.hovered};xr.trigger(1,false);await xr.frames(3);return {...during,loading:r.loading,rig:r.rig.position.toArray(),started:!document.querySelector('.title-screen')===true};});
 assert.equal(emptyBefore.teleport,false,'no teleport at home');assert.equal(emptyBefore.hovered,false);assert.equal(emptyBefore.loading,null);assert.equal(emptyBefore.started,false);
 const hover=await aimAt('Enter tour');
 assert.equal(hover.hovered,true);assert.notEqual(hover.tint,'ffffff','the aimed button is tinted');assert.equal(hover.onlyOneTinted,1);
 await page.evaluate(async()=>{xr.point(1,[0,-50,0],[0,-1,0]);await xr.frames(3);});

 // sticks: the right stick turns, no stick moves the visitor
 const sticks=await page.evaluate(async()=>{
  const r=window.tourRuntime,before={rig:r.rig.position.toArray(),yaw:r.rig.rotation.y};
  xr.stick(0,0,-1);xr.stick(1,0,-1);await xr.frames(12);xr.stick(0,0,0);xr.stick(1,0,0);await xr.frames(4);
  const moved=r.rig.position.toArray().map((v,i)=>Math.abs(v-before.rig[i]));
  xr.stick(1,1,0);await xr.frames(6);xr.stick(1,0,0);await xr.frames(4);
  return {moved,turned:r.rig.rotation.y-before.yaw,atHome:r.atXRHome};
 });
 report.sticks=sticks;
 assert.ok(sticks.moved.every(v=>v<1e-6),'forward and back sticks do not move the visitor at home: '+sticks.moved);
 near(Math.abs(sticks.turned),Math.PI/6,.01,'the turning stick turns by one snap step');
 assert.equal(sticks.atHome,true);

 // Exit VR ends the session and the page shows the title screen
 await aimAt('Exit VR');await press();
 await page.waitForFunction(()=>!window.tourRuntime.renderer.xr.isPresenting);
 const exited=await page.evaluate(()=>({presenting:window.tourRuntime.renderer.xr.isPresenting,titleScreen:!!document.querySelector('.title-screen'),issue:window.tourRuntime.xrSessionIssue,active:window.tourRuntime.active,atHome:window.tourRuntime.atXRHome}));
 assert.deepEqual(exited,{presenting:false,titleScreen:true,issue:null,active:null,atHome:false});report.exited=exited;
 await shot('welcome-after-exit');

 // Enter tour: the start scene loads and the page is in the tour
 await reload(fakeXR(true));
 await startHeadset(page,[0,1.6,0]);
 await homeState();
 await aimAt('Enter tour');
 await page.evaluate(async()=>{xr.trigger(1,true);await xr.frames(2);xr.trigger(1,false);});
 await page.waitForFunction(()=>window.tourRuntime.loading||window.tourRuntime.ready,undefined,{timeout:60000});
 report.loadingSet=await page.evaluate(()=>({loading:!!window.tourRuntime.loading,scene:window.tourRuntime.loading?.sceneId}));
 await page.waitForFunction(()=>window.tourRuntime.ready&&!window.tourRuntime.loading,undefined,{timeout:180000});
 const entered=await page.evaluate(async()=>{await xr.frames(4);const r=window.tourRuntime;return {scene:r.active?.id,titleScreen:!!document.querySelector('.title-screen'),atHome:r.atXRHome,shell:r.xrShell.group.visible,panel:r.xrHome.group.visible,presenting:r.renderer.xr.isPresenting,viewerTools:!!document.querySelector('.viewer-tools,.viewer-navigation-dock')};});
 assert.equal(entered.scene,'start');assert.equal(entered.titleScreen,false,'the title screen is gone from the page');assert.equal(entered.atHome,false);assert.equal(entered.shell,false);assert.equal(entered.panel,false);assert.equal(entered.presenting,true);
 report.entered=entered;

 // --- A session started inside a scene lands in that scene: no shell, no home panel ---
 await reload(fakeXR(true));
 await page.getByRole('button',{name:'Enter tour',exact:true}).click();
 await page.waitForFunction(()=>window.tourRuntime.ready&&!window.tourRuntime.loading,undefined,{timeout:180000});
 await startHeadset(page,[0,1.6,0]);
 const inScene=await homeState();report.inScene=inScene;
 assert.equal(inScene.active?.id,'start');assert.equal(inScene.atHome,false);assert.equal(inScene.shell,false);assert.equal(inScene.panelVisible,false);assert.equal(inScene.presenting,true);
 assert.deepEqual(viewer.errors,[],'no page errors');
 await fs.writeFile(path.join(root,'report.json'),JSON.stringify(report,null,2));
 console.log('XR home check passed: Enter VR offered, refused and busy states, session at the welcome screen (no scene, shell, panel 1.6 m ahead and 0.225 m below, '+home.panelMeshes+' panel meshes, '+home.shellMeshes+' shell meshes), controller aim and tint, no teleport, sticks turn but do not move, Exit VR, Enter tour, session inside a scene without shell or panel.',root);
}catch(error){await fs.writeFile(path.join(root,'report.json'),JSON.stringify({report,errors:viewer.errors,error:String(error?.stack||error)},null,2)).catch(()=>{});await shot('failure').catch(()=>{});throw error;}
finally{await viewer.close();}

// ---------------------------------------------------------------------------------------
// The waiting place and the loading card (plan T3 and T3b; this is T3's xr-loading-check.mjs, taken in).
// A jump to a scene that is slow to load shows the shell and the card 1.5 m ahead of the head from the
// first frame, however far the visitor has been moved; the card follows the head the way the room anchor
// does (turn after 0.3 s, no reaction to a small turn, a step brings it back to 1.5 m, a lowered head lowers it),
// keeps its size in the visitor's own units and changes in place when the phase changes; Cancel goes to the home;
// when the scene is ready the card and the shell are gone. The panel measured is the card where there is one
// (`loadingCard`), and the old wrist panel (`hud`) where there is not, so the check fails on code from before the card.
async function waitingPlaceAndLoadingCard(){
 const root=await checkFolder('XR waiting place');
 const a=tourScene('a','Alpha',{modes:['jumps']}),b=tourScene('b','Beta',{modes:['jumps'],position:[30,1.7,3],rotation:[0,Math.PI,0]}),c=tourScene('c','Gamma',{modes:['jumps'],position:[-30,1.7,3]});
 c.vrScale=2;
  // plan T4: a scene whose source answers 404, and one the viewer cannot show at all
  const gone=tourScene('gone','Missing Light',{modes:['jumps']}),old=tourScene('old','Old Harbour',{modes:['jumps']});gone.source='scan/missing/lod-meta.json';old.source='legacy.rad';
 await writeTour(root,[a,b,c,gone,old],project=>{project.title='Saltmarsh Light';project.cover='scan/cover.png';});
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

  // The waiting place (plan T3b): the shell and the card and nothing else. From the head, a ray in any direction hits the card or the shell.
  const waiting=await page.evaluate(()=>{
   const r=window.tourRuntime,V=r.rig.position.constructor,R=r.ray.constructor,ray=new R();r.overlay.updateMatrixWorld(true);
   const head=r.trackedHeadPosition(),shell=r.xrShell,card=r.loadingCard;let hitCard=0,hitShell=0,misses=0;
   for(let i=0;i<400;i++){
    const y=1-2*(i+.5)/400,radius=Math.sqrt(1-y*y),angle=i*2.399963,direction=new V(Math.cos(angle)*radius,y,Math.sin(angle)*radius);ray.set(head,direction);
    const onCard=card.group.visible&&ray.intersectObjects(card.group.children,false).some(hit=>hit.object.visible);
    const onShell=shell.group.visible&&ray.intersectObject(shell.group,true).length>0;
    if(onCard)hitCard++;else if(onShell)hitShell++;else misses++;
   }
   return {shell:shell.group.visible,card:card.group.visible,hitCard,hitShell,misses,atHome:r.atXRHome};
  });
  assert.equal(waiting.shell,true,'the shell is shown while the scene loads');assert.equal(waiting.misses,0,'every ray from the head hits the card or the shell');assert.ok(waiting.hitCard>0&&waiting.hitShell>0);report.waiting=waiting;
 
  // What is drawn beside the card, in each eye: the gradient and not the arriving scene. The pixels are read from the
  // headset's framebuffer straight after a draw (it is only readable for a short while after a session starts, so this
  // is measured now, in the first frames of the load) and compared with the shell's two colours.
  const eyes=await page.evaluate(async()=>{
   const r=window.tourRuntime,gl=r.renderer.backend?.gl;if(!gl)return null;
   const draw=r.renderer.render.bind(r.renderer);
   const grabbed=new Promise(resolve=>{r.renderer.render=(...args)=>{
    const out=draw(...args);r.renderer.render=draw;
    const layer=r.renderer.xr.getSession().renderState.baseLayer,w=layer.framebufferWidth,h=layer.framebufferHeight,pixels=new Uint8Array(w*h*4);
    gl.bindFramebuffer(gl.FRAMEBUFFER,layer.framebuffer);gl.readBuffer(gl.COLOR_ATTACHMENT0);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);gl.bindFramebuffer(gl.FRAMEBUFFER,null);resolve({w,h,pixels});return out;};});
   const {w,h,pixels}=await grabbed,at=(fx,fy)=>{const x=Math.min(w-1,Math.floor(fx*w)),y=Math.min(h-1,Math.floor((1-fy)*h)),i=(y*w+x)*4;return [...pixels.slice(i,i+3)];};
   // each eye is half the width; sample well to the side of the card (which is 38 deg wide in the middle) and above its height
   return {w,h,samples:{leftEye:[at(.06,.3),at(.06,.7),at(.44,.15)],rightEye:[at(.56,.15),at(.94,.3),at(.94,.7)]}};
  });
  report.eyes=eyes;
  // The pixels are recorded, not asserted: the emulated headset's framebuffer read-back differs between platforms (Windows/Edge returns the
  // gradient's #22323d / #0b151d here; Linux/Chrome software rendering returned 2,3,3), as it already did in T1. What shows that the shell and not
  // the arriving scene is what is drawn is independent of read-back: the shell is in the overlay, which is drawn after the scene (content), over
  // its depth (the overlay is added to the scene only for its own pass, by withOverlay), and it encloses the head and the card.
  const drawn=await page.evaluate(()=>{
   const r=window.tourRuntime,shell=r.xrShell,V=r.rig.position.constructor,head=r.trackedHeadPosition(),materials=[shell.sphere.material,shell.disc.material];
   const ancestors=object=>{const chain=[];for(let node=object;node;node=node.parent)chain.push(node);return chain;};
   const sphereCentre=shell.sphere.getWorldPosition(new V()),radius=10*shell.sphere.scale.x,card=r.loadingCard.group.getWorldPosition(new V());
   r.scene.updateMatrixWorld(true);
   return {inOverlay:ancestors(shell.group).includes(r.overlay),overlayInScene:ancestors(r.overlay).includes(r.scene),
    sceneMeshInOverlay:!!r.mesh&&ancestors(r.mesh).includes(r.overlay),sceneMeshInContent:!!r.mesh&&ancestors(r.mesh).includes(r.content),
    contentOrder:r.content.renderOrder,shellGroupOrder:shell.group.renderOrder,shellVisible:ancestors(shell.group).every(node=>node.visible),
    depthTest:materials.map(m=>m.depthTest),depthWrite:materials.map(m=>m.depthWrite),
    inside:sphereCentre.distanceTo(head)/shell.sphere.scale.x,cardInside:card.distanceTo(sphereCentre)<radius,radius,sphereSide:shell.sphere.material.side,
    cardOrder:r.loadingCard.group.renderOrder};
  });
  report.drawn=drawn;
  assert.equal(drawn.inOverlay,true,'the shell is in the overlay');
  assert.equal(drawn.sceneMeshInContent,true,'the arriving scene is in the content group, drawn before the overlay');assert.equal(drawn.sceneMeshInOverlay,false,'the arriving scene is not in the overlay');
  assert.equal(drawn.shellVisible,true);assert.deepEqual(drawn.depthTest,[false,false],'the shell ignores the scene\u2019s depth, so no splat can be in front of it');assert.deepEqual(drawn.depthWrite,[false,false]);
  assert.ok(drawn.shellGroupOrder<drawn.cardOrder&&drawn.shellGroupOrder<0,'the shell is drawn before the card, and before anything else in the overlay');
  assert.ok(drawn.inside<.05,'the shell is centred on the head');assert.equal(drawn.cardInside,true,'the card is inside the shell');assert.equal(drawn.sphereSide,1,'the shell is seen from inside (BackSide)');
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
   const r=window.tourRuntime,object=window.panelObject();
   const owned=root=>{const geometries=[],materials=[];const seenG=new Set(),seenM=new Set();
    root.traverse(obj=>{
     if(obj.geometry&&!seenG.has(obj.geometry.uuid)){seenG.add(obj.geometry.uuid);geometries.push(obj.geometry.uuid);}
     const mats=Array.isArray(obj.material)?obj.material:obj.material?[obj.material]:[];
     for(const m of mats)if(m&&!seenM.has(m.uuid)){seenM.add(m.uuid);materials.push(m.uuid);}
    });return {geometries,materials};};
   for(let wait=0;wait<200&&object.children.some(child=>child.userData.imageState==='loading'||child.userData.imageState==='idle');wait++)await window.xr.frames(2);r.setLoading({...r.loading,completed:1});/* the bar's fill is first drawn once there is some progress */await window.xr.frames(6);const children=object.children.slice(),before=owned(object),state=r.loading;
   window.sameness={children,geometries:before.geometries,materials:before.materials};
   for(let index=0;index<10;index++){r.setLoading({...state,phase:`Phase ${index}`,completed:index,total:10});await window.xr.frames(1);}
   await window.xr.frames(3);
   const after=owned(object);
   return {same:object.children.length===children.length&&object.children.every((child,index)=>child===children[index]),geometries:{before:before.geometries,after:after.geometries},materials:{before:before.materials,after:after.materials}};
  });
  if(await page.evaluate(()=>!!window.tourRuntime.loadingCard)){
   assert.ok(shape.same,'the card keeps its meshes through ten phase changes');
   assert.deepEqual([...shape.geometries.after].sort(),[...shape.geometries.before].sort(),'no geometry is created or lost on the card');
   assert.deepEqual([...shape.materials.after].sort(),[...shape.materials.before].sort(),'no material is created or lost on the card');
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
  assert.equal(done.loading,false);assert.equal(done.panelVisible,false,'the loading panel is gone once the scene is ready');
  const arrived=await page.evaluate(()=>{const r=window.tourRuntime,head=r.content.worldToLocal(r.trackedHeadPosition());return {ready:r.ready,shell:r.xrShell.group.visible,card:r.loadingCard.shown,scene:r.active?.id,head:head.toArray()};});
  assert.equal(arrived.ready,true);assert.equal(arrived.shell,false,'the shell is gone with the card');assert.equal(arrived.card,false);near(arrived.head[0],30,.15,'the head is at the entry view (x)');near(arrived.head[2],3,.15,'the head is at the entry view (z)');report.done={...done,...arrived};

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


  // 6. Cancel with a controller of either hand: the visitor is at the home, the session goes on, the page shows its title screen
  const aimAtCard=(label,hand)=>page.evaluate(async({label,hand})=>{
   const r=window.tourRuntime,mesh=r.loadingCard.group.children.find(child=>child.userData.label===label);r.overlay.updateMatrixWorld(true);
   const V=r.rig.position.constructor,target=mesh.getWorldPosition(new V()),head=r.trackedHeadPosition(),side=hand?.25:-.25;
   const origin=[head.x+side,head.y-.35,head.z-.15],direction=[target.x-origin[0],target.y-origin[1],target.z-origin[2]];
   window.xr.point(hand,origin,direction);await window.xr.frames(3);return {hovered:r.hovered===mesh};
  },{label,hand});
  const press=hand=>page.evaluate(async hand=>{window.xr.trigger(hand,true);await window.xr.frames(2);window.xr.trigger(hand,false);await window.xr.frames(4);},hand);
  const aimAtHome=(label,hand)=>page.evaluate(async({label,hand})=>{
   const r=window.tourRuntime,mesh=r.xrHome.group.children.find(child=>child.userData.label===label);r.overlay.updateMatrixWorld(true);
   const V=r.rig.position.constructor,target=mesh.getWorldPosition(new V()),head=r.trackedHeadPosition(),origin=[head.x+.25,head.y-.35,head.z-.15];
   window.xr.point(hand,origin,[target.x-origin[0],target.y-origin[1],target.z-origin[2]]);await window.xr.frames(3);
  },{label,hand});
  const atHome=()=>page.evaluate(async()=>{await window.xr.frames(6);const r=window.tourRuntime;return {active:r.active,loading:r.loading,presenting:r.renderer.xr.isPresenting,atHome:r.atXRHome,panel:r.xrHome.group.visible,shell:r.xrShell.group.visible,card:r.loadingCard.shown,titleScreen:!!document.querySelector('.title-screen')};});
  for(const hand of [1,0]){
   hold();
   if(hand===1)await page.evaluate(()=>{window.jump=window.tourRuntime.selectScene('b').catch(error=>({error:String(error)}));});
   else{await page.evaluate(()=>window.xr.point(1,[0,-50,0],[0,-1,0]));await aimAtHome('Enter tour',0);await press(0);}
   await page.waitForFunction(()=>window.tourRuntime.loading&&window.tourRuntime.loadingCard.group.visible,undefined,{timeout:30000});await page.evaluate(()=>window.xr.frames(4));
   const aimed=await aimAtCard('Cancel',hand);assert.equal(aimed.hovered,true,'hand '+hand+' points at Cancel');
   await page.screenshot({path:path.join(root,'cancel-hand'+hand+'-before.png')});
   await press(hand);
   const cancelled=await atHome();
   assert.deepEqual(cancelled,{active:null,loading:null,presenting:true,atHome:true,panel:true,shell:true,card:false,titleScreen:true},'after Cancel with hand '+hand);
   await release();await waitSim(2);const later=await atHome();assert.equal(later.active,null,'a scene that arrives after Cancel is not entered');assert.equal(later.panel,true);
   report['cancel'+hand]=cancelled;
  }
  // 7. A scene that fails to load in the headset (plan T4): the failure card in the loading card's place, no wrist menu, the shell kept.
  // Asserted by scene graph, state and rays, not by pixels.
  await page.evaluate(()=>{const r=window.tourRuntime;window.loadingLog=[];const set=r.setLoading.bind(r);r.setLoading=value=>{window.loadingLog.push(value?value.sceneId:null);return set(value);};
   window.restarts=0;const restart=r.loadingAttached.restart.bind(r.loadingAttached);r.loadingAttached.restart=()=>{window.restarts++;return restart();};});
  const failureState=()=>page.evaluate(async()=>{await window.xr.frames(8);const r=window.tourRuntime,card=r.loadingCard,V=r.rig.position.constructor,head=r.trackedHeadPosition(),centre=card.group.getWorldPosition(new V());
   card.group.updateWorldMatrix(true,true);
   return {shown:card.shown,visible:card.group.visible,menuOpen:r.menuOpen,hud:r.hud.visible,loading:!!r.loading,shell:r.xrShell.group.visible,
    labels:card.group.children.filter(child=>child.userData.action).map(child=>child.userData.label).sort(),failure:card.failure??null,
    horizontal:Math.hypot(centre.x-head.x,centre.z-head.z)/r.rig.scale.x,restarts:window.restarts,status:r.status,issue:r.renderIssue&&{unsupported:r.renderIssue.unsupported,message:r.renderIssue.message,sceneId:r.renderIssue.sceneId}};});
  const body404='Missing Light could not be loaded. Check your connection and try again.',title='This scene did not load';
  await page.evaluate(()=>{window.tourRuntime.setHomeVisible(false);window.restarts=0;window.jump=window.tourRuntime.selectScene('gone').catch(error=>({error:String(error)}));});
  await page.waitForFunction(()=>window.tourRuntime.renderIssue,undefined,{timeout:60000});
  const f1=await failureState();report.failure404=f1;
  assert.equal(f1.shown,true,'the failure card is shown');assert.deepEqual(f1.failure,{title,body:body404,unsupported:false});
  assert.deepEqual(f1.labels,['Back to home','Try again']);assert.equal(f1.menuOpen,false,'the wrist menu does not open');assert.equal(f1.hud,false);assert.equal(f1.shell,true,'the shell is kept');assert.equal(f1.loading,false);
  near(f1.horizontal,1.5,.02,'the failure card is where the loading card was');assert.equal(f1.restarts,1,'the card is not placed again for the failure (once, for the loading card)');
  assert.equal(f1.status,'Missing Light: '+f1.issue.message,'the 2D status line keeps the raw message');assert.equal(f1.issue.unsupported,false);
  await page.screenshot({path:path.join(root,'failure-404.png')});
  // Try again loads the same scene again
  await aimAtCard('Try again',1);await page.evaluate(()=>{window.loadingLog.length=0;});await press(1);
  assert.ok(await page.evaluate(()=>window.loadingLog.includes('gone')||!!window.tourRuntime.loading),'Try again sets loading again');
  await page.waitForFunction(()=>window.tourRuntime.renderIssue&&window.tourRuntime.loadingCard.failure,undefined,{timeout:60000});
  const f2=await failureState();assert.deepEqual(f2.labels,['Back to home','Try again'],'the same failure again');
  // Back to home shows the home
  await aimAtCard('Back to home',0);await press(0);
  const home404=await atHome();assert.deepEqual(home404,{active:null,loading:null,presenting:true,atHome:true,panel:true,shell:true,card:false,titleScreen:true},'Back to home after a failed load');
  // a scene the viewer cannot show: the other sentence and only Back to home
  await page.evaluate(()=>{window.tourRuntime.setHomeVisible(false);window.restarts=0;window.jump=window.tourRuntime.selectScene('old').catch(error=>({error:String(error)}));});
  await page.waitForFunction(()=>window.tourRuntime.renderIssue,undefined,{timeout:60000});
  const f3=await failureState();report.failureUnsupported=f3;
  assert.deepEqual(f3.failure,{title,body:'Old Harbour cannot be shown in this viewer.',unsupported:true});assert.deepEqual(f3.labels,['Back to home']);assert.equal(f3.menuOpen,false);assert.equal(f3.shell,true);near(f3.horizontal,1.5,.02,'the card is in front of the visitor');
  assert.equal(f3.issue.unsupported,true);assert.equal(f3.status,'Old Harbour: '+f3.issue.message);
  await aimAtCard('Back to home',1);await press(1);
  assert.deepEqual(await atHome(),{active:null,loading:null,presenting:true,atHome:true,panel:true,shell:true,card:false,titleScreen:true});
  assert.deepEqual(viewer.errors,[],'no page errors');
  await fs.writeFile(path.join(root,'report.json'),JSON.stringify(report,null,1));
  console.log(JSON.stringify(report));console.log('XR waiting place and loading card check passed:',root);
 }finally{await viewer.close();}
}
await waitingPlaceAndLoadingCard();

// ---------------------------------------------------------------------------------------
// The scene cards (plan T5, README section 5): a tour of seven scenes, two with thumbnails.
// Card counts and labels, the pager, a stick push on a card against one off the panel, card widths,
// image requests only for thumbnails, hover that moves cards without replacing them, choosing the fifth
// card, the room anchor (a turned head does not move the panel; grip and a step bring it back), the parts of
// the 2D title screen, and the floor without a ring. Asserted from the scene graph, materials, rays and state;
// the framebuffer is read only to keep a picture.
async function sceneCards(){
 const root=await checkFolder('XR home cards');
 const ids=['a','b','c','d','e','f','g'],scenes=ids.map((id,i)=>tourScene(id,'Scene '+id.toUpperCase(),{modes:['jumps']}));
 await writeTour(root,scenes,project=>{
  project.title='Saltmarsh Light';project.description='A walk around the lighthouse station.';
  project.branding={name:'Example Heritage Trust',footer:'Photographs by the Trust\nsecond line'};
  project.cover='scan/cover.png';
 });
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
 for(const name of ['cover.png','one.png','two.png'])await fs.writeFile(path.join(root,'scan',name),png);
 const project=JSON.parse(await fs.readFile(path.join(root,'config/tour.json'),'utf8'));
 project.scenes[1].thumbnail='scan/one.png';project.scenes[1].thumbnailMode='custom';project.scenes[2].thumbnail='scan/two.png';project.scenes[2].thumbnailMode='custom';
 await fs.writeFile(path.join(root,'config/tour.json'),JSON.stringify(project));
 const near=(actual,expected,tolerance,label)=>assert.ok(Math.abs(actual-expected)<=tolerance,`${label}: ${actual} should be within ${tolerance} of ${expected}`);
 const viewer=await openViewer(root,{xr:true,enter:false}),{page}=viewer,report={};
 const images=[];page.on('request',request=>{if(/\.png(\?|$)/.test(request.url()))images.push(request.url().split('/').pop());});
 const shot=name=>page.screenshot({path:path.join(root,name+'.png')});
 try{
  await page.waitForFunction(()=>!!window.tourRuntime&&[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Enter tour'&&!b.disabled));
  await startHeadset(page,[0,1.6,0]);
  const settle=n=>page.evaluate(n=>window.xr.frames(n),n);
  await settle(20);
  const labels=()=>page.evaluate(()=>window.tourRuntime.xrHome.group.children.filter(c=>c.userData.action).map(c=>c.userData.label).sort());
  const aim=label=>page.evaluate(async label=>{
   const r=window.tourRuntime,mesh=r.xrHome.group.children.find(child=>child.userData.label===label);
   r.overlay.updateMatrixWorld(true);
   const V=r.rig.position.constructor,target=mesh.getWorldPosition(new V()),head=r.trackedHeadPosition();
   const origin=[head.x+.25,head.y-.35,head.z-.15],direction=[target.x-origin[0],target.y-origin[1],target.z-origin[2]];
   window.xr.point(1,origin,direction);await window.xr.frames(3);
   return r.hovered===mesh;
  },label);
  const away=()=>page.evaluate(async()=>{window.xr.point(1,[0,-50,0],[0,-1,0]);await window.xr.frames(3);});
  const press=()=>page.evaluate(async()=>{window.xr.trigger(1,true);await window.xr.frames(2);window.xr.trigger(1,false);await window.xr.frames(3);});

  // page one: six cards, the pager, "1 / 2", the heading
  assert.deepEqual(await labels(),['Enter tour','Exit VR','Next page','Scene A','Scene B','Scene C','Scene D','Scene E','Scene F'].sort(),'six cards, a pager with only Next, Enter tour and Exit VR');
  const geometry=await page.evaluate(()=>{
   const r=window.tourRuntime,V=r.rig.position.constructor,cards=r.xrHome.group.children.filter(c=>c.userData.card);
   r.overlay.updateMatrixWorld(true);
   let panelMeshes=0,panelMaterials=0;
   r.xrHome.group.traverseVisible(obj=>{
    if(!obj.isMesh)return;
    const mats=Array.isArray(obj.material)?obj.material:[obj.material];
    const drawn=mats.filter(m=>m&&m.visible!==false);
    if(!drawn.length)return;
    panelMeshes++;panelMaterials+=drawn.length;
   });
   return {unit:r.xrUnit,cards:cards.map(c=>{const p=c.getWorldPosition(new V()),s=c.getWorldScale(new V());return {id:c.userData.sceneId,width:c.geometry.parameters.width*s.x,height:c.geometry.parameters.height*s.y,local:c.position.toArray(),world:p.toArray()};}),
    model:{page:r.xrHome.model.page,pages:r.xrHome.model.pageCount,height:r.xrHome.model.height},shown:r.xrHome.shown,meshes:r.xrHome.group.children.length,panelMeshes,panelMaterials,calls:r.renderer.info.render.calls};
  });
  report.geometry=geometry;
  assert.equal(geometry.cards.length,6);assert.ok(geometry.cards.every(c=>Math.abs(c.width-.385)<.001),'each card mesh is 0.385 m wide: '+geometry.cards.map(c=>c.width));
  for(let i=0;i<geometry.cards.length;i++)for(let j=i+1;j<geometry.cards.length;j++){
   const a=geometry.cards[i].local,b=geometry.cards[j].local,w=.385,h=.29;
   assert.ok(Math.abs(a[0]-b[0])>=w-1e-4||Math.abs(a[1]-b[1])>=h-1e-4,`cards ${i} and ${j} overlap`);
  }
  assert.equal(geometry.model.pages,2);assert.ok(geometry.model.height>1.15&&geometry.model.height<1.35,'two rows and a header that fits a one-line description (exact heights are in tests/xr-home.test.mjs): '+geometry.model.height);
  assert.deepEqual((({descriptionLines,descriptionSize,descriptionWidth,descriptionScrolls,descriptionScroll,descriptionVisible,...rest})=>rest)(geometry.shown),{brand:'Example Heritage Trust',title:'Saltmarsh Light',description:'A walk around the lighthouse station.',footer:'Photographs by the Trust',studio:true,heading:{left:'Choose a scene',right:'7 scenes'},pager:'1 / 2'},'brand, title, description, heading, pager and credit are on the panel');
  // The panel's own cost: meshes drawn in the home group (one mesh per card, plus the glass, description, Enter tour, Exit VR and the pager). A real upper bound, not the renderer's last-frame total, which varies by backend.
  assert.ok(geometry.panelMeshes<=16,'drawn meshes with a full page (the panel\'s own cost, not the renderer\'s last-frame total): '+geometry.panelMeshes);
  assert.ok(geometry.panelMaterials<=16,'drawn materials with a full page (the panel\'s own cost): '+geometry.panelMaterials);
  console.log('full-page panel cost: '+geometry.panelMeshes+' meshes, '+geometry.panelMaterials+' materials (renderer last-frame calls, not asserted: '+geometry.calls+')');
  // only the two thumbnails (and the start scene's cover: its own preview is absent) are requested
  assert.deepEqual([...new Set(images)].sort(),['cover.png','one.png','two.png'],'image requests: thumbnails of the shown scenes, and the cover for the starting scene');
  report.eyesPage1=await eyes('vr-home-cards-page1',page,root);await shot('page-after-cards');

  // the floor has no ring: the disc's texture only ever fades outward
  const floor=await page.evaluate(()=>{
   const map=window.tourRuntime.xrShell.disc.material.map,canvas=map.image,ctx=canvas.getContext('2d'),size=canvas.width,c=size/2,alpha=[];
   for(let step=0;step<=40;step++){const x=Math.min(size-1,Math.round(c+(c-2)*step/40));alpha.push(ctx.getImageData(x,Math.round(c),1,1).data[3]);}
   return {alpha,ring:window.tourRuntime.xrShell.group.children.map(child=>child.name)};
  });
  report.floor=floor;
  for(let i=1;i<floor.alpha.length;i++)assert.ok(floor.alpha[i]<=floor.alpha[i-1]+1,`no ring on the floor: alpha rises from ${floor.alpha[i-1]} to ${floor.alpha[i]} at step ${i}`);

  // hover: the card under the ray comes 3 cm forward; nothing is replaced
  const identity=()=>page.evaluate(()=>window.tourRuntime.xrHome.group.children.map(c=>c.uuid).join());
  const before=await identity();
  for(const id of ['Scene A','Scene B','Scene C','Scene D','Scene E','Scene F']){
   assert.equal(await aim(id),true,id+' is hit');await settle(25);
   const state=await page.evaluate(()=>{const cards=window.tourRuntime.xrHome.group.children.filter(c=>c.userData.card);return cards.map(c=>({label:c.userData.label,z:c.position.z,scale:c.scale.x,hovered:window.tourRuntime.hovered===c}));});
   const hovered=state.filter(s=>s.hovered);assert.equal(hovered.length,1);assert.equal(hovered[0].label,id);
   near(hovered[0].z,.03,.0005,id+' comes 3 cm forward');near(hovered[0].scale,1.05,.002,id+' grows 5 %');
   assert.ok(state.filter(s=>!s.hovered).every(s=>Math.abs(s.z)<1e-4&&Math.abs(s.scale-1)<1e-3),'the others stay where they are');
   assert.equal(await identity(),before,'no mesh was replaced by hovering '+id);
  }
  await shot('hover-card');await away();await settle(25);

  // pager buttons
  assert.equal(await aim('Next page'),true);await press();await settle(3);
  assert.deepEqual(await labels(),['Enter tour','Exit VR','Previous page','Scene G'].sort(),'page two has the seventh scene and Previous');
  assert.equal(await page.evaluate(()=>window.tourRuntime.xrHome.shown.pager),'2 / 2');
  assert.equal(await aim('Previous page'),true);await press();await settle(3);
  assert.equal(await page.evaluate(()=>window.tourRuntime.xrHome.pageNumber),0);

  // a stick pushed with the ray on the cards pages and does not turn; off the panel it turns and does not page
  const stick=(hand,x)=>page.evaluate(async([hand,x])=>{window.xr.stick(hand,x,0);await window.xr.frames(8);window.xr.stick(hand,0,0);await window.xr.frames(4);},[hand,x]);
  const yaw=()=>page.evaluate(()=>window.tourRuntime.rig.rotation.y);
  const pageNow=()=>page.evaluate(()=>window.tourRuntime.xrHome.pageNumber);
  const yaw0=await yaw();
  assert.equal(await aim('Scene B'),true);await stick(1,1);
  assert.equal(await pageNow(),1,'a push to the right with the ray on a card turns the page');near(await yaw(),yaw0,1e-6,'and does not turn the view');
  assert.equal(await aim('Scene G'),true,'the one card of page two is under the ray');await stick(1,-1);assert.equal(await pageNow(),0,'a push to the left goes back');near(await yaw(),yaw0,1e-6,'still no turn');
  await away();await stick(1,1);
  assert.equal(await pageNow(),0,'the same push with the ray off the panel does not page');near(Math.abs(await yaw()-yaw0),Math.PI/6,.01,'it turns the view by 30 degrees');
  report.sticks={yaw0,yawAfter:await yaw()};

  // the anchor: a turned head does not move the panel; grip brings it in front; a step of more than 0.6 m re-places it
  const panel=()=>page.evaluate(async()=>{await window.xr.frames(2);const r=window.tourRuntime,V=r.rig.position.constructor,p=r.xrHome.group.getWorldPosition(new V()),head=r.trackedHeadPosition(),f=r.camera.getWorldDirection(new V());f.y=0;f.normalize();const to=p.clone().sub(head);to.y=0;return {p:p.toArray(),horizontal:to.length(),angle:f.angleTo(to.normalize())*180/Math.PI,visible:r.xrHome.group.visible};});
  const first=await panel();
  await page.evaluate(async()=>{window.xr.orientation.setFromAxisAngle(new window.xr.head.constructor(0,1,0),120*Math.PI/180);await window.xr.frames(40);});
  const turned=await panel();
  near(Math.hypot(turned.p[0]-first.p[0],turned.p[1]-first.p[1],turned.p[2]-first.p[2]),0,.005,'head turned 120 degrees: the panel has not moved');assert.ok(turned.angle>100,'and is behind the visitor: '+turned.angle);
  await page.evaluate(async()=>{const r=window.tourRuntime;r.controllers[0].dispatchEvent({type:'squeezestart'});await window.xr.frames(3);});
  const gripped=await panel();assert.ok(gripped.angle<3,'grip: the panel is in front again within a frame or two: '+gripped.angle);near(gripped.horizontal,1.6,.02,'1.6 m ahead');
  report.anchor={first,turned,gripped};
  await page.evaluate(async()=>{window.xr.head.x+=.7;await window.xr.frames(150);});
  const stepped=await panel();near(stepped.horizontal,1.6,.05,'head moved 0.7 m: the panel has re-placed itself 1.6 m ahead');report.anchor.stepped=stepped;
  await page.evaluate(async()=>{window.xr.orientation.setFromAxisAngle(new window.xr.head.constructor(0,1,0),0);window.tourRuntime.controllers[0].dispatchEvent({type:'squeezestart'});await window.xr.frames(5);});

  // choosing the fifth card starts that scene
  assert.equal(await aim('Scene E'),true);await press();
  await page.waitForFunction(()=>window.tourRuntime.loading||window.tourRuntime.active,undefined,{timeout:60000});
  assert.equal(await page.evaluate(()=>window.tourRuntime.loading?.sceneId??window.tourRuntime.active?.id),'e','the fifth card loads its scene');

  assert.deepEqual(viewer.errors,[],'no page errors');
  await fs.writeFile(path.join(root,'report.json'),JSON.stringify(report,null,1));
  console.log('XR home scene cards check passed:',root);
 }catch(error){await fs.writeFile(path.join(root,'report.json'),JSON.stringify({report,errors:viewer.errors,error:String(error?.stack||error)},null,2)).catch(()=>{});await shot('failure').catch(()=>{});throw error;}
 finally{await viewer.close();}
}
await sceneCards();

// ---------------------------------------------------------------------------------------
// Stereo cards (issue #21, plan T13, README section 6) in the exported viewer, on its WebGL 2 path with a plain
// XRWebGLLayer: both eyes drawn one after the other into one framebuffer, the card choosing its half by three's
// `cameraIndex`. The tour is laid out as a published one: the pairs are files in `media/`, named by
// `scene.stereoThumbnail`. The pair (scripts/stereo-test-picture.mjs) is red with a white "L" on the left and blue
// with a white "R" on the right. Each eye is read from the headset's framebuffer straight after a draw, with a
// narrow field of view aimed at the card: the left eye has the L on red, the right eye the R on blue, across the
// picture and in its first and last pixel columns (no bleed from the other half); a mono card is the same in both
// eyes; a pair answering 404 and a 16:9 picture leave their cards mono without a page error; each pair is asked for
// once; the 2D page asks for none. The multiview path is in scripts/xr-stereo-cards-check.mjs.
async function stereoCards(){
 const root=await checkFolder('XR home stereo cards');
 const scenes=['a','b','c','d'].map(id=>tourScene(id,'Scene '+id.toUpperCase(),{modes:['jumps']}));
 await writeTour(root,scenes,project=>{project.title='Stereo cards';project.startScene='b';});
 await writePictures(path.join(root,'media'),{pair:'a-3d.png',mono:'mono.png',wide:'d-3d.png'});
 const project=JSON.parse(await fs.readFile(path.join(root,'config/tour.json'),'utf8'));
 for(const scene of project.scenes){scene.thumbnail='media/mono.png';scene.thumbnailMode='custom';}
 project.scenes[0].stereoThumbnail='media/a-3d.png';project.scenes[2].stereoThumbnail='media/c-3d.jpg';project.scenes[3].stereoThumbnail='media/d-3d.png';
 await fs.writeFile(path.join(root,'config/tour.json'),JSON.stringify(project));
 const viewer=await openViewer(root,{xr:true,enter:false}),{page}=viewer,report={};
 const requests=[];page.on('request',request=>{if(/\/media\//.test(request.url()))requests.push(request.url().split('/').pop());});
 try{
  await page.waitForFunction(()=>!!window.tourRuntime&&[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Enter tour'&&!b.disabled));
  await page.waitForTimeout(500);
  assert.deepEqual(requests.filter(name=>/-3d\./.test(name)),[],'the 2D page asks for no stereo pair');
  await startHeadset(page,[0,1.6,0]);
  // A narrow field of view, square pixels, aimed at a card's picture: the harness's frames, with a projection of our own.
  await page.evaluate(()=>{
   const x=window.xr,frame=x.frame,M=window.tourRuntime.rig.matrix.constructor;x.tan=1;
   x.frame=()=>{const f=frame(),pose=f.getViewerPose(),near=x.session.renderState.depthNear||.05,far=x.session.renderState.depthFar||20000,t=near*x.tan,projection=new M().makePerspective(-t,t,t*1.5,-t*1.5,near,far).elements;for(const view of pose.views)view.projectionMatrix=projection;return {...f,getViewerPose:()=>pose};};
  });
  const card=id=>`window.tourRuntime.xrHome.group.children.find(c=>c.userData.card&&c.userData.sceneId==='${id}')`;
  await page.waitForFunction(new Function(`const c=${card('a')};return !!c?.material?.userData?.stereo;`),undefined,{timeout:30000});
  await page.evaluate(()=>window.xr.frames(20));
  const read=(id,points)=>page.evaluate(async([id,points])=>{
   const r=window.tourRuntime,x=window.xr,mesh=r.xrHome.group.children.find(c=>c.userData.card&&c.userData.sceneId===id),model=r.xrHome.model.cards.find(c=>c.sceneId===id);
   const V=r.rig.position.constructor,M=r.rig.matrix.constructor,{width,height}=mesh.geometry.parameters,imageH=height*model.imageHeight/model.h;
   // aim the head at the picture until the panel has stopped moving (it is on the room anchor)
   let before='';x.tan=.14;
   for(let tries=0;tries<20;tries++){
    mesh.updateWorldMatrix(true,false);r.rig.updateWorldMatrix(true,false);
    const middle=r.rig.worldToLocal(mesh.localToWorld(new V(0,height/2-imageH/2,0))),now=middle.toArray().map(v=>v.toFixed(4)).join();
    x.orientation.setFromRotationMatrix(new M().lookAt(x.head,middle,new V(0,1,0)));await x.frames(6);
    if(now===before)break;before=now;
   }
   const gl=r.renderer.backend.gl,draw=r.renderer.render.bind(r.renderer);
   const grabbed=await new Promise(resolve=>{r.renderer.render=(...args)=>{const out=draw(...args);r.renderer.render=draw;const layer=r.renderer.xr.getSession().renderState.baseLayer,w=layer.framebufferWidth,h=layer.framebufferHeight,pixels=new Uint8Array(w*h*4);
    // put back the bindings three believes are current, or its next frames draw elsewhere
    const read=gl.getParameter(gl.READ_FRAMEBUFFER_BINDING),drawn=gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING),buffer=gl.getParameter(gl.READ_BUFFER);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,layer.framebuffer);gl.readBuffer(gl.COLOR_ATTACHMENT0);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);gl.bindFramebuffer(gl.READ_FRAMEBUFFER,read);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,drawn);gl.readBuffer(buffer);resolve({w,h,pixels,cameras:r.renderer.xr.getCamera().cameras.map(c=>c.clone())});return out;};});
   const {w,h,pixels,cameras}=grabbed,half=w/2;
   const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;const image=canvas.getContext('2d').createImageData(w,h);for(let y=0;y<h;y++)image.data.set(pixels.subarray((h-1-y)*w*4,(h-y)*w*4),y*w*4);canvas.getContext('2d').putImageData(image,0,0);window.__eyes=canvas.toDataURL('image/png');
   x.tan=1;x.orientation.set(0,0,0,1);
   return cameras.map((camera,index)=>{
    const at=(u,v)=>{const p=mesh.localToWorld(new V(-width/2+u*width,height/2-v*imageH,0)).project(camera);return [index*half+(p.x+1)/2*half,(p.y+1)/2*h];};
    const colour=([px,py])=>{const i=(Math.floor(py)*w+Math.floor(px))*4;return [pixels[i],pixels[i+1],pixels[i+2]];};
    const lit=c=>c[0]+c[1]+c[2]>150,edge=(u,v,step)=>{const [px,py]=at(u,v),start=step>0?Math.ceil(px-.5):Math.floor(px-.5);for(let k=-3;k<=3;k++){const c=colour([start+step*k,py]);if(lit(c))return c;}return [0,0,0];};
    return {samples:points.map(([u,v])=>colour(at(u,v))),edges:[.3,.5,.7].flatMap(v=>[edge(0,v,1),edge(1,v,-1)]),width:at(1,.5)[0]-at(0,.5)[0]};
   });
  },[id,points]);
  const points=[POINTS.lOnly,POINTS.rOnly,POINTS.upright,...POINTS.field];
  const keep=async name=>fs.writeFile(path.join(root,name+'.png'),Buffer.from((await page.evaluate(()=>window.__eyes)).split(',')[1],'base64'));
  const [left,right]=await read('a',points);report.stereo={left,right};await keep('eyes-stereo-card');
  const fmt=list=>list.map(c=>c.join(',')).join(' ');
  assert.ok(isWhite(left.samples[0])&&isRed(left.samples[1])&&isWhite(left.samples[2])&&left.samples.slice(3).every(isRed),'the left eye has the left half, the L on red: '+fmt(left.samples));
  assert.ok(isBlue(right.samples[0])&&isWhite(right.samples[1])&&isWhite(right.samples[2])&&right.samples.slice(3).every(isBlue),'the right eye has the right half, the R on blue: '+fmt(right.samples));
  assert.ok(left.edges.every(c=>isRed(c)&&c[2]<40),'the left eye\'s outermost columns have no blue: '+fmt(left.edges));
  assert.ok(right.edges.every(c=>isBlue(c)&&c[0]<40),'the right eye\'s outermost columns have no red: '+fmt(right.edges));
  console.log(`stereo card in the exported viewer, ${left.width.toFixed(0)} px wide per eye: left ${fmt(left.samples.slice(0,3))} | right ${fmt(right.samples.slice(0,3))}; edges left ${fmt(left.edges.slice(0,2))}, right ${fmt(right.edges.slice(0,2))}`);
  const mono=await read('b',[[.25,.5],[.75,.5],[.4,.8],[.6,.8],[.95,.5]]);report.mono=mono;await keep('eyes-mono-card');
  assert.ok(mono[0].samples.every((c,i)=>c.every((v,k)=>Math.abs(v-mono[1].samples[i][k])<=8)),'a mono card is the same in both eyes: '+fmt(mono[0].samples)+' / '+fmt(mono[1].samples));
  const stereo=await page.evaluate(()=>window.tourRuntime.xrHome.group.children.filter(c=>c.userData.card).map(c=>[c.userData.sceneId,!!c.material.userData.stereo]));
  assert.deepEqual(stereo,[['a',true],['b',false],['c',false],['d',false]],'only the scene with a good pair is stereo; the 404 and the 16:9 picture stay mono');
  report.requests=requests;
  assert.deepEqual(requests.filter(name=>/-3d\./.test(name)).sort(),['a-3d.png','c-3d.jpg','d-3d.png'],'each pair asked for once');
  assert.equal(viewer.warnings.filter(w=>/3D preview/.test(w)).length,2,'the 404 and the 16:9 picture are each said once in the console');
  assert.deepEqual(viewer.errors,[],'no page errors');
  await fs.writeFile(path.join(root,'report.json'),JSON.stringify(report,null,1));
  console.log('XR home stereo cards check passed:',root);
 }catch(error){await fs.writeFile(path.join(root,'report.json'),JSON.stringify({report,errors:viewer.errors,error:String(error?.stack||error)},null,2)).catch(()=>{});throw error;}
 finally{await viewer.close();}
}
await stereoCards();

// A pair that failed in passing is asked for again when the home is shown again; a missing one is not (issue #21
// follow-up). Scene A's pair first fails with no answer (the connection drops), scene B's first answers 503, scene
// C's is not there (404). Through many frames at the home each is asked for once; the cards stay flat. The visitor
// leaves the home and comes back (the runtime hides the panel and shows it again): A and B are asked for again,
// arrive and turn stereo; C is not asked for again. Once more away and back: nothing is asked for.
async function stereoRetry(){
 const root=await checkFolder('XR home stereo retry');
 const scenes=['a','b','c'].map(id=>tourScene(id,'Scene '+id.toUpperCase(),{modes:['jumps']}));
 await writeTour(root,scenes,project=>{project.title='Stereo retry';project.startScene='a';});
 await writePictures(path.join(root,'media'),{pair:'a-3d.png',mono:'mono.png',wide:'wide.png'});
 await fs.copyFile(path.join(root,'media/a-3d.png'),path.join(root,'media/b-3d.png'));
 const project=JSON.parse(await fs.readFile(path.join(root,'config/tour.json'),'utf8'));
 for(const scene of project.scenes){scene.thumbnail='media/mono.png';scene.thumbnailMode='custom';scene.stereoThumbnail=`media/${scene.id}-3d.png`;}
 await fs.writeFile(path.join(root,'config/tour.json'),JSON.stringify(project));
 const viewer=await openViewer(root,{xr:true,enter:false}),{page}=viewer,report={};
 const requests=[],count=name=>requests.filter(n=>n===name).length,answered={};
 await page.route(/\/media\/[ab]-3d\.png$/,route=>{
  const name=route.request().url().split('/').pop();answered[name]=(answered[name]||0)+1;
  if(answered[name]>1)return route.continue();
  return name==='a-3d.png'?route.abort('internetdisconnected'):route.fulfill({status:503,body:'busy'});
 });
 page.on('request',request=>{if(/-3d\.png$/.test(request.url()))requests.push(request.url().split('/').pop());});
 const stereo=()=>page.evaluate(()=>Object.fromEntries(window.tourRuntime.xrHome.group.children.filter(c=>c.userData.card).map(c=>[c.userData.sceneId,!!c.material.userData.stereo])));
 const awayAndBack=()=>page.evaluate(async()=>{const r=window.tourRuntime;r.setHomeVisible(false);await window.xr.frames(10);const hidden=!r.xrHome.group.visible;r.setHomeVisible(true);await window.xr.frames(10);return hidden&&r.xrHome.group.visible;});
 try{
  await page.waitForFunction(()=>!!window.tourRuntime&&[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Enter tour'&&!b.disabled));
  await startHeadset(page,[0,1.6,0]);
  await page.waitForFunction(()=>window.tourRuntime.xrHome.group.visible&&window.tourRuntime.xrHome.group.children.filter(c=>c.userData.card).every(c=>c.userData.loadStereo&&!c.userData.stereoPending));
  // many frames at the home: each asked for once, all flat
  await page.evaluate(()=>window.xr.frames(120));
  report.first={requests:[...requests],stereo:await stereo()};
  assert.deepEqual([count('a-3d.png'),count('b-3d.png'),count('c-3d.png')],[1,1,1],'each pair asked for once while the home is shown: '+JSON.stringify(requests));
  assert.deepEqual(report.first.stereo,{a:false,b:false,c:false},'the cards stay flat');
  // away and back: the two that failed in passing are asked for again and arrive; the missing one is not
  assert.equal(await awayAndBack(),true,'the home was hidden and shown again');
  await page.waitForFunction(()=>{const c=window.tourRuntime.xrHome.group.children.filter(c=>c.userData.card);return ['a','b'].every(id=>c.find(m=>m.userData.sceneId===id)?.material?.userData?.stereo);},undefined,{timeout:30000});
  await page.evaluate(()=>window.xr.frames(60));
  report.second={requests:[...requests],stereo:await stereo()};
  assert.deepEqual([count('a-3d.png'),count('b-3d.png'),count('c-3d.png')],[2,2,1],'shown again: the failed pairs once more, the missing one not: '+JSON.stringify(requests));
  assert.deepEqual(report.second.stereo,{a:true,b:true,c:false},'the pairs that arrived are stereo, the missing one flat');
  // once more away and back: nothing new is asked for
  assert.equal(await awayAndBack(),true);await page.evaluate(()=>window.xr.frames(60));
  report.third={requests:[...requests],stereo:await stereo()};
  assert.deepEqual([count('a-3d.png'),count('b-3d.png'),count('c-3d.png')],[2,2,1],'a pair that arrived and a missing one are remembered: '+JSON.stringify(requests));
  assert.deepEqual(viewer.errors,[],'no page errors');
  await fs.writeFile(path.join(root,'report.json'),JSON.stringify(report,null,1));
  console.log('XR home stereo retry check passed: requests',requests.join(' '),root);
 }catch(error){await fs.writeFile(path.join(root,'report.json'),JSON.stringify({report,requests,errors:viewer.errors,warnings:viewer.warnings,error:String(error?.stack||error)},null,2)).catch(()=>{});throw error;}
 finally{await viewer.close();}
}
await stereoRetry();
// ---------------------------------------------------------------------------------------
// Issue #29, the owner's headset look. (1) The VR home has none of a scene's interactive parts: a
// scene left behind by the 2D page's Home has no collision, bubbles or teleport once the home is shown
// in a headset. (2) Home in the VR wrist menu goes to the VR home and keeps the session. (3) The site
// description is a wrapped block at the 20 mrad floor, cut with an ellipsis; tried with a real description
// of several sentences. Assertions are on the scene graph, runtime state and the panel's recorded lines.
async function releaseBlockers(){
 const root=await checkFolder('XR home blockers');
 const sentences=['The Saltmarsh Light stands at the end of a mile-long causeway that floods twice a day.', 'Keepers lived here from 1843 until the lamp was automated in 1971.', 'This tour walks from the tidal causeway through the keeper\u2019s cottage and the boat shed, then climbs the 112 steps to the lamp room.', 'Allow about twenty minutes.', 'Wear boots if you visit in person: the causeway is wet even at low tide, and the wind on the gallery is strong.'];
 const description=sentences.slice(0,4).join(' ').replace('floods twice a day. ','floods twice a day. ');
 const scene=tourScene('arena','Arena');
 scene.collider=await writeCollider(root,'arena',arena(),identity());
 scene.hotspots=[{id:'info',kind:'page',label:'History',target:'history',position:[0,1.7,-2],size:.3,createdAt:1}];
 await writeTour(root,[scene],project=>{project.title='Saltmarsh Light';project.description=description;project.branding={name:'Example Heritage Trust'};project.pages=[{id:'history',title:'History',html:'<p>The lamp.</p>',blocks:[]}];});
 const parts=()=>window.tourRuntime&&({presenting:window.tourRuntime.renderer.xr.isPresenting,atHome:window.tourRuntime.atXRHome,active:window.tourRuntime.active?.id??null,voxels:!!window.tourRuntime.voxels,bubbles:window.tourRuntime.bubbles.children.length,menuOpen:window.tourRuntime.menuOpen,teleport:!!window.tourRuntime.teleportController,arc:!!window.tourRuntime.teleportLine?.visible});
 const report={},failures=[];
 // each item is judged alone, so that one red does not hide the others
 const step=async(name,run)=>{try{await run();}catch(error){failures.push(name+': '+String(error.message).split('\n').slice(0,5).join(' | '));}};

 // (1) the scene left behind by the 2D Home does not follow the visitor into the headset
 {
  const viewer=await openViewer(root,{xr:true}),{page}=viewer;
  try{
   // Collision arrives after the first view, so wait for it (up to 30 s) before judging the precondition.
   let inScene;for(const until=Date.now()+30000;;){inScene=await page.evaluate(parts);if((inScene.voxels&&inScene.bubbles>0)||Date.now()>until)break;await page.waitForTimeout(100);}
   assert.equal(inScene.voxels,true,'precondition: the scene has collision');assert.ok(inScene.bubbles>0,'precondition: the scene has a bubble');
   await page.getByRole('button',{name:'Home',exact:true}).click();
   await page.waitForFunction(()=>!!document.querySelector('.title-screen'));
   await startHeadset(page,[0,1.6,0]);
   await page.evaluate(()=>window.xr.frames(10));
   const home=await page.evaluate(parts);report.afterTwoDimensionalHome=home;
   assert.equal(home.presenting,true);assert.equal(home.atHome,true);
   await step('1 the VR home has none of the scene',async()=>{
   assert.deepEqual({voxels:home.voxels,bubbles:home.bubbles,active:home.active},{voxels:false,bubbles:0,active:null},'the VR home has no collision, no bubbles and no scene');
   // a trigger aimed at where the scene\u2019s floor was starts no teleport
   const tele=await page.evaluate(async()=>{xr.point(1,[0,1.2,-.3],[0,-1,-.5]);await xr.frames(3);xr.trigger(1,true);await xr.frames(4);const out={controller:!!window.tourRuntime.teleportController,arc:!!window.tourRuntime.teleportLine.visible,point:!!window.tourRuntime.teleportPoint};xr.trigger(1,false);await xr.frames(3);return out;});
   report.teleport=tele;assert.deepEqual(tele,{controller:false,arc:false,point:false},'no teleport target at the VR home');
   });
   // (3) the description: a real one of five sentences
   const shown=await page.evaluate(()=>window.tourRuntime.xrHome.shown);report.shown=shown;
   await step('3 the whole description is shown, wrapped at 20 mrad, and the panel grows with it',async()=>{
    assert.ok(Array.isArray(shown.descriptionLines),'the panel records the lines of the description');
    assert.ok(shown.descriptionLines.length>=3&&shown.descriptionLines.length<=7,'four sentences take three to seven lines, all shown: '+shown.descriptionLines.length);
    assert.equal(shown.descriptionScrolls,false,'it fits: nothing to scroll');
    assert.ok(!shown.descriptionLines.join('').includes('\u2026'),'no ellipsis anywhere');
    assert.deepEqual(shown.descriptionLines.join(' ').split(/\s+/),description.split(/\s+/),'every word of the description is on the panel, in order');
    assert.ok(Math.abs(shown.descriptionSize-.02*1.6*900)<.5,'20 mrad, the floor for body text: '+shown.descriptionSize);
    assert.ok(shown.descriptionWidth>=1.2*900,'the block uses the width of the panel: '+shown.descriptionWidth);
    const fit=await page.evaluate(({lines,size,width})=>{const ctx=document.createElement('canvas').getContext('2d');ctx.font=`500 ${size}px system-ui, sans-serif`;return lines.map(line=>ctx.measureText(line).width<=width+.5);},{lines:shown.descriptionLines,size:shown.descriptionSize,width:shown.descriptionWidth});
    assert.ok(fit.every(Boolean),'every line fits the block');
    const grown=await page.evaluate(()=>{const r=window.tourRuntime,m=r.xrHome.model,mesh=r.xrHome.group.getObjectByName('xr-home-description');return {header:m.headerBottom,height:m.height,mesh:!!mesh,meshHeight:mesh?.geometry.parameters.height};});
    assert.equal(grown.mesh,true,'the description is its own mesh on the panel');
    assert.ok(grown.header>=.2+shown.descriptionLines.length*.0448,'the header grew to hold '+shown.descriptionLines.length+' lines: '+grown.header);
    assert.ok(Math.abs(grown.meshHeight-shown.descriptionLines.length*.0448)<.003,'the block is as tall as its lines: '+grown.meshHeight);
    assert.deepEqual(await page.evaluate(()=>window.tourRuntime.xrHome.group.children.map(c=>c.userData.label).filter(l=>l==='More'||l==='Back')),[],'no Back or More while it fits');
   });
   assert.deepEqual(viewer.errors,[],'no page errors');
  }finally{await viewer.close();}
 }

 // (2) Home in the VR wrist menu: to the VR home, session kept, nothing of the scene left
 {
  const viewer=await openViewer(root,{xr:true}),{page}=viewer;
  try{
   await startHeadset(page,[0,1.6,0]);
   const inScene=await page.evaluate(async()=>{window.tourRuntime.toggleMenu();await xr.frames(4);return {...window.tourRuntime&&(()=>{const r=window.tourRuntime;return {menu:r.menuOpen,voxels:!!r.voxels,bubbles:r.bubbles.children.length,labels:r.hud.children.map(c=>c.userData.label).filter(Boolean)};})()};});
   assert.ok(inScene.menu&&inScene.labels.includes('Home'),'the wrist menu is open with Home: '+inScene.labels);
   const after=await page.evaluate(async()=>{
    const r=window.tourRuntime,press=label=>{const item=r.hud.children.find(c=>c.userData.label===label&&c.userData.action);if(item)item.userData.action();return !!item;};
    press('Home');await xr.frames(3);
    const asked=press('Return home');await xr.frames(15);
    return {asked,state:{presenting:r.renderer.xr.isPresenting,atHome:r.atXRHome,active:r.active?.id??null,voxels:!!r.voxels,bubbles:r.bubbles.children.length,menuOpen:r.menuOpen,panel:r.xrHome.group.visible,shell:r.xrShell.group.visible,dock:r.wristDock.visible}};
   });
   report.menuHome=after;
   await step('2 Home in the VR menu keeps the session',async()=>{
   assert.equal(after.asked,false,'Home asks no question');
   assert.deepEqual(after.state,{presenting:true,atHome:true,active:null,voxels:false,bubbles:0,menuOpen:false,panel:true,shell:true,dock:false},'Home from the VR menu goes to the VR home and keeps the session');
   });
   assert.deepEqual(viewer.errors,[],'no page errors');
  }finally{await viewer.close();}
 }
 // (3b) a description too long for the panel to grow to: it scrolls, nothing lost, nothing cut
 {
  const longRoot=await checkFolder('XR home long description'),long=[...sentences,...sentences,...sentences].join(' ');
  await writeTour(longRoot,[tourScene('only','Only',{modes:['jumps']})],project=>{project.title='Saltmarsh Light';project.description=long;});
  const viewer=await openViewer(longRoot,{xr:true,enter:false}),{page}=viewer;
  try{
   await page.waitForFunction(()=>!!window.tourRuntime&&[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Enter tour'&&!b.disabled));
   await startHeadset(page,[0,1.6,0]);await page.evaluate(()=>window.xr.frames(15));
    const read=()=>page.evaluate(()=>{const r=window.tourRuntime,x=r.xrHome,labels=x.group.children.filter(c=>c.userData.action).map(c=>c.userData.label),thumb=x.group.getObjectByName('xr-home-scroll-thumb'),track=x.group.getObjectByName('xr-home-scroll-track');return {shown:{lines:x.shown.descriptionLines,scrolls:x.shown.descriptionScrolls,visible:x.shown.descriptionVisible},scroll:x.scrollPosition,labels,height:x.model.height,header:x.model.headerBottom,yaw:r.rig.rotation.y,thumbY:thumb?.position.y,thumbH:thumb?.scale.y,trackH:track?.scale.y,trackY:track?.position.y,meshHeight:x.group.getObjectByName('xr-home-description')?.geometry.parameters.height};});
    await step('3b a long description scrolls in a taller panel, never cut',async()=>{
     const first=await read();report.scrolling=first;
     assert.equal(first.shown.scrolls,true,'it is too long for the panel to grow to');
     assert.ok(first.shown.lines.length>first.shown.visible+4,'a lot more lines than the window: '+first.shown.lines.length);
     assert.equal(first.shown.visible,7,'the window is seven lines');
     assert.ok(first.header>.2+5*.0448+.05&&first.header<=.2+7*.0448+.02,'the panel grows to seven lines, taller than the five it once stopped at: '+first.header);
     assert.ok(first.height>first.header+.2&&first.height<1.5,'and no taller than a comfortable view of it (two rows of cards would make it 1.45): '+first.height);
     assert.ok(Math.abs(first.meshHeight-7*.0448)<.003,'the window is seven lines tall: '+first.meshHeight);
     assert.equal(first.scroll,0);assert.ok(first.labels.includes('More')&&!first.labels.includes('Back'),'More at the top, no Back: '+first.labels);
     assert.ok(first.trackH>0&&Math.abs(first.trackH-first.meshHeight)<.003,'a scroll bar the height of the window');
     assert.ok(first.thumbH>0&&first.thumbH<first.trackH*.8,'its thumb shows how much is in view: '+first.thumbH+' of '+first.trackH);
     const text=sentences.concat(sentences,sentences).join(' ');
     assert.deepEqual(first.shown.lines.join(' ').split(/\s+/),text.split(/\s+/),'all the words, every line of it, in order');
     assert.ok(!first.shown.lines.join('').includes('\u2026'),'no ellipsis');
     // the stick, with the ray on the description: down scrolls smoothly and does not turn the view; off the panel it turns
     await page.evaluate(async()=>{const r=window.tourRuntime,p=r.xrHome.group.getObjectByName('xr-home-description'),V=r.rig.position.constructor;r.overlay.updateMatrixWorld(true);const target=p.getWorldPosition(new V()),head=r.trackedHeadPosition();const origin=[head.x+.25,head.y-.35,head.z-.15];xr.point(1,origin,[target.x-origin[0],target.y-origin[1],target.z-origin[2]]);await xr.frames(3);});
     const yaw0=(await read()).yaw;
     const held=await page.evaluate(async()=>{const x=window.tourRuntime.xrHome,seen=[];xr.stick(1,0,1);for(let i=0;i<40;i++){await xr.frames(1);seen.push(x.scrollPosition);}xr.stick(1,0,0);await xr.frames(40);return {seen,rest:x.scrollPosition};});
     report.held=held;
     assert.ok(held.seen.every((v,i)=>i===0||v>=held.seen[i-1]-1e-9),'it only ever goes down while down is held');
     assert.ok(new Set(held.seen.map(v=>v.toFixed(2))).size>=10,'smoothly, in many small steps and not a page at a time: '+new Set(held.seen.map(v=>v.toFixed(2))).size);
     assert.ok(held.seen.some(v=>Math.abs(v-Math.round(v))>.1),'between whole lines');
     assert.ok(held.rest>0&&held.rest===held.seen.at(-1)||held.rest>held.seen.at(-1)-1e-9,'it moved and stays put when the stick is let go: '+held.rest);
     let now=await read();assert.ok(Math.abs(now.yaw-yaw0)<1e-6,'and does not turn the view');
     assert.ok(now.thumbY<first.thumbY-.002,'the thumb moved down the track with it: '+first.thumbY+' to '+now.thumbY);
     assert.ok(now.labels.includes('Back')&&now.labels.includes('More'),'Back and More both, mid-way: '+now.labels);
     await page.evaluate(async()=>{xr.stick(1,0,-1);await xr.frames(200);xr.stick(1,0,0);await xr.frames(30);});
     now=await read();assert.ok(now.scroll<.05,'up scrolls back to the top: '+now.scroll);
     // More and Back for a hand, a window at a time, to the end and back
     const press=label=>page.evaluate(async label=>{const m=window.tourRuntime.xrHome.group.children.find(c=>c.userData.label===label&&c.userData.action);if(!m)return false;m.userData.action();await xr.frames(60);return true;},label);
     let presses=0;while(await press('More')){presses++;assert.ok(presses<30,'More reaches the end');}
     const end=await read();assert.ok(end.shown.lines.length-end.shown.visible-end.scroll<.05,'the last lines are in view at the end: '+end.scroll);
     assert.ok(end.labels.includes('Back')&&!end.labels.includes('More'),'Back at the end, no More: '+end.labels);
     assert.ok(Math.abs(end.thumbY-end.trackY+end.trackH/2-end.thumbH/2)<.003||end.thumbY<now.thumbY,'the thumb is at the bottom of the track');
     assert.equal(end.height,first.height,'the panel does not change size as it scrolls');
     assert.equal(await press('Back'),true);assert.ok((await read()).scroll<end.scroll-3,'Back goes up a window');
     await page.evaluate(async()=>{xr.point(1,[0,-50,0],[0,-1,0]);await xr.frames(3);});
     const before=(await read()).scroll;await page.evaluate(async()=>{xr.stick(1,0,1);await xr.frames(20);xr.stick(1,0,0);await xr.frames(20);});
     assert.equal((await read()).scroll,before,'off the description the same push scrolls nothing');
    });
   assert.deepEqual(viewer.errors,[],'no page errors');
  }finally{await viewer.close();}
 }
 await fs.writeFile(path.join(root,'failures.json'),JSON.stringify(failures,null,1));
 await fs.writeFile(path.join(root,'report.json'),JSON.stringify(report,null,1));
 assert.deepEqual(failures,[],'issue #29 items failing:\n'+failures.join('\n'));
 console.log('XR home release blockers check passed:',root);
}
await releaseBlockers();