import * as THREE from 'three';
import {glassVariables} from '../shared/appearance.mjs';
import {drawMaterialSymbol} from './material-symbols';
import {loadThumbnail,rounded,text,type WristControl,type WristRow} from './wrist-panel';
import {showStereoCard} from './xr-stereo-card';

interface WristDockModel {
 modes:WristControl[];
 views:WristRow[];
 menu:()=>void;
 previous?:()=>void;
 next?:()=>void;
 sceneName:string;
 open:boolean;
 glassShade?:number;
 glassTint?:string;
 status?:string;
}

type Rect={x:number;y:number;w:number;h:number};
const width=602,density=400;
const ink='#f5f5f5',accent='#aee1fb';
const hoverByDock=new WeakMap<THREE.Group,{mesh:THREE.Mesh;target?:THREE.Object3D}>();

export function highlightWristDock(group:THREE.Group,target?:THREE.Object3D){
 const hover=hoverByDock.get(group);
 if(!hover||hover.mesh.parent!==group)return;
 const hit=target instanceof THREE.Mesh&&target.parent===group&&target.userData.action?target:undefined;
 if(hit===hover.target)return;
 hover.target=hit;
 hover.mesh.visible=!!hit;
 if(hit){
  hover.mesh.position.set(hit.position.x,hit.position.y,.02);
  hover.mesh.scale.set(hit.geometry.parameters.width,hit.geometry.parameters.height,1);
 }
}

