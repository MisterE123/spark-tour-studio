// Renders ../shots/{state}.png (the editor frame, 1280 × 800) for every state of the mockup's bar, checks that
// the page reports no console errors and that no visible text leaves its box unexpectedly, then clicks through:
// drag, Alt+arrow, the context menu, rename, remove with undo, a jump, the asset field, delete all not used.
//   node specs/assets/src/build.mjs && node specs/assets/src/shots.mjs [--check]
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
const here=path.dirname(fileURLToPath(import.meta.url)),file=pathToFileURL(path.join(here,'../mockup.html')).href,out=path.join(here,'../shots');
const check=process.argv.includes('--check');
fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL||'chrome'});
const page=await (await browser.newContext({viewport:{width:1312,height:1000},deviceScaleFactor:1})).newPage();
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
await page.goto(file);
const states=await page.$$eval('#c-state option',o=>o.map(x=>x.value));
const frame=page.locator('#frame');
const problems=[];
for(const state of states){
 await page.selectOption('#c-state',state);await page.waitForTimeout(250);
 // Text that overflows its box without an ellipsis, or anything outside the frame.
 const bad=await page.evaluate(()=>{const f=document.getElementById('frame').getBoundingClientRect(),list=[];
  for(const el of document.querySelectorAll('#frame *')){const cs=getComputedStyle(el);if(cs.visibility==='hidden'||cs.display==='none'||el.closest('canvas,svg,.drag-ghost'))continue;const r=el.getBoundingClientRect();if(!r.width||!r.height)continue;
   if(el.children.length===0&&el.textContent.trim()&&el.scrollWidth>el.clientWidth+1&&cs.textOverflow!=='ellipsis'&&cs.overflow!=='visible'&&!['INPUT','SELECT','TEXTAREA','OPTION'].includes(el.tagName))list.push('cut: '+el.textContent.trim().slice(0,50));
   if((el.matches('.ctx-menu,.chooser,.dialog'))&&(r.left<f.left-1||r.right>f.right+1||r.top<f.top-1||r.bottom>f.bottom+1))list.push('outside frame: '+el.className);}
  return list;});
 if(bad.length)problems.push(state+': '+bad.join(' | '));
 if(!check)await frame.screenshot({path:path.join(out,state+'.png')});
}
// Interactions
await page.selectOption('#c-state','scenes');await page.waitForTimeout(150);
const names=()=>page.$$eval('#scene-list .scene-row strong',e=>e.map(x=>x.textContent));
const before=await names();
const src=page.locator('.scene-row[data-id=s6]'),dst=page.locator('.scene-row[data-id=s2]');
const a=await src.boundingBox(),b=await dst.boundingBox();
await page.mouse.move(a.x+80,a.y+a.height/2);await page.mouse.down();await page.mouse.move(a.x+80,a.y+a.height/2-20,{steps:4});await page.mouse.move(b.x+80,b.y+6,{steps:8});
if(!check)await frame.screenshot({path:path.join(out,'scene-drag-live.png')});
await page.mouse.up();await page.waitForTimeout(100);
const after=await names();
assert.equal(after[1],'Dry Dock at Low Tide','drag moved the scene to second place');
assert.match(await page.locator('.statusbar [role=status]').textContent(),/Moved “Dry Dock at Low Tide” to 2 of 7/);
await page.locator('[data-act=undo]').click();assert.deepEqual(await names(),before,'undo restores the order');
await page.locator('.scene-row[data-id=s3]').focus();await page.keyboard.press('Alt+ArrowUp');
assert.equal((await names())[1],'Lighthouse Gallery','Alt+Up moves the scene');
await page.locator('.scene-row[data-id=s4]').click({button:'right'});
const items=await page.$$eval('#ctx [role=menuitem]',e=>e.map(x=>x.textContent.trim()));
assert.deepEqual(items.map(t=>t.replace(/(F2|Ctrl\+D|Alt\+.|Delete)$/,'')),['Rename','Set as start scene','Duplicate','Move up','Move down','Replace scene files…','Show in folder','Delete scene…']);
await page.keyboard.press('Escape');
await page.locator('.scene-row[data-id=s4]').focus();await page.keyboard.press('F2');await page.keyboard.press('Control+A');await page.keyboard.type('Harbour Gate');await page.keyboard.press('Enter');
assert.match(await page.locator('.rename-error').textContent(),/Another scene is already called “Harbour Gate”/);
await page.keyboard.press('Control+A');await page.keyboard.type('The Ropewalk');await page.keyboard.press('Enter');
assert.ok((await names()).includes('The Ropewalk'));
// Assets: remove with undo, jump, chooser
await page.selectOption('#c-state','assets');await page.waitForTimeout(150);
await page.locator('[data-act=remove]').click();
assert.equal(await page.locator('.place-list li').count(),3,'remove names three places');
await page.locator('[data-act=confirm-remove]').click();
assert.match(await page.locator('.asset-row[data-id=a1]').getAttribute('aria-label'),/Not used/);
await page.keyboard.press('Control+z');
assert.match(await page.locator('.asset-row[data-id=a1]').getAttribute('aria-label'),/3 places/);
await page.locator('#used-in button').first().click();
assert.equal(await page.locator('.inspector-tabs .active').textContent(),'Bubble');
assert.match(await page.locator('.inspector-body h2').textContent(),/The lens/);
await page.locator('[data-act=choose]').click();
await page.locator('.chooser .opt',{hasText:'Ship’s bell'}).click();
assert.match(await page.locator('.asset-field .af-name').textContent(),/Ship’s bell/);
// Delete all not used keeps what Undo can bring back
await page.selectOption('#c-state','delete-all');await page.waitForTimeout(150);
await page.locator('[data-act=confirm-delete]').click();
assert.ok(await page.locator('.asset-row[data-id=a18]').count(),'the file Undo can bring back is kept');
assert.equal(await page.locator('.asset-row[data-id=a9]').count(),0,'an unused file is deleted');
await browser.close();
if(errors.length)problems.push('console: '+errors.join(' | '));
if(problems.length){console.error(problems.join('\n'));process.exit(1);}
console.log(`${states.length} states${check?' checked':' rendered'}; interactions pass; no console errors.`);
