import {LoadingLine} from './loading-line';
import {problemText} from './problem-text';
import {Icon,InspectorSection} from './icons';
import {useEditorImport} from './editor-imports';
import React,{useEffect,useState} from 'react';
import type {PerformanceSettings,Project,RadixPerformanceSettings} from './model';
import type {TourRuntime} from './runtime';
import {defaultPerformance,presetFile,tourPerformanceSettings} from '../shared/performance.mjs';
import {changedRemovedPerformanceKeys,resetRemovedPerformanceSettings} from '../shared/removed-performance-controls.mjs';
import {RadixPerformanceControls,RadixPerformanceStats} from './radix-performance-editor';
import {applyVisitorPerformance,applyVisitorPreset,lockedVisitorRadixKeys,selectedVisitorPreset} from './performance-controls';
export function PerformanceControls(props:{value:PerformanceSettings;onChange:(value:PerformanceSettings)=>void;lockedRadixKeys?:readonly (keyof RadixPerformanceSettings)[]}){return <RadixPerformanceControls {...props}/>;}
function PerformanceStats(props:{runtime:TourRuntime|null}){return <RadixPerformanceStats {...props}/>;}
export interface PerformanceEditorSession {name:string;notice:string;source:string;}
export function PerformanceEditor({project,change,runtime,session,setSession}:{project:Project;change:(fn:(p:Project)=>void)=>void;runtime:TourRuntime|null;session:PerformanceEditorSession|null;setSession:React.Dispatch<React.SetStateAction<PerformanceEditorSession|null>>}){
 const transaction=useEditorImport(),library=project.performance||defaultPerformance(),preset=library.presets.find(p=>p.id===library.defaultPresetId)!;
 const draft=tourPerformanceSettings(library),source=JSON.stringify(preset),hidden=changedRemovedPerformanceKeys(draft).length;
 const initial:PerformanceEditorSession={name:preset.name,notice:'',source};
 const {name,notice}=session?.source===source?session:initial;
 const update=(patch:Partial<PerformanceEditorSession>)=>setSession(previous=>({...(previous||initial),...patch}));
 const setName=(name:string)=>update({name}),setNotice=(notice:string)=>update({notice});
 // Only unfinished naming stays in UI state. Every tuning control and preset
 // selection changes project data, so Save, autosave, undo and export agree.
 useEffect(()=>{if(!session||session.source!==source)setSession(initial);},[source,session?.source]);
 const apply=(settings:PerformanceSettings)=>change(p=>{p.performance=structuredClone(p.performance||defaultPerformance());p.performance.defaultSettings=settings;});
 const save=(copy:boolean)=>{if(!name.trim())return;const id=copy?crypto.randomUUID():preset.id;change(p=>{const next=structuredClone(p.performance||defaultPerformance()),item={id,name:name.trim(),settings:draft};if(copy)next.presets.push(item);else next.presets=next.presets.map(v=>v.id===id?item:v);next.defaultPresetId=id;delete next.defaultSettings;p.performance=next;});};
 return <><div className="eyebrow">PERFORMANCE</div><h2>Tune the experience.</h2><PerformanceStats runtime={runtime}/>
  <p className="muted">Adjustments are included in your tour and exports. Save the project to keep them after reopening. Named presets let you reuse a set of settings. These are the tour defaults; scene and viewpoint properties can override the detail distance.</p>
  <label className="field"><span>Performance preset</span><select aria-label="Performance preset" value={library.defaultSettings?'':preset.id} onChange={e=>change(p=>{p.performance=structuredClone(p.performance||defaultPerformance());p.performance.defaultPresetId=e.target.value;delete p.performance.defaultSettings;})}>
   <option value="" disabled>Custom adjustments</option>{library.presets.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
  <label className="field"><span>Preset name</span><input maxLength={80} value={name} onChange={e=>setName(e.target.value)}/></label>
  <div className="actions"><button disabled={!name.trim()} onClick={()=>save(false)}><Icon name="save"/>Save preset</button><button title={library.presets.length>=100?'A tour can keep up to 100 presets. Delete one first.':!name.trim()?'Give the preset a name first.':undefined} disabled={!name.trim()||library.presets.length>=100} onClick={()=>save(true)}><Icon name="content_copy"/>Save as new preset</button><button title={library.presets.length===1?'A tour keeps at least one preset.':`Delete preset: ${preset.name}`} disabled={library.presets.length===1} onClick={()=>change(p=>{const next=structuredClone(p.performance||defaultPerformance());next.presets=next.presets.filter(v=>v.id!==preset.id);next.defaultPresetId=next.presets[0].id;delete next.defaultSettings;p.performance=next;})}><Icon name="delete"/>Delete preset</button></div>
  <div className="actions"><button title={library.presets.length>=100?'A tour can keep up to 100 presets. Delete one first.':undefined} disabled={library.presets.length>=100} onClick={async()=>{try{await transaction(()=>window.studio!.importPerformancePreset(),file=>{const id=crypto.randomUUID();change(p=>{p.performance=structuredClone(p.performance||defaultPerformance());p.performance.presets.push({id,name:file.name,settings:file.settings});p.performance.defaultPresetId=id;delete p.performance.defaultSettings;});});}catch(e){setNotice(problemText(e));}}}><Icon name="folder_open"/>Import preset…</button><button disabled={!name.trim()} onClick={async()=>{try{const file=await window.studio!.exportPerformancePreset(presetFile({name,settings:draft}));if(file)setNotice('Preset file saved.');}catch(e){setNotice(problemText(e));}}}><Icon name="ios_share"/>Export preset…</button></div>
  {notice&&<p role="status">{notice}</p>}
  {hidden>0&&<><p className="muted">{hidden===1?'1 setting that is no longer shown has a non-default value and still applies.':`${hidden} settings that are no longer shown have non-default values and still apply.`}</p><div className="actions"><button onClick={()=>apply(resetRemovedPerformanceSettings(draft))}><Icon name="refresh"/>Reset hidden settings</button></div></>}
  <PerformanceControls value={draft} onChange={apply}/></>;
}
export function ViewerPerformance({project,runtime}:{project:Project|null;runtime:TourRuntime|null}){
 const library=project?.performance||defaultPerformance();
 const [,setRevision]=useState(0);
 useEffect(()=>{
  if(!runtime)return;
  const sync=()=>setRevision(value=>value+1);
  const unsubscribe=runtime.subscribePerformance(sync);
  sync();
  return unsubscribe;
 },[runtime]);
 if(!project||!runtime)return <LoadingLine className="muted" label="Loading tour settings…"/>;
 const lockedRadixKeys=lockedVisitorRadixKeys(runtime);
 return <><PerformanceStats runtime={runtime}/><label className="field"><span>Performance preset</span><select aria-label="Performance preset" value={selectedVisitorPreset(runtime,library)} onChange={e=>{const preset=library.presets.find(p=>p.id===e.target.value);if(preset)applyVisitorPreset(runtime,preset);}}><option value="" disabled>Custom adjustments</option>{library.presets.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>{lockedRadixKeys.includes('lodBaseDistance')&&<p className="muted">The detail distance is authored for this scene or viewpoint. Other controls remain adjustable.</p>}<InspectorSection title="Advanced performance" icon="tune"><PerformanceControls value={runtime.performanceSettings} lockedRadixKeys={lockedRadixKeys} onChange={settings=>applyVisitorPerformance(runtime,settings)}/></InspectorSection></>;
}
