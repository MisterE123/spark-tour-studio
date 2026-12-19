// The asset field (issue #42, specs/assets/README.md 6.1, 8.8, plan.md T6): one component for every file choice in
// the editor. The label line carries Choose… (and Find file… when missing, ✕ when something is chosen); the box shows
// the picture or icon, the name (a link to the Assets tab), the size and how many other places use it. Choose… opens
// a list of the tour's assets of that kind, then "Add a new … file…", "Convert from PLY…" (objects) and "Use a web
// address…" (pictures, sounds, videos, links). Dropping a picture on a picture field adds and chooses it.
// Each field carries `data-asset-place` so the Asset inspector's Used in can jump to it.
import {problemText} from './problem-text';
import React,{createContext,useContext,useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {overlayHost} from './overlay-host';
import {Icon} from './icons';
import type {AssetAddKind} from './model';
import {assetText} from './asset-text';
import {AssetGlyph,glyphFor} from './asset-icons';
import {AssetThumb} from './asset-list';
import {byName,type AssetItem} from './asset-inventory';
import {useEditorImport} from './editor-imports';
import {addKinds,fitsGroup} from './asset-manager';
import {defaultAssetName,type AssetGroup} from '../shared/assets.mjs';
import {normalizeContentResource} from '../shared/rich-text.mjs';
import './asset-field.css';

/** What the fields need from the asset manager (src/asset-manager.tsx `fieldEnv`). */
export interface AssetFieldEnv {
 items:readonly AssetItem[];base:string;loaded:boolean;
 /** Remember an added file's original name (written into the tour when it is used) and the group it was added for. */
 remember:(ref:string,name:string,group:AssetGroup)=>void;
 find:(item:AssetItem)=>void;show:(ref:string)=>void;setStatus:(text:string)=>void;
 /** The Assets tab's facts are read again (a field's chooser opens). */
 refresh:()=>void;
}
const standalone:AssetFieldEnv={items:[],base:typeof location==='undefined'?'':location.href,loaded:false,remember:()=>{},find:()=>{},show:()=>{},setStatus:()=>{},refresh:()=>{}};
export const AssetFieldContext=createContext<AssetFieldEnv>(standalone);

const isWeb=(value:string)=>/^https?:\/\//i.test(value.trim());
/** A web address a field accepts: http(s), no user name or password (as the scene's web form). */
export function webAddressOk(value:string){
 try{const url=new URL(value.trim());return (url.protocol==='https:'||url.protocol==='http:')&&!url.username&&!url.password&&!!url.hostname;}catch{return false;}
}
function lookup(items:readonly AssetItem[],value:string){
 if(!value)return undefined;
 const candidates=new Set([value,value.replace(/^\.\//,'')]);try{const n=normalizeContentResource(value);if(n)candidates.add(n);}catch{}
 return items.find(i=>candidates.has(i.ref));
}

export interface AssetFieldProps {
 label:string;
 /** The groups the chooser lists; the first names the kind ("Add a new image file…"). */
 groups:AssetGroup[];
 value:string;
 /** The place key of shared/assets.mjs (`cover`, `scene:{id}:picture`, `page:{id}:object`…). */
 place:string;
 onChange:(ref:string)=>void;
 /** ✕: empties this place; by default onChange(''). */
 onClear?:()=>void;
 disabled?:boolean;
 /** Pictures, sounds, videos and links may be web addresses. */
 web?:boolean;
 /** Objects: "Convert from PLY…". */
 onConvert?:()=>void;
 /** The file dialog's kinds for "Add a new … file…"; by default the first group's. */
 kinds?:AssetAddKind[];
}

export function AssetField({label,groups,value,place,onChange,onClear,disabled=false,web=false,onConvert,kinds}:AssetFieldProps){
 const env=useContext(AssetFieldContext),transaction=useEditorImport(),labelId=useId();
 const [open,setOpen]=useState(false),[drag,setDrag]=useState(false),[working,setWorking]=useState(false);
 const choose=useRef<HTMLButtonElement>(null);
 const group=groups[0],kind=assetText.groupKinds[group];
 const item=lookup(env.items,value);
 const others=item?Math.max(0,item.places.length-(item.places.some(p=>p.key===place)?1:0)):0;
 const name=item?.name||(value?defaultAssetName(value):'');
 const detail=item?(item.web?assetText.web:assetText.field.detail(item.fact?.bytes,others)):value&&isWeb(value)?assetText.web:'';
 const drop=group==='images';
 const take=async(read:()=>Promise<{ref:string;name:string}|null|undefined>)=>{
  if(disabled||working)return;setWorking(true);
  try{await transaction(read,result=>{
   env.remember(result.ref,result.name,group);
   if(!groups.some(g=>fitsGroup(g,result.ref))){env.setStatus(assetText.messages.wrongKind(kind));env.refresh();return;}
   onChange(result.ref);
  });}catch(error){env.setStatus(problemText(error));}
  finally{setWorking(false);}
 };
 const addNew=()=>{
  const studio=window.studio;if(!studio?.addAssets)return;
  void take(async()=>{
   const results=await studio.addAssets(kinds||addKinds[group]);
   const chosen=results.find((r):r is {ref:string;name:string}=>'ref' in r&&!!r.ref);
   if(!chosen){const failed=results.find(r=>'error' in r) as {error:string}|undefined;if(failed)env.setStatus(failed.error);return null;}
   return chosen;
  });
 };
 const missing=!!item?.missing;
 return <div className={'asset-field'+(drag?' dragging':'')} data-asset-place={place}>
  <div className="asset-field-head">
   <span id={labelId}>{label}</span>
   {missing&&item&&<button type="button" className="asset-field-link" disabled={disabled} onClick={()=>env.find(item)}>{assetText.inspector.findFile}</button>}
   <button type="button" ref={choose} className="asset-field-link" aria-haspopup="dialog" aria-expanded={open} aria-describedby={labelId} disabled={disabled||working} onClick={()=>{setOpen(!open);if(!open)env.refresh();}}>{assetText.field.choose}</button>
   {value&&<button type="button" className="asset-field-clear" aria-label={assetText.field.clear} title={assetText.field.clear} aria-describedby={labelId} disabled={disabled} onClick={()=>(onClear||(()=>onChange('')))()}><Icon name="close" size={15}/></button>}
  </div>
  <div className={'asset-field-box'+(value?'':' empty')} title={drop&&!disabled?assetText.field.drop:undefined}
   onDragOver={e=>{if(!drop||disabled)return;e.preventDefault();setDrag(true);}} onDragLeave={()=>setDrag(false)}
   onDrop={e=>{if(!drop)return;e.preventDefault();setDrag(false);const file=e.dataTransfer.files[0],studio=window.studio;if(file&&studio)void take(()=>studio.importImageFile(file,true));}}>
   {item?<AssetThumb item={item} base={env.base}/>:<span className="thumb icon"><AssetGlyph name={value?glyphFor(group,value):glyphFor(group)} size={18}/></span>}
   <span className="asset-field-text">
    {value?<><button type="button" className="asset-field-name" title={item?assetText.field.showInAssets:name} disabled={!item} onClick={()=>item&&env.show(item.ref)}>{name}</button>
     <small>{missing?<span className="pill missing">{assetText.pills.missing}</span>:detail}</small></>
     :<><span className="asset-field-name">{assetText.field.empty(kind)}</span>{drop&&<small>{assetText.field.drop}</small>}</>}
   </span>
  </div>
  {open&&<AssetChooser anchor={choose} groups={groups} kind={kind} current={item?.ref||value} web={web} onConvert={onConvert} label={label}
   onClose={(focus)=>{setOpen(false);if(focus)choose.current?.focus();}}
   onChoose={ref=>{setOpen(false);choose.current?.focus();if(ref!==(item?.ref||value))onChange(ref);}}
   onAdd={()=>{setOpen(false);addNew();}}/>}
 </div>;
}

function AssetChooser({anchor,groups,kind,current,web,onConvert,label,onClose,onChoose,onAdd}:{
 anchor:React.RefObject<HTMLButtonElement|null>;groups:AssetGroup[];kind:string;current:string;web:boolean;onConvert?:()=>void;label:string;
 onClose:(focus:boolean)=>void;onChoose:(ref:string)=>void;onAdd:()=>void;
}){
 const env=useContext(AssetFieldContext),popup=useRef<HTMLDivElement>(null);
 const [query,setQuery]=useState(''),[address,setAddress]=useState<string|null>(null);
 const all=env.items.filter(i=>groups.includes(i.group)).sort(byName);
 const shown=query.trim()?all.filter(i=>i.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())):all;
 useLayoutEffect(()=>{
  const el=popup.current,button=anchor.current;if(!el||!button)return;
  const r=button.getBoundingClientRect(),w=el.offsetWidth,h=el.offsetHeight,EDGE=8;
  let left=r.right-w,top=r.bottom+6;if(top+h>innerHeight-EDGE)top=Math.max(EDGE,r.top-h-6);
  left=Math.max(EDGE,Math.min(left,innerWidth-EDGE-w));
  el.style.left=Math.round(left)+'px';el.style.top=Math.round(top)+'px';el.style.visibility='visible';
  (el.querySelector<HTMLElement>('input')||el.querySelector<HTMLElement>('[aria-selected="true"]')||el.querySelector<HTMLElement>('button'))?.focus();
 },[]);
 useEffect(()=>{
  const away=(e:PointerEvent)=>{if(!popup.current?.contains(e.target as Node)&&!anchor.current?.contains(e.target as Node))onClose(false);};
  document.addEventListener('pointerdown',away,true);return()=>document.removeEventListener('pointerdown',away,true);
 },[onClose]);
 const keys=(e:React.KeyboardEvent<HTMLDivElement>)=>{
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose(true);return;}
  if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key)||(e.target as HTMLElement).matches('input[type=url]'))return;
  e.preventDefault();
  const buttons=[...(popup.current?.querySelectorAll<HTMLElement>('.asset-option,.asset-chooser-action')||[])],i=buttons.indexOf(document.activeElement as HTMLElement);
  const next=e.key==='Home'?0:e.key==='End'?buttons.length-1:i<0?0:(i+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;
  buttons[next]?.focus();
 };
 const ok=address!==null&&webAddressOk(address);
 return createPortal(<div ref={popup} className="asset-chooser" role="dialog" aria-label={label} onKeyDown={keys}>
  {all.length>8&&<label className="browser-search"><Icon name="search" size={16}/><input type="search" aria-label={assetText.field.find(kind)} placeholder={assetText.field.find(kind)} value={query} onChange={e=>setQuery(e.target.value)}/></label>}
  {shown.length>0&&<div className="asset-options" role="listbox" aria-label={label}>{shown.map(item=>{
   const n=item.places.length,selected=item.ref===current;
   return <button type="button" key={item.ref} className="asset-option" role="option" aria-selected={selected} onClick={()=>onChoose(item.ref)}>
    <AssetThumb item={item} base={env.base}/>
    <span className="asset-option-text"><strong>{item.name}</strong><small>{item.missing?<span className="pill missing">{assetText.pills.missing}</span>:item.web?assetText.webDetail(n):assetText.field.row('',item.fact?.bytes,n)}</small></span>
    <span className="asset-option-tick" aria-hidden="true">{selected?'✓':''}</span>
   </button>;})}</div>}
  {shown.length>0&&<div className="asset-chooser-separator" role="separator"/>}
  <button type="button" className="asset-chooser-action" onClick={onAdd}><Icon name="add" size={18}/>{assetText.field.addNew(kind)}</button>
  {onConvert&&<button type="button" className="asset-chooser-action" onClick={()=>{onClose(false);onConvert();}}><Icon name="refresh" size={18}/>{assetText.field.convert}</button>}
  {web&&(address===null
   ?<button type="button" className="asset-chooser-action" onClick={()=>setAddress('')}><Icon name="link" size={18}/>{assetText.field.webAddress}</button>
   :<form className="asset-chooser-web" onSubmit={e=>{e.preventDefault();if(ok)onChoose(address!.trim());}}>
     <input type="url" autoFocus aria-label={assetText.field.webAddress} placeholder="https://" value={address} aria-invalid={address&&!ok?true:undefined} onChange={e=>setAddress(e.target.value)}/>
     <button type="submit" className="icon-button" aria-label={assetText.field.webAddress} title={assetText.field.webAddress} disabled={!ok}><Icon name="check_circle" size={18}/></button>
    </form>)}
 </div>,overlayHost());
}
