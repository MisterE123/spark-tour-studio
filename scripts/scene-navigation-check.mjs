import {singleSogFixture} from '../tests/sog-fixtures.mjs';
import {chromium,_electron as electron} from '@playwright/test';
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
import {blankProject,newScene} from '../shared/project.mjs';import {floorVoxels,identity,writeCollider} from './voxel-runtime-harness.mjs';
const root=path.resolve('test-output','scene-navigation-'+Date.now()),project=path.join(root,'project'),out=path.join(root,'export');
await fs.mkdir(path.join(project,'config'),{recursive:true});await fs.mkdir(out);
const p=blankProject(),a=newScene('a','First','main.sog');a.collider=await writeCollider(project,'floor',floorVoxels(),identity());a.walkStart=a.entry;a.modes.push('explore');
a.viewpoints.push({id:'hidden',name:'Private entry',listed:false,position:[4,1.7,-2],rotation:[0,.4,0]});
a.hotspots=[{id:'hidden-link',label:'Entry',position:[0,1,0],kind:'viewpoint',target:'hidden'}];
const b=structuredClone(a);b.id='b';b.name='Second';
const c=structuredClone(a);c.id='c';c.name='Limited';c.modes=['jumps'];
const bad=structuredClone(a);bad.id='bad';bad.name='Failed';bad.source='main.sog';
p.scenes=[a,b,c,bad];p.startScene='a';
await fs.writeFile(path.join(project,'config/tour.json'),JSON.stringify(p));await fs.writeFile(path.join(project,'config/hosting.json'),'{}');
const fixture=singleSogFixture();await fs.writeFile(path.join(project,'main.sog'),fixture);
const development=process.argv.includes('--dev'),args=['--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-features=CalculateNativeWinOcclusion'];
const app=await electron.launch({executablePath:development?createRequire(import.meta.url)('electron'):path.resolve('release/win-unpacked/3DGS Perspectives Studio.exe'),args:development?[path.resolve('.'),...args]:args,env:{...process.env,SPARK_TEST:'1',SPARK_TEST_PROFILE:path.join(root,'profile')},timeout:60000});
try{
 const page=await app.firstWindow();page.setDefaultTimeout(30000);await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].showInactive());await page.waitForSelector('.studio');await page.goto(page.url()+'?diagnostics=1');
 const choose=async folder=>app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({filePaths:[folder],canceled:false});},folder);
 const openProject=async()=>{await page.getByRole('button',{name:'File',exact:true}).click();await page.getByRole('menuitem',{name:'Open project',exact:true}).click();await page.waitForFunction(()=>window.tourRuntime?.ready);};
 await choose(project);await openProject();
 await page.getByRole('tab',{name:'Views',exact:true}).click();await page.locator('.object-row').filter({hasText:'Private entry'}).click();
 await page.getByLabel('Listed viewpoint').check();await page.getByLabel('Listed viewpoint').uncheck();
 await page.getByRole('button',{name:'Save',exact:true}).click();await page.locator('.statusbar [role=status]').filter({hasText:'Project saved.'}).waitFor();
 await choose(out);await page.getByRole('button',{name:'Export tour',exact:true}).click();await page.getByRole('button',{name:'Choose folder & export'}).click();await page.locator('.modal-shade').waitFor({state:'hidden',timeout:120000});
 await choose(project);await openProject();
 assert.equal(await page.evaluate(()=>window.tourRuntime.active.viewpoints.find(v=>v.id==='hidden').listed),false);
 assert.equal(JSON.parse(await fs.readFile(path.join(out,'config/tour.json'),'utf8')).scenes[0].viewpoints.find(v=>v.id==='hidden').listed,false);
 console.log('PASS: native Listed control, save/reopen and folder export',root);
}finally{await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(win=>win.destroy())).catch(()=>{});await app.close();}
const {startServer}=createRequire(import.meta.url)('../desktop/server.cjs'),{server,url}=await startServer({root:out});
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
 const page=await browser.newPage();await page.goto(url+'?diagnostics=1');await page.getByRole('button',{name:'Enter tour',exact:true}).click();await page.waitForFunction(()=>window.tourRuntime?.ready);
 await page.getByRole('button',{name:/Show all views$/}).click();assert.equal(await page.getByRole('group',{name:'All views'}).getByRole('button').count(),1);assert.equal(await page.getByRole('button',{name:'Go to view: Private entry'}).count(),0);await page.keyboard.press('Escape');
 await page.evaluate(async()=>{
  const r=window.tourRuntime,require=(value,message)=>{if(!value)throw Error(message);};
  r.renderer.setAnimationLoop(null);
  // selectScene resolves resource preparation. Keep rendering actual frames
  // until the first-view cover is ready to reveal, without bypassing that gate.
  const displayed=async()=>{const deadline=performance.now()+15000;while(!r.ready&&!r.status&&performance.now()<deadline){r.frame(r.last+20);await new Promise(resolve=>setTimeout(resolve,8));}require(r.ready||!!r.status,'Scene did not display before the test deadline');};
  const select=async(...args)=>{await r.selectScene(...args);if(r.firstDisplay)require(!r.ready&&!!r.loading,'Prepared resources stay covered until a real frame is available');await displayed();};
  for(const mode of ['fly','explore','jumps']){
   r.setMode(mode);await r.modeTransition;await select('b');require(r.mode===mode&&r.ready,mode+' preserved into second scene');
   await select('a');require(r.mode===mode&&r.ready,mode+' preserved back to first scene');
  }
  r.setMode('fly');await r.modeTransition;await Promise.all([r.selectScene('b'),r.selectScene('a')]);await displayed();require(r.active.id==='a'&&r.mode==='fly'&&r.ready,'Rapid selections preserve mode');
  r.project.scenes.find(s=>s.id==='bad').source='missing.sog';await select('bad');require(!r.ready&&r.mode==='fly','Failure preserves selected mode');
  r.active.source='main.sog';await select('bad');require(r.ready&&r.mode==='fly','Retry preserves mode');
  await select('c');require(r.mode==='jumps'&&r.ready,'Disabled mode falls back to enabled mode');
  r.setMode('jumps');await r.modeTransition;await select('a','hidden');require(r.currentViewpoint==='hidden','Unlisted explicit entry remains reachable in Viewpoints');
  r.setMode('explore');await r.modeTransition;await select('b','hidden');require(r.mode==='explore'&&Math.abs(r.rig.position.x-4)<.03,'Walk scene links ground at explicit entry');
  r.setMode('jumps');await r.modeTransition;r.activate(r.bubbles.children[0]);require(r.currentViewpoint==='hidden','Unlisted viewpoint bubble remains reachable');
  const target=r.project.scenes.find(s=>s.id==='a');target.entry='hidden';
  r.setMode('jumps');await r.modeTransition;await select('a');require(r.currentViewpoint==='hidden','Ordinary scene arrival uses unlisted entry');
  r.setMode('explore');await r.modeTransition;const second=r.project.scenes.find(s=>s.id==='b');second.collider='';
  await select('b');require(r.mode==='jumps'&&r.ready,'Missing collider falls back without collision-free walking');second.collider=r.project.scenes.find(scene=>scene.id==='a').collider;
  await select('a');r.setMode('explore');await r.modeTransition;require(r.mode==='explore','Walk active before invalid destination');second.viewpoints[0].position=[30,1.7,30];await select('b');
  require(r.mode==='jumps'&&r.ready,'Invalid walking start falls back to enabled Viewpoints');second.viewpoints[0].position=[0,1.7,3];
  await select('a');r.setMode('jumps');await r.modeTransition;
  target.viewpoints.forEach(v=>v.listed=false);await select('a');require(r.ready&&r.currentViewpoint==='hidden','All unlisted scenes remain usable');
  target.viewpoints[0].listed=true;
  // Reload authored fixture data through a real selection. The viewer's React
  // state cannot observe this test's direct in-place project mutation alone.
  await select('b');await select('a');
  r.shortcuts.sync(r,false,undefined,'',false,r.shortcutActions);
  const labels=r.wristDock.children.map(object=>object.userData.label);require(labels.includes('Starting view')&&!labels.includes('Private entry'),'XR shortcuts filter unlisted views');
 });
 await page.getByRole('button',{name:/Show all views$/}).click();assert.equal(await page.getByRole('group',{name:'All views'}).getByRole('button').count(),1);
 await page.screenshot({path:path.join(root,'visitor.png')});
 console.log('PASS: exported scene-mode continuity, rapid loads, failure/retry, fallback, unlisted links/entries and XR menu filtering');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
