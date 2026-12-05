import test from 'node:test';
import assert from 'node:assert/strict';
import {blankProject,newTourProject,ProjectSchema} from '../shared/project.mjs';
import {defaultPerformance,tourPerformanceSettings} from '../shared/performance.mjs';

test('a new tour has automatic detail on in every built-in preset; an older tour without a library keeps it off',()=>{
 const project=newTourProject();
 assert.doesNotThrow(()=>ProjectSchema.parse(project));
 assert.deepEqual(project.performance.presets.map(preset=>preset.settings.adaptiveDetail),[true,true,true]);
 assert.equal(tourPerformanceSettings(project.performance).adaptiveDetail,true);
 assert.equal(project.performance.defaultPresetId,'balanced');
 assert.equal(blankProject().performance,undefined);
 assert.notEqual(tourPerformanceSettings(undefined).adaptiveDetail,true);
 assert.ok(defaultPerformance().presets.every(preset=>preset.settings.adaptiveDetail!==true));
 const {performance,...rest}=project;assert.deepEqual(rest,blankProject());
});
