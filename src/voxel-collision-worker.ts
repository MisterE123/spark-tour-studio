// Generates a scene's voxel collision off the main thread.
//
// The scene's finest level is read with PlayCanvas splat-transform, the
// Gaussians inside the authored area are moved into the tour's world frame,
// and splat-transform's GPU voxel pipeline turns them into a sparse voxel
// octree (SuperSplat voxel format 1.1). The pipeline needs a WebGPU device;
// Chromium offers WebGPU in dedicated workers, and the PlayCanvas device runs
// on an OffscreenCanvas here.
//
// Messages in:  {type:'generate',request:VoxelCollisionRequest}
//               {type:'estimate',request:VoxelBoundsRequest}
// Messages out: {type:'progress',phase,completed?,total?}
//               {type:'complete',stats:VoxelCollisionStats,files:{json,bin}}
//               {type:'bounds',bounds:CollisionVolume}
//               {type:'error',message}
// A job is cancelled by terminating the worker.
import {Column,DataTable,MemoryFileSystem,UrlReadFileSystem,WebPCodec,createChunkDataPool,getInputFormat,logger,readFile,selectLod,writeVoxel} from '@playcanvas/splat-transform';
import type {ChunkSource} from '@playcanvas/splat-transform';
import {WebgpuGraphicsDevice} from 'playcanvas';
import webpWasm from '@playcanvas/splat-transform/lib/webp.wasm?url';
import {CollisionAuthoringSchema,compileSelection} from '../shared/collision-selection.mjs';
import {splatFormat} from '../shared/splat-format.mjs';
import {VOXEL_BIN_NAME,VOXEL_JSON_NAME,validateVoxelMetadata} from '../shared/voxel-collision-files.mjs';
import {GAUSSIAN_COLUMNS,SceneBoundsSampler,SelectedGaussians,VOXEL_FILL_RADIUS,appendWorldRows,finestLodLeaves,groundSeed,headroomRow,insideLeafBound,logProgress,resolveVoxelSize,selectLeafRows,selectionVolumes,selectionWorldBounds,voxelStudioBlock,worldFrame} from '../shared/voxel-generation.mjs';
import type {CollisionAuthoring,CollisionVolume,Transform,Vec3} from './model';

export interface VoxelCapsule {height:number;radius:number}
/** `seed` is a world position in open space where a visitor can stand; without one the worker picks a point above the ground. */
export interface VoxelCollisionRequest {url:string;transform:Transform;authoring:CollisionAuthoring;seed?:Vec3|null;capsule:VoxelCapsule}
export interface VoxelBoundsRequest {url:string;transform:Transform;authoring:CollisionAuthoring}
export interface VoxelCollisionStats {
 /** Gaussians at the scene's finest level, and how many of them were read and kept. */
 total:number;read:number;selected:number;
 voxelSize:number;automatic:boolean;sceneType:'open'|'room';
 /** Grid size in voxels, X Y Z. */
 grid:[number,number,number];
 /** The starting point of the walkable-space search, and whether the caller supplied it. */
 seed:Vec3;seedProvided:boolean;
 jsonBytes:number;binBytes:number;
 seconds:{read:number;voxel:number;total:number};
 warnings:string[];
}
export interface VoxelCollisionFiles {json:Uint8Array;bin:Uint8Array}

const scope=self as unknown as {postMessage(message:unknown,transfer?:Transferable[]):void;location:{href:string};onmessage:((event:MessageEvent)=>void)|null};
// The bundler emits webp.wasm beside this worker; splat-transform cannot find it on its own once bundled.
WebPCodec.wasmUrl=new URL(webpWasm,scope.location.href).href;
// splat-transform probes each file with Range: bytes=0-0 and then reads it whole. Chromium's HTTP cache joins the two, so a compressed JSON file from the Studio server (it gzips text bodies over 1 kB) arrived as one raw byte plus gzip data and failed to parse. Collision reads bypass the cache.
const networkFetch=self.fetch.bind(self);
self.fetch=((input:RequestInfo|URL,init?:RequestInit)=>networkFetch(input,{...init,cache:'no-store'})) as typeof fetch;

let lastProgress=0,lastPhase='';
function progress(phase:string,completed?:number,total?:number){
 // Bars tick thousands of times; a new phase is always shown, ticks of the same one at most 20 times a second.
 const now=performance.now(),done=total!==undefined&&completed===total;
 if(phase===lastPhase&&!done&&now-lastProgress<50)return;
 lastPhase=phase;lastProgress=now;scope.postMessage({type:'progress',phase,completed,total});
}

