import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {chromium} from '@playwright/test';
import {zipSync} from 'fflate';
import {blankProject,newScene} from '../shared/project.mjs';
import {sogLodFixture} from '../tests/sog-fixtures.mjs';

// Drive the production visitor bundle with genuine SOG WebPs in a streamed
// scene, a standalone scene and a separate standalone object.
const out=path.resolve('test-output','single SOG visitor '+Date.now());
const stage=path.join(out,'site');
const files=sogLodFixture().files;
const archive=zipSync(Object.fromEntries(Object.entries(files).filter(([name])=>name.startsWith('0_0/')).map(([name,bytes])=>[name.slice(4),bytes])),{level:0});
const objectBytes=process.env.SPARK_INSPECTOR_ARCHIVE?await fs.readFile(process.env.SPARK_INSPECTOR_ARCHIVE):archive;
const tour=blankProject(),scene=newScene('hall','Collection','scan/lod-meta.json'),second=newScene('single','Single-file collection','scene.sog');
const story={type:'text',text:'The maker’s mark',url:'',richText:{version:1,doc:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'The maker’s mark',marks:[{type:'bold'}]}]}]}}};
scene.hotspots=[{id:'object',label:'Small sculpture',kind:'page',target:'object',position:[0,1.7,.5]}];
second.hotspots=structuredClone(scene.hotspots);
Object.assign(tour,{startScene:scene.id,scenes:[scene,second],pages:[{id:'object',title:'Small sculpture',objectSog:'objects/model.sog',html:'',blocks:[story]}]});
for(const [file,bytes] of Object.entries({...Object.fromEntries(Object.entries(files).map(([name,data])=>['scan/'+name,data])),'objects/model.sog':objectBytes,'scene.sog':archive,'config/tour.json':JSON.stringify(tour),'config/hosting.json':'{}'})){
 const dst=path.join(stage,file);await fs.mkdir(path.dirname(dst),{recursive:true});await fs.writeFile(dst,bytes);
}
const {startServer}=createRequire(import.meta.url)('../desktop/server.cjs');
const {server,url}=await startServer({root:path.resolve(process.env.SPARK_VISITOR_DIST||'dist'),resolve:name=>name.startsWith('config/')||name.startsWith('scan/')||name.startsWith('objects/')||name==='scene.sog'?{root:stage,relative:name}:undefined});
let browser,page;
const rows=[],errors=[],external=[];
const fallback=process.env.SPARK_SOG_INSPECTION_BACKEND==='webgpu-gl';
const cycles=Number(process.env.SPARK_INSPECTOR_CYCLES||0);
try{
 browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL||'chromium',args:['--enable-unsafe-webgpu','--enable-unsafe-swiftshader',...(fallback?['--use-angle=swiftshader']:['--use-webgpu-adapter=swiftshader',...(process.platform==='win32'?['--use-angle=d3d11-warp']:[])])]});
 page=await browser.newPage({viewport:{width:1060,height:760}});
 if(fallback)await page.addInitScript(()=>Object.defineProperty(navigator,'gpu',{value:undefined}));
 if(cycles&&!fallback)await page.addInitScript(()=>{
  if(!globalThis.GPUDevice||!globalThis.GPUBuffer)return;
  const create=GPUDevice.prototype.createBuffer,destroy=GPUBuffer.prototype.destroy;
  const ids=new WeakMap(),allocated=new Map();
  const collected=new FinalizationRegistry(id=>allocated.delete(id));
  let next=0,sortCreated=0,sortDestroyed=0;
  // The sorter's own buffers. Not the visible-count readbacks (radix_compactCount_readback):
  // three.js makes one per read and destroys it when the read is mapped, which on an idle page
  // waits for the next GPU submission, so whether one is pending when a cycle is counted is
  // a matter of timing. They are checked on their own below.
  const sortBuffer=label=>/^radix_(?:sort|compact|splatDrawArgs)/.test(label)&&!/_readback$/.test(label);
  GPUDevice.prototype.createBuffer=function(descriptor){
   const buffer=create.call(this,descriptor),id=++next;
   ids.set(buffer,id);collected.register(buffer,id,buffer);
   // where each sorter buffer was made, so that a count that does not balance can name the buffers still alive
   allocated.set(id,{bytes:descriptor.size,label:descriptor.label||'',usage:descriptor.usage,site:sortBuffer(descriptor.label)?new Error().stack.split('\n').slice(2,6).map(line=>line.trim()).join(' < '):undefined});
   if(sortBuffer(descriptor.label))sortCreated++;
   return buffer;
  };
  GPUBuffer.prototype.destroy=function(){
   const id=ids.get(this);
   if(id!==undefined){
    if(sortBuffer(allocated.get(id)?.label))sortDestroyed++;
    collected.unregister(this);allocated.delete(id);
   }
   return destroy.call(this);
  };
  window.gpuBufferSnapshot=()=>{
   const groups={};
   for(const item of allocated.values()){
    const key=item.label||String(item.usage),group=groups[key]??={count:0,bytes:0};
    group.count++;group.bytes+=item.bytes;
   }
   const alive=[...allocated].filter(([,item])=>sortBuffer(item.label)).map(([id,item])=>({id,label:item.label,site:item.site}));
   return {groups,sortCreated,sortDestroyed,next,alive};
  };
 });
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{if(route.request().url().startsWith(url))return route.continue();external.push(route.request().url());return route.abort();});
 await page.goto(url+'?diagnostics=1');
 const search=page.getByRole('searchbox',{name:'Search tour contents'}),categories=page.getByRole('group',{name:'Search category'});
 await search.fill('Small sculpture');
 const results=page.getByRole('button',{name:'Go to bubble: Small sculpture',exact:true});
 await results.first().waitFor();assert.equal(await results.count(),2);
 assert.equal(await categories.getByRole('button',{name:'All',exact:true}).getAttribute('aria-pressed'),'true');
 await categories.getByRole('button',{name:'Scenes',exact:true}).click();
 await results.first().waitFor({state:'hidden'});await search.fill('');
 assert.equal(await categories.getByRole('button',{name:'Scenes',exact:true}).getAttribute('aria-pressed'),'true');
 await page.getByRole('button',{name:'Enter tour',exact:true}).click();
 await page.waitForFunction(()=>window.tourRuntime?.ready);
 await page.evaluate(fallback=>{
  const r=window.tourRuntime;
  if(r.backend.stats.backend!==(fallback?'webgpu-gl':'webgpu')||!fallback&&!r.renderer.backend.device)throw Error('Requested renderer unavailable.');
  const counts=window.probe={mainDraws:0,mainUpdates:0,canvas:r.renderer.domElement};
  const render=r.renderer.render.bind(r.renderer),update=r.backend.update.bind(r.backend);
  r.renderer.render=(scene,camera)=>{if(scene===r.scene)counts.mainDraws++;return render(scene,camera);};
  r.backend.update=(...args)=>{counts.mainUpdates++;return update(...args);};
 },fallback);
 // Wait for a condition; on a timeout, say which one and what the runtime was doing, so a failure on a CI runner can be told apart.
 async function until(label,condition){
  try{await page.waitForFunction(condition);}
  catch(error){
   const state=await page.evaluate(()=>{const r=window.tourRuntime;return {scene:r.active?.id,ready:r.ready,sceneResourcesReady:r.sceneResourcesReady,resourcesAvailable:r.resourcesAvailable,loading:r.loading?.phase??null,firstDisplay:!!r.firstDisplay,status:r.status,frameMs:r.frameMs,canvas:r.renderer.domElement.getBoundingClientRect().width,innerWidth};}).catch(reason=>String(reason));
   throw Error(`Timed out waiting until ${label}: ${JSON.stringify(state)}`,{cause:error});
  }
 }
 async function clickBubble(){
  const point=await page.evaluate(()=>{
   const r=window.tourRuntime,b=r.bubbles.children[0],p=b.position.clone();
   r.overlay.updateMatrixWorld(true);b.getWorldPosition(p);p.project(r.camera);
   const rect=r.renderer.domElement.getBoundingClientRect();return {x:rect.left+(1+p.x)*rect.width/2,y:rect.top+(1-p.y)*rect.height/2};
  });
  await page.mouse.click(point.x,point.y);
  await page.getByRole('dialog',{name:'Small sculpture'}).waitFor();
 }
 const pose=()=>page.evaluate(()=>{const r=window.tourRuntime;return [r.active.id,r.mode,r.currentViewpoint,...r.rig.matrix.elements,...r.camera.matrix.elements];});
 const counts=()=>page.evaluate(()=>({draws:probe.mainDraws,updates:probe.mainUpdates}));
 for(const id of ['hall','single']){
  if(id==='single'){
   await page.evaluate(()=>{
    const fetchOriginal=window.fetch.bind(window),r=window.tourRuntime;
    window.downloadProbe={chunks:0,states:[]};
    r.subscribeLoading(()=>{if(r.loading)downloadProbe.states.push(r.loading.phase);});
    // Deliver the same honest bytes/length in smaller network chunks. Only the
    // transport boundary changes. The production loader and UI run normally.
    window.fetch=async(input,init)=>{
     const response=await fetchOriginal(input,init);
     if(!response.url.endsWith('/scene.sog'))return response;
     const bytes=new Uint8Array(await response.arrayBuffer());
     const body=new ReadableStream({start(controller){for(let i=0;i<bytes.length;i+=16){controller.enqueue(bytes.subarray(i,i+16));downloadProbe.chunks++;}controller.close();}});
     return new Response(body,{headers:{'Content-Length':String(bytes.length),'Content-Type':'application/octet-stream'}});
    };
   });
   await page.evaluate(()=>window.tourRuntime.selectScene('single'));await until('the single-file scene is shown',()=>window.tourRuntime.ready);await page.setViewportSize({width:390,height:730});await until('the canvas follows the narrower window',()=>Math.abs(window.tourRuntime.renderer.domElement.getBoundingClientRect().width-innerWidth)<1);}
  const before=await pose();await clickBubble();
  const dialog=page.getByRole('dialog',{name:'Small sculpture'});
  await page.waitForFunction(()=>window.tourRuntime.getObjectInspectionStatus()==='ready');
  assert.equal(await dialog.locator('strong').innerText(),'The maker’s mark');
  const paused=await counts();
  const viewport=dialog.locator('.object-inspector-viewport'),surface=viewport.locator('canvas');
  assert.equal(await surface.evaluate(el=>el===probe.canvas),true);
  // A settled, untouched desktop object uses no repeat geometry draws.
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const idle=await page.evaluate(()=>window.tourRuntime.inspection.pass.stats.frames);
  await page.evaluate(()=>new Promise(resolve=>{let n=16;const tick=()=>--n?requestAnimationFrame(tick):resolve();requestAnimationFrame(tick);}));
  assert.equal(await page.evaluate(()=>window.tourRuntime.inspection.pass.stats.frames),idle);
  const old=(await surface.screenshot()).toString('base64');
  await dialog.getByRole('button',{name:'Zoom in',exact:true}).click();
  const revision=await page.evaluate(()=>window.tourRuntime.objectInspection.revision);
  await page.waitForFunction(revision=>window.tourRuntime.inspection.revision===revision,revision);
  const next=(await surface.screenshot()).toString('base64');
  const changed=await page.evaluate(async images=>{
   const data=await Promise.all(images.map(async encoded=>{
    const blob=new Blob([Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))],{type:'image/png'});
    const bitmap=await createImageBitmap(blob),canvas=new OffscreenCanvas(bitmap.width,bitmap.height);
    const context=canvas.getContext('2d');context.drawImage(bitmap,0,0);bitmap.close();
    return context.getImageData(0,0,canvas.width,canvas.height).data;
   }));
   let pixels=0;const [a,b]=data;
   for(let i=0;i<a.length;i+=4)if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>12)pixels++;
   return pixels;
  },[old,next]);
  assert.ok(changed>60,'zoom visibly changes the rendered model: '+changed);
  await dialog.screenshot({path:path.join(out,id+'.png')});
  assert.deepEqual(await counts(),paused);
  await dialog.getByRole('button',{name:'Close content'}).click();
  await page.waitForFunction(n=>probe.mainDraws>n,paused.draws);
  assert.deepEqual(await pose(),before);
  assert.equal(await page.evaluate(()=>probe.canvas.parentElement===window.tourRuntime.host),true);
  if(id==='single'){
   const progress=await page.evaluate(()=>window.downloadProbe);
   const published=progress.states.filter(s=>s.toLowerCase().includes('download')).length;
   console.log('Single archive download:',progress.chunks,'network chunks,',published,'download UI updates.');
   assert.ok(progress.chunks>100);assert.ok(published>0&&published<=11);
  }
  rows.push({scene:id,mainDrawsWhileInspecting:0,mainUpdatesWhileInspecting:0,idleDesktopObjectDraws:0,zoomChangedPixels:changed});
 }
 // A failed fetch still leaves an operable story and close/retry controls.
 let requests=0;
 await page.route('**/objects/model.sog',route=>++requests===1?route.fulfill({status:404,body:'missing'}):route.continue());
 await clickBubble();await page.waitForFunction(()=>window.tourRuntime.getObjectInspectionStatus()==='error');
 await page.getByRole('button',{name:/retry/i}).click();
 await page.waitForFunction(()=>window.tourRuntime.getObjectInspectionStatus()==='ready');
 await page.keyboard.press('Escape');
 assert.equal(requests,2);

 // An inspector can be closed before its response arrives. Keep that first
 // response pending while a second visit loads and presents the same object.
 let hold,release;
 const held=new Promise(resolve=>{hold=resolve;});
 const released=new Promise(resolve=>{release=resolve;});
 let visits=0;
 await page.route('**/objects/model.sog',async route=>{
  if(++visits!==1)return route.continue();
  hold();await released;
  // Chromium may already have discarded the intercepted request after abort.
  await route.fulfill({status:502,body:'Old canceled response'}).catch(()=>{});
 });
 await page.evaluate(()=>{
  const original=window.fetch.bind(window);
  window.canceledObjectFetches=0;
  window.fetch=(input,init)=>{
   if(String(input instanceof Request?input.url:input).endsWith('/objects/model.sog')){
    const signal=init?.signal??(input instanceof Request?input.signal:null);
    signal?.addEventListener('abort',()=>{window.canceledObjectFetches++;},{once:true});
   }
   return original(input,init);
  };
 });
 const originalPose=await pose();
 await clickBubble();await held;
 assert.equal(await page.evaluate(()=>window.tourRuntime.getObjectInspectionStatus()),'loading');
 const atCancel=await counts();
 await page.getByRole('button',{name:'Close content'}).click();
 await page.waitForFunction(n=>window.canceledObjectFetches===1&&probe.mainDraws>n,atCancel.draws);
 await clickBubble();
 try{
  await page.waitForFunction(()=>window.tourRuntime.getObjectInspectionStatus()==='ready');
 }finally{release();}
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert.equal(await page.evaluate(()=>window.tourRuntime.getObjectInspectionStatus()),'ready');
 assert.equal(await page.getByRole('alert').count(),0);
 assert.equal(visits,2);
 await page.keyboard.press('Escape');
 await page.waitForFunction(()=>!window.tourRuntime.inspection.active);
 assert.deepEqual(await pose(),originalPose);
 const memory=[];
 for(let i=0;i<cycles;i++){
  await clickBubble();await page.waitForFunction(()=>window.tourRuntime.getObjectInspectionStatus()==='ready');
  await page.keyboard.press('Escape');
  if(!fallback)await page.requestGC();
  memory.push(await page.evaluate(async()=>{
   for(let j=0;j<4;j++)await new Promise(requestAnimationFrame);
   const renderer=window.tourRuntime.renderer;
   await renderer.backend.device?.queue.onSubmittedWorkDone();
   return {...renderer.info.memory,gpuBuffers:window.gpuBufferSnapshot?.()};
  }));
 }
 if(memory.length>1&&!fallback){
  const first=memory[0].gpuBuffers;
  // A visible-count readback buffer lives while its read is pending, and reads are made one
  // at a time: at most one is alive, however many cycles have run.
  const readback=/_readback$/;
  const sorterCounts=snapshot=>Object.fromEntries(Object.entries(snapshot.groups).filter(([label])=>/^radix_(?:sort|compact|splatDrawArgs)/.test(label)&&!readback.test(label)));
  for(const {gpuBuffers} of memory.slice(1)){
   assert.deepEqual(sorterCounts(gpuBuffers),sorterCounts(first));
   for(const [label,group] of Object.entries(gpuBuffers.groups))if(readback.test(label))assert.ok(group.count<=1,label+' is not recreated per inspection');
   assert.ok(gpuBuffers.sortCreated>first.sortCreated,'the inspector exercised a fresh GPU sorter');
   const alive=gpuBuffers.alive.filter(item=>!first.alive.some(earlier=>earlier.id===item.id));
   assert.equal(gpuBuffers.sortCreated-first.sortCreated,gpuBuffers.sortDestroyed-first.sortDestroyed,'inspector GPU buffers are explicitly destroyed; sorter buffers made since the first visit and still alive: '+JSON.stringify(alive));
  }
  console.log('Native WebGPU confirmed inspector sort buffers released across',cycles,'completed visits.');
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 await fs.writeFile(path.join(out,'result.json'),JSON.stringify({backend:fallback?'webgpu-gl':'webgpu',rows,requests,canceledAndReopened:true,memory,errors,external},null,2));
 console.log('PASS streamed and single-file scenes, '+(fallback?'WebGL2':'WebGPU')+' inspector, rich text, idle rendering, resume and retry. '+out);
}catch(error){
 if(page&&!page.isClosed()){await page.screenshot({path:path.join(out,'failure.png')}).catch(()=>{});console.error(await page.locator('body').innerText().catch(()=>''),errors);}
 throw error;
}finally{await browser?.close();await server.close();}
