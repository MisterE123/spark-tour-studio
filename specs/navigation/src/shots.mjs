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
  const groups={top:pick('.scene-button,.tour-tools,.more-button'),dock:pick('.tour-dock'),toggle:pick('.dock-toggle'),cursor:pick('.cursor-controls'),info:pick('.mouse-look-info'),pads:pick('.touch-pad,.touch-actions'),reel:pick('.view-reel'),caption:pick('.view-caption'),status:pick('.status'),story:pick('.story-open'),help:pick('.help-card'),guide:pick('.guide')};
  const pairs=[['dock','cursor'],['dock','info'],['dock','pads'],['top','status'],['top','story'],['status','story'],['pads','caption'],['pads','reel'],['cursor','info'],['help','dock'],['top','help'],['top','reel'],['top','caption'],['status','caption'],['status','reel'],['guide','caption'],['guide','dock'],['guide','top'],['guide','status'],['toggle','dock'],['toggle','pads'],['toggle','caption'],['toggle','reel'],['toggle','top'],['toggle','status'],['toggle','guide'],['toggle','cursor']];
  for(const [a,b] of pairs)for(const x of groups[a])for(const y of groups[b])if(hit(r(x),r(y),.5))found.push(`${key}: ${x.className.split(' ')[0]} overlaps ${y.className.split(' ')[0]}`);
  const tops=groups.top;for(let i=0;i<tops.length;i++)for(let j=i+1;j<tops.length;j++)if(hit(r(tops[i]),r(tops[j]),.5))found.push(`${key}: top row pieces overlap`);
  // 4. touch targets on the phone layout are at least 40 px in both directions (44 for the persistent ones)
  if(v.classList.contains('compact'))for(const el of v.querySelectorAll('button')){
   if(!visible(el)||el.matches('.card,.bubble'))continue;const b=r(el),min=el.closest('.status,.guide,.floating')?30:el.closest('.tour-dock,.dock-toggle')?(v.classList.contains('landscape')?40:44):40;
   if(b.height<min-.5||b.width<Math.min(min,36)-.5)found.push(`${key}: small touch target ${el.getAttribute('aria-label')||el.textContent.trim()} ${Math.round(b.width)}×${Math.round(b.height)}`);
  }
  // 4b. phone: the bottom row and its handle agree (README 5.3). Desktop has no handle.
  const nav=v.querySelector('.tour-dock'),handle=v.querySelector('.dock-toggle');
  if(!v.classList.contains('compact')){if(handle)found.push(`${key}: desktop has a bottom-row handle`);}
  else if(nav){
   if(!handle||!visible(handle))found.push(`${key}: the bottom row has no visible handle`);
   else{const up=handle.getAttribute('aria-expanded')==='true';
    if(up!==visible(nav))found.push(`${key}: handle says ${up?'up':'down'} but the row is ${visible(nav)?'shown':'hidden'}`);
    if(nav.inert===up)found.push(`${key}: the row is ${nav.inert?'inert while up':'reachable while down'}`);
    if(handle.getAttribute('aria-controls')!==nav.id)found.push(`${key}: handle does not name the row it controls`);
    if(!up&&v.querySelector('.view-caption,.view-reel'))found.push(`${key}: caption or reel left behind with the row down`);}
  }
  // 5. the safe areas are kept
  if(v.classList.contains('compact')){const cs=getComputedStyle(v),sat=parseFloat(cs.getPropertyValue('--sat')),sab=parseFloat(cs.getPropertyValue('--sab')),sal=parseFloat(cs.getPropertyValue('--sal'));
   for(const el of v.querySelectorAll('.scene-button,.more-button,.tour-dock,.dock-toggle,.touch-pad,.touch-actions,.scene-panel,.more-sheet,.view-reel,.guide,.settings')){if(!visible(el))continue;const b=r(el);
    if(b.top<box.top+sat-.5||b.bottom>box.bottom-sab+.5||b.left<box.left+sal-.5)found.push(`${key}: ${el.className.split(' ')[0]} enters a safe area`);}}
 }
 return found;
});
// Which frames are kept as pictures for each state (d desktop, n narrow desktop, p portrait, s small phone, l landscape).
const letters={d:'desktop',n:'narrow',p:'portrait',s:'small',l:'landscape'};
const shot=async(name,only)=>{
 if(checkOnly)return;
 for(const letter of only){const key=letters[letter],el=page.locator(`.mk-frame:has([data-frame="${key}"])`);await el.scrollIntoViewIfNeeded();await el.screenshot({path:path.join(out,`${name}-${key}.jpg`),type:'jpeg',quality:78});}
};
const cases=[
 ['viewpoints','dnpsl',{state:'normal',count:3}],
 ['viewpoints-described','dp',{state:'normal',count:3,view:1}],
 ['scenes-3','dp',{state:'scenes',count:3}],
 ['scenes-2','d',{state:'scenes',count:2}],
 ['scenes-24','dnpsl',{state:'scenes',count:24}],
 ['scenes-40-some-missing','dp',{state:'scenes',count:40,previews:'some',scene:12}],
 ['scenes-24-no-previews','d',{state:'scenes',count:24,previews:'none'}],
 ['one-scene','dp',{state:'normal',count:1}],
 ['views-open','dpl',{state:'views',count:3,view:1}],
 ['walk','dnpsl',{state:'walk',count:3}],
 ['fly','dp',{state:'fly',count:3,vr:true}],
 ['waiting','dpsl',{state:'waiting',count:3}],
 ['arrival','pl',{state:'arrival',count:3}],
 ['row-down','psl',{state:'down',count:3}],
 ['row-down-waiting','pl',{state:'waiting-down',count:3}],
 ['walk-unavailable','dp',{state:'unavailable',count:3}],
 ['moving','dpl',{state:'moving',count:3}],
 ['one-mode','dp',{state:'normal',count:3,modes:'fly'}],
 ['viewpoints-only','d',{state:'normal',count:3,modes:'jumps'}],
 ['loading','dp',{state:'loading',count:3}],
 ['error','dp',{state:'error',count:3}],
 ['help','p',{state:'help',count:3}],
 ['help-walk','d',{state:'walk',count:3,_help:true}],
 ['guide','dpl',{state:'guide',count:3}],
 ['settings','dp',{state:'settings',count:3}],
 ['page','dp',{state:'page',count:3}],
 ['dark-glass-dusk','dp',{state:'scenes',count:24,appearance:'dark',backdrop:'dusk'}],
 ['clear-glass-haze','d',{state:'views',count:3,appearance:'clear',backdrop:'haze'}],
 ['clear-glass-haze-scenes','dp',{state:'scenes',count:24,appearance:'clear',backdrop:'haze'}],
 ['reduced-transparency','d',{state:'scenes',count:24,opaque:true}],
];
const defaults={state:'normal',count:3,modes:'scene',previews:'all',appearance:'default',backdrop:'day',slow:true,vr:false,calm:true,opaque:false,frame:'all'};
for(const [name,keep,options] of cases){
 await page.evaluate(o=>window.mockup.set(o),{...defaults,...options});
 if(options._help)await page.evaluate(()=>{for(const b of document.querySelectorAll('.cursor-controls .help'))b.click();});
 await page.waitForTimeout(60);
 for(const p of await audit())problems.push(name+' · '+p);
 await shot(name,keep);
}
// Other window sizes: the same checks with the frames resized (the width rules are container queries).
const resize=(key,w,h)=>page.evaluate(([key,w,h])=>{const frame=document.querySelector(`.mk-frame:has([data-slot="${key}"])`);frame.style.width=w+'px';frame.style.height=h+'px';},[key,w,h]);
const sweeps=[
 /* Desktop sizes only: a window up to 1100 wide and 600 tall, or under 700 wide, gets the phone layout (useCompactViewer). */
 ['desktop',[[704,620],[740,640],[779,640],[780,640],[1101,600],[1200,601],[860,620],[959,700],[960,700],[1024,700],[1100,760],[1199,800],[1200,800],[1440,900],[1920,1080]]],
 ['portrait',[[344,740],[360,640],[360,780],[375,667],[412,915],[430,932],[600,960],[768,1024]]],
 ['small',[[320,480],[320,568],[359,600],[360,600]]],
 ['landscape',[[568,320],[640,360],[667,375],[740,360],[915,412],[932,430],[1024,600]]],
];
for(const [key,sizes] of sweeps)for(const [w,h] of sizes){
 await resize(key,w,h);
 for(const options of [{state:'normal',view:1},{state:'walk',vr:true},{state:'fly',vr:true},{state:'waiting'},{state:'views',view:1},{state:'scenes',count:24},{state:'scenes',count:2},{state:'moving'},{state:'down'},{state:'waiting-down'},{state:'error'},{state:'help'},{state:'guide'},{state:'normal',modes:'fly',vr:true},{state:'normal',count:1,modes:'jumps'}]){
  await page.evaluate(o=>window.mockup.set(o),{...defaults,...options});
  await page.waitForTimeout(20);
  for(const p of await audit())if(p.startsWith(key+':'))problems.push(`${w}×${h} · ${options.state}${options.count?' '+options.count:''}${options.modes?' '+options.modes:''} · ${p}`);
 }
}
for(const f of [['desktop',1280,800],['portrait',390,844],['small',320,568],['landscape',844,390]])await resize(...f);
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
// Phone bottom row (README 5.3): up on arrival, down on a touch on the scene, back from the handle, never down under keyboard focus.
const handle=p.getByRole('button',{name:'Movement and views'}),rowShown=()=>p.locator('.tour-dock').evaluate(n=>getComputedStyle(n).visibility!=='hidden'&&!n.inert);
const expanded=async()=>await handle.getAttribute('aria-expanded');
if(await expanded()!=='true'||!await rowShown())problems.push('click-through: the phone row is not up to begin with');
await p.locator('.scene').click({position:{x:60,y:300}});await page.waitForTimeout(300);
if(await expanded()!=='false'||await rowShown())problems.push('click-through: a touch on the scene did not put the row down');
const handleAt=()=>p.locator('.dock-toggle').evaluate(t=>{const a=t.getBoundingClientRect(),v=t.closest('.viewer').getBoundingClientRect();return {x:a.x-v.x,y:a.y-v.y};});
const before=await handleAt();
await handle.click();await page.waitForTimeout(300);
const after=await handleAt();
if(await expanded()!=='true'||!await rowShown())problems.push('click-through: the handle did not bring the row back');
if(Math.abs(before.x-after.x)>.5||Math.abs(before.y-after.y)>.5)problems.push('click-through: the handle moved between down and up');
if(!await handle.evaluate(el=>el===document.activeElement))problems.push('click-through: focus left the handle');
await page.keyboard.press('Shift+Tab');
if(!await page.evaluate(()=>document.activeElement?.closest('.tour-dock')&&document.activeElement.matches(':focus-visible')))problems.push('click-through: Shift+Tab from the handle does not reach the row');
await p.locator('.scene').dispatchEvent('pointerdown');await page.waitForTimeout(300);
if(await expanded()!=='true')problems.push('click-through: the row went down under keyboard focus');
await handle.focus();await page.keyboard.press('Enter');await page.waitForTimeout(300);
if(await expanded()!=='false')problems.push('click-through: Enter on the handle did not put the row down');
await page.keyboard.press('Space');await page.waitForTimeout(300);
if(await expanded()!=='true')problems.push('click-through: Space on the handle did not bring the row back');
await p.locator('.scene').click({position:{x:60,y:300}});await page.waitForTimeout(300);
await p.getByRole('button',{name:/^Scenes\./}).click();
await p.getByRole('dialog',{name:'Scenes'}).getByRole('button',{name:/^Harbour square/}).click();
await page.waitForFunction(()=>window.mockup.S.loading==null);
if(await expanded()!=='true')problems.push('click-through: the row was not up on arriving in a scene');
if(await page.locator('[data-frame="desktop"] .dock-toggle').count())problems.push('click-through: desktop has a handle');
if(requests.length)problems.push('network requests: '+requests.join(', '));
console.log(problems.length?problems.join('\n'):'No problems: '+cases.length+' states × '+frames.length+' frames, '+sweeps.reduce((n,[,sizes])=>n+sizes.length,0)+' other window sizes × 15 states, click-through, no network requests.');
await browser.close();
process.exit(problems.length?1:0);
