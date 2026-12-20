import * as THREE from 'three';
import {Splats, type GpuArrays} from './vendor/radix.module.js';

export interface SurfaceProxySource {
 key:string;
 arrays:GpuArrays;
 retain:()=>()=>void;
}
interface PendingSurfaceSource {source:SurfaceProxySource;windowSize:number;windows:number;nextWindow:number;failedReads:number;}
const MAX_READ_ATTEMPTS=3;

/** A deliberately bounded, approximate picker over coarse resident SOG splats. */
export class SurfaceProxy {
 private readonly sources = new Set<string>();
 private readonly pending = new Map<string, PendingSurfaceSource>();
 private readonly values:number[] = [];
 private readonly bounds = new THREE.Box3();
 private busy = false;
 private incomplete = false;
 private dead = false;
 private readonly localRay = new THREE.Ray();
 private readonly inverse = new THREE.Matrix4();
 private readonly worldPoint = new THREE.Vector3();
 private readonly splat=Splats.makeExtSplat();
 private readonly rotation=new THREE.Matrix4();
 private readonly quaternion=new THREE.Quaternion();
 private readonly extent=new THREE.Vector3();
 private readonly corner=new THREE.Vector3();
 readonly maxPoints = 12_000;
 get count(){return this.values.length / 11;}

 readonly enqueue=(source:SurfaceProxySource)=>{
  if(this.dead||this.sources.has(source.key)||this.count>=this.maxPoints||!source.arrays.count)return;
  this.sources.add(source.key);
  this.pending.set(source.key,{source,windowSize:0,windows:0,nextWindow:0,failedReads:0});
 };

 update(sourceCount=1){
  if(this.dead||this.busy||!this.pending.size)return;
  const work=this.pending.values().next().value!;
  const {key,arrays,retain}=work.source;
  if(!work.windows){
   const target=Math.min(this.maxPoints-this.count,Math.max(48,Math.min(1024,Math.floor(this.maxPoints/Math.max(1,sourceCount)))));
   // Read a small fully sampled source once, without overlapping windows.
   work.windowSize=arrays.count<=Math.min(256,target)?arrays.count:Math.max(1,Math.min(256,Math.floor(target/4)));
   work.windows=Math.min(4,Math.ceil(arrays.count/work.windowSize));
  }
  const {windowSize,windows,nextWindow}=work;
  const start=Math.floor(Math.max(0,arrays.count-windowSize)*nextWindow/Math.max(1,windows-1));
  this.busy=true;
  const release=retain();
  // Start one read per active update. An in-flight read can finish while the
  // scene is paused, but further windows wait until updates resume.
  void(async()=>{
   const data=await arrays.read({bundles:['extSplats'],start,count:Math.min(windowSize,arrays.count-start)});
   if(this.dead)return;
   const {splat,rotation,quaternion,extent,corner}=this,decode=Splats.decoder(Splats.get(data).bundle);
   for(let i=0;i<data.count&&this.count<this.maxPoints;i++){
    decode(i,splat);
    const {center:c,scales:s,quaternion:q,opacity}=splat;
    if(opacity<.03||![c.x,c.y,c.z,s.x,s.y,s.z,q.x,q.y,q.z,q.w].every(Number.isFinite)||Math.min(s.x,s.y,s.z)<=0)continue;
    const x=s.x*2.828427,y=s.y*2.828427,z=s.z*2.828427;
    quaternion.set(q.x,q.y,q.z,q.w).normalize();
    this.values.push(c.x,c.y,c.z,x,y,z,quaternion.x,quaternion.y,quaternion.z,quaternion.w,opacity);
    // The AABB half-extent is the norm of each row of the rotation scaled
    // by the three ellipsoid radii. Grow it as samples arrive, in asset space.
    const m=rotation.makeRotationFromQuaternion(quaternion).elements;
    extent.set(Math.hypot(m[0]*x,m[4]*y,m[8]*z),Math.hypot(m[1]*x,m[5]*y,m[9]*z),Math.hypot(m[2]*x,m[6]*y,m[10]*z));
    this.bounds.expandByPoint(corner.set(c.x,c.y,c.z).sub(extent));
    this.bounds.expandByPoint(corner.set(c.x,c.y,c.z).add(extent));
   }
   work.failedReads=0;
   if(++work.nextWindow===windows)this.pending.delete(key);
  })().catch(()=>{
   if(this.dead)return;
   this.pending.delete(key);
   if(++work.failedReads<MAX_READ_ATTEMPTS)this.pending.set(key,work);
   else this.incomplete=true;
  }).finally(()=>{
   release();this.busy=false;
   if(this.count>=this.maxPoints){this.pending.clear();this.sources.clear();}
  });
 }

