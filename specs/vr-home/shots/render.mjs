// Renders pictures of ../mockup.html into this folder.
//   node specs/vr-home/shots/render.mjs            (from the repository root, with node_modules present)
// Uses Playwright with the Chrome at /usr/bin/google-chrome, or CHROME=<path>.
// Headless Chrome draws in software here; the mockup is light enough for that.
import {chromium} from '@playwright/test';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here=path.dirname(fileURLToPath(import.meta.url)),page_url='file://'+path.resolve(here,'../mockup.html');
const shots=[
 ['welcome','state=welcome&count=6','#frame'],
 ['welcome-vr-failed','state=welcome&count=6&xrerr=1','#frame'],
 ['home-gradient-6','state=home&env=gradient&count=6&previews=mono&pitch=-9','#frame'],
 ['home-gradient-6-hover','state=home&env=gradient&count=6&previews=stereo&pitch=-9&hover=4&fov=52','#frame'],
 ['home-stereo-inset','state=home&env=gradient&count=6&previews=stereo&pitch=-9&hover=1','body'],
 ['home-photo-24','state=home&env=photo&count=24&previews=stereo&pitch=-8','#frame'],
 ['home-photo-look-away','state=home&env=photo&count=24&previews=stereo&yaw=58&pitch=-4&panel=0','#frame'],
 ['home-photo-40-seated','state=home&env=photo&count=40&previews=stereo&height=seated&pitch=-8&page=0','#frame'],
 ['home-splat-3','state=home&env=splat&count=3&previews=stereo&pitch=-8','#frame'],
 ['home-splat-look-away','state=home&env=splat&count=3&previews=stereo&yaw=-52&pitch=-10&panel=0','#frame'],
 ['home-one-scene','state=home&env=gradient&count=1&previews=stereo&pitch=-8','#frame'],
 ['home-no-previews','state=home&env=gradient&count=24&previews=none&pitch=-8&page=1','#frame'],
 ['home-returned','state=home&env=gradient&count=6&previews=mono&pitch=-9&visited=3','#frame'],
 ['loading','state=loading&target=1&progress=0.42&freeze=1&pitch=-9','#frame'],
 ['loading-follow','state=loading&target=1&progress=0.42&freeze=1&yaw=64&pitch=-9&settle=1','#frame'],
 ['loading-slow','state=loading&target=1&progress=0.17&freeze=1&slow=1&pitch=-9','#frame'],
 ['loading-today','state=loading&target=1&progress=0.4&freeze=1&mode=today&pitch=-3&look=1&fov=60','#frame'],
 ['failed','state=failed&target=1&pitch=-9','#frame'],
 ['scene-wrist-home','state=scene&target=3&pitch=-16&yaw=14','#frame'],
 ['whole-page','state=home&env=gradient&count=24&previews=stereo&pitch=-9','body'],
];
const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--no-sandbox']});
const errors=[];

