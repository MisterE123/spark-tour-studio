// The Tour browser's scene list (issue #42, specs/assets/README.md section 5, plan.md T4): rows in tour order with
// the visitor's card number and the START pill, drag to reorder (Alt+Up/Down from the keyboard, announced), the row
// menu of src/row-menu.tsx, rename in place, F2, Delete and Ctrl+D. The editor does every tour change, each one
// undoable step, through `SceneActions`; this file holds only the list's own state (focus, rename, drag).
import {LoadingRing} from './loading-line';
import React,{useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import type {AssetFact,Hosting,Project,TourScene} from './model';
import {sceneThumbnail} from '../shared/viewpoints.mjs';
import {sceneFiles} from '../shared/assets.mjs';
import {sogEntryType,splatEntryName} from '../shared/splat-format.mjs';
import {sceneFileName as assetFileName} from './asset-inventory';
import {Icon} from './icons';
import {RowMoreButton,rowRoleProps,useRowMenu,type RowMenuEntry} from './row-menu';
import {assetText} from './asset-text';
import './scene-list.css';

const text=assetText.scenes;
/** README 5.2: a press becomes a drag after this many pixels; on touch only after a hold, so a swipe still scrolls. */
const DRAG_SLOP=4,TOUCH_HOLD_MS=300,EDGE=28;

/** A scene's own files (README 4.2): the splat reference, whether it is on the web, and what the disk says. */
export interface SceneFileState {ref:string;web:boolean;fact?:AssetFact}
/** Scene id → its splat; `refresh` reads the disk again (after Find scene files…); `reading` until the first answer for the open project. */
export interface SceneFilesState {files:Record<string,SceneFileState>;refresh:()=>void;reading:boolean}

/**
 * The splat of every scene with its facts from the desktop (`asset:facts`, T2): read when the scenes' files change,
 * when the window regains focus and on `refresh`. No file is read, only its size and whether it is there. Until the
 * first answer for the open project nothing has facts (so no scene looks missing); later reads keep the last answer.
 */
export function useSceneFiles(project:Project,hosting:Hosting,path:string):SceneFilesState{
 const list=useMemo(()=>{try{return sceneFiles(project,hosting).filter(file=>file.field==='source');}catch{return [];}},[project.scenes,hosting]);
 const key=list.map(file=>file.sceneId+'\n'+file.ref).join('\n');
 const [state,setState]=useState<{path:string;facts:Record<string,AssetFact>|null}>({path,facts:null}),[tick,setTick]=useState(0);
 const live=useRef({project,hosting,list});live.current={project,hosting,list};
 const facts=useMemo(()=>state.path===path&&state.facts||{},[state,path]);
 useEffect(()=>{
  const refs=live.current.list.filter(file=>!file.web).map(file=>file.ref),studio=window.studio;
  if(!path||!refs.length||typeof studio?.assetFacts!=='function'){setState({path,facts:{}});return;}
  let current=true;
  Promise.resolve(studio.assetFacts(live.current.project,live.current.hosting,refs)).then(result=>{if(current&&result?.refs)setState({path,facts:result.refs});},()=>{});
  return ()=>{current=false;};
 },[key,path,tick]);
 useEffect(()=>{const again=()=>setTick(n=>n+1);window.addEventListener('focus',again);return ()=>window.removeEventListener('focus',again);},[]);
 const refresh=useCallback(()=>setTick(n=>n+1),[]);
 const files=useMemo(()=>Object.fromEntries(list.map(file=>[file.sceneId,{ref:file.ref,web:file.web,fact:file.web?undefined:facts[file.ref]}])),[list,facts]);
 return {files,refresh,reading:!!path&&!(state.path===path&&state.facts)};
}

/** What the list asks the editor to do. Each tour change is one undoable step there. */
export interface SceneActions {
 select:(id:string)=>void;
 /** Put the scene at index `to` of the tour order. */
 move:(id:string,to:number)=>void;
 rename:(id:string,name:string)=>void;
 setStart:(id:string)=>void;
 /** Returns the copy's id; the list then renames it in place. */
 duplicate:(id:string)=>string|undefined;
 replace:(id:string)=>void;
 /** Find scene files…: the splat, or `ref` (its collision, from the Assets tab). */
 find:(id:string,ref?:string)=>void;
 /** Absent when the desktop cannot show files (the item is hidden). */
 reveal?:(id:string)=>void;
 /** Opens the delete confirmation. */
 remove:(id:string)=>void;
}
/** One visible row: the scene and its place in the tour (its number is index + 1, filtered or not). */
export interface SceneRowData {item:TourScene;index:number}

/** Focus the row of a scene once it is rendered (after a delete, focus goes to the scene that took its place). */
export function focusSceneRow(id:string){
 requestAnimationFrame(()=>document.querySelector<HTMLElement>(`.scene-list [data-scene-id="${CSS.escape(id)}"]`)?.focus());
}

type Rename={id:string;value:string;error:string};
type Drag={id:string;name:string;from:number;pointerId:number;x:number;y:number;offset:number;started:boolean;armed:boolean;timer:number;
 to:number;ghost?:HTMLElement;line?:HTMLElement;scroll:number;frame:number;lastY:number};

export function SceneList({project,base,rows,filtered,selected,readOnly,files,replacing,replaceDisabled,actions,emptyText}:{
 project:Project;base:string;rows:SceneRowData[];filtered:boolean;selected:string;readOnly:boolean;
 files:Record<string,SceneFileState>;
 /** Scenes whose files are being replaced: the percent, or null while it is not known yet. */
 replacing:Record<string,number|null>;
 /** Replace scene files… is off for every scene (no project folder, Studio busy). */
 replaceDisabled:boolean;
 actions:SceneActions;emptyText:string;
}){
 const list=useRef<HTMLDivElement>(null);
 const [renaming,setRenaming]=useState<Rename|null>(null);
 const [announcement,setAnnouncement]=useState('');
 const [dragging,setDragging]=useState('');
 const focusAfter=useRef('');
 const drag=useRef<Drag|null>(null);
 const suppressClick=useRef(false);
 const impl=useRef({onMove:(_:PointerEvent)=>{},onUp:(_:PointerEvent)=>{},onCancel:(_:PointerEvent)=>{},onKey:(_:KeyboardEvent)=>{}});
 const listeners=useRef({move:(e:PointerEvent)=>impl.current.onMove(e),up:(e:PointerEvent)=>impl.current.onUp(e),cancel:(e:PointerEvent)=>impl.current.onCancel(e),key:(e:KeyboardEvent)=>impl.current.onKey(e)});
 const total=project.scenes.length;
 const actionsRef=useRef(actions);actionsRef.current=actions;
 const rowsRef=useRef(rows);rowsRef.current=rows;
 const canDrag=!readOnly&&!filtered&&!renaming;
 const announce=useCallback((message:string)=>{setAnnouncement('');requestAnimationFrame(()=>setAnnouncement(message));},[]);

 // Focus stays on a row the list moved, renamed or selected from the keyboard (React moves the node, which blurs it).
 useLayoutEffect(()=>{
  const id=focusAfter.current;if(!id)return;
  const row=list.current?.querySelector<HTMLElement>(`[data-scene-id="${CSS.escape(id)}"]`);
  if(row){focusAfter.current='';row.focus({preventScroll:true});row.scrollIntoView({block:'nearest'});}
 });
 // A scene selected elsewhere (the canvas, a jump) is scrolled into view; not one chosen in the list, whose open menu
 // would close on the scroll.
 useEffect(()=>{if(!list.current?.contains(document.activeElement))list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({block:'nearest'});},[selected]);

 const focusRow=(id:string)=>{focusAfter.current=id;};
 const moveBy=(id:string,by:number)=>{
  const from=project.scenes.findIndex(scene=>scene.id===id),to=from+by;
  if(readOnly||from<0||to<0||to>=total)return;
  actionsRef.current.move(id,to);
  announce(text.announceMove(project.scenes[from].name,to+1,total));
  focusRow(id);
 };
 const startRename=(id:string,value?:string)=>{
  const scene=project.scenes.find(s=>s.id===id);if(readOnly)return;
  setRenaming({id,value:value??scene?.name??'',error:''});
 };
 const finishRename=(keep:boolean)=>{
  const r=renaming;if(!r)return;
  if(!keep){setRenaming(null);focusRow(r.id);return;}
  const name=r.value.trim(),scene=project.scenes.find(s=>s.id===r.id);
  if(!scene){setRenaming(null);return;}
  if(!name){setRenaming({...r,error:text.emptyName});return;}
  const clash=project.scenes.find(s=>s.id!==r.id&&s.name.trim().toLocaleLowerCase()===name.toLocaleLowerCase());
  if(clash){setRenaming({...r,error:text.clash(clash.name)});return;}
  setRenaming(null);focusRow(r.id);
  if(name!==scene.name)actionsRef.current.rename(r.id,name);
 };
 const duplicate=(id:string)=>{
  if(readOnly)return;
  const copy=actionsRef.current.duplicate(id);
  if(copy){const name=project.scenes.find(s=>s.id===id)?.name||'';setRenaming({id:copy,value:text.copyName(name),error:''});}
 };

 // ---- Drag (pointer events; README 5.2) ----
 const dropTarget=(y:number,d:Drag)=>{
  const others=[...list.current?.querySelectorAll<HTMLElement>('[data-scene-id]')??[]].filter(row=>row.dataset.sceneId!==d.id);
  let to=0;for(const row of others){const box=row.getBoundingClientRect();if(y>box.top+box.height/2)to++;}
  return {to,others};
 };
 const placeLine=(d:Drag,others:HTMLElement[])=>{
  const box=list.current!.getBoundingClientRect();
  if(!d.line){d.line=document.createElement('div');d.line.className='scene-drop-line';d.line.setAttribute('aria-hidden','true');document.body.append(d.line);}
  let y:number;
  if(!others.length)y=box.top+4;
  else if(d.to<others.length)y=others[d.to].getBoundingClientRect().top-3;
  else y=others[others.length-1].getBoundingClientRect().bottom+1;
  y=Math.max(box.top,Math.min(box.bottom-2,y));
  Object.assign(d.line.style,{top:`${y}px`,left:`${box.left+4}px`,width:`${box.width-8}px`});
 };
 const track=(d:Drag,y:number)=>{
  d.lastY=y;
  if(d.ghost)d.ghost.style.top=`${y-d.offset}px`;
  const {to,others}=dropTarget(y,d);
  if(to!==d.to){d.to=to;announce(text.drag.over(d.name,to+1));}
  placeLine(d,others);
 };
 const autoscroll=(d:Drag)=>{
  cancelAnimationFrame(d.frame);
  if(!d.scroll)return;
  const step=()=>{const el=list.current;if(!el||drag.current!==d||!d.scroll)return;el.scrollTop+=d.scroll;track(d,d.lastY);d.frame=requestAnimationFrame(step);};
  d.frame=requestAnimationFrame(step);
 };
 const endDrag=(d:Drag)=>{
  window.clearTimeout(d.timer);cancelAnimationFrame(d.frame);d.ghost?.remove();d.line?.remove();
  drag.current=null;setDragging('');
  const l=listeners.current;window.removeEventListener('pointermove',l.move);window.removeEventListener('pointerup',l.up);window.removeEventListener('pointercancel',l.cancel);window.removeEventListener('keydown',l.key,true);
 };
 const cancel=(d:Drag)=>{
  const started=d.started;endDrag(d);
  if(started){announce(text.drag.cancelled(d.name,d.from+1));focusRow(d.id);}
 };
 function onMove(e:PointerEvent){
  const d=drag.current;if(!d||e.pointerId!==d.pointerId)return;
  if(!d.started){
   if(Math.hypot(e.clientX-d.x,e.clientY-d.y)<DRAG_SLOP)return;
   if(!d.armed){endDrag(d);return;}// a touch that moved before the hold: the list scrolls instead
   const row=list.current?.querySelector<HTMLElement>(`[data-scene-id="${CSS.escape(d.id)}"]`);if(!row){endDrag(d);return;}
   d.started=true;setDragging(d.id);
   const box=row.getBoundingClientRect(),ghost=row.cloneNode(true) as HTMLElement;
   ghost.className=row.className+' scene-drag-ghost';
   for(const attribute of ['role','aria-selected','aria-label','tabindex','data-scene-id','id','title'])ghost.removeAttribute(attribute);
   ghost.setAttribute('aria-hidden','true');ghost.querySelector('.row-more')?.remove();
   Object.assign(ghost.style,{width:`${box.width}px`,left:`${box.left+6}px`,top:`${box.top}px`});
   document.body.append(ghost);d.ghost=ghost;d.offset=d.y-box.top;
   announce(text.drag.picked(d.name,d.from+1,total));
  }
  e.preventDefault();
  track(d,e.clientY);
  const box=list.current!.getBoundingClientRect();
  const scroll=e.clientY<box.top+EDGE?-8:e.clientY>box.bottom-EDGE?8:0;
  if(scroll!==d.scroll){d.scroll=scroll;autoscroll(d);}
 }
 function onUp(e:PointerEvent){
  const d=drag.current;if(!d||e.pointerId!==d.pointerId)return;
  if(!d.started){endDrag(d);return;}
  const box=list.current?.getBoundingClientRect(),inside=!!box&&e.clientX>box.left-40&&e.clientX<box.right+40&&e.clientY>box.top-40&&e.clientY<box.bottom+40;
  suppressClick.current=true;window.setTimeout(()=>{suppressClick.current=false;},0);
  if(!inside){cancel(d);return;}
  endDrag(d);
  // The selection stays: selecting would load the scene and its status would hide S10.
  if(d.to!==d.from)actionsRef.current.move(d.id,d.to);
  announce(text.drag.dropped(d.name,d.to+1,total));
  focusRow(d.id);
 }
 function onCancel(e:PointerEvent){const d=drag.current;if(d&&e.pointerId===d.pointerId)cancel(d);}
 function onKey(e:KeyboardEvent){const d=drag.current;if(d&&e.key==='Escape'){e.preventDefault();e.stopPropagation();cancel(d);}}
 // Window listeners that stay the same function while a drag lasts and call this render's handlers.
 impl.current={onMove,onUp,onCancel,onKey};
 const beginDrag=(e:React.PointerEvent<HTMLElement>,scene:TourScene,index:number)=>{
  if(!canDrag||e.button!==0||drag.current||(e.target as HTMLElement).closest('.row-more,input'))return;
  const touch=e.pointerType==='touch';
  const d:Drag={id:scene.id,name:scene.name,from:index,pointerId:e.pointerId,x:e.clientX,y:e.clientY,offset:0,started:false,armed:!touch,timer:0,to:index,scroll:0,frame:0,lastY:e.clientY};
  if(touch)d.timer=window.setTimeout(()=>{d.armed=true;},TOUCH_HOLD_MS);
  drag.current=d;
  const l=listeners.current;window.addEventListener('pointermove',l.move);window.addEventListener('pointerup',l.up);window.addEventListener('pointercancel',l.cancel);window.addEventListener('keydown',l.key,true);
 };
 // A held touch that starts to move drags instead of scrolling: the first touchmove is cancelled.
 useEffect(()=>{
  const el=list.current;if(!el)return;
  const hold=(e:TouchEvent)=>{if(drag.current?.armed&&e.cancelable)e.preventDefault();};
  el.addEventListener('touchmove',hold,{passive:false});
  return ()=>el.removeEventListener('touchmove',hold);
 },[]);
 useEffect(()=>()=>{const d=drag.current;if(d)endDrag(d);},[]);// eslint-disable-line react-hooks/exhaustive-deps

 const visibleIds=rows.map(row=>row.item.id);
 const focusable=visibleIds.includes(selected)?selected:visibleIds[0];
 const keyDown=(e:React.KeyboardEvent<HTMLElement>,scene:TourScene,index:number)=>{
  if((e.target as HTMLElement).closest('input,.row-more'))return;
  const key=e.key,at=visibleIds.indexOf(scene.id);
  const go=(i:number)=>{const id=visibleIds[Math.max(0,Math.min(visibleIds.length-1,i))];if(!id)return;e.preventDefault();focusRow(id);if(id!==selected)actionsRef.current.select(id);else list.current?.querySelector<HTMLElement>(`[data-scene-id="${CSS.escape(id)}"]`)?.focus();};
  if(e.altKey&&(key==='ArrowUp'||key==='ArrowDown')){e.preventDefault();e.stopPropagation();moveBy(scene.id,key==='ArrowUp'?-1:1);return;}
  if(e.altKey||e.metaKey)return;
  if((e.ctrlKey)&&key.toLowerCase()==='d'){e.preventDefault();e.stopPropagation();duplicate(scene.id);return;}
  if(e.ctrlKey)return;
  if(key==='ArrowUp')go(at-1);
  else if(key==='ArrowDown')go(at+1);
  else if(key==='Home')go(0);
  else if(key==='End')go(visibleIds.length-1);
  else if(key==='Enter'||key===' '){e.preventDefault();actionsRef.current.select(scene.id);}
  else if(key==='F2'){e.preventDefault();e.stopPropagation();startRename(scene.id);}
  else if(key==='Delete'){e.preventDefault();e.stopPropagation();if(!readOnly)actionsRef.current.remove(scene.id);}
  void index;
 };

 return <div ref={list} className={'object-list scene-list'+(filtered?' filtered':'')+(readOnly?' locked':'')+(dragging?' dragging':'')} role="listbox" aria-label="Scenes"
  onClickCapture={e=>{if(suppressClick.current){e.preventDefault();e.stopPropagation();}}}>
  {rows.map(({item:scene,index})=><SceneRow key={scene.id} scene={scene} index={index} total={total} base={base}
   selected={scene.id===selected} focusable={scene.id===focusable} start={scene.id===project.startScene} filtered={filtered} readOnly={readOnly}
   file={files[scene.id]} replacing={scene.id in replacing?replacing[scene.id]:undefined} replaceDisabled={replaceDisabled}
   dragSource={dragging===scene.id} renaming={renaming?.id===scene.id?renaming:null}
   actions={actions} onRename={startRename} onDuplicate={duplicate} onMove={moveBy}
   onRenameChange={value=>setRenaming(r=>r&&{...r,value,error:''})} onRenameDone={finishRename}
   onPointerDown={e=>beginDrag(e,scene,index)} onKeyDown={e=>keyDown(e,scene,index)}/>)}
  {!rows.length&&<p className="muted">{emptyText}</p>}
  <div className="scene-list-announcer" role="status" aria-live="polite">{announcement}</div>
 </div>;
}

function SceneRow({scene,index,total,base,selected,focusable,start,filtered,readOnly,file,replacing,replaceDisabled,dragSource,renaming,actions,onRename,onDuplicate,onMove,onRenameChange,onRenameDone,onPointerDown,onKeyDown}:{
 scene:TourScene;index:number;total:number;base:string;selected:boolean;focusable:boolean;start:boolean;filtered:boolean;readOnly:boolean;
 file?:SceneFileState;replacing:number|null|undefined;replaceDisabled:boolean;dragSource:boolean;renaming:Rename|null;actions:SceneActions;
 onRename:(id:string)=>void;onDuplicate:(id:string)=>void;onMove:(id:string,by:number)=>void;
 onRenameChange:(value:string)=>void;onRenameDone:(keep:boolean)=>void;
 onPointerDown:(e:React.PointerEvent<HTMLElement>)=>void;onKeyDown:(e:React.KeyboardEvent<HTMLElement>)=>void;
}){
 const missing=!!file?.fact?.missing,web=!!file?.web,busy=replacing!==undefined;
 const m=text.menu,k=text.shortcuts,r=text.reasons,id=scene.id;
 const items=():RowMenuEntry[]=>[
  ...(missing?[{label:m.findFiles,icon:'folder_open',run:()=>actions.find(id)} as RowMenuEntry,{separator:true} as const]:[]),
  {label:m.rename,icon:'edit',shortcut:k.rename,disabled:readOnly,run:()=>onRename(id)},
  {label:m.setStart,icon:'home',disabled:readOnly||start,reason:start?r.isStart:undefined,run:()=>actions.setStart(id)},
  {label:m.duplicate,icon:'content_copy',shortcut:k.duplicate,disabled:readOnly,run:()=>onDuplicate(id)},
  {label:m.moveUp,icon:'arrow_upward',shortcut:k.moveUp,disabled:readOnly||index===0,reason:index===0?r.first:undefined,run:()=>onMove(id,-1)},
  {label:m.moveDown,icon:'arrow_downward',shortcut:k.moveDown,disabled:readOnly||index===total-1,reason:index===total-1?r.last:undefined,run:()=>onMove(id,1)},
  {label:m.replace,icon:'refresh',disabled:readOnly||busy||replaceDisabled,reason:busy?r.replacing:undefined,run:()=>actions.replace(id)},
  ...(actions.reveal?[{label:m.reveal,icon:'folder_open',disabled:web||missing,reason:web?r.web:undefined,run:()=>actions.reveal!(id)} as RowMenuEntry]:[]),
  {separator:true},
  {label:m.delete,icon:'delete',shortcut:k.delete,danger:true,disabled:readOnly,run:()=>actions.remove(id)},
 ];
 const menu=useRowMenu(items,{label:scene.name,onOpen:()=>{if(!selected)actions.select(id);}});
 const thumb=sceneThumbnail(scene);let image='';try{if(thumb)image=new URL(thumb,base).href;}catch{}
 const detail=missing?text.missing:busy?(replacing==null?text.replacing(0).split(' · ')[0]:text.replacing(replacing)):(web?text.web+' · ':'')+text.detail(scene.viewpoints.length,scene.hotspots.length);
 const input=useRef<HTMLInputElement>(null);
 useEffect(()=>{if(renaming){input.current?.focus();input.current?.select();}},[!!renaming]);// eslint-disable-line react-hooks/exhaustive-deps
 const errorId='scene-rename-error-'+id;
 return <div className={'object-row scene-row'+(selected?' selected':'')+(renaming?' renaming':'')+(dragSource?' drag-source':'')}
  {...rowRoleProps(!!renaming,selected)} aria-label={text.rowName(index+1,scene.name,{start,missing})}
  title={renaming?undefined:filtered?text.tipFiltered:text.tip} tabIndex={focusable?0:-1} data-scene-id={id}
  {...menu.rowProps}
  onPointerDown={e=>{menu.rowProps.onPointerDown(e);if(!renaming)onPointerDown(e);}}
  // Focus without the browser's scroll into view: a scroll closes a menu that a right-click is about to open.
  onMouseDown={e=>{if((e.target as HTMLElement).closest('input,.row-more'))return;e.preventDefault();e.currentTarget.focus({preventScroll:true});}}
  onKeyDown={e=>{if(menu.handleKey(e))return;onKeyDown(e);}}
  onClick={e=>{if((e.target as HTMLElement).closest('input'))return;actions.select(id);}}>
  <span className="thumb-wrap">{image?<img src={image} alt=""/>:<Icon name="image_arrow_up"/>}<span className="num" aria-hidden="true">{index+1}</span></span>
  <span className="row-text">{renaming
   ?<><input ref={input} className="rename-input" aria-label={text.menu.rename} value={renaming.value} aria-invalid={!!renaming.error} aria-describedby={renaming.error?errorId:undefined}
     onChange={e=>onRenameChange(e.target.value)} onBlur={()=>onRenameDone(false)} onPointerDown={e=>e.stopPropagation()}
     onKeyDown={e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();onRenameDone(true);}else if(e.key==='Escape'){e.preventDefault();onRenameDone(false);}}}/>
    {renaming.error&&<span className="rename-error" id={errorId} role="alert">{renaming.error}</span>}</>
   :<><strong title={scene.name}>{scene.name||'Untitled'}</strong><small className="line2">{start&&<span className="scene-pill start">{text.start}</span>}{missing&&<span className="scene-pill missing">{assetText.pills.missing}</span>}<span>{detail}</span></small></>}
  </span>
  {!renaming&&<RowMoreButton menu={menu} label={assetText.more(scene.name)} tabIndex={focusable?0:-1}/>}
  {menu.popup}
 </div>;
}

