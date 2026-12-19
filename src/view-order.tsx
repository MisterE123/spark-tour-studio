import React,{useEffect,useRef} from 'react';
import {Icon} from './icons';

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
