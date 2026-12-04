import React,{useEffect,useRef,useState} from 'react';
import type {Mode} from './model';
import {modeName} from './tour-navigation';
import {guideSteps} from '../shared/onboarding.mjs';
import {Icon,IconButton,type IconName} from './icons';
import {ControlHints} from './ui';

export function ViewerGuide({mode,touch,captured,step,onStep,onCapture,onClose}:{mode:Mode;touch:boolean;captured:boolean;step:number;onStep:(step:number)=>void;onCapture:()=>void;onClose:()=>void}){
 const heading=useRef<HTMLHeadingElement>(null),steps=guideSteps(mode,touch),current=steps[step];
 useEffect(()=>{heading.current?.focus({preventScroll:true});const target=document.querySelector(`[data-guide="${current.target}"]`);target?.classList.add('guide-highlight');return()=>target?.classList.remove('guide-highlight');},[step,current.target]);
 useEffect(()=>{const key=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!captured&&!document.pointerLockElement){event.preventDefault();onClose();}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[onClose,captured]);
 if(captured)return <aside className="mouse-captured-hint guide-practice-hint" role="region" aria-label="Tour guide"><Icon name="center_focus_strong" size={16}/>Move mouse to look<kbd>Esc</kbd>to return to guide</aside>;
 return <aside className="viewer-guide" role="region" aria-label="Tour guide">
  <header><span><Icon name="help"/>A little help · {step+1} of {steps.length}</span><IconButton icon="close" label="Skip guide" onClick={onClose}/></header>
  <div className="guide-symbol"><Icon name={current.icon as IconName} size={34}/></div>
  <h2 ref={heading} tabIndex={-1}>{current.title}</h2><p>{current.body}</p>
  {step===1&&!touch&&mode!=='jumps'&&<button className="guide-practice-button" onClick={onCapture}><Icon name="center_focus_strong"/>Try mouse look</button>}
  <div className="guide-progress" aria-label={`Step ${step+1} of ${steps.length}`}>{steps.map((_,i)=><span key={i} className={i<=step?'complete':''}/>)}</div>
  <footer><button onClick={onClose}>Skip guide</button><div>{step>0&&<IconButton icon="chevron_left" label="Previous guide step" onClick={()=>onStep(step-1)}/>}<button className="primary" onClick={()=>step===steps.length-1?onClose():onStep(step+1)}>{step===steps.length-1?'Ready to explore':'Next'}<Icon name={step===steps.length-1?'check_circle':'chevron_right'}/></button></div></footer>
 </aside>;
}

export function NavigationCoach({mode,captured,ready,onCapture,onGuide}:{mode:Mode;captured:boolean;ready:boolean;onCapture:()=>void;onGuide:()=>void}){
 const [expanded,setExpanded]=useState(false);
 const help=useRef<HTMLButtonElement>(null);
 const close=()=>{setExpanded(false);help.current?.focus({preventScroll:true});};
 useEffect(()=>setExpanded(false),[mode,captured]);
 useEffect(()=>{
  if(!expanded)return;
  const key=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!event.defaultPrevented){event.preventDefault();close();}};
  window.addEventListener('keydown',key);
  return()=>window.removeEventListener('keydown',key);
 },[expanded]);
 return <>
  <div className="pointer-help" role="group" aria-label="Pointer and help" data-guide="mouse" inert={captured}>
   {mode!=='jumps'&&<button disabled={!ready} aria-label="Mouse look" title="Mouse look" onClick={onCapture}>
    <Icon name="center_focus_strong" size={16}/><span>Mouse look</span>
   </button>}
   <button ref={help} className="pointer-help-toggle" aria-label="Help" aria-expanded={expanded}
    aria-controls={expanded?'movement-help-card':undefined} onClick={()=>setExpanded(!expanded)}><Icon name="help" size={18}/></button>
  </div>
  {expanded&&<aside className="pointer-help-card" id="movement-help-card" aria-labelledby="movement-help-heading">
   <header><h2 id="movement-help-heading">How to move · {modeName[mode]}</h2>
    <IconButton icon="close" label="Close help" onClick={close}/></header>
   <ControlHints mode={mode}/><button onClick={()=>{setExpanded(false);onGuide();}}><Icon name="help"/>Show me around</button>
  </aside>}
  {captured&&<div className="mouse-captured-hint" role="status"><Icon name="center_focus_strong" size={16}/>Mouse look <kbd>Esc</kbd> to free the cursor</div>}
 </>;
}
