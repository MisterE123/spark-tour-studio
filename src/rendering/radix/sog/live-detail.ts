import {Matrix4, Quaternion, Vector3, type Camera} from 'three';
import {levelChains, type LevelChains, type SogLodTree} from './lod';
import {StereoCoverage} from './stereo-coverage';
import {SOURCE_BLOCK_SIZE} from './source-block-bounds';
import type {GpuVisibilitySnapshot} from './gpu-visibility';

export type DrawRanges = {count:number; spans:number[]};
export function sameDrawRanges(a:readonly (DrawRanges|undefined)[]|undefined,b:readonly (DrawRanges|undefined)[]|undefined) {
  if(a===b)return true;
  if(!a || !b || a.length!==b.length)return false;
  for(let i=0;i<a.length;i++){
    const left=a[i],right=b[i];
    if(left===right)continue;
    if(!left || !right || left.count!==right.count || left.spans.length!==right.spans.length ||
        left.spans.some((n,j)=>n!==right.spans[j]))return false;
  }
  return true;
}
export interface LiveDetailPlan {
  chains:LevelChains;
  rankScale:Float32Array;
  centerSupport:Float32Array;
  protectedDonors:Uint8Array;
  ranges:Map<number, DrawRanges>;
  stamp:ViewStamp;
  revision:number;
  feedback?:GpuVisibilitySnapshot;
  occlusionUsed:boolean;
  testedBlocks:number;
  outsideSplats:number;
  occludedSplats:number;
  frontLeaves:number;
  moving?:LiveDetailPlan;
  /** The same priorities with every block drawn, for a view that has left this plan's stamp. */
  outgrown?:LiveDetailPlan;
}

const tmpPosition = new Vector3(), tmpRotation = new Quaternion(), rotationMatrix=new Matrix4();

// Store both eye lenses, including asymmetric projection, plus any change in
// the authored asset transform. A new snapshot never owns the render camera.
export class ViewStamp {
  private readonly asset:Matrix4;
  private readonly eyes:{position:Vector3;rotation:Quaternion;projection:Matrix4}[];
  constructor(cameras:readonly Camera[], asset:Matrix4) {
    this.asset=asset.clone();
    this.eyes=cameras.map(c=>({position:new Vector3().setFromMatrixPosition(c.matrixWorld),
      rotation:new Quaternion().setFromRotationMatrix(rotationMatrix.extractRotation(c.matrixWorld)),
      projection:c.projectionMatrix.clone()}));
  }
  matches(cameras:readonly Camera[], asset:Matrix4, travel:number, angle:number) {
    if (!this.asset.equals(asset) || cameras.length!==this.eyes.length) return false;
    const cosine=Math.cos(angle*Math.PI/360);
    for (let i=0;i<cameras.length;i++) {
      const saved=this.eyes[i], camera=cameras[i];
      if (!saved.projection.equals(camera.projectionMatrix)
          || saved.position.distanceToSquared(tmpPosition.setFromMatrixPosition(camera.matrixWorld))>travel*travel) return false;
      tmpRotation.setFromRotationMatrix(rotationMatrix.extractRotation(camera.matrixWorld));
      if (Math.abs(saved.rotation.dot(tmpRotation))<cosine) return false;
    }
    return true;
  }
}

