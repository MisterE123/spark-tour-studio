import * as THREE from 'three';
import {compileSelection,sceneMatrix,volumeMatrix} from '../shared/collision-selection.mjs';
import {boxWallPosition,resizeBall,resizeBoxWall} from '../shared/box-walls.mjs';
import type {CollisionVolume,TourScene} from './model';
import type {SplatAssetGroup} from './rendering/backend';


import {Line2NodeMaterial,MeshBasicNodeMaterial} from 'three/webgpu';
import {LineSegments2} from 'three/addons/lines/webgpu/LineSegments2.js';
import {LineSegmentsGeometry} from 'three/addons/lines/LineSegmentsGeometry.js';
import {attribute,cameraPosition,clamp,float,vec3,varying} from 'three/tsl';
import {classifyOutline,floorOutline,frameSegments,groundLevel,handlePlacement,walkingStart} from '../shared/collision-outline.mjs';

type Segment=[THREE.Vector3,THREE.Vector3];
type Capsule={height:number};
type Face={axis:number;sign:number;ball:boolean};
type Placement={position:THREE.Vector3};
const AXIS_X=new THREE.Vector3(1,0,0);
type LineBatch={positions:number[];colors:number[];alphas:number[];centres:number[];radii:number[]};
type Paint={width:number;order:number;fade?:boolean};
const styles:Record<string,Paint>={
 casing:{width:5.5,order:474},core:{width:2.5,order:476},
 selectedCasing:{width:8,order:477},selectedWhite:{width:5,order:478},selectedCore:{width:2.25,order:479},
 dashCasing:{width:3,order:474},dashes:{width:1.25,order:476},selectedDashes:{width:1.75,order:479},
 hoverCasing:{width:6.5,order:474},hoverCore:{width:3.25,order:476},
 hoverDashes:{width:1.25,order:476},hoverFrame:{width:1.5,order:473,fade:true},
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

const screenA=new THREE.Vector3(),screenB=new THREE.Vector3();
const segmentPx=(x:number,y:number,ax:number,ay:number,bx:number,by:number)=>{
 const dx=bx-ax,dy=by-ay,length=dx*dx+dy*dy;
 const t=length?THREE.MathUtils.clamp(((x-ax)*dx+(y-ay)*dy)/length,0,1):0;
 return Math.hypot(x-ax-t*dx,y-ay-t*dy);
};
function projectAlong(a:THREE.Vector3,b:THREE.Vector3,camera:THREE.PerspectiveCamera){
 // Clip before projecting. A line behind the eye must not jump across the viewport.
 screenA.copy(a).applyMatrix4(camera.matrixWorldInverse);screenB.copy(b).applyMatrix4(camera.matrixWorldInverse);
 const near=-camera.near;
 if(screenA.z>near&&screenB.z>near)return false;
 if(screenA.z>near)screenA.lerp(screenB,(near-screenA.z)/(screenB.z-screenA.z));
 else if(screenB.z>near)screenB.lerp(screenA,(near-screenB.z)/(screenA.z-screenB.z));
 screenA.applyMatrix4(camera.projectionMatrix);screenB.applyMatrix4(camera.projectionMatrix);
 return true;
}
function containsFootprint(points:THREE.Vector3[],x:number,z:number){
 let inside=false;
 for(let i=0,j=points.length-1;i<points.length;j=i++){
  const a=points[i],b=points[j];
  if((a.z>z)!==(b.z>z)&&x<(b.x-a.x)*(z-a.z)/(b.z-a.z)+a.x)inside=!inside;
 }
 return inside;
}
function footprintArea(points:THREE.Vector3[]){
 if(points.length<3)return 0;
 // Translate first: imported scans can be very far from the scene origin.
 const o=points[0];let twice=0;
 for(let i=1;i<points.length-1;i++){const a=points[i],b=points[i+1];twice+=(a.x-o.x)*(b.z-o.z)-(b.x-o.x)*(a.z-o.z);}
 return Math.abs(twice)*.5;
}
export function pickCollisionOutline(outlines:ReadonlyMap<string,THREE.Vector3[]>,camera:THREE.PerspectiveCamera,ray:THREE.Ray,ndc:THREE.Vector2,width:number,height:number){
 const w=width/2,h=height/2,x=ndc.x*w,y=ndc.y*h;
 let closest:string|undefined,closestPx=10,closestDepth=Infinity,insideId:string|undefined,smallest=Infinity;
 for(const [id,points] of outlines){
  for(let i=0;i<points.length;i++){
   const a=points[i],b=points[(i+1)%points.length];
   if(!projectAlong(a,b,camera))continue;
   const dist=segmentPx(x,y,screenA.x*w,screenA.y*h,screenB.x*w,screenB.y*h);
   const depth=Math.min(a.distanceToSquared(ray.origin),b.distanceToSquared(ray.origin));
   if(dist<closestPx-1e-5||(dist<=closestPx+1e-5&&depth<closestDepth)){
    closest=id;closestPx=dist;closestDepth=depth;
   }
  }
  // Plane of the actual outline, not the bounding box. Floating tilted bases
  // are planar too; their XZ winding still determines the footprint.
  if(points.length<3)continue;
  const plane=new THREE.Plane().setFromCoplanarPoints(points[0],points[1],points[2]);
  const hit=ray.intersectPlane(plane,new THREE.Vector3());
  if(hit&&containsFootprint(points,hit.x,hit.z)){
   const area=footprintArea(points);
   if(area>1e-8&&area<smallest){insideId=id;smallest=area;}
  }
 }
 return closest??insideId;
}

function fillPolygon(target:FenceBatch,points:THREE.Vector3[],colour:THREE.Color,opacity:number){
 for(let i=1;i<points.length-1;i++)for(const p of [points[0],points[i],points[i+1]]){
  target.positions.push(p.x,p.y,p.z);target.colors.push(colour.r,colour.g,colour.b);target.alphas.push(opacity);
 }
}
class CollisionAreaVisuals {
 readonly group=new THREE.Group();
 readonly outlines=new Map<string,THREE.Vector3[]>();
 private readonly lineMaterials=new Map<string,Line2NodeMaterial>();
 private fenceMaterial?:MeshBasicNodeMaterial;
 constructor(){this.group.name='collision-area-visuals';}
 clear(disposeMaterials=false){
  this.outlines.clear();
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
  object.name=name;object.renderOrder=name==='selectedFence'?472:name==='hoverFill'?470:471;this.group.add(object);
 }
 rebuild(scene:TourScene,capsule:Capsule,volumes:CollisionVolume[],selected:string,showCollision:boolean,hoverId:string,hoverFace?:Face){
  this.clear();
  const batches=new Map<string,LineBatch>();
  const lines=(name:string)=>{let data=batches.get(name);if(!data){data=batch();batches.set(name,data);}return data;};
  const fences:FenceBatch={positions:[],colors:[],alphas:[]},selectedFence:FenceBatch={positions:[],colors:[],alphas:[]},fill:FenceBatch={positions:[],colors:[],alphas:[]};
  const transform=scene.transform,level=groundLevel(scene,volumes,capsule),matrix=sceneMatrix(transform);
  const inverse=matrix.clone().invert(),local=new THREE.Vector3();
  const indexed=volumes.map(volume=>{
   const box=volume.type==='ball'?new THREE.Box3(new THREE.Vector3(-1,-1,-1),new THREE.Vector3(1,1,1))
    :new THREE.Box3(new THREE.Vector3(-.5,-.5,-.5),new THREE.Vector3(.5,.5,.5));
   return {volume,bounds:box.applyMatrix4(matrix.clone().multiply(volumeMatrix(volume)))};
  });
  const bounds=new THREE.Box3();
  for(const volume of volumes){
   const color=new THREE.Color(volume.operation==='add'?0x6eedc5:0xf59c94),active=selected===volume.id,hovered=hoverId===volume.id;
   const outline=floorOutline(volume,transform,level);
   this.outlines.set(volume.id,outline.points);
   const size=Math.max(.0001,(volume.type==='ball'?2*volume.size[0]:Math.max(...volume.size))*transform.scale);
   // Only volumes that can touch the sampled outline enter the inner loop.
   bounds.setFromPoints(outline.points).expandByScalar(Math.max(.02,size*.002)+size*1e-6);
   const sample=compileSelection(indexed.filter(item=>item.bounds.intersectsBox(bounds)).map(item=>item.volume));
   const {edge,inner}=classifyOutline(outline,(x:number,y:number,z:number)=>{
    local.set(x,y,z).applyMatrix4(inverse);return sample(local.x,local.y,local.z);
   },size) as {edge:Segment[];inner:Segment[]};
   const rim=mergeStraight(edge);
   if(hovered){
    fillPolygon(fill,outline.points,color,.12);
    if(hoverFace&&!hoverFace.ball&&volume.type==='box'){
     const {axis,sign}=hoverFace,u=(axis+1)%3,v=(axis+2)%3,world=matrix.clone().multiply(volumeMatrix(volume));
     const points=[[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]].map(([a,b])=>new THREE.Vector3().setComponent(axis,sign*.5).setComponent(u,a).setComponent(v,b).applyMatrix4(world));
     fillPolygon(fill,points,color,.16);
    }
   }
   append(lines(active?'selectedCasing':hovered?'hoverCasing':'casing'),rim,dark,.72);
   if(active)append(lines('selectedWhite'),rim,white,1);
   append(lines(active?'selectedCore':hovered?'hoverCore':'core'),rim,color,1);
   const dashed=dashSegments(mergeStraight(inner),size);
   append(lines('dashCasing'),dashed,dark,.72*(active ? .95:hovered ? .8:.55));
   append(lines(active?'selectedDashes':hovered?'hoverDashes':'dashes'),dashed,color,active ? .95:hovered ? .8:.55);
   if(showCollision&&!active)continue;
   if(outline.grounded)fenceStrip(active?selectedFence:fences,rim,color,active ? .32:hovered ? .28:.20);
   const centre=new THREE.Vector3(...volume.position).applyMatrix4(matrix);
   const radius=Math.max(.0001,(volume.type==='ball'?volume.size[0]:Math.hypot(...volume.size)/2)*transform.scale);
   const frame=frameSegments(volume,transform,level) as Segment[];
   if(active)append(lines('selectedFrameCasing'),frame,dark,.72,centre,radius);
   append(lines(active?'selectedFrame':hovered?'hoverFrame':'frame'),frame,color,active?1:hovered ? .85:.55,centre,radius);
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
  this.fence('hoverFill',fill);this.fence('fence',fences);this.fence('selectedFence',selectedFence);
 }
}

export class CollisionSelectionLayer {
 readonly group=new THREE.Group();
 readonly shapes=new THREE.Group();private faces=new THREE.Group();private signature='';private mesh?:SplatAssetGroup;private volumes:CollisionVolume[]=[];selected='';
 private tintSignature='';
 private readonly area=new CollisionAreaVisuals();
 private areaVolumes:CollisionVolume[]=[];
 private areaScene?:TourScene;
 private areaHeight=0;
 private areaLevel:number|null=null;
 private hoverId='';
 private hoverHandle?:THREE.Object3D;
 boxHandles=true;
 private lastHandlePlacement?:{scene:TourScene;volume:CollisionVolume;level:number|null;focus:THREE.Vector3};
 private areaCollider=false;
 private areaDirty=true;
 syncArea(scene:TourScene,capsule:Capsule,showCollision:boolean,visible:boolean){
  this.area.group.visible=visible;this.faces.visible=visible;
  if(!visible)return;
  if(!this.areaDirty&&this.areaScene===scene&&this.areaHeight===capsule.height&&this.areaCollider===showCollision)return;
  this.areaScene=scene;this.areaHeight=capsule.height;this.areaCollider=showCollision;this.areaDirty=false;
  this.areaLevel=groundLevel(scene,this.areaVolumes,capsule);
  this.area.rebuild(scene,capsule,this.areaVolumes,this.selected,showCollision,this.hoverId,this.hoverHandle?.userData.collisionFace as Face|undefined);
 }
 constructor(){this.group.name='collision-selection';this.group.add(this.shapes,this.faces);}
 mountHandles(overlay:THREE.Scene){overlay.add(this.faces,this.area.group);this.faces.matrixAutoUpdate=false;this.syncHandles();}
 syncHandles(){if(!this.faces.matrixAutoUpdate){this.group.updateWorldMatrix(true,false);this.faces.matrix.copy(this.group.matrixWorld);this.faces.updateMatrixWorld(true);}}
 private remove(object:THREE.Object3D){object.traverse(child=>{if(child instanceof THREE.Mesh||child instanceof THREE.Line){child.geometry.dispose();(child.material as THREE.Material).dispose();}});object.removeFromParent();}
 private releaseTint(){this.mesh?.setSelection([]);this.tintSignature='';}
 clear(){this.signature='';this.area.clear(true);this.area.group.visible=false;this.areaVolumes=[];this.areaScene=undefined;this.areaLevel=null;this.hoverId='';this.hoverHandle=undefined;this.lastHandlePlacement=undefined;this.areaDirty=true;for(const group of [this.shapes,this.faces])for(const child of [...group.children])this.remove(child);this.releaseTint();this.mesh=undefined;this.volumes=[];}
 private pose(object:THREE.Object3D,volume:CollisionVolume){volumeMatrix(volume).decompose(object.position,object.quaternion,object.scale);object.updateMatrixWorld(true);}
 rebuild(volumes:CollisionVolume[],mesh?:SplatAssetGroup,selected='',resize=true){
  this.selected=selected;const signature=JSON.stringify([volumes,selected,resize]);
  if(mesh!==this.mesh){this.releaseTint();this.mesh=mesh;this.signature='';}
  if(signature===this.signature)return this.shapes.children.find(child=>child.name===selected);
  this.signature=signature;this.lastHandlePlacement=undefined;this.volumes=volumes;this.areaVolumes=volumes;this.areaDirty=true;
  const ids=new Set(volumes.map(volume=>volume.id));
  for(const object of [...this.shapes.children])if(!ids.has(object.name)||volumes.find(volume=>volume.id===object.name)?.type!==object.userData.collisionVolume.type)this.remove(object);
  for(const volume of volumes){
   let object=this.shapes.children.find(child=>child.name===volume.id);
   if(!object){
    object=new THREE.Group();object.name=volume.id;
    this.shapes.add(object);
   }
   object.userData.collisionVolume=volume;this.pose(object,volume);
  }

  const chosen=resize?volumes.find(v=>v.id===selected):undefined;
  const handles=chosen?.type==='box'?Array.from({length:6},(_,i)=>({axis:Math.floor(i/2),sign:i%2===0?-1:1,ball:false}))
   :chosen?[{axis:0,sign:1,ball:true}]:[];
  const keyFor=(face:Face)=>chosen?chosen.id+'-wall-'+face.axis+'-'+face.sign+(face.ball?'-ball':''):'';
  const names=new Set(handles.map(keyFor));
  for(const node of [...this.faces.children])if(!names.has(node.name))this.remove(node);
  if(chosen)for(const face of handles){
   const {axis,sign,ball}=face,name=keyFor(face);
   let node=this.faces.children.find(child=>child.name===name);
   if(!node){
    node=new THREE.Group();node.name=name;node.userData.collisionFace=face;
    const disc=new THREE.Group();
    for(const [radius,color,order] of [[.5,0x0b1614,502],[.39,0xffffff,503],[.12,0x0b1614,504]]){
     const part=new THREE.Mesh(new THREE.CircleGeometry(radius,20),new THREE.MeshBasicMaterial({color,depthTest:false,depthWrite:false,transparent:true,toneMapped:false}));
     part.renderOrder=order;disc.add(part);
    }
    node.add(disc);this.faces.add(node);
   }
   node.position.fromArray(ball?[chosen.position[0]+chosen.size[0],chosen.position[1],chosen.position[2]]:boxWallPosition(chosen,axis,sign));
   node.quaternion.setFromEuler(new THREE.Euler(...chosen.rotation,'YXZ'));node.userData.collisionVolume=chosen;
  }

  this.tint(volumes);return this.shapes.children.find(child=>child.name===selected);
 }

 sizeHandles(camera:THREE.PerspectiveCamera,height:number,dragging=false){
  this.syncHandles();
  const volume=this.volumes.find(v=>v.id===this.selected),scene=this.areaScene;
  const eye=camera.getWorldPosition(new THREE.Vector3()),direction=camera.getWorldDirection(new THREE.Vector3()),scale=this.faces.getWorldScale(new THREE.Vector3()).x;
  const angular=2*Math.tan(camera.getEffectiveFOV()*Math.PI/360)/Math.max(1,height);
  const centre=volume?this.group.localToWorld(new THREE.Vector3(...volume.position)):undefined;
  const width=volume?(volume.type==='ball'?2*volume.size[0]:Math.max(...volume.size))*scale:0;
  const distance=centre?centre.distanceTo(eye):0;
  const box=volume?.type==='box';
  // The whole-volume transform lives on the shape. Face controls remain
  // independent, even when the author hides them to reach a translation axis.
  const show=(!box||this.boxHandles)&&(dragging||!scene||width/Math.max(.001,distance*angular)>=(box?72:180));
  const handles=this.faces.children;
  // Only the ball has a free radial handle. A box always uses its six face centres.
  if(!dragging&&volume?.type==='ball'&&scene&&show){
   const level=this.areaLevel,travel=level!=null&&direction.y < -1e-6?(level-eye.y)/direction.y:Infinity;
   const focus=travel>=0&&travel<=2000?eye.clone().addScaledVector(direction,travel):new THREE.Vector3(eye.x,level??eye.y,eye.z);
   const previous=this.lastHandlePlacement;
   if(!previous||previous.scene!==scene||previous.volume!==volume||previous.level!==level||!previous.focus.equals(focus)){
    this.lastHandlePlacement={scene,volume,level,focus};
    const placements=handlePlacement(volume,scene.transform,level,focus) as Placement[];
    const node=handles[0];
    if(node&&placements[0]){
     node.position.copy(this.group.worldToLocal(placements[0].position.clone()));
     const radial=node.position.clone().sub(new THREE.Vector3(...volume.position)).normalize();
     node.quaternion.setFromUnitVectors(AXIS_X,radial);
    }
    this.faces.updateMatrixWorld(true);
   }
  }
  const depths=handles.map(h=>h.getWorldPosition(new THREE.Vector3()).sub(eye).dot(direction));
  const nearest=Math.min(...depths.filter(d=>d>camera.near));
  const worldFacing=camera.getWorldQuaternion(new THREE.Quaternion());
  for(let i=0;i<handles.length;i++){
   const node=handles[i],depth=depths[i],disc=node.children[0];
   node.visible=show&&depth>camera.near;
   if(!node.visible)continue;
   // In an axis-on view two faces can coincide exactly with the MOVE
   // gizmo. Keep the centre free, without sliding either handle along a face.
   if(node.visible&&box&&centre&&!dragging){
    const p=node.getWorldPosition(new THREE.Vector3()).project(camera),c=centre.clone().project(camera);
    if(Math.hypot((p.x-c.x)*camera.aspect,p.y-c.y)*height/2<15)node.visible=false;
   }
   const pixels=THREE.MathUtils.clamp(18*nearest/depth,12,22)*(node===this.hoverHandle?1.3:1);
   node.userData.pickRadius=Math.max(14,pixels/2);
   disc.scale.setScalar(pixels*angular*depth/Math.max(.0001,scale));
   disc.quaternion.copy(node.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(worldFacing));
  }
 }
 pickArea(camera:THREE.PerspectiveCamera,ray:THREE.Ray,pointer:THREE.Vector2,width:number,height:number){
  return pickCollisionOutline(this.area.outlines,camera,ray,pointer,width,height);
 }
 pickHandle(camera:THREE.PerspectiveCamera,pointer:THREE.Vector2,width:number,height:number){
  if(!this.faces.visible)return;
  let closest:THREE.Object3D|undefined,best=Infinity;
  for(const handle of this.faces.children){
   if(!handle.visible)continue;
   const p=handle.getWorldPosition(new THREE.Vector3()).project(camera);
   const distance=Math.hypot((p.x-pointer.x)*width/2,(p.y-pointer.y)*height/2);
   if(distance<best&&distance<=(handle.userData.pickRadius??14)){closest=handle;best=distance;}
  }
  return closest;
 }
 setHover(id:string,handle?:THREE.Object3D){
  if(this.hoverId===id&&this.hoverHandle===handle)return;
  this.hoverId=id;this.hoverHandle=handle;this.areaDirty=true;
 }

 wallHandles(){return this.faces.children;}
 private tint(volumes:CollisionVolume[]){
  if(!this.mesh)return;const signature=JSON.stringify(volumes);if(signature===this.tintSignature)return;
  if(!volumes.length){this.releaseTint();return;}
  this.mesh.setSelection(volumes);this.tintSignature=signature;
 }
 preview(object:THREE.Object3D,updateTint=true){
  const patch=this.patch(object);
  if(object.userData.collisionFace){const shape=this.shapes.children.find(o=>o.name===patch.id);if(shape)this.pose(shape,patch);}
  // Track translation, rotation and the five other faces during a wall
  // resize, even between the throttled selection-tint updates.
  for(const handle of this.faces.children){
   if(handle===object||handle.userData.collisionVolume.id!==patch.id)continue;
   const face=handle.userData.collisionFace as Face;
   if(face.ball){
    handle.position.copy(AXIS_X).applyQuaternion(handle.quaternion).multiplyScalar(patch.size[0]).add(object.position);
   }else{
    handle.position.fromArray(boxWallPosition(patch,face.axis,face.sign));
    handle.quaternion.setFromEuler(new THREE.Euler(...patch.rotation,'YXZ'));
   }
  }
  if(updateTint){this.areaVolumes=this.volumes.map(v=>v.id===patch.id?patch:v);this.areaDirty=true;this.tint(this.areaVolumes);}
 }
 patch(object:THREE.Object3D):CollisionVolume{const volume=object.userData.collisionVolume as CollisionVolume;if(object.userData.collisionFace){const {axis,sign,ball}=object.userData.collisionFace as Face;return (ball?resizeBall(volume,object.position.toArray(),AXIS_X.clone().applyQuaternion(object.quaternion).toArray()):resizeBoxWall(volume,axis,sign,object.position.toArray())) as CollisionVolume;}const euler=new THREE.Euler().setFromQuaternion(object.quaternion,'YXZ'),scale=object.scale.toArray(),radius=scale.reduce((value,next)=>Math.abs(next-volume.size[0])>Math.abs(value-volume.size[0])?next:value,scale[0]);return {...volume,position:object.position.toArray() as [number,number,number],rotation:[euler.x,euler.y,euler.z],size:(volume.type==='ball'?Array(3).fill(Math.max(.005,radius)):scale.map(value=>Math.max(.005,value))) as [number,number,number]};}
}
