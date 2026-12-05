import * as THREE from 'three';
import {glassVariables} from '../shared/appearance.mjs';
import {drawMaterialSymbol, type IconName} from './material-symbols';
import {showStereoCard} from './xr-stereo-card';

export type WristControl = {
 label:string;
 accessibleLabel?:string;
 icon?:IconName;
 action?:()=>void;
 active?:boolean;
};

export type WristRow = WristControl & {
 detail?:string;
 value?:string;
 thumbnail?:string;
 /** the address of a side-by-side stereo preview (issue #21): a gallery card shows it, each eye its half, once it arrives */
 stereo?:string;
 decrease?:()=>void;
 increase?:()=>void;
};

export type WristPanelModel = {
 title:string;
 subtitle?:string;
 glassShade?:number;
 close:()=>void;
 back?:()=>void;
 toolbar?:WristControl[];
 modes?:WristControl[];
 rows?:WristRow[];
 gallery?:boolean;
 message?:string;
 pagination?:{label:string;previous?:()=>void;next?:()=>void};
 footer?:WristControl[];
};

type Rect={x:number;y:number;w:number;h:number};
type Paint=(ctx:CanvasRenderingContext2D,w:number,h:number)=>void;

const width=724,height=758,pixelsPerUnit=400;
/** The size and pixel density of a panel's canvas space. The wrist panel's constants are the default; a larger panel passes its own. */
export type PanelSpace={width:number;height:number;pixelsPerUnit:number;labelSize?:number;radius?:number};
const WRIST_SPACE:PanelSpace={width,height,pixelsPerUnit};
const margin=26,innerWidth=width-2*margin;
const ink='#f5f5f5',muted='#ccced1',accent='#aee1fb';

export function rounded(ctx:CanvasRenderingContext2D,w:number,h:number,r:number,fill:string|CanvasGradient,stroke?:string){
 ctx.beginPath();
 ctx.roundRect(1,1,w-2,h-2,r);
 ctx.fillStyle=fill;
 ctx.fill();
 if(stroke){
  ctx.strokeStyle=stroke;
  ctx.lineWidth=2;
  ctx.stroke();
 }
}

export function text(ctx:CanvasRenderingContext2D,label:string,x:number,y:number,maxWidth:number,size:number,color=ink,weight=600,align:CanvasTextAlign='left'){
 ctx.font=`${weight} ${size}px system-ui, sans-serif`;
 ctx.textAlign=align;
 ctx.textBaseline='middle';
 ctx.fillStyle=color;
 if(ctx.measureText(label).width>maxWidth){
  let prefix='';
  for(const character of label){
   if(ctx.measureText(prefix+character+'…').width>maxWidth)break;
   prefix+=character;
  }
  label=prefix.trimEnd()+'…';
 }
 ctx.fillText(label,x,y);
}

export function wrap(ctx:CanvasRenderingContext2D,value:string,maxWidth:number,size:number){
 ctx.font=`500 ${size}px system-ui, sans-serif`;
 return value.split('\n').flatMap(paragraph=>{
  const lines:string[]=[];
  let line='';
  for(const word of paragraph.trim().split(/\s+/)){
   const next=line?line+' '+word:word;
   if(line&&ctx.measureText(next).width>maxWidth){
    lines.push(line);
    line=word;
   }else line=next;
  }
  lines.push(line);
  return lines;
 });
}

export function addSurface(hud:THREE.Group,rect:Rect,paint:Paint,control?:WristControl,background=false,space:PanelSpace=WRIST_SPACE){
 const {x,y,w,h}=rect;
 const canvas=document.createElement('canvas');
 canvas.width=Math.ceil(w);
 canvas.height=Math.ceil(h);
 const ctx=canvas.getContext('2d')!;
 paint(ctx,w,h);
 const map=new THREE.CanvasTexture(canvas);
 map.colorSpace=THREE.SRGBColorSpace;
 const material=new THREE.MeshBasicMaterial({map,transparent:true,depthTest:false,depthWrite:false,toneMapped:false});
 const mesh=new THREE.Mesh(new THREE.PlaneGeometry(w/space.pixelsPerUnit,h/space.pixelsPerUnit),material);
 const depth=background ? -.015 : control?.action ? .04 : .025;
 mesh.position.set((x+w/2-space.width/2)/space.pixelsPerUnit,(space.height/2-y-h/2)/space.pixelsPerUnit,depth);
 mesh.renderOrder=background?90:control?.action?110:100;
 if(background)mesh.userData.blocks=true;
 if(control?.action){
  mesh.userData.label=control.accessibleLabel??control.label;
  mesh.userData.action=control.action;
 }
 hud.add(mesh);
 return {ctx,map,mesh};
}

