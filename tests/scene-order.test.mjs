// moveScene (issue #42, specs/assets/plan.md T4): the scene list's drag, Alt+Up/Down and Move up/down.
import test from 'node:test';import assert from 'node:assert/strict';
import {blankProject,newScene,ProjectSchema} from '../shared/project.mjs';
import {moveScene,duplicateScene,deleteScene} from '../shared/authoring.mjs';

function tour(){
 const p=blankProject();
 p.scenes=['gate','market','gallery','ropewalk'].map(id=>newScene(id,id[0].toUpperCase()+id.slice(1),id+'.sog'));
 p.startScene='gate';
 p.scenes[2].hotspots.push({id:'to-gate',kind:'scene',target:'gate',label:'To the gate',position:[0,1,0]});
 return p;
}
const order=p=>p.scenes.map(s=>s.id);

test('moveScene puts the scene at the given place and keeps every record and the start scene',()=>{
 const p=tour(),before=structuredClone(p.scenes[2]);
 assert.equal(moveScene(p,'gallery',0),true);
 assert.deepEqual(order(p),['gallery','gate','market','ropewalk']);
 assert.deepEqual(p.scenes[0],before);
 assert.equal(p.startScene,'gate');
 assert.equal(moveScene(p,'gallery',3),true);
 assert.deepEqual(order(p),['gate','market','ropewalk','gallery']);
 assert.deepEqual(order(ProjectSchema.parse(JSON.parse(JSON.stringify(p)))),order(p),'the order is saved');
});

test('moveScene clamps to the list, and refuses an unknown scene or the same place',()=>{
 const p=tour();
 assert.equal(moveScene(p,'market',1),false);
 assert.equal(moveScene(p,'missing',0),false);
 assert.equal(moveScene(p,'market',Number.NaN),false);
 assert.deepEqual(order(p),['gate','market','gallery','ropewalk']);
 assert.equal(moveScene(p,'market',99),true);
 assert.deepEqual(order(p),['gate','gallery','ropewalk','market']);
 assert.equal(moveScene(p,'market',-5),true);
 assert.deepEqual(order(p),['market','gate','gallery','ropewalk']);
});

test('a duplicate moved after its original shares the scene files; deleting the start makes the first remaining scene the start',()=>{
 const p=tour();let n=0;
 duplicateScene(p,'market','market-2',()=>'id'+(++n));
 moveScene(p,'market-2',2);
 assert.deepEqual(order(p),['gate','market','market-2','gallery','ropewalk']);
 assert.equal(p.scenes[2].source,p.scenes[1].source);
 assert.equal(p.scenes[2].name,'Market copy');
 deleteScene(p,'gate');
 assert.equal(p.startScene,'market');
 assert.equal(p.scenes.find(s=>s.id==='gallery').hotspots.length,0,'the bubble leading to the deleted scene goes');
});
