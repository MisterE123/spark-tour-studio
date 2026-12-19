import type {TourRuntime} from './runtime';
import type {Mode} from './model';
import type {WristControl,WristPanelModel,WristRow} from './wrist-panel';
import {getWristSettingsPages} from './wrist-settings';
import {modeName,tourSections,tourThumbnailUrl} from './tour-navigation';
import {scenePictureUrl,sceneStereoPictureUrl} from '../shared/viewpoints.mjs';

type Tab = 'scenes'|'options'|'help';
const sections = {
 scenes:{label:tourSections.scenes,icon:'image_arrow_up'},
 options:{label:tourSections.options,icon:'settings'}, help:{label:'Tour help',icon:'help'}
} as const;
const essentialSettings=['movement','display'];

export interface WristMenuActions {
 refresh():void;
 close():void;
 selectScene(id:string):void;
 exit(home:boolean):void;
 home():void;
 resume?:()=>void;
 retryScene?:()=>void;
}

/** UI state belongs to one runtime. All visitor actions still use the tour runtime. */
export class WristNavigation {
 tab:Tab='scenes';
 page=0;
 private settingsGroup='';
 private advancedSettings=false;
 private leaving?:'home'|'exit';
 pending?:Mode;
 problem='';
 reset(){
  this.tab='scenes';this.page=0;this.settingsGroup='';this.advancedSettings=false;this.leaving=undefined;
  this.pending=undefined;this.problem='';
 }
 model(rt:TourRuntime,status:string,actions:WristMenuActions,statusKind:'scene'|'navigation'|'xr'='scene'):WristPanelModel{
  const active=rt.active;
  const show=(tab:Tab)=>{
   this.tab=tab;this.settingsGroup='';this.advancedSettings=false;this.page=0;this.leaving=undefined;actions.refresh();
  };
  const prompt=(home:boolean)=>{this.leaving=home?'home':'exit';actions.refresh();};
  const model:WristPanelModel={title:sections[this.tab].label,subtitle:active?.name||rt.project?.title,close:actions.close,glassShade:rt.project?.appearance?.glassShade,glassTint:rt.project?.appearance?.glassTint};
  if(this.leaving){
   const home=this.leaving==='home';
   const stay=()=>{this.leaving=undefined;actions.refresh();};
   model.title=home?'Return home?':'Leave virtual reality?';
   model.message=home?'Leave VR and open the tour home screen.':'Continue this visit in your browser.';
   model.back=stay;model.footer=[{label:'Stay in VR',action:stay},{label:home?'Return home':'Exit VR',icon:home?'home':'head_mounted_device',action:()=>actions.exit(home)}];
   return model;
  }
  model.toolbar=(Object.keys(sections) as Tab[]).map(tab=>({...sections[tab],active:tab===this.tab,action:()=>show(tab)}));
  if(rt.onWristHome)model.toolbar.push({label:'Home',icon:'home',action:()=>actions.home()});
  const footer:WristControl[]=[];
  const current=active?.viewpoints.find(view=>view.id===rt.currentViewpoint);
  if(actions.resume)footer.push({label:'Back to content',icon:'photo',action:actions.resume});
  else if(!status&&(current?.description||current?.extendedDescription?.enabled))footer.push({label:'About this view',icon:'help',action:()=>rt.openViewDetails()});
  footer.push({label:'Exit VR',icon:'head_mounted_device',action:()=>prompt(false)});
  const paginate=(rows:WristRow[])=>{
   const count=Math.max(1,Math.ceil(rows.length/4));
   this.page=Math.min(this.page,count-1);
   model.rows=rows.slice(this.page*4,this.page*4+4);
   if(count>1){
    const go=(delta:number)=>{this.page+=delta;actions.refresh();};
    model.pagination={label:(this.page+1)+' / '+count,previous:this.page>0?()=>go(-1):undefined,next:this.page+1<count?()=>go(1):undefined};
   }
  };
  if(this.tab==='scenes'){
   const scenes=rt.project?.scenes??[];
   model.gallery=true;
   paginate(scenes.map(scene=>({label:scene.name,icon:'image_arrow_up',thumbnail:scenePictureUrl(scene,rt.base),stereo:sceneStereoPictureUrl(scene,rt.base)||undefined,active:scene.id===active?.id,action:()=>actions.selectScene(scene.id)})));
   if(status){
    model.message=status;
    if(statusKind==='scene'){
     const retry=actions.retryScene??(active?()=>actions.selectScene(active.id):undefined);
     if(retry)footer.unshift({label:'Retry scene',icon:'refresh',action:retry});
    }
   }else if(!scenes.length)model.message='No scenes available.';
  }else if(this.tab==='options'){
   const groups=getWristSettingsPages(rt);
   const group=groups.find(g=>g.id===this.settingsGroup);
   const groupRow=(id:string,title:string):WristRow=>({
    label:title,icon:'tune',action:()=>{this.settingsGroup=id;actions.refresh();}
   });
   if(group){
    model.title=group.title;
    model.subtitle=this.advancedSettings?'Advanced performance':'Viewing settings';
    model.back=()=>{this.settingsGroup='';actions.refresh();};
    const adjust=(fn?:()=>void)=>fn?()=>{fn();actions.refresh();}:undefined;
    model.rows=group.controls.map(c=>({label:c.label,value:c.value,detail:c.detail,action:adjust(c.disabled?undefined:c.activate),increase:adjust(c.disabled?undefined:c.increase),decrease:adjust(c.disabled?undefined:c.decrease)}));
   }else if(this.advancedSettings){
    model.title='Advanced performance';
    model.back=()=>{this.advancedSettings=false;this.page=0;actions.refresh();};
    paginate(groups.filter(g=>!essentialSettings.includes(g.id)).map(g=>groupRow(g.id,g.title)));
   }else{
    model.rows=groups.filter(g=>essentialSettings.includes(g.id)).map(g=>groupRow(g.id,g.title));
    model.rows.push({label:'Advanced performance',icon:'tune',action:()=>{this.advancedSettings=true;this.page=0;actions.refresh();}});
   }
  }else if(this.tab==='help'){
   const hand=rt.swapSticks?'Right':'Left',other=rt.swapSticks?'Left':'Right';
   model.title='Tour help';
   model.rows=[
    {label:'Point and select',detail:'Aim the ray and press the trigger.'},
    rt.mode==='jumps'?{label:'Explore a viewpoint',detail:hand+' stick moves within the authored view.'}:{label:'Teleport',detail:'Hold the trigger to aim. Release to move.'},
    {label:modeName[rt.mode]+' controls',detail:rt.mode==='fly'?hand+' stick moves. '+other+' lifts and turns.':rt.mode==='explore'?hand+' stick walks. '+other+' turns.':other+' stick turns in place.'},
    {label:'Wrist menu',detail:'Press grip, select the wrist hamburger, or press the left controller Menu button when supported.'},
    {label:'Hand turning',detail:'Pinch with your left hand away from a control, then drag right to look left or left to look right.'}
   ];
  }
  model.footer=footer;
  return model;
 }
}
