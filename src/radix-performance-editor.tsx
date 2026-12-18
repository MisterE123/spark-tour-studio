import {useEffect,useState} from 'react';
import {InspectorSection,InspectorAction,InspectorHelp} from './icons';
import {Jump} from './workspace-history';
import type {PerformanceSettings,RadixPerformanceSettings,ScenePerformanceSettings,Project,TourScene,Viewpoint} from './model';
import type {TourRuntime} from './runtime';
import {PerformanceSettingsSchema,ScenePerformanceSettingsSchema,scenePerformanceSettings,tourPerformanceSettings} from '../shared/performance.mjs';
import {radixPerformanceSettings} from '../shared/radix-performance.mjs';

import {removedSceneOverrideKeys,clearRemovedSceneOverrides} from '../shared/removed-performance-controls.mjs';
import {commonControls,radixControls,changeRadixPerformance,changeAutomaticDetail} from './performance-controls';
import type {ShownRadixKey} from './performance-controls';

export function RadixPerformanceControls({value,onChange,lockedRadixKeys=[],compact=false}:{compact?:boolean;value:PerformanceSettings;onChange:(value:PerformanceSettings)=>void;lockedRadixKeys?:readonly (keyof RadixPerformanceSettings)[]}){
 const specific=radixPerformanceSettings(value);
 const publish=(next:PerformanceSettings)=>{const parsed=PerformanceSettingsSchema.safeParse(next);if(parsed.success)onChange(parsed.data);};
 const change=(patch:Partial<Pick<RadixPerformanceSettings,ShownRadixKey>>)=>publish(changeRadixPerformance(value,patch));
 const field=(key:string,label:string,help:string,input:React.ReactNode)=>compact?
  <div className="tune-row" key={key}><label><span>{label}</span>{input}</label><InspectorHelp label={label+' help'} hint={help}/></div>:
  <label className="field" key={key}><span>{label}</span>{input}<small className="muted">{help}</small></label>;
 const numeric=(keys:ShownRadixKey[])=>radixControls.filter(([key])=>keys.includes(key)).map(([key,label,min,max,step,help])=>field(key,label,(lockedRadixKeys.includes(key)?'Authored for this scene or viewpoint. ':'') + help + (compact&&key==='selectedSplatBudget'?' The readout totals both assets. A single SOG keeps its full splat set.':''),<input aria-label={label} title={help} type="number" disabled={lockedRadixKeys.includes(key)} min={min} max={max} step={step} value={specific[key]} onChange={event=>{if(!event.target.value)return;const n=Number(event.target.value);if(Number.isFinite(n)&&n>=min&&n<=max)change({[key]:n});}}/>));
 const common=(keys:(keyof PerformanceSettings)[])=>commonControls.filter(([key])=>keys.includes(key)).map(([key,label,min,max,step,help])=>field(key,label,help,<input aria-label={label} title={help} type="number" min={min} max={max} step={step} value={value[key] as number} onChange={event=>{if(!event.target.value)return;const n=Number(event.target.value);if(Number.isFinite(n)&&n>=min&&n<=max)publish({...value,[key]:n});}}/>));
 return <div className="performance-controls" data-renderer="radix">
  <InspectorSection title="Automatic adjustment" icon="tune" defaultOpen>
   <div className="inspector-row"><label className="check"><input type="checkbox" checked={value.adaptiveDetail??false} onChange={event=>{publish(changeAutomaticDetail(value,event.target.checked));}}/>Automatically adjust detail for smoother movement</label>
   {compact&&<InspectorHelp label="Automatic adjustment help" hint="Slow frames reduce the splat budget. In VR, Studio keeps eye resolution and can change the headset refresh rate. Turning this off restores the original rate."/>}</div>
   {!compact&&<p className="muted">When frames stay slow, the viewer tries a lower splat budget. VR keeps the session eye resolution and can choose a headset refresh rate the scene can sustain. Turning this off restores the headset’s original rate.</p>}
   {field('fps','Target frame rate','Desktop goal. VR follows the active headset refresh rate.',<input aria-label="Target frame rate" type="number" min="30" max="60" step="5" disabled={!value.adaptiveDetail} value={value.adaptiveTargetFps??60} onChange={event=>{if(!event.target.value)return;publish({...value,adaptiveTargetFps:Number(event.target.value)});}}/>)}
  </InspectorSection>
  <InspectorSection title="Resolution & color" icon="tune" defaultOpen>{common(['pixelRatio','maxSh'])}</InspectorSection>
  <InspectorSection section="streaming" title="Streamed detail" icon="tune" defaultOpen>
   {!compact&&<p className="muted">These controls apply to level-of-detail assets. A scene and splat background each receive this budget; the readout shows their totals. A single SOG file retains its full splat set.</p>}
   {numeric(['selectedSplatBudget','lodBaseDistance'])}
  </InspectorSection>
  <InspectorSection title="VR rendering" icon="head_mounted_device">{common(['xrFoveation'])}{numeric(['xrResolutionScale'])}</InspectorSection>
 </div>;
}