 /** Check a patch of the contact plane, not the camera ray. A sparse sample
  * can easily miss a single ray, and the visitor can be backing into a wall.
  * Reuse the picking samples without requesting more data or GPU readbacks. */
 hasWallSplats(object:THREE.Object3D,center:THREE.Vector3,normal:THREE.Vector3,halfHeight:number,tolerance:number){
  if(this.dead||this.busy||this.pending.size||this.incomplete||!this.count)return undefined;
  object.updateWorldMatrix(true,false);
  const matrix=object.matrixWorld,scale=matrix.getMaxScaleOnAxis(),point=this.worldPoint,v=this.values;
  for(let i=0;i<v.length;i+=11){
   if(v[i+10]<.08)continue;
   point.set(v[i],v[i+1],v[i+2]).applyMatrix4(matrix).sub(center);
   // Allow for the footprint of coarse splats, but do not let a large
   // ground splat count as a wall at chest height.
   const pad=Math.min(.18,scale*Math.max(v[i+3],v[i+4],v[i+5])*.5);
   if(halfHeight&&Math.abs(point.y)>halfHeight+pad)continue;
   const depth=point.dot(normal);
   if(Math.abs(depth)>tolerance+pad)continue;
   if(halfHeight)point.y=0;
   if(point.lengthSq()-depth*depth<=(.55+pad)**2)return true;
  }
  return false;
 }

 intersect(raycaster:THREE.Raycaster,object:THREE.Object3D,intersects:THREE.Intersection[]){
  if(this.dead||!this.values.length)return;
  object.updateWorldMatrix(true,false);
  this.inverse.copy(object.matrixWorld).invert();
  this.localRay.copy(raycaster.ray).applyMatrix4(this.inverse);
  if(!this.localRay.intersectsBox(this.bounds))return;
  const origin=this.localRay.origin,direction=this.localRay.direction,values=this.values;
  let best=Infinity;
  for(let i=0;i<values.length;i+=11){
   const x=origin.x-values[i],y=origin.y-values[i+1],z=origin.z-values[i+2];
   const qx=-values[i+6],qy=-values[i+7],qz=-values[i+8],qw=values[i+9];
   const tx=2*(qy*z-qz*y),ty=2*(qz*x-qx*z),tz=2*(qx*y-qy*x);
   const ox=(x+qw*tx+qy*tz-qz*ty)/values[i+3],oy=(y+qw*ty+qz*tx-qx*tz)/values[i+4],oz=(z+qw*tz+qx*ty-qy*tx)/values[i+5];
   const ux=2*(qy*direction.z-qz*direction.y),uy=2*(qz*direction.x-qx*direction.z),uz=2*(qx*direction.y-qy*direction.x);
   const dx=(direction.x+qw*ux+qy*uz-qz*uy)/values[i+3],dy=(direction.y+qw*uy+qz*ux-qx*uz)/values[i+4],dz=(direction.z+qw*uz+qx*uy-qy*ux)/values[i+5];
   const a=dx*dx+dy*dy+dz*dz,b=ox*dx+oy*dy+oz*dz,c=ox*ox+oy*oy+oz*oz-1,discriminant=b*b-a*c;
   if(a<=0||discriminant<0)continue;
   let distance=(-b-Math.sqrt(discriminant))/a;
   if(distance<0)distance=(-b+Math.sqrt(discriminant))/a;
   if(distance>=0&&distance<best)best=distance;
  }
  if(!Number.isFinite(best))return;
  this.localRay.at(best,this.worldPoint).applyMatrix4(object.matrixWorld);
  const distance=raycaster.ray.origin.distanceTo(this.worldPoint);
  if(distance<raycaster.near||distance>raycaster.far)return;
  intersects.push({distance,point:this.worldPoint.clone(),object});
 }
 dispose(){this.dead=true;this.values.length=0;this.sources.clear();this.pending.clear();this.bounds.makeEmpty();}
}
