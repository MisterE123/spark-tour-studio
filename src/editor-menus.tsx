import React,{useState,useEffect,useRef} from 'react';
import {Icon} from './icons';import type {IconName} from './material-symbols';
/** `detail` is a second, smaller line (a folder path); `items` makes the entry open a submenu (File > Open recent). */
export interface MenuAction {label:string;icon?:IconName;shortcut?:string;disabled?:boolean;checked?:boolean;detail?:string;items?:MenuAction[];run?:()=>void}
export const arrowFocus=(e:React.KeyboardEvent<HTMLDivElement>)=>{if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;e.preventDefault();e.stopPropagation();const items=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>(':scope > button:not(:disabled), :scope > .editor-submenu > button:not(:disabled)')),current=items.indexOf(document.activeElement as HTMLButtonElement);items[e.key==='Home'?0:e.key==='End'?items.length-1:(current+(e.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus();};
export function MenuItem({action,close}:{action:MenuAction;close:()=>void}){
 return <button role={action.checked===undefined?'menuitem':'menuitemcheckbox'} aria-label={action.detail?`${action.label}, ${action.detail}`:action.label} aria-checked={action.checked} disabled={action.disabled} title={action.detail||action.label} onClick={()=>{close();action.run?.();}}>{action.icon?<Icon name={action.icon}/>:<span className="menu-icon-space">{action.checked?'✓':''}</span>}{action.detail?<span className="menu-text"><span>{action.label}</span><span className="menu-detail">{action.detail}</span></span>:<span>{action.label}</span>}{action.shortcut&&<kbd>{action.shortcut}</kbd>}</button>;
}
function Submenu({action,close}:{action:MenuAction;close:()=>void}){
 const [open,setOpen]=useState(false),ref=useRef<HTMLDivElement>(null);
 const focusFirst=()=>setTimeout(()=>ref.current?.querySelector<HTMLButtonElement>('.editor-menu-popup button:not(:disabled)')?.focus(),0);
 return <div className="editor-submenu" ref={ref} onPointerLeave={()=>setOpen(false)}>
  <button role="menuitem" aria-label={action.label} aria-haspopup="menu" aria-expanded={open} disabled={action.disabled} title={action.label} onPointerEnter={()=>setOpen(true)} onClick={()=>{setOpen(!open);if(!open)focusFirst();}} onKeyDown={e=>{if(e.key==='ArrowRight'||e.key==='Enter'||e.key===' '){e.preventDefault();setOpen(true);focusFirst();}}}>{action.icon?<Icon name={action.icon}/>:<span className="menu-icon-space"/>}<span>{action.label}</span><Icon name="chevron_right" size={16}/></button>
  {open&&!action.disabled&&<div className="editor-menu-popup" role="menu" aria-label={action.label} onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='Escape'){e.preventDefault();e.stopPropagation();setOpen(false);ref.current?.querySelector<HTMLButtonElement>(':scope > button')?.focus();return;}arrowFocus(e);}}>{(action.items||[]).map((item,i)=><MenuItem key={i} action={item} close={close}/>)}</div>}
 </div>;
}
export function EditorMenus({groups}:{groups:Record<string,MenuAction[]>}){
 const [open,setOpen]=useState(''),ref=useRef<HTMLElement>(null);
 useEffect(()=>{const close=(event:PointerEvent)=>{if(!ref.current?.contains(event.target as Node))setOpen('');},escape=(event:KeyboardEvent)=>{if(event.key==='Escape')setOpen('');};document.addEventListener('pointerdown',close);document.addEventListener('keydown',escape);return()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',escape);};},[]);
 return <nav className="editor-menu-bar" aria-label="Editor menu" ref={ref}>{Object.entries(groups).map(([title,actions])=><div className="editor-menu" key={title}><button aria-haspopup="menu" aria-expanded={open===title} onClick={()=>setOpen(open===title?'':title)} onKeyDown={e=>{if(e.key==='ArrowDown'){e.preventDefault();setOpen(title);setTimeout(()=>ref.current?.querySelector<HTMLButtonElement>('[role="menu"] button:not(:disabled)')?.focus(),0);}}}>{title}</button>{open===title&&<div className="editor-menu-popup" role="menu" aria-label={title} onKeyDown={arrowFocus}>{actions.map((action,i)=>action.items?<Submenu key={i} action={action} close={()=>setOpen('')}/>:<MenuItem key={i} action={action} close={()=>setOpen('')}/>)}</div>}</div>)}</nav>;
}
