import * as THREE from 'three';
import {compileSelection,sceneMatrix,volumeMatrix} from '../shared/collision-selection.mjs';
import {boxWallPosition,resizeBoxWall} from '../shared/box-walls.mjs';
import type {CollisionVolume,TourScene} from './model';
import type {SplatAssetGroup} from './rendering/backend';


import {Line2NodeMaterial,MeshBasicNodeMaterial} from 'three/webgpu';
import {LineSegments2} from 'three/addons/lines/webgpu/LineSegments2.js';
import {LineSegmentsGeometry} from 'three/addons/lines/LineSegmentsGeometry.js';
import {attribute,cameraPosition,clamp,float,vec3,varying} from 'three/tsl';
import {classifyOutline,floorOutline,frameSegments,groundLevel,walkingStart} from '../shared/collision-outline.mjs';

type Segment=[THREE.Vector3,THREE.Vector3];
type Capsule={height:number};
type LineBatch={positions:number[];colors:number[];alphas:number[];centres:number[];radii:number[]};
type Paint={width:number;order:number;fade?:boolean};
const styles:Record<string,Paint>={
 casing:{width:5.5,order:474},core:{width:2.5,order:476},
 selectedCasing:{width:8,order:477},selectedWhite:{width:5,order:478},selectedCore:{width:2.25,order:479},
 dashCasing:{width:3,order:474},dashes:{width:1.25,order:476},selectedDashes:{width:1.75,order:479},
 frame:{width:1,order:473,fade:true},selectedFrameCasing:{width:4.5,order:473,fade:true},
 selectedFrame:{width:2,order:474,fade:true},start:{width:2.75,order:482},
};
const dark=new THREE.Color(0x06140f),white=new THREE.Color(0xffffff);
const batch=():LineBatch=>({positions:[],colors:[],alphas:[],centres:[],radii:[]});
function append(target:LineBatch,segments:Segment[],color:THREE.Color,alpha:number,centre?:THREE.Vector3,radius=1){
 for(const [a,b] of segments){
  target.positions.push(a.x,a.y,a.z,b.x,b.y,b.z);
  target.colors.push(color.r,color.g,color.b,color.r,color.g,color.b);
  target.alphas.push(alpha);
  if(centre){target.centres.push(centre.x,centre.y,centre.z);target.radii.push(radius);}
 }
}
function mergeStraight(segments:Segment[]){
 const merged:Segment[]=[],direction=new THREE.Vector3(),next=new THREE.Vector3();
 for(const [a,b] of segments){
  const last=merged.at(-1);
  if(last&&last[1].distanceToSquared(a)<1e-16){
   direction.subVectors(last[1],last[0]).normalize();next.subVectors(b,a).normalize();
   if(direction.dot(next)>1-1e-10){last[1]=b;continue;}
  }
  merged.push([a,b]);
 }
 return merged;
}
function dashSegments(segments:Segment[],size:number){
 const out:Segment[]=[],dash=size/70,period=dash*1.75;
 let distance=0,previous:THREE.Vector3|undefined;
 for(const [a,b] of segments){
  if(previous&&a.distanceToSquared(previous)>1e-12)distance=0;
  previous=b;
  const len=a.distanceTo(b);
  let i=Math.floor(distance/period);
  while(i*period<distance+len){
   const lo=Math.max(distance,i*period),hi=Math.min(distance+len,i*period+dash);
   if(hi>lo)out.push([a.clone().lerp(b,(lo-distance)/len),a.clone().lerp(b,(hi-distance)/len)]);
   i++;
  }
  distance+=len;
 }
 return out;
}
type FenceBatch={positions:number[];colors:number[];alphas:number[]};
function fenceStrip(target:FenceBatch,segments:Segment[],color:THREE.Color,opacity:number){
 for(const [a,b] of segments)for(const [low,high,lowOpacity,highOpacity] of [[0,.36,opacity,opacity*.3],[.36,1.2,opacity*.3,0]]){
  for(const [p,h,alpha] of [[a,low,lowOpacity],[b,low,lowOpacity],[b,high,highOpacity],[a,low,lowOpacity],[b,high,highOpacity],[a,high,highOpacity]] as [THREE.Vector3,number,number][]){
   target.positions.push(p.x,p.y+h,p.z);target.colors.push(color.r,color.g,color.b);target.alphas.push(alpha);
  }
 }
}
class CollisionAreaVisuals {
 readonly group=new THREE.Group();
 private readonly lineMaterials=new Map<string,Line2NodeMaterial>();
 private fenceMaterial?:MeshBasicNodeMaterial;
 constructor(){this.group.name='collision-area-visuals';}
 clear(disposeMaterials=false){
  for(const child of [...this.group.children]){(child as THREE.Mesh).geometry.dispose();child.removeFromParent();}
  if(disposeMaterials){for(const material of this.lineMaterials.values())material.dispose();this.lineMaterials.clear();this.fenceMaterial?.dispose();this.fenceMaterial=undefined;}
 }
 private line(name:string,data:LineBatch){
  if(!data.positions.length)return;
  const style=styles[name],geometry=new LineSegmentsGeometry().setPositions(data.positions).setColors(data.colors);
  geometry.setAttribute('areaOpacity',new THREE.InstancedBufferAttribute(new Float32Array(data.alphas),1));
  if(style.fade){
   geometry.setAttribute('areaCentre',new THREE.InstancedBufferAttribute(new Float32Array(data.centres),3));
   geometry.setAttribute('areaRadius',new THREE.InstancedBufferAttribute(new Float32Array(data.radii),1));
  }
  let material=this.lineMaterials.get(name);
  if(!material){
   material=new Line2NodeMaterial({linewidth:style.width,vertexColors:true,transparent:true,depthTest:false,depthWrite:false,toneMapped:false});
   const alpha=float(attribute('areaOpacity','float'));
   if(style.fade){
    const radius=float(attribute('areaRadius','float')),centre=vec3(attribute('areaCentre','vec3')),
     fromCentre=vec3(attribute('instanceStart','vec3')).add(vec3(attribute('instanceEnd','vec3'))).mul(.5).sub(centre),
     towardEye=cameraPosition.sub(centre).normalize();
    const fade=clamp(float(.65).add(fromCentre.dot(towardEye).div(radius).mul(.35)),.3,1);
    material.opacityNode=varying(alpha.mul(fade));
   }else material.opacityNode=varying(alpha);
   this.lineMaterials.set(name,material);
  }
  const object=new LineSegments2(geometry,material);
  object.name=name;object.renderOrder=style.order;object.frustumCulled=false;this.group.add(object);
 }
 private fence(name:string,data:FenceBatch){
  if(!data.positions.length)return;
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(data.positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(data.colors,3));
  geometry.setAttribute('fenceOpacity',new THREE.Float32BufferAttribute(data.alphas,1));
  if(!this.fenceMaterial){
   this.fenceMaterial=new MeshBasicNodeMaterial({vertexColors:true,transparent:true,side:THREE.DoubleSide,forceSinglePass:true,depthTest:false,depthWrite:false,toneMapped:false});
   this.fenceMaterial.opacityNode=varying(attribute('fenceOpacity','float'));
  }
  const object=new THREE.Mesh(geometry,this.fenceMaterial);
  object.name=name;object.renderOrder=name==='selectedFence'?472:471;this.group.add(object);
 }
 rebuild(scene:TourScene,capsule:Capsule,volumes:CollisionVolume[],selected:string,showCollision:boolean){
  this.clear();
  const batches=new Map<string,LineBatch>();
  const lines=(name:string)=>{let data=batches.get(name);if(!data){data=batch();batches.set(name,data);}return data;};
  const fences:FenceBatch={positions:[],colors:[],alphas:[]},selectedFence:FenceBatch={positions:[],colors:[],alphas:[]};
  const transform=scene.transform,level=groundLevel(scene,volumes,capsule),matrix=sceneMatrix(transform);
  const inverse=matrix.clone().invert(),local=new THREE.Vector3();
  const indexed=volumes.map(volume=>{
   const box=volume.type==='ball'?new THREE.Box3(new THREE.Vector3(-1,-1,-1),new THREE.Vector3(1,1,1))
    :new THREE.Box3(new THREE.Vector3(-.5,-.5,-.5),new THREE.Vector3(.5,.5,.5));
   return {volume,bounds:box.applyMatrix4(matrix.clone().multiply(volumeMatrix(volume)))};
  });
  const bounds=new THREE.Box3();
  for(const volume of volumes){
   const color=new THREE.Color(volume.operation==='add'?0x6eedc5:0xf59c94),active=selected===volume.id;
   const outline=floorOutline(volume,transform,level);
   const size=Math.max(.0001,(volume.type==='ball'?2*volume.size[0]:Math.max(...volume.size))*transform.scale);
   // Only volumes that can touch the sampled outline enter the inner loop.
   bounds.setFromPoints(outline.points).expandByScalar(Math.max(.02,size*.002)+size*1e-6);
   const sample=compileSelection(indexed.filter(item=>item.bounds.intersectsBox(bounds)).map(item=>item.volume));
   const {edge,inner}=classifyOutline(outline,(x:number,y:number,z:number)=>{
    local.set(x,y,z).applyMatrix4(inverse);return sample(local.x,local.y,local.z);
   },size) as {edge:Segment[];inner:Segment[]};
   const rim=mergeStraight(edge);
   append(lines(active?'selectedCasing':'casing'),rim,dark,.72);
   if(active)append(lines('selectedWhite'),rim,white,1);
   append(lines(active?'selectedCore':'core'),rim,color,1);
   const dashed=dashSegments(mergeStraight(inner),size);
   append(lines('dashCasing'),dashed,dark,.72*(active ? .95:.55));
   append(lines(active?'selectedDashes':'dashes'),dashed,color,active ? .95:.55);
   if(showCollision&&!active)continue;
   if(outline.grounded)fenceStrip(active?selectedFence:fences,rim,color,active ? .32:.20);
   const centre=new THREE.Vector3(...volume.position).applyMatrix4(matrix);
   const radius=Math.max(.0001,(volume.type==='ball'?volume.size[0]:Math.hypot(...volume.size)/2)*transform.scale);
   const frame=frameSegments(volume,transform,level) as Segment[];
   if(active)append(lines('selectedFrameCasing'),frame,dark,.72,centre,radius);
   append(lines(active?'selectedFrame':'frame'),frame,color,active?1:.55,centre,radius);
  }
  const {view,inside}=walkingStart(scene,volumes);
  if(view){
   const feet=new THREE.Vector3(...view.position).applyMatrix4(matrix);feet.y-=capsule.height;
   const ring:Segment[]=[],point=(i:number)=>new THREE.Vector3(Math.cos(i*Math.PI/24)*.35,0,Math.sin(i*Math.PI/24)*.35).add(feet);
   for(let i=0;i<48;i++)ring.push([point(i),point(i+1)]);
   ring.push([feet,feet.clone().add(new THREE.Vector3(0,1.7,0))]);
   append(lines('start'),ring,new THREE.Color(inside?0xd9b67a:0xffd08a),1);
  }
  for(const [name,data] of batches)this.line(name,data);
  this.fence('fence',fences);this.fence('selectedFence',selectedFence);
 }
}

