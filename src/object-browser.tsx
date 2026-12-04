import React,{useState,useEffect,useRef,useContext} from 'react';
import type {Project,TourScene} from './model';
import type {TourRuntime} from './runtime';
import {browserItems} from '../shared/editor-browser.mjs';
import {bubbleLabel,bubbleType,bubbleTypeLabel} from '../shared/bubbles.mjs';
import {Icon,IconButton} from './icons';
import {SceneList,type SceneActions,type SceneFileState} from './scene-list';
import {assetText} from './asset-text';
import {shownOf} from './count-words';
type Scope='scenes'|'views'|'bubbles'|'assets';
const singular:Record<string,string>={scenes:'scene',views:'view',bubbles:'bubble'};
/** "3 of 5 views", "1 of 1 scene"; the browser shows no count over an empty list (its empty sentence says it). */
const browserCount=(shown:number,total:number,scope:string)=>shownOf(shown,total,singular[scope]||scope,scope);
import {AssetsTabContent} from './asset-list';
export function ObjectBrowser({project,scene,base,runtime,scope,onScope,selected,onView,onBubble,sceneActions,sceneFiles={},sceneReplacing={},replaceDisabled=false,onClose,children,readOnly=false}:{project:Project;scene?:TourScene;base:string;runtime:TourRuntime|null;scope:Scope;onScope:(value:Scope)=>void;selected:string;onView:(id:string)=>void;onBubble:(id:string)=>void;sceneActions:SceneActions;sceneFiles?:Record<string,SceneFileState>;sceneReplacing?:Record<string,number|null>;replaceDisabled?:boolean;onClose:()=>void;children?:React.ReactNode;readOnly?:boolean}){
 const [query,setQuery]=useState(''),[prefs,setPrefs]=useState<{sort:string;descending:boolean;type:string}>(()=>{try{const value=JSON.parse(localStorage.getItem('spark-browser-prefs')||'{}');return {sort:['name','created','distance'].includes(value.sort)?value.sort:'name',descending:value.descending===true,type:['all','page','object','scene','viewpoint'].includes(value.type)?value.type:'all'};}catch{return {sort:'name',descending:false,type:'all'};}});
 const [position,setPosition]=useState<number[]>([0,0,0]),[held,setHeld]=useState(false),[focused,setFocused]=useState(false);
 const list=useRef<HTMLDivElement>(null);
 const assetsTab=useContext(AssetsTabContent);
 useEffect(()=>{setQuery('');},[scope]);
 useEffect(()=>{try{localStorage.setItem('spark-browser-prefs',JSON.stringify(prefs));}catch{}},[prefs]);
 const refresh=()=>{if(!runtime)return;const p=runtime.content.worldToLocal(runtime.camera.getWorldPosition(runtime.camera.position.clone()));setPosition(p.toArray());};
 useEffect(()=>{if(!held&&!focused)refresh();if(prefs.sort!=='distance')return;const timer=setInterval(()=>{if(!held&&!focused)refresh();},2000);return()=>clearInterval(timer);},[runtime,scope,scene?.id,prefs.sort,held,focused]);
 useEffect(()=>{list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({block:'nearest'});},[selected,scope]);
 const distance=(item:any)=>Math.hypot(...(item.position||[0,0,0]).map((n:number,i:number)=>n-position[i]))*Math.abs(scene?.transform.scale||1);
 const items=scope==='scenes'?project.scenes:scope==='views'?scene?.viewpoints||[]:scene?.hotspots||[];
 const rows=browserItems(items,{query,sort:scope==='scenes'?'order':prefs.sort,descending:scope==='scenes'?false:prefs.descending,type:scope==='bubbles'?prefs.type:'all',distance,kind:item=>bubbleType(item,project),label:(item:any)=>scope==='bubbles'?bubbleLabel(item,project,scene):item.name});
 // A bubble placed in the viewport must not disappear into the previous filter.
 // Do not clear a user's filter merely because the existing selection is hidden.
 useEffect(()=>{if(scope==='bubbles'&&selected&&items.some(item=>item.id===selected)&&!rows.some((row:any)=>row.item.id===selected)){setQuery('');setPrefs(value=>({...value,type:'all'}));}},[selected,scope]);
 // The Assets tab (issue #42) is tour-wide, like Scenes: no scene name; its list comes from the editor (src/asset-list.tsx).
 const tabList=<div className="browser-tabs" role="tablist" aria-label="Browse tour objects">{(['scenes','views','bubbles','assets'] as Scope[]).map(value=><button role="tab" aria-selected={scope===value} className={scope===value?'active':''} key={value} onClick={()=>{onScope(value);setQuery('');}}>{value==='assets'?assetText.tab:value==='views'?'Views':value[0].toUpperCase()+value.slice(1)}</button>)}</div>;
 if(scope==='assets')return <><div className="sidebar-heading"><h3>Tour browser</h3><IconButton icon="close" label="Hide browser panel" onClick={onClose}/></div>{tabList}{assetsTab}{children}</>;
 return <><div className="sidebar-heading"><h3>Tour browser</h3><IconButton icon="close" label="Hide browser panel" onClick={onClose}/></div>
  {tabList}
  {scope!=='scenes'&&<small className="browser-context">{scene?.name||'Select a scene'}</small>}
  <label className="browser-search"><Icon name="search"/><input aria-label={'Search '+scope} type="search" placeholder={'Search '+scope} value={query} onChange={e=>setQuery(e.target.value)}/></label>
  {scope!=='scenes'&&<div className="browser-order"><select aria-label="Sort objects" value={prefs.sort} onChange={e=>setPrefs({...prefs,sort:e.target.value})}><option value="name">Name</option><option value="created">Created order</option><option value="distance">Distance</option></select><IconButton icon="swap_vert" label={prefs.descending?'Sort ascending':'Sort descending'} onClick={()=>setPrefs({...prefs,descending:!prefs.descending})}/>{prefs.sort==='distance'&&<IconButton icon="refresh" label="Refresh camera distances" onClick={refresh}/>}</div>}
  {scope==='bubbles'&&<select aria-label="Filter bubbles" value={prefs.type} onChange={e=>setPrefs({...prefs,type:e.target.value})}><option value="all">All bubble types</option><option value="page">Information</option><option value="object">Object inspectors</option><option value="scene">Scene links</option><option value="viewpoint">View links</option></select>}
  {scope==='scenes'?<SceneList project={project} base={base} rows={rows} filtered={!!query.trim()} selected={selected} readOnly={readOnly} files={sceneFiles} replacing={sceneReplacing} replaceDisabled={replaceDisabled} actions={sceneActions} emptyText={query?'No matching objects.':assetText.scenes.empty}/>:<div className="object-list" ref={list} onPointerEnter={()=>setHeld(true)} onPointerLeave={()=>setHeld(false)} onFocus={()=>setFocused(true)} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setFocused(false);}}>
   {rows.map(({item,label,distance:metres}:any)=>{const thumb=scope==='views'?item.thumbnail:'';const icon=scope==='bubbles'?({page:'chat_info',object:'view_in_ar',scene:'image_arrow_up',viewpoint:'photo'} as const)[bubbleType(item,project)]:scope==='views'?'photo':'image_arrow_up';let image='';try{if(thumb)image=new URL(thumb,base).href;}catch{}return <button key={item.id} className={'object-row '+(item.id===selected?'selected':'')} aria-current={item.id===selected?'true':undefined} onClick={()=>scope==='views'?onView(item.id):onBubble(item.id)}>
    {image?<img src={image} alt=""/>:<Icon name={icon}/>}
    <span><strong>{label||'Untitled'}</strong><small>{scope==='views'?(item.listed===false?'Unlisted':'Listed'):bubbleTypeLabel(item,project)}{prefs.sort==='distance'?` · ${metres.toFixed(1)} m`:''}</small></span></button>;})}
   {!rows.length&&<p className="muted">{query?'No matching objects.':`No ${scope} in this scene.`}</p>}
  </div>}{items.length>0&&<small className="browser-count">{browserCount(rows.length,items.length,scope)}</small>}{children}</>;
}