// ---- behaviour: walk the flow once with real pointer events ----
{
 const page=await browser.newPage({viewport:{width:1280,height:1000}}),assert=(ok,what)=>{if(!ok)errors.push('flow: '+what);};
 page.on('pageerror',e=>errors.push('flow: '+e.message));
 const state=()=>page.evaluate(()=>({...window.mock.S}));
 await page.goto(page_url);
 assert((await state()).state==='welcome','opens on the welcome screen');
 assert(await page.locator('#welcome button[data-act=vr]').count()===1,'Enter VR is on the welcome screen');
 await page.click('#mockbar button[data-set="vr=0"]');
 assert(await page.locator('#welcome button[data-act=vr]').count()===0,'no Enter VR where VR is unavailable');
 await page.click('#mockbar button[data-set="vr=1"]');
 await page.click('#welcome button[data-act=vr]');await page.waitForTimeout(450);
 assert((await state()).state==='home','Enter VR leads to the home');
 assert(await page.locator('#home .card').count()===6,'six cards');
 await page.click('#mockbar button[data-set="count=40"]');
 assert((await page.locator('#home .pager span').textContent())==='1 / 7','forty scenes make seven pages');
 await page.click('#home button[data-act=next]');
 assert((await page.locator('#home .pager span').textContent())==='2 / 7','next page');
 await page.keyboard.press('ArrowLeft');
 assert((await page.locator('#home .pager span').textContent())==='1 / 7','the arrow keys stand in for the stick');
 // drag to look: the view turns, the panel does not follow
 const box=await page.locator('#stage').boundingBox();
 await page.mouse.move(box.x+60,box.y+60);await page.mouse.down();await page.mouse.move(box.x+260,box.y+70,{steps:6});await page.mouse.up();
 const turned=await state();assert(Math.abs(turned.yaw)>.2,'dragging turns the view');
 await page.keyboard.press('g');
 // settings, help, exit question, back
 await page.click('#home button[data-act=settings]');assert(await page.locator('#menu h2').textContent()==='Settings','Settings opens the menu panel');
 await page.click('#menu .tabs button[data-act=help]');assert(await page.locator('#menu h2').textContent()==='Tour help','Tour help');
 await page.click('#menu button[data-act=back]');
 await page.click('#home button[data-act=exit]');assert(await page.locator('#menu h2').textContent()==='Leave virtual reality?','Exit VR asks');
 await page.click('#menu button[data-act=back]');
 // choose a scene: loading, then the scene, then Home in the wrist menu
 await page.click('#home .card[data-scene="2"]');await page.waitForTimeout(450);
 let now=await state();assert(now.state==='loading'&&now.target===2,'a card starts loading that scene');
 assert(await page.locator('#load h2').textContent()==='Lamp Room','the loading card names the scene');
 // turn away during loading: the card follows after the delay
 const before=await page.evaluate(()=>document.querySelector('#load').style.transform);
 await page.mouse.move(box.x+60,box.y+60);await page.mouse.down();await page.mouse.move(box.x+560,box.y+60,{steps:8});await page.mouse.up();
 await page.waitForTimeout(1200);
 const visible=await page.evaluate(()=>{const r=document.querySelector('#load').getBoundingClientRect(),s=document.querySelector('#stage').getBoundingClientRect();return r.left>s.left&&r.right<s.right;});
 assert(visible,'the loading card came round to stay in view after a turn');
 await page.waitForFunction(()=>window.mock.S.state==='scene',null,{timeout:15000});
 await page.click('#wrist button[data-act=gohome]');await page.waitForTimeout(450);
 now=await state();assert(now.state==='home'&&now.visited===2,'Home in the wrist menu returns to the home');
 assert((await page.locator('#home .enter').textContent())==='Back to Lamp Room','the main button offers the scene just left');
 assert(await page.locator('#home .card.was').count()===1,'that scene is marked');
 // failure: try again and back to home
 await page.click('#mockbar button[data-set="state=failed"]');
 await page.click('#fail button[data-act=retry]');assert((await state()).state==='loading','Try again loads again');
 await page.click('#load button[data-act=cancel]');await page.waitForTimeout(450);assert((await state()).state==='home','Cancel returns to the home');
 await page.click('#home button[data-act=exit]');await page.click('#menu button[data-act=leave]');await page.waitForTimeout(450);
 assert((await state()).state==='welcome','Exit VR returns to the welcome screen');
 await page.close();
}
for(const[name,hash,target]of shots){
 const page=await browser.newPage({viewport:{width:1280,height:1000}});
 page.on('pageerror',e=>errors.push(name+': '+e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(name+': '+m.text());});
 page.on('request',r=>{if(!r.url().startsWith('file://')&&!r.url().startsWith('data:'))errors.push(name+': network request '+r.url());});
 await page.goto(page_url+'#'+hash);
 await page.waitForTimeout(name==='loading-today'?1600:500);
 await (target==='body'?page:page.locator(target)).screenshot({path:path.join(here,name+'.jpg'),type:'jpeg',quality:82,...(target==='body'?{fullPage:true}:{})});
 await page.close();
}
await browser.close();
if(errors.length){console.error(errors.join('\n'));process.exit(1);}
console.log('flow walked; '+shots.length+' pictures; no page errors, no network requests');
