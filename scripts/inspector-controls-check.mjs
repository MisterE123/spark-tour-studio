// Verify labels and interactions in the real inspector with an isolated tour.
// SPARK_TEST_BROWSER_CHANNEL=chrome node scripts/inspector-controls-check.mjs
import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
import {createServer} from 'vite';
import {openTour,standIn,tour} from './asset-check-fixture.mjs';

const server=await createServer({server:{host:'127.0.0.1',port:0,watch:{ignored:['**/test-output/**','**/artifacts/**','**/.build/**','**/release*/**']}},logLevel:'error'});
let browser;
try{
 await server.listen();
 const url='http://127.0.0.1:'+server.httpServer.address().port+'/editor.html';
 browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL||undefined});
 for(const touch of [false,true]){
  const page=await browser.newPage({hasTouch:touch,viewport:{width:1360,height:820}});
  const sample=tour(),scene=sample.scenes[0];
  sample.appearance={glassShade:touch ? .55 : .18};
  for(let i=1;i<=30;i++)scene.viewpoints.push({...scene.viewpoints[0],id:'view-'+i,name:'View '+i});
  await standIn(page,sample);
  await page.goto(url);
  await openTour(page);
  const side=page.locator('aside.inspector');
  const button=name=>side.getByRole('button',{name,exact:true});
  const tip=page.getByRole('tooltip');
  // Headers must stay on the same sheet of glass even on a very bright scene.
  const checkHeader=async(header,body)=>{
   const before=await header.boundingBox();
   assert.equal(await header.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
   assert.equal(await header.evaluate(el=>getComputedStyle(el).backgroundImage),'none');
   assert.ok((await body.boundingBox()).y>=before.y+before.height-.5);
   const top=await body.evaluate(el=>{el.scrollTop=110;return el.scrollTop;});
   assert.ok(top>0,'the content can scroll independently');
   assert.deepEqual(await header.boundingBox(),before);
   return top;
  };
  const inspectorBody=side.locator('.inspector-body');
  const sideTop=await checkHeader(side.locator('.inspector-tabs'),inspectorBody);
  await page.getByRole('button',{name:'Tour settings',exact:true}).click();
  const dialog=page.locator('.tour-settings-dialog'),settings=dialog.locator('.tour-settings-body');
  const settingsTop=await checkHeader(dialog.locator('header').first(),settings);
  const glass=await dialog.evaluate(el=>getComputedStyle(el).backgroundColor);
  assert.equal(glass,'rgba(0, 0, 0, '+sample.appearance.glassShade+')');
  await dialog.getByRole('button',{name:'Performance',exact:true}).click();
  await dialog.getByRole('button',{name:'Back',exact:true}).click();
  assert.equal(await settings.evaluate(el=>el.scrollTop),settingsTop);
  await dialog.getByRole('button',{name:'Close settings'}).click();
  assert.equal(await inspectorBody.evaluate(el=>el.scrollTop),sideTop);
  const help=button('Walking view height help');
  const inherit=side.getByLabel('Use tour walking height',{exact:true});
  await expect(inherit).toBeChecked();
  if(touch)await help.tap();
  else await help.click();
  await expect(tip).toContainText('Tour height');
  await expect(inherit).toBeChecked();
  if(!touch){
   await button('Manage viewpoints').hover();
   await expect(tip).toHaveCount(1);
   await expect(tip).toContainText('Tour height');
  }
  await page.keyboard.press('Escape');
  await expect(tip).toHaveCount(0);
  await button('Manage viewpoints').click();
  const views=page.locator('.view-list'),source=views.locator('[data-view-id="view-1"]');
  const from=await source.boundingBox(),box=await views.boundingBox();
  const x=from.x+60;
  if(touch){
   const session=await page.context().newCDPSession(page);
   const finger=(type,y)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:y?[{x,y}]:[]});
   await finger('touchStart',from.y+15);
   await page.waitForTimeout(350); // Scene and view rows arm on a 300 ms hold.
   await finger('touchMove',from.y+from.height*2);
   await expect(page.locator('.scene-drag-ghost')).toContainText('View 1');
   await finger('touchEnd');
   await expect(views.locator('.object-row').nth(2)).toHaveAttribute('data-view-id','view-1');
   await session.detach();
  }else{
   await page.mouse.move(x,from.y+15);await page.mouse.down();
   await page.mouse.move(x,box.y+box.height-4,{steps:4});
   await expect(page.locator('.scene-drag-ghost')).toContainText('View 1');
   await expect(page.locator('.scene-drop-line')).toBeVisible();
   await expect(source).toHaveClass(/drag-source/);
   await expect.poll(()=>views.evaluate(el=>el.scrollTop)).toBeGreaterThan(80);
   await page.keyboard.press('Escape');await page.mouse.up();
   await expect(page.locator('.scene-drag-ghost,.scene-drop-line')).toHaveCount(0);
   await expect(views.locator('.object-row').nth(1)).toHaveAttribute('data-view-id','view-1');
   await views.evaluate(el=>el.scrollTop=0);
   await source.dragTo(views.locator('.object-row').first());
   const confirm=page.locator('.first-view-dialog');
   await expect(confirm).toBeVisible();
   assert.equal(await confirm.evaluate(el=>getComputedStyle(el).backgroundColor),glass);
   await confirm.getByRole('button',{name:'Cancel'}).click();
  }
  const animate=button('Auto-animation help');
  await expect(animate).toBeVisible();
  if(!touch){
   await animate.hover();
   await expect(tip).toContainText('Preview');
   await page.mouse.move(450,320);
   await expect(tip).toHaveCount(0);
   await side.getByRole('checkbox',{name:/Auto-animate/}).focus();
   await page.keyboard.press('Tab');
   await expect(animate).toBeFocused();
   await expect(tip).toContainText('Preview');
   await page.keyboard.press('Escape');
   await expect(tip).toHaveCount(0);
   await button('Set starting view').hover();
   await expect(tip).toContainText('starting view');
  }
  for(const name of ['Move geometry','Place geometry on scene','Frame geometry']){
   const control=button(name);
   await expect(control).toBeVisible();
   await expect(control.locator('span')).toBeVisible({visible:touch});
  }
  await side.getByLabel('Viewpoint type',{exact:true}).selectOption('slider');
  await expect(button('Move plane')).toBeVisible();
  await expect(button('Rotate plane')).toBeVisible();
  await side.getByLabel('Viewpoint type',{exact:true}).selectOption('orbit');
  await expect(side.getByLabel('Orbit radius · meters',{exact:true})).toBeVisible();
  const resize=page.getByRole('separator',{name:'Resize inspector panel'});
  for(let i=0;i<5;i++)await resize.press('ArrowRight');
  await expect(resize).toHaveAttribute('aria-valuenow','240');
  for(const name of ['View','Scene','Collision','Bubble','Asset']){
   await button(name).click();
   const width=await inspectorBody.evaluate(el=>el.scrollWidth-el.clientWidth);
   assert.equal(width,0,name+' inspector horizontal overflow (touch '+touch+')');
  }
  await page.close();
 }
 console.log('PASS independent glass headers and scroll history, view reordering, touch hold, hover, keyboard, touch captions, 240 px panels');
}finally{await browser?.close();await server.close();}
