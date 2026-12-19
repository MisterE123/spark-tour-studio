import React,{useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {overlayHost} from './overlay-host';
import {assetText} from './asset-text';
import {rowInsertionIndex} from '../shared/editor-browser.mjs';

const text=assetText.scenes;
/** README 5.2: a press becomes a drag after this many pixels; on touch only after a hold, so a swipe still scrolls. */
const DRAG_SLOP=4,TOUCH_HOLD_MS=300,EDGE=28;

type Drag={id:string;name:string;from:number;pointerId:number;x:number;y:number;offset:number;started:boolean;armed:boolean;timer:number;
 to:number;ghost?:HTMLElement;line?:HTMLElement;scroll:number;frame:number;lastY:number};

type Item={id:string;name:string};

/** Scenes and views share the lifted row, insertion marker, edge scrolling,
 * touch hold, keyboard moves, announcements and focus restoration. */
export function useRowReorder({list,items,move,kind,enabled,readOnly,scope}:{
 list:React.RefObject<HTMLDivElement|null>;items:readonly Item[];move:(id:string,to:number)=>void;
 kind:'scene'|'view';enabled:boolean;readOnly:boolean;scope?:string;
}){
 const pinned=kind==='view',attribute='data-'+kind+'-id',total=items.length;
 const findRow=(id:string)=>list.current?.querySelector<HTMLElement>('['+attribute+'="'+CSS.escape(id)+'"]');
 const [announcement,setAnnouncement]=useState('');
 const [dragging,setDragging]=useState('');
 const focusAfter=useRef('');
 const drag=useRef<Drag|null>(null);
 const suppressClick=useRef(false);
 const impl=useRef({onMove:(_:PointerEvent)=>{},onUp:(_:PointerEvent)=>{},onCancel:(_:PointerEvent)=>{},onKey:(_:KeyboardEvent)=>{}});
 const listeners=useRef({move:(e:PointerEvent)=>impl.current.onMove(e),up:(e:PointerEvent)=>impl.current.onUp(e),cancel:(e:PointerEvent)=>impl.current.onCancel(e),key:(e:KeyboardEvent)=>impl.current.onKey(e)});
 const announce=useCallback((message:string)=>{setAnnouncement('');requestAnimationFrame(()=>setAnnouncement(message));},[]);

 // Focus stays on a row the list moved, renamed or selected from the keyboard (React moves the node, which blurs it).
 useLayoutEffect(()=>{
  const id=focusAfter.current;if(!id)return;
  const row=findRow(id);
  if(row){focusAfter.current='';row.focus({preventScroll:true});row.scrollIntoView({block:'nearest'});}
 });
 const focusRow=(id:string)=>{focusAfter.current=id;};
 const moveBy=(id:string,by:number)=>{
  const from=items.findIndex(item=>item.id===id),to=from+by;
  if(readOnly||(pinned&&from===0)||from<0||to<0||to>=total)return;
  move(id,to);
  if(!pinned||to!==0)announce(text.announceMove(items[from].name,to+1,total));
  focusRow(id);
 };
 const orderKey=(event:React.KeyboardEvent<HTMLElement>,id:string)=>{
  if(!event.altKey||!['ArrowUp','ArrowDown'].includes(event.key))return false;
  event.preventDefault();event.stopPropagation();
  moveBy(id,event.key==='ArrowUp'?-1:1);
  return true;
 };

 // ---- Drag (pointer events; README 5.2) ----
 const placeLine=(d:Drag,others:DOMRect[])=>{
  const box=list.current!.getBoundingClientRect();
  if(!d.line){d.line=document.createElement('div');d.line.className='scene-drop-line';d.line.setAttribute('aria-hidden','true');document.body.append(d.line);}
  let y:number;
  if(!others.length)y=box.top+4;
  else if(d.to<others.length)y=others[d.to].top-3;
  else y=others[others.length-1].bottom+1;
  y=Math.max(box.top,Math.min(box.bottom-2,y));
  Object.assign(d.line.style,{top:`${y}px`,left:`${box.left+4}px`,width:`${box.width-8}px`});
 };
 const track=(d:Drag,y:number)=>{
  d.lastY=y;
  if(d.ghost)d.ghost.style.top=`${y-d.offset}px`;
  const others=Array.from(list.current!.querySelectorAll<HTMLElement>(':scope > ['+attribute+']'))
   .filter(row=>row.getAttribute(attribute)!==d.id).map(row=>row.getBoundingClientRect());
  const to=rowInsertionIndex(others,y,d.from,pinned);
  if(to!==d.to){d.to=to;announce(text.drag.over(d.name,to+1));}
  placeLine(d,others);
 };
 const autoscroll=(d:Drag)=>{
  cancelAnimationFrame(d.frame);
  if(!d.scroll)return;
  // Keep the same speed on fast displays and in heavy scenes. Limit a
  // delayed frame to less than a row so the author can follow the marker.
  let last=performance.now();
  const step=(now:number)=>{
   const el=list.current;if(!el||drag.current!==d||!d.scroll)return;
   const before=el.scrollTop;
   el.scrollTop+=d.scroll*Math.max(0,Math.min(5,(now-last)*.06));
   last=now;
   if(el.scrollTop!==before)track(d,d.lastY);
   d.frame=requestAnimationFrame(step);
  };
  d.frame=requestAnimationFrame(step);
 };
 const endDrag=(d:Drag)=>{
  window.clearTimeout(d.timer);cancelAnimationFrame(d.frame);d.ghost?.remove();d.line?.remove();
  drag.current=null;setDragging('');
  const l=listeners.current;window.removeEventListener('pointermove',l.move);window.removeEventListener('pointerup',l.up);window.removeEventListener('pointercancel',l.cancel);window.removeEventListener('keydown',l.key,true);
 };
 const cancel=(d:Drag)=>{
  const started=d.started;endDrag(d);
  if(started){suppressClick.current=true;announce(text.drag.cancelled(d.name,d.from+1));focusRow(d.id);}
 };
 function onMove(e:PointerEvent){
  const d=drag.current;if(!d||e.pointerId!==d.pointerId)return;
  if(!d.started){
   if(Math.hypot(e.clientX-d.x,e.clientY-d.y)<DRAG_SLOP)return;
   if(!d.armed){endDrag(d);return;}// a touch that moved before the hold: the list scrolls instead
   const row=findRow(d.id);if(!row){endDrag(d);return;}
   d.started=true;setDragging(d.id);
   const box=row.getBoundingClientRect(),ghost=row.cloneNode(true) as HTMLElement;
   ghost.className=row.className+' scene-drag-ghost';
   for(const key of ['role','aria-selected','aria-current','aria-label','tabindex',attribute,'id','title'])ghost.removeAttribute(key);
   ghost.inert=true;
   ghost.setAttribute('aria-hidden','true');ghost.querySelector('.row-more')?.remove();
   Object.assign(ghost.style,{width:`${box.width}px`,left:`${box.left+6}px`,top:`${box.top}px`});
   overlayHost().append(ghost);d.ghost=ghost;d.offset=d.y-box.top;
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
  suppressClick.current=true;
  if(!inside){cancel(d);return;}
  endDrag(d);
  // Reordering must not load the scene or jump the camera to a view.
  if(d.to!==d.from)move(d.id,d.to);
  if(!pinned||d.to!==0)announce(text.drag.dropped(d.name,d.to+1,total));
  focusRow(d.id);
 }
 function onCancel(e:PointerEvent){const d=drag.current;if(d&&e.pointerId===d.pointerId)cancel(d);}
 function onKey(e:KeyboardEvent){const d=drag.current;if(d&&e.key==='Escape'){e.preventDefault();e.stopPropagation();cancel(d);}}
 // Window listeners that stay the same function while a drag lasts and call this render's handlers.
 impl.current={onMove,onUp,onCancel,onKey};
 const beginDrag=(e:React.PointerEvent<HTMLElement>,item:Item,index:number)=>{
  if(!enabled||readOnly||!e.isPrimary||(pinned&&index===0)||e.button!==0||drag.current||(e.target as HTMLElement).closest('.row-more,input'))return;
  const touch=e.pointerType==='touch';
  const d:Drag={id:item.id,name:item.name,from:index,pointerId:e.pointerId,x:e.clientX,y:e.clientY,offset:0,started:false,armed:!touch,timer:0,to:index,scroll:0,frame:0,lastY:e.clientY};
  if(touch)d.timer=window.setTimeout(()=>{d.armed=true;},TOUCH_HOLD_MS);
  drag.current=d;
  const l=listeners.current;window.addEventListener('pointermove',l.move);window.addEventListener('pointerup',l.up);window.addEventListener('pointercancel',l.cancel);window.addEventListener('keydown',l.key,true);
 };
 // An unarmed touch still scrolls the list. Cancel when a filter, scene,
 // scope or read-only state changes, even if no pointerup arrives.
 useEffect(()=>{
  const el=list.current;if(!el||!enabled||readOnly)return;
  const hold=(e:TouchEvent)=>{if(drag.current?.armed&&e.cancelable)e.preventDefault();};
  const blur=()=>{if(drag.current)cancel(drag.current);};
  el.addEventListener('touchmove',hold,{passive:false});
  window.addEventListener('blur',blur);
  return ()=>{
   window.removeEventListener('blur',blur);
   el.removeEventListener('touchmove',hold);
   if(drag.current)endDrag(drag.current);
  };
 },[list,enabled,readOnly,scope,total]);
 const listEvents={
  onPointerDownCapture:()=>{suppressClick.current=false;},
  onClickCapture:(e:React.MouseEvent)=>{
   if(suppressClick.current&&e.detail){e.preventDefault();e.stopPropagation();}
  }
 };
 return {dragging,beginDrag,listEvents,orderKey,moveBy,focusRow,announcement};
}
