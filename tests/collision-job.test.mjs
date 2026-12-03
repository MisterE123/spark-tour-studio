import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {newScene} from '../shared/project.mjs';

const entry=fileURLToPath(new URL('../src/collision-job.ts',import.meta.url));
const bundled=await build({entryPoints:[entry],bundle:true,write:false,platform:'node',format:'esm',define:{'import.meta.url':JSON.stringify(pathToFileURL(entry).href)},logLevel:'silent'});
let CollisionJob;try{({CollisionJob}=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].contents).toString('base64')));}catch(error){throw Error('Collision job test bundle could not load: '+String(error?.message||error).replace(/data:text[^\s]+/g,'[in-memory module]').slice(0,1000));}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function until(predicate,message='condition did not settle'){for(let i=0;i<100;i++){if(predicate())return;await tick();}assert.fail(message);}
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}
const stats={total:20,read:20,selected:10,voxelSize:.05,automatic:true,sceneType:'open',grid:[8,8,8],seed:[0,1.275,3],seedProvided:true,jsonBytes:900,binBytes:1200,seconds:{read:1,voxel:2,total:3},warnings:[]};
const files=()=>({json:new Uint8Array([1,2]),bin:new Uint8Array([3,4,5,6])});
const REF='colliders/generated/scene.voxel.json';

function fixture(t,{bridge={}}={}){
 const globals=new Map(['window','document','Worker'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)])),workers=[],calls={diagnostics:[],logs:[],save:[],complete:[],bounds:[],statuses:[]};
 class FakeWorker {
  constructor(url,options){this.url=url;this.options=options;this.messages=[];this.terminated=false;workers.push(this);}
  postMessage(message){this.messages.push(message);}
  terminate(){this.terminated=true;}
  emit(data){return this.onmessage?.({data});}
 }
 const scene=newScene('north','North','north/lod-meta.json');scene.collisionAuthoring={volumes:[{id:'area',type:'box',operation:'add',position:[0,0,0],rotation:[0,0,0],size:[8,4,8]}]};
 const other=newScene('south','South','south/lod-meta.json'),scenes=new Map([[scene.id,scene],[other.id,other]]),state={root:'D:/test-tour',selected:scene.id};
 const studio={
  async beginCollisionDiagnostics(summary){calls.diagnostics.push(summary);return {id:'diagnostics-1',path:'collision-logs/job.jsonl'};},
  async appendCollisionDiagnostics(id,event){calls.logs.push({id,...event});},
  async saveVoxelCollision(json,bin){calls.save.push({json,bin});return REF;},
  ...bridge
 };
 Object.defineProperty(globalThis,'window',{configurable:true,writable:true,value:{studio}});
 Object.defineProperty(globalThis,'document',{configurable:true,writable:true,value:{baseURI:'https://editor.test/app/editor.html'}});
 Object.defineProperty(globalThis,'Worker',{configurable:true,writable:true,value:FakeWorker});
 const job=new CollisionJob(),environment={context:id=>{const scene=scenes.get(id);return scene?{root:state.root,scene,navigation:state.navigation,hosting:{assetBaseUrl:'./',sceneUrls:{}},base:'https://editor.test/tour/'}:undefined;},complete:async(id,ref)=>{calls.complete.push({id,ref});scenes.get(id).collider=ref;},bounds:(id,bounds)=>calls.bounds.push({id,bounds}),status:text=>calls.statuses.push(text)};
 job.configure(environment);
 t.after(()=>{job.dispose();for(const [key,descriptor]of globals)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];});
 return {job,workers,studio,calls,scenes,state,environment};
}

