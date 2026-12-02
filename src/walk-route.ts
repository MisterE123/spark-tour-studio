import * as THREE from 'three';
import {walkingRibbonSamples} from '../shared/walking-path.mjs';

type Point={x:number;y:number;z:number};

/** How near, horizontally, the walker has to come to a point of the route for it to count as reached. */
const REACHED=.15;
/** How long the mark at a spot that cannot be walked to stays, in milliseconds. */
const REFUSAL_MS=900;

/**
 * The route a visitor walks after clicking a spot: the points still ahead,
 * the ribbon drawn along it, and the mark shown where a click led nowhere.
 * The path itself comes from `findPath` on the voxel collision; this holds it
 * and hands the runtime the direction to walk in.
 */
export class WalkRoute {
 /** Points still to reach, nearest first. Empty when no route is being walked. */
 points:THREE.Vector3[]=[];
 /** The ribbon along the route, while there is one. */
 line?:THREE.Mesh;
 /** Whether the desktop view still turns along the route. Deliberate looking around ends it for this walk. */
 followView=true;
 private lookDistance=0;
 /** The point of the route last reached, or its start: where the leg being walked began. */
 private from?:THREE.Vector3;
 private refusal?:{mesh:THREE.Mesh;until:number};
 constructor(private overlay:THREE.Scene){}
 get active(){return this.points.length>0;}

 /** Walk a path: feet positions from where the visitor stands to the destination. */
 follow(path:Point[]){
  this.cancel();
  if(path.length<2)return;
  // the first point is where the visitor already is
  this.points=path.slice(1).map(point=>new THREE.Vector3(point.x,point.y,point.z));
  this.from=new THREE.Vector3(path[0].x,path[0].y,path[0].z);
  this.draw(path);
 }

 // Tiny pointer jitter should not stop route steering. Deliberate looking takes
 // over for this walk.
 look(dx:number,dy:number){
  if(!this.points.length)return;
  this.lookDistance+=Math.hypot(dx,dy);
  if(this.lookDistance>=12)this.followView=false;
 }

 /** Horizontal direction and distance from the feet to the next point of the route, or null when it has ended. */
 direction(feet:Point){
  while(this.points.length){
   const next=this.points[0],from=this.from;
   let reached=Math.hypot(next.x-feet.x,next.z-feet.z)<REACHED;
   // A corner of the route counts as turned once the walker is past it along the leg, even
   // if collision carried it wide of the point itself. The destination has to be reached.
   if(!reached&&from&&this.points.length>1){const ax=next.x-from.x,az=next.z-from.z,length=ax*ax+az*az;reached=length>0&&((feet.x-from.x)*ax+(feet.z-from.z)*az)/length>=1;}
   if(!reached)break;
   this.from=this.points.shift();
  }
  if(!this.points.length){if(this.line)this.cancel();return null;}
  return new THREE.Vector3(this.points[0].x-feet.x,0,this.points[0].z-feet.z);
 }

 /** Length of the route still ahead of the feet, measured on the ground plan. */
 remaining(feet:Point){
  let length=0,from:Point=feet;
  for(const point of this.points){length+=Math.hypot(point.x-from.x,point.z-from.z);from=point;}
  return length;
 }

 /** Mark a clicked spot that has no route to it. The mark fades by itself, on the clock of the frames given to `update`. */
 refuse(point:Point,time:number){
  this.clearRefusal();
  const mesh=new THREE.Mesh(new THREE.RingGeometry(.11,.17,32),new THREE.MeshBasicMaterial({color:0xff665e,transparent:true,opacity:.9,side:THREE.DoubleSide,depthTest:false,depthWrite:false}));
  mesh.name='walking-refusal';mesh.rotation.x=-Math.PI/2;mesh.position.set(point.x,point.y+.04,point.z);mesh.renderOrder=10;
  this.overlay.add(mesh);this.refusal={mesh,until:time+REFUSAL_MS};
 }

 /** Once a frame: fades the mark of a refused click. */
 update(time:number){
  const refusal=this.refusal;if(!refusal)return;
  const left=(refusal.until-time)/REFUSAL_MS;
  if(left<=0)this.clearRefusal();else (refusal.mesh.material as THREE.MeshBasicMaterial).opacity=.9*Math.min(1,left*2);
 }

 cancel(){
  this.points=[];this.from=undefined;this.lookDistance=0;this.followView=true;
  if(this.line){this.line.removeFromParent();this.line.geometry.dispose();(this.line.material as THREE.Material).dispose();this.line=undefined;}
 }

 dispose(){this.cancel();this.clearRefusal();}

 private clearRefusal(){
  const refusal=this.refusal;if(!refusal)return;
  refusal.mesh.removeFromParent();refusal.mesh.geometry.dispose();(refusal.mesh.material as THREE.Material).dispose();this.refusal=undefined;
 }

 private draw(path:Point[]){
  const samples=walkingRibbonSamples(path),vertices:number[]=[],indices:number[]=[];
  for(let i=0;i<samples.length;i++){
   const before=samples[Math.max(0,i-1)],after=samples[Math.min(samples.length-1,i+1)],side=new THREE.Vector3(after.z-before.z,0,before.x-after.x).normalize().multiplyScalar(.23);
   for(const sign of [-1,1])vertices.push(samples[i].x+side.x*sign,samples[i].y+.045,samples[i].z+side.z*sign);
   if(i){const k=i*2;indices.push(k-2,k-1,k,k-1,k+1,k);}
  }
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));geometry.setIndex(indices);
  this.line=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.28,side:THREE.DoubleSide,depthTest:false,depthWrite:false}));
  this.line.name='walking-path';this.line.renderOrder=10;this.overlay.add(this.line);
 }
}
