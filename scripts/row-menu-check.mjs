// The row menu pattern (src/row-menu.tsx, issue #42 T3) in a browser: three rows in a 1050 × 700 window (the
// editor's minimum), opened by right-click, Shift+F10, the Menu key, the "…" button and a long press; arrows,
// Home/End, Esc and Tab returning focus, the disabled reason, and that the menu stays inside the window.
//   SPARK_TEST_BROWSER_CHANNEL=chrome node scripts/row-menu-check.mjs
import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {assetText} from '../src/asset-text.ts';

const W=1050,H=700;
const server=await createServer({server:{host:'127.0.0.1',port:0,watch:{ignored:['**/test-output/**','**/release*/**']}},logLevel:'error'});
let browser;
try{
 await server.listen();
 const origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL||undefined});
 const context=await browser.newContext({viewport:{width:W,height:H}});
 const page=await context.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('console',message=>{if(message.type()==='error'&&!/favicon/.test(message.text()+message.location().url))errors.push(message.text());});
 await page.goto(origin+'/scripts/row-menu-harness.html');
 const m=assetText.scenes.menu,r=assetText.scenes.reasons;
 const row=name=>page.getByRole('option',{name});
 const menu=page.getByRole('menu');
 const focused=()=>page.evaluate(()=>{const el=document.activeElement;return el?.getAttribute('aria-label')||el?.textContent||'';});
 const focusedItem=()=>page.evaluate(()=>document.activeElement?.closest('[role=menu]')?document.activeElement.textContent.replace(/(Ctrl\+D|Alt\+.|F2|Delete)$/,''):null);
 const log=()=>page.evaluate(()=>window.harness.log.slice());
 const inside=async()=>{const box=await menu.boundingBox();assert.ok(box,'the menu shows');assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=W&&box.y+box.height<=H,`menu inside ${W} × ${H}: ${JSON.stringify(box)}`);return box;};
 await row('Harbour Gate').waitFor();

 // The "…" button shows only on the selected, hovered or focused row.
 assert.deepEqual(await page.locator('.row-more').evaluateAll(buttons=>buttons.map(b=>getComputedStyle(b).display!=='none')),[true,false,false]);
 await row('Fish Market Hall').hover();
 assert.deepEqual(await page.locator('.row-more').evaluateAll(buttons=>buttons.map(b=>getComputedStyle(b).display!=='none')),[true,true,false],'shown on hover');

 // Right-click: the menu opens at the pointer with the items in order, focus on the first enabled item.
 const gate=await row('Harbour Gate').boundingBox();
 await page.mouse.click(gate.x+40,gate.y+10,{button:'right'});
 await menu.waitFor();
 assert.equal(await menu.getAttribute('aria-label'),'Harbour Gate');
 const labels=await menu.getByRole('menuitem').evaluateAll(items=>items.map(b=>b.querySelector('span:not(.menu-icon-space)')?.textContent));
 assert.deepEqual(labels,[m.rename,m.setStart,m.duplicate,m.moveUp,m.moveDown,m.delete]);
 assert.equal(await menu.getByRole('separator').count(),2);
 assert.deepEqual(await menu.locator('kbd').allTextContents(),['F2','Ctrl+D','Alt+↑','Alt+↓','Delete']);
 assert.equal(await focusedItem(),m.rename);
 const box=await inside();
 assert.ok(Math.abs(box.x+box.width-(gate.x+40))<2||Math.abs(box.x-(gate.x+40))<2,'placed at the pointer, or flipped to stay inside');

 // Disabled items: skipped by the arrows, their reason as tooltip and description; the danger item is marked.
 const start=menu.getByRole('menuitem',{name:m.setStart});
 assert.equal(await start.isDisabled(),true);
 assert.equal(await start.getAttribute('title'),r.isStart);
 assert.equal(await start.getAttribute('aria-description'),r.isStart);
 assert.equal(await menu.getByRole('menuitem',{name:m.moveUp}).getAttribute('aria-description'),r.first);
 assert.equal(await menu.getByRole('menuitem',{name:m.rename}).getAttribute('aria-description'),null);
 assert.match(await menu.getByRole('menuitem',{name:m.delete}).getAttribute('class'),/menu-danger/);
 await page.keyboard.press('ArrowDown');assert.equal(await focusedItem(),m.duplicate,'Set as start scene is skipped');
 await page.keyboard.press('ArrowDown');assert.equal(await focusedItem(),m.moveDown,'Move up is skipped');
 await page.keyboard.press('End');assert.equal(await focusedItem(),m.delete);
 await page.keyboard.press('ArrowDown');assert.equal(await focusedItem(),m.rename,'wraps');
 await page.keyboard.press('ArrowUp');assert.equal(await focusedItem(),m.delete);
 await page.keyboard.press('Home');assert.equal(await focusedItem(),m.rename);

 // Esc closes and returns focus to the row.
 await page.keyboard.press('Escape');
 assert.equal(await menu.count(),0);
 assert.equal(await focused(),'Harbour Gate');

 // Shift+F10 on the focused row: under its "…" button; Enter runs the item and focus is back on the row.
 await page.keyboard.press('ArrowDown');
 await row('Fish Market Hall').focus();
 await page.keyboard.press('Shift+F10');
 await menu.waitFor();
 assert.equal(await menu.getAttribute('aria-label'),'Fish Market Hall');
 assert.equal(await row('Fish Market Hall').getAttribute('aria-selected'),'true','onOpen selects the row');
 const more=await page.getByRole('button',{name:assetText.more('Fish Market Hall')}).boundingBox();
 const under=await inside();
 assert.ok(Math.abs(under.x+under.width-(more.x+more.width))<2,'right edge under the "…" button');
 assert.ok(under.y>=more.y+more.height||under.y+under.height<=more.y,'below the button, or above it when there is no room');
 await page.keyboard.press('ArrowDown');
 await page.keyboard.press('Enter');
 assert.deepEqual(await log(),['start Fish Market Hall']);
 assert.equal(await menu.count(),0);
 assert.equal(await focused(),'Fish Market Hall');

 // The Menu key on the last row, near the window's bottom-right corner: still inside the window. Tab closes.
 await row('Lighthouse Gallery').focus();
 await page.keyboard.press('ContextMenu');
 await menu.waitFor();
 assert.equal(await menu.getAttribute('aria-label'),'Lighthouse Gallery');
 await inside();
 assert.equal(await menu.getByRole('menuitem',{name:m.moveDown}).getAttribute('aria-description'),r.last);
 await page.keyboard.press('Tab');
 assert.equal(await menu.count(),0);
 assert.equal(await focused(),'Lighthouse Gallery');

 // Right-click at the very corner: the menu flips up and left to stay inside.
 const gallery=await row('Lighthouse Gallery').boundingBox();
 await page.mouse.click(gallery.x+gallery.width-3,gallery.y+gallery.height-3,{button:'right'});
 await menu.waitFor();
 const corner=await inside();
 assert.ok(corner.x+corner.width<=gallery.x+gallery.width,'flipped left');
 assert.ok(corner.y+corner.height<=gallery.y+gallery.height,'flipped up');
 // A click outside closes it without moving focus into the list.
 await page.mouse.click(20,20);
 assert.equal(await menu.count(),0);

 // The "…" button opens and closes it; Esc returns focus to the button.
 const button=page.getByRole('button',{name:assetText.more('Lighthouse Gallery')});
 await button.click();
 await menu.waitFor();
 assert.equal(await button.getAttribute('aria-expanded'),'true');
 await inside();
 await button.click();
 assert.equal(await menu.count(),0,'a second click closes it');
 await button.click();await menu.waitFor();
 await page.keyboard.press('Escape');
 assert.equal(await focused(),assetText.more('Lighthouse Gallery'));
 await page.keyboard.press('Enter');
 await menu.waitFor();
 assert.equal(await focusedItem(),m.rename,'Enter on the "…" button opens with focus on the first item');
 await page.keyboard.press('Escape');

 // Long press on touch (500 ms without moving) opens it; a short tap does not; moving cancels.
 const client=await context.newCDPSession(page);
 const touch=async(x,y,ms,moveTo)=>{
  await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  if(moveTo){await page.waitForTimeout(100);await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[moveTo]});}
  await page.waitForTimeout(ms);
  await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 };
 const fish=await row('Fish Market Hall').boundingBox();
 await touch(fish.x+30,fish.y+10,150);
 assert.equal(await menu.count(),0,'a tap does not open it');
 await touch(fish.x+30,fish.y+10,700,{x:fish.x+30,y:fish.y+40});
 assert.equal(await menu.count(),0,'moving cancels the long press');
 await touch(fish.x+30,fish.y+10,700);
 await menu.waitFor();
 assert.equal(await menu.getAttribute('aria-label'),'Fish Market Hall');
 await inside();
 await page.keyboard.press('Escape');

 assert.deepEqual(errors,[]);
 console.log('row menu check passed');
}finally{
 await browser?.close();
 await server.close();
}