test('one collision job retains progress across subscriptions and applies to its original scene',async t=>{
 const f=fixture(t);let oldNotifications=0,newNotifications=0;const off=f.job.subscribe(()=>oldNotifications++);
 f.job.start('north');await until(()=>f.workers.length===1);const before=f.job.getSnapshot(),oldCount=oldNotifications;off();const offNew=f.job.subscribe(()=>newNotifications++);
 f.state.selected='south';f.job.configure({...f.environment});f.job.start('south');
 assert.equal(f.workers.length,1);assert.equal(f.job.getSnapshot().sceneId,'north');
 f.workers[0].emit({type:'progress',phase:'Reading the collision area…',completed:3,total:10,workerOnly:'must not enter diagnostics'});
 assert.equal(f.job.getSnapshot().progress.completed,3);assert.equal(oldNotifications,oldCount);assert.ok(newNotifications>0);assert.notEqual(f.job.getSnapshot(),before,'published snapshots are immutable');
 assert.deepEqual(f.calls.logs.find(event=>event.type==='phase'),{id:'diagnostics-1',type:'phase',phase:'Reading the collision area…',completed:3,total:10},'actual worker progress becomes a clean diagnostic phase event');
 assert.ok(!f.calls.logs.some(event=>event.type==='progress'||Object.hasOwn(event,'workerOnly')),'worker message fields cannot override the diagnostic event type');
 const generated=files();f.workers[0].emit({type:'complete',stats,files:generated});await until(()=>!f.job.getSnapshot().working);offNew();
 assert.equal(f.calls.save.length,1);assert.equal(f.calls.save[0].json,generated.json);assert.equal(f.calls.save[0].bin,generated.bin);
 assert.deepEqual(f.calls.complete,[{id:'north',ref:REF}]);assert.equal(f.scenes.get('south').collider,'');
 assert.deepEqual(f.calls.logs.at(-1),{id:'diagnostics-1',type:'success',ref:REF,stats:{total:20,read:20,selected:10,voxelSize:.05,binBytes:1200,seconds:3}});
 assert.equal(f.calls.diagnostics[0].format,'voxel');assert.deepEqual(f.calls.diagnostics[0].options,{detail:'auto',sceneType:'open',opacityCutoff:.1});
});

test('the worker receives the scene, its area, the walking start in world coordinates and the walking capsule',async t=>{
 const f=fixture(t),scene=f.scenes.get('north');scene.walkHeight=1.5;scene.transform={position:[10,0,-4],rotation:[0,0,0],scale:2};
 f.job.start('north');await until(()=>f.workers.length===1);
 const {type,request}=f.workers[0].messages[0];assert.equal(type,'generate');
 assert.equal(request.url,'https://editor.test/tour/north/lod-meta.json');assert.deepEqual(request.transform,scene.transform);
 assert.deepEqual(request.capsule,{height:1.5,radius:.2});
 // The starting view is stored at [0,1.7,3] in scene coordinates: twice that plus the scene position in the world, lowered by a quarter of the capsule.
 assert.deepEqual(request.seed,[10,3.4-.375,2]);
 assert.deepEqual(request.authoring.options,{detail:'auto',sceneType:'open',opacityCutoff:.1});assert.equal(request.authoring.volumes.length,1);
 f.job.cancel();await until(()=>!f.job.getSnapshot().working);
});

test('a scene whose viewpoints lie outside the area leaves the starting point to the worker',async t=>{
 const f=fixture(t);f.scenes.get('north').viewpoints[0].position=[40,1.7,0];
 f.job.start('north');await until(()=>f.workers.length===1);assert.equal(f.workers[0].messages[0].request.seed,null);
 f.job.cancel();await until(()=>!f.job.getSnapshot().working);
});

test('the capsule inherits the project walking height without creating a scene override',async t=>{
 const f=fixture(t);f.state.navigation={baseSpeed:2,walkHeight:1.4};f.job.start('north');await until(()=>f.workers.length===1);
 assert.deepEqual(f.workers[0].messages[0].request.capsule,{height:1.4,radius:.2});assert.equal(f.scenes.get('north').walkHeight,undefined);
 f.job.cancel();await until(()=>!f.job.getSnapshot().working);
});

