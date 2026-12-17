// Run after npm run build. SPARK_RADIX_EDITOR_EXE selects the packaged editor.
import {_electron as electron,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {blankProject,newScene,ProjectSchema} from '../shared/project.mjs';
import {floorVoxels,writeCollider} from './voxel-runtime-harness.mjs';
import {exportTourPortable} from './export-tour-portable.mjs';
import {singleSogFixture,sogLodFixture} from '../tests/sog-fixtures.mjs';

const root=path.resolve('test-output','ruler-'+Date.now()),folder=path.join(root,'tour');
const file=path.join(folder,'config/tour.json');
await fs.mkdir(path.dirname(file),{recursive:true});
const scenes=[newScene('one','Known roof','sample.sog'),newScene('two','Second roof','tiles/lod-meta.json')];
scenes[0].transform.scale=1.5;
const aerial=newScene('large','Large scale','large.sog');
aerial.transform={position:[0,0,0],rotation:[-Math.PI/2,0,0],scale:539.52};
scenes.push(aerial);
await fs.writeFile(path.join(folder,'large.sog'),singleSogFixture());
scenes[1].transform={scale:1,position:[1,0,-1],rotation:[0,.2,0]};
scenes[1].collider=await writeCollider(folder,'floor',floorVoxels(),scenes[1].transform);
scenes[1].colliderTransform=structuredClone(scenes[1].transform);
for(const scene of scenes)scene.viewpoints[0].thumbnail='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD7/bAAAAAElFTkSuQmCC';
await fs.writeFile(file,JSON.stringify(ProjectSchema.parse({...blankProject(),scenes,startScene:'one'})));
await fs.writeFile(path.join(folder,'config/hosting.json'),JSON.stringify({assetBaseUrl:'./',sceneUrls:{}}));
await fs.writeFile(path.join(folder,'sample.sog'),singleSogFixture());
for(const [name,bytes] of Object.entries(sogLodFixture().files)){
 const target=path.join(folder,'tiles',name);
 await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,bytes);
}
const exe=process.env.SPARK_RADIX_EDITOR_EXE,api=process.env.SPARK_RADIX_TEST_BACKEND||'webgpu';
const args=['--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-features=CalculateNativeWinOcclusion','--enable-webgl','--enable-unsafe-webgpu'];
if(api==='webgpu-gl')args.push('--use-angle=swiftshader','--enable-unsafe-swiftshader');
const app=await electron.launch({...exe?{executablePath:path.resolve(exe),args}:{args:[path.resolve('.'),...args]},
 env:{...process.env,SPARK_TEST:'1',SPARK_TEST_PROFILE:path.join(root,'profile')},timeout:60000});
