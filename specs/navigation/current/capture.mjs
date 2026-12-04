// Capture the built 2D visitor viewer using generated scene data and pictures.
// NAV_CAPTURE_OUT chooses the output directory. SPARK_TEST_BROWSER_CHANNEL selects Chromium.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {chromium} from '@playwright/test';
import {blankProject,newScene} from '../../../shared/project.mjs';
import {addContentBubble} from '../../../shared/authoring.mjs';
import {floorVoxels} from '../../../scripts/voxel-runtime-harness.mjs';
import {sogLodFixture} from '../../../tests/sog-fixtures.mjs';

const root=fileURLToPath(new URL('../../../',import.meta.url));
const output=path.resolve(process.env.NAV_CAPTURE_OUT||path.join(root,'specs/navigation/after'));
await fs.mkdir(output,{recursive:true});
const {startServer}=createRequire(import.meta.url)('../../../desktop/server.cjs');
const {server,url}=await startServer({root:path.resolve(process.env.SPARK_TEST_VIEWER_ROOT||path.join(root,'dist'))});
const hardware=process.env.NAV_CAPTURE_GPU==='1';
const browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL||'chrome',
 args:hardware?['--enable-webgl']:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const floor=floorVoxels().octree(),floorBin=Buffer.from(floor.buffer),{files}=sogLodFixture();
const names=['Harbour square','Lighthouse stair','Boat shed','Old quay','Fish market','Signal tower'];
const viewNames=['Arrival','From the water','Under the arch','Rooftops','North side','The bell','Courtyard','Steps','Far end'];

async function pictures(){
 const page=await browser.newPage();
 try{return await page.evaluate(()=>Array.from({length:16},(_,i)=>{
  const c=document.createElement('canvas');c.width=320;c.height=180;const g=c.getContext('2d'),h=i*47%360;
  const sky=g.createLinearGradient(0,0,0,180);
  sky.addColorStop(0,'hsl('+h+',45%,62%)');sky.addColorStop(.6,'hsl('+((h+30)%360)+',40%,78%)');
  sky.addColorStop(.61,'hsl('+((h+90)%360)+',28%,34%)');sky.addColorStop(1,'hsl('+((h+90)%360)+',30%,20%)');
  g.fillStyle=sky;g.fillRect(0,0,320,180);g.fillStyle='hsl('+((h+200)%360)+',25%,28%)';
  g.fillRect(40+i*13%180,60,70,50);g.fillRect(150+i*29%120,40,34,70);return c.toDataURL('image/jpeg',.7);
 }));}finally{await page.close();}
}

function fixture(thumbs,count){
 const p=blankProject();p.title='Saltmarsh Point walk';p.description='An invented walk for viewer checks.';p.branding={name:'Marram Coast Trust'};
 p.scenes=Array.from({length:count},(_,i)=>{
  const s=newScene('s'+i,names[i%names.length]+(i>=names.length?' '+(1+Math.floor(i/names.length)):''),i===3?'retry/lod-meta.json':'scan/lod-meta.json');
  s.viewpoints=viewNames.slice(0,i?3:9).map((name,j)=>({...s.viewpoints[0],id:j?'view-'+j:'start',name,position:[j*.1,1.7,3],
   ...(i!==2?{thumbnail:thumbs[(i*3+j)%thumbs.length]}:{}),...(j===1?{description:'The path follows the water to the old quay.'}:{})}));
  s.modes=i===1?['fly']:i===2?['jumps']:['jumps','explore','fly'];
  if(s.modes.includes('explore'))s.collider=i===4?'absent.voxel.json':'floor.voxel.json';
  return s;
 });
 p.startScene='s0';addContentBubble(p,'s0','story',[0,1,-2]);p.pages[0].title='The tide clock';p.pages[0].blocks[0].text='The bell marked the turn of the tide.';return p;
}