test('the result names voxel size, file size and time, and warns about a large file',async t=>{
 const f=fixture(t);f.job.start('north');await until(()=>f.workers.length===1);
 f.workers[0].emit({type:'complete',stats:{...stats,voxelSize:.1,automatic:false,selected:10700000,jsonBytes:1500,binBytes:27.6*1048576,seconds:{read:28,voxel:43,total:71},warnings:['The room is not closed.']},files:files()});await until(()=>!f.job.getSnapshot().working);
 const state=f.job.getSnapshot();assert.equal(state.result,'10 cm voxels · 27.6 MB · 71 s');assert.equal(state.seconds,71);
 assert.equal(state.warnings.length,2);assert.match(state.warnings[0],/27\.6 MB.*coarser detail or a smaller area/);assert.equal(state.warnings[1],'The room is not closed.');
 assert.equal(f.calls.statuses.at(-1),'Collision ready · '+state.result);
});

test('cancelling while diagnostics starts prevents worker creation',async t=>{
 const diagnostics=deferred();let begun=0;const f=fixture(t,{bridge:{beginCollisionDiagnostics(){begun++;return diagnostics.promise;}}});
 f.job.start('north');assert.equal(begun,1);f.job.cancel();await tick();assert.equal(f.job.getSnapshot().working,true);assert.equal(f.job.getSnapshot().cancelling,true);assert.equal(f.workers.length,0);
 diagnostics.resolve({id:'pending-log',path:'collision-logs/pending.jsonl'});await until(()=>!f.job.getSnapshot().working);
 assert.equal(f.workers.length,0);assert.equal(f.calls.save.length,0);assert.equal(f.calls.complete.length,0);assert.equal(f.calls.logs.at(-1).type,'cancelled');
});

test('cancelling a running job terminates its worker and saves nothing',async t=>{
 const f=fixture(t);f.job.start('north');await until(()=>f.workers.length===1);
 f.job.cancel();assert.equal(f.workers[0].terminated,true);await until(()=>!f.job.getSnapshot().working);
 f.workers[0].emit({type:'complete',stats,files:files()});await tick();
 assert.equal(f.calls.save.length,0);assert.equal(f.calls.complete.length,0);assert.equal(f.calls.logs.at(-1).type,'cancelled');assert.match(f.job.getSnapshot().result,/cancelled/);
 f.job.start('south','estimate');assert.equal(f.workers.length,2,'the next job starts once the cancelled one has settled');
});

for(const change of ['source','transform','authoring','walk-height','walk-start','deleted','project'])test(`a ${change} change to the original job target prevents stale application`,async t=>{
 const f=fixture(t);f.job.start('north');await until(()=>f.workers.length===1);
 if(change==='source')f.scenes.get('north').source='replacement/lod-meta.json';
 else if(change==='transform')f.scenes.get('north').transform.scale=2;
 else if(change==='authoring')f.scenes.get('north').collisionAuthoring.volumes[0].size[0]=10;
 else if(change==='walk-height')f.scenes.get('north').walkHeight=1.2;
 else if(change==='walk-start')f.scenes.get('north').viewpoints[0].position=[1,1.7,1];
 else if(change==='deleted')f.scenes.delete('north');
 else f.state.root='D:/different-tour';
 f.workers[0].emit({type:'complete',stats,files:files()});await until(()=>!f.job.getSnapshot().working);
 assert.equal(f.calls.save.length,0);assert.equal(f.calls.complete.length,0);assert.match(f.job.getSnapshot().result,/Scene changed during generation/);assert.equal(f.calls.logs.at(-1).type,'error');
});

test('a save that has started runs to its end and cannot be cancelled',async t=>{
 const saved=deferred();let saving=false;const f=fixture(t,{bridge:{saveVoxelCollision(){saving=true;return saved.promise;}}});
 f.job.start('north');await until(()=>f.workers.length===1);f.workers[0].emit({type:'complete',stats,files:files()});await until(()=>saving);
 assert.equal(f.job.getSnapshot().cancellable,false);f.job.cancel();assert.equal(f.job.getSnapshot().cancelling,false);
 f.job.start('south');assert.equal(f.workers.length,1,'a second job cannot start while the first saves');
 saved.resolve(REF);await until(()=>!f.job.getSnapshot().working);
 assert.deepEqual(f.calls.complete,[{id:'north',ref:REF}]);assert.equal(f.calls.logs.at(-1).type,'success');
});

