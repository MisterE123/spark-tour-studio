import {z} from 'zod';

const number=(min,max,value)=>z.number().finite().min(min).max(max).default(value);
const integer=(min,max,value)=>z.number().int().min(min).max(max).default(value);

// Keep renderer-specific settings in their own optional namespace. Opening an
// older project must not reinterpret or overwrite its saved Spark presets.
const radixFields={
 method:z.enum(['ewa','3dgut','htgs','raygs']).default('ewa'),
 sortBits:z.union([z.literal(16),z.literal(24),z.literal(32)]).default(24),
 sortMode:z.enum(['auto','gpu','cpu','xr-worker']).default('auto'),
 autoSortDistance:number(0,5,.05),autoSortAngle:number(0,90,5),
 selectedSplatBudget:integer(50000,32000000,4000000).describe('Selected splat budget per asset. A foreground and splat background each have their own budget.'),
 residentSplatBudget:integer(50000,64000000,16000000).describe('Resident splat target per asset; mandatory coarse coverage, textures and pending work also consume memory.'),
 lodBaseDistance:number(.1,1000,5),lodMultiplier:number(1.2,10,3),
 lodBehindPenalty:number(1,20,2),lodUnderfill:integer(0,31,5),
 lodRangeMin:integer(0,31,0),lodRangeMax:integer(0,31,7),
 lodBudgetMode:z.enum(['limit','target']).default('limit'),
 lodSelection:z.enum(['view','distance']).optional(),
 lodUpdateDistance:number(0,10,.5),lodUpdateAngle:number(0,180,90),
 minContribution:number(0,20,0),blurAmount:number(0,2,.3),
 preBlurAmount:number(0,2,0),sortGuard:number(0,4,0),
 xrResolutionScale:number(.25,2,1)
};
export const RadixPerformanceSettingsSchema=z.object(radixFields).strict().superRefine((value,context)=>{
 if(value.lodRangeMin>value.lodRangeMax)context.addIssue({code:'custom',path:['lodRangeMax'],message:'The coarsest level must be at least the finest level.'});
 if(value.residentSplatBudget<value.selectedSplatBudget)context.addIssue({code:'custom',path:['residentSplatBudget'],message:'The resident budget must be at least the selected splat budget.'});
});

// Scene geometry and traversal can require different distance/detail policies.
// Device budgets, projection, precision and resolution remain tour/visitor settings.
// Remove defaults before making each field optional: an untouched scene must
// continue inheriting future changes to the tour defaults.
export const SceneRadixPerformanceSettingsSchema=z.object({
 lodBaseDistance:radixFields.lodBaseDistance.removeDefault().optional(),
 lodMultiplier:radixFields.lodMultiplier.removeDefault().optional(),
 lodRangeMin:radixFields.lodRangeMin.removeDefault().optional(),
 lodRangeMax:radixFields.lodRangeMax.removeDefault().optional(),
 lodBehindPenalty:radixFields.lodBehindPenalty.removeDefault().optional(),
 lodUnderfill:radixFields.lodUnderfill.removeDefault().optional(),
 lodBudgetMode:radixFields.lodBudgetMode.removeDefault().optional(),
 lodSelection:radixFields.lodSelection,
 lodUpdateDistance:radixFields.lodUpdateDistance.removeDefault().optional(),
 lodUpdateAngle:radixFields.lodUpdateAngle.removeDefault().optional(),
 autoSortDistance:radixFields.autoSortDistance.removeDefault().optional(),
 autoSortAngle:radixFields.autoSortAngle.removeDefault().optional()
}).strict().superRefine((value,context)=>{
 if(value.lodRangeMin!==undefined&&value.lodRangeMax!==undefined&&value.lodRangeMin>value.lodRangeMax)context.addIssue({code:'custom',path:['lodRangeMax'],message:'The coarsest level must be at least the finest level.'});
});

/** @param {{radix?:unknown}|undefined} settings */
export function radixPerformanceSettings(settings){return RadixPerformanceSettingsSchema.parse(settings?.radix===undefined?{}:settings.radix);}