async function openScene(url:string){
 if(splatFormat(url)==='rad')throw Error('Collision is generated from SOG scenes. Convert this scene to SOG first.');
 const parsed=new URL(url),leaf=parsed.pathname.slice(parsed.pathname.lastIndexOf('/')+1);
 if(!leaf)throw Error('The scene URL has no file name.');
 const inputFormat=getInputFormat(leaf),fileSystem=new UrlReadFileSystem(new URL('./',parsed).href);
 // Only level 0 is opened, so the coarser levels' files are never requested.
 const [source]=await readFile({filename:leaf+parsed.search,inputFormat,options:{lodSelect:[0]},fileSystem});
 const finest=source.meta.numLods>1?selectLod(source,0):source;
 if(!finest.meta.availableLayers.has('position')||!finest.meta.availableLayers.has('geometric'))throw Error('The scene has no Gaussian positions and shapes.');
 return {source,finest,streamed:inputFormat==='lod'};
}

type Visit=(position:Float32Array,geometric:Float32Array,count:number)=>void;
type RowRange={start:number;count:number};
/**
 * Reads positions and shapes of level 0 in batches of at most one source
 * chunk, either every row or only the given ranges. Colours and spherical
 * harmonics are never decoded. `visit` sees each batch once; its arrays are
 * reused for the next batch.
 */
async function readRows(finest:ChunkSource,ranges:RowRange[]|null,phase:string,visit:Visit){
 const {meta}=finest,size=meta.chunkSize,pool=createChunkDataPool({chunkSize:size});
 const total=ranges?ranges.reduce((sum,range)=>sum+range.count,0):meta.numGaussians;let done=0;
 const batch=async(count:number,request:Record<string,unknown>)=>{
  const position=pool.acquire('position',meta.layouts.position!,count),geometric=pool.acquire('geometric',meta.layouts.geometric!,count);
  try{await finest.read({...request,position,geometric} as Parameters<ChunkSource['read']>[0]);visit(new Float32Array(position.data,0,count*3),new Float32Array(geometric.data,0,count*8),count);}
  finally{position.release();geometric.release();}
  done+=count;progress(phase,done,total);
 };
 progress(phase,0,total);
 try{
  if(!ranges){for(let chunk=0;chunk*size<total;chunk++)await batch(Math.min(size,total-chunk*size),{chunkIndex:chunk});return;}
  // A gather read decodes only the SOG files the listed rows live in.
  const indices=new Uint32Array(Math.min(size,Math.max(1,total)));let filled=0;
  for(const range of ranges)for(let row=range.start,end=range.start+range.count;row<end;){
   const take=Math.min(end-row,indices.length-filled);
   for(let index=0;index<take;index++)indices[filled+index]=row+index;
   filled+=take;row+=take;
   if(filled===indices.length){await batch(filled,{indices,indexOffset:0,count:filled});filled=0;}
  }
  if(filled)await batch(filled,{indices,indexOffset:0,count:filled});
 }finally{pool.destroy();}
}

class LeafBoundsMismatch extends Error {}
/**
 * The rows of a streamed scene that can hold selected Gaussians, from the
 * bounds in its lod-meta.json, or null to read everything. The tree is
 * fetched separately because splat-transform does not expose it.
 */
async function leafPlan(url:string,finest:ChunkSource,volumes:CollisionVolume[]){
 try{
  const response=await fetch(url);if(!response.ok)return null;
  const index=finestLodLeaves(await response.json());
  // The tree must account for exactly the rows splat-transform will serve.
  if(!index||index.total!==finest.meta.numGaussians)return null;
  const plan=selectLeafRows(index,volumes);
  // Listing rows costs a little per row; when it would skip under a tenth of the scene, reading every chunk in order is as fast.
  return plan.rows<=index.total*.9?plan:null;
 }catch{return null;}
}