export function button(hud:THREE.Group,rect:Rect,control:WristControl,style:'icon'|'horizontal'='horizontal',space:PanelSpace=WRIST_SPACE){
 addSurface(hud,rect,(ctx,w,h)=>{
  const {icon,label,active,action}=control;
  const color=active?accent:action?ink:'#a1a3a7';
  const gradient=ctx.createLinearGradient(0,0,0,h);
  gradient.addColorStop(0,active?'rgba(126,196,234,.23)':'rgba(255,255,255,.12)');
  gradient.addColorStop(1,active?'rgba(126,196,234,.12)':'rgba(255,255,255,.045)');
  rounded(ctx,w,h,space.radius??13,gradient,active?'rgba(153,218,250,.7)':'rgba(255,255,255,.21)');
  if(style==='icon'){
   if(icon)drawMaterialSymbol(ctx,icon,(w-37)/2,(h-37)/2,37,color);
   else text(ctx,label,w/2,h/2,w-12,33,color,650,'center');
   return;
  }
  if(icon)drawMaterialSymbol(ctx,icon,13,(h-32)/2,32,color);
  const left=icon?52:12;
  text(ctx,label,(left+w-12)/2,h/2,w-left-12,space.labelSize??24,color,650,'center');
 },control,false,space);
}

function strip(hud:THREE.Group,controls:WristControl[],y:number,h:number){
 const gap=8,w=(innerWidth-gap*(controls.length-1))/controls.length;
 controls.forEach((control,index)=>button(hud,{x:margin+index*(w+gap),y,w,h},control));
}

function row(hud:THREE.Group,item:WristRow,y:number,h:number){
 const adjusts=item.decrease||item.increase;
 const stepWidth=64;
 const preview=item.thumbnail?{x:12,y:9,w:96,h:h-18}:undefined;
 const {ctx,map,mesh}=addSurface(hud,{x:margin,y,w:innerWidth,h},(ctx,w,h)=>{
  const {icon,label,detail,value,active,action}=item;
  rounded(ctx,w,h,13,active?'rgba(118,181,217,.16)':'rgba(255,255,255,.07)',active?'rgba(167,221,248,.53)':'rgba(255,255,255,.17)');
  if(preview){
   ctx.save();
   ctx.translate(preview.x,preview.y);
   rounded(ctx,preview.w,preview.h,8,'rgba(255,255,255,.08)');
   if(icon)drawMaterialSymbol(ctx,icon,(preview.w-35)/2,(preview.h-35)/2,35,active?accent:ink);
   ctx.restore();
  }else if(icon)drawMaterialSymbol(ctx,icon,17,(h-35)/2,35,active?accent:ink);
  if(!adjusts&&(active||action))drawMaterialSymbol(ctx,active?'check_circle':'chevron_right',w-52,(h-32)/2,32,active?accent:muted);
  const origin=preview?preview.x+preview.w+15:icon?67:19;
  const labelWidth=w-origin-(adjusts?154:value?266:61);
  const secondary=adjusts&&value?(detail?`${value} · ${detail}`:value):detail;
  text(ctx,label,origin,h*(secondary ? .35 : .5),labelWidth,27,active?accent:ink);
  if(secondary)text(ctx,secondary,origin,h*.71,labelWidth,21,adjusts?accent:muted,500);
  if(value&&!adjusts)text(ctx,value,w-(action?60:22),h/2,200,24,action?accent:muted,650,'right');
 },item);
 if(item.thumbnail&&preview)loadThumbnail(item.thumbnail,preview,ctx,map);
 if(adjusts){
  // The stepper surfaces sit in front of the row's own raycast target.
  mesh.position.z=.025;
  const hButton=h-10,yButton=y+5;
  button(hud,{x:margin+innerWidth-140,y:yButton,w:stepWidth,h:hButton},{label:'−',accessibleLabel:`Decrease ${item.label}`,action:item.decrease},'icon');
  button(hud,{x:margin+innerWidth-69,y:yButton,w:stepWidth,h:hButton},{label:'+',accessibleLabel:`Increase ${item.label}`,action:item.increase},'icon');
 }
}

