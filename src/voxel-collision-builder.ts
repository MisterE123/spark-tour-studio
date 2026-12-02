import type {VoxelBoundsRequest,VoxelCollisionFiles,VoxelCollisionRequest,VoxelCollisionStats} from './voxel-collision-worker';
import type {CollisionVolume} from './model';
export interface CollisionProgress {phase:string;completed?:number;total?:number}
export interface VoxelCollisionResult {stats:VoxelCollisionStats;files:VoxelCollisionFiles}
type Job<T>={promise:Promise<T>;cancel():void};
// One worker per job. Cancelling terminates it: that is the only way to stop
// the GPU pipeline mid-step, and it releases the scene data and the device.
function run<T>(name:string,message:unknown,settle:(data:any)=>T|undefined,failure:string,cancelled:string,onProgress:(progress:CollisionProgress)=>void):Job<T>{
 const worker=new Worker(new URL('./voxel-collision-worker.ts',import.meta.url),{type:'module',name});let settled=false,rejectJob:(error:Error)=>void;
 const promise=new Promise<T>((resolve,reject)=>{
  rejectJob=reject;
  worker.onmessage=({data})=>{
   if(settled)return;
   if(data.type==='progress'){onProgress({phase:data.phase,completed:data.completed,total:data.total});return;}
   settled=true;worker.terminate();
   const result=data.type==='error'?undefined:settle(data);
   if(result!==undefined)resolve(result);else reject(Error(data.message||failure));
  };
  worker.onerror=event=>{if(settled)return;settled=true;worker.terminate();reject(Error(event.message||failure));};
  worker.postMessage(message);
 });
 return {promise,cancel(){if(settled)return;settled=true;worker.terminate();rejectJob(Object.assign(Error(cancelled),{name:'AbortError'}));}};
}
/** Generates `scene.voxel.json` and `scene.voxel.bin` for one scene in a dedicated worker. */
export function buildVoxelCollision(request:VoxelCollisionRequest,onProgress:(progress:CollisionProgress)=>void){
 return run<VoxelCollisionResult>('tour-voxel-collision',{type:'generate',request},data=>data.type==='complete'?{stats:data.stats,files:data.files}:undefined,'Collision generation failed.','Collision generation cancelled.',onProgress);
}
/** Suggests the box for "Entire scene" coverage in a dedicated worker. */
export function estimateSceneBounds(request:VoxelBoundsRequest,onProgress:(progress:CollisionProgress)=>void){
 return run<CollisionVolume>('tour-collision-bounds',{type:'estimate',request},data=>data.type==='bounds'?data.bounds:undefined,'Scene bounds estimation failed.','Scene bounds estimation cancelled.',onProgress);
}
