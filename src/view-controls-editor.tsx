import {InspectorAction,InspectorHelp} from './icons';
import {moveViewGeometry} from '../shared/view-authoring.mjs';
import React,{useEffect,useState} from 'react';import type {Viewpoint,Vec3} from './model';import {defaultViewControls,defaultPlaneBounds,minViewMeters,maxOrbitMeters} from '../shared/viewpoints.mjs';import {Field,Vector,Button} from './ui';import type {TourRuntime} from './runtime';
// Retain the scene's XYZ axes and local storage. Round only the number shown
// in the inspector, leaving the other two coordinates untouched on edits.
const meters=(local:number,scale:number)=>Number((local*scale).toPrecision(12));
export function ViewPosition({label,value,scale,onChange}:{label:string;value:Vec3;scale:number;onChange:(v:Vec3)=>void}){
 const shown=value.map(n=>meters(n,scale)) as Vec3;
 return <Vector label={label} value={shown} onChange={v=>onChange(v.map((n,i)=>n===shown[i]?value[i]:n/scale) as Vec3)}/>;
}
function ViewLength({label,value,scale,max,onChange}:{label:string;value:number;scale:number;max?:number;onChange:(n:number)=>void}){
 const [draft,setDraft]=useState<string>();
 const shown=meters(value,scale);
 // Allow the initial "0." of a fractional length without committing a zero radius.
 return <Field label={label}><input aria-label={label} type="number" min={minViewMeters} max={max} step="0.01"
  value={draft??shown} onChange={e=>{
   const n=e.target.valueAsNumber;
   if(Number.isFinite(n)&&n>=minViewMeters&&n<=(max??Infinity)){setDraft(undefined);onChange(n/scale);}
   else setDraft(e.target.value);
  }} onBlur={()=>setDraft(undefined)} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}} aria-invalid={draft!==undefined}/>
  {draft!==undefined&&<small role="status">{max?'Enter 0.05 to 100,000 meters.':'Enter at least 0.05 meters.'}</small>}</Field>;
}
export function ViewControlsEditor({view,update,runtime,scale}:{view:Viewpoint;scale:number;update:(patch:Partial<Viewpoint>)=>void;runtime:TourRuntime|null}){const type=view.type||'photosphere',[placing,setPlacing]=useState(false);useEffect(()=>{runtime?.cancelViewGeometryPick();if(runtime)runtime.onViewPickCancel=()=>setPlacing(false);return()=>{runtime?.cancelViewGeometryPick();if(runtime)runtime.onViewPickCancel=()=>{};};},[runtime,view.id]);return <><Field label="Viewpoint type"><select aria-label="Viewpoint type" value={type} onChange={e=>{const controls=defaultViewControls(view,e.target.value,scale);update({...controls,orbit:controls.orbit,slider:controls.slider} as Partial<Viewpoint>);}}><option value="photosphere">Photosphere · look from one point</option><option value="orbit">Orbit · move around a center</option><option value="slider">Slider · move across a plane</option></select></Field>
 <div className="inspector-row">
  <label className="check"><input aria-label="Auto-animate until the visitor takes control" type="checkbox" checked={!!view.autoAnimate} onChange={e=>update({autoAnimate:e.target.checked})}/>Auto-animate</label>
  <InspectorHelp label="Auto-animation help" hint="Try dragging the view in Preview. Visitor input stops automatic movement until the view is selected again."/>
 </div>
 {view.autoAnimate&&<Field label="Animation speed"><input aria-label="Animation speed" type="range" min="0.01" max="0.3" step="0.01" value={view.animationSpeed||.08} onChange={e=>update({animationSpeed:Number(e.target.value)})}/></Field>}{type==='orbit'&&view.orbit&&<><ViewPosition scale={scale} label="Orbit center · meters" value={view.orbit.center} onChange={center=>update(moveViewGeometry(view,center) as Partial<Viewpoint>)}/><ViewLength label="Orbit radius · meters" value={view.orbit.radius} scale={scale} max={maxOrbitMeters} onChange={radius=>update({orbit:{...view.orbit!,radius}})}/>{(['azimuthBounds','elevationBounds'] as const).map(key=><div key={key}><label className="check"><input type="checkbox" checked={!!view.orbit![key]} onChange={e=>update({orbit:{...view.orbit!,[key]:e.target.checked?(key==='azimuthBounds'?[-90,90]:[-45,45]):undefined}})}/>{key==='azimuthBounds'?'Limit horizontal orbit':'Limit vertical orbit'}</label>{view.orbit![key]&&<div className="vector">{view.orbit![key]!.map((n,i)=><Field key={i} label={(key==='azimuthBounds'?'Horizontal':'Vertical')+(i===0?' minimum °':' maximum °')}><input type="number" value={n} step="1" onChange={e=>{const bounds=[...view.orbit![key]!] as [number,number];const limit=key==='elevationBounds'?89:100000;bounds[i]=Math.max(-limit,Math.min(limit,Number(e.target.value)));bounds[i]=i===0?Math.min(bounds[0],bounds[1]-.1):Math.max(bounds[1],bounds[0]+.1);update({orbit:{...view.orbit!,[key]:bounds}});}}/></Field>)}</div>}</div>)}</>}{type==='slider'&&view.slider&&<><ViewPosition scale={scale} label="Plane origin · meters" value={view.slider.origin} onChange={origin=>update(moveViewGeometry(view,origin) as Partial<Viewpoint>)}/><Vector label="Plane rotation · degrees" value={view.slider.rotation.map(n=>n*180/Math.PI) as Vec3} onChange={rotation=>update({slider:{...view.slider!,rotation:rotation.map(n=>n*Math.PI/180) as Vec3}})}/><label className="check"><input type="checkbox" checked={!!view.slider.bounds} onChange={e=>update({slider:{...view.slider!,bounds:e.target.checked?defaultPlaneBounds(scale):undefined}})}/>Bound the slider plane</label>{view.slider.bounds&&<div className="vector">{view.slider.bounds.map((n,i)=><ViewLength key={i} label={i===0?'Plane width · meters':'Plane height · meters'} value={n} scale={scale} onChange={length=>{const bounds=[...view.slider!.bounds!] as [number,number];bounds[i]=length;update({slider:{...view.slider!,bounds}});}}/>)}</div>}</>}
 <div className="inspector-row">
  <span>Geometry</span>
  <div className="actions" role="group" aria-label="View geometry">
   <InspectorAction icon="open_with" label="Move geometry" caption="Move" disabled={!runtime?.editing}
    hint={type==='photosphere'?'Drag the arrows to move the selected view.':'Drag the arrows to move the geometry. Drag blue handles to adjust the radius or bounds.'}
    onClick={()=>runtime?.setGeometryTool('translate')}/>
   <InspectorAction icon="distance" label="Place geometry on scene" caption="Place" disabled={!runtime?.editing} aria-pressed={placing}
    hint={type==='orbit'?'Click a surface to place the orbit center.':type==='slider'?'Click a surface to place the slider plane.':'Click a surface to place the viewpoint.'}
    onClick={()=>{if(!runtime?.editing)return;runtime.pickViewGeometry(view.id);setPlacing(true);}}/>
   <InspectorAction icon="center_focus_strong" label="Frame geometry" caption="Frame" disabled={!runtime}
    hint="Center the editor camera on the selected geometry." onClick={()=>runtime?.frameViewGeometry()}/>
  </div>
 </div>
 {placing&&<><p className="muted" role="status">Click a scene surface to place the {type==='orbit'?'orbit center':type==='slider'?'slider plane':'viewpoint position'}.</p><div className="actions"><Button disabled={!runtime} onClick={()=>runtime?.cancelViewGeometryPick()}>Cancel placement</Button></div></>}
 {type==='slider'&&<div className="inspector-row">
  <span>Plane</span>
  <div className="actions" role="group" aria-label="Slider plane">
   <InspectorAction icon="open_with" label="Move plane" caption="Move" disabled={!runtime?.editing} onClick={()=>runtime?.setGeometryTool('translate')}/>
   <InspectorAction icon="rotate_right" label="Rotate plane" caption="Rotate" disabled={!runtime?.editing} onClick={()=>runtime?.setGeometryTool('rotate')}/>
  </div>
 </div>}
 </>;
}
