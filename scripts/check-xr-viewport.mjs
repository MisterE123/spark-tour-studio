import assert from 'node:assert/strict';

export async function checkFirstXRViewport(browser,url) {
 const page=await browser.newPage();
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 try {
  await page.goto(url+'index.html?native&multiview=0');
  await page.waitForFunction(()=>window.test?.ready&&test.runtime.ready);
  const result=await page.evaluate(async()=>{
   const {runtime:r}=window.test;
   r.renderer.backend.device.addEventListener('uncapturederror',event=>test.errors.push(event.error.message));
   await r.enterXR();
   r.rig.position.set(0,0,0);r.rig.rotation.set(0,0,0);
   r.mesh.position.set(0,0,-3);r.mesh.updateMatrixWorld(true);r.overlay.visible=false;
   const {textureWidth:width,textureHeight:height}=test.layers.at(-1);
   const rects=[{x:0,y:0,width,height},{x:80,y:45,width:width-100,height:height-65}];
   const xr=r.renderer.xr,binding=xr.getWebGPUBinding(),original=binding.getViewSubImage;
   binding.getViewSubImage=function(layer,view){
    return {...original.call(this,layer,view),viewport:rects[Number(view.eye==='right')]};
   };
   test.tick();const first=await test.readNative(true);
   r.backend.node.visible=false;
   test.tick();const clear=await test.readNative(true);
   const pixels=first.map((eye,index)=>{
    let count=0,outside=0,sumX=0,sumY=0;
    const {x,y,width:w,height:h}=rects[index],background=clear[index].pixels;
    for(let i=0;i<eye.pixels.length;i+=4){
     if([0,1,2].reduce((sum,c)=>sum+Math.abs(eye.pixels[i+c]-background[i+c]),0)<25)continue;
     const px=(i/4)%width,py=Math.floor(i/(4*width));
     if(px<x||px>=x+w||py<y||py>=y+h)outside++;
     sumX+=(px+.5-x)/w;sumY+=(py+.5-y)/h;count++;
    }
    return {count,outside,x:sumX/count,y:sumY/count};
   });
   await xr.getSession().end();r.dispose();
   return {pixels,errors:test.errors};
  });
  assert.deepEqual(errors,[]);
  assert.deepEqual(result.errors,[]);
  assert.ok(result.pixels.every(({count,outside,x,y})=>count>100&&outside===0&&Math.abs(x-.5)<.045&&Math.abs(y-.5)<.045),`the first acquired frame draws into both eye rectangles: ${JSON.stringify(result.pixels)}`);
  return result.pixels;
 } finally {
  await page.close();
 }
}

