import * as THREE from 'three';
import {glassVariables} from '../shared/appearance.mjs';
import {resolveBranding} from '../shared/branding.mjs';
import type {Project} from './model';
import {releaseUI} from './spatial-ui';
import {addSurface,button,rounded,text,wrap,type PanelSpace} from './wrist-panel';

/**
 * The VR home panel (specs/vr-home README section 5; plan T1). Sizes in metres at the distance it
 * is read from, so that lettering is set in milliradians: an em height of `mrad` thousandths of
 * the distance. The panel is one group of meshes, each control a mesh with `userData.action`.
 */
export const HOME_PANEL={width:1.36,height:.56,distance:1.6,drop:.225,padding:.06,pixelsPerMetre:900};
/** What the legibility sample shows, in milliradians; for the Quest judgement of T1, only with ?diagnostics. */
export const HOME_SAMPLE_SIZES=[20,22,24,26];
const SAMPLE_SENTENCE='The lighthouse keeper left the lamp lit for the boats.';

export interface XRHomeActions{enter:()=>void;exit:()=>void}

export class XRHome {
 readonly group=new THREE.Group();
 private key='';
 private actions:XRHomeActions={enter:()=>{},exit:()=>{}};
 constructor(){this.group.name='xr-home';this.group.renderOrder=1;this.group.visible=false;}

 /** Em height in canvas pixels of lettering that is `mrad` milliradians at the reading distance. */
 static px(mrad:number){return mrad/1000*HOME_PANEL.distance*HOME_PANEL.pixelsPerMetre;}

 /** Build the panel for this tour, again only when what it shows changed. Returns whether it is built. */
 sync(project:Project|null,actions:XRHomeActions,diagnostics:boolean){
  this.actions=actions;
  if(!project){this.clear();this.key='';return false;}
  const brand=resolveBranding(project).name,title=project.title||'',description=project.description||'';
  const glassShade=project.appearance?.glassShade;
  const key=JSON.stringify([brand,title,description,glassShade,diagnostics]);
  if(key===this.key&&this.group.children.length)return true;
  this.clear();this.key=key;
  this.build({brand,title,description,glassShade,diagnostics});
  return true;
 }

 private clear(){for(const child of [...this.group.children])releaseUI(child);}

 private build(content:{brand:string;title:string;description:string;glassShade?:number;diagnostics:boolean}){
  const ppm=HOME_PANEL.pixelsPerMetre,px=(metres:number)=>Math.round(metres*ppm);
  const W=px(HOME_PANEL.width),H=px(HOME_PANEL.height),pad=px(HOME_PANEL.padding);
  const space:PanelSpace={width:W,height:H,pixelsPerUnit:ppm,radius:px(.012)};
  const enter={w:px(.38),h:px(.11)},exit={w:px(.26),h:px(.10)};
  const copyWidth=W-pad*2-enter.w-px(.04);
  addSurface(this.group,{x:0,y:0,w:W,h:H},ctx=>{
   rounded(ctx,W,H,34,'rgba(0,0,0,.66)');
   rounded(ctx,W,H,34,glassVariables({glassShade:content.glassShade})['--glass-strong']);
   const sheen=ctx.createLinearGradient(0,0,W,H);
   sheen.addColorStop(0,'rgba(255,255,255,.09)');sheen.addColorStop(1,'rgba(255,255,255,.012)');
   rounded(ctx,W,H,34,sheen,'rgba(255,255,255,.36)');
   let y=pad;
   if(content.brand){text(ctx,content.brand.toUpperCase(),pad,y+XRHome.px(20)/2,copyWidth,XRHome.px(20),'#ccced1',650);y+=XRHome.px(20)*1.5;}
   text(ctx,content.title,pad,y+XRHome.px(44)/2+px(.004),copyWidth,XRHome.px(44),'#f5f5f5',700);y+=XRHome.px(44)*1.3;
   if(content.description){
    const size=XRHome.px(22),lines=wrap(ctx,content.description.replace(/\s+/g,' ').trim(),copyWidth,size);
    const shown=lines.slice(0,2);
    shown.forEach((line,index)=>text(ctx,index===shown.length-1&&shown.length<lines.length?line+'…':line,pad,y+size/2+index*size*1.4,copyWidth,size,'#ccced1',500));
   }
  },undefined,true,space);
  button(this.group,{x:W-pad-enter.w,y:pad,w:enter.w,h:enter.h},{label:'Enter tour',action:()=>this.actions.enter(),active:true},'horizontal',{...space,labelSize:XRHome.px(26)});
  button(this.group,{x:W-pad-exit.w,y:H-pad-exit.h,w:exit.w,h:exit.h},{label:'Exit VR',action:()=>this.actions.exit()},'horizontal',{...space,labelSize:XRHome.px(24)});
  if(content.diagnostics)this.legibilitySample();
 }

 /** The same sentence at four sizes under the panel, each labelled with its size, for judging legibility in the headset. */
 private legibilitySample(){
  const ppm=HOME_PANEL.pixelsPerMetre,w=Math.round(1.0*ppm),step=Math.round(.062*ppm),h=step*HOME_SAMPLE_SIZES.length+Math.round(.03*ppm);
  const space:PanelSpace={width:w,height:h,pixelsPerUnit:ppm};
  const mesh=addSurface(this.group,{x:0,y:0,w,h},ctx=>{
   rounded(ctx,w,h,24,'rgba(0,0,0,.66)','rgba(255,255,255,.3)');
   HOME_SAMPLE_SIZES.forEach((mrad,index)=>{
    const y=Math.round(.015*ppm)+step*index+step/2;
    text(ctx,mrad+' mrad',Math.round(.03*ppm),y,Math.round(.2*ppm),XRHome.px(20),'#aee1fb',650);
    text(ctx,SAMPLE_SENTENCE,Math.round(.2*ppm),y,w-Math.round(.23*ppm),XRHome.px(mrad),'#f5f5f5',500);
   });
  },undefined,false,space).mesh;
  mesh.name='xr-home-legibility-sample';
  mesh.position.set(0,-(HOME_PANEL.height/2+.03+h/ppm/2),.02);
 }

 /** Stand the panel `distance` ahead of the head along a level direction, its centre `drop` below the eyes, facing the head. */
 place(head:THREE.Vector3,direction:THREE.Vector3,unit:number){
  const level=direction.clone();level.y=0;if(level.lengthSq()<.01)level.set(0,0,-1);level.normalize();
  this.group.position.copy(head).addScaledVector(level,HOME_PANEL.distance*unit);this.group.position.y=head.y-HOME_PANEL.drop*unit;
  this.group.lookAt(head.x,this.group.position.y,head.z);
  this.group.scale.setScalar(unit);
  this.group.updateWorldMatrix(true,true);
 }

 /** The controller's target is tinted as in the wrist menu. */
 highlight(object?:THREE.Object3D){
  for(const child of this.group.children)if(child instanceof THREE.Mesh&&child.userData.action)(child.material as THREE.MeshBasicMaterial).color.set(child===object?'#bfdaed':'#ffffff');
 }

 dispose(){this.clear();}
}