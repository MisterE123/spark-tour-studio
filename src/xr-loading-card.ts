import * as THREE from 'three';
import type {SceneLoadState} from './runtime';
import {imagePanel, releaseUI} from './spatial-ui';
import {addSurface,button,rounded,text,wrap,type PanelSpace} from './wrist-panel';

/** The loading card (specs/vr-home README section 6): 1.04 x 0.48 m, read from 1.5 m, its centre 10 degrees below the eyes. */
export const LOADING_CARD={width:1.04,height:.48,distance:1.5,drop:.264,pixelsPerMetre:900,slowAfterMs:10000};
const SLOW_NOTE='Still loading. Large scenes can take a minute on this headset.';

type Face={name:string;phase:string;percent:string;fraction:number};

function faceOf(state:SceneLoadState):Face{
 const found=/(\d+)\s*%/.exec(state.phase),percent=found?Math.min(100,Number(found[1])):undefined,steps=Math.max(1,state.total);
 return {name:state.name,phase:state.phase.replace(/\s*[·.\-–]*\s*\d+\s*%/,'').trim(),percent:percent===undefined?'':`${percent} %`,
  fraction:Math.max(0,Math.min(1,(state.completed+(percent??0)/100)/steps))};
}

/**
 * The card shown while a scene loads in VR (plan T3, issue #22). It is built once per scene and
 * changes in place after that: a new phase repaints one canvas and sets the width of the bar, so
 * a loading scene makes no geometry or picture requests per update. `XRAttached` keeps it with
 * the visitor; this class only draws. A cancel control is not here: it belongs to the plan's T3b.
 */
export class XRLoadingCard {
 readonly group=new THREE.Group();
 shownAt=0;
 sceneId='';
 slow?:THREE.Mesh;
 /** Chosen by the runtime: stop the load and go to the home. */
 onCancel:()=>void=()=>{};
 private face?:{ctx:CanvasRenderingContext2D;map:THREE.CanvasTexture;w:number;h:number};
 private fill?:THREE.Mesh;
 private on=false;
 private current:Face={name:'',phase:'',percent:'',fraction:0};
 private barWidth=0;

 constructor(){this.group.name='xr-loading-card';this.group.renderOrder=1;this.group.visible=false;}

 get shown(){return this.on;}

 /** Build the card for the scene this state is for. */
 show(state:SceneLoadState){
  this.hide();
  this.on=true;this.sceneId=state.sceneId;this.shownAt=performance.now();this.current=faceOf(state);
  const ppm=LOADING_CARD.pixelsPerMetre,W=Math.round(LOADING_CARD.width*ppm),H=Math.round(LOADING_CARD.height*ppm);
  const space:PanelSpace={width:W,height:H,pixelsPerUnit:ppm,radius:12};
  const pad=Math.round(.04*ppm),previewWidth=Math.round(.36*ppm),previewHeight=Math.round(.20*ppm),columnX=Math.round(.44*ppm),columnWidth=W-columnX-pad,barRight=110;
  addSurface(this.group,{x:0,y:0,w:W,h:H},ctx=>{
   rounded(ctx,W,H,34,'rgba(0,0,0,.66)');
   rounded(ctx,W,H,34,'rgba(30,34,38,.62)');
   const sheen=ctx.createLinearGradient(0,0,W,H);sheen.addColorStop(0,'rgba(255,255,255,.09)');sheen.addColorStop(1,'rgba(255,255,255,.012)');
   rounded(ctx,W,H,34,sheen,'rgba(255,255,255,.36)');
  },undefined,true,space);
  // the scene's picture, at the left, fitted to its box when it arrives
  const preview=imagePanel(state.cover||state.fallbackCover,previewWidth/ppm,previewHeight/ppm,()=>this.on&&this.sceneId===state.sceneId);
  preview.position.set((pad+previewWidth/2-W/2)/ppm,(H/2-pad-previewHeight/2)/ppm,.03);preview.renderOrder=105;this.group.add(preview);
  // the text column: name, phase and percentage in one canvas, repainted when they change
  const top=pad,column={x:columnX,y:top,w:columnWidth,h:Math.round(.40*ppm)};
  this.face={...addSurface(this.group,column,(ctx,w,h)=>this.paint(ctx,w,h,barRight),undefined,false,space),w:column.w,h:column.h};
  // the bar: a track and a fill whose width is its scale, pinned at the left
  const bar={x:columnX,y:top+244,w:columnWidth-barRight,h:12};
  addSurface(this.group,bar,(ctx,w,h)=>rounded(ctx,w,h,h/2,'rgba(255,255,255,.22)'),undefined,false,space);
  const fill=addSurface(this.group,bar,(ctx,w,h)=>rounded(ctx,w,h,h/2,'#aee1fb'),undefined,false,space).mesh;
  fill.geometry.translate(bar.w/ppm/2,0,0);fill.position.x-=bar.w/ppm/2;fill.position.z+=.005;this.fill=fill;this.barWidth=bar.w;
  // the note that comes up when loading takes long
  const note=addSurface(this.group,{x:pad,y:pad+previewHeight+Math.round(.02*ppm),w:previewWidth,h:130},(ctx,w)=>{
   wrap(ctx,SLOW_NOTE,w,28).slice(0,4).forEach((line,index)=>text(ctx,line,0,18+index*34,w,28,'#ccced1',500));
  },undefined,false,space).mesh;
  note.visible=false;this.slow=note;
  // Cancel, at the bottom right: 0.22 x 0.10 m, below the bar
  button(this.group,{x:W-pad-Math.round(.22*ppm),y:H-pad-Math.round(.10*ppm),w:Math.round(.22*ppm),h:Math.round(.10*ppm)},{label:'Cancel',action:()=>this.onCancel()},'horizontal',{...space,labelSize:32});
  this.applyFraction();
  return this;
 }