export function loadThumbnail(url:string,rect:Rect,ctx:CanvasRenderingContext2D,map:THREE.CanvasTexture,paintOverlay?:()=>void){
 const image=new Image();
 const cleanup=()=>{
  image.onload=null;
  image.onerror=null;
  map.removeEventListener('dispose',cleanup);
 };
 map.addEventListener('dispose',cleanup);
 image.crossOrigin='anonymous';
 image.onerror=cleanup;
 image.onload=()=>{
  cleanup();
  const {naturalWidth,naturalHeight}=image;
  if(!naturalWidth||!naturalHeight)return;
  const {x,y,w,h}=rect;
  const ratio=Math.max(w/naturalWidth,h/naturalHeight);
  const cropWidth=w/ratio,cropHeight=h/ratio;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x,y,w,h,8);
  ctx.clip();
  ctx.drawImage(image,(naturalWidth-cropWidth)/2,(naturalHeight-cropHeight)/2,cropWidth,cropHeight,x,y,w,h);
  paintOverlay?.();
  ctx.restore();
  map.needsUpdate=true;
 };
 image.src=url;
}

function barActions(hud:THREE.Group,controls:WristControl[],y:number,h:number,tabBar=false){
 const w=innerWidth/controls.length;
 controls.forEach((item,index)=>{
  const rect={x:margin+index*w,y,w,h};
  addSurface(hud,rect,(ctx,w,h)=>{
   const color=item.active?accent:item.action?ink:muted;
   ctx.font='600 23px system-ui, sans-serif';
   const iconWidth=item.icon?34:0;
   const labelWidth=Math.min(w-iconWidth-12,ctx.measureText(item.label).width);
   const left=(w-labelWidth-iconWidth)/2;
   if(item.icon)drawMaterialSymbol(ctx,item.icon,left,(h-26)/2,26,color);
   text(ctx,item.label,left+iconWidth,h/2,labelWidth+1,23,color);
   if(tabBar){
    ctx.fillStyle=item.active?accent:'rgba(255,255,255,.18)';
    const inset=item.active?13:0;
    ctx.fillRect(inset,h-(item.active?3:1),w-2*inset,item.active?3:1);
   }
  },item);
 });
}

function galleryCard(hud:THREE.Group,item:WristRow,rect:Rect){
 const preview={x:7,y:7,w:rect.w-14,h:rect.h-51};
 const paint:Paint=(ctx,w,h)=>{
  rounded(ctx,w,h,14,item.active?'rgba(126,196,234,.20)':'rgba(255,255,255,.08)',item.active?'rgba(153,218,250,.85)':'rgba(255,255,255,.24)');
  ctx.save();
  ctx.translate(preview.x,preview.y);
  const fill=ctx.createLinearGradient(0,0,preview.w,preview.h);
  fill.addColorStop(0,'#354855');
  fill.addColorStop(1,'#222d34');
  rounded(ctx,preview.w,preview.h,9,fill);
  drawMaterialSymbol(ctx,item.icon??'photo',(preview.w-42)/2,(preview.h-42)/2,42,muted);
  ctx.restore();
  text(ctx,item.label,15,h-22,w-62,25,item.active?accent:ink);
  drawMaterialSymbol(ctx,item.active?'check_circle':'chevron_right',w-41,h-37,29,item.active?accent:muted);
 };
 const {ctx,map,mesh}=addSurface(hud,rect,paint,item);
 if(item.thumbnail)loadThumbnail(item.thumbnail,preview,ctx,map);
 // The stereo preview, as on the home's cards (specs/vr-home README section 6): the flat card at once, the pair when it arrives.
 mesh.userData.galleryCard=true;
 if(item.stereo)showStereoCard(mesh,item.stereo,{w:rect.w,h:rect.h,imageH:preview.h,radius:9,box:preview},ctx=>paint(ctx,rect.w,rect.h),()=>{},map);
}

