import {PerformanceSettingsSchema} from './performance.mjs';
import {RadixPerformanceSettingsSchema,radixPerformanceSettings} from './radix-performance.mjs';

/** @typedef {import('zod').infer<typeof PerformanceSettingsSchema>} PerformanceSettings */
/** @typedef {import('zod').infer<typeof import('./performance.mjs').ScenePerformanceSettingsSchema>} ScenePerformanceSettings */

// Automatic detail tuning decides these policies, so no panel or wrist page
// offers them any more. The schemas and the renderer still honour stored
// values: earlier tours, imported presets and the automated checks set them.
// The exception is blurAmount and preBlurAmount, which are still accepted but
// no longer drawn: the scene's training model decides its screen-space filter
// (specs/sog-format.md). This is the one list of what is stored but not shown.
export const removedPerformanceKeys=Object.freeze({
 common:Object.freeze(/** @type {const} */(['minPixelRadius','maxPixelRadius','maxStdDev','minAlpha'])),
 radix:Object.freeze(/** @type {const} */([
  'residentSplatBudget','lodSelection','lodBudgetMode','lodMultiplier','lodRangeMin','lodRangeMax',
  'lodBehindPenalty','lodUnderfill','lodUpdateDistance','lodUpdateAngle',
  'method','sortMode','sortBits','autoSortDistance','autoSortAngle','sortGuard',
  'minContribution','blurAmount','preBlurAmount'
 ]))
});

// The resident budget may not be below the selected budget, and raising the
// shown budget raises it to match. That value is the nearest one to the
// default that the schema accepts, so it counts as the default.
function radixDefaults(selectedSplatBudget){
 const defaults=RadixPerformanceSettingsSchema.parse({});
 return {...defaults,residentSplatBudget:Math.max(defaults.residentSplatBudget,selectedSplatBudget)};
}

/** Removed settings whose stored value differs from its default, as setting
 * paths such as `minAlpha` or `radix.sortMode`.
 * @param {PerformanceSettings|undefined} settings
 * @returns {string[]}
 */
export function changedRemovedPerformanceKeys(settings){
 const value=PerformanceSettingsSchema.parse(settings===undefined?{}:settings),base=PerformanceSettingsSchema.parse({});
 const radix=radixPerformanceSettings(value),defaults=radixDefaults(radix.selectedSplatBudget);
 return [
  ...removedPerformanceKeys.common.filter(key=>value[key]!==base[key]),
  ...removedPerformanceKeys.radix.filter(key=>radix[key]!==defaults[key]).map(key=>'radix.'+key)
 ];
}

/** Return every removed setting to its default and leave the rest as stored.
 * @param {PerformanceSettings} settings
 * @returns {PerformanceSettings}
 */
export function resetRemovedPerformanceSettings(settings){
 const value=PerformanceSettingsSchema.parse(settings),base=PerformanceSettingsSchema.parse({});
 /** @type {Record<string,unknown>} */
 const next={...value};
 for(const key of removedPerformanceKeys.common)next[key]=base[key];
 // Settings without a Radix namespace already use every Radix default.
 // Adding the namespace would only write renderer metadata into the tour.
 if(value.radix){
  /** @type {Record<string,unknown>} */
  const radix={...value.radix},defaults=radixDefaults(value.radix.selectedSplatBudget);
  for(const key of removedPerformanceKeys.radix){
   if(defaults[key]===undefined)delete radix[key];
   else radix[key]=defaults[key];
  }
  next.radix=radix;
 }
 return PerformanceSettingsSchema.parse(next);
}

/** Removed settings that a scene or viewpoint overrides.
 * @param {ScenePerformanceSettings|undefined} performance
 * @returns {string[]}
 */
export function removedSceneOverrideKeys(performance){
 const overrides=/** @type {Record<string,unknown>} */(performance?.radix||{});
 return removedPerformanceKeys.radix.filter(key=>overrides[key]!==undefined);
}

/** Drop overrides of removed settings. Returns undefined when no override
 * remains, which is how an untouched scene or viewpoint is stored.
 * @param {ScenePerformanceSettings|undefined} performance
 * @returns {ScenePerformanceSettings|undefined}
 */
export function clearRemovedSceneOverrides(performance){
 /** @type {Record<string,unknown>} */
 const radix={...performance?.radix};
 for(const key of removedPerformanceKeys.radix)delete radix[key];
 for(const key of Object.keys(radix))if(radix[key]===undefined)delete radix[key];
 return Object.keys(radix).length?{radix}:undefined;
}