/** Start an opted-in immersive session below a desktop-sized detail ceiling.
 * This is temporary device-local selection, not an authored preset change.
 * Mandatory source coverage may still exceed this requested budget.
 * @param {{adaptiveDetail?:boolean,radix?:unknown}|undefined} settings
 */
export function radixAdaptiveXrEntryScale(settings){
 return settings?.adaptiveDetail?Math.min(1,750000/radixPerformanceSettings(settings).selectedSplatBudget):1;
}

/** Before the headset has reported its cadence, allow up to one extra visible
 * coarse pass worth of refinement. The 50k minimum opening ceiling lets small
 * scenes resolve immediately. After entry, frame timing governs refinement. */
export function guardedXrEntryBudget(budget,whole,guarded){
 const allowance=Math.max(0,budget-whole);
 const openingCeiling=Math.max(50000,2*guarded);
 return Math.max(1,Math.min(budget,guarded+allowance,openingCeiling));
}

/** Geometry available for nearby detail once whole-view coverage is paid for.
 * Leave fixed presets and compulsory over-budget coverage intact. */
export function guardedXrFocusBudget(authoredBudget,guarded){
 const available=Math.max(0,Math.min(authoredBudget,750000)-guarded);
 return guarded+Math.min(2*guarded,150000,available);
}

const common=z.object({
 pixelRatio:number(.5,2,1.5),maxSh:integer(0,3,3),
 minAlpha:number(0,.1,.5/255),maxStdDev:number(2,3,2.2),
 minPixelRadius:number(0,3,0),maxPixelRadius:number(64,1024,512)
});

/** Effective draw coverage. Each choice specifies how to fund nearby detail.
 * @typedef {{mode:'whole-scene'} | {mode:'whole-scene-with-allowance',authoredBudget:number} | {mode:'guarded-view'}} RadixCoveragePolicy
 */

/**
 * Resolve only fields that Radix actually supports. The temporary automatic
 * scale changes selection, not saved presets, resident limits or source data.
 * @param {Record<string,unknown>|undefined} settings
 * @param {number} adaptiveScale
 * @param {boolean} immersive
 * @param {boolean} measuredVisibility Whether the renderer can measure which surfaces are visible (native WebGPU).
 */
export function radixRenderSettings(settings,adaptiveScale=1,immersive=false,measuredVisibility=true){
 if(!Number.isFinite(adaptiveScale)||adaptiveScale<=0||adaptiveScale>1)throw Error('Automatic detail scale must be greater than zero and at most one.');
 const {lodSelection,sortMode:policy,...specific}=radixPerformanceSettings(settings),{maxSh,...shared}=common.parse(settings||{});
 const automatic=settings?.adaptiveDetail===true;
 // A headset wearer looks around with their eyes, so detail ranked by head
 // direction withholds the finest level from anything off the head's axis.
 // Where visible surfaces can be measured, automatic headset detail keeps
 // coarse coverage of the whole scene and leaves the rest of its budget to
 // those surfaces. Splats outside the view are projected and sorted but
 // never drawn, which is a small part of a headset frame. Without that
 // measurement the head's direction is the only guide to what is in view.
 const followsHead=lodSelection==='view'||(lodSelection===undefined&&automatic&&immersive&&!measuredVisibility);
 const viewPriority=followsHead||(lodSelection===undefined&&automatic&&!immersive);
 /** @type {RadixCoveragePolicy} */
 let coverage={mode:'whole-scene'};
 if(automatic&&!immersive&&adaptiveScale<1)coverage={mode:'whole-scene-with-allowance',authoredBudget:specific.selectedSplatBudget};
 if(automatic&&immersive&&followsHead&&specific.lodBehindPenalty>1)coverage={mode:'guarded-view'};
 // Radix's unguarded worker order covers every direction. The eyes still
 // reproject it each XR frame while the next order is being prepared.
 const asyncXR=immersive&&policy==='xr-worker';
 const sortMode=policy==='xr-worker'?(immersive?'cpu':'auto'):policy;
 return {...specific,...shared,sortMode,sortGuard:asyncXR?0:specific.sortGuard,maxShDegree:maxSh,coverage,viewPriority,selectedSplatBudget:Math.max(1,Math.floor(specific.selectedSplatBudget*adaptiveScale))};
}
