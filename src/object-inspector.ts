import * as THREE from 'three';

export type ObjectInspectionStatus='loading'|'ready'|'error';

const maxPitch=Math.PI/2-.05;
const xrOffset=new THREE.Vector3(.43,.04,-1.35);

export class ObjectInspection {
 private readonly center=new THREE.Vector3();
 private readonly anchor=new THREE.Vector3();
 private readonly xrOrientation=new THREE.Quaternion();
 private readonly forward=new THREE.Vector3();
 private readonly angles=new THREE.Euler(0,0,0,'YXZ');
 private radius=0;
 private yaw=0;
 private pitch=0;
 private magnification=1;
 private xrUnit=1;
 private poseRevision=0;

 get revision(){return this.poseRevision;}

 setBounds(bounds:THREE.Box3){
  const {min,max}=bounds;
  const radius=Math.hypot(max.x-min.x,max.y-min.y,max.z-min.z)/2;
  if(bounds.isEmpty()||!Number.isFinite(radius)){
   if(this.radius){this.radius=0;++this.poseRevision;}
   return false;
  }
  const x=.5*min.x+.5*max.x,y=.5*min.y+.5*max.y,z=.5*min.z+.5*max.z;
  // Keep the frame usable even when the file contains a single center.
  const nextRadius=radius||.05;
  if(this.radius!==nextRadius||this.center.x!==x||this.center.y!==y||this.center.z!==z){
   this.radius=nextRadius;
   this.center.set(x,y,z);
   ++this.poseRevision;
  }
  return true;
 }

 orbit(yawRadians:number,pitchRadians:number){
  if(!Number.isFinite(yawRadians)||!Number.isFinite(pitchRadians))return;
  const yaw=(this.yaw+yawRadians)%(2*Math.PI);
  const pitch=THREE.MathUtils.clamp(this.pitch+pitchRadians,-maxPitch,maxPitch);
  if(this.yaw===yaw&&this.pitch===pitch)return;
  this.yaw=yaw;
  this.pitch=pitch;
  ++this.poseRevision;
 }

 zoom(factor:number,limit=2.8){
  if(!Number.isFinite(factor)||factor<=0)return;
  const next=THREE.MathUtils.clamp(this.magnification*factor,.45,limit);
  if(this.magnification===next)return;
  this.magnification=next;
  ++this.poseRevision;
 }

 reset(){
  if(!this.yaw&&!this.pitch&&this.magnification===1)return;
  this.yaw=0;
  this.pitch=0;
  this.magnification=1;
  ++this.poseRevision;
 }

 applyDesktop(camera:THREE.PerspectiveCamera,object:THREE.Object3D,width:number,height:number){
  if(!this.radius||width<=0||height<=0||!Number.isFinite(width)||!Number.isFinite(height))return false;
  const aspect=width/height;
  const vertical=THREE.MathUtils.degToRad(camera.fov)/2;
  const horizontal=Math.atan(Math.tan(vertical)*aspect);
  const distance=Math.max(1.16,1.22/(Math.sin(Math.min(vertical,horizontal))*this.magnification));
  if(camera.aspect!==aspect){camera.aspect=aspect;camera.updateProjectionMatrix();}
  camera.position.set(0,0,distance);
  camera.updateMatrixWorld();
  this.orient(object);
  this.place(object,1/this.radius);
  return true;
 }

 placeXR(head:THREE.Vector3,rotation:THREE.Quaternion,unit:number){
  this.xrUnit=unit;
  this.anchor.copy(xrOffset).multiplyScalar(unit).applyQuaternion(rotation).add(head);
  this.forward.set(0,0,-1).applyQuaternion(rotation);
  const yaw=Math.hypot(this.forward.x,this.forward.z)>1e-4?Math.atan2(-this.forward.x,-this.forward.z):0;
  this.xrOrientation.setFromEuler(this.angles.set(0,yaw,0));
  ++this.poseRevision;
 }

 applyXR(object:THREE.Object3D){
  if(!this.radius)return false;
  this.orient(object);
  object.quaternion.premultiply(this.xrOrientation);
  this.place(object,.30*this.xrUnit*Math.min(1.65,this.magnification)/this.radius,this.anchor);
  return true;
 }

 private orient(object:THREE.Object3D){
  object.quaternion.setFromEuler(this.angles.set(this.pitch,this.yaw,0));
 }

 private place(object:THREE.Object3D,scale:number,anchor?:THREE.Vector3){
  object.scale.setScalar(scale);
  object.position.copy(this.center).multiplyScalar(-scale).applyQuaternion(object.quaternion);
  if(anchor)object.position.add(anchor);
  object.updateMatrixWorld(true);
 }
}
