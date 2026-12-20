import {BufferAttribute,BufferGeometry,MathUtils,Vector3} from 'three';
import type {VoxelCollision} from '../shared/voxel/collision.mjs';

const axes=[new Vector3(1,0,0),new Vector3(0,1,0),new Vector3(0,0,1)];
const sides=axes.concat(axes.map(axis=>axis.clone().negate()));

interface Face {
 air:Vector3; // integer cell coordinates on the free side
 into:Vector3; // unit step from air to the solid cell
 u:Vector3;v:Vector3; // tangents, carried across each fold
 x:number;y:number; // centre in unfolded voxel units relative to the hit
}

function centre(air:Vector3,into:Vector3){
 return air.clone().addScalar(.5).addScaledVector(into,.5);
}

/** Snap the projected contact to an exposed face on the visitor's side.
 * blocksShape includes the grid limits, even where there is no solid voxel. */
function startFace(grid:VoxelCollision,target:Vector3,eye:Vector3,direction:Vector3){
 const base=target.clone().floor();
 let best=Infinity,first:Face|undefined;
 for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){
  const air=new Vector3(x,y,z).add(base);
  if(grid.blocksShape(air.x,air.y,air.z))continue;
  for(const into of sides){
   if(into.dot(direction)<=0||!grid.blocksShape(air.x+into.x,air.y+into.y,air.z+into.z))continue;
   const c=centre(air,into);
   if(c.dot(into)<=eye.dot(into))continue;
   const delta=target.clone().sub(c);
   const offset=delta.clone().addScaledVector(into,-delta.dot(into)).clampScalar(-.5,.5);
   const distance=offset.distanceToSquared(delta);
   if(distance>=best)continue;
   const u=into.y?axes[0]:into.clone().cross(axes[1]);
   const v=u.clone().cross(into);
   first={air,into,u,v,x:-offset.dot(u),y:-offset.dot(v)};
   best=distance;
  }
 }
 return first;
}

/** Follow the shared edge, keeping air on the same side even where two
 * solids touch diagonally. The texture folds with the surface. */
function across(grid:VoxelCollision,face:Face,axis:'u'|'v',sign:number):Face{
 const {air,into}=face;
 const step=face[axis].clone().multiplyScalar(sign);
 const next={...face,x:face.x+(axis==='u'?sign:0),y:face.y+(axis==='v'?sign:0)};
 const adjacent=air.clone().add(step);
 if(grid.blocksShape(adjacent.x,adjacent.y,adjacent.z)){
  // Inside corner. The neighbouring solid faces the same air cell.
  next.into=step;
  next[axis]=into.clone().multiplyScalar(-sign);
 }else if(grid.blocksShape(adjacent.x+into.x,adjacent.y+into.y,adjacent.z+into.z)){
  next.air=adjacent;
 }else{
  // Outside corner. Both faces belong to the same solid.
  next.air=adjacent.add(into);
  next.into=step.negate();
  next[axis]=into.clone().multiplyScalar(sign);
 }
 return next;
}

/** Light a broad, connected region around the blocked movement. Feather
 * along the unfolded surface so the hint follows corners and stops at gaps. */
export function collisionHintSurface(grid:VoxelCollision,target:Vector3,eye:Vector3,direction:Vector3){
 const res=grid.voxelResolution,min=new Vector3(grid.gridMinX,grid.gridMinY,grid.gridMinZ);
 const local=(p:Vector3)=>p.clone().sub(min).divideScalar(res);
 const first=startFace(grid,local(target),local(eye),direction);
 if(!first)return;
 const radius=Math.min(.72,18*res);
 const faces:Face[]=[],seen=new Set<string>();
 const visit=(face:Face)=>{
  if(faces.length>=1536||Math.hypot(face.x,face.y)>radius/res+Math.SQRT1_2)return;
  const {air,into}=face;
  const key=[air.x,air.y,air.z,into.x,into.y,into.z].join(',');
  if(seen.has(key))return;
  seen.add(key);
  faces.push(face);
 };
 visit(first);
 for(const face of faces){
  for(const axis of ['u','v'] as const){
   visit(across(grid,face,axis,1));
   visit(across(grid,face,axis,-1));
  }
 }

 // Root the pattern in the grid so the seams stay still when sliding
 // along the wall. Subdivide only as needed for the soft outer edges.
 const origin=centre(first.air,first.into);
 const offsetU=(origin.dot(first.u)-first.x)*res,offsetV=(origin.dot(first.v)-first.y)*res;
 const steps=Math.min(32,Math.ceil(12*res/radius)),stride=steps+1;
 const count=faces.length*stride*stride;
 const positions=new BufferAttribute(new Float32Array(count*3),3);
 const uv=new BufferAttribute(new Float32Array(count*2),2);
 const colors=new BufferAttribute(new Float32Array(count*4).fill(1),4);
 const indices=new (count<65536?Uint16Array:Uint32Array)(faces.length*steps*steps*6);
 const p=new Vector3();
 let index=0,corner=0;
 for(const {air,into,u,v,x,y} of faces){
  const c=centre(air,into);
  for(let j=0;j<=steps;j++)for(let i=0;i<=steps;i++,index++){
   const s=i/steps-.5,t=j/steps-.5;
   p.copy(c).addScaledVector(u,s).addScaledVector(v,t).multiplyScalar(res).add(min);
   positions.setXYZ(index,p.x,p.y,p.z);
   const dx=(x+s)*res,dy=(y+t)*res;
   uv.setXY(index,(offsetU+dx)/.24,(offsetV+dy)/.24);
   const r=Math.hypot(dx,dy)/radius;
   colors.setW(index,(1-.5*MathUtils.smoothstep(r,.08,.52))*(1-MathUtils.smoothstep(r,.52,1)));
   if(i<steps&&j<steps){
    indices[corner++]=index;indices[corner++]=index+1;indices[corner++]=index+stride;
    indices[corner++]=index+1;indices[corner++]=index+stride+1;indices[corner++]=index+stride;
   }
  }
 }
 const geometry=new BufferGeometry().setAttribute('position',positions).setAttribute('uv',uv).setAttribute('color',colors);
 geometry.setIndex(new BufferAttribute(indices,1));
 return geometry;
}
