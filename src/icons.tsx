import React,{useState,useId,useEffect,useCallback} from 'react';
import {createPortal} from 'react-dom';
import {materialSymbols,type IconName} from './material-symbols';
import {overlayHost} from './overlay-host';
import './icons.css';

export type {IconName} from './material-symbols';

/** Decorative by default: the containing control supplies its accessible name. */
export function Icon({name,size=20,className='',...props}:{name:IconName;size?:number;className?:string}&Omit<React.SVGProps<SVGSVGElement>,'name'>){
 return <svg {...props} className={`material-icon ${className}`} width={size} height={size} viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true" focusable="false"><path d={materialSymbols[name]}/></svg>;
}

// A disabled control exposed by a closing dialog may receive pointerenter
// but no pointerleave. Never let a stale tooltip cover the next hint.
let dismissTooltip:(()=>void)|undefined;

type IconButtonProps={icon:IconName;label:string;hint?:string;help?:boolean}&React.ComponentPropsWithRef<'button'>
export function IconButton({icon,label,hint,help=false,children,className='',...props}:IconButtonProps){
 const id=useId();
 const [tooltip,setTooltip]=useState<{left:number;top:number;above:boolean;pinned:boolean}|null>(null);
 const hide=useCallback(()=>{
  if(dismissTooltip===hide)dismissTooltip=undefined;
  setTooltip(null);
 },[]);
 const show=(button:HTMLButtonElement,pinned=false)=>{
  if(dismissTooltip!==hide)dismissTooltip?.();
  dismissTooltip=hide;
  const rect=button.getBoundingClientRect(),above=hint?rect.top>150:rect.bottom+45>innerHeight;
  const margin=Math.min(innerWidth/2,hint?139:115);
  setTooltip({left:Math.max(margin,Math.min(innerWidth-margin,rect.left+rect.width/2)),top:above?rect.top-7:rect.bottom+7,above,pinned});
 };
 useEffect(()=>()=>{if(dismissTooltip===hide)dismissTooltip=undefined;},[hide]);
 useEffect(()=>{
  if(!tooltip)return;
  const dismiss=(e:KeyboardEvent)=>{if(e.key==='Escape'){if(tooltip.pinned){e.preventDefault();e.stopPropagation();}hide();}};
  window.addEventListener('keydown',dismiss,true);
  window.addEventListener('scroll',hide,true);
  window.addEventListener('resize',hide);
  window.addEventListener('blur',hide);
  return ()=>{
   window.removeEventListener('keydown',dismiss,true);
   window.removeEventListener('scroll',hide,true);
   window.removeEventListener('resize',hide);
   window.removeEventListener('blur',hide);
  };
 },[tooltip,hide]);
 const info=hint;
 return <>
  <button {...props} type={props.type||'button'} title={tooltip?undefined:props.title||(hint?undefined:label)} aria-label={label}
   aria-description={props['aria-description']||(!tooltip?info:undefined)}
   aria-describedby={tooltip?id:props['aria-describedby']} className={`icon-button ${children?'icon-with-label':''} ${className}`}
   onPointerEnter={event=>{props.onPointerEnter?.(event);if(event.pointerType==='mouse'&&!document.querySelector('.control-tooltip.pinned'))show(event.currentTarget);}}
   onPointerLeave={event=>{props.onPointerLeave?.(event);if(!tooltip?.pinned)hide();}}
   onFocus={event=>{props.onFocus?.(event);if(event.currentTarget.matches(':focus-visible'))show(event.currentTarget);}}
   onBlur={event=>{props.onBlur?.(event);hide();}}
   onClick={event=>{
    if(help&&!tooltip?.pinned){event.currentTarget.focus({preventScroll:true});show(event.currentTarget,true);}
    else hide();
    props.onClick?.(event);
   }}><Icon name={icon}/>{children}</button>
  {tooltip&&createPortal(
   <span role="tooltip" id={id} className={'control-tooltip'+(info?' inspector-tip':'')+(tooltip.pinned?' pinned':'')}
    style={{left:tooltip.left,top:tooltip.top,transform:tooltip.above?'translate(-50%,-100%)':'translateX(-50%)'}}>
    {info?<>{!help&&<strong>{label}</strong>}{info}</>:label}
   </span>,overlayHost())}
 </>;
}

/** '?' explains an adjacent setting without changing it. Tap or click to keep the hint open. */
export function InspectorHelp({label,hint}:{label:string;hint:string}){
 return <IconButton icon="help" className="inspector-help" label={label} hint={hint} help/>;
}

/** The short caption is always present on devices with no hover input. */
export function InspectorAction({caption,className='',...props}:Omit<IconButtonProps,'children'|'help'>&{caption?:string}){
 return <IconButton {...props} hint={props.title||props.hint} className={'inspector-action '+className}><span>{caption||props.label}</span></IconButton>;
}

export function InspectorSection({title,icon,section,defaultOpen=false,children,className=''}:React.PropsWithChildren<{title:string;icon?:IconName;section?:string;defaultOpen?:boolean;className?:string}>){
 return <details data-section={section} className={`inspector-section ${className}`} open={defaultOpen||undefined}><summary>{icon&&<Icon name={icon}/>}<span>{title}</span></summary><div className="inspector-section-body">{children}</div></details>;
}