export function RadixPerformanceStats({runtime}:{runtime:TourRuntime|null}){
 const [text,setText]=useState('');
 useEffect(()=>{
  // No counts until a scene is in view: zeros from an empty or failed scene would read as a measurement.
  const update=()=>{if(!runtime?.active||!runtime.ready){setText('');return;}const stats=runtime.getRenderStats(),fps=runtime.frameMs>0?Math.round(1000/runtime.frameMs):0,backend=stats.backend==='webgpu'?'WebGPU':'WebGL2 fallback';setText(`${backend} · ${fps} FPS · ${stats.visible.toLocaleString()} visible · ${stats.shown.toLocaleString()} supplied · ${stats.selected.toLocaleString()} selected · ${stats.residentSplats.toLocaleString()} resident${stats.loading?` · ${stats.loading} loading`:''}${stats.failed?` · ${stats.failed} failed`:''}${runtime.performanceSettings.adaptiveDetail?` · Auto detail ${Math.round(runtime.adaptiveDetailScale*100)}%`:''}`);};
  update();const timer=setInterval(update,500);return()=>clearInterval(timer);
 },[runtime]);
 return <p className="muted" aria-live="off" data-renderer-stats="radix">{text||'Load a scene to measure performance.'}</p>;
}

type SceneRadixSettings=NonNullable<ScenePerformanceSettings['radix']>;
type ShownSceneKey=Extract<keyof SceneRadixSettings,ShownRadixKey>;
/** Scene geometry policies inherit independently; device limits stay global. */
export function SceneRadixPerformanceControls({project,scene,onChange}:{project:Project;scene:TourScene;onChange:(value:ScenePerformanceSettings|undefined)=>void}){
 return <RadixDetailPolicyControls defaults={tourPerformanceSettings(project.performance)} value={scene.performance} onChange={onChange} scope="scene"/>;
}
export function ViewpointRadixPerformanceControls({project,scene,view,onChange}:{project:Project;scene:TourScene;view:Viewpoint;onChange:(value:ScenePerformanceSettings|undefined)=>void}){
 return <RadixDetailPolicyControls defaults={scenePerformanceSettings(tourPerformanceSettings(project.performance),scene)} value={view.performance} onChange={onChange} scope="viewpoint" source={scene.performance?.radix?.lodBaseDistance!==undefined?'Scene':'Tour'}/>;
}
function RadixDetailPolicyControls({defaults,value,onChange,scope,source='Tour'}:{source?:string;defaults:PerformanceSettings;value:ScenePerformanceSettings|undefined;onChange:(value:ScenePerformanceSettings|undefined)=>void;scope:'scene'|'viewpoint'}){
 const specific=radixPerformanceSettings(scenePerformanceSettings(defaults,{performance:value})),overrides=value?.radix||{},labelScope=scope==='scene'?'Scene':'Viewpoint';
 const publish=(next:SceneRadixSettings)=>{
  const result=ScenePerformanceSettingsSchema.safeParse({radix:next});
  if(result.success)onChange(Object.keys(next).length?result.data:undefined);
 };
 const toggle=(key:ShownSceneKey,enabled:boolean)=>{
  const next={...overrides};if(enabled)Object.assign(next,{[key]:specific[key]});else delete next[key];publish(next);
 };
 // Spreading the stored overrides keeps those for settings that are no longer
 // shown. Only the button below removes them.
 const change=(key:ShownSceneKey,value:number)=>publish({...overrides,[key]:value});
 const numeric=(keys:ShownSceneKey[])=>radixControls.filter(([key])=>keys.includes(key as ShownSceneKey)).map(([key,label,min,max,step,help])=>{
  const sceneKey=key as ShownSceneKey,enabled=overrides[sceneKey]!==undefined;
  const explanation=scope==='scene'?'Longer distances keep aerial scenes detailed. A room can use a shorter distance.':'This change applies only while visitors are at this viewpoint.';
  return <div key={key} className="scene-performance-field">
   <div className="detail-line">
    <label className="check"><input type="checkbox" aria-label={`Override ${label} for this ${scope}`} checked={enabled} onChange={event=>toggle(sceneKey,event.target.checked)}/>Detail distance</label>
    <input aria-label={`${labelScope} ${label}`} type="number" disabled={!enabled} min={min} max={max} step={step} value={specific[key]} onChange={event=>{if(!event.target.value)return;const value=Number(event.target.value);if(Number.isFinite(value)&&value>=min&&value<=max)change(sceneKey,value);}}/>
    <span>m</span><InspectorHelp label="Detail distance help" hint={`Check to override the ${source.toLowerCase()} value. ${help} ${explanation}`}/>
   </div>
   <div className="inspector-row">
    <small className="muted">{enabled?labelScope+' override':source+' default'}</small>
    <div className="actions">
     {scope==='viewpoint'&&<Jump icon="image_arrow_up" label="Scene detail settings" caption="Scene" to={{tab:'scene',section:'detail'}}/>}
     <Jump icon="tune" label="Performance settings" caption="Performance" hint="Edit tour detail distance, splat budget and resolution." to={{tab:'performance',section:'streaming'}}/>
     <InspectorAction icon="refresh" label={scope==='scene'?'Use tour defaults for this scene':'Use scene defaults for this viewpoint'} caption="Reset" disabled={!Object.keys(overrides).length} hint="Reset all detail overrides here, including hidden overrides." onClick={()=>onChange(undefined)}/>
    </div>
   </div>
  </div>;
 });
 const hidden=removedSceneOverrideKeys(value).length;
 return <InspectorSection section="detail" title={`${labelScope} detail & distances`} icon="tune">
  {numeric(['lodBaseDistance'])}
  {hidden>0&&<><p className="muted">{hidden===1?`1 override of a setting that is no longer shown still applies to this ${scope}.`:`${hidden} overrides of settings that are no longer shown still apply to this ${scope}.`}</p><button onClick={()=>publish(clearRemovedSceneOverrides(value)?.radix??{})}>{`Clear hidden ${scope} overrides`}</button></>}
 </InspectorSection>;
}
