import * as THREE from 'three';
import type {VoxelCollision} from '../shared/voxel/collision.mjs';
import {voxelSurfaceSteps} from '../shared/voxel/surface.mjs';

/** Half the side of the cube of collision shown around the camera, in metres. */
const REACH=12;
/** The surface is built again when the camera is this far from where it was last built. */
const REBUILD_DISTANCE=2;
/** Most quads shown. A dense scene shows a smaller neighbourhood. */
const MAX_QUADS=120000;
/** Time one frame may spend building, in milliseconds. */
const FRAME_BUDGET_MS=3;

// Faces a visitor could stand on, sides, and undersides.
const FACING_COLOURS=[new THREE.Color(0x6dffac),new THREE.Color(0x6cc9ff),new THREE.Color(0xffa860)];

/** A square with a bright border: repeated once per voxel it draws the voxel grid on a joined face. */
function gridTexture(){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=64;
 const context=canvas.getContext('2d')!;
 context.clearRect(0,0,64,64);context.fillStyle='rgba(255,255,255,.34)';context.fillRect(0,0,64,64);
 context.strokeStyle='rgba(255,255,255,1)';context.lineWidth=5;context.strokeRect(0,0,64,64);
 const texture=new THREE.CanvasTexture(canvas);
 texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=4;
 return texture;
}

/**
 * The editor's collision display: the surface of the voxel collision near the
 * camera, as one translucent mesh with the voxel grid drawn on it, and the
 * edges of the grid, which is the collision area's outer limit. It is built a
 * few milliseconds at a time and replaced when the camera has moved on, so
 * showing it never stalls the editor.
 */
export class VoxelCollisionView {
 readonly group=new THREE.Group();
 private collision?:VoxelCollision;
 private mesh?:THREE.Mesh;
 private bounds?:THREE.LineSegments;
 private material?:THREE.MeshBasicMaterial;
 private job?:{steps:ReturnType<typeof voxelSurfaceSteps>;centre:THREE.Vector3};
 private builtAt?:THREE.Vector3;
 /** Quads in the mesh shown, and whether the limit cut it short. For checks and diagnostics. */
 quads=0;capped=false;

 constructor(parent:THREE.Object3D){this.group.name='voxel-collision';this.group.visible=false;parent.add(this.group);}

 get visible(){return this.group.visible;}
 /** True while a surface is being built. */
 get building(){return !!this.job;}

 setVisible(visible:boolean){
  this.group.visible=visible;
  // nothing is built while hidden, and what was built for another place is not worth keeping
  if(!visible){this.job=undefined;this.clearMesh();}
 }

 setCollision(collision?:VoxelCollision){
  if(collision===this.collision)return;
  this.collision=collision;this.job=undefined;this.clearMesh();
  if(this.bounds){this.bounds.removeFromParent();this.bounds.geometry.dispose();(this.bounds.material as THREE.Material).dispose();this.bounds=undefined;}
  if(!collision)return;
  const res=collision.voxelResolution,min=new THREE.Vector3(collision.gridMinX,collision.gridMinY,collision.gridMinZ),max=new THREE.Vector3(collision.gridMinX+collision.numVoxelsX*res,collision.gridMinY+collision.numVoxelsY*res,collision.gridMinZ+collision.numVoxelsZ*res);
  const box=new THREE.BoxGeometry(max.x-min.x,max.y-min.y,max.z-min.z),edges=new THREE.EdgesGeometry(box);box.dispose();
  this.bounds=new THREE.LineSegments(edges,new THREE.LineBasicMaterial({color:0xffd166,transparent:true,opacity:.8,depthTest:false,depthWrite:false}));
  this.bounds.name='voxel-collision-bounds';this.bounds.position.copy(min).add(max).multiplyScalar(.5);this.bounds.renderOrder=6;this.group.add(this.bounds);
 }

 /** Once a frame while the editor runs. Does nothing unless the display is on. */
 update(camera:THREE.Vector3){
  const collision=this.collision;
  if(!this.group.visible||!collision)return;
  const moved=!this.builtAt||this.builtAt.distanceTo(camera)>REBUILD_DISTANCE;
  if(moved&&(!this.job||this.job.centre.distanceTo(camera)>REBUILD_DISTANCE)){
   const centre=camera.clone();
   this.job={centre,steps:voxelSurfaceSteps(collision,centre,{radius:REACH,maxQuads:MAX_QUADS})};
  }
  const job=this.job;if(!job)return;
  const started=performance.now();
  do{
   const step=job.steps.next();
   if(step.done){this.job=undefined;this.show(step.value,job.centre);return;}
  }while(performance.now()-started<FRAME_BUDGET_MS);
 }

 dispose(){
  this.setCollision(undefined);this.material?.map?.dispose();this.material?.dispose();this.material=undefined;this.group.removeFromParent();
 }

 private clearMesh(){
  if(this.mesh){this.mesh.removeFromParent();this.mesh.geometry.dispose();this.mesh=undefined;}
  this.builtAt=undefined;this.quads=0;this.capped=false;
 }

 private show(surface:{positions:Float32Array;uvs:Float32Array;facing:Uint8Array;indices:Uint32Array;quads:number;capped:boolean},centre:THREE.Vector3){
  this.clearMesh();this.builtAt=centre;this.quads=surface.quads;this.capped=surface.capped;
  if(!surface.quads)return;
  const colours=new Float32Array(surface.facing.length*3);
  for(let i=0;i<surface.facing.length;i++){const colour=FACING_COLOURS[surface.facing[i]];colours[i*3]=colour.r;colours[i*3+1]=colour.g;colours[i*3+2]=colour.b;}
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(surface.positions.slice(),3));
  geometry.setAttribute('uv',new THREE.BufferAttribute(surface.uvs.slice(),2));
  geometry.setAttribute('color',new THREE.BufferAttribute(colours,3));
  geometry.setIndex(new THREE.BufferAttribute(surface.indices,1));
  this.material??=new THREE.MeshBasicMaterial({map:gridTexture(),vertexColors:true,transparent:true,opacity:.6,depthTest:true,depthWrite:true,side:THREE.FrontSide});
  this.mesh=new THREE.Mesh(geometry,this.material);this.mesh.name='voxel-collision-surface';this.mesh.renderOrder=5;this.mesh.frustumCulled=false;
  this.group.add(this.mesh);
 }
}
