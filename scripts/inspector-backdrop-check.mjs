import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {chromium} from '@playwright/test';
import {zipSync} from 'fflate';
import {blankProject,newScene} from '../shared/project.mjs';
import {sogLodFixture} from '../tests/sog-fixtures.mjs';

// Issue #41: opening an object stops the tour's drawing. The stage behind the
// inspector shows a small still picture of the tour instead of the empty stage,
// with no frame between the two, and the picture is released when it closes.
const out=path.resolve('test-output','inspector backdrop '+Date.now());
const stage=path.join(out,'site');
const files=sogLodFixture().files;
const archive=zipSync(Object.fromEntries(Object.entries(files).filter(([name])=>name.startsWith('0_0/')).map(([name,bytes])=>[name.slice(4),bytes])),{level:0});
const tour=blankProject(),scene=newScene('single','Backdrop scene','scene.sog');
// A two-colour sky, so the tour's own picture is plainly not black and has a shape to compare.
scene.background={type:'solid',color:'#5d93c7',topColor:'#5d93c7',bottomColor:'#7a5a2e'};
scene.hotspots=[{id:'object',label:'Small sculpture',kind:'page',target:'object',position:[0,1.7,.5]}];
Object.assign(tour,{startScene:scene.id,scenes:[scene],pages:[{id:'object',title:'Small sculpture',objectSog:'objects/model.sog',html:'',blocks:[{type:'text',text:'A small object.',url:''}]}]});
for(const [file,bytes] of Object.entries({'objects/model.sog':archive,'scene.sog':archive,'config/tour.json':JSON.stringify(tour),'config/hosting.json':'{}'})){
 const dst=path.join(stage,file);await fs.mkdir(path.dirname(dst),{recursive:true});await fs.writeFile(dst,bytes);
}
const {startServer}=createRequire(import.meta.url)('../desktop/server.cjs');
const {server,url}=await startServer({root:path.resolve(process.env.SPARK_VISITOR_DIST||'dist'),resolve:name=>name.startsWith('config/')||name.startsWith('objects/')||name==='scene.sog'?{root:stage,relative:name}:undefined});
const fallback=process.env.SPARK_SOG_INSPECTION_BACKEND==='webgpu-gl';
const CYCLES=5;
let browser,page;const errors=[];
try{
 browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL||'chromium',args:['--enable-unsafe-webgpu','--enable-unsafe-swiftshader',...(fallback?['--use-angle=swiftshader']:['--use-webgpu-adapter=swiftshader',...(process.platform==='win32'?['--use-angle=d3d11-warp']:[])])]});
 page=await browser.newPage({viewport:{width:1060,height:760}});
 if(fallback)await page.addInitScript(()=>Object.defineProperty(navigator,'gpu',{value:undefined}));
 // Every canvas the page makes, and each animation frame's view of the stage: a
 // frame in which the stage holds neither the tour's canvas nor the picture would show black.
 await page.addInitScript(()=>{
  const create=Document.prototype.createElement;
  window.madeCanvases=[];
  Document.prototype.createElement=function(name,...rest){const element=create.call(this,name,...rest);if(String(name).toLowerCase()==='canvas')window.madeCanvases.push(new WeakRef(element));return element;};
  window.emptyStageFrames=0;window.watchedFrames=0;
  const watch=()=>{
   const r=window.tourRuntime;
   if(r?.ready){
    window.watchedFrames++;
    const canvas=r.renderer.domElement,picture=r.inspectionBackdrop.element;
    const shown=canvas.parentElement===r.host||picture?.parentElement===r.host;
    if(!shown)window.emptyStageFrames++;
   }
   requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
 });
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url+'?diagnostics=1');
 await page.getByRole('button',{name:'Enter tour',exact:true}).click();
 await page.waitForFunction(()=>window.tourRuntime?.ready);
 await page.evaluate(fallback=>{
  const r=window.tourRuntime;
  if(r.backend.stats.backend!==(fallback?'webgpu-gl':'webgpu'))throw Error('Requested renderer unavailable: '+r.backend.stats.backend);
  const probe=window.probe={mainDraws:0,captureMs:[]};
  const render=r.renderer.render.bind(r.renderer);
  r.renderer.render=(scene,camera)=>{if(scene===r.scene)probe.mainDraws++;return render(scene,camera);};
  const capture=r.inspectionBackdrop.capture.bind(r.inspectionBackdrop);
  r.inspectionBackdrop.capture=(...args)=>{if(window.NOCAP)return false;const start=performance.now();probe.source={width:args[0].width,height:args[0].height};try{return capture(...args);}finally{probe.captureMs.push(performance.now()-start);}};
 },fallback);
 await page.waitForFunction(()=>window.tourRuntime.backend.stats.shown>0);
 await page.evaluate(()=>new Promise(resolve=>{let n=10;const tick=()=>--n?requestAnimationFrame(tick):resolve();requestAnimationFrame(tick);}));
 const stageBox=await page.locator('.stage').boundingBox();
 const before=await page.screenshot({clip:stageBox});
 await fs.writeFile(path.join(out,'1 tour.png'),before);

 const live=()=>page.evaluate(async()=>{
  for(let i=0;i<3;i++)await new Promise(requestAnimationFrame);
  const r=window.tourRuntime;
  return {canvases:document.querySelectorAll('canvas').length,madeCanvases:madeCanvases.filter(ref=>{const c=ref.deref();return c&&c.width*c.height>0;}).length,pictures:document.querySelectorAll('.scene-backdrop').length,textures:r.renderer.info.memory.textures};
 });
 const baseline=await live();
 async function clickBubble(){
  const point=await page.evaluate(()=>{
   const r=window.tourRuntime,b=r.bubbles.children[0],p=b.position.clone();
   r.overlay.updateMatrixWorld(true);b.getWorldPosition(p);p.project(r.camera);
   const rect=r.renderer.domElement.getBoundingClientRect();return {x:rect.left+(1+p.x)*rect.width/2,y:rect.top+(1-p.y)*rect.height/2};
  });
  await page.mouse.click(point.x,point.y);
  await page.getByRole('dialog',{name:'Small sculpture'}).waitFor();
  await page.waitForFunction(()=>window.tourRuntime.getObjectInspectionStatus()==='ready');
 }
 async function close(){
  const draws=await page.evaluate(()=>probe.mainDraws);
  await page.getByRole('dialog',{name:'Small sculpture'}).getByRole('button',{name:'Close content'}).click();
  await page.waitForFunction(n=>probe.mainDraws>n&&!window.tourRuntime.inspectionBackdrop.element,draws);
 }

 // First visit: the picture is there, not black, and is the tour at a smaller size.
 await clickBubble();
 const paused=await page.evaluate(()=>probe.mainDraws);
 await page.evaluate(()=>new Promise(resolve=>{let n=12;const tick=()=>--n?requestAnimationFrame(tick):resolve();requestAnimationFrame(tick);}));
 assert.equal(await page.evaluate(()=>probe.mainDraws),paused,'the tour is not drawn while the inspector is open');
 const picture=await page.evaluate(async encoded=>{
  const r=window.tourRuntime,element=r.inspectionBackdrop.element;
  if(!element)return null;
  window.firstPicture=element;
  const source=r.renderer.domElement;
  const w=element.width,h=element.height,data=element.getContext('2d').getImageData(0,0,w,h).data;
  // the screenshot taken before opening, brought to the picture's size
  const blob=new Blob([Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))],{type:'image/png'});
  const bitmap=await createImageBitmap(blob,{resizeWidth:w,resizeHeight:h,resizeQuality:'medium'});
  const scratch=new OffscreenCanvas(w,h),context=scratch.getContext('2d');context.drawImage(bitmap,0,0);bitmap.close();
  const reference=context.getImageData(0,0,w,h).data;
  let sum=0,difference=0,blackDifference=0;
  for(let i=0;i<data.length;i+=4)for(let c=0;c<3;c++){sum+=data[i+c];difference+=Math.abs(data[i+c]-reference[i+c]);blackDifference+=reference[i+c];}
  const n=w*h*3;
  return {width:w,height:h,canvasWidth:probe.source.width,canvasHeight:probe.source.height,onStage:element.parentElement===r.host,mean:sum/n,difference:difference/n,blackDifference:blackDifference/n,filter:getComputedStyle(element).filter};
 },before.toString('base64'));
 assert.ok(picture,'a picture of the tour is behind the inspector');
 console.log('Picture',JSON.stringify(picture));
 assert.equal(picture.onStage,true);
 assert.ok(Math.max(picture.width,picture.height)<=512,'at most 512 px on the long side');
 assert.ok(picture.width<=Math.ceil(picture.canvasWidth/4)&&picture.height<=Math.ceil(picture.canvasHeight/4),'no more than a quarter of the canvas per side');
 assert.ok(picture.mean>30,'the picture is not black: mean '+picture.mean);
 assert.ok(picture.difference<18&&picture.difference<picture.blackDifference/3,'the picture resembles the tour: difference '+picture.difference+' against '+picture.blackDifference+' for black');
 assert.match(picture.filter,/blur/);
 await page.screenshot({path:path.join(out,'2 inspector.png')});
 await close();
 const released=await page.evaluate(()=>({connected:firstPicture.isConnected,width:firstPicture.width,height:firstPicture.height}));
 assert.deepEqual(released,{connected:false,width:0,height:0},'the picture is released after the inspector closes');
 await fs.writeFile(path.join(out,'3 closed.png'),await page.screenshot({clip:stageBox}));
 const afterOne=await live();
 // Three's texture count may take one texture the inspector keeps from its first visit; the
 // picture is no three.js texture. Canvases and pictures are as before; textures do not grow per visit.
 assert.deepEqual({...afterOne,textures:0},{...baseline,textures:0},'as many live canvases and pictures as before');

 for(let i=0;i<CYCLES;i++){await clickBubble();await close();}
 await page.requestGC?.();
 const afterCycles=await live();
 assert.deepEqual(afterCycles,afterOne,'as many live canvases, pictures and textures after '+CYCLES+' more visits as after one');
 const timing=await page.evaluate(()=>({captureMs:probe.captureMs,emptyStageFrames,watchedFrames}));
 assert.equal(timing.captureMs.length,CYCLES+1,'one picture per visit');
 assert.equal(timing.emptyStageFrames,0,'no frame showed the empty stage');
 assert.ok(timing.watchedFrames>30);
 assert.deepEqual(errors,[]);
 await fs.writeFile(path.join(out,'result.json'),JSON.stringify({backend:fallback?'webgpu-gl':'webgpu',picture,baseline,afterOne,afterCycles,timing},null,2));
 console.log('Capture ms per visit:',timing.captureMs.map(ms=>ms.toFixed(1)).join(', '));
 console.log('PASS inspector backdrop on '+(fallback?'WebGL2':'WebGPU')+': shown, like the tour, no empty frame, released after 1 and '+CYCLES+' more visits. '+out);
}catch(error){
 if(page&&!page.isClosed())await page.screenshot({path:path.join(out,'failure.png')}).catch(()=>{});
 throw error;
}finally{await browser?.close();await server.close();}