async function selectGaussians(request:VoxelCollisionRequest,volumes:CollisionVolume[]){
 progress('Opening the scene…');
 const {source,finest,streamed}=await openScene(request.url);
 try{
  const selected=compileSelection(volumes),frame=worldFrame(request.transform),total=finest.meta.numGaussians;
  const plan=streamed?await leafPlan(request.url,finest,volumes):null;
  if(plan){
   // Check three Gaussians of every kept leaf against that leaf's box. Positions in
   // the kept-row sequence, ascending, so one cursor walks them as batches arrive.
   const checks:{at:number;leaf:number}[]=[];let offset=0;
   plan.leaves.forEach((leaf:RowRange,index:number)=>{for(const row of new Set([0,leaf.count>>1,leaf.count-1]))checks.push({at:offset+row,leaf:index});offset+=leaf.count;});
   checks.sort((a,b)=>a.at-b.at);
   const rows=new SelectedGaussians();let seen=0,cursor=0;
   try{
    await readRows(finest,plan.ranges,'Reading the collision area…',(position,geometric,count)=>{
     for(;cursor<checks.length&&checks[cursor].at<seen+count;cursor++){const at=(checks[cursor].at-seen)*3;if(!insideLeafBound(plan.leaves[checks[cursor].leaf].bound,position[at],position[at+1],position[at+2]))throw new LeafBoundsMismatch();}
     appendWorldRows(frame,selected,position,geometric,count,rows);seen+=count;
    });
    return {rows,total,read:plan.rows};
   }catch(error){if(!(error instanceof LeafBoundsMismatch))throw error;}
  }
  const rows=new SelectedGaussians();
  await readRows(finest,null,'Reading the scene…',(position,geometric,count)=>{appendWorldRows(frame,selected,position,geometric,count,rows);});
  return {rows,total,read:total};
 }finally{await source.close();}
}

/**
 * A PlayCanvas WebGPU device on an OffscreenCanvas. WebGPU reports running
 * out of memory and other failures asynchronously and keeps going with empty
 * buffers, which would write a wrong octree without any error; `fail` turns
 * those reports into a failed job.
 */
async function createDevice(fail:(message:string)=>void){
 if(!(navigator as unknown as {gpu?:unknown}).gpu)throw Error('Collision generation needs WebGPU, which this computer or browser does not provide.');
 const device=new WebgpuGraphicsDevice(new OffscreenCanvas(64,64) as unknown as HTMLCanvasElement,{antialias:false,depth:false,stencil:false});
 await device.createDevice();
 const gpu=(device as unknown as {wgpu?:{addEventListener?:(type:string,listener:(event:{error?:{message?:string;constructor?:{name?:string}}})=>void)=>void;lost?:Promise<{reason?:string;message?:string}>}}).wgpu;
 gpu?.addEventListener?.('uncapturederror',event=>fail(event.error?.constructor?.name==='GPUOutOfMemoryError'?'The graphics card ran out of memory. Choose a coarser detail or a smaller area.':'The graphics card reported an error: '+(event.error?.message||'unknown')));
 void gpu?.lost?.then(info=>{if(info?.reason!=='destroyed')fail('The graphics device was lost'+(info?.message?': '+info.message:'.'));});
 return device;
}

// splat-transform reports these as plain log lines and carries on. Each means the result is not what the author asked for.
const NOTICES:[RegExp,string][]=[
 [/skipping carve/i,'There is no room to stand at the starting point, so walkable space was not separated from everything else. Check that the walking start is inside the collision area with standing height above it.'],
 [/skipping exterior fill/i,'The room is not closed: open space inside it reaches the outside of the area. Use Open (outdoor), or enlarge the area to include the walls, floor and ceiling.']
];

