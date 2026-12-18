import {useEffect} from 'react';
import {factors,formatLength,parseLength} from '../shared/measurement.mjs';
import {continuousDrag} from './continuous-drag';

// Only synchronous input events emitted by this drag share an undo record.
// A save, an import or a different control must never inherit the grouping.
type Group={last?:object;restore?:()=>void};
let updating:Group|undefined;
export const numberEditGroup=()=>updating;

export function useNumberDrag(){
 useEffect(()=>{
  let stop:(()=>void)|undefined;
  const start=(event:PointerEvent)=>{
   const field=event.target;
   if(!(field instanceof HTMLInputElement)||!field.closest('.studio')||
      !field.matches('input[type=number],input[data-distance-unit]')||
      field.matches(':disabled,[readonly]')||event.button!==0||!event.isPrimary)return;
   const unit=field.dataset.distanceUnit as keyof typeof factors|undefined;
   const rect=field.getBoundingClientRect();
   // Leave the native up/down buttons and ordinary clicks, typing and paste intact.
   if(!unit&&event.clientX>rect.right-17)return;
   const original=field.value,group:Group={};
   const factor=unit?factors[unit]:1;
   const min=unit?0.000001:field.min?Number(field.min):-Infinity;
   const max=field.max?Number(field.max):Infinity;
   const step=unit?(unit==='ft-in'?factors.in:factor*(unit==='m'||unit==='ft' ? .01 : 1)):Number(field.step)||1;
   const base=unit?parseLength(original,unit)??Number(field.dataset.measured||0):field.valueAsNumber;
   const initial=Number.isFinite(base)?base:Math.max(0,min);
   let value=initial,remainder=0;
   const write=(text:string)=>{
    if(text===field.value||!field.isConnected||field.matches(':disabled'))return;
    updating=group;
    try{
     // Go through the same input and validation path as a native spinner step.
     Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(field,text);
     field.dispatchEvent(new Event('input',{bubbles:true}));
    }finally{updating=undefined;}
   };
   stop=continuousDrag(event,field,{
    horizontal:true,
    move(dx,_,e){
     const integer=!unit&&Number.isInteger(step);
     const quantum=step*(e.shiftKey&&!integer ? .1 : e.ctrlKey ? 10 : 1);
     remainder+=dx/(e.shiftKey&&integer?60:6);
     const steps=Math.trunc(remainder);
     if(!steps)return;
     remainder-=steps;
     value=Math.max(min,Math.min(max,Number((value+steps*quantum).toPrecision(14))));
     if(!Number.isFinite(value))return;
     write(unit?formatLength(value,unit):String(value));
    },
    end(moved,cancelled){
     stop=undefined;
     if(!moved)return;
     if(cancelled)write(original);
     if(cancelled||field.value===original)group.restore?.();
     if(field.isConnected)field.blur();
    }
   });
  };
  window.addEventListener('pointerdown',start,true);
  return ()=>{window.removeEventListener('pointerdown',start,true);stop?.();};
 },[]);
}
