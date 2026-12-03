import type {CollisionAuthoring,CollisionVolume,EditorBridge,Hosting,TourScene,Project,Vec3} from './model';
import {CollisionAuthoringSchema} from '../shared/collision-selection.mjs';
import {sceneUrl} from '../shared/project.mjs';
import {selectionVolumes,viewpointSeed,voxelCapsule,voxelSummary} from '../shared/voxel-generation.mjs';
import {buildVoxelCollision,estimateSceneBounds,type CollisionProgress} from './voxel-collision-builder';

type Context={navigation?:Project['navigation'];root:string;scene:TourScene;hosting:Hosting;base:string};
type Environment={context:(id:string)=>Context|undefined;complete:(id:string,ref:string)=>Promise<void>;bounds:(id:string,bounds:CollisionVolume)=>void;status:(text:string)=>void};
export interface CollisionJobState {working:boolean;cancelling:boolean;cancellable:boolean;sceneId:string;sceneName:string;kind:'generate'|'estimate';progress:CollisionProgress|null;result:string;warnings:string[];seconds:number|null;revision:number}
type Running={cancelled:boolean;worker?:{cancel():void};pending:Set<Promise<unknown>>};
const cancelled=()=>Object.assign(Error('Collision generation cancelled.'),{name:'AbortError'});
const authoringOf=(scene:TourScene)=>CollisionAuthoringSchema.parse(scene.collisionAuthoring||{}) as CollisionAuthoring;
// The walkable-space search starts at the walking start when it lies in the
// area; otherwise the worker picks a point above the ground itself.
const seedOf=(context:Context,authoring:CollisionAuthoring):Vec3|null=>{try{return viewpointSeed(context.scene,selectionVolumes(authoring),voxelCapsule(context,context.scene))?.seed as Vec3|undefined??null;}catch{return null;}};
// Everything the generated files depend on. A change to any of it while a job
// runs makes its result stale, and a stale result is never applied.
const signature=(context:Context)=>{const authoring=authoringOf(context.scene);return JSON.stringify([context.root,context.scene.id,sceneUrl(context.scene,context.hosting,context.base),context.scene.transform,voxelCapsule(context,context.scene),seedOf(context,authoring),authoring]);};

