import test from 'node:test';
import assert from 'node:assert/strict';
import {removedPerformanceKeys,changedRemovedPerformanceKeys,resetRemovedPerformanceSettings,removedSceneOverrideKeys,clearRemovedSceneOverrides} from '../shared/removed-performance-controls.mjs';
import {RadixPerformanceSettingsSchema,SceneRadixPerformanceSettingsSchema,radixPerformanceSettings,radixRenderSettings} from '../shared/radix-performance.mjs';
import {PerformanceSettingsSchema,ScenePerformanceSettingsSchema,defaultPerformance,scenePerformanceSettings} from '../shared/performance.mjs';

const shownRadix=['selectedSplatBudget','lodBaseDistance','xrResolutionScale'];
const shownCommon=['adaptiveDetail','adaptiveTargetFps','pixelRatio','maxSh','xrFoveation'];

test('every Radix setting is either shown or listed as removed, and the schemas still accept them all',()=>{
 const radixKeys=Object.keys(RadixPerformanceSettingsSchema.shape);
 assert.deepEqual([...removedPerformanceKeys.radix,...shownRadix].sort(),radixKeys.sort());
 for(const key of removedPerformanceKeys.common)assert.ok(Object.hasOwn(PerformanceSettingsSchema.shape,key),key);
 for(const key of shownCommon)assert.equal(removedPerformanceKeys.common.includes(key),false,key);
 // A scene or viewpoint can override the detail distance and nothing else that is shown.
 assert.deepEqual(Object.keys(SceneRadixPerformanceSettingsSchema.shape).filter(key=>!removedPerformanceKeys.radix.includes(key)),['lodBaseDistance']);
});

test('default settings and the built-in presets carry no changed removed setting',()=>{
 assert.deepEqual(changedRemovedPerformanceKeys(undefined),[]);
 assert.deepEqual(changedRemovedPerformanceKeys(PerformanceSettingsSchema.parse({})),[]);
 for(const preset of defaultPerformance().presets)assert.deepEqual(changedRemovedPerformanceKeys(preset.settings),[],preset.id);
});

test('changes to shown settings are not reported',()=>{
 const settings=PerformanceSettingsSchema.parse({adaptiveDetail:true,adaptiveTargetFps:45,pixelRatio:1,maxSh:1,xrFoveation:.4,radix:{selectedSplatBudget:1000000,lodBaseDistance:40,xrResolutionScale:.8}});
 assert.deepEqual(changedRemovedPerformanceKeys(settings),[]);
 assert.deepEqual(resetRemovedPerformanceSettings(settings),settings);
});

test('each removed setting is reported when it differs from its default',()=>{
 const changed={minPixelRadius:.5,maxPixelRadius:256,maxStdDev:2.6,minAlpha:.01};
 const radix={residentSplatBudget:8000000,lodSelection:'view',lodBudgetMode:'target',lodMultiplier:2.5,lodRangeMin:1,lodRangeMax:5,lodBehindPenalty:4,lodUnderfill:2,lodUpdateDistance:1,lodUpdateAngle:45,method:'3dgut',sortMode:'cpu',sortBits:16,autoSortDistance:.1,autoSortAngle:10,sortGuard:1,minContribution:2,blurAmount:.5,preBlurAmount:.2};
 assert.deepEqual(Object.keys(changed),[...removedPerformanceKeys.common]);
 assert.deepEqual(Object.keys(radix),[...removedPerformanceKeys.radix]);
 for(const [key,value] of Object.entries(changed))assert.deepEqual(changedRemovedPerformanceKeys(PerformanceSettingsSchema.parse({[key]:value})),[key]);
 for(const [key,value] of Object.entries(radix))assert.deepEqual(changedRemovedPerformanceKeys(PerformanceSettingsSchema.parse({radix:{[key]:value}})),['radix.'+key]);
 const all=PerformanceSettingsSchema.parse({...changed,radix});
 assert.deepEqual(changedRemovedPerformanceKeys(all),[...Object.keys(changed),...Object.keys(radix).map(key=>'radix.'+key)]);
});

