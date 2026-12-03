import test from 'node:test';
import assert from 'node:assert/strict';
import {newScene} from '../shared/project.mjs';
import {selectionVolumes,viewpointSeed,voxelCapsule,voxelStudioBlock,LARGE_VOXEL_FILE_BYTES} from '../shared/voxel-generation.mjs';
import {collisionStatus} from '../shared/collision-status.mjs';
import {OLD_COLLISION_MESSAGE,STALE_COLLISION_MESSAGE} from '../shared/voxel-collision-load.mjs';

const box=(id,position,size)=>({id,type:'box',operation:'add',position,rotation:[0,0,0],size});
// A scene with Walk, Free fly and Viewpoints, and a start inside its area.
const sceneOf=(change=()=>{})=>{
 const scene=newScene('one','Courtyard','one/lod-meta.json');
 scene.modes=['jumps','fly','explore'];
 scene.viewpoints=[{id:'start',name:'Gate',position:[0,1.7,3],rotation:[0,0,0]},{id:'far',name:'Far hill',position:[60,1.7,0],rotation:[0,0,0]}];
 scene.walkStart='start';scene.entry='start';
 scene.collisionAuthoring={scope:'selected',volumes:[box('a',[0,1,0],[8,4,8])],options:{detail:'auto',sceneType:'open',opacityCutoff:.1}};
 change(scene);return scene;
};
const infoOf=(scene,{bin=686000,size=.05,detail}={})=>{
 const volumes=selectionVolumes(scene.collisionAuthoring),capsule=voxelCapsule({},scene);
 const seed=viewpointSeed(scene,volumes,capsule)?.seed||[0,0,0];
 const options={...scene.collisionAuthoring.options};if(detail)options.detail=detail;
 return {voxelSize:size,bytes:{json:1400,bin},studio:voxelStudioBlock({transform:scene.transform,scope:'selected',volumes,options,seed,capsule})};
};
const status=(scene,input={})=>collisionStatus({scene,collisionState:'none',...input});
const ready=scene=>({collisionState:'ready',collisionInfo:infoOf(scene)});

test('the status box, one sentence pair per state',()=>{
 const scene=sceneOf();
 const expectStatus=(input,state,title,text)=>assert.deepEqual((({state,title,text})=>({state,title,text}))(status(scene,input)),{state,title,text});
 expectStatus({},'none','No collision yet','Mark where visitors may go, then generate.');
 expectStatus({collisionState:'loading'},'loading','Loading collision…','');
 expectStatus({job:{working:true,sceneId:'one',sceneName:'Courtyard'}},'running','Generating collision…','You can keep working in other scenes.');
 expectStatus({job:{working:true,sceneId:'two',sceneName:'Library'}},'running-other','Generating collision for Library','');
 const fixed=sceneOf(s=>{s.collisionAuthoring.options.detail=.05;});assert.deepEqual(status(fixed,{collisionState:'ready',collisionInfo:infoOf(fixed)}).text,'5 cm voxels · 671 kB');
 expectStatus({collisionState:'ready',collisionInfo:infoOf(scene,{detail:'auto'})},'ready','Collision is ready','5 cm voxels (automatic) · 671 kB');
 expectStatus({collisionState:'ready',collisionInfo:infoOf(scene,{detail:'auto'}),job:{working:false,sceneId:'one',seconds:26}},'ready','Collision is ready','5 cm voxels (automatic) · 671 kB · 26 s');
 expectStatus({collisionState:'ready',collisionInfo:infoOf(scene,{detail:'auto'}),job:{working:false,sceneId:'two',seconds:26}},'ready','Collision is ready','5 cm voxels (automatic) · 671 kB');
 expectStatus({collisionState:'stale',collisionMessage:STALE_COLLISION_MESSAGE},'stale','Collision is not in use',STALE_COLLISION_MESSAGE);
 expectStatus({collisionState:'none',collisionMessage:OLD_COLLISION_MESSAGE},'old','Collision is not in use',OLD_COLLISION_MESSAGE);
 expectStatus({collisionState:'failed',collisionMessage:'Collision request failed (404)'},'failed','Collision could not be loaded','Collision request failed (404)');
});

