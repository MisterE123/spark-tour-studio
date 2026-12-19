import React,{createContext,useContext,useLayoutEffect,useReducer,useRef} from 'react';
import {IconButton,InspectorAction,type IconName} from './icons';

export type Destination={tab:'scene'|'views'|'bubble'|'collision'|'performance'|'tour';sceneId?:string;id?:string;section?:string};
export type Location={
 tab:string;sceneId:string;id:string;name:string;
 scope:'scenes'|'views'|'bubbles'|'assets';volume:string;
};
type Visit=Location&{top?:number;listTop?:number;sections?:Map<string,boolean>};
type Travel=(to:Destination)=>void;
export const WorkspaceLinks=createContext<Travel|null>(null);
export function Jump({to,label,icon,caption,hint}:{to:Destination;label:string;icon:IconName;caption?:string;hint?:string}){
 const go=useContext(WorkspaceLinks);
 if(!go)return null;
 return <InspectorAction icon={icon} label={label} caption={caption} hint={hint} onClick={()=>go(to)}/>;
}
function panel(){
 return document.querySelector<HTMLElement>('.tour-settings-body')??
  document.querySelector<HTMLElement>('aside.inspector > .inspector-body:not(:empty)');
}
function list(){return document.querySelector<HTMLElement>('.scene-sidebar .object-list,.scene-sidebar .asset-list');}
const settings=(tab:string)=>tab==='tour'||tab==='performance';
const same=(a:Location,b:Location)=>a.tab===b.tab&&a.sceneId===b.sceneId&&a.id===b.id;

function sections(root:HTMLElement,fn:(key:string,d:HTMLDetailsElement)=>void){
 const counts=new Map<string,number>();
 root.querySelectorAll('details').forEach(d=>{
  const name=d.querySelector(':scope>summary')?.textContent||'';
  const count=counts.get(name)||0;counts.set(name,count+1);
  fn(name+count,d);
 });
}
function remember(visit?:Visit){
 const root=panel();
 if(!visit||!root||settings(visit.tab)!==root.classList.contains('tour-settings-body'))return;
 visit.top=root.scrollTop;visit.listTop=list()?.scrollTop;
 const state=new Map<string,boolean>();
 sections(root,(k,d)=>state.set(k,d.open));visit.sections=state;
}
function restore(visit:Visit,section?:string){
 const root=panel();if(!root)return;
 const browser=list();
 if(browser&&visit.listTop!==undefined)browser.scrollTop=visit.listTop;
 if(visit.sections)sections(root,(key,d)=>{
  const open=visit.sections!.get(key);
  if(open!==undefined&&open!==d.open)d.open=open;
 });
 root.scrollTop=visit.top||0;
 if(section){
  const target=root.querySelector<HTMLElement>('[data-section="'+section+'"]');
  if(!target)return;
  if(target instanceof HTMLDetailsElement)target.open=true;
  const group=target.closest('details');if(group)group.open=true;
  target.scrollIntoView({block:'nearest'});
  target.animate([{outline:'2px solid #93e9f4'},{outline:'2px solid transparent'}],{duration:1100});
 }
}

/** Navigation is UI state only. Neither edits nor camera motion are history entries. */
export function useWorkspaceHistory({location,revision,enabled,locked,valid,select}:{
 location:Location;revision:number;enabled:boolean;locked:boolean;
 valid:(location:Location)=>boolean;select:(location:Location)=>void;
}){
 const state=useRef({revision,stack:[] as Visit[],index:-1,section:'',returning:false}).current;
 const [,redraw]=useReducer(x=>x+1,0);
 const current=()=>state.stack[state.index];
 const find=(step:number,skipSettings=false)=>{
  for(let i=state.index+step;i>=0&&i<state.stack.length;i+=step){
   const visit=state.stack[i];
   if((!skipSettings||!settings(visit.tab))&&valid(visit)&&!same(visit,location))return i;
  }
  return -1;
 };
 const go=(step:number,skipSettings=false)=>{
  if(!enabled||locked)return false;
  const i=find(step,skipSettings);if(i<0)return false;
  remember(current());state.index=i;state.returning=true;select(current());redraw();return true;
 };
 useLayoutEffect(()=>{
  if(state.revision!==revision){
   Object.assign(state,{revision,stack:[],index:-1,section:'',returning:false});
  }
  if(!enabled)return;
  const prior=current();
  const changed=!prior||!same(prior,location);
  if(!state.returning&&changed){
   state.stack.splice(state.index+1);
   state.stack.push({...location});
   if(state.stack.length>80)state.stack.shift();
   state.index=state.stack.length-1;
  }else if(prior){prior.name=location.name;prior.volume=location.volume;}
  const section=state.section;
  if(changed||state.returning||section){
   const visit=current();
   state.returning=false;state.section='';
   restore(visit,section);
   redraw();
  }
 });
 useLayoutEffect(()=>{
  if(!enabled)return;
  // Store the old inspector before React swaps it out, including its disclosure state.
  const save=()=>remember(current());
  const key=(e:KeyboardEvent)=>{
   if(locked||e.defaultPrevented||!e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||
      (e.target as Element)?.closest?.('input,textarea,select,[contenteditable]'))return;
   if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
    e.preventDefault();e.stopPropagation();go(e.key==='ArrowLeft'?-1:1);
   }
  };
  document.addEventListener('pointerdown',save,true);
  document.addEventListener('keydown',save,true);
  window.addEventListener('keydown',key,true);
  return ()=>{
   document.removeEventListener('pointerdown',save,true);
   document.removeEventListener('keydown',save,true);
   window.removeEventListener('keydown',key,true);
  };
 });
 const buttons=<div className="workspace-history" role="group" aria-label="Panel history">
  {[-1,1].map(step=>{
   const dest=state.stack[find(step)],back=step<0;
   return <IconButton key={step} icon={back?'chevron_left':'chevron_right'} label={back?'Back':'Forward'}
    disabled={!dest||!enabled||locked} onClick={()=>go(step)}
    hint={dest?(back?'Back to ':'Forward to ')+dest.name+(back?' · Alt + ←':' · Alt + →'):undefined}/>;
  })}
 </div>;
 return {buttons,close:()=>go(-1,true),section:(name='')=>{state.section=name;redraw();}};
}
