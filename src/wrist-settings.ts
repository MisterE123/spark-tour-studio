import type {PerformanceSettings,RadixPerformanceSettings} from './model';
import type {TourRuntime} from './runtime';
import {defaultPerformance} from '../shared/performance.mjs';
import {radixPerformanceSettings} from '../shared/radix-performance.mjs';
import {applyVisitorPerformance,applyVisitorPreset,changeAutomaticDetail,changeRadixPerformance,commonControls,lockedVisitorRadixKeys,radixControls,selectedVisitorPreset} from './performance-controls';
import {liveDetailLabel,stationaryDetailLabel,xrComfortShieldLabel} from '../shared/visitor-preferences.mjs';

export interface WristSettingControl {
 id:string;
 label:string;
 value:string;
 detail?:string;
 disabled?:boolean;
 decrease?:()=>void;
 increase?:()=>void;
 activate?:()=>void;
}

export interface WristSettingsPage {
 id:string;
 title:string;
 controls:WristSettingControl[];
}

type VisitorViewSetting='snap'|'swapSticks'|'xrFly'|'xrComfortShield'|'stationaryDetail'|'liveDetail';
type ViewSettingsListener=()=>void;
const viewSettingsListeners=new WeakMap<TourRuntime,Set<ViewSettingsListener>>();

export function subscribeVisitorViewSettings(runtime:TourRuntime,listener:ViewSettingsListener) {
 let listeners=viewSettingsListeners.get(runtime);
 if(!listeners){
  listeners=new Set();
  viewSettingsListeners.set(runtime,listeners);
 }
 listeners.add(listener);
 return ()=>{listeners.delete(listener);};
}

export function setVisitorViewSetting(runtime:TourRuntime,key:VisitorViewSetting,value:boolean) {
 runtime[key]=value;
 for(const listener of viewSettingsListeners.get(runtime)??[])listener();
}

const formatNumber=new Intl.NumberFormat(undefined,{maximumFractionDigits:3});
function numericControl(id:string,label:string,value:number,min:number,max:number,step:number,write:(value:number)=>void,detail?:string,disabled=false):WristSettingControl {
 const adjust=(direction:number)=>write(Math.max(min,Math.min(max,Number((value+direction*step).toFixed(3)))));
 return {
  id,label,value:formatNumber.format(value),detail,disabled,
  decrease:!disabled&&value>min?()=>adjust(-1):undefined,
  increase:!disabled&&value<max?()=>adjust(1):undefined
 };
}

function choiceControl<T>(id:string,label:string,value:T,choices:readonly (readonly [T,string])[],write:(choice:T)=>void,detail?:string,disabled=false):WristSettingControl {
 const index=choices.findIndex(([choice])=>choice===value);
 const change=(next:number)=>write(choices[(next+choices.length)%choices.length][0]);
 return {
  id,label,value:choices[index]?.[1]??'Custom adjustments',detail,disabled,
  decrease:!disabled&&(choices.length>1||index<0)?()=>change(index<0?choices.length-1:index-1):undefined,
  increase:!disabled&&(choices.length>1||index<0)?()=>change(index+1):undefined
 };
}

type RadixKey=keyof RadixPerformanceSettings;

