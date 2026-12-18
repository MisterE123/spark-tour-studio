import React,{useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Icon,IconButton} from './icons';
import {Ruler,emptyRuler} from './ruler';
import type {TourRuntime} from './runtime';
import type {TourScene} from './model';
import {calibration,formatLength,parseLength} from '../shared/measurement.mjs';
import './measure-tool.css';

const units={m:'m',cm:'cm',mm:'mm',ft:'ft',in:'in','ft-in':'ft + in'};
type Unit=keyof typeof units;
type Reference={meters:number;name:string};
export function useMeasureSettings(){
 const [unit,setUnit]=useState<Unit>('m');
 const [reference,setReference]=useState<Reference>();
 return {unit,setUnit,reference,setReference};
}
const significant=(x:number)=>Number(x.toPrecision(7)).toString();

export function MeasureTool({dock,rt,scene,settings,calibrate,apply,close,collision}:{
 dock:HTMLDivElement|null;rt:TourRuntime;scene:TourScene;settings:ReturnType<typeof useMeasureSettings>;calibrate:boolean;
 apply:(scale:number)=>void;close:()=>void;collision:()=>void;
}){
 const {unit,setUnit,reference,setReference}=settings;
 const [state,setState]=useState(emptyRuler);
 const [scaling,setScaling]=useState(calibrate),[notice,setNotice]=useState('');
 const [target,setTarget]=useState<number|null>(reference?.meters??null);
 const [input,setInput]=useState(reference?formatLength(reference.meters,unit):'');
 const overlay=useRef<HTMLDivElement>(null),ruler=useRef<Ruler|null>(null);
 const timeout=useRef<number>(undefined);
 useLayoutEffect(()=>{dock?.closest('aside')?.scrollTo(0,0);},[dock]);
 const scale=scene.transform.scale;
 useLayoutEffect(()=>{if(calibrate)setScaling(true);},[calibrate]);
 const {meters,count,selected,pending}=state;
 const valid=meters!==undefined&&meters>=1e-8&&Number.isFinite(meters);
 const result=meters===undefined?'':formatLength(meters,unit);
 const next=valid&&target?calibration(scale,meters,target):null;
 const changed=next!==null&&Math.abs(next/scale-1)>1e-10;
 const inForm=scaling&&count===2;
 const message=(text:string)=>{
  clearTimeout(timeout.current);setNotice(text);
  timeout.current=window.setTimeout(()=>setNotice(''),3000);
 };
 useLayoutEffect(()=>{
  const tool=new Ruler(rt,overlay.current!,setState);
  ruler.current=tool;
  return ()=>{clearTimeout(timeout.current);tool.dispose();ruler.current=null;};
 },[rt]);
 // Use the same scene scale as the inspector, without a deferred refresh
 // that could cancel the first click while its depth query is in flight.
 useLayoutEffect(()=>{ruler.current?.setScale(scale);},[rt,scale]);
 useLayoutEffect(()=>{
  const escape=(e:KeyboardEvent)=>{
   if(e.key!=='Escape'||e.defaultPrevented||document.querySelector('[aria-modal="true"]'))return;
   e.preventDefault();
   if(ruler.current?.cancelDrag())return;
   if(inForm)setScaling(false);else close();
  };
  window.addEventListener('keydown',escape);
  return ()=>window.removeEventListener('keydown',escape);
 },[close,inForm]);
 const copy=async()=>{
  try{await navigator.clipboard.writeText(result);message('Measurement copied.');}
  catch{message('Select the distance and copy it manually.');}
 };
 const fill=(value?:number)=>{
  setTarget(value??null);setInput(value?formatLength(value,unit):'');
 };
 const reset=()=>{ruler.current?.reset();setScaling(false);setNotice('');};
 const submit=()=>{
  if(!next||!changed||pending||rt.gizmo.dragging)return;
  apply(next);setScaling(false);message('Scale applied. Check the distance or undo.');
 };
 const panel=<section className="measure-tool" aria-label="Measure and scale">
   <header><Icon name="ruler"/><strong>{scaling?'Set scene scale':'Measure & Scale'}</strong>
    <IconButton icon="close" label="Close ruler" onClick={close}/></header>
   <div className="ruler-row">
    <button disabled={!count||pending} aria-pressed={selected===0} onClick={()=>ruler.current?.select(0)}>Point A</button>
    <button disabled={count<2||pending} aria-pressed={selected===1} onClick={()=>ruler.current?.select(1)}>Point B</button>
    <select aria-label="Measurement units" value={unit} onChange={e=>{
     const u=e.target.value as Unit;setUnit(u);
     if(target)setInput(formatLength(target,u));
    }}>{Object.entries(units).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select>
   </div>
   <p role="status">{state.message||(pending?'Finding surface…':count===0?'Click the first point on the scene.':count===1?'Click the second point. Drag the arrows to refine A.':'Select A or B and drag its arrows to refine.')}</p>
   {state.approximate&&<small>Approximate surface pick · Check from another angle.</small>}
   {count===2&&<>
    <div className="ruler-distance">
     <div><small>Measured distance</small><output>{result}</output></div>
     <IconButton icon="content_copy" disabled={!valid} label="Copy measurement" onClick={copy}>Copy</IconButton>
    </div>
    {!valid&&<p>Move the points farther apart.</p>}
   </>}
   {reference&&<div className="ruler-reference">
    <span>Reference · {reference.name}<strong>{formatLength(reference.meters,unit)}</strong></span>
    {inForm&&<button onClick={()=>fill(reference.meters)}>Use</button>}
    <IconButton icon="close" label="Clear reference" onClick={()=>{if(target===reference.meters)fill();setReference(undefined);}}/>
   </div>}
   {inForm?<form onSubmit={e=>{e.preventDefault();submit();}}>
    <label>Target distance ({units[unit]})<input autoFocus aria-label="Target distance" data-distance-unit={unit} data-measured={meters} autoComplete="off"
     placeholder={unit==='ft-in'?'12′ 6″':'Enter or paste a length'} value={input}
     onFocus={e=>e.target.select()} onChange={e=>{setInput(e.target.value);setTarget(parseLength(e.target.value,unit)??null);}}/></label>
    {input&&!target&&<p role="alert">Enter a positive length, such as 12 m or 8′ 6″.</p>}
    {target&&valid&&!next&&<p role="alert">Scale must be finite and at least 0.0001.</p>}
    {next!==null&&<div className="scale-preview">
     <span>Current scale</span><strong>{significant(scale)}</strong>
     <span>Proposed scale</span><strong>{significant(next)}</strong>
     <span>Change</span><strong>{next>scale?'+':''}{Number(((next/scale-1)*100).toFixed(3))}%</strong>
    </div>}
    {scene.collider&&changed&&<p>Changing scale can disable collision. Rebuild it before using Walk.</p>}
    <div className="ruler-row"><button type="button" onClick={()=>setScaling(false)}>Cancel</button>
     <button type="submit" className="primary" disabled={!changed||pending}>Apply scale</button></div>
   </form>:count===2&&<>
    <div className="ruler-row"><button disabled={!valid} onClick={()=>{
     if(valid){setReference({name:scene.name,meters});message('Reference saved for this session.');}
    }}>Use as reference</button>
    <button className="primary" disabled={!valid} onClick={()=>{fill(reference?.meters);setScaling(true);setNotice('');}}>Set scene scale</button></div>
    {scene.collider&&rt.collisionState==='stale'&&<button onClick={collision}>Set up collision</button>}
   </>}
   {notice&&<p role="status" className="ruler-notice">{notice}</p>}
   {!inForm&&<footer className="ruler-row"><button disabled={!count&&!pending} onClick={reset}>Measure again</button>
    <button onClick={close}>Done</button></footer>}
  </section>;
 return <>
  <div className="ruler-overlay" ref={overlay} aria-hidden="true">
   <i hidden className="ruler-line"/>
   <i hidden className="ruler-pin" data-selected={selected===0}><b>A</b></i>
   <i hidden className="ruler-pin" data-selected={selected===1}><b>B</b></i>
   <span hidden className="ruler-readout">{result}</span>
  </div>
  {dock?createPortal(panel,dock):panel}
 </>;
}
