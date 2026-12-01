import type {PerformanceSettings,RadixPerformanceSettings} from './model';
import {radixPerformanceSettings} from '../shared/radix-performance.mjs';
import {defaultPerformance} from '../shared/performance.mjs';
import type {TourRuntime} from './runtime';

type Control<Key>=[Key,string,number,number,number,string];
export const lodSelectionLabels={view:'Camera view',distance:'Distance'} as const;
export const commonControls:Control<keyof PerformanceSettings>[]=[
 ['pixelRatio','Resolution cap',.5,2,.1,'Maximum desktop pixels per CSS pixel. Lower values reduce rendering work.'],
 ['maxSh','Color detail (SH degree)',0,3,1,'Highest view-dependent color band to draw. The source file must contain it.'],
 ['minPixelRadius','Minimum splat radius · px',0,3,.1,'Cull very small splats. Higher values can remove fine detail.'],
 ['maxPixelRadius','Maximum splat radius · px',64,1024,32,'Limit large splats. Low values can open holes near surfaces.'],
 ['maxStdDev','Gaussian extent',2,3,.05,'Smaller extents reduce overdraw, with less smooth blending.'],
 ['minAlpha','Opacity cutoff',0,.1,.001,'Skip faint splats. Higher values can remove fine detail.'],
 ['xrFoveation','XR compositor foveation',0,1,.1,'0 favors sharpness; 1 favors speed. Support depends on the headset and browser.']
];
export const radixControls:Control<keyof RadixPerformanceSettings>[]=[
 ['selectedSplatBudget','Selected splat budget · per asset',50000,32000000,250000,'Selected detail limit for each asset. The scene and splat background have separate budgets.'],
 ['residentSplatBudget','Resident splat budget · per asset',50000,64000000,1000000,'Retained splat-data target for each asset. Required coarse coverage, textures and pending work also use memory.'],
 ['lodBaseDistance','Detail distance · meters',.1,1000,.5,'Distance to a leaf at which its finest level begins to give way to coarser levels.'],
 ['lodMultiplier','Level distance multiplier',1.2,10,.1,'Space successive detail levels farther apart.'],
 ['lodRangeMin','Finest allowed level',0,31,1,'Level 0 is the source’s finest level. Higher values skip its finest detail.'],
 ['lodRangeMax','Coarsest allowed level',0,31,1,'Levels beyond the source’s available levels are clamped to its last level.'],
 ['lodBehindPenalty','Behind-view distance factor',1,20,.25,'Use coarser detail behind the camera. 1 treats all directions equally.'],
 ['lodUnderfill','Loading fallback levels',0,31,1,'Allow this many coarser resident levels while the selected level loads. Previous coverage is retained.'],
 ['lodUpdateDistance','Detail update distance · meters',0,10,.05,'Reconsider streamed detail after the camera moves this far.'],
 ['lodUpdateAngle','Detail update angle · degrees',0,180,5,'Reconsider streamed detail after the camera turns this far.'],
 ['autoSortDistance','Sort movement threshold · meters',0,5,.01,'CPU sorting requests a new order after this movement. GPU sorting is performed each frame.'],
 ['autoSortAngle','Sort turning threshold · degrees',0,90,1,'CPU sorting requests a new order after this turn.'],
 ['sortGuard','CPU sort view margin',0,4,.1,'0 keeps all splats in the sort. A positive margin culls outside a widened head view; large turns can reveal ordering lag.'],
 ['minContribution','Minimum visible contribution',0,20,.1,'EWA only: cull splats with very little projected opacity and area. 0 keeps them.'],
 ['blurAmount','Antialiasing blur',0,2,.05,'Pixel-area blur with opacity compensation.'],
 ['preBlurAmount','Additional pre-blur',0,2,.05,'Additional pixel-area blur before projection.'],
 ['xrResolutionScale','XR resolution scale',.25,2,.05,'Applied when the next VR session begins. Higher values draw more eye-buffer pixels.']
];

export function changeRadixPerformance(value:PerformanceSettings, patch:Partial<RadixPerformanceSettings>):PerformanceSettings {
  const next={...radixPerformanceSettings(value),...patch};
  if(next.lodSelection===undefined)delete next.lodSelection;
  if(patch.selectedSplatBudget!==undefined&&next.residentSplatBudget<next.selectedSplatBudget)next.residentSplatBudget=next.selectedSplatBudget;
  if(patch.residentSplatBudget!==undefined&&next.selectedSplatBudget>next.residentSplatBudget)next.selectedSplatBudget=next.residentSplatBudget;
  if(patch.lodRangeMin!==undefined&&next.lodRangeMin>next.lodRangeMax)next.lodRangeMax=next.lodRangeMin;
  if(patch.lodRangeMax!==undefined&&next.lodRangeMax<next.lodRangeMin)next.lodRangeMin=next.lodRangeMax;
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
