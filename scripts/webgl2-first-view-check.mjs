// The first view of a large streamed scene on WebGL 2 is ready in bounded time, while its detail is still streaming.
// A Windows tester's real tour (about 600,000 splats shown) stayed at "Preparing first view…" for 300 s and beyond on
// software WebGL 2 while the scene drew behind it: on the CPU-sort path each applied order let the detail stream
// publish its next collection before that order was drawn, and the gate waited for the drawn and published
// collections to match, which happened only once streaming stopped. This check builds a 600,000-splat, four-level
// streamed SOG room in memory (nothing large is committed) and serves its two finest levels slowly, so that detail
// keeps arriving for far longer than the bound, as a large scene does on a slow device or link. It asserts:
//  - Enter tour reaches the first view within FIRST_VIEW_MS, with detail still streaming (the gate did not wait);
//  - a scene change from the Scenes panel does the same;
//  - the viewer makes no synchronous readPixels (the kind that stalls the GPU pipeline), and none at all once a still
//    view has settled: sort keys are read back asynchronously, once per sort, not per frame.
// Chrome's own "GPU stall due to ReadPixels" warning is reported, not asserted: with software compositing (headless,
// SwiftShader) Chrome reads every presented WebGL frame back itself, and a page that only clears its canvas gets the
// same warning; the control page below shows it.
// Run after `npm run build` (uses dist/). SPARK_TEST_RENDERER=webgpu runs the same steps on software WebGPU.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {chromium} from '@playwright/test';
import {blankProject,newScene} from '../shared/project.mjs';
import {sogLargeLodFixture} from '../tests/sog-fixtures.mjs';
import {launchWithRenderer,checkRenderer} from './test-renderer.mjs';

