import {Vector2,type DataArrayTexture} from 'three';
import type {SplatAssetGroup,SplatBackend} from '../backend';
import type {SplatRenderer,GpuArrays,AnySplatObject} from './vendor/radix.module.js';
import {projectionShader} from './sog/gpu-visibility-shader';

type Native={isWebGPUBackend?:boolean;device?:GPUDevice;get(texture:DataArrayTexture):{texture?:GPUTexture}};
const pipelines=new WeakMap<GPUDevice,GPUComputePipeline>();

/** Projected depth along the camera axis. null means empty, undefined means
 * unsupported. Only issue a read on a committed click, never on hover. */
export async function measureDepth(backend:SplatBackend,asset:SplatAssetGroup,ndc:Vector2):Promise<number|null|undefined>{
 const renderer=backend.renderer,native=renderer.backend as unknown as Native,device=native.device;
 const node=backend.node as SplatRenderer;
 if(!native.isWebGPUBackend||!device||node.method!=='ewa'||node.sortMode!=='gpu')return;
 const projected=(node as unknown as {projected?:{eyes:number;arrays:GpuArrays}}).projected;
 const channel=projected?.arrays.bundles.projected?.channels.w0;
 const collection=node.view?.collection??node.collection;
 if(projected?.eyes!==1||channel?.format!=='uint32x4'||projected.arrays.count!==collection.count)return;
 const tex=native.get(channel.texture).texture;
 if(!tex||tex.format!=='rgba32uint'||!(tex.usage&GPUTextureUsage.TEXTURE_BINDING))return;
 // Background and object splats can share the renderer. Only the contiguous
 // run of the foreground asset's leaf objects is eligible.
 const objects=(asset as SplatAssetGroup & {foregroundObjects?:()=>AnySplatObject[]}).foregroundObjects?.();
 if(!objects?.length)return;
 const start=collection.objects.findIndex(entry=>entry.object===objects[0]);
 if(start<0||!objects.every((object,i)=>collection.objects[start+i]?.object===object))return;
 const first=collection.objects[start].offset,count=objects.reduce((n,o)=>n+o.count,0);
 if(!count)return null;
 const {maxStdDev,minAlpha,falloff}=node.settingsOf(node.view).params;
 const size=renderer.getDrawingBufferSize(new Vector2());
 const words=new Uint32Array(16),floats=new Float32Array(words.buffer);
 words.set([1,1,first+count,1]);
 floats.set([size.x,size.y,maxStdDev,minAlpha,falloff],4);
 words.set([326,1,first],9);
 floats.set([(ndc.x+1)/2,(ndc.y+1)/2],12);

 const buffers:GPUBuffer[]=[];
 const buffer=(size:number,usage:number)=>{
  const b=device.createBuffer({size,usage});buffers.push(b);return b;
 };
 let scope=true;
 device.pushErrorScope('validation');
 try{
  let pipeline=pipelines.get(device);
  if(!pipeline){
   const module=device.createShaderModule({label:'Scene surface',code:projectionShader(true)});
   pipeline=device.createComputePipeline({layout:'auto',compute:{module,entryPoint:'accumulate'}});
   pipelines.set(device,pipeline);
  }
  const params=buffer(64,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST);
  const bands=buffer(1024*16,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC);
  const read=buffer(bands.size,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ);
  const view=tex.createView({dimension:'2d-array'});
  const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[
   {binding:0,resource:{buffer:params}},{binding:1,resource:view},{binding:2,resource:view},{binding:3,resource:{buffer:bands}},
  ]});
  device.queue.writeBuffer(params,0,words);
  const encoder=device.createCommandEncoder(),pass=encoder.beginComputePass();
  pass.setPipeline(pipeline);pass.setBindGroup(0,group);
  pass.dispatchWorkgroups(Math.min(1024,Math.ceil(count/64)),Math.ceil(count/65536));
  pass.end();
  encoder.copyBufferToBuffer(bands,0,read,0,bands.size);
  device.queue.submit([encoder.finish()]);
  scope=false;
  const failure=await device.popErrorScope();
  if(failure){console.warn('Surface depth unavailable',failure.message);pipelines.delete(device);return;}
  await read.mapAsync(GPUMapMode.READ);
  const bins=new Uint32Array(read.getMappedRange());
  // Same 72% opacity threshold as the visibility pass, at finer depth resolution.
  for(let i=0,sum=0;i<bins.length;i+=4){
   sum+=bins[i];
   if(sum>=326){
    const depth=0xfffff-(bins[i+3]&0xfffff);
    return new Float32Array(new Uint32Array([(113<<23)+(depth<<8)]).buffer)[0];
   }
  }
  return null;
 }catch{return undefined;}
 finally{
  if(scope)void device.popErrorScope().catch(()=>{});
  for(const b of buffers)b.destroy();
 }
}
