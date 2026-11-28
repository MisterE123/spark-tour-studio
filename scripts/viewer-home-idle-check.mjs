import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {blankProject,newScene} from '../shared/project.mjs';
import {sogLodFixture} from '../tests/sog-fixtures.mjs';

const {startServer}=createRequire(import.meta.url)('../desktop/server.cjs');
const root=path.resolve('test-output','viewer home idle '+Date.now());
await fs.mkdir(path.join(root,'config'),{recursive:true});
const scene=newScene('gallery','Gallery','scan/lod-meta.json'),p={...blankProject(),startScene:scene.id,scenes:[scene]};
for(const [name,bytes] of Object.entries(sogLodFixture().files)){
 const f=path.join(root,'scan',name);await fs.mkdir(path.dirname(f),{recursive:true});await fs.writeFile(f,bytes);
}
await fs.writeFile(path.join(root,'config/tour.json'),JSON.stringify(p));await fs.writeFile(path.join(root,'config/hosting.json'),'{}');
const {url,server}=await startServer({root:path.resolve(process.env.SPARK_VISITOR_DIST||'dist'),resolve:name=>name.startsWith('config/')||name.startsWith('scan/')?{root,relative:name}:undefined});
let browser;
const windows={};
try{
 browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL||'chromium',args:['--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--use-webgpu-adapter=swiftshader',...(process.platform==='win32'?['--use-angle=d3d11-warp']:[])]});
 const page=await browser.newPage({viewport:{width:1000,height:700}});
 await page.goto(url+'?diagnostics');await page.waitForFunction(()=>!!window.tourRuntime);
 const measure=()=>page.evaluate(async()=>{
  const r=window.tourRuntime,from=r.backend.stats.frames;
  for(let i=0;i<24;i++)await new Promise(requestAnimationFrame);
  return r.backend.stats.frames-from;
 });
 windows.title=await measure();
 const enter=page.getByRole('button',{name:'Enter tour',exact:true});
 await enter.click();await page.waitForFunction(()=>window.tourRuntime.ready);
 windows.scene=await measure();
 await page.getByRole('button',{name:'Home',exact:true}).click();
 await enter.waitFor();windows.home=await measure();
 await enter.click();await page.waitForFunction(()=>window.tourRuntime.ready);
 windows.reentered=await measure();
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify(windows));console.log(root,windows);
 assert.equal(windows.title,0);assert.equal(windows.home,0);
 assert.ok(windows.scene>0&&windows.reentered>0);
}finally{await browser?.close();await server.close();}
