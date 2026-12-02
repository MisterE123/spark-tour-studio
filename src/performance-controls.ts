import type {PerformanceSettings,RadixPerformanceSettings} from './model';
import {radixPerformanceSettings} from '../shared/radix-performance.mjs';
import {defaultPerformance} from '../shared/performance.mjs';
import type {TourRuntime} from './runtime';

type Control<Key>=[Key,string,number,number,number,string];
// Every panel and wrist page reads its limits and wording from these rows.
// Settings without a row are stored and honoured but not shown; see
// removedPerformanceKeys.
export const commonControls:Control<keyof PerformanceSettings>[]=[
 ['pixelRatio','Resolution cap',.5,2,.1,'Maximum desktop pixels per CSS pixel. Lower values reduce rendering work.'],
 ['maxSh','Color detail (SH degree)',0,3,1,'Highest view-dependent color band to draw. The source file must contain it.'],
 ['xrFoveation','XR compositor foveation',0,1,.1,'0 favors sharpness; 1 favors speed. Support depends on the headset and browser.']
];
export type ShownRadixKey='selectedSplatBudget'|'lodBaseDistance'|'xrResolutionScale';
export const radixControls:Control<ShownRadixKey>[]=[
 ['selectedSplatBudget','Detail budget · splats per asset',50000,32000000,250000,'Selected detail limit for each asset. The scene and splat background have separate budgets.'],
 ['lodBaseDistance','Detail distance · meters',.1,1000,.5,'Distance to a leaf at which its finest level begins to give way to coarser levels.'],
 ['xrResolutionScale','XR resolution scale',.25,2,.05,'Applied when the next VR session begins. Higher values draw more eye-buffer pixels.']
];

export function changeRadixPerformance(value:PerformanceSettings, patch:Partial<Pick<RadixPerformanceSettings,ShownRadixKey>>):PerformanceSettings {
  const next={...radixPerformanceSettings(value),...patch};
  if(next.lodSelection===undefined)delete next.lodSelection;
  // The resident budget is no longer shown, and the schema rejects one below
  // the selected budget.
  if(patch.selectedSplatBudget!==undefined&&next.residentSplatBudget<next.selectedSplatBudget)next.residentSplatBudget=next.selectedSplatBudget;
  return {...value,radix:next};
}

export function changeAutomaticDetail(value:PerformanceSettings,enabled:boolean):PerformanceSettings {
 if(enabled)return {...value,adaptiveDetail:true,adaptiveTargetFps:value.adaptiveTargetFps??60};
 const {adaptiveDetail,adaptiveTargetFps,...manual}=value;
 return manual;
}

type RadixKey=keyof RadixPerformanceSettings;

export function lockedVisitorRadixKeys(runtime:TourRuntime):RadixKey[] {
 const view=runtime.active?.viewpoints.find(item=>item.id===runtime.currentViewpoint);
 const keys=new Set<RadixKey>();
 for(const overrides of [runtime.active?.performance?.radix,view?.performance?.radix]){
  for(const [key,value] of Object.entries(overrides??{})){
   if(value!==undefined)keys.add(key as RadixKey);
  }
 }
 if(keys.has('lodRangeMin')||keys.has('lodRangeMax')){
  keys.add('lodRangeMin');
  keys.add('lodRangeMax');
 }
 return [...keys];
}

export function applyVisitorPerformance(runtime:TourRuntime,settings:PerformanceSettings) {
 const lockedKeys=lockedVisitorRadixKeys(runtime);
 if(lockedKeys.length){
  // Scene and viewpoint settings appear in the controls without replacing the
  // visitor's baseline for other scenes.
  const base=radixPerformanceSettings(runtime.basePerformanceSettings);
  const radix={...radixPerformanceSettings(settings),...Object.fromEntries(lockedKeys.map(key=>[key,base[key]]))};
  if(radix.lodSelection===undefined)delete radix.lodSelection;
  settings={...settings,radix};
 }
 selectedPresets.set(runtime,'');
 runtime.applyPerformance(settings);
}

type PerformanceLibrary=ReturnType<typeof defaultPerformance>;
const selectedPresets=new WeakMap<TourRuntime,string>();

export function selectedVisitorPreset(runtime:TourRuntime,library:PerformanceLibrary):string {
 const key=JSON.stringify(runtime.basePerformanceSettings);
 const matches=(preset:PerformanceLibrary['presets'][number])=>JSON.stringify(preset.settings)===key;
 const selected=selectedPresets.get(runtime);
 if(selected==='')return selected;
 const preferred=selected??(library.defaultSettings?'':library.defaultPresetId);
 return library.presets.find(preset=>preset.id===preferred&&matches(preset))?.id
  ??library.presets.find(matches)?.id??'';
}

export function applyVisitorPreset(runtime:TourRuntime,preset:PerformanceLibrary['presets'][number]) {
 selectedPresets.set(runtime,preset.id);
 runtime.applyPerformance(preset.settings);
}
