// The welcome page's Enter tour leaves its disabled state within a fixed time, whatever the start waits for
// (src/ui.tsx Stage, START_LIMITS.viewer in src/rendering/radix/renderer-start.ts): the viewer is ready, or the visitor
// sees the error with "Retry 3D viewer". Each case is a phone context with a WebXR runtime that reports immersive VR
// (the context in which scripts/mobile-viewer-check.mjs stopped on Windows CI), with one wait made slow or endless:
//  - the runtime's code never arrives (the one wait of the start that had no limit of its own): Retry, then the viewer
//    once the code arrives;
//  - the XR capability query answers late or never, the adapter answers late or never, makeXRCompatible() never
//    answers (the start must not wait for it), the WebGL 2 context is lost while the renderer starts: the viewer is
//    ready (or, for the lost context, ready again after the automatic restart) within the limit;
// and window.__viewerStart names the steps the start went through. The faults are injected; Linux Chrome answers
// every call.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {chromium} from '@playwright/test';
import {launchWithRenderer,testRenderer} from './test-renderer.mjs';
import {viewerStartDump,watchBrowser} from './viewer-start-diagnostics.mjs';
import {blankProject,newScene} from '../shared/project.mjs';
import {singleSogFixture} from '../tests/sog-fixtures.mjs';

const output=path.resolve('test-output','viewer-start-limit-'+Date.now());await fs.mkdir(path.join(output,'config'),{recursive:true});
const project=blankProject(),scene=newScene('a','Start','test.sog');project.scenes=[scene];project.startScene='a';
await fs.writeFile(path.join(output,'test.sog'),singleSogFixture());await fs.writeFile(path.join(output,'config/tour.json'),JSON.stringify(project));await fs.writeFile(path.join(output,'config/hosting.json'),'{}');
const {startServer}=createRequire(import.meta.url)('../desktop/server.cjs');
const {server,url}=await startServer({root:path.resolve('dist'),resolve:name=>name.startsWith('config/')||name==='test.sog'?{root:output,relative:name}:undefined});
const browser=watchBrowser(await launchWithRenderer(chromium,{channel:process.env.SPARK_TEST_BROWSER_CHANNEL||'msedge',headless:true,args:['--enable-webgl','--enable-unsafe-swiftshader','--use-angle=swiftshader']}));
// START_LIMITS.viewer is 45 s; the page gets a little more to show what it ends in.
const VIEWER_LIMIT=45000,SETTLE_MS=VIEWER_LIMIT+15000;

// Runs in the page before its scripts: a WebXR runtime that reports immersive VR, then the case's fault.
function setUp(fault){
 const xr=new EventTarget();
 xr.isSessionSupported=async()=>true;
 Object.defineProperty(navigator,'xr',{configurable:true,value:xr});
 const later=(value,ms)=>new Promise(resolve=>setTimeout(()=>resolve(value),ms));
 if(fault==='XR query answers late')xr.isSessionSupported=()=>later(true,10000);
 if(fault==='XR query never answers')xr.isSessionSupported=()=>new Promise(()=>{});
 if(fault.startsWith('adapter')){
  // Asked only without an XR answer of true, so this case's XR runtime reports no immersive VR.
  xr.isSessionSupported=async()=>false;
  const gpu=navigator.gpu||{};Object.defineProperty(navigator,'gpu',{configurable:true,get:()=>gpu});
  const request=gpu.requestAdapter?.bind(gpu);
  gpu.requestAdapter=fault==='adapter answers late'?options=>new Promise(resolve=>setTimeout(()=>resolve(request?request(options):null),12000)):()=>new Promise(()=>{});
 }
 if(fault==='makeXRCompatible never answers'){
  WebGL2RenderingContext.prototype.makeXRCompatible=()=>new Promise(()=>{});
 }
 if(fault==='WebGL 2 context lost while the renderer starts'){
  // The first WebGL 2 context of the page is lost right after it is made (as a GPU reset would), once.
  const getContext=HTMLCanvasElement.prototype.getContext;let lost=false;
  HTMLCanvasElement.prototype.getContext=function(type,...rest){
   const context=getContext.call(this,type,...rest);
   if(type==='webgl2'&&context&&!lost){lost=true;window.contextLost=true;context.getExtension('WEBGL_lose_context')?.loseContext();}
   return context;
  };
 }
}

