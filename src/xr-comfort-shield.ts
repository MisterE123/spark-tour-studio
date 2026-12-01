import {Mesh,PlaneGeometry} from 'three';
import {MeshBasicNodeMaterial} from 'three/webgpu';
import {cameraViewport,float,positionGeometry,smoothstep,uniform,uv,vec2,vec4} from 'three/tsl';

export class XrComfortShield {
 readonly mesh:Mesh<PlaneGeometry,MeshBasicNodeMaterial>;
 private readonly opacity=uniform(0);
 private moving=false;
 private transitionTime=0;
 private strength=0;

 constructor(){
  const material=new MeshBasicNodeMaterial({color:0,transparent:true,depthTest:false,depthWrite:false,toneMapped:false});
  // Each eye gets the same clear center in its own viewport, independent of the rig and current headset pose.
  material.vertexNode=vec4(positionGeometry.xy,.5,1);
  const aspect=cameraViewport.z.div(cameraViewport.w).clamp(.8,1.25).sqrt();
  const radius=uv().mul(2).sub(1).mul(vec2(aspect,float(1).div(aspect))).length();
  material.opacityNode=this.opacity.mul(smoothstep(.49,.99,radius));
  this.mesh=new Mesh(new PlaneGeometry(2,2),material);
  this.mesh.name='xr-comfort-shield';
  this.mesh.frustumCulled=false;
  this.mesh.renderOrder=-1;
  this.mesh.visible=false;
  this.mesh.raycast=()=>{};
 }

 reset(){
  this.moving=false;
  this.transitionTime=0;
  this.strength=0;
  this.opacity.value=0;
  this.mesh.visible=false;
 }

 update(speed:number,angularSpeed:number,dt:number){
  if(dt<=0)return;
  // Translation is in headset meters per second and rotation in radians per second.
  // Require sustained motion to engage and use lower thresholds to release.
  const moving=this.moving?speed>=.12||angularSpeed>=.15:speed>=.24||angularSpeed>=.28;
  if(moving===this.moving)this.transitionTime=0;
  else if((this.transitionTime+=dt)>=(moving?.035:.065)){
   this.moving=moving;
   this.transitionTime=0;
  }
  this.strength=this.moving?Math.min(1,this.strength+dt/.18):Math.max(0,this.strength-dt/.30);
  this.opacity.value=.98*this.strength*this.strength*(3-2*this.strength);
  this.mesh.visible=this.opacity.value>0;
 }
}
