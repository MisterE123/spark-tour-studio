// Issue #39 in the real editor: New scene > SOGS folder accepts a streamed SOG
// version 3 scene as the .zip it was downloaded in, extracts it into the
// project, keeps its license.txt, logs both and renders the scene; a zip with
// no SOG scene is refused with a plain sentence. Issue #43: a scene far from
// the origin, imported as a streamed folder, a zip and a single .sog, opens
// on a first view (and picture) that shows its splats, where the old generic
// start [0, 1.7, 3] shows none, and Frame on the Scene tab brings it back.
// Run: node scripts/sog-zip-import-check.mjs (Linux: under xvfb-run -a).
import {_electron as electron,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {zipSync,strToU8} from 'fflate';
import {sogV3LodFixture,sogV3OffOriginFixture} from '../tests/sog-fixtures.mjs';

const editorExe=process.env.SPARK_EDITOR_EXE||process.env.SPARK_RADIX_EDITOR_EXE,executable=editorExe&&path.resolve(editorExe);
const root=path.resolve('test-output','sog-zip-import-'+Date.now()),projectRoot=path.join(root,'project');
await fs.mkdir(projectRoot,{recursive:true});
const license='Title: Fixture Hall\nAuthor: Test Author\nSource: https://superspl.at/view?id=fixture\nLicense: CC-BY 4.0\nLicense URL: https://creativecommons.org/licenses/by/4.0/\nRequirements: Credit the author.\n';
const {files}=await sogV3LodFixture();
// As superspl.at hands it out: the scene folder inside the zip, with its licence
const download=path.join(root,'Fixture Hall.zip'),photos=path.join(root,'Holiday photos.zip');
await fs.writeFile(download,zipSync({...Object.fromEntries(Object.entries(files).map(([name,bytes])=>['Fixture Hall/'+name,bytes])),'Fixture Hall/license.txt':strToU8(license)}));
await fs.writeFile(photos,zipSync({'beach.jpg':strToU8('not a scene')}));
const offOrigin=await sogV3OffOriginFixture(),below=path.join(root,'Below origin'),belowSog=path.join(root,'Below origin single.sog'),belowZip=path.join(root,'Below origin zipped.zip');
for(const [name,bytes] of Object.entries(offOrigin.files)){await fs.mkdir(path.dirname(path.join(below,name)),{recursive:true});await fs.writeFile(path.join(below,name),bytes);}
await fs.writeFile(belowSog,offOrigin.sog);
await fs.writeFile(belowZip,zipSync(Object.fromEntries(Object.entries(offOrigin.files).map(([name,bytes])=>['Below origin zipped/'+name,bytes]))));
const result={root,checks:[],pageErrors:[]};
const checked=text=>{result.checks.push(text);console.log(text);};
let app,page;
try{
 const args=['--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-features=CalculateNativeWinOcclusion','--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader'];
 app=await electron.launch({...executable?{executablePath:executable,args}:{args:[path.resolve('.'),...args]},env:{...process.env,SPARK_TEST:'1',SPARK_TEST_PROFILE:path.join(root,'profile')},timeout:60000});
 page=await app.firstWindow();page.setDefaultTimeout(30000);
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].showInactive());
 page.on('pageerror',error=>result.pageErrors.push(error.message));
 await page.waitForSelector('.studio');
 await page.goto(page.url()+'?diagnostics=1&radixBackend=webgpu-gl');
 await app.evaluate(({dialog})=>{
  globalThis.__zipDialogs={next:null,last:null};
  dialog.showOpenDialog=async(_win,options)=>{const picker=globalThis.__zipDialogs;if(!picker.next)throw Error(`Unexpected chooser ${options?.title}`);const files=picker.next;picker.next=null;picker.last=options;return {filePaths:files,canceled:!files.length};};
 });
 const choose=files=>app.evaluate(({},files)=>{globalThis.__zipDialogs.next=files;},files);
 const lastPicker=()=>app.evaluate(()=>globalThis.__zipDialogs.last);
 const menu=async(group,item)=>{await page.getByRole('navigation',{name:'Editor menu',exact:true}).getByRole('button',{name:group,exact:true}).click();await page.getByRole('menuitem',{name:item,exact:true}).click();};
 const newScene=async type=>{await menu('Add','New scene…');await page.getByRole('dialog',{name:'New scene',exact:true}).getByRole('button',{name:type}).click();};
 const queue=()=>page.evaluate(()=>window.studio.getImportQueue());
 const settled=async name=>{let job;await expect.poll(async()=>{job=(await queue()).jobs.findLast(job=>job.name===name);return ['completed','failed'].includes(job?.state)&&(job.state==='failed'||job.acknowledged);},{timeout:120000}).toBe(true);return job;};

 await choose([projectRoot]);await menu('File','New project');await expect(page.locator('.project-name span')).toHaveText('Saved project',{timeout:60000});
 await choose([download]);await newScene(/^A SOGS folder on this computer/);
 assert.ok((await lastPicker()).filters[0].extensions.includes('zip'),'the SOGS picker offers .zip');
 const job=await settled('Fixture Hall');
 assert.equal(job.state,'completed',job.error);
 assert.match(job.result.source,/^assets\/sogs\/[0-9a-f-]{36}\/lod-meta\.json$/);
 assert.match(job.detail,/Validated 3 detail levels .* trained with anti-aliasing, drawn with its 0\.1 px² filter\. Kept the zip's license\.txt/);
 const folder=path.join(projectRoot,...path.dirname(job.result.source).split('/'));
 assert.equal(await fs.readFile(path.join(folder,'license.txt'),'utf8'),license);
 checked('The downloaded zip is offered by the picker, extracted into the project with its licence, and the import log says so: '+job.detail);
 await page.getByRole('button',{name:'Close settings',exact:true}).click();
 await page.getByRole('tab',{name:'Scenes',exact:true}).click();await page.locator('.object-row strong').getByText('Fixture Hall',{exact:true}).click();
 await page.waitForFunction(()=>{const r=window.tourRuntime;return r?.active?.name==='Fixture Hall'&&r.ready&&!r.loading&&r.getRenderStats().shown>0;},undefined,{timeout:120000});
 await page.screenshot({path:path.join(root,'zip-scene.png')});
 checked('The extracted SOG version 3 scene renders in the editor.');


 // Share of a picture that is not the background: the picture's corner colour.
 const splatShare=dataUrl=>page.evaluate(async url=>{const image=new Image();image.src=url;await image.decode();const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;const context=canvas.getContext('2d');context.drawImage(image,0,0);const {data}=context.getImageData(0,0,canvas.width,canvas.height),corner=[data[0],data[1],data[2]];let lit=0;for(let i=0;i<data.length;i+=4)if(Math.abs(data[i]-corner[0])+Math.abs(data[i+1]-corner[1])+Math.abs(data[i+2]-corner[2])>60)lit++;return lit/(data.length/4);},dataUrl);
 const offOriginScene=async(name,file,type)=>{
  await choose([file]);await newScene(type);
  const done=await settled(name);assert.equal(done.state,'completed',done.error);
  const start=done.result.viewpoints[0];
  assert.notDeepEqual(start.position,[0,1.7,3],name+': the first view is not the generic start');
  assert.ok(start.position[1]<-5&&start.position[2]>4.2,name+': it stands in front of the scene, at its height: '+start.position);
  await page.getByRole('button',{name:'Close settings',exact:true}).click().catch(()=>{});
  await page.getByRole('tab',{name:'Scenes',exact:true}).click();await page.locator('.object-row strong').getByText(name,{exact:true}).click();
  await page.waitForFunction(name=>{const r=window.tourRuntime;return r?.active?.name===name&&r.ready&&!r.loading&&r.getRenderStats().shown>0;},name,{timeout:120000});
  // The editor takes the starting view's picture itself, from that view.
  let picture;await expect.poll(async()=>{picture=await page.evaluate(name=>window.tourRuntime.project.scenes.find(s=>s.name===name)?.viewpoints[0].thumbnail,name);return !!picture;},{timeout:60000}).toBe(true);
  const first=await splatShare(picture);
  await page.screenshot({path:path.join(root,name+' first view.png')});
  // The old generic start, for comparison, then Frame on the Scene tab.
  const old=await splatShare(await page.evaluate(()=>{const r=window.tourRuntime;r.rig.position.set(0,1.7,3);r.rig.rotation.set(0,0,0);r.camera.position.set(0,0,0);r.camera.rotation.set(0,0,0);return r.thumbnail();}));
  await page.locator('.inspector-tabs').getByRole('button',{name:'Scene',exact:true}).click();
  await page.getByRole('button',{name:'Frame selected object',exact:true}).click();
  const framed=await splatShare(await page.evaluate(()=>window.tourRuntime.thumbnail()));
  assert.ok(first>.01,`${name}: the first view's picture shows splats (${(first*100).toFixed(1)}% of it)`);
  assert.ok(old<first/4,`${name}: the old generic start shows little or none of it (${(old*100).toFixed(1)}%)`);
  assert.ok(framed>.01,`${name}: Frame on the Scene tab shows it (${(framed*100).toFixed(1)}%)`);
  checked(`${name}: the first view at ${start.position.join(', ')} shows splats in ${(first*100).toFixed(1)}% of its picture (generic start ${(old*100).toFixed(1)}%, Frame ${(framed*100).toFixed(1)}%).`);
 };
 await offOriginScene('Below origin',path.join(below,'lod-meta.json'),/^A SOGS folder on this computer/);
 await offOriginScene('Below origin zipped',belowZip,/^A SOGS folder on this computer/);
 await offOriginScene('Below origin single',belowSog,/^A \.sog file on this computer/);

 const extractedBefore=(await fs.readdir(path.join(projectRoot,'assets','sogs'))).length;
 await choose([photos]);await newScene(/^A SOGS folder on this computer/);
 const refused=await settled('Holiday photos');
 assert.equal(refused.state,'failed');assert.match(refused.error,/This zip holds no SOG scene\. Studio looks for lod-meta\.json, meta\.json or a single \.sog file at the top of the zip or one folder down\./);
 assert.deepEqual((await fs.readdir(path.join(projectRoot,'assets','sogs'))).length,extractedBefore,'nothing is left of the refused zip');
 checked('A zip with no SOG scene is refused with: '+refused.error);
 assert.deepEqual(result.pageErrors,[]);result.pass=true;
}catch(error){result.pass=false;result.error=error?.stack||String(error);if(page&&!page.isClosed())await page.screenshot({path:path.join(root,'failure.png')}).catch(()=>{});throw error;}
finally{await fs.writeFile(path.join(root,'result.json'),JSON.stringify(result,null,2));if(app){await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(window=>window.destroy())).catch(()=>{});await app.close().catch(()=>{});}}
console.log(JSON.stringify({root,pass:result.pass,checks:result.checks}));