// Owned by the editor, rather than an inspector panel that can be closed or replaced.
export class CollisionJob {
 private environment?:Environment;private running?:Running;private listeners=new Set<()=>void>();
 private state:CollisionJobState={working:false,cancelling:false,cancellable:false,sceneId:'',sceneName:'',kind:'generate',progress:null,result:'',warnings:[],seconds:null,revision:0};
 configure(environment:Environment){this.environment=environment;}
 getSnapshot=()=>this.state;
 subscribe=(listener:()=>void)=>{this.listeners.add(listener);return()=>{this.listeners.delete(listener);};};
 private update(patch:Partial<CollisionJobState>){this.state={...this.state,...patch,revision:this.state.revision+1};for(const listener of this.listeners)listener();}
 private status(text:string){this.environment?.status(text);}
 cancel=()=>{const running=this.running;if(!running||!this.state.cancellable||running.cancelled)return;running.cancelled=true;this.update({cancelling:true,cancellable:false,progress:{phase:'Cancelling collision generation…'}});this.status('Cancelling collision generation…');running.worker?.cancel();};
 dispose(){this.cancel();this.listeners.clear();}
 start=(sceneId:string,kind:'generate'|'estimate'='generate')=>{
  if(this.running)return;const context=this.environment?.context(sceneId),studio=window.studio;if(!context||!studio)return;
  const running:Running={cancelled:false,pending:new Set()};this.running=running;
  this.update({working:true,cancelling:false,cancellable:true,sceneId,sceneName:context.scene.name,kind,progress:{phase:kind==='estimate'?'Estimating scene bounds…':'Starting collision generation…'},result:'',warnings:[],seconds:null});
  void this.execute(running,context,studio,kind).catch(error=>{if(this.running!==running)return;this.running=undefined;const result=error instanceof Error?error.message:String(error);this.update({working:false,cancelling:false,cancellable:false,progress:null,result});this.status(result);});
 };
 private async execute(running:Running,context:Context,studio:EditorBridge,kind:'generate'|'estimate'){
  const authoring=authoringOf(context.scene),url=sceneUrl(context.scene,context.hosting,context.base),transform=structuredClone(context.scene.transform),expected=signature(context);
  let diagnostics:{id:string;path:string}|undefined,savedRef='',lastLog=-Infinity,terminal:{type:'success'|'cancelled'|'error';message?:string;ref?:string;stats?:Record<string,number>}|undefined,result='',warnings:string[]=[],seconds:number|null=null;
  const check=()=>{if(running.cancelled)throw cancelled();const current=this.environment?.context(context.scene.id);if(!current||signature(current)!==expected)throw Error('Scene changed during generation. Generate again from the current settings.');};
  const report=(progress:CollisionProgress)=>{if(running.cancelled)return;this.update({progress});this.status(progress.total?`${progress.phase} · ${progress.completed} / ${progress.total}`:progress.phase);if(diagnostics&&performance.now()-lastLog>=1000){lastLog=performance.now();void studio.appendCollisionDiagnostics(diagnostics.id,{type:'phase',phase:progress.phase,completed:progress.completed,total:progress.total}).catch(()=>{});}};
  const persist=<T,>(fn:()=>Promise<T>)=>{const promise=fn();running.pending.add(promise);void promise.then(()=>running.pending.delete(promise),()=>running.pending.delete(promise));return promise;};
  try{
   if(kind==='estimate'){const worker=estimateSceneBounds({url,transform,authoring},report);running.worker=worker;const bounds=await worker.promise;check();this.update({cancellable:false});this.environment!.bounds(context.scene.id,bounds);result='Scene bounds estimated. Review the box before generating collision.';}
   else{
    try{diagnostics=await studio.beginCollisionDiagnostics({sceneId:context.scene.id,source:url,format:'voxel',scope:authoring.scope||'selected',volumeCount:authoring.volumes.length,hasBounds:!!authoring.bounds,options:{...authoring.options}});}catch{}
    check();
    const worker=buildVoxelCollision({url,transform,authoring,seed:seedOf(context,authoring),capsule:voxelCapsule(context,context.scene)},report);running.worker=worker;
    const {stats,files}=await worker.promise;check();
    // From here the job writes into the project, so it runs to its end.
    this.update({cancellable:false});report({phase:'Saving collision…'});
    const ref=savedRef=await persist(()=>studio.saveVoxelCollision(files.json,files.bin));check();
    report({phase:'Activating generated collision…'});await this.environment!.complete(context.scene.id,ref);
    const summary=voxelSummary(stats);result=summary.text;warnings=summary.warnings;seconds=Math.round(stats.seconds.total*10)/10;
    terminal={type:'success',ref,stats:{total:stats.total,read:stats.read,selected:stats.selected,voxelSize:stats.voxelSize,binBytes:stats.binBytes,seconds:Math.round(stats.seconds.total*10)/10}};
   }
  }catch(error){const message=error instanceof Error?error.message:String(error);terminal={type:running.cancelled||error instanceof Error&&error.name==='AbortError'?'cancelled':'error',message,ref:savedRef||undefined};result=message;}
  finally{
   // A cancelled worker rejects at once; a save that has started still has to finish.
   await Promise.allSettled([...running.pending]);
   if(diagnostics&&terminal){let logged=false;try{await studio.appendCollisionDiagnostics(diagnostics.id,terminal);logged=true;}catch{}if(terminal.type!=='success')result+=(logged?' Diagnostic log: ':' Diagnostic log could not be updated: ')+diagnostics.path;}
   if(this.running===running){this.running=undefined;this.update({working:false,cancelling:false,cancellable:false,progress:null,result,warnings,seconds});this.status(terminal?.type==='success'?'Collision ready · '+result:result);}
  }
 }
}
