import {Raycaster,Vector3,type PerspectiveCamera,type Vector2} from 'three';
import type {VoxelCollision} from '../shared/voxel/collision.mjs';
import type {SplatAssetGroup,SplatBackend} from './rendering/backend';
import {measureDepth} from './rendering/radix/measure-depth';

// Keep the camera and ray from the instant of the click. Hover and navigation
// can change both while the GPU is reading the foreground splats.
function clickRay(camera:PerspectiveCamera,ndc:Vector2){
 const cast=new Raycaster(),forward=camera.getWorldDirection(new Vector3());
 cast.setFromCamera(ndc,camera);
 const cosine=cast.ray.direction.dot(forward);
 cast.near=camera.near/cosine;
 cast.far=camera.far/cosine;
 return {cast,cosine,ndc};
}

async function splatDistance(backend:SplatBackend,surface:SplatAssetGroup,{cast,cosine,ndc}:ReturnType<typeof clickRay>){
 const depth=await measureDepth(backend,surface,ndc).catch(()=>undefined);
 // A confirmed empty pixel must stay empty. The coarse proxy is only for
 // renderers that cannot read the projected splats.
 if(depth===null)return;
 const distance=depth===undefined?cast.intersectObject(surface,false)[0]?.distance:depth/cosine;
 if(distance!==undefined&&distance>cast.near&&distance<=cast.far)return {distance,approximate:depth===undefined};
}

export async function pickSplat(backend:SplatBackend,surface:SplatAssetGroup,camera:PerspectiveCamera,ndc:Vector2){
 const click=clickRay(camera,ndc),hit=await splatDistance(backend,surface,click);
 if(hit)return {point:click.cast.ray.at(hit.distance,new Vector3()),approximate:hit.approximate};
}

export type BubbleSurface='collision'|'splats'|'approximate'|'empty';

export async function pickBubble(backend:SplatBackend,surface:SplatAssetGroup,camera:PerspectiveCamera,ndc:Vector2,collision?:VoxelCollision){
 const click=clickRay(camera,ndc),{cast}=click,{origin,direction}=cast.ray;
 const at=(distance:number,source:BubbleSurface)=>({point:cast.ray.at(distance,new Vector3()),source});
 // Pull toward the eye along the clicked ray, in world meters. Allow for
 // voxel roughness and keep even close hits in front of the near plane.
 const inFront=(distance:number,resolution=0)=>{
  const clearance=Math.max(.1,resolution,Math.min(.25,distance*.01));
  return distance-Math.min(clearance,(distance-cast.near)/2);
 };
 if(collision){
  const hit=collision.queryRay(origin.x,origin.y,origin.z,direction.x,direction.y,direction.z,cast.far);
  if(hit){
   const distance=origin.distanceTo(hit);
   // The editor camera can be inside a solid voxel, which reports a zero-distance hit.
   if(distance>cast.near&&distance<=cast.far)return at(inFront(distance,collision.voxelResolution),'collision');
  }
 }
 const hit=await splatDistance(backend,surface,click);
 if(hit)return at(inFront(hit.distance),hit.approximate?'approximate':'splats');
 return at(.5,'empty');
}
