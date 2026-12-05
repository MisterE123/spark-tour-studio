// The visitor viewer's full screen control (src/viewer-fullscreen.ts): "Full screen" in the desktop tools and the
// welcome page, the first entry of the phone's More sheet. It shows the viewer's <main> full screen, follows
// fullscreenchange (an exit not made with the button too), keeps the Scenes panel and sheet, Settings and the More
// sheet above the full screen element (dialogs opened before full screen are raised), toggles with F outside text
// fields, and is absent where the browser has no element full screen (stubbed away, as on iPhone Safari).
// Run: npm run build && SPARK_TEST_BROWSER_CHANNEL=chrome node scripts/viewer-fullscreen-check.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {chromium} from '@playwright/test';
import {blankProject,newScene} from '../shared/project.mjs';
import {sogLodFixture} from '../tests/sog-fixtures.mjs';
const {PNG}=createRequire(import.meta.url)('pngjs');

const output=path.resolve(process.env.SPARK_TEST_VIEWER_OUTPUT||path.join('test-output','viewer-fullscreen-'+Date.now()));await fs.mkdir(output,{recursive:true});
const project=blankProject();project.title='Harbour walk';project.startScene='s0';
// Thirteen scenes or more give the Scenes panel its "Find a scene" text field.
project.scenes=Array.from({length:14},(_,i)=>{const scene=newScene('s'+i,'Harbour place '+(i+1),'scan/lod-meta.json');scene.modes=['jumps','fly'];return scene;});
// A bubble with a page, opened in full screen.
project.scenes[0].hotspots=[{id:'notes-bubble',label:'Harbour notes',position:[0,1.5,1],kind:'page',target:'notes'}];
project.pages=[{id:'notes',title:'Harbour notes',html:'',blocks:[{type:'text',text:'Boats come in at dawn.',url:''}]}];
const {files}=sogLodFixture();
const {startServer}=createRequire(import.meta.url)('../desktop/server.cjs'),server=await startServer({root:path.resolve(process.env.SPARK_TEST_VIEWER_ROOT||'dist')}),url=server.url+'?diagnostics=1';
const browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL||'msedge',headless:true,args:['--enable-webgl','--enable-unsafe-swiftshader','--use-angle=swiftshader']});

async function serveFixture(page){
 await page.route('**/config/tour.json',route=>route.fulfill({json:project}));
 await page.route('**/config/hosting.json',route=>route.fulfill({json:{}}));
 await page.route('**/scan/**',route=>{
  const file=new URL(route.request().url()).pathname.split('/scan/')[1],body=files[file];
  return body?route.fulfill({contentType:file.endsWith('.json')?'application/json':'image/webp',body:Buffer.from(body)}):route.fulfill({status:404});
 });
}
const isFull=page=>page.evaluate(()=>!!document.fullscreenElement?.matches('main.viewer'));
const waitFull=(page,on)=>page.waitForFunction(on=>!!document.fullscreenElement?.matches('main.viewer')===on,on,{timeout:10000});
/**
 * The control is on screen and actually drawn on top in full screen. Hit testing is not enough: Chrome's
 * elementFromPoint finds a dialog that the top layer paints under the full screen element. So the control's
 * pixels are compared with it hidden: a control that is drawn changes them.
 */
