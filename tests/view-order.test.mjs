import {rowInsertionIndex} from '../shared/editor-browser.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {blankProject,newScene,ProjectSchema} from '../shared/project.mjs';
import {duplicateViewpoint} from '../shared/authoring.mjs';
import {createdViews,orderedViews,placeView} from '../shared/view-order.mjs';
import {listedViewpoints} from '../shared/viewpoints.mjs';
import {tourDirectory} from '../shared/tour-directory.mjs';

const ids=list=>list.map(v=>v.id);
function fixture(){
 const scene=newScene('house','House','house.sog');
 for(const id of ['door','garden','roof'])scene.viewpoints.push({...scene.viewpoints[0],id,name:id,listed:id!=='door'});
 scene.walkStart='door';
 return scene;
}

test('an older tour shows its actual starting view first without editing the saved array',()=>{
 const scene=fixture();
 scene.entry='roof';
 const original=structuredClone(scene);
 assert.deepEqual(ids(orderedViews(scene)),['roof','start','door','garden']);
 assert.deepEqual(ids(listedViewpoints(scene)),['roof','start','garden']);
 assert.deepEqual(scene,original);
 placeView(scene,'garden',1);
 assert.deepEqual(ids(scene.viewpoints),['roof','garden','start','door']);
 assert.equal(scene.entry,'roof');
});

test('promoting a view survives a project round trip, keeping links, walking start and visitor visibility',()=>{
 const house=fixture(),porch=newScene('porch','Porch','porch.sog');
 porch.hotspots.push({id:'link',kind:'scene',target:'house',viewpoint:'door',position:[0,1,0],label:'Come inside'});
 placeView(house,'roof',0);
 const project={...blankProject(),scenes:[house,porch],startScene:'house'};
 const saved=ProjectSchema.parse(JSON.parse(JSON.stringify(project)));
 const [scene,source]=saved.scenes;
 assert.equal(scene.entry,'roof');assert.equal(scene.walkStart,'door');
 assert.equal(source.hotspots[0].viewpoint,'door');
 assert.deepEqual(ids(scene.viewpoints),['roof','start','door','garden']);
 const visitors=tourDirectory(saved).filter(item=>item.sceneId==='house'&&item.kind==='viewpoint');
 assert.deepEqual(ids(visitors),['roof','start','garden']);
 placeView(scene,'door',0);
 assert.equal(scene.entry,'door');assert.equal(scene.viewpoints[0].listed,false);
 assert.deepEqual(ids(listedViewpoints(scene)),['roof','start','garden']);
});

test('the start is pinned and dropping anywhere on its row requests promotion',()=>{
 const scene=fixture(),original=structuredClone(scene);
 for(const [id,index] of [['start',1],['unknown',0],['garden',-1],['garden',4]])placeView(scene,id,index);
 assert.deepEqual(scene,original);
 const others=[0,60,120].map(top=>({top,height:50}));
 assert.equal(rowInsertionIndex(others,5,3,true),0);
 assert.equal(rowInsertionIndex(others,48,3,true),0);
 assert.equal(rowInsertionIndex(others,48,3,false),1);
 assert.equal(rowInsertionIndex(others,145,1,true),3);
 assert.equal(rowInsertionIndex(others,130,1,true),2);
 assert.equal(rowInsertionIndex(others,85,3,true),1);
 assert.equal(rowInsertionIndex(others,100,3,true),2);
 placeView(scene,'door',3);
 assert.deepEqual(ids(scene.viewpoints),['start','garden','roof','door']);
});

test('manual changes keep Created order, even with later captures and duplicates',()=>{
 const scene=fixture();
 placeView(scene,'roof',1);
 duplicateViewpoint({scenes:[scene]},'house','door','copy');
 placeView(scene,'copy',0);
 scene.viewpoints.push({id:'capture'});
 placeView(scene,'capture',1);
 assert.deepEqual(ids(createdViews(scene)),['start','door','garden','roof','copy','capture']);
 assert.deepEqual(ids(scene.viewpoints),['copy','capture','start','roof','door','garden']);
});