/** Attach one atlas and independent raycast targets. Returns the local height. */
export function createWristDock(group:THREE.Group,model:WristDockModel){
 const {modes,views,menu,previous,next,open,glassShade,status}=model;
 const selectorHeight=72+(status?35:0);
 const savedViewsHeight=160;
 const selectorY=views.length?savedViewsHeight+16:0;
 const height=selectorY+selectorHeight;
 group.userData.selectorY=(height/2-selectorY-36)/density;
 const canvas=document.createElement('canvas');
 canvas.width=width;
 canvas.height=height;
 const ctx=canvas.getContext('2d')!;
 const map=new THREE.CanvasTexture(canvas);
 map.colorSpace=THREE.SRGBColorSpace;

 const hitbox=(rect:Rect,name:string,control?:WristControl)=>{
  const {x,y,w,h}=rect;
  const material=new THREE.MeshBasicMaterial({visible:false});
  const hit=new THREE.Mesh(new THREE.PlaneGeometry(w/density,h/density),material);
  hit.name=name;
  hit.position.set((x+w/2-width/2)/density,(height/2-y-h/2)/density,control?.action ? .01 : 0);
  if(control?.action){
   hit.userData.label=control.accessibleLabel??control.label;
   hit.userData.action=control.action;
  }else hit.userData.blocks=true;
  group.add(hit);
 };
 const glass=(rect:Rect,name:string)=>{
  const {x,y,w,h}=rect;
  ctx.save();
  ctx.translate(x,y);
  rounded(ctx,w,h,21,'rgba(0,0,0,.73)');
  rounded(ctx,w,h,21,glassVariables({glassShade,glassTint:model.glassTint})['--glass-strong']);
  const sheen=ctx.createLinearGradient(0,0,w,h);
  sheen.addColorStop(0,'rgba(255,255,255,.11)');
  sheen.addColorStop(1,'rgba(255,255,255,.022)');
  rounded(ctx,w,h,21,sheen,'rgba(206,223,234,.40)');
  ctx.restore();
  hitbox(rect,name);
 };

 glass({x:0,y:selectorY,w:width,h:selectorHeight},'Navigation style selector');
 const controlTop=selectorY+11,controlHeight=50,menuLeft=536,menuWidth=54;
 const modeLeft=12,modeRailWidth=513,modeWidth=modeRailWidth/modes.length;
 if(modes.length){
  ctx.save();
  ctx.translate(modeLeft,controlTop);
  rounded(ctx,modeRailWidth,controlHeight,12,'rgba(255,255,255,.08)');
  ctx.restore();
 }
 for(const [index,mode] of modes.entries()){
  const x=modeLeft+index*modeWidth;
  ctx.save();
  ctx.translate(x,controlTop);
  if(mode.active)rounded(ctx,modeWidth,controlHeight,11,'rgba(133,201,238,.22)');
  const color=mode.active?accent:mode.action?ink:'#9faab3';
  ctx.font='650 23px system-ui, sans-serif';
  const iconWidth=mode.icon?30:0;
  const labelWidth=Math.min(modeWidth-iconWidth-12,ctx.measureText(mode.label).width);
  const left=(modeWidth-labelWidth-iconWidth)/2;
  if(mode.icon)drawMaterialSymbol(ctx,mode.icon,left,14,23,color);
  text(ctx,mode.label,left+iconWidth,controlHeight/2,labelWidth+1,23,color,650);
  ctx.restore();
  if(mode.action)hitbox({x,y:controlTop,w:modeWidth,h:controlHeight},mode.label,mode);
 }

 ctx.save();
 ctx.translate(menuLeft,controlTop);
 rounded(ctx,menuWidth,controlHeight,12,open?'rgba(133,201,238,.23)':'rgba(255,255,255,.08)');
 drawMaterialSymbol(ctx,'menu',13,11,28,open?accent:ink);
 ctx.restore();
 hitbox({x:menuLeft,y:controlTop,w:menuWidth,h:controlHeight},'Tour menu',{label:'Tour menu',action:menu});

 if(views.length){
  const y=39,h=109,gap=10;
  const paging=!!(previous||next);
  const viewWidth=views.length===1?248:Math.min(241,(width-(paging?112:24)-gap)/views.length);
  const total=views.length*viewWidth+(views.length-1)*gap;
  const initial=(width-total)/2;
  const padding=paging?56:12;
  glass({x:initial-padding,y:0,w:total+padding*2,h:savedViewsHeight},'Saved views');
  text(ctx,'Saved views',initial-padding+15,21,total+padding*2-30,20,'#d3d7dc');
  if(paging){
   const pager=(x:number,label:string,icon:'chevron_left'|'chevron_right',action?:()=>void)=>{
    drawMaterialSymbol(ctx,icon,x+6,y+(h-32)/2,32,action?ink:'#79848c');
    if(action)hitbox({x,y,w:44,h},label,{label,action});
   };
   pager(initial-49,'Previous viewpoints','chevron_left',previous);
   pager(initial+total+5,'Next viewpoints','chevron_right',next);
  }
  for(const [index,view] of views.entries()){
   const x=initial+index*(viewWidth+gap);
   const preview={x,y,w:viewWidth,h};
   // The label over the picture's foot, drawn at (left, top) of `target` (the dock's canvas, or one eye's card).
   const overlayAt=(target:CanvasRenderingContext2D,left:number,top:number)=>{
    const ctx=target,shade=ctx.createLinearGradient(0,top+h*.40,0,top+h);
    shade.addColorStop(0,'rgba(0,0,0,0)');
    shade.addColorStop(1,'rgba(0,0,0,.9)');
    ctx.save();
    ctx.translate(left,top);
    rounded(ctx,viewWidth,h,9,shade,view.active?accent:undefined);
    const trailing=view.active?38:12;
    text(ctx,view.label,11,h-20,viewWidth-11-trailing,23,ink);
    if(view.active)drawMaterialSymbol(ctx,'check_circle',viewWidth-31,h-31,23,accent);
    ctx.restore();
   };
   const paintOverlay=()=>overlayAt(ctx,x,y);
   ctx.save();
   ctx.translate(x,y);
   rounded(ctx,viewWidth,h,9,'#293b46');
   drawMaterialSymbol(ctx,view.icon??'photo',(viewWidth-35)/2,23,35,ink);
   ctx.restore();
   paintOverlay();
   if(view.thumbnail)loadThumbnail(view.thumbnail,preview,ctx,map,paintOverlay);
   if(view.action)hitbox(preview,view.label,view);
   // A view's stereo preview (issue #21): a plane over its card, empty until the pair arrives, then the card drawn
   // twice (picture, label) under the eye-aware material, as the home's cards; the dock's own flat card is under it.
   if(view.stereo){
    const plane=new THREE.Mesh(new THREE.PlaneGeometry(viewWidth/density,h/density),new THREE.MeshBasicMaterial({visible:false}));
    plane.name='Saved view stereo card';plane.userData.viewCard=view.label;plane.renderOrder=90.5;plane.raycast=()=>{};
    plane.position.set((x+viewWidth/2-width/2)/density,(height/2-y-h/2)/density,.004);
    group.add(plane);
    const empty=document.createElement('canvas');empty.width=empty.height=1;const flat=new THREE.CanvasTexture(empty);
    showStereoCard(plane,view.stereo,{w:viewWidth,h,imageH:h,radius:9},card=>{rounded(card,viewWidth,h,9,'#293b46');},card=>overlayAt(card,0,0),flat);
   }
  }
 }

 if(status)text(ctx,status,16,height-24,width-32,22,'#f0d699');

 const surface=new THREE.Mesh(new THREE.PlaneGeometry(width/density,height/density),
  new THREE.MeshBasicMaterial({map,transparent:true,depthTest:false,depthWrite:false,toneMapped:false}));
 surface.name='Wrist control artwork';
 surface.renderOrder=90;
 surface.raycast=()=>{};
 group.add(surface);

 const hover=new THREE.Mesh(new THREE.PlaneGeometry(1,1),
  new THREE.MeshBasicMaterial({color:0xaee1fb,opacity:.15,transparent:true,depthTest:false,depthWrite:false,toneMapped:false}));
 hover.renderOrder=91;
 hover.visible=false;
 hover.raycast=()=>{};
 hoverByDock.set(group,{mesh:hover});
 group.add(hover);
 return height/density;
}