// Spend time in short background tasks. An outstanding analysis can always
// be abandoned, independently of rendering, sorting or loading source files.
export async function prepareLiveDetail(tree:SogLodTree, min:number, max:number, files:readonly (Float32Array|undefined)[],
    cameras:readonly Camera[], assetTransform:Matrix4, margin:number, revision:number,
    feedback:GpuVisibilitySnapshot|undefined, canceled:()=>boolean, allowOcclusion=true):Promise<LiveDetailPlan|undefined> {
  const world=assetTransform.clone(), stamp=new ViewStamp(cameras,world), coverage=new StereoCoverage();
  coverage.update(cameras,world);
  if (!coverage.active && !coverage.mono) return;
  // Capture the pose on this frame, then allow it to submit before doing
  // the first slice of selection work, including allocation of the plans.
  const yieldTask=()=>new Promise<void>(resolve=>setTimeout(resolve,0));
  await yieldTask();
  if(canceled())return;
  const baseline=levelChains(tree,min,max);
  const chains={...baseline,count:baseline.count.slice(),coarsest:0,finest:0};
  const movingChains={...chains,count:chains.count.slice()};
  const movingRanges=new Map<number,DrawRanges>();
  const rankScale=new Float32Array(tree.leaves).fill(1), ranges=new Map<number,DrawRanges>();
  const centerSupport=new Float32Array(tree.leaves);
  const protectedDonors=new Uint8Array(tree.leaves);
  let testedBlocks=0, outsideSplats=0, occludedSplats=0, frontLeaves=0;
  const evidence={frontScore:0,centerScore:0,frontTiles:0,validTiles:0,reliableTiles:0,testedTiles:0,occluded:false};
  let iterations=0, until=performance.now()+1.5;
  for (let leaf=0;leaf<tree.leaves;leaf++) {
    if (canceled()) return;
    if (feedback) {
      const e=feedback.evidence(tree.bounds,leaf*6,world,evidence);
      centerSupport[leaf]=e.centerScore||0;
      // A broad leaf straddling the camera can supply the road or ground
      // directly beneath the viewer. Its projected rectangle is unbounded.
      // Absence of a center sample is insufficient evidence to downgrade it.
      protectedDonors[leaf]=Number(feedback.crossesEyePlane(tree.bounds,leaf*6,world));
      if (e.frontScore>0 || centerSupport[leaf]>0) {
        // Finish a measured central surface before spending the same budget
        // on another ring of intermediate levels. Broad depth intervals and
        // isolated center samples have weak evidence and receive little extra.
        rankScale[leaf]=Math.exp(-3*Math.min(1,2*(e.centerScore??0)))/(1+4*e.frontScore);
        frontLeaves++;
      }
      else if (e.occluded) rankScale[leaf]=5;
    }
    let total=0, movingTotal=0, previous=-1;
    const first=leaf*chains.span;
    for (let band=chains.span-1;band>=0;band--) {
      const level=chains.level[first+band], at=leaf*tree.levels+level;
      if (level<0) continue;
      if (level!==previous) {
        previous=level;
        const rawCount=tree.count[at], start=tree.offset[at], end=start+rawCount;
        const bounds=files[tree.file[at]];
        let actual=rawCount, movingCount=rawCount;
        // The renderer accepts at most 4096 disjoint ranges per file. The
        // parser accounts for leaf boundaries, and live masks add block cuts.
        if (bounds && end<=bounds.length/6*SOURCE_BLOCK_SIZE) {
          let keepStart=start, count=0, movingStart=start, outsideCount=0;
          const spans:number[]=[], movingSpans:number[]=[];
          for (let index=start;index<end;) {
            const block=Math.floor(index/SOURCE_BLOCK_SIZE), next=Math.min(end,(block+1)*SOURCE_BLOCK_SIZE);
            const b=block*6;testedBlocks++;
            const finite=Number.isFinite(bounds[b]) && Number.isFinite(bounds[b+3]);
            const outside=finite && coverage.outsideGuard(bounds,b,margin);
            // Always keep a resident coarse representation around occlusion
            // edges. A source block is discarded only as a whole, in both eyes.
            const hidden=allowOcclusion && !outside && finite && band<chains.span-1 && feedback?.isOccluded(bounds,b,world);
            if (outside) {
              if(index>movingStart)movingSpans.push(movingStart,index-movingStart);
              outsideCount+=next-index;
              movingStart=next;
            }
            if (outside || hidden) {
              if (index>keepStart) {spans.push(keepStart,index-keepStart);count+=index-keepStart;}
              keepStart=next;
              if (outside) outsideSplats+=next-index; else occludedSplats+=next-index;
            }
            index=next;
            if ((++iterations & 31)===0 && performance.now()>=until) {
              await yieldTask(); if (canceled()) return; until=performance.now()+1.5;
            }
          }
          if (keepStart!==start) {
            if (end>keepStart) {spans.push(keepStart,end-keepStart);count+=end-keepStart;}
            // Do not replace coarse coverage with an entirely empty refined
            // leaf. A coarse estimate can be wrong at a silhouette.
            if (count || coverage.outsideGuard(tree.bounds,leaf*6,margin)) {
              ranges.set(at,{count,spans});actual=count;
            }
          }
          if(outsideCount && (outsideCount<rawCount || coverage.outsideGuard(tree.bounds,leaf*6,margin))){
            if(end>movingStart)movingSpans.push(movingStart,end-movingStart);
            movingCount=rawCount-outsideCount;
            movingRanges.set(at,{count:movingCount,spans:movingSpans});
          }
        }
        // The histogram needs monotonic upgrade costs. Charge the higher
        // safe price when an especially compact finer level costs less.
        total=Math.max(total,actual);
        movingTotal=Math.max(movingTotal,movingCount);
      }
      chains.count[first+band]=total;
      movingChains.count[first+band]=movingTotal;
    }
    chains.finest+=chains.count[first]; chains.coarsest+=chains.count[first+chains.span-1];
    movingChains.finest+=movingChains.count[first];movingChains.coarsest+=movingChains.count[first+chains.span-1];
    if (performance.now()>=until) {await yieldTask();if(canceled())return;until=performance.now()+1.5;}
  }
  const plan:LiveDetailPlan={chains,rankScale,centerSupport,protectedDonors,ranges,stamp,revision,feedback,occlusionUsed:occludedSplats>0,
    testedBlocks,outsideSplats,occludedSplats,frontLeaves};
  if(plan.occlusionUsed)plan.moving={...plan,chains:movingChains,ranges:movingRanges,occlusionUsed:false,occludedSplats:0};
  return plan;
}
