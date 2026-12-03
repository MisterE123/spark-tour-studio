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
import {tourScene,writeTour,openViewer,startHeadset,checkFolder} from './voxel-runtime-harness.mjs';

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
async function eyes(name){
 const data=await page.evaluate(async()=>{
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
 await fs.writeFile(path.join(root,name+'.png'),Buffer.from(data.split(',')[1],'base64'));return true;
}
const homeState=()=>page.evaluate(async()=>{
 await xr.frames(4);
 const r=window.tourRuntime,V=r.rig.position.constructor,panel=r.xrHome.group,head=r.trackedHeadPosition(),p=panel.getWorldPosition(new V());
 return {active:r.active,presenting:r.renderer.xr.isPresenting,atHome:r.atXRHome,grid:r.scene.getObjectByName('empty-grid').visible,shell:r.xrShell.group.visible,
  shellOrder:r.xrShell.group.renderOrder,shellChildren:r.xrShell.group.children.map(c=>({order:c.renderOrder,depthTest:c.material.depthTest})),
  panelVisible:panel.visible,labels:panel.children.filter(c=>c.userData.action).map(c=>c.userData.label),
  horizontal:Math.hypot(p.x-head.x,p.z-head.z),drop:head.y-p.y,distance:p.distanceTo(head),facing:Math.hypot(...panel.getWorldDirection(new V()).toArray().slice(0,3))>0,
  calls:r.renderer.info.render.calls,meshes:panel.children.length,sample:!!panel.getObjectByName('xr-home-legibility-sample'),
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
 assert.equal(home.panelVisible,true);assert.deepEqual(home.labels.sort(),['Enter tour','Exit VR']);
 near(home.horizontal,1.6,.01,'the panel is 1.6 m ahead of the head');near(home.drop,.225,.01,'the panel\u2019s centre is 0.225 m below the eyes');
 assert.equal(home.sample,true,'the legibility sample is there with ?diagnostics');
 assert.ok(home.calls<=14,`draw calls at home: ${home.calls}`);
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
 console.log('XR home check passed: Enter VR offered, refused and busy states, session at the welcome screen (no scene, shell, panel 1.6 m ahead and 0.225 m below, '+home.calls+' draw calls), controller aim and tint, no teleport, sticks turn but do not move, Exit VR, Enter tour, session inside a scene without shell or panel.',root);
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