// Runs inside the native-WebGPU branch of radix-xr-layers-check. Override
// only the subimage viewport returned by the synthetic headset. Inspect the
// final projection texture after the real color pass for both eyes.
export async function checkXRViewport(page) {
 const results=await page.evaluate(async()=>{
  const runtime=window.test.runtime, xr=runtime.renderer.xr;
  const binding=xr.getWebGPUBinding(), original=binding.getViewSubImage;
  const originalViewData=xr._getWebGPUViewData, applied=new WeakMap(),requests=[];
  const layer=window.test.layers.at(-1);
  const size={width:layer.textureWidth,height:layer.textureHeight};
  const rect={x:0,y:0,...size}, control=runtime.backend.xrViewport;
  let acceptedScale=1, asymmetric;
  xr._getWebGPUViewData=function(views){
   for(const view of views)view.requestViewportScale=value=>{applied.set(view,value);requests.push(value);};
   return originalViewData.call(this,views);
  };
  binding.getViewSubImage=function(projection,view){
   const image=original.call(this,projection,view);
   if(asymmetric)return {...image,viewport:{...asymmetric[Number(view.eye==='right')]}};
   if(applied.has(view))acceptedScale=applied.get(view);
   rect.width=Math.floor(size.width*acceptedScale);rect.height=Math.floor(size.height*acceptedScale);
   rect.x=acceptedScale===1?0:8;rect.y=acceptedScale===1?0:12;
   return {...image,viewport:{...rect}};
  };
  const splats=runtime.backend.node, overlay=runtime.overlay;
  const overlayWasVisible=overlay.visible, splatsWereVisible=splats.visible, settings=runtime.basePerformanceSettings;
  const observations=[];
  const measure=({width,pixels},{pixels:background},bounds)=>{
   let count=0,outside=0,sumX=0,sumY=0;
   for(let i=0;i<pixels.length;i+=4){
    if(Math.abs(pixels[i]-background[i])+Math.abs(pixels[i+1]-background[i+1])+Math.abs(pixels[i+2]-background[i+2])<25)continue;
    const x=(i/4)%width,y=Math.floor(i/(4*width));
    if(x<bounds.x||x>=bounds.x+bounds.width||y<bounds.y||y>=bounds.y+bounds.height)outside++;
    sumX+=(x+.5-bounds.x)/bounds.width;
    sumY+=(y+.5-bounds.y)/bounds.height;
    count++;
   }
   return {count,outside,x:sumX/count,y:sumY/count};
  };
  const sample=async()=>{window.test.tick();return window.test.readNative(true);};
  const compare=async()=>{
   splats.visible=true;const rendered=await sample();
   splats.visible=false;const clear=await sample();
   return rendered.map((image,eye)=>measure(image,clear[eye],asymmetric?.[eye]??rect));
  };
  try {
   overlay.visible=false;
   for(const scale of [1,.5,1]){
    control.setScale(scale);
    observations.push(await compare());
    if(!control.supported||acceptedScale!==scale)throw Error('XR scale request must precede subimage acquisition');
   }
   const restoredAt=requests.length;
   window.test.tick();
   if(restoredAt!==requests.length)throw Error('Manual/native viewport must be released after restoration');
   // A small fixture reaches its selection floor later than the real scene.
   // Advance only the synthetic session's clock; use production feedback and
   // the same node/renderer that actually draw each eye above.
   splats.visible=true;
   runtime.applyPerformance({...settings,adaptiveDetail:true});
   const entryScale=runtime.adaptiveDetailScale;
   for(let i=0;i<200;i++){
    window.test.time+=86;
    window.test.tick();
    if(i%20===19)await runtime.renderer.backend.device.queue.onSubmittedWorkDone();
   }
   if(runtime.adaptiveDetailScale>=entryScale)throw Error('Sustained overload must reduce splat detail');
   if(acceptedScale!==1||requests.length!==restoredAt)throw Error('Automatic detail changed the native eye viewport');
   runtime.applyPerformance({...settings,adaptiveDetail:false});
   window.test.tick();
   if(acceptedScale!==1)throw Error('Disabling automatic detail must restore eye resolution within the session');

   const full=await compare();
   asymmetric=[{x:16,y:10,width:size.width-56,height:size.height-48},{x:80,y:35,width:size.width-80,height:size.height-68}];
   const unequal=await compare();
   const fadeUntil=runtime.fadeUntil, clear=await sample();
   let fade;
   try {
    runtime.fadeUntil=Infinity;overlay.visible=true;
    fade=(await sample()).map((image,eye)=>measure(image,clear[eye],asymmetric[eye]));
   } finally {
    runtime.fadeUntil=fadeUntil;overlay.visible=false;
   }
   window.test.visibility('hidden');window.test.tick();
   window.test.visibility('visible');window.test.failOneFrame=true;window.test.tick();
   asymmetric=[{x:47,y:26,width:size.width-77,height:size.height-65},{x:21,y:66,width:size.width-92,height:size.height-85}];
   const resumed=await compare();
   asymmetric=undefined;
   const symmetricAgain=await compare();
   return {observations,full,unequal,fade,resumed,symmetricAgain};
  } finally {
   binding.getViewSubImage=original;
   xr._getWebGPUViewData=originalViewData;
   control.setScale(1);
   runtime.applyPerformance(settings);
   overlay.visible=overlayWasVisible;splats.visible=splatsWereVisible;
   window.test.tick();
  }
 });
 for(let eye=0;eye<2;eye++){
  const [full,reduced,restored]=results.observations.map(pair=>pair[eye]);
  assert.ok(full.count>100);
  assert.equal(reduced.outside,0,'the compositor samples only the returned viewport');
  assert.ok(reduced.count>full.count*.15&&reduced.count<full.count*.35,'both dimensions scale');
  assert.ok(Math.hypot(full.x-reduced.x,full.y-reduced.y)<.03,'scene stays in the same part of the eye image');
  assert.ok(Math.abs(restored.count-full.count)<full.count*.03,'full viewport is restored');
  const reference=results.full[eye];
  for(const name of ['unequal','resumed','symmetricAgain']){
   const measured=results[name][eye];
   assert.ok(measured.count>100&&measured.outside===0,`${name} eye ${eye} stays within its own viewport: ${JSON.stringify(measured)}`);
   assert.ok(Math.hypot(measured.x-reference.x,measured.y-reference.y)<.025,`${name} eye ${eye} preserves the splat position within its viewport: ${JSON.stringify({measured,reference})}`);
  }
  assert.ok(results.fade[eye].count>100&&results.fade[eye].outside===0,`overlay follows ${eye}'s unequal viewport: ${JSON.stringify(results.fade[eye])}`);
 }
 return results;
}
