// Renders every state of specs/publishing/mockup.html in headless Chromium, checks it,
// and writes one picture per state to specs/publishing/redesign/.
//
//   node specs/publishing/render-mockup.mjs
//
// Fails if a state throws a script error, asks the network for anything, lets content
// spill outside the panel, shows more than one primary button, or if the first-publish
// click-through does not end at "Online and up to date".
import {chromium} from '@playwright/test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url)),file='file://'+path.join(here,'mockup.html'),out=path.join(here,'redesign');await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1550+268,height:1000}}),problems=[];
page.on('pageerror',error=>problems.push('script error: '+error));page.on('console',message=>{if(message.type()==='error')problems.push('console: '+message.text());});page.on('request',request=>{if(!request.url().startsWith('file:'))problems.push('network request: '+request.url());});
await page.goto(file);const ids=await page.$$eval('#list button',buttons=>buttons.map(button=>button.dataset.id)),counts={};
for(const id of ids){
 await page.click(`#list button[data-id="${id}"]`);await page.waitForTimeout(100);
 const info=await page.evaluate(()=>{const dialog=document.querySelector('.dialog');if(!dialog)return null;const box=dialog.getBoundingClientRect(),seen=query=>[...dialog.querySelectorAll(query)].filter(element=>element.checkVisibility());
  const spill=seen('*').filter(element=>{const b=element.getBoundingClientRect();return b.width>0&&(b.right>box.right+1||b.left<box.left-1);}).map(element=>(element.textContent||element.tagName).trim().slice(0,40));
  return {width:Math.round(box.width),height:Math.round(box.height),spill,primary:seen('button.primary').length,buttons:seen('button:not([role=radio]):not(.lnk)').length,links:seen('a,button.lnk').length,choices:seen('[role=radio]').length,fields:seen('input:not([type=checkbox])').length,checkboxes:seen('input[type=checkbox]').length,disclosures:seen('summary').length,words:dialog.innerText.trim().split(/\s+/).length};});
 counts[id]=info;
 if(info){if(info.spill.length)problems.push(id+': content outside the panel: '+info.spill.join(' | '));if(info.primary>1)problems.push(id+': '+info.primary+' primary buttons');if(info.width!==600)problems.push(id+': panel is '+info.width+'px wide, expected 600');if(info.height>880)problems.push(id+': panel is taller than the window allows');}
 const target=info?page.locator('.dialog'):page.locator('.app');await target.screenshot({path:path.join(out,id+'.jpg'),type:'jpeg',quality:88,...info?{}:{clip:{x:268,y:0,width:1100,height:300}}});
}
// Click through the first publish from the panel itself.
await page.click('#list button[data-id="never"]');await page.click('.dialog button:has-text("Sign in to GitHub")');await page.click('.dialog a:has-text("finish sign-in")');await page.click('.dialog button.primary:has-text("Publish")');await page.waitForSelector('.dialog h2:has-text("Online and up to date")',{timeout:15000});
await page.click('.dialog [aria-label="Close"]');assert.equal(await page.locator('.dialog').count(),0,'Close hides the panel');await page.click('.studio-header button:has-text("Publish")');assert.equal(await page.locator('.dialog h2').innerText(),'Online and up to date','the top-bar button reopens the panel');
// The second method appears in the same chooser without changing the panel's shape.
await page.check('#cf');assert.equal(await page.locator('.dialog [role=radio]').count(),0,'the chooser is not shown once a tour is online');await page.click('#list button[data-id="never"]');assert.equal(await page.locator('.dialog [role=radio]').count(),3);
// The Studio's minimum window is 1050 x 700: the tallest state must still reach its last line by scrolling.
await page.setViewportSize({width:1050+268,height:700});await page.uncheck('#cf');await page.click('#list button[data-id="never-own"]');assert.ok(await page.evaluate(()=>{const dialog=document.querySelector('.dialog');dialog.scrollTop=dialog.scrollHeight;const last=dialog.lastElementChild.getBoundingClientRect();return last.bottom<=innerHeight;}),'the panel scrolls inside the minimum window');
await browser.close();await fs.writeFile(path.join(out,'controls.json'),JSON.stringify(counts,null,1)+'\n');
if(problems.length){console.error(problems.join('\n'));process.exit(1);}console.log('PASS '+ids.length+' states rendered to '+out);
