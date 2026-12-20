import {MathUtils,Vector3} from 'three';
import type {VoxelCollision} from '../shared/voxel/collision.mjs';
import type {SplatAssetGroup} from './rendering/backend';

export interface ManualMotion {
 direction:Vector3;
 /** Correction applied by collision response. Absent when moving freely. */
 push?:Vector3;
 position:{x:number;y:number;z:number};
 radius:number;
 /** Walking feet to head. In Free fly the position is already the sphere centre. */
 height?:number;
}

const FADE_IN_MS=280;

/** Where an open scene runs out of ground, floor fill creates a solid
 * column all the way to the top. A railing or bush has air above it.
 * Sample a bounded number of rows even on very tall grids. */
function atBoundary(grid:VoxelCollision,point:Vector3,normal:Vector3,openScene:boolean){
 const res=grid.voxelResolution;
 const inside=point.clone().addScaledVector(normal,-res*.75);
 const x=Math.floor((inside.x-grid.gridMinX)/res),y=Math.floor((inside.y-grid.gridMinY)/res),z=Math.floor((inside.z-grid.gridMinZ)/res);
 if(x<0||x>=grid.numVoxelsX||y<0||y>=grid.numVoxelsY||z<0||z>=grid.numVoxelsZ)return true;
 if(!openScene||!grid.isVoxelSolid(x,y,z))return false;
 for(let i=0;i<=16;i++){
  if(!grid.isVoxelSolid(x,Math.floor(i*(grid.numVoxelsY-1)/16),z))return false;
 }
 return true;
}

/** Fade in while held movement actually meets resistance. Recheck when
 * sliding onto another stretch of wall without requiring a fresh press. */
export class CollisionHint {
 readonly point=new Vector3();
 readonly normal=new Vector3();
 private readonly probePosition=new Vector3();
 private readonly probeDirection=new Vector3();
 private lastFrame=-Infinity;
 private nextCheck=-Infinity;
 private shownAt=-Infinity;

 get opacity(){
  return this.shownAt===-Infinity?0:MathUtils.smoothstep(this.lastFrame-this.shownAt,0,FADE_IN_MS);
 }

 reset(){
  this.nextCheck=this.shownAt=-Infinity;
 }

 update(time:number,motion:ManualMotion|undefined,voxels?:VoxelCollision,asset?:SplatAssetGroup,openScene=false){
  if(time<this.lastFrame)this.reset();
  this.lastFrame=time;
  if(!motion||!voxels||!asset){this.reset();return false;}
  const {direction,push,position}=motion;
  const pressure=direction.length(),correction=push?.length()??0;
  if(!push||correction<1e-6||pressure<.22||direction.dot(push)>-.45*pressure*correction){
   this.reset();return false;
  }
  if(time>=this.nextCheck||this.probePosition.distanceToSquared(position)>.12**2||this.probeDirection.dot(direction)<.9*pressure){
   this.probePosition.copy(position);
   this.probeDirection.copy(direction).normalize();
   const hidden=this.unseenObstacle(motion,voxels,asset,openScene);
   // Wait for a reliable surface sample without polling the splats every frame.
   this.nextCheck=hidden===undefined?time+200:Infinity;
   if(!hidden)this.shownAt=-Infinity;
   else if(this.shownAt===-Infinity)this.shownAt=time;
  }
  return this.shownAt!==-Infinity;
 }

 /** Confirm the hit at torso height to ignore kerbs, floors and low ceilings.
  * The same query sees filled voxels and the invisible grid faces. */
 private unseenObstacle({direction,position,radius,height}:ManualMotion,voxels:VoxelCollision,asset:SplatAssetGroup,openScene:boolean){
  // A step or a corner can push sideways first. Check along the attempted move.
  const center=new Vector3().copy(position).addScaledVector(direction,.04/direction.length());
  if(height)center.y+=height*.62;
  const normal=new Vector3();
  if(!voxels.querySphere(center.x,center.y,center.z,radius,normal))return;
  center.add(normal);
  normal.normalize();
  if(normal.dot(direction)>-.45*direction.length()||(height&&Math.abs(normal.y)>.25))return false;
  if(height){normal.y=0;normal.normalize();}
  center.addScaledVector(normal,-radius);
  const evidence=asset.wallEvidence?.(center,normal,height?height*.36:0,.2+Math.min(.2,voxels.voxelResolution));
  if(evidence===undefined)return;
  if(evidence==='visible'||evidence==='sparse'&&!atBoundary(voxels,center,normal,openScene))return false;
  this.point.copy(center);this.normal.copy(normal);
  return true;
 }
}
