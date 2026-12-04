import {_electron as electron,expect} from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {zipSync} from 'fflate';
import {plyFixture} from '../tests/fixtures.mjs';
import {sogLodFixture} from '../tests/sog-fixtures.mjs';
import {exportTourPortable} from './export-tour-portable.mjs';

const require=createRequire(import.meta.url);
const {sogFiles}=require('../desktop/sogs.cjs');
const {localReference}=require('../desktop/asset-paths.cjs');
const executable=process.env.SPARK_RADIX_EDITOR_EXE?path.resolve(process.env.SPARK_RADIX_EDITOR_EXE):undefined;
const root=path.resolve('test-output','single-sog-20261128',`electron-${Date.now()}`);
const projectRoot=path.join(root,'project'),exportRoot=path.join(root,'export'),inputRoot=path.join(root,'inputs');
const streamedRoot=path.join(inputRoot,'Streamed Gallery'),streamedFile=path.join(streamedRoot,'lod-meta.json');
const plyFile=path.join(inputRoot,'Archive Gallery.ply'),objectFile=path.join(inputRoot,'Object #100%20 東.SOG');
const standaloneFile=path.join(inputRoot,'Standalone Gallery.sog');
const plyBytes=plyFixture(256),{files}=sogLodFixture();
const archive=Buffer.from(zipSync(Object.fromEntries(Object.entries(files).filter(([name])=>name.startsWith('0_0/')).map(([name,bytes])=>[name.slice(4),bytes]))));
const result={root,editor:executable||'development',checks:[],pageErrors:[]};
const checked=message=>{result.checks.push(message);console.log(message);};
const json=async file=>JSON.parse(await fs.readFile(file,'utf8'));
const config=folder=>json(path.join(folder,'config','tour.json'));
const asset=(folder,reference)=>path.join(folder,localReference(reference).path);

await fs.mkdir(projectRoot,{recursive:true});await fs.mkdir(exportRoot);await fs.mkdir(streamedRoot,{recursive:true});
await fs.writeFile(plyFile,plyBytes);await fs.writeFile(objectFile,archive);await fs.writeFile(standaloneFile,archive);
for(const [name,bytes] of Object.entries(files)){
 const file=path.join(streamedRoot,name);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,bytes);
}

