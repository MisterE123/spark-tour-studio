// Run after npm run build. Exercise the real editor, then the folder it exports.
import {_electron as electron,chromium,expect} from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {blankProject,newScene} from '../shared/project.mjs';
import {addContentBubble} from '../shared/authoring.mjs';
import {singleSogFixture} from '../tests/sog-fixtures.mjs';
import {exportTourPortable} from './export-tour-portable.mjs';

const root=path.resolve('test-output','bubble-style-'+Date.now()),folder=path.join(root,'project'),out=path.join(root,'export');
console.log(root);
await fs.mkdir(path.join(folder,'config'),{recursive:true});await fs.mkdir(out);
const p=blankProject(),scene=newScene('museum','Museum','museum.sog');
p.scenes=[scene,newScene('garden','Garden','museum.sog')];p.startScene=scene.id;
scene.background={type:'solid',color:'#243c48'};
for(const [id,x] of [['Door',0],['Exhibit',-.6],['Garden',.6]]){
 addContentBubble(p,scene.id,id,[x,2.36,0]);
 scene.hotspots.at(-1).label=id;
}
await fs.writeFile(path.join(folder,'museum.sog'),singleSogFixture());
await fs.writeFile(path.join(folder,'config/tour.json'),JSON.stringify(p));await fs.writeFile(path.join(folder,'config/hosting.json'),'{}');
const args=['--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-features=CalculateNativeWinOcclusion'];
const executablePath=process.env.SPARK_PACKAGED?path.resolve(process.env.SPARK_PACKAGE_DIR||'release/win-unpacked','3DGS Perspectives Studio.exe'):undefined;
const app=await electron.launch({executablePath,args:executablePath?args:['.',...args],env:{...process.env,SPARK_TEST:'1',SPARK_TEST_PROFILE:path.join(root,'profile')},timeout:60000});
const errors=[];
const states=page=>page.evaluate(()=>window.tourRuntime.bubbles.children.map(b=>{
 const glow=b.children.find(c=>c.userData.pulse);
 return [b.userData.tint,glow?.material.color.getHexString()??null];
}));
const expected=[['#ee6735','ffdd33'],['#30b3ce',null],['#30b3ce',null]];
try{
 const page=await app.firstWindow();
 page.setDefaultTimeout(60000);page.on('pageerror',e=>errors.push(e.message));
 await page.waitForSelector('.studio');await page.goto(page.url()+'?diagnostics=1');
 const choose=dir=>app.evaluate(({dialog},dir)=>{dialog.showOpenDialog=async()=>({filePaths:[dir],canceled:false});},dir);
 const byLabel=name=>page.getByLabel(name,{exact:true});
 const button=name=>page.getByRole('button',{name,exact:true});
 async function open(){
  await choose(folder);await page.waitForFunction(()=>!!window.tourRuntime);
  await page.evaluate(()=>window.previousProject=window.tourRuntime.project);
  await button('File').click();await page.getByRole('menuitem',{name:'Open project',exact:true}).click();
  await page.waitForFunction(()=>window.tourRuntime?.ready&&window.tourRuntime.active?.id==='museum'&&window.tourRuntime.project!==window.previousProject);
 }
 const hex=async(label,value)=>{const input=byLabel(label+' hex');await input.fill(value);await input.press('Enter');};
 const show=async title=>{const heading=page.locator('summary').filter({hasText:title}).first();if(!(await heading.evaluate(el=>el.parentElement.open)))await heading.click();};
 try{
  await open();
  await show('Background');
  await hex('Top hemisphere color','375165');
  await expect(byLabel('Bottom hemisphere color')).toHaveValue('#243c48');
  await button('Tour settings').click();
  await show('Browser & link previews');
  await byLabel('Use custom browser theme color').check();
  await button('Project colors for Browser theme color').click();
  await button('Use #375165 for Browser theme color').click();
  await expect(byLabel('Browser theme color')).toHaveValue('#375165');
  await hex('Tour glass tint','315d86');await byLabel('Tour glass pulse glow').selectOption('on');
  await byLabel('Glass shade').press('ArrowRight');
  await expect(byLabel('Tour bubble tint')).toHaveValue('#315d86');
  await expect(byLabel('Tour bubble pulse glow')).toHaveValue('inherit');
  await expect.poll(()=>states(page)).toEqual(Array(3).fill(['#315d86','5db1ff']));
  await hex('Tour bubble tint','#ee6735');await byLabel('Tour bubble pulse glow').selectOption('off');
  await expect.poll(()=>states(page)).toEqual(Array(3).fill(['#ee6735',null]));
  await byLabel('Tour bubble tint').scrollIntoViewIfNeeded();
  await page.locator('.tour-settings-dialog').screenshot({path:path.join(root,'defaults.png')});
  await button('Close settings').click();await show('Bubble overrides');
  await byLabel('Scene bubble tint').evaluate(el=>{
   for(const value of ['#000011','#30b3ce']){el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));}
   el.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await byLabel('Scene bubble pulse glow').selectOption('on');
  await expect.poll(()=>states(page)).toEqual(Array(3).fill(['#30b3ce','3bdeff']));
  await byLabel('Scene bubble pulse glow').selectOption('off');
  await page.getByRole('tab',{name:'Bubbles',exact:true}).click();
  await page.locator('.object-row strong').getByText('Door',{exact:true}).click();await show('Appearance & position');
  await expect(byLabel('Bubble tint')).toHaveValue('#30b3ce');
  await button('Project colors for Bubble tint').click();
  await expect(button('Use #243C48 for Bubble tint')).toBeVisible();
  await button('Use #EE6735 for Bubble tint').click();
  await byLabel('Bubble pulse glow').selectOption('on');
  await hex('Bubble glow color','fd3');
  await byLabel('Bubble glow strength').press('ArrowRight');await byLabel('Bubble glow cycle').press('ArrowLeft');
  await expect.poll(()=>states(page)).toEqual(expected);
  await button('Use scene for Bubble tint').click();await expect(byLabel('Bubble tint')).toHaveValue('#30b3ce');
  await page.getByRole('button',{name:'Edit',exact:true}).click();await page.getByRole('menuitem',{name:'Undo',exact:true}).click();
  await expect.poll(()=>states(page)).toEqual(expected);
  await button('Project colors for Bubble tint').click();
  const inspector=page.locator('aside.inspector'),style=inspector.locator('.bubble-style');
  await style.scrollIntoViewIfNeeded();await inspector.screenshot({path:path.join(root,'bubble.png')});
  const resize=page.getByRole('separator',{name:'Resize inspector panel'});
  for(let i=0;i<5;i++)await resize.press('ArrowRight');
  await expect(resize).toHaveAttribute('aria-valuenow','240');
  await style.scrollIntoViewIfNeeded();await inspector.screenshot({path:path.join(root,'narrow.png')});
  assert.ok(await style.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert.ok(await style.locator('input[type=text]').evaluateAll(fields=>fields.every(el=>el.scrollWidth<=el.clientWidth+1)),'entire hex value is readable');
  await button('Save').click();await page.getByText('Project saved.',{exact:true}).waitFor();
  const saved=JSON.parse(await fs.readFile(path.join(folder,'config/tour.json'),'utf8'));
  assert.deepEqual(saved.recentColors,['#ffdd33','#ee6735','#30b3ce','#315d86','#375165']);
  assert.equal(saved.scenes[0].bubbles.pulse,null);
  assert.deepEqual(saved.scenes[0].hotspots[0].pulse,{color:'#ffdd33',strength:.85,period:2.3});
  await open();await expect.poll(()=>states(page)).toEqual(expected);
  assert.deepEqual(await page.evaluate(()=>window.tourRuntime.project.recentColors),saved.recentColors);
  await choose(out);await exportTourPortable(page);
  assert.deepEqual(errors,[]);console.log('PASS inheritance, palette, independent pulse, reset, undo, save, reopen and folder export');
 }catch(e){await page.screenshot({path:path.join(root,'failure.png')});throw e;}
}finally{
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.destroy())).catch(()=>{});await app.close();
}
const exported=JSON.parse(await fs.readFile(path.join(out,'config/tour.json'),'utf8'));
assert.ok(!('recentColors' in exported));
assert.ok((await fs.readFile(path.join(out,'index.html'),'utf8')).includes('--glass-strong:rgba(21,39,56,0.27)'));
const {startServer}=createRequire(import.meta.url)('../desktop/server.cjs');
const {server,url}=await startServer({root:out});
const browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL||'chrome',args:['--enable-unsafe-swiftshader']});
try{
 const page=await browser.newPage({viewport:{width:1200,height:760},reducedMotion:'no-preference'});
 page.on('pageerror',e=>errors.push(e.message));await page.goto(url+'?diagnostics=1');
 await page.getByRole('button',{name:'Enter tour',exact:true}).click();
 await page.waitForFunction(()=>window.tourRuntime?.ready);
 await expect.poll(()=>states(page)).toEqual(expected);
 const glow=()=>page.evaluate(()=>window.tourRuntime.bubbles.children[0].children.find(c=>c.userData.pulse).material.opacity);
 const start=await glow();await expect.poll(async()=>Math.abs(await glow()-start)).toBeGreaterThan(.15);
 await page.screenshot({path:path.join(root,'visitor.png')});
 await page.setViewportSize({width:390,height:844});await page.emulateMedia({reducedMotion:'reduce'});
 await expect.poll(glow).toBeCloseTo(.85*(.18+.82*.75),3);
 await page.screenshot({path:path.join(root,'mobile.png')});
 const probe=await page.evaluate(()=>{
  const rt=window.tourRuntime,b=rt.bubbles.children[0],halo=b.children.find(c=>c.userData.pulse);
  const tex=b.children.find(c=>c.userData.glass).material.map.image;
  const [r,g,blue,alpha]=tex.getContext('2d').getImageData(128,128,1,1).data;
  const sample=distance=>{
   const eye=b.getWorldPosition(b.position.clone());eye.z+=distance;
   const {appearance}=rt.updateBubbleVisibility(b,eye);
   return {opacity:halo.material.opacity,shown:b.visible,interactive:appearance.interactive};
  };
  rt.active.bubbles.fadeDistance=10;
  return {pixel:[r,g,blue,alpha],near:sample(1),half:sample(6),far:sample(11)};
 });
 const [r,g,b,a]=probe.pixel;
 assert.ok(r>g&&g>b&&Math.abs(a-41)<=1,'the glass is orange at the original translucency');
 assert.ok(probe.near.shown&&probe.near.interactive&&Math.abs(probe.near.opacity/2-probe.half.opacity)<.001);
 assert.deepEqual(probe.far,{opacity:0,shown:false,interactive:false});
 assert.deepEqual(errors,[]);console.log('PASS exported tint and glow, live pulse and reduced motion');
}finally{await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
