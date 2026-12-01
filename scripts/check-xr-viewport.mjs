import assert from 'node:assert/strict';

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
  let acceptedScale=1;
  xr._getWebGPUViewData=function(views){
   for(const view of views)view.requestViewportScale=value=>{applied.set(view,value);requests.push(value);};
   return originalViewData.call(this,views);
  };
  binding.getViewSubImage=function(projection,view){
   if(applied.has(view))acceptedScale=applied.get(view);
   rect.width=Math.floor(size.width*acceptedScale);rect.height=Math.floor(size.height*acceptedScale);
   rect.x=acceptedScale===1?0:8;rect.y=acceptedScale===1?0:12;
   return {...original.call(this,projection,view),viewport:{...rect}};
  };
  const splats=runtime.backend.node, overlay=runtime.overlay;
  const overlayWasVisible=overlay.visible, splatsWereVisible=splats.visible, settings=runtime.basePerformanceSettings;
  const observations=[];
  try {
   overlay.visible=false;
   for(const scale of [1,.5,1]){
    control.setScale(scale);
    splats.visible=true;
    window.test.tick();
    if(!control.supported||acceptedScale!==scale)throw Error('XR scale request must precede subimage acquisition');
    const rendered=await window.test.readNative(true);
    splats.visible=false;
    window.test.tick();
    const clear=await window.test.readNative(true);
    observations.push(rendered.map(({width,pixels},eye)=>{
     let count=0,outside=0,sumX=0,sumY=0;
     for(let i=0;i<pixels.length;i+=4){
      const background=clear[eye].pixels;
      if(Math.abs(pixels[i]-background[i])+Math.abs(pixels[i+1]-background[i+1])+Math.abs(pixels[i+2]-background[i+2])<25)continue;
      const x=(i/4)%width,y=Math.floor(i/(4*width));
      if(x<rect.x||x>=rect.x+rect.width||y<rect.y||y>=rect.y+rect.height)outside++;
      sumX+=(x+.5-rect.x)/rect.width;
      sumY+=(y+.5-rect.y)/rect.height;
      count++;
     }
     return {count,outside,x:sumX/count,y:sumY/count};
    }));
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
  } finally {
   binding.getViewSubImage=original;
   xr._getWebGPUViewData=originalViewData;
   control.setScale(1);
   runtime.applyPerformance(settings);
   overlay.visible=overlayWasVisible;splats.visible=splatsWereVisible;
   window.test.tick();
  }
  return observations;
 });
 for(let eye=0;eye<2;eye++){
  const [full,reduced,restored]=results.map(pair=>pair[eye]);
  assert.ok(full.count>100);
  assert.equal(reduced.outside,0,'the compositor samples only the returned viewport');
  assert.ok(reduced.count>full.count*.15&&reduced.count<full.count*.35,'both dimensions scale');
  assert.ok(Math.hypot(full.x-reduced.x,full.y-reduced.y)<.03,'scene stays in the same part of the eye image');
  assert.ok(Math.abs(restored.count-full.count)<full.count*.03,'full viewport is restored');
 }
 return results;
}
