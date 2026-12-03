// Screenshots of the visitor viewer as it is today, for specs/navigation/README.md.
// Needs a built viewer: `npx vite build`, or point SPARK_TEST_VIEWER_ROOT at a dist folder.
//   node specs/navigation/current/capture.mjs
// Software rendering is enough; the stand-in scene is the unit-test SOG fixture (a green square).
// Every name below is invented.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {chromium} from '@playwright/test';
import {blankProject,newScene} from '../../../shared/project.mjs';
import {floorVoxels} from '../../../scripts/voxel-runtime-harness.mjs';
import {sogLodFixture} from '../../../tests/sog-fixtures.mjs';

const here=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(here,'../../..');
const out=process.env.NAV_CAPTURE_OUT||here;
await fs.mkdir(out,{recursive:true});
const {startServer}=createRequire(import.meta.url)(path.join(root,'desktop/server.cjs'));
const server=await startServer({root:path.resolve(process.env.SPARK_TEST_VIEWER_ROOT||path.join(root,'dist'))}),url=server.url+'?diagnostics=1&radixBackend=webgpu-gl';
const browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL||'chrome',headless:true,args:['--enable-webgl','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
const floor=floorVoxels().octree(),floorJson=JSON.stringify(floor.metadata),floorBin=Buffer.from(floor.buffer);
const {files}=sogLodFixture();
const facts={};

// 320 x 180 JPEG data URLs, the size and format the Studio stores for a view.
async function thumbnails(count){
 const page=await browser.newPage();
 const list=await page.evaluate(count=>Array.from({length:count},(_,i)=>{
  const c=document.createElement('canvas');c.width=320;c.height=180;const g=c.getContext('2d'),h=(i*47)%360;
  const sky=g.createLinearGradient(0,0,0,180);sky.addColorStop(0,`hsl(${h},45%,62%)`);sky.addColorStop(.6,`hsl(${(h+30)%360},40%,78%)`);sky.addColorStop(.61,`hsl(${(h+90)%360},28%,34%)`);sky.addColorStop(1,`hsl(${(h+90)%360},30%,20%)`);
  g.fillStyle=sky;g.fillRect(0,0,320,180);g.fillStyle=`hsl(${(h+200)%360},25%,28%)`;g.fillRect(40+i*13%180,60,70,50);g.fillRect(150+i*29%120,40,34,70);
  return c.toDataURL('image/jpeg',.7);
 }),count);
 await page.close();return list;
}
const thumbs=await thumbnails(16);
const names=['Harbour square','Lighthouse stair','Boat shed','Old quay','Fish market','Signal tower'];
function tour(sceneCount=3){
 const project=blankProject();project.title='Saltmarsh Point walk';project.description='An invented tour used for screenshots.';project.branding={name:'Marram Coast Trust'};
 project.scenes=Array.from({length:sceneCount},(_,s)=>{
  const scene=newScene('s'+s,names[s%names.length]+(s>=names.length?' '+(Math.floor(s/names.length)+1):''),'scan/lod-meta.json');
  scene.viewpoints=Array.from({length:s?3:9},(_,i)=>({...scene.viewpoints[0],id:i?'view-'+i:'start',name:['Arrival','From the water','Under the arch','Rooftops','North side','The bell','Courtyard','Steps','Far end'][i],position:[i*.1,1.7,3],thumbnail:thumbs[(s*3+i)%thumbs.length],...(i===1?{description:'A short line about this view, written by the author.'}:{})}));
  if(s===0){scene.collider='floor.voxel.json';scene.modes=['jumps','explore','fly'];}
  if(s===1)scene.modes=['fly'];
  return scene;
 });
 project.startScene='s0';return project;
}
async function serve(page,project){
 await page.route('**/config/tour.json',route=>route.fulfill({json:project}));
 await page.route('**/config/hosting.json',route=>route.fulfill({json:{}}));
 await page.route('**/floor.voxel.json',route=>route.fulfill({contentType:'application/json',body:floorJson}));
 await page.route('**/floor.voxel.bin',route=>route.fulfill({contentType:'application/octet-stream',body:floorBin}));
 await page.route('**/scan/**',route=>{const file=new URL(route.request().url()).pathname.split('/scan/')[1],body=files[file];return body?route.fulfill({contentType:file.endsWith('.json')?'application/json':'image/webp',body:Buffer.from(body)}):route.fulfill({status:404});});
}
const shot=(page,name)=>page.screenshot({path:path.join(out,name+'.png')});
const ready=page=>page.waitForFunction(()=>window.tourRuntime?.ready&&!window.tourRuntime.loading);
const box=async locator=>{const b=await locator.boundingBox();return b&&Object.fromEntries(Object.entries(b).map(([k,v])=>[k,Math.round(v*10)/10]));};
try{
 // Desktop, 1440 x 900 and 1024 x 700.
 for(const [name,size] of [['desktop-1440',{width:1440,height:900}],['desktop-1024',{width:1024,height:700}]]){
  const page=await browser.newPage({viewport:size});page.setDefaultTimeout(90000);
  await serve(page,tour());await page.goto(url);
  await page.getByRole('button',{name:'Enter tour',exact:true}).waitFor();
  if(name==='desktop-1440')await shot(page,name+'-home');
  await page.getByRole('button',{name:'Enter tour',exact:true}).click();await ready(page);
  await page.getByRole('button',{name:'From the water',exact:true}).click();
  await page.waitForFunction(()=>window.tourRuntime.currentViewpoint==='view-1');await page.waitForTimeout(1500);
  await shot(page,name+'-viewpoints');
  facts[name]={
   scenePicker:await box(page.locator('.viewer-scene-picker')),tools:await box(page.locator('.viewer-tools')),coach:await box(page.locator('.navigation-coach')),
   dock:await box(page.locator('.viewer-navigation-dock')),modeTabs:await box(page.locator('.viewer-navigation-dock .mode-tabs')),viewsStrip:await box(page.locator('.viewpoints')),
   viewButton:await box(page.locator('.tour-viewpoint').first()),viewThumb:await box(page.locator('.tour-viewpoint img').first()),
   viewsScrollWidth:await page.locator('.viewpoints').evaluate(el=>({scroll:el.scrollWidth,client:el.clientWidth})),
   sceneSelectIsNative:await page.locator('.viewer-scene-picker select').evaluate(el=>el.tagName+' '+el.options.length+' options'),
  };
  await page.getByRole('group',{name:'Movement mode'}).getByRole('button',{name:'Walk',exact:true}).click();
  await page.waitForFunction(()=>window.tourRuntime.mode==='explore'&&!window.tourRuntime.preparingMode);await page.waitForTimeout(600);
  await shot(page,name+'-walk');
  facts[name].coachWalk=await box(page.locator('.navigation-coach'));
  if(name==='desktop-1440'){
   await page.getByRole('button',{name:'Show movement details',exact:true}).click();await shot(page,name+'-walk-coach-open');
   await page.getByRole('button',{name:'Dismiss movement help',exact:true}).click();
   const reopen=page.getByRole('button',{name:'Show movement help',exact:true});await reopen.waitFor();
   facts[name].reopenButton=await box(reopen);facts[name].reopenGlyph=await box(reopen.locator('svg'));
   facts[name].reopenGlyphMargin=await reopen.locator('svg').evaluate(el=>getComputedStyle(el).marginInlineEnd);
   await shot(page,name+'-walk-coach-dismissed');
   await page.screenshot({path:path.join(out,name+'-help-button-closeup.png'),clip:{x:0,y:80,width:120,height:70}});
   await page.getByRole('button',{name:'Tour help',exact:true}).click();await page.getByRole('region',{name:'Tour guide'}).waitFor();await shot(page,name+'-guide');
   await page.getByRole('button',{name:'Skip guide'}).first().click();
   await page.getByRole('button',{name:'Settings',exact:true}).click();await page.getByRole('dialog',{name:'Viewing settings'}).waitFor();await shot(page,name+'-settings');
  }
  await page.close();
 }
 // Phones.
 for(const [name,size] of [['phone-portrait',{width:390,height:844}],['phone-landscape',{width:844,height:390}]]){
  const context=await browser.newContext({viewport:size,hasTouch:true,isMobile:true,deviceScaleFactor:2});
  const page=await context.newPage();page.setDefaultTimeout(90000);
  await serve(page,tour());await page.goto(url);
  await page.getByRole('button',{name:'Enter tour',exact:true}).scrollIntoViewIfNeeded();
  if(name==='phone-portrait')await shot(page,name+'-home');
  await page.getByRole('button',{name:'Enter tour',exact:true}).click();await ready(page);
  await page.getByRole('button',{name:'Next viewpoint',exact:true}).click();await page.waitForFunction(()=>window.tourRuntime.currentViewpoint==='view-1');await page.waitForTimeout(1200);
  await shot(page,name+'-viewpoints');
  facts[name]={sceneName:await box(page.locator('.compact-scene-name')),menuButton:await box(page.locator('.compact-menu-button')),viewSwitcher:await box(page.locator('.compact-view-switcher'))};
  await page.getByRole('button',{name:'Tour controls',exact:true}).click();
  const menu=page.getByRole('dialog',{name:'Tour controls',exact:true});await menu.waitFor();await page.waitForTimeout(300);
  await shot(page,name+'-menu');
  facts[name].menu=await box(menu);
  facts[name].menuScroll=await menu.locator('.mobile-tour-menu-scroll').evaluate(el=>({scroll:el.scrollHeight,client:el.clientHeight}));
  facts[name].sceneControl=await menu.getByLabel('Scenes',{exact:true}).evaluate(el=>el.tagName);
  facts[name].viewRowHasImage=await menu.locator('.mobile-view-list img').count();
  await menu.getByRole('button',{name:'Walk',exact:true}).click();
  await page.waitForFunction(()=>window.tourRuntime.mode==='explore'&&!window.tourRuntime.preparingMode&&!window.tourRuntime.blocked);await page.waitForTimeout(600);
  await shot(page,name+'-walk');
  facts[name].pad=await box(page.getByLabel('Touch movement pad',{exact:true}));
  facts[name].jump=await box(page.getByRole('button',{name:'Jump',exact:true}));
  facts[name].modeControlsOnScreenWhileWalking=await page.getByRole('group',{name:'Movement mode'}).count();
  await context.close();
 }
 await fs.writeFile(path.join(out,'measurements.json'),JSON.stringify(facts,null,1));
 console.log(JSON.stringify(facts,null,1));
}finally{await browser.close();}
// The static server keeps the process alive.
process.exit(0);