/** The percent in an import job's progress sentence ("Converting… 62%"), or null while it has none. */
export function replacePercent(progress:string|undefined):number|null{
 const match=/(\d+(?:\.\d+)?)\s*%/.exec(progress||'');
 return match?Math.max(0,Math.min(100,Number(match[1]))):null;
}

/** The name the Scene files line shows: the file's name, or for a SOG folder (meta.json, lod-meta.json) the folder's. */
export function sceneFileName(ref:string):string{
 const clean=ref.split(/[?#]/)[0].replace(/\/+$/,''),parts=clean.split('/').filter(Boolean);
 let name=parts.at(-1)||ref;
 if(/^(lod-)?meta\.json$/i.test(name)&&parts.length>1)name=parts.at(-2)!;
 try{return decodeURIComponent(name);}catch{return name;}
}

/** The name the Assets tab gives the splat (README 4.2): a folder Studio named with an id shows the scene's name, a linked one its own folder's. */
function shownSceneFileName(ref:string,scene:string,fact?:AssetFact){
 const entry=sogEntryType(splatEntryName(ref)||'');
 return scene?assetFileName(ref,entry==='lod'||entry==='meta'||entry==='archive'?entry:'rad',scene,fact):sceneFileName(ref);
}

/** S16: the Scene inspector's read-only line: name · kind · size, then where (and the Missing pill). */
export function SceneFilesLine({file,kind,reading=false,place:key,scene=''}:{file?:SceneFileState;kind:string;reading?:boolean;place?:string;scene?:string}){
 if(!file)return null;
 const fact=file.fact,where=assetText.inspector.where;
 const place=file.web?where.web:fact?.where==='linked'&&fact.folder?where.linked(fact.folder):fact?where.project:'';
 const rest=text.filesLine('',kind,fact?.bytes,'');
 // While the disk is read: a ring and A54, not a bare "…" (specs/state-audit.md).
 return <p className="scene-files-line" data-asset-place={key}><b>{shownSceneFileName(file.ref,scene,fact)}</b>{rest?' · '+rest:''}{reading&&!fact&&!file.web&&<span className="muted"> · <LoadingRing small/>{assetText.reading.line}</span>}
  {(place||fact?.missing)&&<><br/><span className="muted">{fact?.missing&&<span className="scene-pill missing">{assetText.pills.missing}</span>}{place}</span></>}</p>;
}

/**
 * The delete confirmation (README 5.5, D1–D9): what goes with the scene, the bubbles elsewhere that lead here, the
 * next start scene, a running replacement that stops, and that its files stay. Focus starts on Keep scene; Esc keeps.
 */
export function DeleteSceneDialog({project,sceneId,replacing,disabled,linkLabel,onDelete,onKeep}:{
 project:Project;sceneId:string;replacing:boolean;disabled:boolean;
 linkLabel:(bubble:TourScene['hotspots'][number],scene:TourScene)=>string;
 onDelete:()=>void;onKeep:()=>void;
}){
 const d=assetText.deleteScene,scene=project.scenes.find(s=>s.id===sceneId);
 const keep=useRef<HTMLButtonElement>(null);
 useEffect(()=>{keep.current?.focus();},[]);
 if(!scene)return null;
 const next=project.scenes.find(s=>s.id!==sceneId);
 const links=project.scenes.flatMap(other=>other.id===sceneId?[]:other.hotspots.filter(h=>h.kind==='scene'&&h.target===sceneId).map(h=>({scene:other.name,label:linkLabel(h,other)})));
 const [startHead,...startRest]=next?d.start(next.name).split(': '):[];
 const linkHead=links.length?d.links(links).split(': ')[0]+':':'';
 // D6's "{scene} › “{label}”", one per line: the sentence for one link, without its head and full stop.
 const linkLine=(link:{scene:string;label:string})=>d.links([link]).split(': ').slice(1).join(': ').replace(/\.$/,'');
 return <div className="modal-shade"><section className="dialog delete-scene-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-scene-title"
  onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onKeep();}}}>
  <div className="eyebrow">{d.eyebrow}</div><h2 id="delete-scene-title">{d.headline(scene.name)}</h2>
  <p>{d.sentence(scene.viewpoints.length,scene.hotspots.length)}</p>
  {scene.id===project.startScene&&next&&<p><b>{startHead}:</b> {startRest.join(': ')}</p>}
  {!next&&<p>{d.only}</p>}
  {links.length>0&&<><p>{linkHead}</p><ul className="scene-link-list">{links.map((link,i)=><li key={i}><Icon name="image_arrow_up" size={16}/><span>{linkLine(link)}</span></li>)}</ul></>}
  {replacing&&<p>{d.replacing}</p>}
  <p className="muted">{d.files}</p>
  <div className="actions"><button className="danger" disabled={disabled} onClick={onDelete}>{d.confirm}</button><button ref={keep} onClick={onKeep}>{d.keep}</button></div>
 </section></div>;
}
