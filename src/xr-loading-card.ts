import * as THREE from 'three';
import type {SceneLoadState} from './runtime';
import {imagePanel, releaseUI} from './spatial-ui';
import {drawMaterialSymbol} from './material-symbols';
import {addSurface,button,rounded,text,wrap,type PanelSpace} from './wrist-panel';
import {fadeStereo,stereoCardMaterial,stereoCardTexture,stereoPictures} from './xr-stereo-card';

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
 /** The scene the card was last shown for, kept through `hide`, so a failure can keep the loading card's place. */
 lastSceneId='';
 /** What the failure card says, while it is shown (the check reads it). */
 failure?:{title:string;body:string;unsupported:boolean};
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
  const preview=imagePanel(state.cover||state.fallbackCover,previewWidth/ppm,previewHeight/ppm,()=>this.on&&this.sceneId===state.sceneId&&!preview.userData.stereo);
  preview.position.set((pad+previewWidth/2-W/2)/ppm,(H/2-pad-previewHeight/2)/ppm,.03);preview.renderOrder=105;this.group.add(preview);
  // The scene's stereo preview, when it has one and it arrives (README section 6): the same picture with depth, each eye its half.
  if(state.stereo)void stereoPictures.get(state.stereo).then(image=>{
   if(!image||!preview.parent||!this.on||this.sceneId!==state.sceneId)return;
   const pair=stereoCardTexture(image,{w:previewWidth,h:previewHeight,imageH:previewHeight,radius:8},()=>{},()=>{}),flat=preview.material;
   preview.userData.stereo=state.stereo;preview.geometry.dispose();preview.geometry=new THREE.PlaneGeometry(previewWidth/ppm,previewHeight/ppm);
   (preview as THREE.Mesh).material=stereoCardMaterial(flat.map??new THREE.Texture(),pair.map,pair.width);flat.map=null;flat.dispose();
  });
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

 /** The failure card (specs/vr-home README section 9), in the loading card's place: Try again and Back to home, or Back to home only for a scene that cannot be shown. */
 showFailure(info:{sceneId:string;name:string;unsupported:boolean},actions:{retry:()=>void;home:()=>void}){
  this.hide();
  this.on=true;this.sceneId=info.sceneId;this.shownAt=performance.now();
  const title='This scene did not load',body=info.unsupported?`${info.name} cannot be shown in this viewer.`:`${info.name} could not be loaded. Check your connection and try again.`;
  this.failure={title,body,unsupported:info.unsupported};
  const ppm=LOADING_CARD.pixelsPerMetre,W=Math.round(LOADING_CARD.width*ppm),H=Math.round(LOADING_CARD.height*ppm),pad=Math.round(.04*ppm);
  const space:PanelSpace={width:W,height:H,pixelsPerUnit:ppm,radius:12};
  addSurface(this.group,{x:0,y:0,w:W,h:H},ctx=>{
   rounded(ctx,W,H,34,'rgba(0,0,0,.66)');rounded(ctx,W,H,34,'rgba(30,34,38,.62)');
   const sheen=ctx.createLinearGradient(0,0,W,H);sheen.addColorStop(0,'rgba(255,255,255,.09)');sheen.addColorStop(1,'rgba(255,255,255,.012)');
   rounded(ctx,W,H,34,sheen,'rgba(255,255,255,.36)');
  },undefined,true,space);
  const iconSize=72,textX=pad+iconSize+Math.round(.03*ppm);
  addSurface(this.group,{x:pad,y:pad,w:iconSize,h:iconSize},ctx=>drawMaterialSymbol(ctx,'error',0,0,iconSize,'#ffb4a8'),undefined,false,space);
  addSurface(this.group,{x:textX,y:pad,w:W-textX-pad,h:Math.round(.26*ppm)},(ctx,w)=>{
   text(ctx,title,0,34,w,46,'#f5f5f5',700);
   wrap(ctx,body,w,30).slice(0,4).forEach((line,index)=>text(ctx,line,0,104+index*42,w,30,'#ccced1',500));
  },undefined,false,space);
  const y=H-pad-Math.round(.10*ppm),h=Math.round(.10*ppm),homeWidth=Math.round(.26*ppm),retryWidth=Math.round(.22*ppm),gap=Math.round(.02*ppm);
  const retryX=W-pad-retryWidth;
  if(info.unsupported)button(this.group,{x:W-pad-homeWidth,y,w:homeWidth,h},{label:'Back to home',action:actions.home},'horizontal',{...space,labelSize:32});
  else{
   button(this.group,{x:retryX-gap-homeWidth,y,w:homeWidth,h},{label:'Back to home',action:actions.home},'horizontal',{...space,labelSize:32});
   button(this.group,{x:retryX,y,w:retryWidth,h},{label:'Try again',action:actions.retry},'horizontal',{...space,labelSize:32});
  }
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
 tick(now:number){if(this.slow&&!this.slow.visible&&now-this.shownAt>=LOADING_CARD.slowAfterMs)this.slow.visible=true;for(const child of this.group.children)if(child.userData.stereo)fadeStereo(child,now);}

 /** Tint the control the ray is on, as the home panel does. */
 highlight(object?:THREE.Object3D){
  for(const child of this.group.children)if(child instanceof THREE.Mesh&&child.userData.action)(child.material as THREE.MeshBasicMaterial).color.set(child===object?'#bfdaed':'#ffffff');
 }

 hide(){
  if(this.sceneId)this.lastSceneId=this.sceneId;
  this.on=false;this.sceneId='';this.failure=undefined;this.face=undefined;this.fill=undefined;this.slow=undefined;this.group.visible=false;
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