 /** The same scene, a new phase: change what is drawn, nothing else. A different scene builds a new card. */
 update(state:SceneLoadState){
  if(!this.on||state.sceneId!==this.sceneId){this.show(state);return;}
  const next=faceOf(state),last=this.current;
  if(next.name===last.name&&next.phase===last.phase&&next.percent===last.percent&&next.fraction===last.fraction)return;
  this.current=next;
  if(this.face&&(next.name!==last.name||next.phase!==last.phase||next.percent!==last.percent)){
   this.paint(this.face.ctx,this.face.w,this.face.h,110);this.face.map.needsUpdate=true;
  }
  this.applyFraction();
 }

 /** Called every frame: the slow-loading note comes up after ten seconds. */
 tick(now:number){if(this.slow&&!this.slow.visible&&now-this.shownAt>=LOADING_CARD.slowAfterMs)this.slow.visible=true;}

 /** Tint the control the ray is on, as the home panel does. */
 highlight(object?:THREE.Object3D){
  for(const child of this.group.children)if(child instanceof THREE.Mesh&&child.userData.action)(child.material as THREE.MeshBasicMaterial).color.set(child===object?'#bfdaed':'#ffffff');
 }

 hide(){
  this.on=false;this.sceneId='';this.face=undefined;this.fill=undefined;this.slow=undefined;this.group.visible=false;
  for(const child of [...this.group.children])releaseUI(child);
 }

 private applyFraction(){
  if(!this.fill)return;
  const fraction=this.current.fraction;this.fill.visible=fraction>0;this.fill.scale.x=Math.max(fraction,.001);
 }

 private paint(ctx:CanvasRenderingContext2D,w:number,h:number,barRight:number){
  ctx.clearRect(0,0,w,h);
  text(ctx,'LOADING',0,16,w,27,'#ccced1',650);
  const lines=wrap(ctx,this.current.name,w,54),shown=lines.slice(0,2);
  shown.forEach((line,index)=>text(ctx,index===1&&lines.length>2?line+'…':line,0,70+index*54,w,54,'#f5f5f5',700));
  text(ctx,this.current.phase,0,194,w,32,'#ccced1',500);
  if(this.current.percent)text(ctx,this.current.percent,w-barRight+16,250,barRight-16,32,'#f5f5f5',600);
 }
}