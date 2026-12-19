import {BubbleStyleEditor,withBubbleStyle} from './bubble-style';
import {rememberColor} from '../shared/project-colors.mjs';
import {Jump} from './workspace-history';
import React from 'react';
import type {Project,TourScene,SceneBubbleSettings} from './model';
import {resolveBubbleSettings} from '../shared/bubbles.mjs';
import {FactorControl} from './navigation-settings';
import {Field,Button} from './ui';

const distanceText=(n:number|null)=>n===null?'No distance fade':`Hidden beyond ${new Intl.NumberFormat(undefined,{maximumFractionDigits:1}).format(n)} m`;
function DistanceInput({label,value,onChange}:{label:string;value:number;onChange:(n:number)=>void}){return <Field label={label+' · meters'}><input aria-label={label} type="number" min="1" max="1000000" step="1" value={value} onChange={e=>{const n=e.target.valueAsNumber;if(Number.isFinite(n)&&n>=1&&n<=1000000)onChange(n);}}/></Field>;}

export function ProjectBubbleSettings({project,change}:{project:Project;change:(fn:(p:Project)=>void)=>void}){
 const effective=resolveBubbleSettings(project),set=(patch:Partial<NonNullable<Project['bubbles']>>)=>change(p=>{p.bubbles={...p.bubbles,...patch};if(patch.fadeDistance!==undefined)delete p.bubbles.distanceFade;});
 const occlusionHelp=React.useId();
 return <><BubbleStyleEditor scope="tour" project={project} onChange={(style,color)=>change(p=>{
  p.bubbles=withBubbleStyle(p.bubbles??{},style);
  rememberColor(p,color);
 })}/>
  <label className="check"><input type="checkbox" checked={effective.occlusion} aria-describedby={occlusionHelp} onChange={e=>set({occlusion:e.target.checked})}/>Hide bubbles behind collision geometry</label>
  <p className="muted" id={occlusionHelp}>Applies in every mode, Viewpoints included, once the scene’s collision geometry is loaded.</p>
  <div className="settings-pair"><Field label={`Bubble translucency · ${Math.round(effective.translucency*100)}%`}><input aria-label="Bubble translucency" type="range" min="0" max="1" step=".01" value={effective.translucency} onChange={e=>set({translucency:+e.target.value})}/></Field><Field label={`Global bubble size · ${effective.size}×`}><input aria-label="Global bubble size" type="range" min=".5" max="3" step=".05" value={effective.size} onChange={e=>set({size:+e.target.value})}/></Field></div><label className="check"><input aria-label="Fade distant bubbles" type="checkbox" checked={effective.fadeDistance!==null} onChange={e=>set({fadeDistance:e.target.checked?100:null})}/>Fade distant bubbles</label>{effective.fadeDistance!==null&&<DistanceInput label="Bubble fade distance" value={effective.fadeDistance} onChange={fadeDistance=>set({fadeDistance})}/>}<p className="muted">{distanceText(effective.fadeDistance)}. Distances use tour meters. Scene size and VR scale do not change them.</p></>;
}

export function SceneBubbleSettingsEditor({project,scene,onChange}:{project:Project;scene:TourScene;onChange:(bubbles:SceneBubbleSettings|undefined,color?:string)=>void}){
 const base=resolveBubbleSettings(project),effective=resolveBubbleSettings(project,scene),local=scene.bubbles||{},mode=local.fadeDistance===null?'off':local.fadeDistance!==undefined?'override':local.fadeDistanceMultiplier!==undefined?'multiply':'inherit';
 const occlusionHelp=React.useId();
 const occlusionNote=!scene.collider?'This scene has no collision geometry. Generate voxel collision to hide blocked bubbles.':'Applies in every mode, Viewpoints included, once this scene’s collision geometry is loaded.';
 const set=(patch:Partial<SceneBubbleSettings>)=>onChange({...local,...patch});
 const changeMode=(value:string)=>{const next={...local};delete next.fadeDistance;delete next.fadeDistanceMultiplier;if(value==='off')next.fadeDistance=null;if(value==='override')next.fadeDistance=effective.fadeDistance??base.fadeDistance??100;if(value==='multiply')next.fadeDistanceMultiplier=1;onChange(next);};
 return <><div className="inspector-row">Tour defaults<Jump icon="settings" label="Open tour bubble defaults" caption="Tour" to={{tab:'tour',section:'bubbles'}}/></div>
  <BubbleStyleEditor scope="scene" project={project} scene={scene} onChange={(style,color)=>{
   const next=withBubbleStyle(local,style);onChange(Object.keys(next).length?next:undefined,color);
  }}/>
  <Field label="Distance fade source" help="Inherit the tour default or change this scene. For example, use longer distances in aerial overviews."><select aria-label="Scene bubble fade source" value={mode} onChange={e=>changeMode(e.target.value)}><option value="inherit">Tour default · {distanceText(base.fadeDistance)}</option><option value="multiply">Multiply tour distance</option><option value="override">Set scene distance</option><option value="off">No distance fade</option></select></Field>{mode==='multiply'&&<><FactorControl label="Bubble fade distance multiplier" value={local.fadeDistanceMultiplier??1} min={.01} max={10000} onChange={fadeDistanceMultiplier=>set({fadeDistanceMultiplier})}/>{base.fadeDistance===null&&<p className="muted">The tour has no distance fade. Set a scene distance to enable fading here.</p>}</>}{mode==='override'&&<DistanceInput label="Scene bubble fade distance" value={local.fadeDistance??100} onChange={fadeDistance=>set({fadeDistance})}/>}<FactorControl label="Scene bubble size multiplier" value={local.sizeMultiplier??1} onChange={sizeMultiplier=>set({sizeMultiplier})}/>
  <Field label="Bubbles behind collision geometry"><select aria-label="Scene bubble occlusion" aria-describedby={occlusionHelp} value={local.occlusion===undefined?'inherit':local.occlusion?'hide':'show'} onChange={e=>{const next={...local};if(e.target.value==='inherit')delete next.occlusion;else next.occlusion=e.target.value==='hide';onChange(next);}}><option value="inherit">Tour default · {base.occlusion?'Hide when blocked':'Ignore collision geometry'}</option><option value="hide">Hide when blocked</option><option value="show">Ignore collision geometry</option></select></Field>
  <p className="muted" id={occlusionHelp}>{occlusionNote}</p>
  <label className="check"><input aria-label="Override bubble translucency" type="checkbox" checked={local.translucency!==undefined} onChange={e=>{const next={...local};if(e.target.checked)next.translucency=base.translucency;else delete next.translucency;onChange(next);}}/>Override bubble translucency</label>{local.translucency!==undefined&&<Field label={`Scene bubble translucency · ${Math.round(local.translucency*100)}%`}><input aria-label="Scene bubble translucency" type="range" min="0" max="1" step=".01" value={local.translucency} onChange={e=>set({translucency:+e.target.value})}/></Field>}<p className="muted" role="status">Effective: {distanceText(effective.fadeDistance)} · {+effective.size.toFixed(2)}× size · {Math.round(effective.translucency*100)}% translucent.</p>{Object.keys(local).length>0&&<Button onClick={()=>onChange(undefined)}>Reset bubble overrides</Button>}</>;
}