export function getWristSettingsPages(runtime:TourRuntime):WristSettingsPage[] {
 const library=runtime.project?.performance??defaultPerformance();
 const current=runtime.performanceSettings;
 const radix=radixPerformanceSettings(current);
 const locked=lockedVisitorRadixKeys(runtime);
 const apply=(settings:PerformanceSettings)=>applyVisitorPerformance(runtime,settings);
 const writeRadix=(patch:Partial<RadixPerformanceSettings>)=>apply(changeRadixPerformance(runtime.performanceSettings,patch));
 const common=(key:keyof PerformanceSettings,label:string,detail?:string)=>{
  const [, ,min,max,step]=commonControls.find(([name])=>name===key)!;
  return numericControl(key,label,Number(current[key]),min,max,step,value=>apply({...runtime.performanceSettings,[key]:value}),detail);
 };
 const number=(key:RadixKey,label:string,detail?:string)=>{
  const [, ,min,max,step]=radixControls.find(([name])=>name===key)!;
  const disabled=locked.includes(key);
  return numericControl(key,label,Number(radix[key]),min,max,step,value=>writeRadix({[key]:value}),disabled?'Set by this scene or view':detail,disabled);
 };
 const choice=<Key extends RadixKey>(key:Key,label:string,choices:readonly (readonly [RadixPerformanceSettings[Key],string])[])=>{
  const disabled=locked.includes(key);
  return choiceControl(key,label,radix[key],choices,value=>writeRadix({[key]:value}),disabled?'Set by this scene or view':undefined,disabled);
 };
 const toggle=(key:VisitorViewSetting,label:string,on:string,off:string):WristSettingControl=>({
  id:key,label,value:runtime[key]?on:off,activate:()=>setVisitorViewSetting(runtime,key,!runtime[key])
 });
 const speed=numericControl('speed','Movement speed',runtime.speedMultiplier,.25,4,.25,value=>{runtime.speedMultiplier=value;});
 speed.value+='×';

 return [
  {id:'movement',title:'Movement',controls:[
   speed,toggle('snap','Turning','30° snap','Smooth'),
   toggle('swapSticks','Movement stick','Right stick','Left stick'),
   toggle('xrFly','View transitions','Fly','Fade'),
   toggle('xrComfortShield',xrComfortShieldLabel,'On','Off')
  ]},
  {id:'display',title:'Display & audio',controls:[
   choiceControl('preset','Performance preset',selectedVisitorPreset(runtime,library),library.presets.map(preset=>[preset.id,preset.name] as const),id=>{
    const preset=library.presets.find(item=>item.id===id);
    if(preset)applyVisitorPreset(runtime,preset);
   }),
   {id:'adaptiveDetail',label:'Automatic detail',value:current.adaptiveDetail?'On':'Off',activate:()=>apply(changeAutomaticDetail(runtime.performanceSettings,!runtime.performanceSettings.adaptiveDetail))},
   toggle('stationaryDetail',stationaryDetailLabel,'On','Off'),
   toggle('liveDetail',liveDetailLabel,'On','Off'),
   numericControl('adaptiveTargetFps','Desktop frame-rate target',current.adaptiveTargetFps??60,30,60,5,value=>apply({...runtime.performanceSettings,adaptiveTargetFps:value}),'VR follows headset refresh',!current.adaptiveDetail),
   {id:'audio',label:'Audio',value:runtime.audio.muted?'Muted':'On',activate:()=>runtime.audio.setMuted(!runtime.audio.muted)}
  ]},
  {id:'resolution',title:'Resolution & color',controls:[
   common('xrFoveation','XR compositor foveation'),number('xrResolutionScale','XR resolution scale','Applies when VR restarts'),
   common('maxSh','Color detail (SH degree)'),common('pixelRatio','Desktop resolution cap')
  ]},
  {id:'budget',title:'Detail budgets',controls:[
   number('selectedSplatBudget','Selected splats per asset'),number('residentSplatBudget','Resident splats per asset'),
   choice('lodSelection','Detail priority',[[undefined,'Automatic'],['view','Camera view'],['distance','Distance']]),
   choice('lodBudgetMode','Budget behavior',[['limit','Distance first'],['target','Fill budget']])
  ]},
  {id:'distance',title:'Detail distances',controls:[
   number('lodBaseDistance','Detail distance','Meters'),number('lodMultiplier','Level distance multiplier'),
   number('lodRangeMin','Finest allowed level'),number('lodRangeMax','Coarsest allowed level')
  ]},
  {id:'streaming',title:'Streaming behavior',controls:[
   number('lodBehindPenalty','Behind-view distance factor'),number('lodUnderfill','Loading fallback levels'),
   number('lodUpdateDistance','Detail update distance','Meters'),number('lodUpdateAngle','Detail update angle','Degrees')
  ]},
  {id:'projection',title:'Projection & sorting',controls:[
   choice('method','Projection method',[['ewa','EWA'],['3dgut','3DGUT'],['htgs','HTGS'],['raygs','RayGS']]),
   choice('sortMode','Sorting',[['auto','Automatic'],['gpu','GPU'],['cpu','CPU worker'],['xr-worker','VR background']]),
   choice('sortBits','Sort precision',[[16,'16 bit'],[24,'24 bit'],[32,'32 bit']]),
   number('sortGuard','CPU sort view margin')
  ]},
  {id:'sort-thresholds',title:'Sort thresholds',controls:[
   number('autoSortDistance','Sort movement threshold','Meters'),number('autoSortAngle','Sort turning threshold','Degrees')
  ]},
  {id:'visibility',title:'Splat visibility',controls:[
   common('minPixelRadius','Minimum splat radius','Pixels'),common('maxPixelRadius','Maximum splat radius','Pixels'),
   common('maxStdDev','Gaussian extent'),common('minAlpha','Opacity cutoff')
  ]},
  {id:'filtering',title:'Splat filtering',controls:[
   number('minContribution','Minimum visible contribution'),number('blurAmount','Antialiasing blur'),number('preBlurAmount','Additional pre-blur')
  ]}
 ];
}
