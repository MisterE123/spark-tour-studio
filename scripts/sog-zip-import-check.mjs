// Issue #39 in the real editor: New scene > SOGS folder accepts a streamed SOG
// version 3 scene as the .zip it was downloaded in, extracts it into the
// project, keeps its license.txt, logs both and renders the scene; a zip with
// no SOG scene is refused with a plain sentence.
// Run: node scripts/sog-zip-import-check.mjs (Linux: under xvfb-run -a).
import {_electron as electron,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {zipSync,strToU8} from 'fflate';
import {sogV3LodFixture} from '../tests/sog-fixtures.mjs';

const executable=process.env.SPARK_EDITOR_EXE&&path.resolve(process.env.SPARK_EDITOR_EXE);
const root=path.resolve('test-output','sog-zip-import-'+Date.now()),projectRoot=path.join(root,'project');
await fs.mkdir(projectRoot,{recursive:true});
const license='Title: Fixture Hall\nAuthor: Test Author\nSource: https://superspl.at/view?id=fixture\nLicense: CC-BY 4.0\nLicense URL: https://creativecommons.org/licenses/by/4.0/\nRequirements: Credit the author.\n';
const {files}=await sogV3LodFixture();
// As superspl.at hands it out: the scene folder inside the zip, with its licence
const download=path.join(root,'Fixture Hall.zip'),photos=path.join(root,'Holiday photos.zip');
await fs.writeFile(download,zipSync({...Object.fromEntries(Object.entries(files).map(([name,bytes])=>['Fixture Hall/'+name,bytes])),'Fixture Hall/license.txt':strToU8(license)}));
await fs.writeFile(photos,zipSync({'beach.jpg':strToU8('not a scene')}));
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

 await choose([projectRoot]);await menu('File','New project');await page.getByText('Saved project',{exact:true}).waitFor();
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

 await choose([photos]);await newScene(/^A SOGS folder on this computer/);
 const refused=await settled('Holiday photos');
 assert.equal(refused.state,'failed');assert.match(refused.error,/This zip holds no SOG scene\. Studio looks for lod-meta\.json, meta\.json or a single \.sog file at the top of the zip or one folder down\./);
 assert.deepEqual((await fs.readdir(path.join(projectRoot,'assets','sogs'))).length,1,'nothing is left of the refused zip');
 checked('A zip with no SOG scene is refused with: '+refused.error);
 assert.deepEqual(result.pageErrors,[]);result.pass=true;
}catch(error){result.pass=false;result.error=error?.stack||String(error);if(page&&!page.isClosed())await page.screenshot({path:path.join(root,'failure.png')}).catch(()=>{});throw error;}
finally{await fs.writeFile(path.join(root,'result.json'),JSON.stringify(result,null,2));if(app){await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(window=>window.destroy())).catch(()=>{});await app.close().catch(()=>{});}}
console.log(JSON.stringify({root,pass:result.pass,checks:result.checks}));
