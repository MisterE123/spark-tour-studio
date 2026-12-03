import * as THREE from 'three';
import {hemisphereMaterial} from './background';
import {releaseUI} from './spatial-ui';

/** The default gradient, as the plain background of a solid scene (specs/vr-home README sections 4 and 7). */
export const XR_SHELL_TOP='#22323d';
export const XR_SHELL_BOTTOM='#0b151d';
const SPHERE_RADIUS=10,DISC_RADIUS=3,RING_RADIUS=1.6;

function floorTexture(){
 const size=512,canvas=document.createElement('canvas');canvas.width=canvas.height=size;
 const ctx=canvas.getContext('2d')!,centre=size/2;
 const fade=ctx.createRadialGradient(centre,centre,0,centre,centre,centre);
 fade.addColorStop(0,'rgba(150,190,205,.30)');fade.addColorStop(.55,'rgba(150,190,205,.18)');fade.addColorStop(1,'rgba(150,190,205,0)');
 ctx.fillStyle=fade;ctx.fillRect(0,0,size,size);
 ctx.beginPath();ctx.arc(centre,centre,centre*RING_RADIUS/DISC_RADIUS,0,Math.PI*2);
 ctx.strokeStyle='rgba(215,235,243,.62)';ctx.lineWidth=3;ctx.stroke();
 const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;return map;
}

/**
 * What surrounds a visitor who is in VR with no scene: the gradient all around and a floor disc
 * with a ring, both centred on the head. It looks the same from every position and heading.
 * Drawn in the overlay before every panel (group order below 0), ignoring the scene's depth.
 */
export class XRShell {
 readonly group=new THREE.Group();
 readonly sphere:THREE.Mesh;
 readonly disc:THREE.Mesh;
 constructor(top:THREE.ColorRepresentation=XR_SHELL_TOP,bottom:THREE.ColorRepresentation=XR_SHELL_BOTTOM){
  this.group.name='xr-shell';this.group.renderOrder=-1;this.group.visible=false;
  this.sphere=new THREE.Mesh(new THREE.SphereGeometry(SPHERE_RADIUS,32,16),hemisphereMaterial(top,bottom));
  this.sphere.name='xr-shell-gradient';this.sphere.frustumCulled=false;this.sphere.renderOrder=-20;
  this.disc=new THREE.Mesh(new THREE.CircleGeometry(DISC_RADIUS,64),new THREE.MeshBasicMaterial({map:floorTexture(),transparent:true,depthTest:false,depthWrite:false,toneMapped:false}));
  this.disc.name='xr-shell-floor';this.disc.rotation.x=-Math.PI/2;this.disc.frustumCulled=false;this.disc.renderOrder=-10;
  this.group.add(this.sphere,this.disc);
 }
 /** Centre both on the head; the floor disc is on the headset's floor under it. Sizes scale with the VR unit. */
 update(head:THREE.Vector3,floorY:number,unit:number){
  this.sphere.position.copy(head);this.sphere.scale.setScalar(unit);
  this.disc.position.set(head.x,floorY,head.z);this.disc.scale.setScalar(unit);
 }
 dispose(){releaseUI(this.group);}
}