import {InspectorHelp} from './icons';
import React from 'react';import type {Project,TourScene} from './model';import {Field} from './ui';
import {walkingSettings,MIN_WALK_STEP_HEIGHT,MAX_WALK_STEP_HEIGHT} from '../shared/navigation-settings.mjs';
export function FactorControl({label,heading,help,value,onChange,min=.05,max=20}:{label:string;heading?:string;help?:string;value:number;onChange:(n:number)=>void;min?:number;max?:number}){const presets=[.25,.5,1,2,4];return <Field label={heading??label} help={help}><div className="factor-control"><select aria-label={label+' preset'} value={presets.includes(value)?value:'custom'} onChange={e=>{if(e.target.value!=='custom')onChange(Number(e.target.value));}}>{presets.map(n=><option key={n} value={n}>{n}×{n===1?' · Default':''}</option>)}<option value="custom">Custom</option></select><input aria-label={label} type="number" min={min} max={max} step=".05" value={value} onChange={e=>{const n=e.target.valueAsNumber;if(Number.isFinite(n)&&n>=min&&n<=max)onChange(n);}}/></div></Field>;}
export function BaseSpeedSettings({project,change}:{project:Project;change:(fn:(p:Project)=>void)=>void}){
 const speed=project.navigation?.baseSpeed??2,walking=walkingSettings(project),set=(patch:Partial<NonNullable<Project['navigation']>>)=>change(p=>{p.navigation={baseSpeed:2,...p.navigation,...patch};});
 return <><Field label="Base movement speed preset"><select aria-label="Base movement speed preset" value={[1,2,4,8].includes(speed)?speed:'custom'} onChange={e=>{if(e.target.value!=='custom')set({baseSpeed:Number(e.target.value)});}}><option value="1">Slow · 1 m/s</option><option value="2">Normal · 2 m/s</option><option value="4">Brisk · 4 m/s</option><option value="8">Fast · 8 m/s</option><option value="custom">Custom</option></select></Field><Field label="Base movement speed · m/s"><input aria-label="Base movement speed" type="number" min=".1" max="100" step=".1" value={speed} onChange={e=>{const n=e.target.valueAsNumber;if(Number.isFinite(n)&&n>=.1&&n<=100)set({baseSpeed:n});}}/></Field><p className="muted">Walk and Free fly use this base speed × the scene factor × the visitor’s speed choice.</p><Field label={`Default walking view height · ${walking.height.toFixed(2)} m`}><input aria-label="Default walking view height" type="range" min="1" max="2.4" step=".05" value={walking.height} onChange={e=>set({walkHeight:Number(e.target.value)})}/></Field><Field label="Default walking step height · meters"><input aria-label="Default walking step height" type="number" min={MIN_WALK_STEP_HEIGHT} max={MAX_WALK_STEP_HEIGHT} step=".01" value={walking.stepHeight} onChange={e=>{const n=e.target.valueAsNumber;if(Number.isFinite(n)&&n>=MIN_WALK_STEP_HEIGHT&&n<=MAX_WALK_STEP_HEIGHT)set({walkStepHeight:n});}}/></Field><p className="muted">Scenes inherit these walking defaults unless overridden. View height affects desktop and mobile walking; VR uses headset height. Step height is the tallest step or kerb a visitor walks over, in tour meters, from {MIN_WALK_STEP_HEIGHT} to {MAX_WALK_STEP_HEIGHT}. Anything taller is an obstacle.</p></>;
}
export function SceneNavigationSettings({project,scene,onChange}:{project:Project;scene:TourScene;onChange:(patch:Partial<TourScene>)=>void}){
 const base=walkingSettings(project),walking=walkingSettings(project,scene);
 const speed=project.navigation?.baseSpeed??2;
 const effective=+(speed*(scene.speedMultiplier??1)).toFixed(2);
 return <>
  <FactorControl label="Scene speed multiplier" heading={`Movement speed · ${effective} m/s`}
   help={`Tour speed is ${speed} m/s. The scene multiplier applies to Walk and Free fly before the visitor’s speed choice.`}
   value={scene.speedMultiplier??1} onChange={speedMultiplier=>onChange({speedMultiplier})}/>
  <div className="walk-setting">
   <label htmlFor="walk-height">Eye height · {walking.height.toFixed(2)} m</label>
   <label className="check"><input aria-label="Use tour walking height" type="checkbox" checked={scene.walkHeight===undefined} onChange={e=>onChange({walkHeight:e.target.checked?undefined:walking.height})}/>Tour default</label>
   <InspectorHelp label="Walking view height help" hint={`Tour height is ${base.height.toFixed(2)} m. Drag to override it in this scene. Check Tour default to restore it. VR uses headset height.`}/>
   <input id="walk-height" aria-label="Walking view height" type="range" min="1" max="2.4" step=".05" value={walking.height} onChange={e=>onChange({walkHeight:Number(e.target.value)})}/>
  </div>
  <div className="walk-setting">
   <label htmlFor="walk-step">Step height · m</label>
   <label className="check"><input aria-label="Use tour step height" type="checkbox" checked={scene.walkStepHeight===undefined} onChange={e=>onChange({walkStepHeight:e.target.checked?undefined:walking.stepHeight})}/>Tour default</label>
   <InspectorHelp label="Walking step height help" hint={`Visitors can step over obstacles up to this height. Edit to override the tour setting of ${base.stepHeight} m. Check Tour default to restore it.`}/>
   <input id="walk-step" aria-label="Walking step height" type="number" min={MIN_WALK_STEP_HEIGHT} max={MAX_WALK_STEP_HEIGHT} step=".01" value={walking.stepHeight} onChange={e=>{const n=e.target.valueAsNumber;if(Number.isFinite(n)&&n>=MIN_WALK_STEP_HEIGHT&&n<=MAX_WALK_STEP_HEIGHT)onChange({walkStepHeight:n});}}/>
  </div>
  <FactorControl label="Scene VR scale" heading="VR scale" value={scene.vrScale??1} min={.01} max={100} onChange={vrScale=>onChange({vrScale})}
   help="Changes perceived size in a headset. At 2× the room feels twice as large. Geometry and collision stay aligned. Each view’s VR factor multiplies this value."/>
 </>;
}
