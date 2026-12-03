// Editor-only subprocess. A separate Dawn/PlayCanvas WebGPU device accelerates
// conversion when available; CPU fallback does not change the visitor backend.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {readFile,getInputFormat,processSource,createChunkDataPool,decimateSource,decimateSourceAdaptive,stackLods,selectLod,writeLodSource,writeSource,WorkerQueue,WebPCodec,logger} from '@playcanvas/splat-transform';
import {NodeFileSystem,NodeReadFileSystem} from './vendor/sogs-node-fs.ts';
import {sogsDevice,SogsGpuError} from './sogs-gpu-device.mjs';
import {reduceSogsLevel,cpuAdaptiveUnavailable,sogsTargetCount,planHeadsetOverview,planLevelReuse} from './sogs-reduction.mjs';

WebPCodec.wasmUrl=new URL('./webp.wasm',import.meta.url).href;
WorkerQueue.workerUrl=new URL('./worker.mjs',import.meta.url).href;
WorkerQueue.maxWorkers=2;
let lastProgress=0;
const T0=Date.now(),TIMING=!!process.env.SOGS_TIMING,stamp=()=>'[+'+((Date.now()-T0)/1000).toFixed(2)+'s] ';
const progress=text=>console.log(TIMING?stamp()+text:text);
logger.setRenderer({handle(event){if(TIMING&&event.kind!=='barTick')console.log(stamp()+'EVT '+event.kind+' '+(event.name||event.text||''));if(event.kind==='scopeStart'||event.kind==='barStart')progress(event.name);else if(event.kind==='barTick'&&Date.now()-lastProgress>150){lastProgress=Date.now();progress(`${event.name} ${event.current} / ${event.total}`);}else if(event.kind==='message'&&['warn','error'].includes(event.level))progress(event.text);}});
const readFs=new NodeReadFileSystem(),writeFs=new NodeFileSystem();
let pool,device;const held=new Set();
async function open(filename,maxSh){
 const sources=await readFile({filename,inputFormat:'ply',fileSystem:readFs});
 if(sources.length!==1)throw Error('Choose one Gaussian splat PLY.');
 let source=sources[0];held.add(source);
 pool??=createChunkDataPool({chunkSize:source.meta.chunkSize,maxPooledBytes:128*1024*1024});
 source=await processSource(source,[{kind:'filterNaN'},{kind:'filterBands',value:maxSh}],pool);held.add(source);
 if(!source.meta.numGaussians||!['position','geometric','color'].every(layer=>source.meta.availableLayers.has(layer)))throw Error('The PLY does not contain Gaussian splat data.');
 return source;
}
try{
 const config=JSON.parse(await fs.readFile(process.argv[2],'utf8'));
 if(config.mode==='probe'){
  device=sogsDevice({compute:config.compute||'auto',progress});const graphics=await device.prepare(),report={backend:device.backend,adapter:device.adapter,fallbackReason:device.fallbackReason,computeResult:null};
  if(graphics){const gpu=graphics.wgpu,buffer=gpu.createBuffer({size:4,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC}),readback=gpu.createBuffer({size:4,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});try{await device.run(async()=>{const module=gpu.createShaderModule({code:'@group(0) @binding(0) var<storage,read_write> value: array<u32>; @compute @workgroup_size(1) fn main() { value[0] = 12345u; }'}),pipeline=gpu.createComputePipeline({layout:'auto',compute:{module,entryPoint:'main'}}),encoder=gpu.createCommandEncoder(),pass=encoder.beginComputePass();pass.setPipeline(pipeline);pass.setBindGroup(0,gpu.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer}}]}));pass.dispatchWorkgroups(1);pass.end();encoder.copyBufferToBuffer(buffer,0,readback,0,4);gpu.queue.submit([encoder.finish()]);await readback.mapAsync(GPUMapMode.READ);report.computeResult=new Uint32Array(readback.getMappedRange())[0];readback.unmap();if(report.computeResult!==12345)throw new SogsGpuError('WebGPU conversion probe returned invalid data.');});}finally{buffer.destroy();readback.destroy();}}
  await fs.writeFile(config.output,JSON.stringify(report,null,2)+'\n');progress('Conversion device probe complete.');
 }else if(config.mode==='extract'){
  const sources=await readFile({filename:config.source,inputFormat:getInputFormat(config.source),fileSystem:readFs});
  if(sources.length!==1)throw Error('Choose one SOG scene.');const source=sources[0];held.add(source);pool=createChunkDataPool({chunkSize:source.meta.chunkSize,maxPooledBytes:128*1024*1024});
  progress('Extracting the original detail level in its original PLY coordinates…');
  await writeSource({filename:config.output,source:selectLod(source,0),pool,outputFormat:'ply',options:{}},writeFs);
 }else{
 const format=config.format??'streamed',single=format==='single';
 if(!['streamed','single'].includes(format)||!['auto','cpu','gpu'].includes(config.compute||'auto')||!Number.isInteger(config.maxSh)||config.maxSh<0||config.maxSh>3)throw Error('Invalid SOG conversion settings.');
 if(!single&&(!['adaptive','uniform'].includes(config.method)||!Array.isArray(config.ratios)||!config.ratios.length||config.ratios.length>7||config.ratios.some((n,i,a)=>!Number.isFinite(n)||n<=0||n>=1||(i&&n>=a[i-1]))||config.headsetOverview!==undefined&&typeof config.headsetOverview!=='boolean'))throw Error('Invalid SOG streaming settings.');
 const source=await open(config.source,config.maxSh),count=source.meta.numGaussians;
 progress(`Source: ${count.toLocaleString('en-US')} Gaussians; SH ${source.meta.shBands}`);
 device=sogsDevice({compute:config.compute||'auto',progress});const graphics=await device.prepare(),createDevice=graphics?device.createDevice:undefined;
 const report={version:1,format,converter:'PlayCanvas splat-transform 3.10.3',sourceCount:count,requested:{compute:config.requestedCompute||config.compute||'auto',...(!single&&{method:config.method}),maxSh:config.maxSh},effective:{compute:device.backend,maxSh:source.meta.shBands},adapter:device.adapter,fallbacks:[],levels:[{level:0,count,method:'original'}]};
 if(config.gpuFallbackReason)report.fallbacks.push({stage:'gpu-attempt',from:'webgpu',to:'cpu',reason:config.gpuFallbackReason});
 if(device.fallbackReason&&config.compute!=='cpu')report.fallbacks.push({stage:'initialization',from:'webgpu',to:'cpu',reason:device.fallbackReason});
 let effectiveMethod=config.method;
 if(single){
  progress('Compressing the single SOG archive…');
  await device.run(()=>writeSource({filename:config.output,source,pool,outputFormat:'sog-bundle',options:{iterations:config.iterations},createDevice},writeFs));
 }else{
  const paths=[config.source],seen=new Set([count]);
  const targets=config.ratios.map(ratio=>sogsTargetCount(count,ratio));
  const overview=config.headsetOverview&&planHeadsetOverview(targets);
  if(overview){
   report.headsetOverview=overview;
   if(overview.status==='added')targets.push(...overview.counts);
   else progress(overview.reason==='level-limit'?'Keeping the existing overview because all detail levels are in use.':'Keeping the existing overview because it is already small enough.');
  }
  const memoryBudgetBytes=Math.min(4*1024**3,Math.floor(os.totalmem()*.4));
  const reuse=new Map(),levelDirectory=path.dirname(config.output);
  if(effectiveMethod==='adaptive'){
   const mainTargets=[],unique=new Set([count]);for(const target of targets.slice(0,config.ratios.length))if(!unique.has(target)){unique.add(target);mainTargets.push(target);}
   const planned=planLevelReuse(count,mainTargets),levelFile=target=>path.join(levelDirectory,`level-${targets.indexOf(target)+1}.ply`);
   if(planned){
    const keep=new Map();
    for(const [target,step] of planned.plan)if(step.via==='generation')keep.set(step.generation,levelFile(target));
    for(const step of planned.plan.values())if(step.via==='ancestor'&&!keep.has(step.generation))keep.set(step.generation,path.join(levelDirectory,`halving-${step.generation}.tmp.ply`));
    const temporary=[...keep.values()].filter(file=>!/level-\d+\.ply$/.test(file));
    const options={memoryBudgetBytes,createDevice,spill:{writeFs,readFs,scratchDir:levelDirectory,remove:file=>fs.unlink(file)}};
    try{
     progress(`Building detail level ${targets.indexOf(planned.deepest)+1}: ${planned.deepest.toLocaleString('en-US')} Gaussians`);
     const onGeneration=async({generation,source:kept})=>{const file=keep.get(generation);if(!file)return;if(kept.meta.numGaussians!==planned.chain[generation-1])throw Error('Unexpected halving generation size.');progress(`Keeping halving generation ${generation}: ${kept.meta.numGaussians.toLocaleString('en-US')} Gaussians`);await writeSource({filename:file,source:kept,pool,outputFormat:'ply',options:{}},writeFs);};
     const deep=await device.run(async()=>decimateSourceAdaptive(await open(config.source,config.maxSh),pool,{...options,targetCount:planned.deepest,onGeneration}));held.add(deep);
     if(deep.meta.numGaussians!==planned.deepest)throw Error('The converter did not reach the requested detail count.');
     await device.run(()=>writeSource({filename:levelFile(planned.deepest),source:deep,pool,outputFormat:'ply',options:{}},writeFs));await deep.close();held.delete(deep);pool.trim(0);
     reuse.set(targets.indexOf(planned.deepest),{filename:levelFile(planned.deepest),count:planned.deepest});
     for(const [target,step] of planned.plan){
      if(step.via!=='generation'){
       progress(`Building detail level ${targets.indexOf(target)+1}: ${target.toLocaleString('en-US')} Gaussians`);
       const from=step.via==='ancestor'?keep.get(step.generation):config.source,reduced=await device.run(async()=>decimateSourceAdaptive(await open(from,config.maxSh),pool,{...options,targetCount:target,firstGeneration:step.via==='ancestor'?step.generation+1:1}));held.add(reduced);
       if(reduced.meta.numGaussians!==target)throw Error('The converter did not reach the requested detail count.');
       await device.run(()=>writeSource({filename:levelFile(target),source:reduced,pool,outputFormat:'ply',options:{}},writeFs));await reduced.close();held.delete(reduced);pool.trim(0);
      }
      reuse.set(targets.indexOf(target),{filename:levelFile(target),count:target});
     }
    }catch(error){
     reuse.clear();
     if(!cpuAdaptiveUnavailable(error))throw error;
     if(device.backend==='webgpu')throw new SogsGpuError(error.message);
    }finally{await Promise.all(temporary.map(file=>fs.unlink(file).catch(()=>{})));}
   }
  }
  for(const [index,targetCount] of targets.entries()){
   if(seen.has(targetCount))continue;seen.add(targetCount);
    const reused=reuse.get(index);if(reused){report.levels.push({level:paths.length,count:reused.count,method:effectiveMethod});paths.push(reused.filename);continue;}
   const isOverview=index>=config.ratios.length;
   const input=isOverview?paths.at(-1):config.source;
   progress(`Building ${isOverview?'headset overview':'detail level '+(index+1)}: ${targetCount.toLocaleString('en-US')} Gaussians`);
   let reduction;
   try{reduction=await reduceSogsLevel({method:effectiveMethod,open:()=>open(input,config.maxSh),adaptive:decimateSourceAdaptive,uniform:decimateSource,pool,device,progress,options:{targetCount,memoryBudgetBytes,createDevice,spill:{writeFs,readFs,scratchDir:path.dirname(config.output),remove:file=>fs.unlink(file)}}});}
   catch(error){if(device.backend==='webgpu'&&cpuAdaptiveUnavailable(error))throw new SogsGpuError(error.message);throw error;}
   const reduced=reduction.source;effectiveMethod=reduction.method;held.add(reduced);
   if(reduction.fallback)report.fallbacks.push({stage:'detail-'+(index+1),from:'adaptive',to:'uniform',reason:reduction.fallback});
   if(reduced.meta.numGaussians!==targetCount)throw Error('The converter did not reach the requested detail count.');
   report.levels.push({level:paths.length,count:reduced.meta.numGaussians,method:effectiveMethod});
   const filename=path.join(path.dirname(config.output),`level-${index+1}.ply`);
   await device.run(()=>writeSource({filename,source:reduced,pool,outputFormat:'ply',options:{}},writeFs));await reduced.close();held.delete(reduced);paths.push(filename);pool.trim(0);
  }
  const levels=[];for(const filename of paths)levels.push(await open(filename,config.maxSh));
  progress('Compressing and partitioning the streaming SOG scene…');
  await device.run(()=>writeLodSource({filename:config.output,mainSource:stackLods(levels),envSource:null,iterations:config.iterations,chunkCount:config.chunkCount,chunkExtent:config.chunkExtent,chunkMin:8,createDevice},writeFs));
 }
 device.assertHealthy();
 await fs.writeFile(path.join(path.dirname(config.output),'conversion-report.json'),JSON.stringify(report,null,2)+'\n');
 const backend=device.backend==='webgpu'?'WebGPU':'CPU';
 progress(single?`Single-file SOG conversion complete · ${backend}.`:`Streamed SOG conversion complete · ${backend} ${effectiveMethod} reduction.`);
 }
}catch(error){console.error(error?.stack||String(error));process.exitCode=error instanceof SogsGpuError?42:1;}
finally{for(const source of [...held].reverse())await Promise.resolve(source.close()).catch(()=>{});pool?.destroy();await WorkerQueue.destroy();device?.dispose();}
