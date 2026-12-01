// Optional remote diagnostic, separate from the camera-only probe. The device's
// compositor owns the texture; attempting readback without COPY_SRC is invalid.
export function installQuestImageWitness(runtime, poseProbe, options = {}) {
  const interval = clamp(options.everyFrames,12,1,600);
  const capacity = clamp(options.capacity,80,3,240);
  const frame = runtime.frame, images = [], history = [], identities = new WeakMap();
  const renderer=runtime.renderer,output=renderer._renderOutput;
  let observing=false,intermediate;
  let id = 0, sequence = 0, skippedBusy = 0, pending = false, closed = false;
  function clamp(value,fallback,min,max) {
    return Number.isFinite(value) ? Math.max(min,Math.min(max,Math.floor(value))) : fallback;
  }
  function retain(array,item) { if(array.length === capacity) array.shift(); array.push(item); }
  function poseGap(a,b) {
    const dot = a.quaternion.reduce((sum,v,i)=>sum+v*b.quaternion[i],0);
    return {angle:2*Math.acos(Math.min(1,Math.abs(dot)))*180/Math.PI,
      distance:Math.hypot(...a.position.map((v,i)=>v-b.position[i]))};
  }
  function difference(a,b) {
    let total=0;
    for(let i=0;i<a.length;i++) total+=(a[i]-b[i])**2;
    return Math.sqrt(total/a.length);
  }
  function hash(sample) {
    let value=2166136261;
    for(const byte of sample) value=Math.imul(value^byte,16777619);
    return (value>>>0).toString(16).padStart(8,'0');
  }
  function capture(row,tracked) {
    const manager=renderer.xr,backend=renderer.backend;
    const layer=manager._xrRenderTarget,device=backend.device;
    if(!layer?.texture || !device) {row.status='no-webgpu-projection-texture';return;}
    const data=backend.get(layer.texture);
    let texture=data?.texture;
    if(!texture || !data.externalTexture) {row.status='no-external-color-texture';return;}
    if(!identities.has(texture)) identities.set(texture,++id);
    row.textureId=identities.get(texture);
    row.usage=texture.usage;
    row.stage='application-projection';
    if(!(texture.usage & GPUTextureUsage.COPY_SRC)) {
      row.projectionReadback='copy-src-unavailable';
      if(!intermediate){row.status='copy-src-unavailable';return;}
      texture=backend.get(intermediate.texture)?.texture;
      row.stage='before-output-color-conversion';
      if(!texture||!(texture.usage & GPUTextureUsage.COPY_SRC)){row.status='intermediate-unreadable';return;}
    }
    const half=texture.format==='rgba16float' && typeof DataView.prototype.getFloat16==='function';
    const texelBytes=half?8:4;
    if((!half&&!/^(bgra|rgba)8unorm(-srgb)?$/.test(texture.format))||texture.sampleCount!==1) {row.status='unsupported-texture-format';return;}
    row.format=texture.format;
    const descriptors=data.xrViewDescriptors,eyes=manager.getCamera().cameras;
    if(eyes.length!==2||descriptors?.length!==2) {row.status='missing-stereo-descriptors';return;}
    const views=eyes.map((eye,i)=>({viewport:eye.viewport.toArray(),slice:row.stage==='before-output-color-conversion'?i:descriptors[i].baseArrayLayer??0}));
    if(views.some(({viewport:[x,y,w,h],slice})=>w<1||h<1||x<0||y<0||x+w>texture.width||y+h>texture.height||slice>=texture.depthOrArrayLayers)){row.status='invalid-viewport';return;}
    row.slices=views.map(v=>v.slice);
    const rows=5,columns=15;
    const stride=Math.ceil(Math.max(...views.map(v=>v.viewport[2]))*texelBytes/256)*256;
    const buffer=device.createBuffer({size:2*rows*stride,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
    const ys=[.18,.35,.5,.65,.82];
    try {
      const encoder=device.createCommandEncoder();
      for(let eye=0;eye<2;eye++){
        const {viewport:[x,y,w,h],slice}=views[eye];
        ys.forEach((fraction,i)=>encoder.copyTextureToBuffer(
          {texture,origin:[x,y+Math.floor(h*fraction),slice]},
          {buffer,offset:(eye*rows+i)*stride,bytesPerRow:stride},[w,1,1]));
      }
      device.queue.submit([encoder.finish()]);
      pending=true;row.status='pending';
      void buffer.mapAsync(GPUMapMode.READ).then(()=>{
        if(closed)return;
        const mapped=buffer.getMappedRange(),bytes=new Uint8Array(mapped),view=new DataView(mapped),samples=views.map(({viewport},eye)=>{
          const pixels=new Uint8Array(rows*columns*3);
          for(let y=0;y<rows;y++) for(let x=0;x<columns;x++){
            const index=(eye*rows+y)*stride+Math.floor((x+.5)*viewport[2]/columns)*texelBytes;
            for(let channel=0;channel<3;channel++){
              const value=half?Math.round(255*Math.sqrt(Math.min(1,Math.max(0,view.getFloat16(index+channel*2,true))))):bytes[index+channel];
              pixels[(y*columns+x)*3+channel]=value;
            }
          }
          return pixels;
        });
        row.hashes=samples.map(hash);row.status='sampled';
        const scene=row.scene,pose=tracked.worldPose;
        // Require both a distinct old view AND an intervening distinct image at
        // the current pose. A single similar-looking sky or a return to the old
        // pose provides insufficient evidence. Report a candidate, not a verdict.
        let recent;
        for(let j=history.length-1;j>=0;j--){
          const ref=history[j];
          if(ref.scene!==scene||ref.stage!==row.stage)break;
          const gap=poseGap(pose,ref.pose),delta=samples.map((s,i)=>difference(s,ref.samples[i]));
          if(!recent && gap.angle<5 && gap.distance<.08 && delta.every(d=>d>=8)) recent=ref.frame;
          if(recent && (gap.angle>20 || gap.distance>.25) && delta.every(d=>d<2)) {
            row.reversionCandidate={oldFrame:ref.frame,interveningFrame:recent,eyeRmsDifference:delta};break;
          }
        }
        retain(history,{scene,stage:row.stage,frame:row.frame,pose,samples});
      }).catch(()=>{row.status='readback-failed';}).finally(()=>{buffer.destroy();pending=false;});
    } catch(error) {buffer.destroy();pending=false;throw error;}
  }
  function wrapped(time,xrFrame) {
    if(!xrFrame||closed||sequence++%interval)return frame.apply(this,arguments);
    if(pending){skippedBusy++;return frame.apply(this,arguments);}
    let result;
    observing=true;intermediate=undefined;
    try {result=frame.apply(this,arguments);} finally {observing=false;}
    const tracked=poseProbe.latest(),row={frame:sequence,timeMs:time,scene:runtime.active?.id,status:'missing-draw-pose'};
    retain(images,row);
    if(tracked?.timeMs===time && tracked.poseStatus==='sampled' && tracked.worldPose) {
      row.worldPose=tracked.worldPose;
      try {capture(row,tracked);}catch {row.status='capture-error';}
    }
    return result;
  }
  function observeOutput(target) {
    const result=output.apply(this,arguments);
    if(observing && target?.isPostProcessingRenderTarget && renderer.getOutputRenderTarget()===renderer.xr._xrRenderTarget) intermediate=target;
    return result;
  }
  if(typeof output==='function')renderer._renderOutput=observeOutput;
  runtime.frame=wrapped;
  return {snapshot:()=>({everyFrames:interval,skippedBusy,pending,rows:images.slice()}),
    uninstall(){closed=true;intermediate=undefined;if(runtime.frame===wrapped)runtime.frame=frame;
      if(renderer._renderOutput===observeOutput)renderer._renderOutput=output;}};
}
