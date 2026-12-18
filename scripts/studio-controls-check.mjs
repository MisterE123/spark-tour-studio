// Exercise real pointer drags on the native editor, including selection after
// a rotated whole-box move. Uses an isolated, disposable two-scene tour.
import {_electron as electron,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {blankProject,newScene,ProjectSchema} from '../shared/project.mjs';
import {exportTourPortable} from './export-tour-portable.mjs';
import {listedViewpoints} from '../shared/viewpoints.mjs';
import {boxWallPosition} from '../shared/box-walls.mjs';
import {singleSogFixture} from '../tests/sog-fixtures.mjs';

const root=path.resolve('test-output','studio-controls-'+Date.now()),folder=path.join(root,'tour');
await fs.mkdir(path.join(folder,'config'),{recursive:true});
const project=blankProject(),scene=newScene('house','House','scan.sog'),next=newScene('deck','Deck','scan.sog');
scene.viewpoints[0].position=[0,1.7,5];
for(const id of ['door','garden'])scene.viewpoints.push({...scene.viewpoints[0],id,name:id,listed:id!=='door'});
scene.walkStart='door';
next.viewpoints.push({...next.viewpoints[0],id:'arrive',name:'Facing the house',listed:false});
scene.hotspots=[{id:'go',kind:'scene',target:'deck',viewpoint:'arrive',position:[0,1,0],label:'Outside'}];
scene.collisionAuthoring={volumes:[{id:'room',type:'box',operation:'add',position:[0,1.7,0],rotation:[0,.4,0],size:[2,1.8,1.5]}]};
project.scenes=[scene,next];project.startScene=scene.id;
await fs.writeFile(path.join(folder,'config/tour.json'),JSON.stringify(ProjectSchema.parse(project)));
await fs.writeFile(path.join(folder,'config/hosting.json'),'{}');
await fs.writeFile(path.join(folder,'scan.sog'),singleSogFixture());
const args=['--disable-background-timer-throttling','--disable-renderer-backgrounding'];
const app=await electron.launch({...process.env.SPARK_PACKAGED?{executablePath:path.resolve(process.env.SPARK_RADIX_EDITOR_EXE||'release/win-unpacked/3DGS Perspectives Studio.exe'),args}:{args:['.',...args]},env:{...process.env,SPARK_TEST:'1',SPARK_TEST_PROFILE:path.join(root,'profile')},timeout:60000});
let page;
try{
 page=await app.firstWindow();page.setDefaultTimeout(15000);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.waitForSelector('.studio');
 await page.goto(page.url()+'?diagnostics=1',{waitUntil:'domcontentloaded'});
 await app.evaluate(({dialog,BrowserWindow},folder)=>{
  dialog.showOpenDialog=async()=>({filePaths:[folder],canceled:false});
  dialog.showMessageBox=async()=>({response:1});
  const w=BrowserWindow.getAllWindows()[0];w.setContentSize(1360,820);
  if(process.env.SPARK_CHECK_LOCK){w.show();w.focus();}
 },folder);
 const button=(name,container=page)=>container.getByRole('button',{name,exact:true});
 const tab=name=>button(name,page.locator('.inspector-tabs')).click();
 const browser=name=>page.getByRole('tab',{name,exact:true}).click();
 const sceneState=()=>page.evaluate(()=>window.__studioCloseState().project.scenes[0]);
 const box=async()=>(await sceneState()).collisionAuthoring.volumes[0];
 const snap=name=>page.screenshot({path:path.join(root,name+'.png')});
 const center=async target=>{
  await target.scrollIntoViewIfNeeded();
  const b=await target.boundingBox();assert.ok(b);
  return [b.x+b.width/2,b.y+b.height/2];
 };
 const drag=async([x,y],dx,dy,button='left',cancel=false,steps=1)=>{
  await page.mouse.move(x,y);await page.mouse.down({button});
  await page.mouse.move(x+dx,y+dy,{steps});
  if(cancel)await page.keyboard.press('Escape');
  await page.mouse.up({button});
  await page.waitForFunction(()=>!document.pointerLockElement);
 };
 const camera=()=>page.evaluate(()=>{const rt=window.tourRuntime;return {p:rt.rig.position.toArray(),yaw:rt.rig.rotation.y,pitch:rt.camera.rotation.x,r:rt.editorRadius};});
 await button('File',page.getByRole('navigation',{name:'Editor menu'})).click();
 await page.getByRole('menuitem',{name:'Open project',exact:true}).click();
 await page.waitForFunction(()=>window.tourRuntime?.ready,undefined,{timeout:90000});
 await page.evaluate(()=>{window.lockCount=0;document.addEventListener('pointerlockchange',()=>{if(document.pointerLockElement)window.lockCount++;});});
 console.log(root);
 const speed=page.getByLabel('Scene speed multiplier',{exact:true});
 await drag(await center(speed),65,0);
 assert.ok(Number(await speed.inputValue())>1,'numeric drag updates');
 await button('Undo').click();await expect(speed).toHaveValue('1');
 await drag(await center(speed),-50,0,'left',true);
 await expect(speed).toHaveValue('1');await expect(button('Redo')).toBeEnabled();
 if(process.env.SPARK_CHECK_LOCK){
  const [x,y]=await center(speed);
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+12,y);
  await page.waitForFunction(()=>document.pointerLockElement?.type==='number');
  await page.evaluate(()=>{
   for(const options of [{shiftKey:true},{ctrlKey:true},{}]){
    window.dispatchEvent(new MouseEvent('mousemove',{movementX:6,buttons:1,...options}));
   }
  });
  await page.mouse.up();await page.waitForFunction(()=>!document.pointerLockElement);
  // Initial two steps, one fine step, one coarse step and one regular step.
  await expect(speed).toHaveValue('1.655');
  await button('Undo').click();await expect(speed).toHaveValue('1');
 }
 await speed.fill('1.25');await speed.blur();await expect(speed).toHaveValue('1.25');
 console.log('Numeric drag, single undo, escape and typing pass');
 await button('Manage viewpoints').click();
 await expect(page.getByLabel('Viewpoint name')).toHaveValue('Starting view');
 const detail=page.locator('summary').filter({hasText:'Viewpoint detail & distances'});
 await detail.click();
 const override=page.getByLabel('Override Detail distance · meters for this viewpoint',{exact:true});
 await override.check();await snap('detail');
 await button('Performance settings').click();
 await expect(page.getByRole('dialog')).toBeVisible();await snap('performance');
 await button('Back').click();
 await expect(override).toBeVisible();await expect(override).toBeChecked();
 await page.keyboard.press('Alt+ArrowLeft');
 await expect(speed).toBeVisible();
 await button('Forward').click();
 await expect(override).toBeVisible();
 console.log('Back and forward restore selections and disclosure state');
 const row=id=>page.locator('[data-view-id="'+id+'"]');
 const first=async()=>row('garden').dragTo(row('start'));
 await first();await page.keyboard.press('Escape');await expect(page.locator('.first-view-dialog')).toHaveCount(0);
 await first();await button('Cancel').click();assert.equal((await sceneState()).entry,'start');
 await first();await button('Second view').click();assert.deepEqual((await sceneState()).viewpoints.map(v=>v.id),['start','garden','door']);
 await first();await snap('confirm');await button('Starting view',page.getByRole('dialog')).click();
 assert.equal((await sceneState()).entry,'garden');assert.equal((await sceneState()).walkStart,'door');
 const out=path.join(root,'export');
 await fs.mkdir(out);
 await app.evaluate(({dialog},out)=>{dialog.showOpenDialog=async()=>({filePaths:[out],canceled:false});},out);
 await exportTourPortable(page);
 const exported=JSON.parse(await fs.readFile(path.join(out,'config','tour.json'),'utf8'));
 const house=exported.scenes.find(s=>s.id==='house');
 assert.equal(house.entry,'garden');assert.equal(house.walkStart,'door');
 assert.deepEqual(house.viewpoints.map(v=>v.id),['garden','start','door']);
 assert.deepEqual(listedViewpoints(house).map(v=>v.id),['garden','start']);
 console.log('Folder export keeps view order, private arrival and walking start');
 await button('Undo').click();assert.equal((await sceneState()).entry,'start');
 const sort=page.getByLabel('Sort objects');
 await sort.selectOption('created');
 await expect(page.locator('.object-list .object-row strong')).toHaveText(['Starting view','door','garden']);
 await sort.selectOption('order');
 await row('door').press('Alt+ArrowUp');assert.equal((await sceneState()).viewpoints[1].id,'door');
 await row('door').dragTo(row('garden'));
 assert.equal((await sceneState()).viewpoints[2].id,'door');
 await row('door').dragTo(row('garden'));
 assert.equal((await sceneState()).viewpoints[1].id,'door');
 console.log('View ordering, confirmation choices and keyboard pass');
 await browser('Bubbles');await page.locator('.object-list .object-row').first().click();
 await button('Inspect arrival viewpoint').click();
 await page.waitForFunction(()=>window.tourRuntime?.ready&&window.tourRuntime.active.id==='deck',undefined,{timeout:90000});
 await expect(page.getByLabel('Viewpoint name')).toHaveValue('Facing the house');
 await button('Back').click();
 await expect(page.getByLabel('Destination viewpoint',{exact:true})).toHaveValue('arrive');
 await page.waitForFunction(()=>window.tourRuntime?.ready&&window.tourRuntime.active.id==='house',undefined,{timeout:90000});
 console.log('Cross-scene arrival and return to bubble pass');
 await tab('Collision');
 await page.waitForFunction(()=>window.tourRuntime.collisionSelection.wallHandles().length===6);
 const geometry=()=>page.evaluate(()=>{
  const rt=window.tourRuntime,layer=rt.collisionSelection,rect=rt.renderer.domElement.getBoundingClientRect();
  rt.scene.updateMatrixWorld(true);rt.camera.updateMatrixWorld();layer.syncHandles();
  const screen=obj=>{const v=obj.getWorldPosition(rt.camera.position.clone()).project(rt.camera);return [rect.left+(v.x+1)*rect.width/2,rect.top+(1-v.y)*rect.height/2];};
  return {origin:screen(layer.shapes.children[0]),handles:layer.wallHandles().map(node=>({p:node.position.toArray(),screen:screen(node),visible:node.visible})),mode:rt.gizmo.mode};
 });
 const before=await box();
 const g=await geometry();
 assert.ok(g.handles.every(h=>h.visible));
 await snap('move');
 await drag([g.origin[0]+60,g.origin[1]],45,0,'left',false,12);
 const moved=await box();
 assert.ok(Math.abs(moved.position[0]-before.position[0])>.01,'center arrow moves entire box');
 assert.deepEqual(moved.size,before.size);
 const handles=(await geometry()).handles;
 const fixed=boxWallPosition(moved,0,-1);
 await drag(handles[1].screen,48,0,'left',false,12);
 let resized=await box();
 assert.ok(Math.abs(resized.size[0]-before.size[0])>.01,'direct resize');
 const near=(a,b)=>assert.ok(Math.hypot(...a.map((v,i)=>v-b[i]))<.0001,JSON.stringify({a,b}));
 near(boxWallPosition(resized,0,-1),fixed);
 await button('Rotate').click();
 await expect.poll(async()=>(await geometry()).mode).toBe('rotate');
 await snap('rotate');
 const [cx,cy]=(await geometry()).origin;
 await drag([cx+71,cy-71],-44,-26,'left',false,12);
 const rotated=await box();
 assert.notDeepEqual(rotated.rotation,resized.rotation,'rotation ring turns whole box');
 near(rotated.position,resized.position);near(rotated.size,resized.size);
 resized=rotated;
 await button('Show face handles').click();
 await expect.poll(async()=>(await geometry()).handles.some(h=>h.visible)).toBe(false);
 await button('Show face handles').click();
 await button('Move').click();
 console.log('Whole-box drag, anchored opposite wall, rotate and visibility pass');
 // A real Chromium pointer lock, followed by a relative move wider than
 // the window. CDP's absolute mouse coordinates are unsuitable once locked.
 if(process.env.SPARK_CHECK_LOCK){
  const [x,y]=await center(button('Pan camera'));
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+8,y);
  await page.waitForFunction(()=>!!document.pointerLockElement);
  const start=await camera();
  const wrapped=await page.evaluate(()=>{
   const w=window.innerWidth,cursor=document.querySelector('.drag-cursor');
   const x=parseFloat(cursor.style.left);
   window.dispatchEvent(new MouseEvent('mousemove',{movementX:2*w+7,buttons:1}));
   return Math.abs(parseFloat(cursor.style.left)-(x+7)%w)<.01;
  });
  assert.ok(wrapped);assert.notDeepEqual((await camera()).p,start.p);
  await page.mouse.up();await page.waitForFunction(()=>!document.pointerLockElement);
  console.log('Pointer lock and continuous pan across window boundaries pass');
 }
 const orbit=page.locator('.orbit-dial');
 const previous=await camera();
 await drag(await center(orbit),45,-25);
 const after=await camera();
 assert.notEqual(previous.yaw,after.yaw);assert.notEqual(previous.pitch,after.pitch);
 const pan=button('Pan camera'),zoom=button('Zoom camera');
 await drag(await center(pan),-60,18);
 const panned=await camera();
 assert.notDeepEqual(panned.p,after.p);assert.equal(panned.yaw,after.yaw);
 await drag(await center(zoom),0,60);
 assert.ok((await camera()).r>panned.r);
 await drag([640,365],42,18,'middle');
 assert.notEqual((await camera()).yaw,panned.yaw);
 const turned=await camera();
 await page.keyboard.down('Shift');await drag([645,360],32,15,'middle');await page.keyboard.up('Shift');
 assert.equal((await camera()).yaw,turned.yaw);assert.notDeepEqual((await camera()).p,turned.p);
 await page.keyboard.down('Control');await drag([634,350],0,36,'middle');await page.keyboard.up('Control');
 assert.ok((await camera()).r>turned.r);
 await button('Top view').click();
 assert.ok((await camera()).pitch< -1.55);
 (await geometry()).handles.forEach((h,i)=>near(h.p,boxWallPosition(resized,Math.floor(i/2),i%2?1:-1)));
 await snap('aligned');
 const locks=await page.evaluate(()=>window.lockCount);
 if(process.env.SPARK_CHECK_LOCK)assert.ok(locks>0,'native pointer lock unavailable');
 console.log('Orbit, axis, pan, zoom, modifier drags and stable anchors pass. Pointer locks',locks);
 await button('Tour settings').click();await snap('settings');
 await button('Close settings').click();
 await button('Preview').click();await expect(orbit).toHaveCount(0);
 assert.deepEqual(errors,[]);
 console.log('PASS Studio controls');
}catch(error){
 if(page)await page.screenshot({path:path.join(root,'failure.png')}).catch(()=>{});
 console.error(root);
 throw error;
}finally{
 await app.evaluate(({app})=>app.exit(0)).catch(()=>{});await app.close().catch(()=>{});
}