let page;
try{
 console.log(root);
 page=await app.firstWindow();page.setDefaultTimeout(12000);
 await app.evaluate(({BrowserWindow,dialog},folder)=>{
  const win=BrowserWindow.getAllWindows()[0];win.setSize(1500,920);win.showInactive();
  dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});
  dialog.showMessageBox=async()=>({response:1,checkboxChecked:false});
 },folder);
 const errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
 page.on('console',m=>{if(m.type()==='error'||m.text().includes('Surface depth'))console.log(m.text().slice(0,500));});
 await page.waitForSelector('.studio');
 const url=new URL(page.url());url.searchParams.set('diagnostics','1');url.searchParams.set('radixBackend',api);
 await page.goto(url.href);await page.waitForSelector('.studio');
 await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text;}}}));
 const button=name=>page.getByRole('button',{name,exact:true});
 const ready=async id=>{
  await page.waitForFunction(id=>{const r=window.tourRuntime;return r?.active?.id===id&&r.ready&&!r.loading&&r.getRenderStats().shown>0;},id,{timeout:45000});
  await page.waitForTimeout(800);
 };
 const state=()=>page.evaluate(()=>window.__studioCloseState());
 const camera=()=>page.evaluate(()=>window.tourRuntime.camera.matrixWorld.elements.slice(12,15));
 const display=page.locator('.measure-tool output');
 const point=async x=>page.evaluate(x=>{
  const r=window.tourRuntime,rect=r.renderer.domElement.getBoundingClientRect();
  const p=r.content.localToWorld(r.camera.position.clone().set(x,1.76,.24)).project(r.camera);
  return [(p.x+1)*rect.width/2+rect.left,(1-p.y)*rect.height/2+rect.top];
 },x);
 const measure=async()=>{
  await button('Measure & Scale').click();
  await page.mouse.click(550,265);
  await expect(page.getByText(/No surface here/)).toBeVisible();
  await expect(button('Point A')).toBeDisabled();
  for(const x of [-.3,.3]){
   const pos=await point(x);console.log('Click',pos);
   await page.mouse.click(...pos);
   await expect(button(x<0?'Point A':'Point B')).toBeEnabled({timeout:4000});
  }
  await expect(display).toBeVisible();
  console.log('Length',await display.innerText());
  if(api==='webgpu')await expect(page.getByText(/Approximate surface pick/)).toHaveCount(0);
 };
 await page.getByRole('navigation',{name:'Editor menu'}).getByRole('button',{name:'File',exact:true}).click();
 await page.getByRole('menuitem',{name:'Open project',exact:true}).click();
 await ready('one');
 const snapshot=await state();
 console.log('Backend',await page.evaluate(()=>window.tourRuntime.getRenderStats().backend));
 await measure();
 await button('Copy measurement').click();await expect.poll(()=>page.evaluate(()=>window.copied)).toBe(await display.innerText());
 await page.getByLabel('Measurement units').selectOption('ft-in');await expect(display).toContainText('′');
 await page.getByLabel('Measurement units').selectOption('m');
 const length=await display.innerText();
 if(api==='webgpu')assert.ok(Math.abs(parseFloat(length)-.9)<.005);
 await button('Use as reference').click();
 await button('Point B').click();await expect(button('Point B')).toHaveAttribute('aria-pressed','true');
 await button('Point A').click();
 const drag=async(cancel)=>{
  const [x,y]=await point(-.3);
  await page.mouse.move(x+34,y);await page.mouse.down();
  await page.mouse.move(x+60,y,{steps:5});await expect(display).not.toHaveText(length);
  if(cancel)await page.keyboard.press('Escape');
  await page.mouse.up();
 };
 await drag(true);await expect(display).toHaveText(length);
 await drag(false);
 assert.deepEqual((await state()).project,snapshot.project);
 assert.deepEqual((await state()).dirty,snapshot.dirty);
 await page.locator('.object-row strong').getByText('Second roof',{exact:true}).click();
 await ready('two');await expect(display).toHaveCount(0);
 await measure();
 const before=await camera();
 await button('Set scene scale').click();
 await expect(page.getByLabel('Target distance')).toHaveValue(length);
 await page.getByLabel('Target distance').fill('-2');await expect(button('Apply scale')).toBeDisabled();
 await page.getByLabel('Target distance').fill('12′ 6″');await expect(button('Apply scale')).toBeEnabled();
 await button('Use').click();
 await page.screenshot({path:path.join(root,'calibrate.png')});
 await expect(page.getByText(/Changing scale can disable collision/)).toBeVisible();
 await button('Apply scale').click();await expect(display).toHaveText(length);
 await expect(button('Set up collision')).toBeVisible();
 const applied=(await state()).project.scenes[1].transform;
 assert.ok(Math.abs(applied.scale-1.5)<.05,JSON.stringify(applied));
 assert.deepEqual(applied.position,[1,0,-1]);assert.deepEqual(applied.rotation,[0,.2,0]);
 (await camera()).forEach((v,i)=>assert.ok(Math.abs(v-(before[i]-applied.position[i])*applied.scale-applied.position[i])<1e-5));
 await button('Undo').click();await expect.poll(async()=>(await state()).project.scenes[1].transform.scale).toBe(1);
 await expect.poll(()=>page.evaluate(()=>window.tourRuntime.collisionState)).toBe('ready');
 await button('Redo').click();await expect(display).toHaveText(length);
 await expect.poll(()=>page.evaluate(()=>window.tourRuntime.collisionState)).toBe('stale');
 await page.screenshot({path:path.join(root,'result.png')});
 await button('Hide inspector panel').click();await expect(display).toHaveText(length);
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1050,720));
 await page.waitForTimeout(350);
 await page.screenshot({path:path.join(root,'compact.png')});
 await button('Measure again').click();await expect(display).toHaveCount(0);
 await button('Done').click();await expect(page.locator('.ruler-overlay')).toHaveCount(0);
 await button('Save').click();await expect.poll(async()=>(await state()).dirty).toBe(false);
 assert.deepEqual(JSON.parse(await fs.readFile(file,'utf8')).scenes[1].transform,applied);
 await button('Show inspector panel').click();
 await page.locator('summary').filter({hasText:'Splat transform'}).click();
 await button('Set scale from two points').click();
 await expect(page.locator('.measure-tool header')).toContainText('Set scene scale');
 await page.keyboard.press('Escape');await expect(page.locator('.measure-tool')).toHaveCount(0);
 // Compare the numeric field, the drawn guide and the actual camera in a rotated scene.
 await page.locator('.object-row strong').getByText('Large scale',{exact:true}).click();
 await ready('large');
 await page.locator('.inspector-tabs').getByRole('button',{name:'View',exact:true}).click();
 const type=page.getByLabel('Viewpoint type',{exact:true}),radius=page.getByLabel('Orbit radius · meters',{exact:true});
 await type.selectOption('orbit');
 await expect(radius).toHaveValue('3');
 await radius.fill('1');
 await expect.poll(async()=>(await state()).project.scenes[2].viewpoints[0].orbit.radius*539.52).toBeCloseTo(1,8);
 await page.waitForFunction(()=>Math.abs(window.tourRuntime.viewGeometry.view.orbit.radius*539.52-1)<1e-8);
 const distances=await page.evaluate(()=>{
  const rt=window.tourRuntime,g=rt.viewGeometry;
  rt.jump('start',false);
  const point=h=>h.getWorldPosition(rt.camera.position.clone()),center=point(g.primary());
  return [point(g.handles().find(h=>h.name==='radius')).distanceTo(center),point(rt.camera).distanceTo(center)];
 });
 for(const m of distances)assert.ok(Math.abs(m-1)<1e-7,String(distances));
 console.log('Orbit guide and camera in meters',distances);
 // Jump schedules a thumbnail after the view settles. Let it finish before
 // changing the view and saving, or it can dirty the fixture during export.
 await page.waitForFunction(()=>!window.tourRuntime.thumbnailPending&&!window.tourRuntime.stereoPending);
 await type.selectOption('slider');
 await expect(page.getByLabel('Plane width · meters')).toHaveValue('4');
 await expect(page.getByLabel('Plane height · meters')).toHaveValue('2');
 await page.getByLabel('Plane width · meters').fill('6');
 await expect.poll(async()=>(await state()).project.scenes[2].viewpoints[0].slider.bounds[0]*539.52).toBeCloseTo(6,8);
 await button('Undo').click();await button('Undo').click();await expect(radius).toHaveValue('1');
 await button('Save').click();await expect.poll(async()=>(await state()).dirty).toBe(false);
 const output=path.join(root,'export');
 await fs.mkdir(output);
 await app.evaluate(({dialog},output)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[output]});},output);
 await exportTourPortable(page);
 const exported=JSON.parse(await fs.readFile(path.join(output,'config/tour.json'),'utf8'));
 assert.deepEqual(exported.scenes[1].transform,applied);
 assert.ok(Math.abs(exported.scenes[2].viewpoints[0].orbit.radius*539.52-1)<1e-8);
 assert.ok(!JSON.stringify(exported).includes('ruler'));
 await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});},folder);
 await page.getByRole('navigation',{name:'Editor menu'}).getByRole('button',{name:'File',exact:true}).click();
 await page.getByRole('menuitem',{name:'Open project',exact:true}).click();
 await ready('one');
 assert.deepEqual((await state()).project.scenes[1].transform,applied);
 assert.ok(Math.abs((await state()).project.scenes[2].viewpoints[0].orbit.radius*539.52-1)<1e-8);
 assert.deepEqual(errors,[]);
 console.log('Ruler checks passed',applied);
} catch(error){
 if(page){console.log(await page.locator('.measure-tool').allTextContents());await page.screenshot({path:path.join(root,'failure.png')}).catch(()=>{});}
 throw error;
} finally{await app.close();}
