import {Object3D,Raycaster,Vector2,Vector3} from 'three';
import type {TourRuntime} from './runtime';
import {measureDepth} from './rendering/radix/measure-depth';
import {distanceMeters} from '../shared/measurement.mjs';

export type RulerState={count:number;selected:number;meters?:number;approximate:boolean;message:string;pending:boolean};
export const emptyRuler:RulerState={count:0,selected:-1,approximate:false,message:'',pending:false};

// Transient scene-local anchors. A DOM overlay avoids rendering into captures.
export class Ruler {
 private points=[new Object3D(),new Object3D()];
 private coarse=[false,false];
 private count=0;
 private selected=-1;
 private generation=0;
 private scale=1;
 private pending=false;
 private request=0;
 private end:()=>void;
 private screen=[new Vector3(),new Vector3()];
 private lastPosition='';
 private message='';
 private ray=new Raycaster();

 constructor(private rt:TourRuntime,private overlay:HTMLDivElement,private notify:(s:RulerState)=>void){
  this.end=rt.beginRuler(this.click);
  rt.content.add(...this.points);
  rt.gizmo.addEventListener('objectChange',this.changed);
  this.draw();
 }
 private changed=()=>{
  this.message='';
  this.publish();
 };
 private publish(){
  const [a,b]=this.points;
  this.notify({count:this.count,selected:this.selected,message:this.message,pending:this.pending,
   approximate:this.coarse.some(Boolean),meters:this.count===2?distanceMeters(a.position.toArray(),b.position.toArray(),this.scale):undefined});
 }
 setScale(scale:number){
  if(this.scale===scale)return;
  this.scale=scale;this.generation++;this.pending=false;this.publish();
 }
 select(index:number){
  if(index<0||index>=this.count||this.pending)return;
  this.selected=index;
  this.rt.selectRulerPoint(this.points[index]);
  this.changed();
 }
 reset(){
  this.rt.selectRulerPoint();this.count=0;this.selected=-1;
  this.coarse.fill(false);this.message='';this.generation++;this.pending=false;this.publish();
 }
 cancelDrag(){
  if(!this.rt.gizmo.dragging)return false;
  this.rt.gizmo.reset();this.rt.gizmo.dragging=false;return true;
 }
 private click=async(event:PointerEvent)=>{
  if(this.pending||this.rt.blocked)return;
  const rt=this.rt,surface=rt.rulerSurface;
  if(!surface)return;
  const rect=rt.renderer.domElement.getBoundingClientRect();
  const x=event.clientX-rect.left,y=event.clientY-rect.top;
  for(let i=0;i<this.count;i++){
   const p=this.screen[i];
   if(p.z>0&&(Math.hypot(p.x-x,p.y-y)<12||Math.hypot(p.x-x-17,p.y-y+17)<12)){this.select(i);return;}
  }
  if(this.count===2)return;
  const ndc=new Vector2(2*x/rect.width-1,1-2*y/rect.height);
  this.ray.setFromCamera(ndc,rt.camera);
  const direction=rt.camera.getWorldDirection(new Vector3());
  const id=++this.generation;
  this.pending=true;this.message='';this.publish();
  const depth=await measureDepth(rt.backend,surface,ndc).catch(()=>undefined);
  if(id!==this.generation)return;
  if(surface!==rt.rulerSurface){this.reset();return;}
  this.pending=false;
  // The ray and forward vector are both from the instant of the click.
  const hit=depth===undefined?this.ray.intersectObject(surface,false)[0]?.point:
    depth===null?undefined:this.ray.ray.at(depth/this.ray.ray.direction.dot(direction),new Vector3());
  if(!hit||!hit.toArray().every(Number.isFinite)){
   this.message='No surface here. Click nearby, then use the arrows to refine.';this.publish();return;
  }
  const index=this.count++;
  this.points[index].position.copy(rt.content.worldToLocal(hit));
  this.coarse[index]=depth===undefined;
  this.select(index);
 };
 private draw=()=>{
  this.request=requestAnimationFrame(this.draw);
  const {camera,renderer}=this.rt;
  const w=renderer.domElement.clientWidth,h=renderer.domElement.clientHeight;
  const [a,b]=this.screen;
  for(let i=0;i<2;i++){
   const p=this.screen[i];
   if(i>=this.count){p.z=0;continue;}
   this.points[i].getWorldPosition(p).applyMatrix4(camera.matrixWorldInverse);
   if(p.z>=-camera.near){p.z=0;continue;}
   p.applyMatrix4(camera.projectionMatrix);
   p.set((1+p.x)*w/2,(1-p.y)*h/2,1);
  }
  const key=[a.x,a.y,a.z,b.x,b.y,b.z].join(',');
  if(this.lastPosition===key)return;
  this.lastPosition=key;
  const [line,markA,markB,label]=Array.from(this.overlay.children) as HTMLElement[];
  const place=(el:HTMLElement,p:Vector3)=>{
   el.hidden=!p.z;
   if(p.z)el.style.transform='translate('+p.x+'px,'+p.y+'px) translate(-50%,-50%)';
  };
  place(markA,a);place(markB,b);
  line.hidden=label.hidden=!(a.z&&b.z);
  if(line.hidden)return;
  line.style.width=Math.hypot(a.x-b.x,a.y-b.y)+'px';
  line.style.transform='translate('+a.x+'px,'+a.y+'px) rotate('+Math.atan2(b.y-a.y,b.x-a.x)+'rad)';
  place(label,new Vector3((a.x+b.x)/2,(a.y+b.y)/2-22,1));
 };
 dispose(){
  this.generation++;cancelAnimationFrame(this.request);
  this.rt.gizmo.removeEventListener('objectChange',this.changed);
  this.end();this.rt.content.remove(...this.points);
 }
}
