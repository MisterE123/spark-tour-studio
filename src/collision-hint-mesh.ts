import * as THREE from 'three';
import type {VoxelCollision} from '../shared/voxel/collision.mjs';
import {collisionHintSurface} from './collision-hint-surface';
import type {CollisionHint} from './collision-hint';

/** Draw three edges per cell so adjacent cells share the same stroke. */
function seams(){
 const canvas=document.createElement('canvas');
 canvas.width=canvas.height=512;
 const ctx=canvas.getContext('2d')!;
 ctx.translate(256,256);
 const r=512/15,h=512/18; // Ten columns and nine rows tile seamlessly.
 ctx.beginPath();
 for(let i=-6;i<=6;i++)for(let j=-5;j<=5;j++){
  const x=i*r*1.5,y=(2*j+(i&1))*h;
  ctx.moveTo(x-r,y);ctx.lineTo(x-r/2,y-h);ctx.lineTo(x+r/2,y-h);ctx.lineTo(x+r,y);
 }
 // Keep an edge against sunlit surfaces and a luminous core in shadow.
 ctx.fillStyle='rgba(93,223,247,.055)';ctx.fillRect(-256,-256,512,512);
 ctx.lineJoin=ctx.lineCap='round';
 ctx.lineWidth=8;ctx.strokeStyle='rgba(7,42,53,.48)';ctx.stroke();
 ctx.shadowBlur=10;ctx.shadowColor='rgba(93,234,255,.85)';
 ctx.lineWidth=3.5;ctx.strokeStyle='#c1faff';ctx.stroke();
 const texture=new THREE.CanvasTexture(canvas);
 texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
 texture.colorSpace=THREE.SRGBColorSpace;
 return texture;
}

/** One fixed surface shared by both eyes. Only its opacity animates. */
export class CollisionHintMesh extends THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>{
 private readonly anchor=new THREE.Vector3();
 private readonly facing=new THREE.Vector3();
 constructor(){
  super(new THREE.BufferGeometry(),new THREE.MeshBasicMaterial({map:seams(),transparent:true,vertexColors:true,depthTest:false,depthWrite:false,toneMapped:false}));
  this.name='collision-hint';this.visible=false;this.renderOrder=9;
 }

 override raycast(){}

 show(hint:CollisionHint,grid:VoxelCollision,eye:THREE.Vector3,walking:boolean){
  const {normal,point}=hint;
  // A tracked head can lean through the collision surface.
  if(eye.dot(normal)-point.dot(normal)<.07){this.visible=false;return;}
  if(!this.visible||this.anchor.distanceToSquared(point)>.12**2||this.facing.dot(normal)<.9){
   // Cover the wall from torso to above eye level. Looking up or down
   // should never drag the pattern with the camera.
   const target=point.clone(),into=normal.clone().negate();
   if(walking)target.y=eye.y-.16;
   const geometry=collisionHintSurface(grid,target,eye,into)??(walking?collisionHintSurface(grid,point,eye,into):undefined);
   if(!geometry){this.visible=false;return;}
   this.geometry.dispose();
   this.geometry=geometry;
   this.anchor.copy(point);this.facing.copy(normal);
   this.visible=true;
  }
  this.material.opacity=.54*hint.opacity;
 }
}