test('reset returns removed settings to defaults and keeps every other stored value',()=>{
 const settings=PerformanceSettingsSchema.parse({adaptiveDetail:true,adaptiveTargetFps:45,pagedExtSplats:true,pixelRatio:1,maxSh:1,lodSplatScale:.5,minSortIntervalMs:16,minAlpha:.01,maxStdDev:2.6,xrFoveation:.4,radix:{selectedSplatBudget:1000000,residentSplatBudget:4000000,lodBaseDistance:40,lodMultiplier:2.5,lodSelection:'view',lodRangeMin:9,lodRangeMax:9,sortMode:'xr-worker',blurAmount:.5,xrResolutionScale:.8}});
 const before=structuredClone(settings),reset=resetRemovedPerformanceSettings(settings);
 assert.deepEqual(settings,before,'the stored settings are not mutated');
 assert.deepEqual(changedRemovedPerformanceKeys(reset),[]);
 const defaults=PerformanceSettingsSchema.parse({}),radixDefaults=RadixPerformanceSettingsSchema.parse({});
 const expected={...settings,minAlpha:defaults.minAlpha,maxStdDev:defaults.maxStdDev,radix:{...radixDefaults,selectedSplatBudget:1000000,lodBaseDistance:40,xrResolutionScale:.8}};
 assert.deepEqual(reset,expected);
 assert.equal(Object.hasOwn(reset.radix,'lodSelection'),false);
 // The renderer sees exactly what untouched defaults with the same shown values produce.
 assert.deepEqual(radixRenderSettings(reset),radixRenderSettings(PerformanceSettingsSchema.parse({adaptiveDetail:true,adaptiveTargetFps:45,pixelRatio:1,maxSh:1,radix:{selectedSplatBudget:1000000,lodBaseDistance:40,xrResolutionScale:.8}})));
});

test('reset does not add a Radix namespace to settings that never had one',()=>{
 const legacy=PerformanceSettingsSchema.parse({minAlpha:.01,maxPixelRadius:256,lodSplatScale:.5});
 assert.deepEqual(changedRemovedPerformanceKeys(legacy),['maxPixelRadius','minAlpha']);
 const reset=resetRemovedPerformanceSettings(legacy);
 assert.equal(Object.hasOwn(reset,'radix'),false);
 assert.deepEqual(reset,PerformanceSettingsSchema.parse({lodSplatScale:.5}));
});

test('a resident budget raised to hold the shown detail budget is not a hidden change',()=>{
 const raised=PerformanceSettingsSchema.parse({radix:{selectedSplatBudget:20000000,residentSplatBudget:20000000}});
 assert.deepEqual(changedRemovedPerformanceKeys(raised),[]);
 const larger=PerformanceSettingsSchema.parse({radix:{selectedSplatBudget:20000000,residentSplatBudget:32000000}});
 assert.deepEqual(changedRemovedPerformanceKeys(larger),['radix.residentSplatBudget']);
 const reset=resetRemovedPerformanceSettings(larger);
 assert.equal(radixPerformanceSettings(reset).residentSplatBudget,20000000,'the schema rejects a resident budget below the detail budget');
 assert.equal(radixPerformanceSettings(reset).selectedSplatBudget,20000000);
 // Lowering the detail budget afterwards leaves the earlier resident value stored and reported.
 const lowered=PerformanceSettingsSchema.parse({radix:{selectedSplatBudget:4000000,residentSplatBudget:20000000}});
 assert.deepEqual(changedRemovedPerformanceKeys(lowered),['radix.residentSplatBudget']);
 assert.equal(radixPerformanceSettings(resetRemovedPerformanceSettings(lowered)).residentSplatBudget,16000000);
});

test('scene and viewpoint overrides of removed settings are counted and cleared without touching the detail distance',()=>{
 assert.deepEqual(removedSceneOverrideKeys(undefined),[]);
 assert.equal(clearRemovedSceneOverrides(undefined),undefined);
 assert.deepEqual(removedSceneOverrideKeys({radix:{lodBaseDistance:120}}),[]);
 assert.deepEqual(clearRemovedSceneOverrides({radix:{lodBaseDistance:120}}),{radix:{lodBaseDistance:120}});
 const authored=ScenePerformanceSettingsSchema.parse({radix:{lodBaseDistance:120,lodMultiplier:2.5,lodUpdateDistance:1,lodSelection:'distance'}}),before=structuredClone(authored);
 assert.deepEqual(removedSceneOverrideKeys(authored),['lodSelection','lodMultiplier','lodUpdateDistance']);
 const cleared=clearRemovedSceneOverrides(authored);
 assert.deepEqual(authored,before,'the stored overrides are not mutated');
 assert.deepEqual(cleared,{radix:{lodBaseDistance:120}});
 assert.deepEqual(ScenePerformanceSettingsSchema.parse(cleared),cleared);
 // Only hidden overrides: nothing remains, so the scene stores no performance object.
 assert.equal(clearRemovedSceneOverrides({radix:{lodRangeMin:2,lodRangeMax:2}}),undefined);
 // Before clearing, the stored overrides still reach the renderer.
 const tour=PerformanceSettingsSchema.parse({radix:{lodBaseDistance:8}});
 assert.equal(radixPerformanceSettings(scenePerformanceSettings(tour,{performance:authored})).lodMultiplier,2.5);
 assert.equal(radixPerformanceSettings(scenePerformanceSettings(tour,{performance:cleared})).lodMultiplier,3);
 assert.equal(radixPerformanceSettings(scenePerformanceSettings(tour,{performance:cleared})).lodBaseDistance,120);
});