async function outcome(page){
 await page.waitForFunction(()=>{
  const enter=[...document.querySelectorAll('button')].find(b=>/Enter tour/.test(b.textContent||''));
  return enter&&!enter.disabled||!!document.querySelector('#viewer-startup-error');
 },null,{timeout:SETTLE_MS,polling:250});
 return page.evaluate(()=>({error:document.querySelector('#viewer-startup-error')?.textContent||'',retry:[...document.querySelectorAll('button')].some(b=>b.textContent==='Retry 3D viewer'),steps:(window.__viewerStart||[]).map(note=>note.step)}));
}

const only=process.env.SPARK_START_CASE;
const cases=[
 ['runtime code never arrives','error'],
 ['XR query answers late','ready'],
 ['XR query never answers','ready'],
 ['adapter answers late','ready'],
 ['adapter never answers','ready'],
 ['makeXRCompatible never answers','ready'],
 // Lost inside three's WebGL start (before the runtime listens for losses), it fails that start: the error with Retry.
 ['WebGL 2 context lost while the renderer starts','error'],
];
const passed=[];
try{
 for(const [name,expected] of cases.filter(([name])=>!only||name===only)){
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  try{
   await context.addInitScript(setUp,name);
   const page=await context.newPage();
   let release;const held=new Promise(resolve=>{release=resolve;});
   if(name==='runtime code never arrives')await page.route(/\/assets\/runtime-[\w-]+\.js$/,async route=>{await held;await route.continue();});
   const started=Date.now();await page.goto(url+'?diagnostics=1'+(testRenderer==='webgl2'?'&radixBackend=webgpu-gl':''));
   let result;
   try{result=await outcome(page);}
   catch(error){await viewerStartDump(page,{label:name,output,browser});throw new Error(`${name}: Enter tour still disabled and no error after ${SETTLE_MS/1000} s`);}
   try{
   const seconds=(Date.now()-started)/1000;
   assert.ok(seconds<SETTLE_MS/1000,`${name}: settled within the limit`);
   if(expected==='error'){
    assert.ok(result.retry,`${name}: the error offers Retry 3D viewer (${result.error})`);
    assert.match(result.error,/The 3D viewer could not load\. Retry to load it again\./);
    if(name==='runtime code never arrives'){
     assert.ok(seconds>=VIEWER_LIMIT/1000-1,`${name}: the error comes from the overall limit, after ${seconds.toFixed(1)} s`);
     assert.deepEqual(result.steps.slice(-2),['viewer start','viewer start failed'],`${name}: the start stopped before the runtime's code loaded`);
    }else{
     assert.equal(await page.evaluate(()=>window.contextLost),true,`${name}: the context was lost`);
     assert.ok(result.steps.includes('renderer requested')&&result.steps.at(-1)==='viewer start failed',`${name}: the renderer's start failed (${result.steps.join(' → ')})`);
    }
    // Once the code arrives (or with the next context), Retry starts the viewer.
    release();await page.getByRole('button',{name:'Retry 3D viewer',exact:true}).click();
    const again=await outcome(page);
    assert.equal(again.error,'',`${name}: after Retry the viewer starts`);
   }else{
    assert.equal(result.error,'',`${name}: no start error`);
    assert.ok(result.steps.includes('viewer ready'),`${name}: the start reached "viewer ready" (${result.steps.join(' → ')})`);
    if(name.startsWith('XR query'))assert.ok(result.steps.includes('XR query answered'),`${name}: the XR query ended`);
    if(name.startsWith('adapter'))assert.ok(result.steps.includes('adapter answered'),`${name}: the adapter request ended`);
   }
   const enter=page.getByRole('button',{name:'Enter tour',exact:true});
   if(await enter.isEnabled()){
    await enter.click();
    await page.waitForFunction(()=>window.tourRuntime?.ready&&window.tourRuntime.mesh?.stats.shown>0,null,{timeout:SETTLE_MS,polling:250});
   }
   passed.push(`${name}: ${expected==='error'?'Retry 3D viewer':'ready'} in ${seconds.toFixed(1)} s`);console.log('ok '+passed.at(-1));
   }catch(error){await viewerStartDump(page,{label:name,output});throw error;}
  }finally{await context.close();}
 }
 console.log('PASS: on a phone with WebXR, Enter tour leaves its disabled state within the viewer start limit whatever the start waits for: the viewer, or the error with Retry 3D viewer. '+output);
}finally{await browser.close();server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));}
