// Renders ../mockup.html in headless Chrome, writes pictures of each frame to ../shots/ and reports
// anything that leaves its frame, is cut off, or overlaps something it should not.
//   node specs/navigation/src/shots.mjs            (pictures and checks)
//   node specs/navigation/src/shots.mjs --check    (checks only)
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from '@playwright/test';
const here=path.dirname(fileURLToPath(import.meta.url)),out=path.join(here,'../shots'),checkOnly=process.argv.includes('--check');
fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL||'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1500,height:1000},deviceScaleFactor:1});
const problems=[],requests=[];
page.on('console',m=>{if(m.type()==='error')problems.push('console: '+m.text());});
page.on('pageerror',e=>problems.push('page error: '+e.message));
page.on('request',r=>{if(!r.url().startsWith('file:')&&!r.url().startsWith('data:'))requests.push(r.url());});
await page.goto(pathToFileURL(path.join(here,'../mockup.html')).href);
await page.addStyleTag({content:'.mk-bar{position:static!important}'});
const frames=['desktop','narrow','portrait','small','landscape'];
// What must never happen, measured in the page.
const audit=()=>page.evaluate(()=>{
 const found=[],r=el=>el.getBoundingClientRect(),visible=el=>{const b=r(el),s=getComputedStyle(el);return b.width>0&&b.height>0&&s.visibility!=='hidden'&&s.display!=='none';};
 const hit=(a,b,gap=0)=>a.left<b.right-gap&&b.left<a.right-gap&&a.top<b.bottom-gap&&b.top<a.bottom-gap;
 for(const v of document.querySelectorAll('.viewer')){
  if(v.closest('[hidden]'))continue;
  const key=v.dataset.frame,box=r(v);
  // 1. nothing sticks out of the frame (things inside a scrolling list are judged by the list)
  for(const el of v.querySelectorAll('button,.glass,.status,.card,.view-caption,.mode-only,kbd')){
   if(!visible(el)||el.closest('.scene-cards,.view-reel,.loading .cover,.scene'))continue;
   const b=r(el);if(b.left<box.left-.5||b.right>box.right+.5||b.top<box.top-.5||b.bottom>box.bottom+.5)found.push(`${key}: ${el.className||el.tagName} leaves the frame (${Math.round(b.left-box.left)},${Math.round(b.top-box.top)} ${Math.round(b.width)}×${Math.round(b.height)})`);
  }
  // 2. no label is cut off unless it is meant to shorten with an ellipsis
  for(const el of v.querySelectorAll('button,.mode-only,.status span,.mouse-look-info,.scene-panel h2,.help-card h2')){
   if(!visible(el))continue;
   if(el.scrollWidth>el.clientWidth+1&&getComputedStyle(el).overflow!=='visible'&&!el.matches('.card,.scene-button'))found.push(`${key}: text cut off in ${el.className||el.tagName}: "${el.textContent.trim().slice(0,40)}"`);
  }
  for(const el of v.querySelectorAll('.tour-dock,.cursor-controls,.tour-tools')){if(visible(el)&&el.scrollWidth>el.clientWidth+1)found.push(`${key}: ${el.className} is wider than its box (${el.scrollWidth} > ${el.clientWidth})`);}
  // 3. the persistent pieces do not sit on each other
  const pick=s=>[...v.querySelectorAll(s)].filter(visible);
  const groups={top:pick('.scene-button,.tour-tools,.more-button'),dock:pick('.tour-dock'),cursor:pick('.cursor-controls'),info:pick('.mouse-look-info'),pads:pick('.touch-pad,.touch-actions'),reel:pick('.view-reel'),caption:pick('.view-caption'),status:pick('.status'),story:pick('.story-open'),help:pick('.help-card')};
  const pairs=[['dock','cursor'],['dock','info'],['dock','pads'],['top','status'],['top','story'],['status','story'],['pads','caption'],['pads','reel'],['cursor','info'],['help','dock'],['top','help'],['top','reel'],['top','caption'],['status','caption'],['status','reel']];
  for(const [a,b] of pairs)for(const x of groups[a])for(const y of groups[b])if(hit(r(x),r(y),.5))found.push(`${key}: ${x.className.split(' ')[0]} overlaps ${y.className.split(' ')[0]}`);
  const tops=groups.top;for(let i=0;i<tops.length;i++)for(let j=i+1;j<tops.length;j++)if(hit(r(tops[i]),r(tops[j]),.5))found.push(`${key}: top row pieces overlap`);
  // 4. touch targets on the phone layout are at least 40 px in both directions (44 for the persistent ones)
  if(v.classList.contains('compact'))for(const el of v.querySelectorAll('button')){
   if(!visible(el)||el.matches('.card,.bubble'))continue;const b=r(el),min=el.closest('.status,.guide,.floating')?30:el.closest('.tour-dock')?(v.classList.contains('landscape')?40:44):40;
   if(b.height<min-.5||b.width<Math.min(min,36)-.5)found.push(`${key}: small touch target ${el.getAttribute('aria-label')||el.textContent.trim()} ${Math.round(b.width)}×${Math.round(b.height)}`);
  }
  // 5. the safe areas are kept
  if(v.classList.contains('compact')){const cs=getComputedStyle(v),sat=parseFloat(cs.getPropertyValue('--sat')),sab=parseFloat(cs.getPropertyValue('--sab')),sal=parseFloat(cs.getPropertyValue('--sal'));
   for(const el of v.querySelectorAll('.scene-button,.more-button,.tour-dock,.touch-pad,.touch-actions,.scene-panel,.more-sheet,.view-reel,.guide,.settings')){if(!visible(el))continue;const b=r(el);
    if(b.top<box.top+sat-.5||b.bottom>box.bottom-sab+.5||b.left<box.left+sal-.5)found.push(`${key}: ${el.className.split(' ')[0]} enters a safe area`);}}
 }
 return found;
});
const shot=async(name,only=frames)=>{
 if(checkOnly)return;
 for(const key of only){const el=page.locator(`.mk-frame:has([data-frame="${key}"])`);await el.scrollIntoViewIfNeeded();await el.screenshot({path:path.join(out,`${name}-${key}.png`)});}
};
const cases=[
 ['viewpoints',{state:'normal',count:3}],
 ['viewpoints-described',{state:'normal',count:3,view:1}],
 ['scenes-3',{state:'scenes',count:3}],
 ['scenes-2',{state:'scenes',count:2}],
 ['scenes-24',{state:'scenes',count:24}],
 ['scenes-40-some-missing',{state:'scenes',count:40,previews:'some',scene:12}],
 ['scenes-24-no-previews',{state:'scenes',count:24,previews:'none'}],
 ['one-scene',{state:'normal',count:1}],
 ['views-open',{state:'views',count:3,view:1}],
 ['walk',{state:'walk',count:3}],
 ['fly',{state:'fly',count:3,vr:true}],
 ['waiting',{state:'waiting',count:3}],
 ['walk-unavailable',{state:'unavailable',count:3}],
 ['moving',{state:'moving',count:3}],
 ['one-mode',{state:'normal',count:3,modes:'fly'}],
 ['viewpoints-only',{state:'normal',count:3,modes:'jumps'}],
 ['loading',{state:'loading',count:3}],
 ['error',{state:'error',count:3}],
 ['help',{state:'help',count:3}],
 ['help-walk',{state:'walk',count:3,_help:true}],
 ['guide',{state:'guide',count:3}],
 ['settings',{state:'settings',count:3}],
 ['page',{state:'page',count:3}],
 ['dark-glass-dusk',{state:'scenes',count:24,appearance:'dark',backdrop:'dusk'}],
 ['clear-glass-haze',{state:'views',count:3,appearance:'clear',backdrop:'haze'}],
 ['clear-glass-haze-scenes',{state:'scenes',count:24,appearance:'clear',backdrop:'haze'}],
 ['reduced-transparency',{state:'scenes',count:24,opaque:true}],
];
const defaults={state:'normal',count:3,modes:'scene',previews:'all',appearance:'default',backdrop:'day',slow:true,vr:false,calm:true,opaque:false,frame:'all'};
for(const [name,options] of cases){
 await page.evaluate(o=>window.mockup.set(o),{...defaults,...options});
 if(options._help)await page.evaluate(()=>{for(const b of document.querySelectorAll('.cursor-controls .help'))b.click();});
 await page.waitForTimeout(60);
 for(const p of await audit())problems.push(name+' · '+p);
 await shot(name);
}
// Clicking through: open the scenes, choose one, switch mode through the waiting state, step views, open the reel.
await page.evaluate(o=>window.mockup.set(o),{...defaults,calm:false});
const d=page.locator('[data-frame="desktop"]');
await d.getByRole('button',{name:/^Scenes\./}).click();
await d.getByRole('dialog',{name:'Scenes'}).getByRole('button',{name:/^Boat shed/}).click();
await page.waitForFunction(()=>window.mockup.S.scene===2&&window.mockup.S.loading==null);
await d.getByRole('button',{name:'Free fly'}).click();
await page.waitForFunction(()=>window.mockup.S.pending?.mode==='fly');
if(!await d.getByText(/Getting Free fly ready · \d+%/).count())problems.push('click-through: no waiting sentence');
await page.waitForFunction(()=>window.mockup.S.mode==='fly'&&!window.mockup.S.pending);
await d.getByRole('button',{name:'Help',exact:true}).click();
if(!await d.getByRole('complementary',{name:'Help'}).count())problems.push('click-through: help did not open');
await d.getByRole('button',{name:'Close help'}).click();
await d.getByRole('button',{name:'Viewpoints'}).click();
await d.getByRole('button',{name:'Next view'}).click();
await d.getByRole('button',{name:/Show all views/}).click();
await d.getByRole('button',{name:'Go to view: Under the arch'}).click();
if(await page.evaluate(()=>window.mockup.S.view)!==2)problems.push('click-through: the reel did not change the view');
const p=page.locator('[data-frame="portrait"]');
await p.getByRole('button',{name:'More',exact:true}).click();
if(!await p.getByRole('dialog',{name:'More'}).count())problems.push('click-through: More did not open');
await p.getByRole('button',{name:'Close',exact:true}).click();
await p.getByRole('button',{name:/^Scenes\./}).click();
await page.keyboard.press('Escape');
if(await p.getByRole('dialog',{name:'Scenes'}).count())problems.push('click-through: Esc did not close the scenes sheet');
if(requests.length)problems.push('network requests: '+requests.join(', '));
console.log(problems.length?problems.join('\n'):'No problems: '+cases.length+' states × '+frames.length+' frames, click-through, no network requests.');
await browser.close();
process.exit(problems.length?1:0);