function gate(){let release;const promise=new Promise(resolve=>{release=resolve;});return {promise,release};}
const ready=p=>p.waitForFunction(()=>window.tourRuntime?.ready&&!window.tourRuntime.loading);
const frames=hardware?[['desktop',1280,800],['desktop-hd',1920,1080]]:[['desktop',1280,800],['narrow',820,640],['portrait',390,844],['small',320,568],['landscape',844,390]];
const counts={};
async function capture(frame,width,height,thumbs){
 const compact=['portrait','small','landscape'].includes(frame);
 const context=await browser.newContext({viewport:{width,height},hasTouch:compact,isMobile:compact});
 const page=await context.newPage();page.setDefaultTimeout(20000);
 const collision=gate(),loading=gate();let repaired=false,tour=fixture(thumbs,24);
 const button=name=>page.getByRole('button',{name,exact:true});
 const shot=async state=>{
  await page.screenshot({path:path.join(output,state+'-'+frame+'.jpg'),type:'jpeg',quality:78,animations:'disabled'});
  counts[frame]=(counts[frame]||0)+1;
 };
 const openScene=async index=>{
  await page.getByRole('button',{name:/^Scenes\. You are in/}).click();
  await page.getByRole('dialog',{name:'Scenes'}).getByRole('button',{name:tour.scenes[index].name+', scene '+(index+1)+' of '+tour.scenes.length,exact:true}).click();
 };
 const showRow=async()=>{if(compact&&await button('Movement and views').getAttribute('aria-expanded')==='false')await button('Movement and views').tap();};
 const touchScene=()=>page.touchscreen.tap(width*.5,height*.4);
 try{
  await page.addInitScript(()=>{const xr=new EventTarget();xr.isSessionSupported=async mode=>mode==='immersive-vr';Object.defineProperty(navigator,'xr',{value:xr,configurable:true});});
  await page.route('**/config/tour.json',r=>r.fulfill({json:tour}));await page.route('**/config/hosting.json',r=>r.fulfill({json:{}}));
  await page.route('**/floor.voxel.json',r=>r.fulfill({json:floor.metadata}));
  await page.route('**/floor.voxel.bin',async r=>{await collision.promise;await r.fulfill({body:floorBin,contentType:'application/octet-stream'});});
  await page.route('**/absent.voxel.json',r=>r.fulfill({status:404,body:''}));
  await page.route(/\/(scan|retry)\//,async r=>{
   const u=new URL(r.request().url());if(u.pathname.startsWith('/retry/')){await loading.promise;if(!repaired)return r.fulfill({status:404,body:''});}
   const file=u.pathname.split('/').slice(2).join('/'),data=files[file];
   return data?r.fulfill({body:Buffer.from(data),contentType:file.endsWith('.json')?'application/json':'image/webp'}):r.fulfill({status:404,body:''});
  });
  await page.goto(url+'?diagnostics=1&radixBackend=webgpu-gl');await button('Enter tour').click();await ready(page);
  if(hardware){
   const renderer=await page.evaluate(()=>{const gl=window.tourRuntime.renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');return ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);});
   if(!renderer||/swiftshader|software|llvmpipe|microsoft basic render/i.test(renderer))throw new Error('Hardware WebGL renderer unavailable: '+renderer);
   console.log(width+' × '+height+' on '+renderer);
  }
  await shot('arrival');
  await page.getByRole('button',{name:/Show all views$/}).click();await button('Go to view: From the water').click();
  await page.waitForFunction(()=>window.tourRuntime.currentViewpoint==='view-1');await shot('views-open');await page.keyboard.press('Escape');await shot('viewpoints');
  await page.getByRole('button',{name:/^Scenes\. You are in/}).click();await shot('scenes');await button('Close scenes').click();
  await button('Free fly').click();await page.locator('.mode-tabs .pending').waitFor();await shot('waiting');
  if(compact){await touchScene();await shot('row-down-waiting');}
  collision.release();await page.waitForFunction(()=>window.tourRuntime.mode==='fly');await showRow();await shot('fly');
  await button('Walk').click();await page.waitForFunction(()=>window.tourRuntime.mode==='explore');await shot('walk');
  if(compact){
   await touchScene();await shot('row-down');
   const pad=page.getByLabel('Touch movement pad',{exact:true}),box=await pad.boundingBox();
   const input=await context.newCDPSession(page);await input.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width/2,y:box.y+box.height*.24}]});
   await pad.locator('.touch-stick').waitFor();await shot('moving');await input.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await input.detach();
   await showRow();await button('More').tap();await shot('more');await button('Settings').click();}
  else{await button('Mouse look').click();await page.locator('.mouse-captured-hint').waitFor();await shot('moving');await page.evaluate(()=>document.exitPointerLock());await page.waitForFunction(()=>!document.pointerLockElement);await button('Help').click();await shot('help');await button('Close help').click();await button('Settings').click();}
  await page.getByRole('dialog',{name:'Viewing settings'}).waitFor();await shot('settings');await button('Close settings').click();
  if(compact){await button('More').click();await button('Help').click();}else{await button('Help').click();await button('Show me around').click();}
  const guide=page.getByRole('region',{name:'Tour guide'});await guide.waitFor();await shot('guide');
  await guide.getByRole('button',{name:'Skip guide',exact:true}).first().click();
  await page.evaluate(()=>{const r=window.tourRuntime;r.activate(r.bubbles.children[0]);});await page.locator('.content-modal').waitFor();await shot('page');await button('Close content').click();
  await page.evaluate(()=>window.tourRuntime.onXRInterrupted());await button('Resume VR').waitFor();await shot('resume-vr');await button('Continue in browser').click();
  await openScene(1);await ready(page);await shot('one-mode');
  await openScene(2);await ready(page);await shot('viewpoints-only');
  await openScene(4);await ready(page);await button('Walk').click();await page.getByText('Walk isn’t available in this scene.',{exact:true}).waitFor();await shot('walk-unavailable');
  await openScene(3);await page.locator('.scene-loading').waitFor();await shot('loading');loading.release();
  await button('Try again').waitFor();await shot('error');repaired=true;await button('Try again').click();await ready(page);
  tour=fixture(thumbs,1);await page.reload();await button('Enter tour').click();await ready(page);await shot('one-scene');
  if(frame==='desktop'||frame==='portrait'){
   for(const shade of [0,.26,.7]){
    tour=fixture(thumbs,3);tour.appearance={glassShade:shade};await page.reload();await button('Enter tour').click();await ready(page);
    await page.getByRole('button',{name:/^Scenes\. You are in/}).click();await shot('scenes-shade-'+Math.round(shade*100));
    if(shade===.26){const input=await context.newCDPSession(page);
     await input.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'reduce'}]});
     await page.waitForFunction(()=>getComputedStyle(document.querySelector('.scene-panel')).backgroundColor==='rgb(51, 51, 51)');
     await shot('scenes-reduced-transparency');await input.send('Emulation.setEmulatedMedia',{features:[]});await input.detach();
    }
   }
  }
  console.log('Captured '+counts[frame]+' states at '+width+' × '+height);
 }finally{collision.release();loading.release();await context.close();}
}
try{const thumbs=await pictures();for(const frame of frames.filter(([name])=>!process.env.NAV_CAPTURE_FRAME||name===process.env.NAV_CAPTURE_FRAME))await capture(...frame,thumbs);}
finally{await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
