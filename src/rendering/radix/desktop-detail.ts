import {Matrix4, type Camera} from 'three';

export interface StationaryDetail {
 maxBudget:number;
 advance:boolean;
 stepSplats:number;
 maxExtra?:number;
 exchangeOnly?:boolean;
}

const DWELL_MS=450;
const STEP_MS=350;
const MAX_GAP_MS=750;

/** The render-time camera is authoritative, even when interactive frames are sparse. */
export class DesktopDetail {
 private readonly camera=new Matrix4();
 private readonly projection=new Matrix4();
 private readonly transform=new Matrix4();
 private asset?:object;
 private width=0;
 private height=0;
 private time=-Infinity;
 private stationarySince=0;
 private nextStep=0;
 private average=0;
 private pending=false;
 private settledFrame=false;
 private generation=0;
 private baseline=0;
 private slowFrames=0;
 private slowSince=0;

 get waitingForGpu(){return this.pending;}

 update(camera:Camera,time:number,asset:object,transform:Matrix4,width:number,height:number,maxBudget:number):StationaryDetail|undefined{
  const elapsed=time-this.time;
  this.time=time;
  if(asset!==this.asset||!this.camera.equals(camera.matrixWorld)||!this.projection.equals(camera.projectionMatrix)||
    !this.transform.equals(transform)||this.width!==width||this.height!==height||elapsed>MAX_GAP_MS||elapsed<=0){
   this.asset=asset;this.camera.copy(camera.matrixWorld);this.projection.copy(camera.projectionMatrix);this.transform.copy(transform);
   this.width=width;this.height=height;this.stationarySince=time;this.nextStep=time+DWELL_MS;this.average=0;this.baseline=0;this.slowFrames=0;
   this.settledFrame=false;this.generation++;
   return;
  }
  this.average=this.average ? this.average+.15*(elapsed-this.average) : elapsed;
  if(time-this.stationarySince<DWELL_MS)return;
  if(!this.baseline)this.baseline=this.average;
  // A slow renderer may still have headroom for a small upgrade. Stop if
  // refinement materially worsens cadence, and wait before retrying.
  const slowThreshold=Math.max(this.baseline*1.18,this.baseline+7);
  if(elapsed>slowThreshold){
   if(this.slowFrames++===0)this.slowSince=time;
  }else this.slowFrames=0;
  // A screenshot or a single scheduling hitch does not establish that the
  // applied geometry is too expensive. Pause new work on the first miss;
  // withdraw visible refinement only on sustained slower callbacks.
  const slow=this.average>slowThreshold;
  if(slow && this.slowFrames>=3 && time-this.slowSince>=250){
   this.stationarySince=time;
   this.nextStep=time+DWELL_MS*2;
   this.baseline=0;
   this.settledFrame=false;this.generation++;
   return;
  }
  const advance=!slow&&this.settledFrame&&!this.pending&&time>=this.nextStep;
  if(advance)this.nextStep=time+Math.max(STEP_MS,4*this.average);
  // Keep per-step geometry smaller for genuinely long frames while allowing
  // repeated steady slow frames to build detail instead of disqualifying them.
  const stepSplats=this.average>100?4096:this.average>40?8192:16_384;
  return {maxBudget,advance,stepSplats};
 }

 fence(queue:GPUQueue){
  if(this.pending)return;
  this.pending=true;
  const generation=this.generation;
  const release=(settled:boolean)=>{
   this.pending=false;
   if(generation===this.generation)this.settledFrame=settled;
  };
  void queue.onSubmittedWorkDone().then(()=>release(true),()=>release(false));
 }

 interrupt(){this.asset=undefined;}
}
