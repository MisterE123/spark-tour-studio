import React,{useEffect,useRef,useState} from 'react';
import {Icon,IconButton,type IconName} from './icons';
import {Button,Field} from './ui';
import {LoadingRing} from './loading-line';
import {checkHostedScene,HOSTED_SCENE_ACCEPTS} from '../shared/hosted-scene.mjs';

// One place a new scene starts (#27). A further source, such as a storage
// bucket, is one more row in SCENE_TYPES and, if it needs one, its own panel.
export type NewSceneKind='sog'|'sogs'|'ply'|'web';
export const SCENE_TYPES:{kind:NewSceneKind;icon:IconName;name:string;says:string}[]=[
 {kind:'sog',icon:'view_in_ar',name:'A .sog file on this computer',says:'One compact file, ready to show.'},
 {kind:'sogs',icon:'folder_open',name:'A SOGS folder on this computer',says:'A streamed scene: a folder with meta.json or lod-meta.json, or the .zip it was downloaded as.'},
 {kind:'ply',icon:'tune',name:'A PLY file to convert',says:'A raw scan; Studio converts it in the import queue.'},
 {kind:'web',icon:'link',name:'A scene on the web',says:'A .sog file or a SOGS lod-meta.json already hosted somewhere, by its address.'},
];

// The address field and its checks, shared by the chooser and Replace scene splat.
export function HostedSceneForm({submitLabel,disabled,onAccept,onBack,autoFocus=true}:{submitLabel:string;disabled:boolean;onAccept:(url:string,note?:string)=>void;onBack?:()=>void;autoFocus?:boolean}){
 const [address,setAddress]=useState(''),[checking,setChecking]=useState(false),[problem,setProblem]=useState('');
 const field=useRef<HTMLInputElement>(null),abort=useRef<AbortController|null>(null);
 useEffect(()=>{if(autoFocus)field.current?.focus();return()=>abort.current?.abort();},[autoFocus]);
 const check=async()=>{
  abort.current?.abort();const controller=new AbortController();abort.current=controller;
  setChecking(true);setProblem('');
  try{
   const result=await checkHostedScene(address,{signal:controller.signal});
   if(controller.signal.aborted)return;
   if(!result.ok){setProblem(result.message);field.current?.focus();return;}
   onAccept(result.url,result.note);
  }finally{if(abort.current===controller){abort.current=null;setChecking(false);}}
 };
 return <form noValidate onSubmit={event=>{event.preventDefault();if(!checking&&address.trim())void check();}} onKeyDown={event=>{if(event.key==='Escape'&&checking){event.preventDefault();event.stopPropagation();abort.current?.abort();}}}>
  <p className="muted">{HOSTED_SCENE_ACCEPTS} Studio checks the address first; nothing is copied to the project.</p>
  <Field label="Scene address"><input ref={field} type="url" inputMode="url" spellCheck={false} placeholder="https://example.com/scenes/hall/lod-meta.json" value={address} disabled={checking} onChange={event=>{setAddress(event.target.value);setProblem('');}}/></Field>
  <p className={'new-scene-status'+(problem?' problem':'')} role={problem?'alert':'status'}>{checking?<><LoadingRing small/>Checking the address\u2026</>:problem}</p>
  <div className="actions">{onBack&&<Button onClick={()=>{abort.current?.abort();onBack();}}>Back</Button>}<button type="submit" className="primary" disabled={checking||!address.trim()||disabled}>{submitLabel}</button></div>
 </form>;
}

export function NewSceneDialog({onChoose,onAddHosted,onClose,localDisabled,webDisabled}:{onChoose:(kind:Exclude<NewSceneKind,'web'>)=>void;onAddHosted:(url:string,note?:string)=>void;onClose:()=>void;localDisabled:boolean;webDisabled:boolean}){
 const [web,setWeb]=useState(false);
 const list=useRef<HTMLUListElement>(null);
 const buttons=()=>[...(list.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')||[])];
 useEffect(()=>{if(!web)buttons()[0]?.focus();},[web]);
 const disabled=(kind:NewSceneKind)=>kind==='web'?webDisabled:localDisabled;
 const choose=(kind:NewSceneKind)=>{if(disabled(kind))return;if(kind==='web'){setWeb(true);return;}onChoose(kind);};
 const keys=(event:React.KeyboardEvent)=>{
  if(event.key==='Escape'){if(event.defaultPrevented)return;event.preventDefault();event.stopPropagation();onClose();return;}
  if(web||!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
  const all=buttons(),at=all.indexOf(document.activeElement as HTMLButtonElement);if(!all.length)return;event.preventDefault();
  const next=event.key==='Home'?0:event.key==='End'?all.length-1:(at+(event.key==='ArrowDown'?1:-1)+all.length)%all.length;all[next].focus();
 };
 return <div className="modal-shade" onKeyDown={keys}><section className="dialog new-scene-dialog" role="dialog" aria-modal="true" aria-label="New scene">
  <header><h2>{web?'A scene on the web':'New scene'}</h2><IconButton icon="close" label="Close new scene" onClick={onClose}/></header>
  {!web?<><p className="muted">What is the scene made from?</p><ul className="new-scene-types" ref={list}>{SCENE_TYPES.map(type=><li key={type.kind}><button type="button" className="new-scene-type" disabled={disabled(type.kind)} onClick={()=>choose(type.kind)}><Icon name={type.icon} size={26}/><span><strong>{type.name}</strong><small>{type.says}</small></span></button></li>)}</ul></>
  :<HostedSceneForm submitLabel="Check and add" disabled={webDisabled} onAccept={onAddHosted} onBack={()=>setWeb(false)}/>}
 </section></div>;
}