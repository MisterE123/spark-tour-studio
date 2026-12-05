import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {chromium,expect} from '@playwright/test';
import {launchWithRenderer,checkRenderer,testRenderer} from './test-renderer.mjs';
import {enterTour,watchBrowser} from './viewer-start-diagnostics.mjs';
import {blankProject,newScene} from '../shared/project.mjs';
import {plainTextDocument} from '../shared/rich-text.mjs';
import {floorVoxels} from './voxel-runtime-harness.mjs';
import {sogLodFixture} from '../tests/sog-fixtures.mjs';

const output=path.resolve(process.env.SPARK_TEST_VIEWER_OUTPUT||path.join('test-output','mobile-viewer-'+Date.now()));await fs.mkdir(output,{recursive:true});
const project=blankProject();project.title='The grounds and aerial tour';project.startScene='a';
const first=newScene('a','North graveyard and the surrounding grounds','scan/lod-meta.json'),second=newScene('b','Inside the historic church','scan/lod-meta.json');
second.modes=['fly'];
first.viewpoints=Array.from({length:12},(_,i)=>({...first.viewpoints[0],id:i?'view-'+i:'start',name:'The grounds · view '+(i+1),description:'Explore the church and its surrounding landscape.',position:[i*.1,1.7,3]}));
// A voxel floor to walk on, served as the pair a scene's collider names.
const floor=floorVoxels().octree(),floorJson=JSON.stringify(floor.metadata),floorBin=Buffer.from(floor.buffer);
first.collider='floor.voxel.json';first.modes=['jumps','fly','explore'];
for(const view of first.viewpoints)view.extendedDescription={enabled:true,richText:plainTextDocument(('The church and its grounds have a long history.\n\n').repeat(12)),links:[{id:'interior',label:'Explore the interior',sceneId:'b'}]};
project.scenes=[first,second];
const {files}=sogLodFixture();
const {startServer}=createRequire(import.meta.url)('../desktop/server.cjs'),server=await startServer({root:path.resolve(process.env.SPARK_TEST_VIEWER_ROOT||'dist')}),url=server.url+'?diagnostics=1'+(testRenderer==='webgpu'?'':'&radixBackend=webgpu-gl');
// The browser's own log goes beside the screenshots (and into the CI artifact), for a page that stops drawing.
const browser=watchBrowser(await launchWithRenderer(chromium,{channel:process.env.SPARK_TEST_BROWSER_CHANNEL||'msedge',headless:true,args:['--enable-webgl','--enable-unsafe-swiftshader','--use-angle=swiftshader','--enable-logging','--v=0','--log-file='+path.join(output,'browser.log')]}));
const checks=[];
async function serveFixture(page,tour=project){
 await page.route('**/config/tour.json',route=>route.fulfill({json:tour}));
 await page.route('**/config/hosting.json',route=>route.fulfill({json:{}}));
 await page.route('**/floor.voxel.json',route=>route.fulfill({contentType:'application/json',body:floorJson}));
 await page.route('**/floor.voxel.bin',route=>route.fulfill({contentType:'application/octet-stream',body:floorBin}));
 await page.route('**/scan/**',route=>{
  const file=new URL(route.request().url()).pathname.split('/scan/')[1],body=files[file];
  return body?route.fulfill({contentType:file.endsWith('.json')?'application/json':'image/webp',body:Buffer.from(body)}):route.fulfill({status:404});
 });
}
async function observeSceneClicks(page){
 await page.evaluate(()=>{
  const runtime=window.tourRuntime,click=runtime.click.bind(runtime);
  window.sceneClicks=0;
  runtime.click=event=>{window.sceneClicks++;return click(event);};
 });
}
try{
 for(const [name,size] of [['portrait',{width:390,height:844}],['landscape',{width:844,height:390}],['small-phone',{width:320,height:568}]]){
  const context=await browser.newContext({viewport:size,hasTouch:true,isMobile:true,deviceScaleFactor:1});
  const page=await context.newPage();page.setDefaultTimeout(60000);
  await serveFixture(page);
  await page.goto(url);await page.getByRole('heading',{name:project.title,exact:true}).waitFor();
  await page.getByRole('button',{name:'Enter tour',exact:true}).scrollIntoViewIfNeeded();
  await page.screenshot({path:path.join(output,name+'-title.png')});
  await enterTour(page,{label:'start 1',output,browser});
  await page.waitForFunction(()=>window.tourRuntime?.ready&&!window.tourRuntime.loading);
  await checkRenderer(page,name);
  await page.getByRole('button',{name:'About this view',exact:true}).waitFor();
  const toggle=page.getByRole('button',{name:'More',exact:true}),toggleBox=await toggle.boundingBox(),glyphBox=await toggle.locator('svg').boundingBox();assert.ok(Math.abs(toggleBox.x+toggleBox.width/2-glyphBox.x-glyphBox.width/2)<.5);assert.ok(Math.abs(toggleBox.y+toggleBox.height/2-glyphBox.y-glyphBox.height/2)<.5);
  assert.equal(await page.locator('.viewer-header,.pointer-help,.viewer-bottom').count(),0);
  assert.equal(await page.evaluate(()=>document.elementFromPoint(innerWidth/2,innerHeight*.45)?.tagName),'CANVAS');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(size.width<380){await page.getByRole('button',{name:/Show all views$/}).click();await page.getByRole('button',{name:'Go to view: '+first.viewpoints[1].name}).click();await page.keyboard.press('Escape');}else await page.getByRole('button',{name:'Next view',exact:true}).click();
  await page.waitForFunction(()=>window.tourRuntime.currentViewpoint==='view-1');
  await page.screenshot({path:path.join(output,name+'-scene.png')});
  await page.getByRole('button',{name:'About this view',exact:true}).click();
  const details=page.getByRole('complementary',{name:'Viewpoint details',exact:true});await details.waitFor();
  const detailsBox=await details.boundingBox();assert.ok(detailsBox.y>=0&&detailsBox.y+detailsBox.height<=size.height);
  await details.getByRole('button',{name:'Explore the interior',exact:true}).scrollIntoViewIfNeeded();
  await details.getByRole('button',{name:'Collapse viewpoint details',exact:true}).click();
  await page.getByRole('button',{name:'About this view',exact:true}).waitFor();
  await page.getByRole('button',{name:'More',exact:true}).click();
  const menu=page.getByRole('dialog',{name:'More',exact:true});await menu.waitFor();await menu.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));assert.equal(await page.evaluate(()=>window.tourRuntime.blocked),true);
  assert.ok(await menu.evaluate(el=>el.scrollWidth<=el.clientWidth));
  const home=menu.getByRole('button',{name:'Home',exact:true});
  const homeBox=await home.boundingBox();assert.ok(homeBox.y>=0&&homeBox.y+homeBox.height<=size.height);
  assert.equal(await home.textContent(),'Home');
  assert.equal(await page.getByLabel('Touch movement pad',{exact:true}).count(),0);
  await page.screenshot({path:path.join(output,name+'-menu.png')});
  await menu.getByRole('button',{name:'Settings',exact:true}).click();
  const settings=page.getByRole('dialog',{name:'Viewing settings',exact:true});await settings.waitFor();
  await expect(settings.getByRole('group',{name:'Movement mode'})).toHaveCount(0);
  await settings.getByLabel('Mobile controls',{exact:true}).selectOption('off');await settings.getByLabel('Mobile controls',{exact:true}).selectOption('on');
  await expect(settings).toBeVisible();
  await page.screenshot({path:path.join(output,name+'-settings.png')});
  await observeSceneClicks(page);
  const outside={x:Math.floor(size.width/2),y:size.height-4};
  await page.touchscreen.tap(outside.x,outside.y);
  await expect(settings).toBeHidden();await expect(toggle).toBeFocused();
  await page.waitForFunction(()=>!window.tourRuntime.blocked);
  assert.equal(await page.evaluate(()=>window.sceneClicks),0,'the tap that dismisses Settings never reaches the tour');
  await page.touchscreen.tap(size.width/2,Math.floor(size.height*.45));
  await page.waitForFunction(()=>window.sceneClicks===1);
  const handle=page.getByRole('button',{name:'Movement and views',exact:true});await expect(handle).toHaveAttribute('aria-expanded','false');await handle.click();
  await page.getByRole('group',{name:'Movement mode'}).getByRole('button',{name:'Free fly',exact:true}).click();
  await page.waitForFunction(()=>window.tourRuntime.mode==='fly'&&!window.tourRuntime.blocked);
  const pad=page.getByLabel('Touch movement pad',{exact:true});await pad.waitFor();
  assert.equal(await pad.textContent(),'');
  const padBox=await pad.boundingBox(),upBox=await page.getByRole('button',{name:'Fly up',exact:true}).boundingBox();
  assert.ok(padBox.y+padBox.height<=size.height&&padBox.y>=size.height-180);
  assert.ok(upBox.y>=size.height-200&&upBox.x>size.width/2);
  // README 5.1/5.2: the pad and the actions sit 14 px above the bottom row's line in portrait, 16 px up beside it in landscape.
  const padLine=name==='landscape'?size.height-16:(await handle.boundingBox()).y-14,actionsBox=await page.locator('.touch-actions').boundingBox();
  assert.ok(Math.abs(padBox.y+padBox.height-padLine)<=1,'pad bottom '+(padBox.y+padBox.height)+' expected '+padLine);
  assert.ok(Math.abs(actionsBox.y+actionsBox.height-padLine)<=1,'actions bottom '+(actionsBox.y+actionsBox.height)+' expected '+padLine);
  const before=await page.evaluate(()=>window.tourRuntime.rig.position.toArray());
  const touch=await context.newCDPSession(page);await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:padBox.x+padBox.width*.5,y:padBox.y+padBox.height*.2,radiusX:2,radiusY:2}]});
  await page.waitForTimeout(350);assert.equal(await pad.getAttribute('data-active'),'true');const heldKnob=await pad.locator('.touch-stick').boundingBox();assert.ok(heldKnob.y+heldKnob.height/2<padBox.y+padBox.height/2-6);await page.screenshot({path:path.join(output,name+'-joystick-held.png')});await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await touch.detach();await page.waitForTimeout(50);assert.equal(await pad.getAttribute('data-active'),'false');const restingKnob=await pad.locator('.touch-stick').boundingBox();assert.ok(Math.abs(restingKnob.x+restingKnob.width/2-padBox.x-padBox.width/2)<.5&&Math.abs(restingKnob.y+restingKnob.height/2-padBox.y-padBox.height/2)<.5);assert.equal(await page.evaluate(()=>window.tourRuntime.touch.length()),0);
  await expect(handle).toHaveAttribute('aria-expanded','false');await handle.click();
  const after=await page.evaluate(()=>window.tourRuntime.rig.position.toArray());assert.ok(after.some((n,i)=>Math.abs(n-before[i])>.02));
  await page.screenshot({path:path.join(output,name+'-drone.png')});
  await page.getByRole('group',{name:'Movement mode'}).getByRole('button',{name:'Walk',exact:true}).click();await page.waitForFunction(()=>window.tourRuntime.mode==='explore'&&!window.tourRuntime.preparingMode&&!window.tourRuntime.blocked);
  for(const label of ['Jump','Crouch']){const box=await page.getByRole('button',{name:label,exact:true}).boundingBox();assert.ok(box.y>=size.height-200&&box.y+box.height<=size.height&&box.width>=44&&box.height>=44);}
  const dockBox=await page.getByRole('navigation',{name:'Movement and views'}).boundingBox();
  for(const target of [pad,page.getByRole('button',{name:'Jump'}),page.getByRole('button',{name:'Crouch'})]){const b=await target.boundingBox();assert.ok(b.x+b.width<=dockBox.x||b.x>=dockBox.x+dockBox.width||b.y+b.height<=dockBox.y||b.y>=dockBox.y+dockBox.height);}
  await page.getByRole('button',{name:/Show all views$/}).click();await page.getByRole('button',{name:'Go to view: '+first.viewpoints[0].name,exact:true}).click();await expect(page.getByRole('button',{name:'Walk',exact:true})).toHaveAttribute('aria-pressed','true');await page.keyboard.press('Escape');
  await page.screenshot({path:path.join(output,name+'-walk.png')});
  const pick=page.getByRole('button',{name:/^Scenes\. You are in/});await pick.click();
  const sceneDialog=page.getByRole('dialog',{name:'Scenes',exact:true});await expect(sceneDialog.getByRole('button',{name:/you are here$/})).toBeFocused();
  assert.equal(await sceneDialog.locator('ul').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),name==='landscape'?3:2);
  const lastCard=sceneDialog.locator('li button').last();await lastCard.focus();await lastCard.press('Tab');await expect(sceneDialog.getByRole('button',{name:'Close scenes'})).toBeFocused();
  await page.keyboard.press('Escape');await expect(sceneDialog).toBeHidden();await expect(pick).toBeFocused();await pick.click();await expect(sceneDialog.getByRole('button',{name:/you are here$/})).toBeFocused();
  await sceneDialog.getByRole('button',{name:second.name+', scene 2 of 2'}).click();
  await page.waitForFunction(()=>window.tourRuntime.active?.id==='b'&&window.tourRuntime.ready&&!window.tourRuntime.loading);
  await expect(page.locator('.mode-only')).toHaveText('Free fly');await expect(page.getByRole('group',{name:'Views',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'More',exact:true}).click();assert.equal(await menu.getByRole('group',{name:'Views',exact:true}).count(),0);await page.getByRole('button',{name:'Close',exact:true}).press('Escape');await menu.waitFor({state:'hidden'});
  assert.equal(await page.getByRole('button',{name:'More',exact:true}).evaluate(el=>document.activeElement===el),true);
  assert.equal(await page.evaluate(()=>document.elementFromPoint(innerWidth/2,innerHeight*.45)?.tagName),'CANVAS');
  checks.push('Mobile '+name+': clear central view, story, controls, outside Settings tap and focus, restored scene interaction, touch movement, scene change and keyboard recovery');
  console.log('PASS '+checks.at(-1));
  await context.close();
 }
 // Scene cards follow tour order, including keyboard navigation through filtered results.
 for (const [count,shade] of [[1,.26],[2,.26],[3,0],[24,.7],[40,.26]]) {
  const page=await browser.newPage({viewport:{width:1280,height:800}});
  const sample=structuredClone(project);
  sample.appearance={glassShade:shade};
  sample.scenes=Array.from({length:count},(_,i)=>newScene('stop-'+i,
   i<4?'House '+(i+1):'Shore '+(i+1),'scan/lod-meta.json'));
  sample.startScene=sample.scenes[0].id;
  await serveFixture(page,sample);await page.goto(url);
  await enterTour(page,{label:'start 2',output,browser});
  await page.waitForFunction(()=>window.tourRuntime?.ready&&!window.tourRuntime.loading);
  const pick=page.getByRole('button',{name:/^Scenes\. You are in/});
  if(count===1){await expect(pick).toHaveCount(0);await expect(page.locator('.scene-trigger')).toHaveText(/House 1/);}
  else {
   await pick.click();
   const panel=page.getByRole('dialog',{name:'Scenes',exact:true}),cards=panel.locator('.scene-card');
   await expect(cards).toHaveCount(count);await expect(cards.first()).toBeFocused();
   await expect(cards.first()).toHaveAttribute('aria-current','true');
   await expect(page.getByRole('navigation',{name:'Movement and views'})).toBeVisible();
   assert.equal(Math.round((await panel.boundingBox()).width),count===2?438:648);
   assert.equal(Math.round((await cards.first().boundingBox()).width),200);
   await panel.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished)));
   const triggerBox=await pick.boundingBox(),panelBox=await panel.boundingBox();
   assert.equal(Math.round(panelBox.y-triggerBox.y-triggerBox.height),8);
   await expect(cards.first().locator('.scene-picture svg')).toBeVisible();
   await cards.first().press('End');await expect(cards.last()).toBeFocused();
   await cards.last().press('Home');await expect(cards.first()).toBeFocused();
   if(count>3){await cards.first().press('ArrowDown');await expect(cards.nth(3)).toBeFocused();}
   const filter=panel.getByRole('searchbox',{name:'Find a scene'});
   if(count>12){
    await filter.fill('HoUsE');await expect(cards).toHaveCount(4);
    await expect(panel.locator('[aria-live]')).toHaveText('4 of '+count);
    await filter.fill('zz');await expect(panel.getByText('No scene has that name.')).toBeVisible();
    await filter.press('Escape');await expect(pick).toBeFocused();await pick.click();await expect(filter).toHaveValue('');
   }else await expect(filter).toHaveCount(0);
   await cards.first().click();await expect(panel).toBeHidden();await expect(pick).toBeFocused();
   await pick.click();await panel.getByRole('button',{name:'Close scenes'}).click();await expect(pick).toBeFocused();
   await pick.click();await pick.click();await expect(panel).toBeHidden();
   await pick.click();await page.mouse.click(1150,500);await expect(panel).toBeHidden();await expect(pick).toBeFocused();
  }
  await page.close();
 }
 checks.push('Scene cards: 1, 2, 3, 24 and 40 scenes, dimensions, filter, fallback, keyboard and dismissal');
 console.log('PASS '+checks.at(-1));
 // Hold the fixture's collision response until the visitor releases the pending mode.
 {
  const p=await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'});
  const tour=structuredClone(project);tour.scenes[0].viewpoints=tour.scenes[0].viewpoints.slice(0,9);
  await serveFixture(p,tour);
  let release;const held=new Promise(resolve=>{release=resolve;});
  await p.route('**/floor.voxel.bin',async route=>{await held;await route.fulfill({contentType:'application/octet-stream',body:floorBin});});
  try {
   await p.goto(url);await enterTour(p,{label:'start 3',output,browser});
   const dock=p.getByRole('navigation',{name:'Movement and views'});
   const fly=dock.getByRole('button',{name:'Free fly',exact:true});
   await fly.click();await expect(fly).toHaveAttribute('aria-busy','true');
   await expect(dock.getByRole('button',{name:'Viewpoints',exact:true})).toHaveAttribute('aria-pressed','true');
   await expect(p.locator('.status')).toHaveText(/^Getting Free fly ready · \d+%$/);
   await expect(fly.locator('.mode-progress')).toBeVisible();await expect(fly).toHaveCSS('animation-name','none');
   await fly.click();await expect(fly).not.toHaveAttribute('aria-busy','true');
   await dock.getByRole('button',{name:'Next view'}).click();
   await dock.getByRole('button',{name:/^View 2 of 9:/}).click();
   const reel=p.getByRole('group',{name:'All views'});
   await expect(reel.getByRole('button')).toHaveCount(9);await expect(reel.getByRole('button').nth(1)).toHaveAttribute('aria-pressed','true');
   await reel.getByRole('button').last().click();await expect(reel).toBeVisible();await p.keyboard.press('Escape');
   await dock.getByRole('button',{name:'Next view'}).click();await expect(dock.getByRole('button',{name:/^View 1 of 9:/})).toBeVisible();
   await p.setViewportSize({width:959,height:800});await expect(dock.locator('.view-name')).toHaveCSS('max-width','96px');
   await p.setViewportSize({width:779,height:800});await expect(dock.locator('.view-name')).toBeHidden();
   await expect(fly).toBeVisible();await expect(fly.locator('span').first()).toBeHidden();
  } finally {release();await p.close();}
  checks.push('Nine-view stepper, reel, wrap, desktop breakpoints and reduced-motion pending progress');
  console.log('PASS '+checks.at(-1));
 }
 // Desktop help remains reachable beside the dock at each pointer breakpoint.
 for (const width of [1024,1199,1280]) {
  const p=await browser.newPage({viewport:{width,height:800}});
  await serveFixture(p);await p.goto(url);await enterTour(p,{label:'start 4',output,browser});
  const pointer=p.getByRole('group',{name:'Pointer and help'}),help=pointer.getByRole('button',{name:'Help'});
  await expect(pointer.getByRole('button')).toHaveCount(1);assert.equal(Math.round((await help.boundingBox()).width),34);
  await p.getByRole('button',{name:'Walk',exact:true}).click();
  await pointer.getByRole('button',{name:'Mouse look'}).waitFor();
  await help.click();const card=p.getByRole('complementary',{name:'How to move · Walk'});
  await expect(card).toBeVisible();await p.keyboard.press('Escape');await expect(help).toBeFocused();
  await pointer.getByRole('button',{name:'Mouse look'}).click();await p.waitForFunction(()=>!!document.pointerLockElement);
  const note=await p.locator('.mouse-captured-hint').boundingBox();
  const row=await p.locator('.viewer-navigation-dock,.navigation-dock').boundingBox();
  assert.ok(note.x>=row.x+row.width||note.y+note.height<=row.y,'note clears dock at '+width);
  assert.equal(Math.round(800-note.y-note.height),width<1200?70:16);
  await p.evaluate(()=>document.exitPointerLock());await p.waitForFunction(()=>!document.pointerLockElement);
  await help.click();await card.getByRole('button',{name:'Show me around'}).click();
  const guide=p.getByRole('region',{name:'Tour guide'});await guide.getByRole('button',{name:'Next',exact:true}).click();
  await guide.getByRole('button',{name:'Try mouse look'}).click();await expect(p.locator('.guide-practice-hint')).toBeVisible();
  await p.close();
 }
 checks.push('Pointer controls, help focus, captured note and guide practice at 1024, 1199 and 1280');
 console.log('PASS '+checks.at(-1));
 // On desktop the guide leaves the bottom row and the view's caption as they are.
 {
  const p=await browser.newPage({viewport:{width:1280,height:800}});
  await serveFixture(p);await p.goto(url);await enterTour(p,{label:'start 5',output,browser});
  await p.waitForFunction(()=>window.tourRuntime?.ready&&!window.tourRuntime.loading);
  const caption=p.locator('.view-caption');await expect(caption).toHaveText(first.viewpoints[0].description);
  await p.getByRole('group',{name:'Pointer and help'}).getByRole('button',{name:'Help'}).click();await p.getByRole('button',{name:'Show me around'}).click();
  await expect(p.getByRole('region',{name:'Tour guide'})).toBeVisible();
  await expect(p.getByRole('navigation',{name:'Movement and views'})).toBeVisible();await expect(caption).toHaveText(first.viewpoints[0].description);
  await p.close();
 }
 checks.push('Desktop guide keeps the bottom row and the caption');
 console.log('PASS '+checks.at(-1));
 // While the guide is open the scenes panel can be opened (step 5 says how), so its cards must take a real pointer click (#37).
 {
  const p=await browser.newPage({viewport:{width:1280,height:900}});
  await serveFixture(p);await p.goto(url);await enterTour(p,{label:'start 6',output,browser});
  await p.waitForFunction(()=>window.tourRuntime?.ready&&!window.tourRuntime.loading);
  await p.getByRole('group',{name:'Pointer and help'}).getByRole('button',{name:'Help'}).click();await p.getByRole('button',{name:'Show me around'}).click();
  const guide=p.getByRole('region',{name:'Tour guide'});
  for(let i=0;i<3;i++)await guide.getByRole('button',{name:'Next',exact:true}).click();
  await expect(guide.getByRole('heading',{name:'Discover the stories',exact:true})).toBeVisible();
  await p.getByRole('button',{name:/^Scenes\. You are in/}).click();
  const panel=p.getByRole('dialog',{name:'Scenes',exact:true}),card=panel.getByRole('button',{name:second.name+', scene 2 of 2'});
  await expect(card).toBeVisible();
  const box=await card.boundingBox(),hit=await p.evaluate(({x,y})=>{const el=document.elementFromPoint(x,y);return {inCard:!!el?.closest('.scene-card'),in:el?.closest('.viewer-guide')?'viewer-guide':el?.tagName};},{x:box.x+box.width/2,y:box.y+box.height/2});
  await p.screenshot({path:path.join(output,'desktop-guide-scenes-open.png')});
  assert.ok(hit.inCard,'the scene card takes the pointer while the guide is open, not '+hit.in);
  await card.click({timeout:5000});
  await p.waitForFunction(()=>window.tourRuntime.active?.id==='b'&&window.tourRuntime.ready&&!window.tourRuntime.loading);
  await p.close();
 }
 checks.push('Desktop guide: scene cards in the open scenes panel take a pointer click');
 console.log('PASS '+checks.at(-1));
 // With the desktop scenes panel open, a click on a control both closes the panel and acts; a click on the scene only closes it.
 {
  const p=await browser.newPage({viewport:{width:1280,height:800}});
  await serveFixture(p);await p.goto(url);await enterTour(p,{label:'start 7',output,browser});
  await p.waitForFunction(()=>window.tourRuntime?.ready&&!window.tourRuntime.loading);await observeSceneClicks(p);
  const pick=p.getByRole('button',{name:/^Scenes\. You are in/}),panel=p.getByRole('dialog',{name:'Scenes',exact:true});
  const walk=p.getByRole('group',{name:'Movement mode'}).getByRole('button',{name:'Walk',exact:true});
  await pick.click();await expect(panel).toBeVisible();
  await walk.click();await expect(panel).toBeHidden();
  await p.waitForFunction(()=>window.tourRuntime.mode==='explore'&&!window.tourRuntime.preparingMode);await expect(walk).toHaveAttribute('aria-pressed','true');
  const pose=()=>p.evaluate(()=>{const r=window.tourRuntime;return [...r.rig.position.toArray(),...r.camera.quaternion.toArray()].map(n=>Math.round(n*1e4));});
  await pick.click();await expect(panel).toBeVisible();const before=await pose();
  await p.mouse.click(900,560);await expect(panel).toBeHidden();await expect(pick).toBeFocused();
  await p.waitForTimeout(1200);assert.deepEqual(await pose(),before,'the closing click does not move or turn the visitor');
  assert.equal(await p.evaluate(()=>window.sceneClicks),0,'the closing click never reaches the scene');
  await p.close();
 }
 checks.push('Desktop scenes panel: one click on Walk closes it and walks; one click on the scene only closes it');
 console.log('PASS '+checks.at(-1));
 // A failed collider and a missing scene exercise visitor-facing errors independently.
 {
  const p=await browser.newPage({viewport:{width:1280,height:800}}),sample=structuredClone(project);
  sample.scenes[0].collider='missing.voxel.json';sample.scenes[1].source='second/lod-meta.json';
  let repair=false,requests=0;const warnings=[];p.on('console',m=>{if(m.type()==='info')warnings.push(m.text());});
  await serveFixture(p,sample);
  await p.route('**/second/**',r=>{
   requests++;const file=new URL(r.request().url()).pathname.split('/second/')[1];
   return repair&&files[file]?r.fulfill({body:Buffer.from(files[file]),contentType:file.endsWith('.json')?'application/json':'image/webp'}):r.fulfill({status:404,body:''});
  });
  await p.goto(url);await enterTour(p,{label:'start 8',output,browser});
  const modes=p.getByRole('group',{name:'Movement mode'}),status=p.locator('.status');
  await modes.getByRole('button',{name:'Walk'}).click();await expect(status).toHaveText('Walk isn’t available in this scene.');
  await expect(status).not.toHaveClass(/\berror\b/);
  await expect(status.locator('button')).toHaveCount(0);await expect(modes.getByRole('button',{name:'Viewpoints'})).toHaveAttribute('aria-pressed','true');
  await expect(status).toBeHidden({timeout:7000});
  await modes.getByRole('button',{name:'Walk'}).click();await expect(status).toBeVisible();
  await modes.getByRole('button',{name:'Viewpoints'}).click();await expect(status).toBeHidden();
  await p.getByRole('button',{name:/^Scenes\. You are in/}).click();await p.getByRole('dialog',{name:'Scenes',exact:true}).getByRole('button',{name:second.name+', scene 2 of 2'}).click();
  await expect(status).toContainText('Couldn’t open '+second.name+'.',{timeout:30000});await expect(status).toHaveClass(/\berror\b/);
  assert.ok(warnings.some(line=>line.includes('second/lod-meta.json')),'console retains the failed scene URL');
  const attempts=requests;repair=true;await status.getByRole('button',{name:'Try again'}).click();
  await p.waitForFunction(()=>window.tourRuntime.ready&&window.tourRuntime.active.id==='b');
  assert.ok(requests>attempts);await expect(status).toBeHidden();await p.close();
 }
 checks.push('Visitor refusal, six-second expiry, next mode, scene failure, technical warning and successful retry');
 console.log('PASS '+checks.at(-1));
 // Check the handle with touch input, a delayed collider and simulated safe-area insets.
 for (const [width,height] of [[390,844],[844,390],[375,667]]) {
  const landscape=width>height, bottom=landscape?21:34, left=landscape?47:0, top=landscape?0:47;
  const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  const p=await context.newPage();await serveFixture(p);
  let release;const held=new Promise(resolve=>{release=resolve;});
  await p.route('**/floor.voxel.bin',async r=>{await held;await r.fulfill({contentType:'application/octet-stream',body:floorBin});});
  try{
   await p.goto(url);await enterTour(p,{label:'start 9',output,browser});
   await p.addStyleTag({content:'.viewer-compact{--nav-top:'+top+'px;--nav-bottom:'+bottom+'px;--nav-left:'+left+'px;--nav-right:0px}'});
   const handle=p.getByRole('button',{name:'Movement and views',exact:true}),row=p.locator('#movement-and-views');
   const walk=p.getByRole('button',{name:'Walk',exact:true}),fly=p.getByRole('button',{name:'Free fly',exact:true});
   // The dock appears once the scene has loaded; on software WebGPU in CI that can take well over the default five seconds.
   await expect(handle).toHaveAttribute('aria-expanded','true',{timeout:90000});await expect(walk).toBeVisible();
   const atStart=await handle.boundingBox();assert.ok(atStart.height>=(landscape?40:44)&&atStart.width>=36);
   assert.ok(atStart.x>=left&&atStart.y+atStart.height<=height-bottom);
   await expect(row).toHaveCSS('transition-duration','0s');
   const tapScene=()=>p.touchscreen.tap(width/2,Math.floor(height*.42));
   await tapScene();await expect(handle).toHaveAttribute('aria-expanded','false',{timeout:400});
   await expect(row).toHaveAttribute('inert','');await expect(row).toHaveCSS('visibility','hidden',{timeout:400});
   await expect(p.locator('.view-caption')).toBeHidden();
   await handle.tap();await expect(walk).toBeVisible();
   const after=await handle.boundingBox();assert.ok(Math.abs(after.x-atStart.x)<=.5&&Math.abs(after.y-atStart.y)<=.5);
   // A touch screen keeps :hover after a tap; the redesign's controls must not look half-chosen because of it.
   assert.equal(await p.evaluate(()=>matchMedia('(hover: none)').matches),true);
   {const glass=await p.getByRole('button',{name:/^Scenes\. You are in/}).evaluate(el=>getComputedStyle(el).backgroundColor);
    const tapped=row.getByRole('button',{name:/ all views$/});await tapped.tap();await tapped.tap();
    // The pressed look fades out; a slow machine was still mid-fade after a fixed 400 ms. Wait for the end state.
    await expect.poll(()=>tapped.evaluate(el=>getComputedStyle(el).backgroundColor),{timeout:15000,message:'a tapped row button keeps no hover look on a touch screen'}).toBe('rgba(0, 0, 0, 0)');
    await handle.tap();await handle.tap();await expect(walk).toBeVisible();
    await p.waitForTimeout(400);assert.equal(await handle.evaluate(el=>getComputedStyle(el).backgroundColor),glass,'the tapped handle keeps its glass');}
   if(width===375){await expect(row.getByRole('button',{name:'Next view'})).toHaveCount(0);assert.ok((await row.boundingBox()).x>=12);}
   await fly.tap();await expect(fly).toHaveAttribute('aria-busy','true');await tapScene();
   await expect(handle).toHaveAttribute('aria-busy','true');await expect(handle).toHaveAccessibleDescription('Getting Free fly ready');
   await expect(p.locator('.status')).toContainText('Getting Free fly ready');release();
   await expect(handle).toHaveAccessibleDescription('Now: Free fly');await expect(handle).toHaveAttribute('aria-expanded','false');
   await handle.press('Enter');await handle.press('Shift+Tab');assert.ok(await row.evaluate(el=>el.contains(document.activeElement)));
   await p.locator('canvas').first().dispatchEvent('pointerdown',{pointerType:'pen'});await expect(handle).toHaveAttribute('aria-expanded','true');
   await walk.tap();await expect(walk).toHaveAttribute('aria-pressed','true');
   const pad=p.getByLabel('Touch movement pad',{exact:true}),actions=p.locator('.touch-actions'),c=await context.newCDPSession(p);
   const padBefore=await pad.boundingBox(),actionsBefore=await actions.boundingBox();
   assert.ok(padBefore.x>=left&&padBefore.y+padBefore.height<=height-bottom);
   await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:padBefore.x+36,y:padBefore.y+30}]});
   await c.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:padBefore.x+36,y:padBefore.y+15}]});
   await expect(handle).toHaveAttribute('aria-expanded','false');
   assert.deepEqual(await pad.boundingBox(),padBefore);assert.deepEqual(await actions.boundingBox(),actionsBefore);
   await expect(p.locator('.compact-viewer-header')).toHaveCSS('opacity','1');
   await c.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await c.detach();
   const picker=p.getByRole('button',{name:/^Scenes\. You are in/});
   await picker.tap();const sheet=p.getByRole('dialog',{name:'Scenes'}),rect=await sheet.boundingBox();
   assert.ok(rect.x>=left&&rect.y>=top&&rect.y+rect.height<=height-bottom+1);
   await sheet.getByRole('button',{name:second.name+', scene 2 of 2'}).tap();
   await expect(handle).toHaveAttribute('aria-expanded','true');await expect(p.locator('.mode-only')).toHaveText('Free fly');
   await tapScene();await p.getByRole('button',{name:'More',exact:true}).tap();
   const more=p.getByRole('dialog',{name:'More'});await expect(more.locator('nav button')).toHaveText(['Full screen','Home','Help','Settings']);
   await more.getByRole('button',{name:'Help'}).tap();
   const guide=p.getByRole('region',{name:'Tour guide'});
   await expect(handle).toHaveAttribute('aria-expanded','true');await expect(guide).toBeVisible();
   for(let i=0;i<4;i++)await guide.getByRole('button',{name:'Next',exact:true}).tap();
   await expect(picker).toHaveClass(/guide-highlight/);
   const g=await guide.boundingBox(),r=await row.boundingBox(),h=await p.locator('.compact-viewer-header').boundingBox();
   assert.ok(g.y>=h.y+h.height&&g.y+g.height<=r.y,'guide stays between the rows');
   if(landscape)assert.ok(g.x>=width/2&&Math.abs(width-g.x-g.width-10)<=1&&g.width<=380,'landscape guide sits at the top right, at most 380 px wide');
  }finally{release();await context.close();}
 }
 {
  const p=await browser.newPage({viewport:{width:690,height:700},hasTouch:false});
  await serveFixture(p);await p.goto(url);await enterTour(p,{label:'start 10',output,browser});
  const handle=p.getByRole('button',{name:'Movement and views',exact:true});await handle.waitFor();
  await p.mouse.move(330,300);await p.mouse.down();await p.mouse.move(380,300);await p.mouse.up();
  await expect(handle).toHaveAttribute('aria-expanded','true');await p.setViewportSize({width:1280,height:800});await expect(handle).toHaveCount(0);await p.close();
 }
 checks.push('Phone handle: touch, pen, keyboard, safe areas, pending collider, pad, guide, scene arrival, narrow mouse window');
 console.log('PASS '+checks.at(-1));
 // A user-opened story remains open across orientation changes.
 const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 await serveFixture(page);
 await page.goto(url);await enterTour(page,{label:'start 11',output,browser});await page.getByRole('button',{name:'About this view',exact:true}).click();await page.setViewportSize({width:844,height:390});await page.getByRole('complementary',{name:'Viewpoint details',exact:true}).waitFor();
 await page.screenshot({path:path.join(output,'landscape-story.png')});checks.push('Expanded story survives orientation change');console.log('PASS '+checks.at(-1));await page.close();
 const desktop=await browser.newPage({viewport:{width:1440,height:900}});
 await serveFixture(desktop);
 await desktop.goto(url);await enterTour(desktop,{label:'start 12',output,browser});await desktop.waitForFunction(()=>window.tourRuntime?.ready);
 const tools=desktop.getByRole('navigation',{name:'Tour tools'}),navigation=desktop.getByRole('navigation',{name:'Tour navigation'}),dock=desktop.getByRole('navigation',{name:'Movement and views'});
 const home=tools.getByRole('button',{name:'Home'}),settingsButton=tools.getByRole('button',{name:'Settings'}),settings=desktop.getByRole('dialog',{name:'Viewing settings'});
 await expect(home).toBeVisible();assert.equal(await home.textContent(),'');
 await expect(navigation.getByRole('button',{name:'Scenes. You are in '+first.name+', 1 of 2'})).toBeVisible();
 await expect(dock.getByRole('group',{name:'Movement mode'})).toBeVisible();
 await expect(dock.getByRole('group',{name:'Views'})).toBeVisible();
 assert.ok((await dock.boundingBox()).width<=900,'the dock stays compact even with many viewpoints');
 await dock.getByRole('button',{name:/Show all views$/}).click();
 const viewpoint=desktop.getByRole('button',{name:'Go to view: '+first.viewpoints[1].name,exact:true});
 await viewpoint.click();
 await desktop.waitForFunction(()=>window.tourRuntime.currentViewpoint==='view-1');
 await expect(viewpoint).toHaveAttribute('aria-pressed','true');await desktop.keyboard.press('Escape');
 await desktop.screenshot({path:path.join(output,'desktop-scene.png')});
 await settingsButton.focus();await desktop.keyboard.press('Enter');
 await expect(settings.getByRole('button',{name:'Close settings'})).toBeFocused();
 await desktop.keyboard.press('Tab');assert.ok(await settings.evaluate(el=>el.contains(document.activeElement)));
 await desktop.keyboard.press('Escape');await expect(settings).toBeHidden();await expect(settingsButton).toBeFocused();
 await settingsButton.click();await desktop.screenshot({path:path.join(output,'desktop-settings.png')});
 await observeSceneClicks(desktop);
 await desktop.mouse.click(700,400);await expect(settings).toBeHidden();await expect(settingsButton).toBeFocused();
 await desktop.waitForFunction(()=>!window.tourRuntime.blocked);
 assert.equal(await desktop.evaluate(()=>window.sceneClicks),0);
 await desktop.mouse.click(700,400);await desktop.waitForFunction(()=>window.sceneClicks===1);
 await navigation.getByRole('button',{name:/^Scenes\. You are in/}).click();await desktop.getByRole('button',{name:second.name+', scene 2 of 2'}).click();
 await desktop.waitForFunction(()=>window.tourRuntime.active?.id==='b'&&window.tourRuntime.ready);
 await expect(dock.getByRole('group',{name:'Views'})).toHaveCount(0);
 await home.click();await expect(desktop.getByRole('button',{name:'Enter tour'})).toBeVisible();
 const titleSettings=desktop.getByRole('button',{name:'Settings',exact:true});
 await titleSettings.click();await desktop.mouse.click(700,400);await expect(settings).toBeHidden();await expect(titleSettings).toBeFocused();
 checks.push('Desktop: icon-only Home, grouped navigation, scene and viewpoint actions, Settings focus, Escape and outside dismissal, scene interaction resumes');console.log('PASS '+checks.at(-1));
 await desktop.close();

 {
  const context=await browser.newContext({viewport:{width:1280,height:800}});
  try{
   const page=await context.newPage(),tour=structuredClone(project);
   tour.scenes[0].modes=['fly','explore'];
   tour.scenes[1].modes=['fly','jumps','explore'];tour.scenes[1].collider='floor.voxel.json';
   await serveFixture(page,tour);await page.goto(url);
   await enterTour(page,{label:'start 13',output,browser});
   const modes=page.getByRole('group',{name:'Movement mode'}),chooseScene=async name=>{await page.getByRole('button',{name:/^Scenes\. You are in/}).click();await page.getByRole('dialog',{name:'Scenes'}).getByRole('button',{name:new RegExp('^'+name+', scene')}).click();};
   const at=(id,mode)=>page.waitForFunction(([id,mode])=>window.tourRuntime?.active?.id===id&&window.tourRuntime?.ready&&window.tourRuntime?.mode===mode,[id,mode]);
   await at('a','explore');await expect(modes.getByRole('button')).toHaveText(['Walk','Free fly']);
   await chooseScene(second.name);await at('b','jumps');await expect(modes.getByRole('button')).toHaveText(['Viewpoints','Walk','Free fly']);
   await modes.getByRole('button',{name:'Free fly',exact:true}).click();await at('b','fly');
   await chooseScene(first.name);await at('a','fly');
   checks.push('Visitor mode preference, Walk fallback, and explicit Free fly across scenes');
  }finally{await context.close();}
 }
 // TEMPORARY (claude/start-hang): SPARK_VR_PHONE_REPEAT repeats the phone with supported WebXR, for more samples per CI run.
 for(const [configuration,mobile] of [['missing',false],['unsupported',false],['denied',false],['insecure',false],['supported',false],['supported',true],...Array.from({length:Number(process.env.SPARK_VR_PHONE_REPEAT||0)},()=>['supported',true]),['unsupported',true]]){
  const context=await browser.newContext(mobile?{viewport:{width:390,height:844},hasTouch:true,isMobile:true}:{viewport:{width:1280,height:800}});
  await context.addInitScript(configuration=>{
   window.xrChecks=[];
   window.xrSupported=configuration==='supported'||configuration==='insecure';
   const xr=new EventTarget();
   xr.isSessionSupported=async mode=>{window.xrChecks.push(mode);if(configuration==='denied')throw new Error('Capability denied');return window.xrSupported;};
   Object.defineProperty(navigator,'xr',{value:configuration==='missing'?undefined:xr});
   if(configuration==='insecure')Object.defineProperty(window,'isSecureContext',{value:false});
  },configuration);
  const page=await context.newPage();await serveFixture(page);await page.goto(url);
  // The viewer's start ends within 45 s (START_LIMITS.viewer; its steps: adapter 8 s, XR query 3 s, WebGPU start 15 s); enterTour prints what the page was doing if Enter tour is still not usable.
  await enterTour(page,{label:(mobile?'phone':'desktop')+' with '+configuration+' WebXR'+(testRenderer?' on '+testRenderer:''),output,browser});
  await page.waitForFunction(()=>window.tourRuntime?.ready,null,{timeout:120000});
  if(mobile)await page.getByRole('button',{name:'More',exact:true}).click();
  const vr=page.getByRole('button',{name:'Enter VR',exact:true});
  if(configuration==='supported')await expect(vr).toBeVisible();else await expect(vr).toHaveCount(0);
  const queries=await page.evaluate(()=>window.xrChecks);
  // Without ?radixBackend (SPARK_TEST_RENDERER=webgpu) the renderer start asks once itself, to choose WebGL 2 for a headset without XRGPUBinding.
  const asked=['missing','insecure'].includes(configuration)?[]:['immersive-vr'];
  assert.deepEqual(queries,[...(testRenderer==='webgpu'&&configuration!=='missing'?['immersive-vr']:[]),...asked]);
  if(configuration==='supported'&&mobile)await page.screenshot({path:path.join(output,'portrait-vr-supported.png')});
  if(configuration==='supported'){
   if(mobile)await page.getByRole('button',{name:'Close',exact:true}).click();
   await page.evaluate(()=>{const r=window.tourRuntime;window.resumeScene=r.active;r.onXRInterrupted();});
   const resume=page.getByRole('button',{name:'Resume VR'});
   await expect(resume).toBeVisible();
   await page.evaluate(()=>{window.tourRuntime.enterXR=async()=>{window.resumeCalls=(window.resumeCalls||0)+1;};});
   await resume.click();
   assert.equal(await page.evaluate(()=>window.resumeCalls),1);
   await page.getByRole('button',{name:'Continue in browser'}).click();
   await expect(resume).toHaveCount(0);
   assert.ok(await page.evaluate(()=>window.tourRuntime.active===window.resumeScene&&window.tourRuntime.ready));
  }
  if(configuration==='supported'&&!mobile){
   await page.evaluate(()=>{window.xrSupported=false;navigator.xr.dispatchEvent(new Event('devicechange'));});
   await expect(vr).toHaveCount(0);
   await page.evaluate(()=>{window.xrSupported=true;navigator.xr.dispatchEvent(new Event('devicechange'));});
   await expect(vr).toBeVisible();
  }
  checks.push((mobile?'Mobile':'Desktop')+' Enter VR visibility with '+configuration+' WebXR');console.log('PASS '+checks.at(-1));
  await context.close();
 }
 await fs.writeFile(path.join(output,'result.json'),JSON.stringify({passed:checks},null,2));
}finally{await browser.close();server.server.closeAllConnections();await new Promise(resolve=>server.server.close(resolve));}
