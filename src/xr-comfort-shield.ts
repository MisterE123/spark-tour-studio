import {Mesh,PlaneGeometry} from 'three';
import {MeshBasicNodeMaterial} from 'three/webgpu';
import {cameraViewport,float,positionGeometry,smoothstep,uniform,uv,vec2,vec4} from 'three/tsl';

export class XrComfortShield {
 readonly mesh:Mesh<PlaneGeometry,MeshBasicNodeMaterial>;
 private readonly opacity=uniform(0);

 constructor(){
  const material=new MeshBasicNodeMaterial({color:0,transparent:true,depthTest:false,depthWrite:false,toneMapped:false});
  // Each eye gets the same clear center in its own viewport, independent of the rig and current headset pose.
  material.vertexNode=vec4(positionGeometry.xy,.5,1);
  const aspect=cameraViewport.z.div(cameraViewport.w).clamp(.8,1.25).sqrt();
  const radius=uv().mul(2).sub(1).mul(vec2(aspect,float(1).div(aspect))).length();
  material.opacityNode=this.opacity.mul(smoothstep(.55,1.1,radius));
  this.mesh=new Mesh(new PlaneGeometry(2,2),material);
  this.mesh.name='xr-comfort-shield';
  this.mesh.frustumCulled=false;
  this.mesh.renderOrder=-1;
  this.mesh.visible=false;
  this.mesh.raycast=()=>{};
 }

 update(moving:boolean,dt=0){
  this.opacity.value=moving?Math.min(.78,this.opacity.value+Math.max(0,dt)*7.8):0;
  this.mesh.visible=this.opacity.value>0;
 }
}