test('a target changed during saving keeps the completed file separate from project annotations',async t=>{
 const saved=deferred();let saving=false;const f=fixture(t,{bridge:{saveVoxelCollision(){saving=true;return saved.promise;}}});
 f.job.start('north');await until(()=>f.workers.length===1);f.workers[0].emit({type:'complete',stats,files:files()});await until(()=>saving);
 f.scenes.get('north').source='new-source/lod-meta.json';assert.equal(f.job.getSnapshot().working,true);saved.resolve('colliders/old-source/scene.voxel.json');await until(()=>!f.job.getSnapshot().working);
 assert.equal(f.calls.complete.length,0);assert.equal(f.scenes.get('north').collider,'');assert.equal(f.calls.logs.at(-1).ref,'colliders/old-source/scene.voxel.json');assert.equal(f.calls.logs.at(-1).type,'error');
});

test('applying saved collision is not cancelled partway through a project change',async t=>{
 const applied=deferred(),f=fixture(t);let applying=false;f.job.configure({...f.environment,complete:async(id,ref)=>{applying=true;f.calls.complete.push({id,ref});await applied.promise;}});
 f.job.start('north');await until(()=>f.workers.length===1);f.workers[0].emit({type:'complete',stats,files:files()});await until(()=>applying);
 assert.equal(f.job.getSnapshot().cancellable,false);f.job.cancel();assert.equal(f.job.getSnapshot().cancelling,false);assert.equal(f.job.getSnapshot().working,true);
 applied.resolve();await until(()=>!f.job.getSnapshot().working);assert.equal(f.calls.logs.at(-1).type,'success');assert.equal(f.calls.complete.length,1);
});

test('a worker failure is reported with the diagnostic log and saves nothing',async t=>{
 const f=fixture(t);f.job.start('north');await until(()=>f.workers.length===1);
 f.workers[0].emit({type:'error',message:'The graphics card ran out of memory. Choose a coarser detail or a smaller area.'});await until(()=>!f.job.getSnapshot().working);
 assert.equal(f.workers[0].terminated,true);assert.equal(f.calls.save.length,0);assert.equal(f.calls.logs.at(-1).type,'error');
 assert.match(f.job.getSnapshot().result,/ran out of memory.*Diagnostic log: collision-logs\/job\.jsonl/);
});

test('bounds estimation survives inspector remount and selection changes',async t=>{
 const f=fixture(t);f.job.start('north','estimate');assert.equal(f.workers.length,1);assert.equal(f.workers[0].messages[0].type,'estimate');assert.equal(f.workers[0].messages[0].request.url,'https://editor.test/tour/north/lod-meta.json');
 const off=f.job.subscribe(()=>{});off();f.state.selected='south';
 const bounds={id:'scene-bounds',type:'box',operation:'add',position:[0,2,0],rotation:[0,0,0],size:[20,8,12]};f.workers[0].emit({type:'bounds',bounds});await until(()=>!f.job.getSnapshot().working);
 assert.deepEqual(f.calls.bounds,[{id:'north',bounds}]);assert.equal(f.calls.complete.length,0);assert.equal(f.calls.save.length,0);assert.match(f.job.getSnapshot().result,/A box now surrounds the scene/);
});

for(const overridden of [false,true])test(`project walking height changes ${overridden?'preserve explicit scene generation':'prevent stale inherited generation'}`,async t=>{
 const f=fixture(t);f.state.navigation={baseSpeed:2,walkHeight:1.5};if(overridden)f.scenes.get('north').walkHeight=1.8;
 f.job.start('north');await until(()=>f.workers.length===1);f.state.navigation={baseSpeed:8,walkHeight:2};f.workers[0].emit({type:'complete',stats,files:files()});await until(()=>!f.job.getSnapshot().working);
 assert.equal(f.calls.complete.length,overridden?1:0);if(!overridden)assert.match(f.job.getSnapshot().result,/Scene changed during generation/);
});
