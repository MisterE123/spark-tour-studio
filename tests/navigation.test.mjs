import test from 'node:test';import assert from 'node:assert/strict';
import {stick,xrMotion,xrPinchTurn} from '../shared/xr-controls.mjs';
import {blankProject,newScene,validateProject} from '../shared/project.mjs';
import {deleteScene,deleteViewpoint} from '../shared/authoring.mjs';
import {markerModes,returnView} from '../src/tour-navigation.ts';

test('unlisted destinations retain movement and defer fixed look until movement is exhausted',()=>{
 const modes=['jumps','fly','explore'];
 assert.deepEqual(markerModes(modes,'jumps','jumps'),['explore','fly','jumps']);
 assert.deepEqual(markerModes(modes,'fly','jumps'),['fly','explore','jumps']);
 assert.deepEqual(markerModes(modes,'explore','jumps'),['explore','fly','jumps']);
 assert.deepEqual(markerModes(modes,'jumps','fly'),['fly','explore','jumps']);
 assert.deepEqual(markerModes(['fly','jumps'],'explore'),['fly','jumps']);
 assert.deepEqual(markerModes(['explore'],'fly'),['explore']);
 assert.deepEqual(markerModes(['jumps'],'jumps'),['jumps']);
});

test('returning to Viewpoints skips unlisted remembered and starting positions',()=>{
 const scene=newScene('s','Scene','main.sog');
 const first=scene.viewpoints[0],second={...first,id:'second'},door={...first,id:'door',listed:false};
 scene.viewpoints=[door,first,second];scene.entry=second.id;
 assert.equal(returnView(scene,door.id),second);
 assert.equal(returnView(scene,first.id),first);
 scene.entry=door.id;
 assert.equal(returnView(scene),first);
 scene.viewpoints=[door];
 assert.equal(returnView(scene,door.id),undefined);
});

test('Quest axes map to drone lift, turn and translation',()=>{assert.deepEqual(stick([0,0,0,.1]),[0,0]);const left={handedness:'left',gamepad:{axes:[0,0,1,-1]}},right={handedness:'right',gamepad:{axes:[0,0,-1,1]}};assert.deepEqual(xrMotion([left,right],'fly'),{turn:-1,lift:-1,strafe:1,forward:-1});assert.deepEqual(xrMotion([left,right],'fly',true),{turn:1,lift:1,strafe:-1,forward:1});assert.deepEqual(xrMotion([left,right],'jumps'),{turn:-1,lift:0,strafe:1,forward:-1});});
test('deleting scenes and viewpoints repairs inbound navigation',()=>{const p=blankProject();p.scenes=[newScene('a','A','a.rad'),newScene('b','B','b.rad')];p.startScene='a';const a=p.scenes[0],b=p.scenes[1],first=a.entry;a.viewpoints.push({...a.viewpoints[0],id:'second'});b.hotspots.push({id:'link',label:'A',position:[0,0,0],kind:'scene',target:'a',viewpoint:first});deleteViewpoint(p,'a',first);assert.equal(a.entry,'second');assert.equal(b.hotspots[0].viewpoint,undefined);assert.deepEqual(validateProject(p),[]);deleteScene(p,'a');assert.equal(p.startScene,'b');assert.deepEqual(b.hotspots,[]);assert.deepEqual(validateProject(p),[]);});

test('left pinch drag uses a threshold, fixed snap angle and signed smooth motion',()=>{assert.deepEqual(xrPinchTurn(.08,true),{angle:0,consumed:0});assert.deepEqual(xrPinchTurn(.12,true),{angle:Math.PI/6,consumed:.10});assert.deepEqual(xrPinchTurn(-.12,true),{angle:-Math.PI/6,consumed:-.10});assert.equal(xrPinchTurn(.02,false).angle,.02*Math.PI/.60);assert.equal(xrPinchTurn(-.02,false).angle,-.02*Math.PI/.60);assert.equal(xrPinchTurn(.001,false).angle,0);});
