import React,{useEffect,useId,useRef,useState} from 'react';
import type {Project} from './model';
import {projectColors} from '../shared/project-colors.mjs';
import {Icon,InspectorHelp} from './icons';
import './project-color.css';

type ColorProps={
 project:Project; label:string; caption?:string; help?:string; disabled?:boolean;
 value:string; onChange:(color:string)=>void;
 source?:string; reset?:{label:string;action:()=>void};
};

function paletteHex(text:string){
 const digits=text.trim().replace(/^#/,'');
 if(!/^(?:[\da-f]{3}|[\da-f]{6})$/i.test(digits))return;
 return '#'+(digits.length===3?[...digits].map(c=>c+c).join(''):digits).toLowerCase();
}

export function ProjectColor({project,label,caption=label,value,onChange,disabled,source,reset,help}:ColorProps){
 const [draft,setDraft]=useState<string>(),[expanded,setExpanded]=useState(false),panelId=useId();
 const input=useRef<HTMLInputElement>(null);
 const palette=expanded?projectColors(project):undefined;
 useEffect(()=>{input.current!.value=value;},[value]);
 // A native color picker fires "input" for intermediate steps. Only the native
 // "change" event commits a choice to the project's palette and undo stack.
 useEffect(()=>{
  const el=input.current!;
  const commit=()=>onChange(el.value);
  el.addEventListener('change',commit);
  return ()=>el.removeEventListener('change',commit);
 },[onChange]);
 const swatches=(title:string,colors:string[])=>colors.length>0&&<div className="color-swatches">
  <span>{title}</span>
  {colors.map(color=><button type="button" key={color} title={color.toUpperCase()} aria-label={`Use ${color.toUpperCase()} for ${label}`} disabled={disabled}
   style={{backgroundColor:color}} aria-pressed={color===value.toLowerCase()} onClick={()=>{onChange(color);setExpanded(false);}}/>)}
 </div>;
 return <div className="project-color" role="group" aria-label={label+' controls'}>
  <div className="color-heading">
   <span>{caption}</span>{help&&<InspectorHelp label={label+' help'} hint={help}/>}
   {reset?<button type="button" disabled={disabled} aria-label={reset.label+' for '+label} onClick={reset.action}><Icon name="undo" size={15}/>{reset.label}</button>:source&&<small>{source}</small>}
  </div>
  <div className="color-entry">
   <input type="color" ref={input} disabled={disabled} aria-label={label} title={'Choose '+label.toLowerCase()} defaultValue={value}/>
   <input type="text" aria-label={label+' hex'} disabled={disabled} spellCheck={false} autoComplete="off" placeholder="#RRGGBB"
    value={draft??value.toUpperCase()} onChange={e=>setDraft(e.target.value)}
    aria-invalid={draft!==undefined&&!paletteHex(draft)} title="Enter a three or six digit hex color"
    onBlur={()=>{const color=draft&&paletteHex(draft);if(color)onChange(color);setDraft(undefined);}}
    onKeyDown={event=>{
     if(event.key==='Enter'){event.preventDefault();if(draft===undefined||paletteHex(draft))event.currentTarget.blur();}
     if(event.key==='Escape'){event.stopPropagation();event.preventDefault();setDraft(undefined);}
    }}/>
   <button type="button" className="color-list-toggle" aria-label={'Project colors for '+label} aria-controls={panelId} aria-expanded={expanded}
    disabled={disabled} onClick={()=>setExpanded(!expanded)}>Project colors</button>
  </div>
  {palette&&<div className="color-list" role="group" id={panelId} aria-label="Project colors">
   {swatches('Recent',palette.recent)}{swatches('In use',palette.others)}
   {!palette.recent.length&&!palette.others.length&&<span>Choose a color to add it here.</span>}
  </div>}
 </div>;
}
