// Opt-in diagnostic. Install after the pose probe. Request TEXTURE_BINDING at
// diagnostic layer creation. Never changes production render targets or poses.
export function installQuestImageBurst(runtime,poseProbe,options={}) {
  const renderer=runtime.renderer,manager=renderer.xr,backend=renderer.backend,device=backend.device;
  if(!device)throw Error('A WebGPU diagnostic session is required');
  const clamp=(value,fallback,min,max)=>Number.isFinite(value)?Math.max(min,Math.min(max,Math.floor(value))):fallback;
  const frames=clamp(options.frames,600,3,1200),columns=clamp(options.columns,15,5,31),lines=clamp(options.rows,7,3,21);
  const points=columns*lines,rowBytes=2*points*4;
  const align=(v,a)=>Math.ceil(v/a)*a;
  const uniformStride=align(32,device.limits.minUniformBufferOffsetAlignment);
  const stride=align(rowBytes,device.limits.minStorageBufferOffsetAlignment);
  const usage=GPUBufferUsage,buf=(size,flags)=>device.createBuffer({size,usage:flags});
  const uniform=buf(frames*uniformStride,usage.UNIFORM|usage.COPY_DST);
  const signatures=buf(frames*stride,usage.STORAGE|usage.COPY_SRC);
  const readback=buf(frames*stride,usage.COPY_DST|usage.MAP_READ);
  const layout=device.createBindGroupLayout({entries:[
    ...[0,1].map(binding=>({binding,visibility:GPUShaderStage.COMPUTE,texture:{sampleType:'unfilterable-float',viewDimension:'2d'}})),
    {binding:2,visibility:GPUShaderStage.COMPUTE,buffer:{type:'uniform',hasDynamicOffset:true,minBindingSize:32}},
    {binding:3,visibility:GPUShaderStage.COMPUTE,buffer:{type:'storage',hasDynamicOffset:true,minBindingSize:rowBytes}}
  ]});
  const code=`@group(0) @binding(0) var leftEye: texture_2d<f32>;
@group(0) @binding(1) var rightEye: texture_2d<f32>;
@group(0) @binding(2) var<uniform> regions: array<vec4<u32>,2>;
@group(0) @binding(3) var<storage,read_write> colors: array<u32>;
@compute @workgroup_size(64) fn sample(@builtin(global_invocation_id) id: vec3<u32>){
  let n=id.x; if(n>=${2*points}u){return;}
  let eye=n/${points}u; let region=regions[eye]; let p=n%${points}u;
  let uv=(vec2<f32>(f32(p%${columns}u), f32(p/${columns}u))+.5)/vec2<f32>(${columns},${lines});
  let xy=vec2<i32>(region.xy+vec2<u32>(uv*vec2<f32>(region.zw)));
  var rgb:vec4<f32>; if(eye==0u){rgb=textureLoad(leftEye,xy,0);}else{rgb=textureLoad(rightEye,xy,0);}
  colors[n]=pack4x8unorm(vec4<f32>(rgb.rgb,1.0));
}`;
  const rows=[],groups=new WeakMap(),ids=new WeakMap(),original=runtime.frame;
  let seq=0,pipeline,setupError,disposed=false,detached=false,finishing,textureCount=0;
  const ready=device.createComputePipelineAsync({layout:device.createPipelineLayout({bindGroupLayouts:[layout]}),
    compute:{module:device.createShaderModule({code}),entryPoint:'sample'}})
    .then(value=>{pipeline=value;},error=>{setupError=String(error);});
  function detach(){if(!detached && runtime.frame===frame)runtime.frame=original;detached=true;}
  function dispose(){if(disposed)return;disposed=true;uniform.destroy();signatures.destroy();readback.destroy();}
  function capture(row) {
    const target=manager._xrRenderTarget,texData=target && backend.get(target.texture),texture=texData?.texture;
    if(!texture||!texData.externalTexture){row.status='no-external-projection';return;}
    if(!ids.has(texture))ids.set(texture,++textureCount);
    row.textureId=ids.get(texture);row.usage=texture.usage;row.format=texture.format;
    if(!(texture.usage&GPUTextureUsage.TEXTURE_BINDING)){row.status='texture-binding-unavailable';return;}
    if(texture.sampleCount!==1||!/^(rgba|bgra)8unorm(-srgb)?$/.test(texture.format)){row.status='unsupported-format';return;}
    const descriptors=texData.xrViewDescriptors,eyes=manager.getCamera().cameras;
    if(eyes.length!==2||descriptors?.length!==2){row.status='missing-stereo-descriptors';return;}
    const slices=descriptors.map(d=>d.baseArrayLayer??0);
    const regions=eyes.map(eye=>eye.viewport.toArray());
    if(regions.some(([x,y,w,h],i)=>x<0||y<0||w<1||h<1||x+w>texture.width||y+h>texture.height||slices[i]>=texture.depthOrArrayLayers)){row.status='invalid-viewport';return;}
    let group=groups.get(texture);
    const key=slices.join(':');
    if(group?.key!==key){
      const entries=slices.map((slice,binding)=>({binding,resource:texture.createView({dimension:'2d',baseArrayLayer:slice,arrayLayerCount:1})}));
      entries.push({binding:2,resource:{buffer:uniform,size:32}},{binding:3,resource:{buffer:signatures,size:rowBytes}});
      group={key,binding:device.createBindGroup({layout,entries})};groups.set(texture,group);
    }
    const slot=row.frame-1;
    device.queue.writeBuffer(uniform,slot*uniformStride,new Uint32Array(regions.flat()));
    const encoder=device.createCommandEncoder(),pass=encoder.beginComputePass();
    pass.setPipeline(pipeline);pass.setBindGroup(0,group.binding,[slot*uniformStride,slot*stride]);
    pass.dispatchWorkgroups(Math.ceil(2*points/64));pass.end();device.queue.submit([encoder.finish()]);
    row.status='submitted';
  }
  function frame(time,xrFrame) {
    const result=original.apply(this,arguments);
    if(!xrFrame||disposed||detached||!pipeline||seq>=frames)return result;
    const tracked=poseProbe.latest(),row={frame:++seq,timeMs:time,scene:runtime.active?.id,
      intervalMs:tracked?.intervalMs,poseStatus:tracked?.poseStatus,status:'missing-draw-pose'};
    rows.push(row);
    if(tracked?.timeMs===time && tracked.poseStatus==='sampled' && tracked.worldPose) {
      row.worldPose=tracked.worldPose;
      try{capture(row);}catch(error){row.status='capture-error';row.reason=String(error);}
    }
    if(seq===frames)detach();
    return result;
  }
  function hash(a) {
    let h=2166136261;
    for(const b of a)h=Math.imul(h^b,16777619);
    return (h>>>0).toString(16).padStart(8,'0');
  }
  function rms(a,b){
    let sum=0;
    for(let i=0;i<a.length;i+=4)for(let c=0;c<3;c++)sum+=(a[i+c]-b[i+c])**2;
    return Math.sqrt(sum/(3*points));
  }
  function poseGap(a,b) {
    const dot=a.quaternion.reduce((s,x,i)=>s+x*b.quaternion[i],0);
    return {angleDeg:Math.acos(Math.min(1,Math.abs(dot)))*360/Math.PI,distanceWorld:Math.hypot(...a.position.map((x,i)=>x-b.position[i]))};
  }
  async function collect(){
    await ready;
    try{
      const count=seq,submitted=rows.filter(r=>r.status==='submitted');
      let sampledRgb;
      if(submitted.length){
        const encoder=device.createCommandEncoder();encoder.copyBufferToBuffer(signatures,0,readback,0,count*stride);
        device.queue.submit([encoder.finish()]);await readback.mapAsync(GPUMapMode.READ,0,count*stride);
        const bytes=new Uint8Array(readback.getMappedRange(0,count*stride));
        const eyes=r=>[0,1].map(i=>bytes.subarray((r.frame-1)*stride+i*points*4,(r.frame-1)*stride+(i+1)*points*4));
        const distance=(a,b)=>eyes(a).map((data,i)=>rms(data,eyes(b)[i]));
        // Retain the sparse color samples for offline comparisons with any
        // pre-motion reference. Full-resolution images never leave the GPU.
        const rgb=new Uint8Array(submitted.length*2*points*3);
        let cursor=0;
        for(const row of submitted)for(const eye of eyes(row))for(let p=0;p<eye.length;p+=4){
          rgb[cursor++]=eye[p];rgb[cursor++]=eye[p+1];rgb[cursor++]=eye[p+2];
        }
        const pieces=[];
        for(let offset=0;offset<rgb.length;offset+=8192)pieces.push(String.fromCharCode(...rgb.subarray(offset,offset+8192)));
        sampledRgb=btoa(pieces.join(''));
        let first;
        for(let i=0;i<submitted.length;i++){
          const row=submitted[i],prev=submitted[i-1],next=submitted[i+1];
          // The first visible image of each contiguous scene is the reference.
          if(!first||first.scene!==row.scene)first=row;
          row.status='sampled';row.hashes=eyes(row).map(hash);
          row.firstImageFrame=first.frame;row.firstDelta=distance(row,first);
          row.firstPoseGap=poseGap(row.worldPose,first.worldPose);
          if(!prev||prev.scene!==row.scene||prev.frame+1!==row.frame)continue;
          row.previousDelta=distance(row,prev);
          if(!next||next.scene!==row.scene||next.frame!==row.frame+1)continue;
          row.nextDelta=distance(row,next);
          const neighbors=distance(prev,next),pose=poseGap(prev.worldPose,next.worldPose);
          row.neighborDelta=neighbors;
          const isolated=neighbors.every((v,eye)=>v<Math.min(row.previousDelta[eye],row.nextDelta[eye])*.6) &&
            row.previousDelta.every(v=>v>8)&&row.nextDelta.every(v=>v>8) &&
            pose.angleDeg<25 && pose.distanceWorld<.5;
          row.firstImageFlashCandidate=isolated && row.firstDelta.every(d=>d<3) &&
            (row.firstPoseGap.angleDeg>15||row.firstPoseGap.distanceWorld>.25);
          if(isolated){
            // The last view before movement may occur partway into the capture.
            // Search only isolated, visually large outliers to bound CPU cost.
            for(let j=i-2;j>=0;j--){
              const prior=submitted[j];
              if(prior.scene!==row.scene)break;
              const gap=poseGap(prior.worldPose,row.worldPose);
              if(gap.angleDeg<15 && gap.distanceWorld<.25)continue;
              const delta=distance(prior,row);
              if(delta.every(d=>d<3)){row.oldViewFlashCandidate={reference:prior.frame,delta,gap};break;}
            }
          }
        }
      }
      return {stage:'application-projection-before-compositor',columns,rowsPerEye:lines,requested:frames,
        sampled:submitted.length,setupError,rows,sampledRgb};
    }finally{dispose();}
  }
  runtime.frame=frame;
  return {ready,progress:()=>({seen:seq,requested:frames,prepared:!!pipeline,setupError,detached,lastStatus:rows.at(-1)?.status}),
    finish(){if(!finishing){if(disposed)throw Error('Burst canceled');detach();finishing=collect();}return finishing;},
    uninstall(){detach();if(!finishing)dispose();}};
}
