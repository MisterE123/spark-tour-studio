import React,{useEffect,useRef,useState} from 'react';
import type {Project,TourScene} from './model';
import {Icon,IconButton} from './icons';
import {TourIdentity,TourFooter,brandUrl} from './tour-branding';
import {tourSections} from './tour-navigation';
import {resolveBranding} from '../shared/branding.mjs';
import './mobile-tour-controls.css';

const compactQuery='(max-width: 700px), (max-width: 1100px) and (max-height: 600px), (max-width: 1200px) and (any-pointer: coarse)';
export function useCompactViewer(){
 const [compact,setCompact]=useState(()=>matchMedia(compactQuery).matches);
 useEffect(()=>{const query=matchMedia(compactQuery),change=()=>setCompact(query.matches);query.addEventListener('change',change);return()=>query.removeEventListener('change',change);},[]);
 return compact;
}

export function MobileTourControls({project,scene,open,onOpen,onClose,onScene,onHome,onHelp,onSettings,onXR}:{project:Project;scene?:TourScene;open:boolean;onOpen:()=>void;onClose:()=>void;onScene:(id:string)=>void;onHome:()=>void;onHelp:()=>void;onSettings:(opener:HTMLButtonElement)=>void;onXR?:()=>void}){
 const trigger=useRef<HTMLButtonElement>(null),close=useRef<HTMLButtonElement>(null),wasOpen=useRef(false);
 useEffect(()=>{if(open)close.current?.focus({preventScroll:true});else if(wasOpen.current)trigger.current?.focus({preventScroll:true});wasOpen.current=open;},[open]);
 useEffect(()=>{if(!open)return;const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();onClose();}};window.addEventListener('keydown',escape);return()=>window.removeEventListener('keydown',escape);},[open,onClose]);
 const branding=resolveBranding(project),base=new URL('./',location.href).href,logo=brandUrl(branding.logo,base);
 const act=(fn:()=>void)=>{onClose();fn();};
 return <>
  <nav className="compact-viewer-header" aria-label="Tour navigation">
   <button className="compact-scene-name" aria-label={tourSections.scenes+': '+(scene?.name||project.title)} aria-haspopup="dialog" aria-expanded={open} onClick={onOpen}>{logo?<img className="compact-brand-logo" src={logo} alt={branding.name?branding.name+' logo':'Tour logo'}/>:<Icon name="image_arrow_up"/>}<span>{scene?.name||project.title}</span><Icon name="expand_more" size={16}/></button>
   <button ref={trigger} className="compact-menu-button" aria-label="Tour controls" aria-expanded={open} aria-controls="mobile-tour-controls" onClick={()=>open?onClose():onOpen()}><Icon name="menu"/></button>
  </nav>
  {open&&<div className="mobile-tour-menu-shade" onPointerDown={event=>{if(event.target===event.currentTarget)onClose();}}>
   <section id="mobile-tour-controls" className="mobile-tour-menu floating" role="dialog" aria-modal="true" aria-label="Tour controls" onKeyDown={event=>{if(event.key!=='Tab')return;const items=Array.from(event.currentTarget.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),select:not(:disabled)'));if(!items.length)return;const first=items[0],last=items[items.length-1];if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}}>
    <header><div>{branding.name||logo?<TourIdentity project={project} base={base} compact/>:<small>{project.title}</small>}<h2>Tour controls</h2></div><div className="mobile-tour-menu-header-actions"><IconButton icon="home" label="Home" onClick={()=>act(onHome)}/><button ref={close} aria-label="Close tour controls" onClick={onClose}><Icon name="close"/></button></div></header>
    <div className="mobile-tour-menu-scroll">
     <label className="field"><span>{tourSections.scenes}</span><select aria-label={tourSections.scenes} value={scene?.id||''} onChange={event=>act(()=>onScene(event.target.value))}>{project.scenes.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
     <nav className="mobile-tour-actions" aria-label="Tour tools">
      <button aria-haspopup="dialog" onClick={()=>{const opener=trigger.current;if(opener)act(()=>onSettings(opener));}}><Icon name="settings"/>{tourSections.options}</button><button onClick={()=>act(onHelp)}><Icon name="help"/>Tour help</button>
      {onXR&&<button onClick={()=>act(onXR)}><Icon name="head_mounted_device"/>Enter VR</button>}
     </nav>
     <TourFooter project={project}/>
    </div>
   </section>
  </div>}
 </>;
}