/** Attach direct mesh children for the HUD's existing raycast and disposal paths. */
export function createWristPanel(hud:THREE.Group,model:WristPanelModel){
 const {title,subtitle,toolbar,modes,rows,gallery,message,pagination,back,close,footer}=model;
 addSurface(hud,{x:0,y:0,w:width,h:height},ctx=>{
  rounded(ctx,width,height,30,'rgba(0,0,0,.66)');
  rounded(ctx,width,height,30,glassVariables({glassShade:model.glassShade})['--glass-strong']);
  const sheen=ctx.createLinearGradient(0,0,width,height);
  sheen.addColorStop(0,'rgba(255,255,255,.09)');
  sheen.addColorStop(1,'rgba(255,255,255,.012)');
  rounded(ctx,width,height,30,sheen,'rgba(255,255,255,.36)');
  const titleLeft=back?100:margin;
  const useSceneTitle=gallery&&!!subtitle;
  text(ctx,useSceneTitle?subtitle:title,titleLeft,!useSceneTitle&&subtitle?35:50,width-titleLeft-110,34,ink,700);
  if(subtitle&&!useSceneTitle)text(ctx,subtitle,titleLeft,69,width-titleLeft-110,22,muted,500);
 },undefined,true);
 if(back)button(hud,{x:margin,y:23,w:54,h:54},{label:'Back',icon:'chevron_left',action:back},'icon');
 button(hud,{x:width-margin-54,y:23,w:54,h:54},{label:'Close menu',icon:'close',action:close},'icon');

 let top=99;
 if(toolbar?.length){
  barActions(hud,toolbar,top,50,true);
  top+=65;
 }
 if(modes?.length){
  strip(hud,modes,top,60);
  top+=78;
 }
 let bottom=height-19;
 if(footer?.length){
  bottom-=51;
  barActions(hud,footer,bottom,51);
  bottom-=11;
 }
 if(pagination){
  bottom-=60;
  const pageY=bottom;
  button(hud,{x:margin,y:pageY,w:69,h:60},{label:'Previous page',icon:'chevron_left',action:pagination.previous},'icon');
  button(hud,{x:width-margin-69,y:pageY,w:69,h:60},{label:'Next page',icon:'chevron_right',action:pagination.next},'icon');
  addSurface(hud,{x:margin+81,y:pageY,w:innerWidth-162,h:60},(ctx,w,h)=>text(ctx,pagination.label,w/2,h/2,w-18,23,muted,600,'center'));
  bottom-=15;
 }
 if(message){
  const rowReserve=rows?.length?rows.length*66+10:0;
  const messageHeight=rows?.length?Math.min(146,Math.max(56,bottom-top-rowReserve)):bottom-top;
  addSurface(hud,{x:margin,y:top,w:innerWidth,h:messageHeight},(ctx,w,h)=>{
   rounded(ctx,w,h,13,'rgba(0,0,0,.18)','rgba(255,255,255,.18)');
   const lineHeight=32;
   const lines=wrap(ctx,message,w-40,25);
   const visible=lines.slice(0,Math.floor((h-22)/lineHeight));
   visible.forEach((line,index)=>text(ctx,index===visible.length-1&&visible.length<lines.length?line+'…':line,20,28+index*lineHeight,w-40,25,ink,500));
  });
  top+=messageHeight+10;
 }
 if(rows?.length){
  if(gallery){
   const gap=12,w=(innerWidth-gap)/2,h=Math.min(224,(bottom-top-gap)/2);
   rows.forEach((item,index)=>galleryCard(hud,item,{x:margin+(index%2)*(w+gap),y:top+Math.floor(index/2)*(h+gap),w,h}));
  }else{
   const gap=8,h=Math.min(89,(bottom-top-gap*(rows.length-1))/rows.length);
   rows.forEach((item,index)=>row(hud,item,top+index*(h+gap),h));
  }
 }
}