const renderer=process.env.SPARK_TEST_RENDERER||'webgl2';
// WebGPU shows this scene's first view in about 2 s on software rendering, fixed WebGL 2 in about 3 s; before the fix
// WebGL 2 waited for every slowly served file (well over a minute here).
const FIRST_VIEW_MS=+(process.env.SPARK_FIRST_VIEW_MS||25000);
const SLOW_MS=+(process.env.SPARK_SLOW_MS||300);
const started=Date.now();
// 600,000 splats on a desk; a shared CI machine on software WebGL 2 needs over a minute to answer a click with that
// many (and never finishes streaming them inside the check), so its step asks for a smaller room.
const SPLATS=+(process.env.SPARK_FIRST_VIEW_SPLATS||600000);
const room=await sogLargeLodFixture({count:SPLATS,levels:4});
const built=((Date.now()-started)/1000).toFixed(1);
const meta=JSON.parse(Buffer.from(room.files['lod-meta.json']));
const root=path.resolve('test-output','webgl2-first-view-'+Date.now());await fs.mkdir(path.join(root,'config'),{recursive:true});
const p=blankProject(),scenes=[newScene('a','Room A','room-a/lod-meta.json'),newScene('b','Room B','room-b/lod-meta.json')];
for(const s of scenes)s.viewpoints[0].position=[0,1.7,0];
p.title='Large room';p.scenes=scenes;p.startScene='a';
await fs.writeFile(path.join(root,'config/tour.json'),JSON.stringify(p));await fs.writeFile(path.join(root,'config/hosting.json'),'{}');
const {startServer}=createRequire(import.meta.url)('../desktop/server.cjs');
const {server,url}=await startServer({root:path.resolve(process.env.SPARK_PACKAGED?'release/win-unpacked/resources/viewer':'dist'),resolve:name=>name.startsWith('config/')?{root,relative:name}:undefined});
const browser=await launchWithRenderer(chromium,{channel:process.env.SPARK_TEST_BROWSER_CHANNEL||'msedge',headless:true,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']},renderer);
let slow=true;const served={fast:0,slow:0};
try{
 const context=await browser.newContext({viewport:{width:1280,height:800}}),page=await context.newPage(),logs=[],errors=[];
 page.on('console',m=>logs.push(m.type()+': '+m.text()));page.on('pageerror',e=>errors.push(e.message));
 // The room's files: its two finest levels ("0_…", "1_…") are served slowly while `slow` holds.
 await context.route(/\/room-[ab]\//,async route=>{
  const name=new URL(route.request().url()).pathname.replace(/^\/room-[ab]\//,''),bytes=room.files[decodeURIComponent(name)];
  if(!bytes)return route.fulfill({status:404,body:''});
  if(slow&&/^[01]_/.test(name)){served.slow++;await new Promise(r=>setTimeout(r,SLOW_MS));}else served.fast++;
  await route.fulfill({status:200,body:Buffer.from(bytes),contentType:name.endsWith('.json')?'application/json':'image/webp'}).catch(()=>{});
 });
 // Every readPixels the page makes: into a pixel-pack buffer (asynchronous, read after a fence) or straight into memory (synchronous).
 await page.addInitScript(()=>{
  window.readbacks={buffered:0,synchronous:0};
  for(const type of [WebGLRenderingContext,WebGL2RenderingContext]){const read=type.prototype.readPixels;type.prototype.readPixels=function(...args){window.readbacks[typeof args[6]==='number'?'buffered':'synchronous']++;return read.apply(this,args);};}
 });
 await page.goto(url+'?diagnostics=1');
 const enter=page.getByRole('button',{name:'Enter tour'});await enter.waitFor();
 await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>/Enter tour/.test(b.textContent)&&!b.disabled),null,{timeout:60000});
 const got=await checkRenderer(page,'viewer',renderer);
 // The gate, frame by frame: while "Preparing first view…" waits (runtime.firstDisplay is set), each drawn frame and
 // the collection it drew. A gate that opens on drawing the scene opens on its first or second drawn collection; one
 // that waits for streaming to stop sees a new collection drawn every sort while detail keeps arriving.
 await page.evaluate(()=>{
  const r=window.tourRuntime,b=r.backend,mark=b.markRendered.bind(b);window.gate={armed:0,draws:0,collections:0};let seen=new WeakSet();
  b.markRendered=()=>{
   const armed=!!r.firstDisplay,drew=b.completedDraw>b.markedDraw,collection=b.drawnCollection;mark();
   if(!armed){seen=new WeakSet();return;}
   window.gate.armed++;if(drew&&collection.count>0){window.gate.draws++;if(!seen.has(collection)){seen.add(collection);window.gate.collections++;}}
  };
 });
 const state=()=>page.evaluate(()=>{const r=window.tourRuntime,s=r.backend.stats;return {scene:r.active?.id,ready:r.ready,phase:r.loading?.phase??null,frames:s.frames,shown:s.shown,selected:s.selected,loading:s.loading};});
 const firstView=async(scene,start,label)=>{
  let last;
  while(Date.now()-start<FIRST_VIEW_MS){
   last=await state();
   if(last.scene===scene&&last.ready)break;
   await new Promise(r=>setTimeout(r,100));
  }
  const seconds=(Date.now()-start)/1000,gate=await page.evaluate(()=>{const g={...window.gate};Object.assign(window.gate,{armed:0,draws:0,collections:0});return g;});
  if(!(last?.scene===scene&&last.ready))assert.fail(`${label}: still not showing after ${FIRST_VIEW_MS/1000} s, at "${last?.phase}" with ${last?.shown} of ${last?.selected} splats shown and ${last?.frames} frames drawn. Console:\n${logs.slice(-20).join('\n')}`);
  assert.ok(last.shown>0,label+': the first view shows splats');
  // Not merely fast because everything happened to arrive: the finer levels were still on their way.
  assert.ok(last.loading>0||last.shown<last.selected,`${label}: the first view did not wait for detail to finish streaming (${last.shown} of ${last.selected} shown, ${last.loading} loading)`);
  assert.ok(gate.collections<=2,`${label}: the first view opened on the scene's first drawn collections, not after ${gate.collections} (${gate.draws} frames drew the scene behind "Preparing first view…")`);
  console.log(`ok ${label}: first view in ${seconds.toFixed(1)} s, ${gate.draws} frames and ${gate.collections} collections drawn behind "Preparing first view…", ${last.shown} of ${last.selected} splats shown, ${last.loading} files loading, ${last.frames} frames`);
  return {seconds,gate,...last};
 };
 let t=Date.now();await enter.click();
 const first=await firstView('a',t,'Enter tour');
 // In Windows CI this button was once not found for 30 s after the first view. Give it room, and if it is still
 // missing, print what the page shows instead of only "Timeout".
 const scenesButton=page.getByRole('button',{name:/^Scenes\. You are in/});
 try{await scenesButton.waitFor({timeout:120000});}
 catch(error){console.error('The Scenes button did not appear. Page: '+await page.locator('body').ariaSnapshot().catch(problem=>String(problem))+'\nRuntime: '+JSON.stringify(await page.evaluate(()=>({ready:window.tourRuntime?.ready,active:window.tourRuntime?.active?.id,firstDisplay:!!window.tourRuntime?.firstDisplay,width:innerWidth,height:innerHeight})).catch(problem=>String(problem))));throw error;}
 // On the shared Windows CI machine, software WebGL 2 keeps the page too busy to answer a click within 30 s while
 // detail streams in. The button is there; give the click room and say how long it took.
 let clickStart=Date.now();await scenesButton.click({timeout:240000});
 const roomB=page.getByRole('dialog',{name:'Scenes',exact:true}).getByRole('button',{name:/^Room B, scene 2 of 2/});await roomB.waitFor({timeout:240000});
 console.log(`ok the Scenes button answered after ${((Date.now()-clickStart)/1000).toFixed(1)} s`);
 t=Date.now();await roomB.click({timeout:240000});
 const change=await firstView('b',t,'Scene change to Room B');
 // Let the rest of the detail in, then hold the view still: nothing more to sort, so nothing more to read back.
 // WebGL 2 only: WebGPU sorts on the GPU and reads no pixels (and software WebGPU takes minutes over the full room).
 slow=false;let after=await page.evaluate(()=>({...window.readbacks})),stillFrames=0;
 if(got==='WebGL 2'){
  try{await page.waitForFunction(()=>{const s=window.tourRuntime.backend.stats;return s.loading===0&&s.shown>=s.selected;},null,{timeout:300000,polling:250});}
  catch{assert.fail('the rest of the detail did not arrive: '+JSON.stringify(await state()));}
  await page.waitForTimeout(1500);
  const before=await page.evaluate(()=>({...window.readbacks,frames:window.tourRuntime.backend.stats.frames}));
  // Count frames, not seconds: a busy shared machine on software rendering may draw only a frame or two a second.
  try{await page.waitForFunction(start=>window.tourRuntime.backend.stats.frames-start>=5,before.frames,{timeout:90000,polling:250});}
  catch{assert.fail('the still view stopped drawing: '+JSON.stringify(await state()));}
  after=await page.evaluate(()=>({...window.readbacks,frames:window.tourRuntime.backend.stats.frames}));
  stillFrames=after.frames-before.frames;
  assert.ok(stillFrames>=5,'the still view keeps drawing ('+stillFrames+' frames)');
  assert.equal(after.buffered-before.buffered,0,`a settled still view reads nothing back (${after.buffered-before.buffered} readbacks in ${stillFrames} frames)`);
 }
 assert.equal(after.synchronous,0,'the viewer never reads pixels synchronously');
 const warnings=logs.filter(l=>/stall due to ReadPixels/.test(l)).length;
 // Control, in a browser of its own (Chrome stops repeating the warning after a few): a page that only clears a WebGL canvas.
 const controlWarnings=[],controlBrowser=await launchWithRenderer(chromium,{channel:process.env.SPARK_TEST_BROWSER_CHANNEL||'msedge',headless:true,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']},renderer);
 try{const control=await controlBrowser.newPage();control.on('console',m=>{if(/stall due to ReadPixels/.test(m.text()))controlWarnings.push(m.text());});await control.goto(url+'config/hosting.json');
  await control.evaluate(()=>new Promise(done=>{const canvas=document.createElement('canvas');document.body.append(canvas);const gl=canvas.getContext('webgl2');let n=0;const frame=()=>{gl.clearColor(n%2,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);if(++n<60)requestAnimationFrame(frame);else done();};frame();}));
  await control.waitForTimeout(300);}finally{await controlBrowser.close();}
 assert.deepEqual(errors,[],'no page errors');
 await page.screenshot({path:path.join(root,'room-b.png')});
 const result={renderer:got,fixture:{splats:room.count,levels:meta.counts,files:Object.keys(room.files).length,builtSeconds:+built},first,change,readbacks:{total:after,stillFrames},served,chromeStallWarnings:{viewer:warnings,controlPage:controlWarnings.length}};
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify(result,null,2));
 console.log(`Chrome "GPU stall due to ReadPixels" warnings: viewer ${warnings}, control page that only clears ${controlWarnings.length} (Chrome's own readback of presented frames under software compositing).`);
 console.log(`PASS ${got}: first view of a ${room.count.toLocaleString('en')}-splat streamed scene in ${first.seconds.toFixed(1)} s and after a scene change in ${change.seconds.toFixed(1)} s while detail streamed, no synchronous readPixels, ${after.buffered} asynchronous readbacks${got==='WebGL 2'?` and none in ${stillFrames} still frames`:''}. ${root}`);
 await context.close();
}finally{await browser.close();server.closeAllConnections?.();await new Promise(r=>server.close(r));}
