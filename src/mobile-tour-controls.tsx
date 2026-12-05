import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {Project} from './model';
import {Icon,type IconName} from './icons';
import {TourFooter} from './tour-branding';
import {resolveBranding} from '../shared/branding.mjs';
import './mobile-tour-controls.css';

const compactQuery='(max-width: 700px), (max-width: 1100px) and (max-height: 600px), (max-width: 1200px) and (any-pointer: coarse)';
export function useCompactViewer(){
 const [compact,setCompact]=useState(()=>matchMedia(compactQuery).matches);
 useEffect(()=>{const query=matchMedia(compactQuery),change=()=>setCompact(query.matches);query.addEventListener('change',change);return()=>query.removeEventListener('change',change);},[]);
 return compact;
}

export function MobileTourControls({project,scenePicker,open,onOpen,onClose,fullScreen,onHome,onHelp,onSettings,onXR}:{
 project:Project; scenePicker:React.ReactNode; open:boolean; onOpen:()=>void; onClose:()=>void;
 fullScreen?:{active:boolean;label:string;icon:IconName;toggle:()=>void};
 onHome:()=>void; onHelp:()=>void; onSettings:(opener:HTMLButtonElement)=>void; onXR?:()=>void;
}){
 const trigger=useRef<HTMLButtonElement>(null),dialog=useRef<HTMLDialogElement>(null);
 const branding=resolveBranding(project);
 useLayoutEffect(()=>{
  const panel=dialog.current;
  if(!open||!panel)return;
  panel.showModal();
  panel.querySelector('button')?.focus({preventScroll:true});
  return()=>{panel.close();trigger.current?.focus({preventScroll:true});};
 },[open]);
 const select=(action:()=>void)=>{onClose();action();};
 return <>
  <nav className="compact-viewer-header" aria-label="Tour navigation">
   {scenePicker}
   <button ref={trigger} className="compact-menu-button" data-guide="settings" aria-label="More" aria-haspopup="dialog"
    aria-expanded={open} aria-controls={open?'tour-more':undefined} onClick={onOpen}><Icon name="more_horiz"/></button>
  </nav>
  {open&&<dialog ref={dialog} id="tour-more" className="more-sheet" aria-label="More" aria-modal="true"
   onCancel={event=>{event.preventDefault();onClose();}}
   onClick={event=>{if(event.target!==event.currentTarget)return;const r=event.currentTarget.getBoundingClientRect();
    if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)onClose();}}
   onKeyDown={event=>{if(event.key!=='Tab')return;const items=event.currentTarget.querySelectorAll<HTMLElement>('button,a[href]');
    if(event.shiftKey&&document.activeElement===items[0]){event.preventDefault();items[items.length-1]?.focus();}
    else if(!event.shiftKey&&document.activeElement===items[items.length-1]){event.preventDefault();items[0]?.focus();}}}>
   <header><div>{branding.name&&<small>{branding.name}</small>}<strong>{project.title}</strong></div>
    <button aria-label="Close" onClick={onClose}><Icon name="close"/></button></header>
   <nav className="more-actions" aria-label="Tour tools">
    {fullScreen&&<button aria-pressed={fullScreen.active} onClick={()=>select(fullScreen.toggle)}><Icon name={fullScreen.icon}/>{fullScreen.label}</button>}
    <button onClick={()=>select(onHome)}><Icon name="home"/>Home</button>
    <button onClick={()=>select(onHelp)}><Icon name="help"/>Help</button>
    <button aria-haspopup="dialog" onClick={()=>{const opener=trigger.current;if(opener)select(()=>onSettings(opener));}}><Icon name="settings"/>Settings</button>
    {onXR&&<button onClick={()=>select(onXR)}><Icon name="head_mounted_device"/>Enter VR</button>}
   </nav>
   <TourFooter project={project}/>
  </dialog>}
 </>;
}
