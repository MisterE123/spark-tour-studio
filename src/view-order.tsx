import React,{useEffect,useRef,useState} from 'react';
import {Icon} from './icons';
import {viewDropIndex} from '../shared/view-order.mjs';
import type {TourScene} from './model';

export type OrderView=(id:string,index:number)=>void;

export function ConfirmFirstView({name,decide}:{name:string;decide:(slot:0|1|null)=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{
  const element=dialog.current!;
  element.showModal();
  return ()=>element.close();
 },[]);
 return <dialog ref={dialog} className="dialog first-view-dialog" aria-labelledby="view-order-heading"
   aria-describedby="view-order-explanation" onCancel={event=>{event.preventDefault();decide(null);}}>
  <h2 id="view-order-heading">{name||'Untitled view'}</h2>
  <p id="view-order-explanation">Putting this view first makes it the starting view. Continue?</p>
  <div className="actions">
   <button className="primary" onClick={()=>decide(0)}><Icon name="home"/>Starting view</button>
   <button onClick={()=>decide(1)}>Second view</button>
   <button onClick={()=>decide(null)}>Cancel</button>
  </div>
 </dialog>;
}

export function useViewOrder(scene:TourScene|undefined,enabled:boolean,order:OrderView){
 const from=useRef<number>(-1);
 const [slot,setSlot]=useState(-1);
 const clear=()=>{from.current=-1;setSlot(-1);};
 const drop=(event:React.DragEvent,index:number)=>{
  const box=event.currentTarget.getBoundingClientRect();
  // At the middle of the next row, move past it in the direction of travel.
  const fraction=(event.clientY-box.top)/box.height;
  return viewDropIndex(from.current,index,fraction>(from.current<index ? .45 : .55));
 };
 return (id:string,index:number)=>{
  if(!scene||!enabled)return {};
  const movable=index>0;
  return {
   draggable:movable,'data-view-id':id,
   'data-drop':slot===index&&slot<from.current?'before':slot===index&&slot>from.current?'after':undefined,
   title:movable?'Drag to reorder · Alt + ↑ or ↓':'Starting view · Drag another view above this one to change the start.',
   onDragStart(event:React.DragEvent){
    if(!movable){event.preventDefault();return;}
    from.current=index;
    event.dataTransfer.setData('application/x-studio-view',id);
    event.dataTransfer.effectAllowed='move';
   },
   onDragOver(event:React.DragEvent){
    if(from.current<1)return;
    event.preventDefault();event.dataTransfer.dropEffect='move';
    setSlot(drop(event,index));
   },
   onDrop(event:React.DragEvent){
    if(from.current<1)return;
    event.preventDefault();
    const target=drop(event,index),source=event.dataTransfer.getData('application/x-studio-view');
    if(target!==from.current&&source)order(source,target);
    clear();
   },
   onDragEnd:clear,
   onKeyDown(event:React.KeyboardEvent){
    if(!movable||!event.altKey||!['ArrowUp','ArrowDown'].includes(event.key))return;
    event.preventDefault();event.stopPropagation();
    order(id,index+(event.key==='ArrowUp'?-1:1));
   }
  };
 };
}