test('an area or a setting changed since generating says so, and what visitors get meanwhile',()=>{
 const made=sceneOf(),info=infoOf(made);
 const earlier='Visitors get the earlier collision (5 cm voxels · 671 kB) until you generate again.';
 const moved=sceneOf(s=>{s.collisionAuthoring.volumes[0].position[0]+=1;});
 const area=status(moved,{collisionState:'ready',collisionInfo:info});
 assert.deepEqual([area.state,area.title,area.text],['changed','The area changed since collision was generated',earlier]);
 const settings=sceneOf(s=>{s.collisionAuthoring.options.opacityCutoff=.3;});
 const other=status(settings,{collisionState:'ready',collisionInfo:info});
 assert.deepEqual([other.state,other.title,other.text],['changed-settings','The settings changed since collision was generated',earlier]);
});

const ids=result=>result.warnings.map(warning=>warning.id);
const WALK='Walk is on for visitors, but they cannot walk until collision is generated. Generate it below, or turn Walk off in Scene → Navigation & starts.';

test('Walk on without collision in use warns, and again when the collision is stale, old or failed',()=>{
 const scene=sceneOf();
 assert.deepEqual(status(scene).warnings,[{id:'walk-needs-collision',text:WALK,link:'scene'}]);
 const again=WALK.replace('generated.','generated again.');
 for(const input of [{collisionState:'stale',collisionMessage:STALE_COLLISION_MESSAGE},{collisionState:'none',collisionMessage:OLD_COLLISION_MESSAGE},{collisionState:'failed',collisionMessage:'It broke'}]){
  assert.deepEqual(status(scene,input).warnings,[{id:'walk-needs-collision',text:again,link:'scene'}],input.collisionState+' '+input.collisionMessage);
 }
});

test('Walk on with the walking start outside the area warns, naming the view',()=>{
 const scene=sceneOf(s=>{s.walkStart='far';s.entry='far';});
 const result=status(scene,ready(scene));
 assert.deepEqual(ids(result),['walking-start-outside']);
 assert.match(result.warnings[0].text,/Far hill/);assert.equal(result.warnings[0].link,'scene');
});

test('Walk on, in use and inside, but nowhere to stand, warns; standing room does not',()=>{
 const scene=sceneOf();
 assert.deepEqual(ids(status(scene,{...ready(scene),canStand:false})),['nowhere-to-stand']);
 assert.equal(status(scene,{...ready(scene),canStand:false}).warnings[0].link,'scene');
 assert.deepEqual(ids(status(scene,{...ready(scene),canStand:true})),[]);
 assert.deepEqual(ids(status(scene,ready(scene))),[],'not known: not warned');
});

test('an area where no view is inside warns when Walk or Free fly is on',()=>{
 const none=sceneOf(s=>{s.viewpoints.forEach(view=>{view.position=[60,1.7,0];});});
 assert.ok(ids(status(none,ready(none))).includes('no-view-inside'));
 const flyOnly=sceneOf(s=>{s.modes=['jumps','fly'];s.viewpoints.forEach(view=>{view.position=[60,1.7,0];});});
 assert.deepEqual(ids(status(flyOnly)),['no-view-inside']);
 const neither=sceneOf(s=>{s.modes=['jumps'];s.viewpoints.forEach(view=>{view.position=[60,1.7,0];});});
 assert.deepEqual(ids(status(neither)),[]);
});

test('warnings the generator raised, and the large collision file, come through',()=>{
 const scene=sceneOf(s=>{s.modes=['jumps','fly'];});
 const job={working:false,sceneId:'one',warnings:['Something the generator noticed.']};
 assert.deepEqual(status(scene,{job}).warnings,[{id:'generator-0',text:'Something the generator noticed.'}]);
 const large=status(scene,{collisionState:'ready',collisionInfo:infoOf(scene,{bin:LARGE_VOXEL_FILE_BYTES+1})});
 assert.equal(large.warnings.length,1);assert.match(large.warnings[0].text,/^The collision file is 8\.0 MB, which visitors download whole\./);
 // the same warning from the job and from the file is told once
 const both=status(scene,{job:{...job,warnings:[large.warnings[0].text]},collisionState:'ready',collisionInfo:infoOf(scene,{bin:LARGE_VOXEL_FILE_BYTES+1})});
 assert.equal(both.warnings.length,1);
});

test('what is not warned about',()=>{
 // collision with Walk off
 const walkOff=sceneOf(s=>{s.modes=['jumps','fly'];});
 assert.deepEqual(status(walkOff,{...ready(walkOff),canStand:false}).warnings,[]);
 // none with Walk off
 assert.deepEqual(status(walkOff).warnings,[]);
 // an outside start with Walk off
 const outside=sceneOf(s=>{s.modes=['jumps','fly'];s.walkStart='far';});
 assert.deepEqual(status(outside,ready(outside)).warnings,[]);
});