export class CollisionSelectionLayer {
 readonly group=new THREE.Group();readonly shapes=new THREE.Group();private faces=new THREE.Group();private signature='';private mesh?:SplatAssetGroup;private volumes:CollisionVolume[]=[];selected='';
 private tintSignature='';
 private readonly area=new CollisionAreaVisuals();
 private areaVolumes:CollisionVolume[]=[];
 private areaScene?:TourScene;
 private areaHeight=0;
 private areaCollider=false;
 private areaDirty=true;
 syncArea(scene:TourScene,capsule:Capsule,showCollision:boolean,visible:boolean){
  this.area.group.visible=visible;this.faces.visible=visible;
  if(!visible)return;
  if(!this.areaDirty&&this.areaScene===scene&&this.areaHeight===capsule.height&&this.areaCollider===showCollision)return;
  this.areaScene=scene;this.areaHeight=capsule.height;this.areaCollider=showCollision;this.areaDirty=false;
  this.area.rebuild(scene,capsule,this.areaVolumes,this.selected,showCollision);
 }
 constructor(){this.group.name='collision-selection';this.group.add(this.shapes,this.faces);}
 mountHandles(overlay:THREE.Scene){overlay.add(this.faces,this.area.group);this.faces.matrixAutoUpdate=false;this.syncHandles();}
 syncHandles(){if(!this.faces.matrixAutoUpdate){this.group.updateWorldMatrix(true,false);this.faces.matrix.copy(this.group.matrixWorld);this.faces.updateMatrixWorld(true);}}
 private remove(object:THREE.Object3D){object.traverse(child=>{if(child instanceof THREE.Mesh||child instanceof THREE.Line){child.geometry.dispose();(child.material as THREE.Material).dispose();}});object.removeFromParent();}
 private releaseTint(){this.mesh?.setSelection([]);this.tintSignature='';}
 clear(){this.signature='';this.area.clear(true);this.area.group.visible=false;this.areaVolumes=[];this.areaScene=undefined;this.areaDirty=true;for(const group of [this.shapes,this.faces])for(const child of [...group.children])this.remove(child);this.releaseTint();this.mesh=undefined;this.volumes=[];}
 private pose(object:THREE.Object3D,volume:CollisionVolume){volumeMatrix(volume).decompose(object.position,object.quaternion,object.scale);object.updateMatrixWorld(true);}
 rebuild(volumes:CollisionVolume[],mesh?:SplatAssetGroup,selected='',resize=true){
  this.selected=selected;const signature=JSON.stringify([volumes,selected,resize]);
  if(mesh!==this.mesh){this.releaseTint();this.mesh=mesh;this.signature='';}
  if(signature===this.signature)return this.shapes.children.find(child=>child.name===selected);
  this.signature=signature;this.volumes=volumes;this.areaVolumes=volumes;this.areaDirty=true;
  const ids=new Set(volumes.map(volume=>volume.id));
  for(const object of [...this.shapes.children])if(!ids.has(object.name)||volumes.find(volume=>volume.id===object.name)?.type!==object.userData.collisionVolume.type)this.remove(object);
  for(const volume of volumes){
   let object=this.shapes.children.find(child=>child.name===volume.id);
   if(!object){
    object=new THREE.Group();object.name=volume.id;
    const geometry=volume.type==='ball'?new THREE.SphereGeometry(1,24,16):new THREE.BoxGeometry(1,1,1);
    // Raycasting still uses the old volume mesh; only the batched overlays draw.
    object.add(new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({visible:false,side:THREE.DoubleSide})));
    this.shapes.add(object);
   }
   object.userData.collisionVolume=volume;this.pose(object,volume);
  }
  // Keep a live gizmo's target and geometry while adjusting its transform.
  const box=resize?volumes.find(volume=>volume.id===selected&&volume.type==='box'):undefined;
  for(const node of [...this.faces.children])if(node.userData.collisionVolume.id!==box?.id)this.remove(node);
  if(box)for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){const name=`${box.id}-wall-${axis}-${sign}`;let node=this.faces.children.find(child=>child.name===name);if(!node){node=new THREE.Mesh(new THREE.BoxGeometry(.12,.12,.12),new THREE.MeshBasicMaterial({color:[0xf59c94,0x6eedc5,0x8dbfc9][axis],depthTest:false,depthWrite:false,transparent:true,opacity:1}));node.name=name;node.userData.collisionFace={axis,sign};node.renderOrder=502;const border=new THREE.LineSegments(new THREE.EdgesGeometry((node as THREE.Mesh).geometry),new THREE.LineBasicMaterial({color:0xffffff,transparent:true,depthTest:false,depthWrite:false}));border.renderOrder=503;node.add(border);this.faces.add(node);}node.position.fromArray(boxWallPosition(box,axis,sign));node.quaternion.setFromEuler(new THREE.Euler(...box.rotation,'YXZ'));node.userData.collisionVolume=box;}
  this.tint(volumes);return this.shapes.children.find(child=>child.name===selected);
 }
 sizeHandles(camera:THREE.PerspectiveCamera,height:number){this.syncHandles();const eye=camera.getWorldPosition(new THREE.Vector3()),scale=this.faces.getWorldScale(new THREE.Vector3()).x;for(const handle of this.faces.children){const distance=handle.getWorldPosition(new THREE.Vector3()).distanceTo(eye);handle.scale.setScalar(2*Math.tan(camera.fov*Math.PI/360)*distance*18/Math.max(1,height)/(.12*Math.max(.0001,scale)));}}
 wallHandles(){return this.faces.children;}
 private tint(volumes:CollisionVolume[]){
  if(!this.mesh)return;const signature=JSON.stringify(volumes);if(signature===this.tintSignature)return;
  if(!volumes.length){this.releaseTint();return;}
  this.mesh.setSelection(volumes);this.tintSignature=signature;
 }
 preview(object:THREE.Object3D,updateTint=true){const patch=this.patch(object);if(object.userData.collisionFace){const shape=this.shapes.children.find(shape=>shape.name===patch.id);if(shape)this.pose(shape,patch);}for(const node of this.faces.children)if(node.userData.collisionVolume.id===patch.id){const {axis,sign}=node.userData.collisionFace;node.position.fromArray(boxWallPosition(patch,axis,sign));}if(updateTint){this.areaVolumes=this.volumes.map(volume=>volume.id===patch.id?patch:volume);this.areaDirty=true;this.tint(this.areaVolumes);}}
 patch(object:THREE.Object3D):CollisionVolume{const volume=object.userData.collisionVolume as CollisionVolume;if(object.userData.collisionFace){const {axis,sign}=object.userData.collisionFace;return resizeBoxWall(volume,axis,sign,object.position.toArray()) as CollisionVolume;}const euler=new THREE.Euler().setFromQuaternion(object.quaternion,'YXZ'),scale=object.scale.toArray(),radius=scale.reduce((value,next)=>Math.abs(next-volume.size[0])>Math.abs(value-volume.size[0])?next:value,scale[0]);return {...volume,position:object.position.toArray() as [number,number,number],rotation:[euler.x,euler.y,euler.z],size:(volume.type==='ball'?Array(3).fill(Math.max(.005,radius)):scale.map(value=>Math.max(.005,value))) as [number,number,number]};}
}
