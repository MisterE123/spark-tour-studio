// The visitor viewer's start always settles (src/rendering/radix/renderer-start.ts): a renderer or the error with
// "Retry 3D viewer", never an endless "Preparing 3D viewer…". Each case opens a phone context while a desktop page
// of the same browser still shows the tour (the order in which scripts/walk-controls-check.mjs hung on Windows), and
// makes one browser call behave as it did there or worse: requestAdapter() answers null and then never again; it never
// answers at all; the XR capability query never answers; and, with no adapter answer, WebGL 2 is missing too.
// The faults are injected because Linux Chrome answers every call; they reproduce the pending call, not the Windows GPU.
import {singleSogFixture} from '../tests/sog-fixtures.mjs';
import {chromium} from '@playwright/test';import assert from 'node:assert/strict';import path from 'node:path';import fs from 'node:fs/promises';import {createRequire} from 'node:module';
import {blankProject,newScene} from '../shared/project.mjs';

const {startServer}=createRequire(import.meta.url)('../desktop/server.cjs');
const root=path.resolve('test-output','viewer-start-'+Date.now());await fs.mkdir(path.join(root,'config'),{recursive:true});
const p=blankProject(),s=newScene('a','Start','test.sog');p.scenes=[s];p.startScene='a';
await fs.writeFile(path.join(root,'test.sog'),singleSogFixture());await fs.writeFile(path.join(root,'config/tour.json'),JSON.stringify(p));await fs.writeFile(path.join(root,'config/hosting.json'),'{}');
const {server,url}=await startServer({root:path.resolve(process.env.SPARK_PACKAGED?'release/win-unpacked/resources/viewer':'dist'),resolve:name=>name.startsWith('config/')||name==='test.sog'?{root,relative:name}:undefined});
const browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL||'msedge',headless:true,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
// Settles well inside this: XR query 3 s + adapter 8 s, then WebGL. The hang it guards against lasted forever.
const SETTLE_MS=30000;

const faults={
 'adapter null, then no answer':()=>{let calls=0;const gpu=navigator.gpu||{};Object.defineProperty(navigator,'gpu',{configurable:true,get:()=>gpu});gpu.requestAdapter=()=>{window.adapterRequests=++calls;if(calls===1){console.warn('No available adapters.');return Promise.resolve(null);}return new Promise(()=>{});};},
 'adapter never answers':()=>{const gpu=navigator.gpu||{};Object.defineProperty(navigator,'gpu',{configurable:true,get:()=>gpu});gpu.requestAdapter=()=>{window.adapterRequests=(window.adapterRequests||0)+1;return new Promise(()=>{});};},
 'XR query never answers':()=>{const xr=navigator.xr||new EventTarget();Object.defineProperty(navigator,'xr',{configurable:true,get:()=>xr});xr.isSessionSupported=()=>new Promise(()=>{});},
 'no adapter answer and no WebGL 2':()=>{const gpu=navigator.gpu||{};Object.defineProperty(navigator,'gpu',{configurable:true,get:()=>gpu});gpu.requestAdapter=()=>new Promise(()=>{});const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...options){return /webgl/i.test(type)?null:original.call(this,type,...options);};},
};

try{
 const desktop=await browser.newPage();await desktop.goto(url+'?diagnostics=1');await desktop.getByRole('button',{name:'Enter tour'}).click();
 await desktop.waitForFunction(()=>window.tourRuntime?.ready&&window.tourRuntime.mesh?.stats.shown>0);
 for(const [name,fault] of Object.entries(faults)){
  const phone=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  try{
   await phone.addInitScript(fault);const page=await phone.newPage(),console_=[],errors=[];page.on('console',m=>console_.push(m.type()+': '+m.text()));page.on('pageerror',e=>errors.push(e.message));
   const started=Date.now();await page.goto(url+'?diagnostics=1');
   const enter=page.getByRole('button',{name:'Enter tour'}),retry=page.getByRole('button',{name:'Retry 3D viewer',exact:true});
   try{await enter.waitFor();await page.waitForFunction(()=>{const button=[...document.querySelectorAll('button')].find(b=>/Enter tour/.test(b.textContent));return button&&!button.disabled||[...document.querySelectorAll('button')].some(b=>b.textContent==='Retry 3D viewer');},null,{timeout:SETTLE_MS});}
   catch{assert.fail(`${name}: still "Preparing 3D viewer…" after ${SETTLE_MS/1000} s, ${await page.locator('canvas').count()} canvases. Console:\n${console_.join('\n')}`);}
   const seconds=((Date.now()-started)/1000).toFixed(1);
   if(name.includes('no WebGL')){
    assert.ok(await retry.isVisible(),`${name}: the error with Retry 3D viewer is shown`);assert.ok(await enter.isDisabled());
   }else{
    assert.ok(await enter.isEnabled(),`${name}: Enter tour is enabled`);
    const backend=await page.evaluate(()=>window.tourRuntime.renderer.backend.isWebGPUBackend?'webgpu':'webgl');
    if(name.startsWith('adapter'))assert.equal(backend,'webgl',`${name}: WebGL 2 fallback`);
    if(name==='adapter null, then no answer')assert.equal(await page.evaluate(()=>window.adapterRequests),1,'after "No available adapters" the GPU is not asked again');
    await enter.click();await page.waitForFunction(()=>window.tourRuntime?.ready&&window.tourRuntime.mesh?.stats.shown>0,null,{timeout:SETTLE_MS});
   }
   assert.deepEqual(errors,[],name+': no page errors');
   console.log(`ok ${name}: settled in ${seconds} s`);
  }finally{await phone.close();}
 }
 assert.ok(await desktop.evaluate(()=>window.tourRuntime?.ready),'the first page keeps its viewer');
 console.log('PASS: with a desktop page open, a phone viewer that gets no adapter, no adapter answer, no XR answer or no WebGL either still settles: WebGL 2 fallback, or the error with Retry 3D viewer. '+root);
}finally{await browser.close();server.closeAllConnections?.();await new Promise(r=>server.close(r));}