export async function generateVoxelCollision(request:VoxelCollisionRequest,fail:(message:string)=>void):Promise<{stats:VoxelCollisionStats;files:VoxelCollisionFiles}>{
 const started=performance.now(),authoring=CollisionAuthoringSchema.parse(request.authoring) as CollisionAuthoring,volumes=selectionVolumes(authoring) as CollisionVolume[],options=authoring.options;
 // Resolved before reading: an area too large for any grid fails in a moment, not after the whole scene has been read.
 const area=selectionWorldBounds(volumes,request.transform),{voxelSize,automatic}=resolveVoxelSize(options,area);
 const {rows,total,read}=await selectGaussians(request,volumes),selected=rows.count;
 if(!selected)throw Error('No Gaussians lie inside the collision area.');
 progress('Preparing '+selected.toLocaleString('en-US')+' Gaussians…');
 // An open scene has no ceiling to give the grid its height; see headroomRow. A room is enclosed by its own Gaussians.
 if(options.sceneType==='open')rows.push(...(headroomRow(area) as Parameters<SelectedGaussians['push']>));
 const columns=rows.columns() as Record<string,Float32Array>;
 const seed=(request.seed||groundSeed(columns.x,columns.y,columns.z,selected,volumes,request.transform,request.capsule)) as Vec3|null;
 if(!seed)throw Error('No starting point for walkable space could be found. Add a viewpoint inside the collision area.');
 const readSeconds=(performance.now()-started)/1000;

 const events=logProgress(),notices:string[]=[];
 logger.setRenderer({handle(event:any){
  const update=events(event);if(update)progress(update.phase,update.completed,update.total);
  if(event?.kind==='message')for(const [pattern,text] of NOTICES)if(pattern.test(String(event.text))&&!notices.includes(text))notices.push(text);
 }});
 const memory=new MemoryFileSystem(),device=createDevice(fail);
 try{
  await writeVoxel({
   filename:VOXEL_JSON_NAME,
   // The columns are already in the world frame, so the table's own transform stays the identity.
   dataTable:new DataTable(GAUSSIAN_COLUMNS.map((name:string)=>new Column(name,columns[name]))),
   voxelResolution:voxelSize,opacityCutoff:options.opacityCutoff,createDevice:()=>device,
   navSeed:{x:seed[0],y:seed[1],z:seed[2]},navCapsule:{height:request.capsule.height,radius:request.capsule.radius},
   ...(options.sceneType==='room'?{navExteriorRadius:VOXEL_FILL_RADIUS}:{floorFill:true,floorFillDilation:VOXEL_FILL_RADIUS})
  },memory);
 }finally{
  // Leave no open scopes behind in the shared logger, then release the device.
  logger.unwindAll();void device.then(created=>created.destroy(),()=>{});
 }
 const jsonBytes=memory.results.get(VOXEL_JSON_NAME),bin=memory.results.get(VOXEL_BIN_NAME);
 if(!jsonBytes||!bin)throw Error('The voxel pipeline produced no files.');
 const metadata=JSON.parse(new TextDecoder().decode(jsonBytes));
 if(!metadata.nodeCount||events.warnings.some((text:string)=>/no navigable cells remain/i.test(text)))throw Error('No walkable space was found inside the collision area. Check the area and the walking start.');
 metadata.studio=voxelStudioBlock({transform:request.transform,scope:authoring.scope||'selected',volumes,options,seed,capsule:request.capsule});
 validateVoxelMetadata(metadata,bin.byteLength);
 const json=new TextEncoder().encode(JSON.stringify(metadata,null,2)),seconds=(performance.now()-started)/1000;
 const grid=[0,1,2].map(axis=>Math.round((metadata.gridBounds.max[axis]-metadata.gridBounds.min[axis])/metadata.voxelResolution)) as [number,number,number];
 // Lines splat-transform logged as warnings and that have no wording of ours are passed on as they are.
 const other=events.warnings.filter((text:string)=>!NOTICES.some(([pattern])=>pattern.test(text)));
 return {stats:{total,read,selected,voxelSize,automatic,sceneType:options.sceneType,grid,seed,seedProvided:!!request.seed,jsonBytes:json.byteLength,binBytes:bin.byteLength,seconds:{read:readSeconds,voxel:seconds-readSeconds,total:seconds},warnings:[...notices,...other]},files:{json,bin}};
}

/** Suggests the box for "Entire scene" from the opaque Gaussians of level 0, in scene-local coordinates. */
export async function estimateSceneBounds(request:VoxelBoundsRequest):Promise<CollisionVolume>{
 const authoring=CollisionAuthoringSchema.parse(request.authoring) as CollisionAuthoring,cutoff=authoring.options.opacityCutoff;
 // A quarter of a tour metre of margin, expressed in the scene's own units.
 const sampler=new SceneBoundsSampler({padding:.25/request.transform.scale});
 progress('Opening the scene…');
 const {source,finest}=await openScene(request.url);
 try{
  await readRows(finest,null,'Estimating scene bounds…',(position,geometric,count)=>{
   // Gaussians too faint to make a voxel solid on their own are mostly haze far from the surfaces.
   for(let row=0;row<count;row++)if(geometric[row*8+7]>=cutoff)sampler.add(position[row*3],position[row*3+1],position[row*3+2]);
  });
 }finally{await source.close();}
 return sampler.finish() as CollisionVolume;
}

scope.onmessage=async event=>{
 let failed=false;
 const fail=(message:string)=>{if(failed)return;failed=true;scope.postMessage({type:'error',message});};
 try{
  const data=event.data;
  if(data?.type==='estimate'){const bounds=await estimateSceneBounds(data.request);if(!failed)scope.postMessage({type:'bounds',bounds});}
  else if(data?.type==='generate'){const result=await generateVoxelCollision(data.request,fail);if(!failed)scope.postMessage({type:'complete',...result},[result.files.json.buffer,result.files.bin.buffer]);}
  else throw Error('Invalid voxel collision worker action.');
 }catch(error){fail(error instanceof Error?error.message:String(error));}
};
