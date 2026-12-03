// Renders every state of specs/publishing/mockup.html in headless Chromium, checks it,
// and writes one picture per state to specs/publishing/redesign/.
//
//   node specs/publishing/render-mockup.mjs
//
// Fails if a state throws a script error, asks the network for anything, lets content
// spill outside the panel, shows more than one primary button, tells the author how a
// server should fetch the tour, or if the click-throughs (a folder on this computer;
// GitHub without and with the web page; public and private) do not end where the
// design says.
import {chromium} from '@playwright/test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url)),file='file://'+path.join(here,'mockup.html'),out=path.join(here,'redesign');await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1550+268,height:1000}}),problems=[];
page.on('pageerror',error=>problems.push('script error: '+error));page.on('console',message=>{if(message.type()==='error')problems.push('console: '+message.text());});page.on('request',request=>{if(!request.url().startsWith('file:'))problems.push('network request: '+request.url());});
await page.goto(file);const ids=await page.$$eval('#list button',buttons=>buttons.map(button=>button.dataset.id)),counts={};
const go=id=>page.click(`#list button[data-id="${id}"]`),headline=()=>page.locator('.dialog h2').first().innerText(),dialog=selector=>page.locator('.dialog '+selector);
for(const id of ids){
 await go(id);await page.waitForTimeout(100);
 const info=await page.evaluate(()=>{const dialog=document.querySelector('.dialog');if(!dialog)return null;const box=dialog.getBoundingClientRect(),seen=query=>[...dialog.querySelectorAll(query)].filter(element=>element.checkVisibility());
  const spill=seen('*').filter(element=>{const b=element.getBoundingClientRect();return b.width>0&&(b.right>box.right+1||b.left<box.left-1);}).map(element=>(element.textContent||element.tagName).trim().slice(0,40));
  return {width:Math.round(box.width),height:Math.round(box.height),scrolls:dialog.scrollHeight>dialog.clientHeight+1,spill,primary:seen('button.primary').length,buttons:seen('button:not([role=radio]):not(.lnk)').length,links:seen('a,button.lnk').length,choices:seen('[role=radio]').length,fields:seen('input:not([type=checkbox]):not([type=radio])').length,checkboxes:seen('input[type=checkbox]').length,radios:seen('input[type=radio]').length,disclosures:seen('summary').length,words:dialog.innerText.trim().split(/\s+/).length,text:dialog.innerText};});
 if(info){if(info.spill.length)problems.push(id+': content outside the panel: '+info.spill.join(' | '));if(info.primary>1)problems.push(id+': '+info.primary+' primary buttons');if(info.width!==600)problems.push(id+': panel is '+info.width+'px wide, expected 600');if(info.height>880&&!info.scrolls)problems.push(id+': panel is taller than the window allows and does not scroll');
  // Studio's part ends at the folder or at GitHub: no instructions for the author's server, in any state.
  if(/git (clone|pull)|crontab|webhook|deploy key|ssh-keygen/i.test(info.text))problems.push(id+': shows server-side instructions');delete info.text;}
 counts[id]=info;await page.locator('.dialog').screenshot({path:path.join(out,id+'.jpg'),type:'jpeg',quality:88});
}
// Three first-party destinations; Cloudflare is named but not yet available.
await go('never');assert.deepEqual(await page.$$eval('.dialog [role=radio] strong',items=>items.map(item=>item.childNodes[0].textContent.trim())),['A folder on this computer','GitHub','Cloudflare']);assert.ok(await dialog('[role=radio]:has-text("Cloudflare")').isDisabled());
// A folder on this computer: one click to publish; a plain folder says nothing about versions, a tracked one keeps them.
await dialog('[role=radio]:has-text("A folder on this computer")').click();assert.equal(await dialog('input[aria-label="Folder"]').inputValue(),'D:\\Tours\\Harbour tour to share');assert.doesNotMatch(await dialog('').first().innerText(),/Git|version/i,'a plain folder: nothing about Git or versions');
await dialog('button.primary:has-text("Publish")').click();await page.waitForSelector('.dialog h2:has-text("The folder is up to date")',{timeout:15000});assert.equal(await dialog('summary:has-text("Earlier versions")').count(),0,'no earlier versions for a plain folder');assert.match(await dialog('').first().innerText(),/Launch Tour\.exe/);
await go('local-setup');await dialog('button:has-text("Change…")').click();assert.match(await dialog('').first().innerText(),/This folder is tracked by Git/);await dialog('button.primary:has-text("Publish")').click();await page.waitForSelector('.dialog h2:has-text("The folder is up to date")',{timeout:15000});assert.equal(await dialog('summary:has-text("Earlier versions")').count(),1,'earlier versions when the folder is tracked by Git');
// GitHub as the owner uses it: private, no web page; finished when GitHub has it.
await go('never');await dialog('[role=radio]:has-text("GitHub")').first().click();await dialog('button:has-text("Sign in to GitHub")').click();await dialog('a:has-text("finish sign-in")').click();
assert.ok(await dialog('input[data-set="priv=1"]').isChecked(),'private to start with');assert.equal(await dialog('input[type=checkbox]').isChecked(),false,'web page off to start with');
await dialog('button.primary:has-text("Publish")').click();await page.waitForSelector('.dialog h2:has-text("On GitHub and up to date")',{timeout:15000});
assert.deepEqual(await page.$$eval('.dialog .where a',links=>links.map(link=>link.textContent)),['https://github.com/tour-author/harbour-tour.git'],'the repository address, and no web address');assert.equal(await dialog('.where button:has-text("Copy address")').count(),1);assert.equal(await dialog('a:has-text("Open on GitHub")').count(),1);assert.match(await dialog('.where+.hint').first().innerText(),/Private/);assert.equal(await dialog('button:has-text("Open tour")').count(),0);
await page.click('.dialog [aria-label="Close"]');assert.equal(await page.locator('.dialog').count(),0,'Close hides the panel');await page.click('.studio-header button:has-text("Publish")');assert.equal(await headline(),'On GitHub and up to date','the top-bar button reopens the panel');
// The web page is an optional switch: ticking it shows the address and chooses public unless the author already chose.
await go('gh-setup');await dialog('input[type=checkbox]').click();assert.ok(await dialog('input[data-set="priv=0"]').isChecked(),'public is chosen with the web page');assert.match(await dialog('').first().innerText(),/Visitors open it at https:\/\/tour-author\.github\.io\/harbour-tour\//);
await dialog('button.primary:has-text("Publish")').click();await page.waitForSelector('.dialog h2:has-text("On GitHub and up to date")',{timeout:15000});assert.deepEqual(await page.$$eval('.dialog .where a',links=>links.map(link=>link.textContent)),['https://github.com/tour-author/harbour-tour.git','https://tour-author.github.io/harbour-tour/']);assert.equal(await dialog('button:has-text("Open tour")').count(),1);
// Private with the web page: Studio promises nothing; if GitHub refuses, nothing is public and there are two ways on.
await go('gh-setup');await dialog('input[data-set="priv=1"]').click();assert.match(await dialog('').first().innerText(),/on some plans only/);await dialog('button.primary:has-text("Publish")').click();assert.match(await headline(),/will not serve it as a web page/);await dialog('button:has-text("Keep it private")').click();assert.equal(await headline(),'On GitHub and up to date');assert.equal((await page.$$eval('.dialog .where a',links=>links.length)),1,'kept private: the web page is off again');
// Too large for a web page: the switch is shown off with the reason; GitHub itself still works.
await go('gh-setup-big');assert.ok(await dialog('input[type=checkbox]').isDisabled());assert.equal(await dialog('button.primary:has-text("Publish")').isEnabled(),true);
// Switching destination forgets nothing.
await go('switch');assert.match(await dialog('[role=radio]:has-text("A folder on this computer")').innerText(),/up to date/i);assert.match(await dialog('[role=radio]:has-text("GitHub")').first().innerText(),/changes not sent/i);
// The Studio's minimum window is 1050 x 700: the tallest state must still reach its last line by scrolling.
await page.setViewportSize({width:1050+268,height:700});await go('gh-setup');assert.ok(await page.evaluate(()=>{const dialog=document.querySelector('.dialog');dialog.scrollTop=dialog.scrollHeight;const last=dialog.lastElementChild.getBoundingClientRect();return last.bottom<=innerHeight;}),'the panel scrolls inside the minimum window');
await browser.close();await fs.writeFile(path.join(out,'controls.json'),JSON.stringify(counts,null,1)+'\n');
if(problems.length){console.error(problems.join('\n'));process.exit(1);}console.log('PASS '+ids.length+' states rendered to '+out);
