import React,{useEffect,useRef} from 'react';
import type {TourRuntime} from './runtime';
import {IconButton} from './icons';
import {continuousDrag} from './continuous-drag';
import './viewport-controls.css';

const axes=['X','Y','Z'];
const directions=['Right','Top','Front','Left','Bottom','Back'];
const points=[0,1,2,3,4,5];
type Motion='orbit'|'pan'|'zoom';

/** Draw world axes in camera space, with Studio's Y-up convention. */
export function ViewportControls({rt}:{rt:TourRuntime}){
 const dial=useRef<HTMLDivElement>(null);
 const didDrag=useRef(false);
 const stop=useRef<(()=>void)|undefined>(undefined);
 useEffect(()=>{
  const root=dial.current!;
  const lines=root.querySelectorAll('line'),tips=root.querySelectorAll<HTMLButtonElement>('.axis-end');
  let frame=0,lastYaw=NaN,lastPitch=NaN;
  const update=()=>{
   frame=requestAnimationFrame(update);
   if(lastYaw===rt.rig.rotation.y&&lastPitch===rt.camera.rotation.x)return;
   lastYaw=rt.rig.rotation.y;lastPitch=rt.camera.rotation.x;
   rt.camera.updateWorldMatrix(true,false);
   const m=rt.camera.matrixWorldInverse.elements;
   points.forEach(i=>{
    const col=(i%3)*4,sign=i<3?1:-1;
    const x=46+sign*32*m[col],y=46-sign*32*m[col+1],depth=sign*m[col+2];
    const tip=tips[i];
    tip.style.left=x+'px';tip.style.top=y+'px';
    tip.style.zIndex=String(103+Math.round(depth*100));
    tip.style.opacity=String(.83+.17*depth);
    lines[i].setAttribute('x2',String(x));lines[i].setAttribute('y2',String(y));
   });
  };
  update();
  return ()=>{cancelAnimationFrame(frame);stop.current?.();};
 },[rt]);
 const drag=(tool:Motion)=>(e:React.PointerEvent<HTMLElement>)=>{
  if(e.button!==0||!e.isPrimary)return;
  didDrag.current=false;
  const owner=e.target instanceof Element?e.target.closest('button')||e.currentTarget:e.currentTarget;
  stop.current=continuousDrag(e.nativeEvent,owner,{
   bounds:rt.host,
   move(dx,dy,event){
    didDrag.current=true;
    const gain=event.shiftKey ? .2 : 1;
    rt.navigateEditor(tool,dx*gain,dy*gain);
   }
  });
 };
 const step=(tool:Motion)=>(event:React.KeyboardEvent)=>{
  const d=event.shiftKey?4:24;
  const x=event.key==='ArrowRight'?d:event.key==='ArrowLeft'?-d:0;
  const y=event.key==='ArrowDown'?d:event.key==='ArrowUp'?-d:0;
  if(x||y){event.preventDefault();rt.navigateEditor(tool,x,tool==='zoom'?y||x:y);}
 };
 return <div className="viewport-controls" role="group" aria-label="Viewport navigation">
  <div className="orbit-dial" ref={dial} onPointerDown={drag('orbit')} onKeyDown={step('orbit')}>
   <button type="button" className="orbit-disc" aria-label="Orbit camera" title="Drag to orbit · Middle mouse · Click an axis to align"/>
   <svg width="92" height="92" aria-hidden="true">{points.map(i=><line key={i} className={'axis-'+i%3} x1="46" y1="46" stroke="currentColor" strokeWidth="2" opacity={i<3?1:.55}/>)}</svg>
   {points.map(i=><button type="button" key={i} className={'axis-end axis-'+i%3+(i>=3?' opposite':'')}
    title={directions[i]+' view · Drag to orbit · Click again to reverse'} aria-label={directions[i]+' view'}
    onClick={e=>{
     if(e.detail&&didDrag.current)return;
     const axis=i%3,sign=i<3?1:-1;
     const facing=rt.camera.matrixWorldInverse.elements[axis*4+2]*sign>.99999;
     rt.alignEditorCamera(axis,facing?-sign:sign);
    }}>{i<3?axes[i]:'−'}</button>)}
  </div>
  <IconButton icon="zoom_in" label="Zoom camera" hint="Drag up to zoom in or down to zoom out. Ctrl + middle drag also zooms." onPointerDown={drag('zoom')} onKeyDown={step('zoom')}/>
  <IconButton icon="pan_tool" label="Pan camera" hint="Drag to pan. Shift + middle drag also pans." onPointerDown={drag('pan')} onKeyDown={step('pan')}/>
 </div>;
}