let app,page;
try{
 const args=['--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-features=CalculateNativeWinOcclusion','--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader'];
 app=await electron.launch({...executable?{executablePath:executable,args}:{args:[path.resolve('.'),...args]},env:{...process.env,SPARK_TEST:'1',SPARK_TEST_PROFILE:path.join(root,'profile')},timeout:60000});
 page=await app.firstWindow();page.setDefaultTimeout(30000);
 // A hidden Electron window may never submit its final composited frame.
 // Present this fixture without giving it keyboard focus.
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].showInactive());
 page.on('pageerror',error=>result.pageErrors.push(error.message));
 await page.waitForSelector('.studio');
 await page.goto(page.url()+'?diagnostics=1&radixBackend=webgpu-gl');
 await app.evaluate(({dialog})=>{
  globalThis.__singleSogDialogs={next:null,pending:null,last:null};
  dialog.showOpenDialog=async(_win,options)=>{
   const picker=globalThis.__singleSogDialogs;
   if(!picker.next)throw Error(`Unexpected chooser ${options?.title}`);
   const {files,hold}=picker.next;picker.next=null;picker.last=options;
   if(hold)await new Promise(resolve=>{picker.pending=resolve;});
   return {filePaths:files,canceled:files.length===0};
  };
 });
 const choose=(files,hold=false)=>app.evaluate(({},next)=>{globalThis.__singleSogDialogs.next=next;},{files,hold});
 const lastPicker=()=>app.evaluate(()=>globalThis.__singleSogDialogs.last);
 const menu=async (group,item)=>{
  await page.getByRole('navigation',{name:'Editor menu',exact:true}).getByRole('button',{name:group,exact:true}).click();
  await page.getByRole('menuitem',{name:item,exact:true}).click();
 };
 // Issue #27: one New scene chooser in place of the per-format Add entries.
 const newScene=async type=>{await menu('Add','New scene…');await page.getByRole('dialog',{name:'New scene',exact:true}).getByRole('button',{name:type}).click();};
 const state=()=>page.evaluate(()=>structuredClone(window.__studioCloseState()));
 const queue=()=>page.evaluate(()=>window.studio.getImportQueue());
 const closeImports=()=>page.getByRole('button',{name:'Close settings',exact:true}).click();
 const selectRow=name=>page.locator('.object-row strong').getByText(name,{exact:true}).click();
 const sceneById=async id=>(await state()).project.scenes.find(scene=>scene.id===id);
 const contentById=async id=>(await state()).project.pages.find(content=>content.id===id);
 const waitScene=async id=>{
  await page.waitForFunction(id=>{
   const runtime=window.tourRuntime;
   return runtime?.active?.id===id&&runtime.ready&&!runtime.loading&&runtime.getRenderStats().shown>0;
  },id,{timeout:120000});
 };
 const selectScene=async scene=>{
  await page.getByRole('tab',{name:'Scenes',exact:true}).click();await selectRow(scene.name);await waitScene(scene.id);
 };
 const openProject=async(folder,sceneId)=>{
  await choose([folder]);await menu('File','Open project');
  await expect.poll(async()=>(await queue()).jobs.length).toBe(0);
  await expect(page.getByRole('button',{name:'Save',exact:true})).toBeEnabled();
  await waitScene(sceneId);
 };
 const completed=async predicate=>{
  let job;
  await expect.poll(async()=>{
   job=(await queue()).jobs.findLast(predicate);
   if(job?.state==='failed')throw Error(job.error);
   return job?.state==='completed'&&job.acknowledged;
  },{timeout:120000}).toBe(true);
  return job;
 };
 const save=async()=>{
  await page.getByRole('button',{name:'Save',exact:true}).click();
  await expect.poll(async()=>(await state()).dirty).toBe(false);
  const persisted=await config(projectRoot);
  assert.deepEqual(persisted,(await state()).project);
  return persisted;
 };

 await choose([projectRoot]);await menu('File','New project');
 await expect(page.getByRole('button',{name:'Save',exact:true})).toBeEnabled();
 await newScene(/^A PLY file to convert/);
 const format=page.getByLabel('Output format',{exact:true});
 await expect(format).toHaveValue('streamed');
 await format.selectOption('single');
 await expect(page.getByLabel('Reduced LoD levels',{exact:true})).toHaveCount(0);
 await page.getByLabel('Processing',{exact:true}).selectOption('cpu');
 await page.getByLabel('Maximum SH degree',{exact:true}).selectOption('0');
 await choose([plyFile]);await page.getByRole('button',{name:'Choose PLY & queue',exact:true}).click();
 const converted=await completed(job=>job.kind==='ply');
 assert.equal(converted.options.format,'single');assert.equal(converted.options.compute,'cpu');
 assert.match(converted.detail,/single-file SOG scene ready · CPU/);
 const gallery=converted.result;
 assert.match(converted.detail,/256 splats · [\d,.]+ KiB/);
  assert.match(gallery.source,/\/scene\.sog$/);
 assert.equal((await sogFiles(asset(projectRoot,gallery.source),{archiveOnly:true})).count,256);
 assert.deepEqual((await lastPicker()).filters[0].extensions,['ply']);
 await closeImports();await waitScene(gallery.id);
 await page.getByTitle('Preview visitor experience',{exact:true}).click();
 await expect(page.locator('.canvas-badge')).toHaveText('Visitor preview · Single-file SOG / RADIX');
 await waitScene(gallery.id);
 result.renderer=await page.evaluate(()=>{
  const runtime=window.tourRuntime,gl=runtime.renderer.backend.gl,info=gl.getExtension('WEBGL_debug_renderer_info');
  return {backend:runtime.getRenderStats().backend,adapter:gl.getParameter(info?.UNMASKED_RENDERER_WEBGL??gl.RENDERER)};
 });
 assert.match(result.renderer.adapter,/SwiftShader/i);
 await page.getByTitle('Preview visitor experience',{exact:true}).click();
 checked('The native PLY queue defaults to streaming and produces a rendered single-file SOG when selected.');

 await choose([streamedFile]);await newScene(/^A SOGS folder on this computer/);
 const streamed=await completed(job=>job.name==='Streamed Gallery');
 assert.match(streamed.result.source,/\/lod-meta\.json$/);
 await closeImports();await selectScene(streamed.result);
 await expect(page.locator('.canvas-badge')).toContainText('Streamed SOG');
 await choose([standaloneFile]);await newScene(/^A \.sog file on this computer/);
 const imported=await completed(job=>job.kind==='sog');
 assert.match(imported.detail,/[\d,]+ splats · [\d,.]+ KiB/);
 assert.match(imported.result.source,/\/Standalone%20Gallery\.sog$/);
 assert.deepEqual((await lastPicker()).filters[0].extensions,['sog']);
 await closeImports();await selectScene(imported.result);await selectScene(gallery);
 checked('The native pickers independently add and render an existing streamed gallery and a standalone archive.');

 await menu('Add','Information bubble');
 await page.getByLabel('Label',{exact:true}).fill('Neighbor story');
 const neighbor=(await sceneById(gallery.id)).hotspots.find(hotspot=>hotspot.label==='Neighbor story');
 assert.ok(neighbor);
 await menu('Add','Object inspector bubble');
 await page.getByLabel('Label',{exact:true}).fill('Artifact study');
 await expect(page.getByLabel('Bubble type',{exact:true})).toHaveValue('object');
 const bubble=(await sceneById(gallery.id)).hotspots.find(hotspot=>hotspot.label==='Artifact study');
 assert.ok(bubble?.target);assert.notEqual(bubble.target,neighbor.target);
 // The object is an asset field (issue #42): Choose…, then Add a new object file… opens the file dialog.
 const objectField=()=>page.locator('.asset-field').filter({has:page.locator('.asset-field-head > span').getByText('Object',{exact:true})});
 const picker={click:async()=>{await objectField().getByRole('button',{name:'Choose…',exact:true}).click();await page.getByRole('button',{name:'Add a new object file…',exact:true}).click();}};
 await choose([streamedFile]);await picker.click();
 await expect(page.locator('.statusbar').getByRole('status')).toHaveText(/Choose a single-file \.sog archive\.|That is not an object\. Choose an object file\./);
 await expect(objectField().locator('.asset-field-box')).toHaveClass(/empty/);
 await choose([objectFile],true);await picker.click();
 await expect.poll(()=>app.evaluate(()=>!!globalThis.__singleSogDialogs.pending)).toBe(true);
 await selectRow('Neighbor story');
 await app.evaluate(()=>{const dialogs=globalThis.__singleSogDialogs;dialogs.pending();dialogs.pending=null;});
 await expect.poll(async()=>(await contentById(bubble.target)).objectSog||'').toMatch(/\/Object%20%23100%2520%20%E6%9D%B1\.SOG$/);
 assert.equal((await contentById(neighbor.target)).objectSog,undefined);
 const objectBefore=(await contentById(bubble.target)).objectSog;
 assert.deepEqual((await lastPicker()).filters[0].extensions,['sog']);

 await selectRow('Artifact study');
 const story='Look closely at the surviving tool marks.';
 const rich=page.getByRole('textbox',{name:'Bubble rich text',exact:true});
 await rich.fill(story);await rich.press('Control+a');
 await page.getByRole('button',{name:'Bold',exact:true}).click();
 await expect(rich.locator('strong')).toHaveText(story);
 const content=await contentById(bubble.target);
 assert.equal(content.objectSog,objectBefore);assert.equal(content.blocks[0].text,story);
 assert.equal(content.blocks[0].richText.doc.content[0].content[0].marks[0].type,'bold');
 assert.equal((await contentById(neighbor.target)).blocks[0].text,'');

 const previewObject=async()=>{
  await page.getByRole('button',{name:'Preview content',exact:true}).click();
  const inspector=page.getByRole('dialog',{name:'Artifact study',exact:true});
  await expect(inspector.getByRole('region',{name:'3D object',exact:true})).toHaveAttribute('data-status','ready',{timeout:60000});
  await expect(inspector.locator('.rich-content strong')).toHaveText(story);
  const box=await inspector.boundingBox();assert.ok(box);
  const capture=()=>app.evaluate(async({BrowserWindow},rect)=>{
   const contents=BrowserWindow.getAllWindows()[0].webContents;
   const capture=await contents.capturePage(rect,{stayHidden:false,stayAwake:true});
   const bitmap=capture.toBitmap();
   let objectPixels=0;
   for(let i=0;i+3<bitmap.length;i+=4){
    if(bitmap[i+1]>70&&bitmap[i+1]>bitmap[i]+20&&bitmap[i+1]>bitmap[i+2]+20)objectPixels++;
   }
   return {objectPixels,png:capture.toPNG().toString('base64')};
  },{x:Math.floor(box.x),y:Math.floor(box.y),width:Math.floor(box.width),height:Math.floor(box.height)});
  let image;
  await expect.poll(async()=>{image=await capture();return image.objectPixels;},{timeout:15000,message:'the green test object is visible in the native compositor'}).toBeGreaterThan(100);
  await fs.writeFile(path.join(root,'object-inspector.png'),Buffer.from(image.png,'base64'));
  await inspector.getByRole('button',{name:'Close content',exact:true}).click();
  await expect(inspector).toHaveCount(0);await waitScene(gallery.id);
 };
 await previewObject();
 checked('The chooser rejects streamed metadata, keeps the encoded object URL on its original bubble when selection changes, and renders the object with formatted story text.');

 const authored=await save();
 await openProject(projectRoot,gallery.id);
 assert.deepEqual((await state()).project,authored);
 await page.getByRole('tab',{name:'Bubbles',exact:true}).click();await selectRow('Artifact study');
 assert.equal((await contentById(bubble.target)).objectSog,objectBefore);await expect(objectField().locator('.asset-field-box')).not.toHaveClass(/empty/);
 await previewObject();

 const stable=(await sceneById(gallery.id));
 await menu('Tools','Replace scene files…');
 await choose([streamedFile]);await page.getByRole('button',{name:'Choose SOGS & replace',exact:true}).click();
 const replacement=await completed(job=>job.replaceSceneId===gallery.id);
 assert.equal(replacement.result.id,gallery.id);assert.equal(replacement.expectedSource,gallery.source);
 await closeImports();await waitScene(gallery.id);
 assert.deepEqual(await sceneById(gallery.id),{...stable,source:replacement.result.source});
 await page.locator('.inspector-tabs').getByRole('button',{name:'Scene',exact:true}).click();
 // Issue #42: Relink SOGS is gone; the Scene files line's Replace scene files… opens the same replace dialog.
 await page.locator('.inspector').getByRole('button',{name:'Replace scene files…',exact:true}).click();
 await choose([path.join(projectRoot,gallery.source)]);
 await page.getByRole('button',{name:'Choose .sog & replace',exact:true}).click();
 await completed(job=>job.replaceSceneId===gallery.id&&job.id!==replacement.id);await closeImports();
 await expect.poll(async()=>(await sceneById(gallery.id)).source).toMatch(/^imports\/.+\/scene\.sog$/);
 await waitScene(gallery.id);
 const relinked=await sceneById(gallery.id);
 assert.deepEqual(relinked,{...stable,source:relinked.source});
 assert.deepEqual(await contentById(bubble.target),content);
 await menu('Add','Object inspector bubble');
 await page.getByLabel('Label',{exact:true}).fill('Converted object');
 const extra=(await sceneById(gallery.id)).hotspots.find(item=>item.label==='Converted object');
 const sceneCount=(await state()).project.scenes.length;
 await page.evaluate(()=>window.studio.importQueueAction('pause'));
 await page.locator('.asset-field').filter({has:page.locator('.asset-field-head > span').getByText('Object',{exact:true})}).getByRole('button',{name:'Choose…',exact:true}).click();await page.getByRole('button',{name:'Convert from PLY…',exact:true}).click();
 const objectDialog=page.getByRole('dialog',{name:'Convert a bubble object',exact:true});
 await expect(objectDialog.getByLabel('Output format')).toHaveCount(0);
 await objectDialog.getByLabel('Processing',{exact:true}).selectOption('cpu');
 await choose([plyFile]);await objectDialog.getByRole('button',{name:'Choose PLY & queue',exact:true}).click();
 await expect.poll(async()=>(await queue()).jobs.find(job=>job.objectTarget?.pageId===extra.target)?.state).toBe('queued');
 await closeImports();await page.getByRole('tab',{name:'Bubbles',exact:true}).click();await selectRow('Converted object');
 await page.getByRole('textbox',{name:'Bubble rich text',exact:true}).fill('Story edited while the conversion is queued.');
 await selectRow('Neighbor story');
 await page.evaluate(()=>window.studio.importQueueAction('resume'));
 const attached=await completed(job=>job.objectTarget?.pageId===extra.target);
 assert.equal(attached.options.format,'single');assert.equal(attached.progress,'Object updated');
 assert.equal((await state()).project.scenes.length,sceneCount);
 const convertedPage=await contentById(extra.target);
 assert.equal(convertedPage.objectSog,attached.result.source);
 assert.equal(convertedPage.blocks[0].text,'Story edited while the conversion is queued.');
 assert.equal((await contentById(neighbor.target)).objectSog,undefined);
 checked('Queued PLY conversion attaches to its original inspector, preserves concurrent story edits, and creates no extra scene.');
 const persisted=await save();
 checked('Saving, reopening, replacing the scene with streaming and relinking to its archive preserve the scene, bubble and content IDs.');

 await choose([exportRoot]);await exportTourPortable(page);
 const exported=await config(exportRoot),exportedObject=exported.pages.find(record=>record.id===bubble.target);
 assert.deepEqual(exportedObject,content);
 assert.deepEqual(exported.scenes.map(scene=>scene.id),persisted.scenes.map(scene=>scene.id));
 assert.equal((await sogFiles(asset(exportRoot,exported.scenes.find(scene=>scene.id===streamed.result.id).source))).lodLevels,3);
 assert.equal((await sogFiles(asset(exportRoot,exported.scenes.find(scene=>scene.id===gallery.id).source),{archiveOnly:true})).count,256);
 assert.deepEqual(await fs.readFile(asset(exportRoot,exportedObject.objectSog)),archive);
 assert.equal((await sogFiles(asset(exportRoot,exported.pages.find(record=>record.id===extra.target).objectSog),{archiveOnly:true})).count,256);
 assert.deepEqual(await fs.readFile(plyFile),plyBytes);
 await fs.rename(inputRoot,inputRoot+' unavailable');
 await openProject(exportRoot,gallery.id);
 await page.getByRole('tab',{name:'Bubbles',exact:true}).click();await selectRow('Artifact study');await previewObject();
 assert.deepEqual(result.pageErrors,[]);
 checked('The native portable export reopens and renders the standalone scene and inspector with their original source folder unavailable.');
 result.pass=true;
}catch(error){
 result.pass=false;result.error=error?.stack||String(error);
 if(page){
  await page.screenshot({path:path.join(root,'failure.png'),timeout:3000}).catch(()=>{});
  result.visibleText=await page.locator('body').innerText().catch(()=>undefined);
 }
 throw error;
}finally{
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify(result,null,2));
 if(app){await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(window=>window.destroy())).catch(()=>{});await app.close().catch(()=>{});}
 console.log(`Electron single-SOG check results: ${path.join(root,'result.json')}`);
}
