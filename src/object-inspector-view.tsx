import {LoadingLine} from './loading-line';
import {useCallback,useId,useLayoutEffect,useRef,useSyncExternalStore,type KeyboardEvent,type PointerEvent} from 'react';
import {Icon,IconButton} from './icons';
import type {Page} from './model';
import type {TourRuntime} from './runtime';
import './object-inspector.css';

type PointerPosition={x:number;y:number};

export function ObjectInspectorView({page,runtime}:{page:Page;runtime:TourRuntime|null}){
 const viewport=useRef<HTMLDivElement>(null),pointers=useRef(new Map<number,PointerPosition>()),hint=useId();
 const subscribe=useCallback((listener:()=>void)=>runtime?.subscribeObjectInspection(listener)??(()=>{}),[runtime]);
 const snapshot=useCallback(()=>runtime?.getObjectInspectionStatus()??'loading',[runtime]);
 const status=useSyncExternalStore(subscribe,snapshot);
 const controls=runtime?.objectInspection;
 const ready=status==='ready'&&!!controls;

 useLayoutEffect(()=>{
  const surface=viewport.current;
  if(!surface||!runtime)return;
  runtime.inspectContent(page);
  runtime.setObjectViewport(surface);
  return()=>runtime.setObjectViewport(null);
 },[page,runtime]);

 useLayoutEffect(()=>{
  const surface=viewport.current;
  if(!surface||!controls||!ready)return;
  const zoom=(event:WheelEvent)=>{
   event.preventDefault();
   event.stopPropagation();
   const pixels=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?surface.clientHeight:1);
   controls.zoom(Math.exp(-Math.max(-180,Math.min(180,pixels))*.002));
  };
  surface.addEventListener('wheel',zoom,{capture:true,passive:false});
  return()=>{surface.removeEventListener('wheel',zoom,true);pointers.current.clear();delete surface.dataset.dragging;};
 },[controls,ready]);

 const start=(event:PointerEvent<HTMLDivElement>)=>{
  if(!ready||event.pointerType==='mouse'&&event.button!==0||pointers.current.size>=2)return;
  const surface=event.currentTarget;
  event.preventDefault();
  event.stopPropagation();
  surface.focus({preventScroll:true});
  surface.setPointerCapture(event.pointerId);
  pointers.current.set(event.pointerId,{x:event.clientX,y:event.clientY});
  surface.dataset.dragging='true';
 };
 const move=(event:PointerEvent<HTMLDivElement>)=>{
  const active=pointers.current,previous=active.get(event.pointerId);
  if(!controls||!previous)return;
  event.stopPropagation();
  const x=event.clientX,y=event.clientY;
  if(active.size===1){
   const sensitivity=2.7/Math.max(180,Math.min(event.currentTarget.clientWidth,event.currentTarget.clientHeight));
   controls.orbit((x-previous.x)*sensitivity,(y-previous.y)*sensitivity);
  }else{
   const other=Array.from(active.entries()).find(([id])=>id!==event.pointerId)?.[1];
   if(other){
    const distance=Math.hypot(previous.x-other.x,previous.y-other.y);
    if(distance>1)controls.zoom(Math.hypot(x-other.x,y-other.y)/distance);
   }
  }
  previous.x=x;
  previous.y=y;
 };
 const stop=(event:PointerEvent<HTMLDivElement>)=>{
  if(!pointers.current.delete(event.pointerId))return;
  event.stopPropagation();
  if(!pointers.current.size)delete event.currentTarget.dataset.dragging;
 };
 const key=(event:KeyboardEvent<HTMLDivElement>)=>{
  if(!controls||!ready||event.altKey||event.ctrlKey||event.metaKey)return;
  const step=Math.PI/12;
  switch(event.key){
   case 'ArrowLeft': controls.orbit(-step,0);break;
   case 'ArrowRight': controls.orbit(step,0);break;
   case 'ArrowUp': controls.orbit(0,-step);break;
   case 'ArrowDown': controls.orbit(0,step);break;
   case '+': case '=': controls.zoom(1.25);break;
   case '-': controls.zoom(.8);break;
   case 'Home': controls.reset();break;
   default: return;
  }
  event.preventDefault();
  event.stopPropagation();
 };

 return <div className="object-inspector">
  <div ref={viewport} className="object-inspector-viewport" data-status={status} role="region" aria-label="3D object" aria-describedby={hint} tabIndex={ready?0:-1}
   onPointerDownCapture={start} onPointerMoveCapture={move} onPointerUpCapture={stop} onPointerCancelCapture={stop} onLostPointerCapture={stop} onKeyDown={key}>
   {status==='loading'&&<div className="object-inspector-message"><LoadingLine label="Loading 3D object…"/></div>}
   {status==='error'&&<div className="object-inspector-message"><p role="alert"><Icon name="error"/>The 3D object could not load.</p>{runtime?.objectInspectionError&&<p className="muted">{runtime.objectInspectionError}</p>}<button type="button" onClick={()=>{viewport.current?.focus({preventScroll:true});runtime?.retryObjectInspection();}}>Retry loading object</button></div>}
  </div>
  <div className="object-inspector-tools">
   <p id={hint}>Drag to rotate. Scroll or pinch to zoom.<span className="object-inspector-keyboard"> Use arrow keys to rotate, plus and minus to zoom, or Home to reset.</span></p>
   <div className="object-inspector-actions" role="group" aria-label="Object controls">
    <button type="button" aria-label="Zoom out" disabled={!ready} onClick={()=>controls?.zoom(.8)}>−</button>
    <button type="button" aria-label="Zoom in" disabled={!ready} onClick={()=>controls?.zoom(1.25)}>+</button>
    <IconButton icon="refresh" label="Reset object view" disabled={!ready} onClick={()=>controls?.reset()}>Reset</IconButton>
   </div>
  </div>
 </div>;
}
