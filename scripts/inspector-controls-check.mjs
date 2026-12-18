// Verify labels and interactions in the real inspector with an isolated tour.
// SPARK_TEST_BROWSER_CHANNEL=chrome node scripts/inspector-controls-check.mjs
import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
import {createServer} from 'vite';
import {openTour,standIn} from './asset-check-fixture.mjs';

const server=await createServer({server:{host:'127.0.0.1',port:0,watch:{ignored:['**/test-output/**','**/artifacts/**','**/.build/**','**/release*/**']}},logLevel:'error'});
let browser;
try{
 await server.listen();
 const url='http://127.0.0.1:'+server.httpServer.address().port+'/editor.html';
 browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL||undefined});
 for(const touch of [false,true]){
  const page=await browser.newPage({hasTouch:touch,viewport:{width:1360,height:820}});
  await standIn(page);
  await page.goto(url);
  await openTour(page);
  const side=page.locator('aside.inspector');
  const button=name=>side.getByRole('button',{name,exact:true});
  const tip=page.getByRole('tooltip');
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
   const width=await side.evaluate(el=>el.scrollWidth-el.clientWidth);
   assert.equal(width,0,name+' inspector horizontal overflow (touch '+touch+')');
  }
  await page.close();
 }
 console.log('PASS compact inspector controls, hover, keyboard, touch captions, 240 px panels');
}finally{await browser?.close();await server.close();}
