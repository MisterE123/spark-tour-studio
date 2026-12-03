import * as THREE from 'three';
import {createAnchor} from '../shared/xr-follow.mjs';

/** The headset in the floor space of the rig: metres, and the heading in degrees (0 looks along -z, positive turns left). */
export interface XRHead{x:number;y:number;z:number;yaw:number}
export type XRAttachedOptions=NonNullable<Parameters<typeof createAnchor>[0]>;

const UP=new THREE.Vector3(0,1,0),turn=new THREE.Quaternion(),rigQuaternion=new THREE.Quaternion();

/**
 * A group that stays with the visitor in the room: the room anchor of shared/xr-follow.mjs
 * (plan T2) worked out in the rig's floor space, then carried through the rig into the world,
 * so a visitor moved to another place by a jump keeps it in front of them, in their own units.
 * The first placement after `restart` starts from the head, so the group is never seen anywhere else.
 */
export class XRAttached {
 readonly anchor:ReturnType<typeof createAnchor>&{frozen:boolean};
 private pending=true;
 private placed=false;
 constructor(readonly group:THREE.Group,options:XRAttachedOptions){this.anchor=createAnchor(options) as XRAttached['anchor'];}

 /** The next `place` starts from where the head is, and the group is hidden until then. */
 restart(){this.pending=true;this.placed=false;this.group.visible=false;}

 get isPlaced(){return this.placed;}

 /** Place the group for this frame. `hold` keeps it where it was in the room (the system menu has the headset). Returns whether it has a place yet. */
 place(rig:THREE.Object3D,head:XRHead|undefined,dt:number,hold=false){
  if(!head)return this.placed;
  let pose;
  if(this.pending){
   if(hold)return this.placed;
   pose=this.anchor.reset(head);this.pending=false;
  }else{
   this.anchor.frozen=hold;
   pose=this.anchor.update(head,dt);
  }
  rig.updateWorldMatrix(true,false);
  this.group.position.set(pose.x,pose.y,pose.z).applyMatrix4(rig.matrixWorld);
  rig.getWorldQuaternion(rigQuaternion);
  this.group.quaternion.copy(rigQuaternion).multiply(turn.setFromAxisAngle(UP,pose.yaw*Math.PI/180));
  this.group.scale.setScalar(rig.scale.x);
  this.group.updateMatrix();
  this.group.visible=true;this.placed=true;
  return true;
 }
}