async function onTop(locator,what){
 await locator.waitFor();
 await locator.evaluate(()=>Promise.all(document.getAnimations().map(a=>a.finished.catch(()=>{}))));
 const page=locator.page(),box=await locator.boundingBox(),size=await page.evaluate(()=>({w:innerWidth,h:innerHeight}));
 assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=size.w+.5&&box.y+box.height<=size.h+.5,what+' is inside the screen: '+JSON.stringify(box));
 const hit=await locator.evaluate(element=>{const r=element.getBoundingClientRect();return element.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));});
 assert.ok(hit,what+' takes the pointer in full screen');
 const clip={x:Math.floor(box.x),y:Math.floor(box.y),width:Math.max(1,Math.floor(box.width)),height:Math.max(1,Math.floor(box.height))};
 const shown=PNG.sync.read(await page.screenshot({clip}));
 const handle=await locator.elementHandle(),before=await handle.evaluate(element=>{const value=element.style.visibility;element.style.visibility='hidden';return value;});
 const hidden=PNG.sync.read(await page.screenshot({clip}));
 await handle.evaluate((element,value)=>{element.style.visibility=value;},before);await handle.dispose();
 let changed=0;for(let i=0;i<shown.data.length;i+=4)if(Math.abs(shown.data[i]-hidden.data[i])+Math.abs(shown.data[i+1]-hidden.data[i+1])+Math.abs(shown.data[i+2]-hidden.data[i+2])>60)changed++;
 const fraction=changed/(shown.data.length/4);
 assert.ok(fraction>.03,what+' is drawn on top in full screen (changes '+(fraction*100).toFixed(1)+'% of its pixels)');
}
async function open(viewport,options={}){
 const context=await browser.newContext({viewport,deviceScaleFactor:1,...options});
 if(options.stub)await context.addInitScript(()=>{
  // As iPhone Safari: no element full screen, prefixed or not.
  for(const name of ['requestFullscreen','webkitRequestFullscreen'])delete Element.prototype[name];
  for(const name of ['fullscreenEnabled','webkitFullscreenEnabled'])Object.defineProperty(Document.prototype,name,{configurable:true,get:()=>false});
 });
 const p=await context.newPage();p.setDefaultTimeout(60000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await serveFixture(p);await p.goto(url);await p.getByRole('heading',{name:project.title,exact:true}).waitFor();
 return {context,page:p,errors};
}
async function enter(page){
 await page.getByRole('button',{name:'Enter tour',exact:true}).click();
 await page.waitForFunction(()=>window.tourRuntime?.ready&&!window.tourRuntime.loading);
}
const shot=(page,name)=>page.screenshot({path:path.join(output,name+'.png')});

try{
 // Desktop.
 {
  const {context,page,errors}=await open({width:1280,height:800});
  const welcome=page.locator('.title-copy').getByRole('button',{name:'Full screen',exact:true});
  assert.equal(await welcome.getAttribute('aria-pressed'),'false','welcome page: Full screen, not pressed');
  await welcome.click();await waitFull(page,true);
  await page.locator('.title-copy').getByRole('button',{name:'Exit full screen',exact:true}).waitFor();
  await shot(page,'desktop-welcome-full');
  await enter(page);
  const tools=page.getByRole('navigation',{name:'Tour tools'});
  const exitButton=tools.getByRole('button',{name:'Exit full screen',exact:true});
  assert.equal(await exitButton.getAttribute('aria-pressed'),'true','still full screen after Enter tour, the tools say so');
  await exitButton.click();await waitFull(page,false);
  const button=tools.getByRole('button',{name:'Full screen',exact:true});
  assert.equal(await button.getAttribute('aria-pressed'),'false');
  const order=await tools.getByRole('button').evaluateAll(buttons=>buttons.map(b=>b.getAttribute('aria-label')));
  assert.deepEqual(order.slice(0,3),['Home','Settings','Full screen'],'desktop tools: Home, Settings, Full screen'+(order.length>3?', Enter VR':''));

  await button.click();await waitFull(page,true);
  const pressed=tools.getByRole('button',{name:'Exit full screen',exact:true});
  assert.equal(await pressed.getAttribute('aria-pressed'),'true','pressed while full screen');
  // A tooltip goes into the full screen element, or nothing would be drawn.
  await page.mouse.move(640,400);await pressed.hover();await page.getByRole('tooltip').waitFor();
  assert.ok(await page.getByRole('tooltip').evaluate(t=>!!t.closest('main.viewer')),'the tooltip is inside the viewer');
  await page.mouse.move(640,400);

  // Scenes panel and its text field (F there types, it does not toggle).
  await page.locator('.scene-trigger').click();
  const panel=page.getByRole('dialog',{name:'Scenes'});
  await onTop(panel.getByRole('button',{name:/Harbour place 2,/}),'a scene card');
  const filter=panel.getByRole('searchbox',{name:'Find a scene'});
  await filter.focus();await page.keyboard.press('f');
  assert.equal(await filter.inputValue(),'f','F in "Find a scene" types an f');
  assert.ok(await isFull(page),'and leaves full screen alone');
  await shot(page,'desktop-full-scenes');
  await page.locator('.scene-trigger').click();await panel.waitFor({state:'detached'});

  // Settings in full screen.
  await tools.getByRole('button',{name:'Settings',exact:true}).click();
  await onTop(page.getByRole('button',{name:'Close settings',exact:true}),'Settings');
  await shot(page,'desktop-full-settings');
  await page.getByRole('button',{name:'Close settings',exact:true}).click();

  // A bubble's page in full screen.
  await page.evaluate(()=>{const r=window.tourRuntime;r.activate(r.bubbles.children[0]);});
  await onTop(page.locator('.content-modal'),'the bubble page');
  await shot(page,'desktop-full-bubble');
  await page.keyboard.press('Escape');await page.locator('.content-modal').waitFor({state:'detached'});
  assert.ok(await isFull(page),'Esc closes the bubble page; full screen stays (Playwright\'s Esc is not the browser\'s exit)');

  // An exit not made through the button: the label and state follow fullscreenchange.
  await page.evaluate(()=>document.exitFullscreen());await waitFull(page,false);
  await tools.getByRole('button',{name:'Full screen',exact:true}).waitFor();
  assert.equal(await tools.getByRole('button',{name:'Full screen',exact:true}).getAttribute('aria-pressed'),'false','state follows an exit made elsewhere');

  // F toggles when focus is not in a text field.
  await page.evaluate(()=>document.activeElement?.blur());
  await page.keyboard.press('f');await waitFull(page,true);
  await tools.getByRole('button',{name:'Exit full screen',exact:true}).waitFor();
  await page.keyboard.press('Shift+F');await waitFull(page,false);
  await page.keyboard.press('Control+f').catch(()=>{});await page.waitForTimeout(300);
  assert.equal(await isFull(page),false,'Ctrl+F is the browser\'s find, not full screen');

  // Settings opened before full screen is raised above the full screen element.
  await tools.getByRole('button',{name:'Settings',exact:true}).click();
  const close=page.getByRole('button',{name:'Close settings',exact:true});await close.waitFor();
  await page.keyboard.press('f');await waitFull(page,true);
  assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'Close settings','focus stays in Settings');
  await onTop(close,'Settings opened before full screen');
  await page.getByLabel('Movement speed multiplier').focus();await page.keyboard.press('f');await page.waitForTimeout(300);
  assert.ok(await isFull(page),'F on a form field does not toggle');
  await shot(page,'desktop-settings-raised');
  await close.click();
  await page.keyboard.press('f');await waitFull(page,false);
  // Mouse look (pointer lock on the canvas) and full screen together.
  await page.getByRole('button',{name:'Free fly',exact:true}).click();
  const look=page.getByRole('group',{name:'Pointer and help'}).getByRole('button',{name:'Mouse look'});
  await look.click();await page.waitForFunction(()=>!!document.pointerLockElement);
  await page.keyboard.press('f');await waitFull(page,true);
  const locked=await page.evaluate(()=>!!document.pointerLockElement);
  await page.evaluate(()=>document.exitPointerLock());await page.waitForFunction(()=>!document.pointerLockElement);
  await tools.getByRole('button',{name:'Exit full screen',exact:true}).click();await waitFull(page,false);
  await look.click();await page.waitForFunction(()=>!!document.pointerLockElement);
  await page.evaluate(()=>document.exitPointerLock());await page.waitForFunction(()=>!document.pointerLockElement);
  console.log('ok mouse look: F during mouse look goes full screen ('+(locked?'mouse look kept':'mouse look released')+'); mouse look starts again after');
  assert.deepEqual(errors,[],'desktop: no page errors');
  await context.close();
  console.log('ok desktop: tools and welcome page, toggles, follows an outside exit, F, Scenes, Settings and a bubble page on top');
 }

 // Phones, portrait and landscape.
 for(const [name,viewport] of [['portrait',{width:390,height:844}],['landscape',{width:844,height:390}]]){
  const {context,page,errors}=await open(viewport,{hasTouch:true,isMobile:true});
  await enter(page);
  const more=page.getByRole('button',{name:'More',exact:true});
  await more.click();
  const sheet=page.getByRole('dialog',{name:'More'}),actions=sheet.getByRole('navigation',{name:'Tour tools'});
  const first=actions.getByRole('button').first();
  assert.equal(await first.getAttribute('aria-label')??await first.textContent(),'Full screen','More: Full screen comes first');
  assert.equal(await first.getAttribute('aria-pressed'),'false');
  const box=await first.boundingBox();assert.ok(box.height>=44,'touch target at least 44 px: '+box.height);
  await shot(page,name+'-more');
  await first.tap();await waitFull(page,true);await sheet.waitFor({state:'detached'});
  await more.tap();
  const exit=sheet.getByRole('button',{name:'Exit full screen',exact:true});
  await onTop(exit,'the More sheet');
  assert.equal(await exit.getAttribute('aria-pressed'),'true');
  await shot(page,name+'-full-more');
  await sheet.getByRole('button',{name:'Settings',exact:true}).tap();
  await onTop(page.getByRole('button',{name:'Close settings',exact:true}),'Settings from More');
  await page.getByRole('button',{name:'Close settings',exact:true}).tap();
  await page.locator('.scene-trigger').tap();
  const scenes=page.getByRole('dialog',{name:'Scenes'});
  await onTop(scenes.getByRole('button',{name:'Close scenes',exact:true}),'the Scenes sheet');
  const bounds=await scenes.evaluate(d=>{const r=d.getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,h:innerHeight,w:innerWidth};});
  assert.ok(bounds.top>=0&&bounds.bottom<=bounds.h+.5&&bounds.left>=0&&bounds.right<=bounds.w+.5,'Scenes sheet within the screen: '+JSON.stringify(bounds));
  await onTop(scenes.getByRole('button',{name:/Harbour place 2,/}),'a scene card');
  await shot(page,name+'-full-scenes');
  await scenes.getByRole('button',{name:'Close scenes',exact:true}).tap();
  // The system gesture or rotation leaves full screen without the button.
  await page.evaluate(()=>document.exitFullscreen());await waitFull(page,false);
  await more.tap();await sheet.getByRole('button',{name:'Full screen',exact:true}).waitFor();
  assert.equal(await sheet.getByRole('button',{name:'Full screen',exact:true}).getAttribute('aria-pressed'),'false','More follows an outside exit');
  assert.deepEqual(errors,[],name+': no page errors');
  await context.close();
  console.log('ok phone '+name+': first in More, 44 px, More, Settings and Scenes on top and inside the screen, follows an outside exit');
 }

 // No element full screen (iPhone Safari): no control anywhere, F does nothing.
 for(const [name,viewport,options] of [['desktop',{width:1280,height:800},{}],['phone',{width:390,height:844},{hasTouch:true,isMobile:true}]]){
  const {context,page,errors}=await open(viewport,{...options,stub:true});
  assert.equal(await page.getByRole('button',{name:/full screen/i}).count(),0,name+' welcome: no full screen control');
  await enter(page);
  if(name==='phone'){await page.getByRole('button',{name:'More',exact:true}).tap();await page.getByRole('dialog',{name:'More'}).waitFor();}
  assert.equal(await page.getByRole('button',{name:/full screen/i}).count(),0,name+' tour: no full screen control');
  if(name==='phone')await shot(page,'unsupported-phone-more');
  await page.keyboard.press('Escape');await page.evaluate(()=>document.activeElement?.blur());
  await page.keyboard.press('f');await page.waitForTimeout(300);
  assert.equal(await page.evaluate(()=>document.fullscreenElement),null,name+': F does nothing');
  assert.deepEqual(errors,[],name+' without the API: no page errors');
  await context.close();
 }
 console.log('ok without the API: no control on the welcome page, in the tools or in More; F does nothing');
 console.log('PASS: viewer full screen. Screenshots: '+output);
}finally{await browser.close();server.server.closeAllConnections();await new Promise(resolve=>server.server.close(resolve));}
