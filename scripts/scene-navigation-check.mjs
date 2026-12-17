import {singleSogFixture} from '../tests/sog-fixtures.mjs';
import {chromium,_electron as electron} from '@playwright/test';
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
import {blankProject,newScene} from '../shared/project.mjs';import {floorVoxels,identity,writeCollider} from './voxel-runtime-harness.mjs';
import {exportTourPortable} from './export-tour-portable.mjs';
const root=path.resolve('test-output','scene-navigation-'+Date.now()),project=path.join(root,'project'),out=path.join(root,'export');
await fs.mkdir(path.join(project,'config'),{recursive:true});await fs.mkdir(out);
const p=blankProject(),a=newScene('a','First','main.sog');a.collider=await writeCollider(project,'floor',floorVoxels(),identity());a.walkStart=a.entry;a.modes.push('explore');
a.viewpoints.push({id:'hidden',name:'Private entry',listed:false,position:[4,1.7,-2],rotation:[0,.4,0],autoAnimate:true,description:'Marker only',vrScale:3});
a.hotspots=[{id:'hidden-link',label:'Entry',position:[0,1,0],kind:'viewpoint',target:'hidden'}];
const b=structuredClone(a);b.id='b';b.name='Second';
const c=structuredClone(a);c.id='c';c.name='Limited';c.modes=['jumps'];
const hall=structuredClone(a);hall.id='hall';hall.name='Hall';hall.modes=['explore','fly'];
a.hotspots.push({id:'enter',label:'Enter',position:[1,1,0],kind:'scene',target:'hall',viewpoint:'hidden'});
hall.hotspots.push({id:'exit',label:'Exit',position:[1,1,0],kind:'scene',target:'a',viewpoint:'hidden'});
const bad=structuredClone(a);bad.id='bad';bad.name='Failed';bad.source='main.sog';
p.scenes=[a,b,c,bad,hall];p.startScene='a';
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
 await page.evaluate(()=>window.tourRuntime.jump('hidden',false));
 assert.equal(await page.evaluate(()=>window.tourRuntime.currentViewpoint),'hidden','Author can still edit the unlisted view');
 await page.getByTitle('Preview visitor experience',{exact:true}).click();
 await page.waitForFunction(()=>{const r=window.tourRuntime;return !r.editing&&r.mode==='explore'&&!r.currentViewpoint&&!r.navigator;});
 await page.getByTitle('Preview visitor experience',{exact:true}).click();
 await page.waitForFunction(()=>window.tourRuntime.editing);
 await page.getByRole('button',{name:'Save',exact:true}).click();await page.locator('.statusbar [role=status]').filter({hasText:'Project saved.'}).waitFor();
 await choose(out);await exportTourPortable(page);
 await choose(project);await openProject();
 assert.equal(await page.evaluate(()=>window.tourRuntime.active.viewpoints.find(v=>v.id==='hidden').listed),false);
 assert.equal(JSON.parse(await fs.readFile(path.join(out,'config/tour.json'),'utf8')).scenes[0].viewpoints.find(v=>v.id==='hidden').listed,false);
 console.log('PASS: native Listed control, save/reopen and folder export',root);
}finally{await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(win=>win.destroy())).catch(()=>{});await app.close();}
const {startServer}=createRequire(import.meta.url)('../desktop/server.cjs'),{server,url}=await startServer({root:out});
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
 const page=await browser.newPage();await page.goto(url+'?diagnostics=1&radixBackend=webgpu-gl');await page.getByRole('button',{name:'Enter tour',exact:true}).click();await page.waitForFunction(()=>window.tourRuntime?.ready);
 await page.getByRole('button',{name:/Show all views$/}).click();assert.equal(await page.getByRole('group',{name:'All views'}).getByRole('button').count(),1);assert.equal(await page.getByRole('button',{name:'Go to view: Private entry'}).count(),0);await page.keyboard.press('Escape');
 // Reproduce a return trip through a Walk/Free fly scene with Viewpoints remembered.
 await page.evaluate(()=>window.tourRuntime.setMode('jumps'));
 for(const [link,scene] of [['enter','hall'],['exit','a']]){
  await page.evaluate(link=>{const r=window.tourRuntime;r.activate(r.bubbles.children.find(c=>c.userData.id===link));},link);
  await page.waitForFunction(id=>window.tourRuntime.active?.id===id&&window.tourRuntime.ready,scene);
  const read=()=>page.evaluate(()=>{const r=window.tourRuntime;return [r.mode,r.currentViewpoint,!!r.navigator,r.rig.rotation.y,r.camera.rotation.x];});
  const before=await read();
  assert.deepEqual(before.slice(0,3),['explore','',false]);
  assert.ok(Math.abs(before[3]-.4)<.001);
  await page.mouse.move(500,300);await page.mouse.down();await page.mouse.move(600,330,{steps:5});await page.mouse.up();
  const after=await read();
  assert.ok(Math.abs(after[3]-before[3]-.3)<.001&&Math.abs(after[4]-before[4]-.09)<.001,'drag looks freely after '+link);
 }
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
  const marker=mode=>require(r.mode===mode&&!r.currentViewpoint&&!r.navigator&&!r.flight&&!r.descriptionLabel&&r.vrScale===1&&Math.abs(r.rig.position.x-4)<.03&&Math.abs(r.rig.rotation.y-.4)<.001,'Unlisted entry places the visitor in '+mode+' without activating a viewpoint');
  r.setMode('jumps');await r.modeTransition;await select('a','hidden');marker('explore');
  r.setMode('explore');await r.modeTransition;await select('b','hidden');require(r.mode==='explore'&&Math.abs(r.rig.position.x-4)<.03,'Walk scene links ground at explicit entry');
  r.setMode('jumps');await r.modeTransition;r.activate(r.bubbles.children[0]);await r.modeTransition;marker('explore');
  r.setMode('jumps');require(r.currentViewpoint==='start','Viewpoints returns to a listed view');
  r.setMode('fly');await r.modeTransition;await select('a','hidden');marker('fly');
  await select('c','hidden');marker('jumps');
  r.keys.add('ArrowRight');r.frame(r.last+20);r.keys.clear();
  require(r.rig.rotation.y<.4&&Math.abs(r.rig.position.x-4)<.03,'Viewpoints-only marker permits looking around while staying in place');
  const target=r.project.scenes.find(s=>s.id==='a');target.entry='hidden';
  r.setMode('jumps');await r.modeTransition;await select('a');
  require(r.mode==='explore'&&!r.currentViewpoint&&Math.abs(r.rig.position.x)<.03,'Ordinary Walk uses its designated start');
  target.walkStart='hidden';await select('a');marker('explore');
  r.setMode('explore');await r.modeTransition;const second=r.project.scenes.find(s=>s.id==='b');second.collider='';
  await select('b','hidden');marker('fly');
  r.setMode('explore');await r.modeTransition;
  await select('b');require(r.mode==='jumps'&&r.ready,'Missing collider falls back without collision-free walking');second.collider=r.project.scenes.find(scene=>scene.id==='a').collider;
  await select('a');r.setMode('explore');await r.modeTransition;require(r.mode==='explore','Walk active before invalid destination');second.viewpoints[0].position=[30,1.7,30];await select('b');
  require(r.mode==='jumps'&&r.ready,'Invalid walking start falls back to enabled Viewpoints');second.viewpoints[0].position=[0,1.7,3];
  await select('a');r.setMode('jumps');await r.modeTransition;
  target.viewpoints.forEach(v=>v.listed=false);await select('a');marker('explore');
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
