import test from 'node:test';import assert from 'node:assert/strict';
import {blankProject,newScene,ProjectSchema} from '../shared/project.mjs';
import {walkingSettings,walkStepHeight,DEFAULT_WALK_HEIGHT,DEFAULT_WALK_STEP_HEIGHT} from '../shared/navigation-settings.mjs';

test('walking defaults inherit project values while preserving explicit legacy scene settings',()=>{
 assert.deepEqual(walkingSettings(),{height:1.7,stepHeight:.3});assert.equal(DEFAULT_WALK_STEP_HEIGHT,.3);assert.equal(DEFAULT_WALK_HEIGHT,1.7);
 const project=blankProject(),scene=newScene('room','Room','room.rad');project.scenes=[scene];project.startScene=scene.id;project.navigation={baseSpeed:4,walkHeight:1.85,walkStepHeight:.25};
 const saved=ProjectSchema.parse(JSON.parse(JSON.stringify(project)));assert.deepEqual(walkingSettings(saved,saved.scenes[0]),{height:1.85,stepHeight:.25});assert.equal(saved.scenes[0].walkHeight,undefined);assert.equal(saved.scenes[0].walkStepHeight,undefined);
 scene.walkHeight=1.35;scene.walkStepHeight=.2;assert.deepEqual(walkingSettings(project,scene),{height:1.35,stepHeight:.2});project.navigation.walkHeight=2;project.navigation.walkStepHeight=.45;assert.deepEqual(walkingSettings(project,scene),{height:1.35,stepHeight:.2});
 delete scene.walkHeight;delete scene.walkStepHeight;assert.deepEqual(walkingSettings(project,scene),{height:2,stepHeight:.45});delete project.navigation;assert.deepEqual(walkingSettings(project,scene),{height:1.7,stepHeight:.3});
});

test('a stored step height is brought into the 0.1 to 0.5 m the walker uses',()=>{
 // Tours saved before the voxel walker hold 0 to 1 m, 0.5334 by default and 0 for "no steps".
 for(const [stored,used]of [[0,.1],[.05,.1],[.1,.1],[.25,.25],[.5,.5],[.5334,.5],[1,.5],[undefined,.3],[NaN,.3],['0.2',.3]])assert.equal(walkStepHeight(stored),used,String(stored));
 const project=blankProject(),scene=newScene('room','Room','room.rad');project.scenes=[scene];project.navigation={baseSpeed:2,walkStepHeight:.5334};
 assert.equal(walkingSettings(project,scene).stepHeight,.5,'an inherited old default');scene.walkStepHeight=0;assert.equal(walkingSettings(project,scene).stepHeight,.1,'a scene that had stepping disabled');
 assert.equal(ProjectSchema.safeParse(project).success,true,'old values still open');
});

test('walking default units are independent of scene size and validate before use',()=>{
 const project=blankProject(),scene=newScene('aerial','Overview','aerial.rad');project.scenes=[scene];project.startScene=scene.id;project.navigation={baseSpeed:2,walkHeight:1.8,walkStepHeight:.3};scene.transform.scale=50;scene.vrScale=10;
 assert.deepEqual(walkingSettings(project,scene),{height:1.8,stepHeight:.3});
 for(const [key,values]of [['walkHeight',[0,.99,2.41,Infinity,NaN,'1.7']],['walkStepHeight',[-1,1.1,Infinity,NaN,'0.5']]])for(const value of values){const invalid=structuredClone(project);invalid.navigation[key]=value;assert.equal(ProjectSchema.safeParse(invalid).success,false,key+' '+value);}
 project.navigation.walkStepHeight=0;assert.equal(ProjectSchema.safeParse(project).success,true);
});
