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