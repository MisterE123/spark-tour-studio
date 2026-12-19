import * as THREE from 'three';
import type {TourRuntime} from './runtime';
import type {Mode,TourScene} from './model';
import {modeIcon,modeName,orderedModes,tourThumbnailUrl} from './tour-navigation';
import {listedViewpoints,viewStereoPictureUrl} from '../shared/viewpoints.mjs';
import {createWristDock} from './wrist-dock';
import {releaseUI} from './spatial-ui';

/** The closed-menu controls are one cached texture. Pose updates never repaint it. */
export class WristShortcuts {
 readonly group=new THREE.Group();
 height=0;
 private scene?:TourScene|null;
 private mode?:Mode;
 private view='';
 private page=0;
 private open=false;
 private feedback='';
 private locked=false;
 constructor(){this.group.visible=false;}
 sync(rt:TourRuntime,open:boolean,pending:Mode|undefined,feedback:string,blocked:boolean,actions:{menu():void;mode(mode:Mode):void;view(id:string):void}){
  const scene=rt.active,view=rt.currentViewpoint,locked=!!pending||blocked;
  const status=pending?'Preparing '+modeName[pending]+'…':feedback;
  if(this.scene===scene&&this.mode===rt.mode&&this.view===view&&this.open===open&&this.feedback===status&&this.locked===locked)return;
  if(this.scene!==scene||this.mode!==rt.mode||this.view!==view){
   const listed=listedViewpoints(scene);
   this.page=Math.max(0,Math.floor(listed.findIndex(v=>v.id===view)/2));
  }
  this.scene=scene;this.mode=rt.mode;this.view=view;this.open=open;this.feedback=status;this.locked=locked;
  const views=scene?.modes.includes('jumps')?listedViewpoints(scene):[];
  const pages=Math.max(1,Math.ceil(views.length/2));
  const paint=()=>{
   for(const child of [...this.group.children])releaseUI(child);
   const advance=(delta:number)=>{this.page+=delta;paint();};
   this.height=createWristDock(this.group,{
    sceneName:scene?.name||'Tour',open,status,glassShade:rt.project?.appearance?.glassShade,glassTint:rt.project?.appearance?.glassTint,
    menu:actions.menu,
    modes:orderedModes(scene?.modes).map(mode=>({label:modeName[mode],icon:modeIcon[mode],active:mode===rt.mode,action:locked||mode==='explore'&&!scene?.collider?undefined:()=>actions.mode(mode)})),
    views:views.slice(this.page*2,this.page*2+2).map(v=>({label:v.name,icon:'photo',thumbnail:tourThumbnailUrl(v.thumbnail||'',rt.base),stereo:viewStereoPictureUrl(scene,v,rt.base)||undefined,active:v.id===view,action:locked?undefined:()=>actions.view(v.id)})),
    previous:this.page>0?()=>advance(-1):undefined,next:this.page+1<pages?()=>advance(1):undefined
   });
  };
  paint();
 }
}
