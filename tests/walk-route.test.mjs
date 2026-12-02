// The route a visitor walks after a click: what is still ahead, when a corner
// counts as turned, the ribbon, and the mark of a click that led nowhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene} from 'three';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';

const entry=new URL('../src/walk-route.ts',import.meta.url);
const source=(await readFile(entry,'utf8')).replace("'three'",JSON.stringify(new URL('../node_modules/three/build/three.module.js',import.meta.url).href)).replace("'../shared/walking-path.mjs'",JSON.stringify(new URL('../shared/walking-path.mjs',import.meta.url).href));
const compiled=await transform(source,{loader:'ts',format:'esm'}),{WalkRoute}=await import('data:text/javascript;base64,'+Buffer.from(compiled.code).toString('base64'));
const near=(actual,expected,tolerance,label)=>assert.ok(Math.abs(actual-expected)<=tolerance,`${label}: ${actual} should be within ${tolerance} of ${expected}`);
const corner=[{x:0,y:0,z:0},{x:4,y:0,z:0},{x:4,y:.25,z:3}];

test('a route is walked point by point, drawn as a ribbon, and ends at its destination',()=>{
 const overlay=new Scene(),route=new WalkRoute(overlay);
 assert.equal(route.active,false);assert.equal(route.direction({x:0,y:0,z:0}),null);
 route.follow(corner);
 assert.equal(route.active,true);assert.equal(route.points.length,2,'the start is not a point to reach');
 assert.equal(route.line.parent,overlay);assert.equal(route.line.name,'walking-path');assert.ok(route.line.geometry.getAttribute('position').count>20,'the ribbon runs the length of the route');
 near(route.remaining({x:0,y:0,z:0}),7,1e-9,'the whole length at the start');near(route.remaining({x:1,y:0,z:0}),6,1e-9,'less as it is walked');
 let toward=route.direction({x:1,y:0,z:0});near(toward.x,3,1e-9,'towards the corner');near(toward.z,0,1e-9,'z');assert.equal(toward.y,0,'on the ground plan');
 // within reach of the corner it is turned
 toward=route.direction({x:3.9,y:0,z:0});assert.equal(route.points.length,1);near(toward.z,3,1e-9,'now towards the destination');near(route.remaining({x:3.9,y:0,z:0}),Math.hypot(.1,3),1e-9,'what is left');
 // the destination has to be reached itself
 assert.ok(route.direction({x:4,y:.25,z:2.8}),'20 cm short is not there');assert.equal(route.active,true);
 assert.equal(route.direction({x:4,y:.25,z:2.9}),null,'within 15 cm is');assert.equal(route.active,false);assert.equal(route.line,undefined,'the ribbon goes with the route');assert.equal(overlay.children.length,0);
 // a path of one point is no route
 route.follow([{x:0,y:0,z:0}]);assert.equal(route.active,false);assert.equal(route.line,undefined);
});

test('a corner counts as turned once the walker is past it, however wide collision carried it',()=>{
 const route=new WalkRoute(new Scene());route.follow(corner);
 // half a metre to the side of the corner and level with it: never within 15 cm of the point
 let toward=route.direction({x:3.5,y:0,z:-.5});assert.equal(route.points.length,2,'before the corner it is still ahead');near(toward.x,.5,1e-9,'x');
 toward=route.direction({x:4.1,y:0,z:-.5});assert.equal(route.points.length,1,'past it along the leg, the next leg begins');near(toward.x,-.1,1e-9,'towards the destination: x');near(toward.z,3.5,1e-9,'z');
 // the destination is not skipped by overshooting it
 toward=route.direction({x:4,y:.25,z:3.6});assert.ok(toward,'beyond the destination the route turns back to it');near(toward.z,-.6,1e-9,'back');assert.equal(route.active,true);
});

test('looking around ends the view following for one walk, and steering cancels the route',()=>{
 const route=new WalkRoute(new Scene());
 route.look(40,0);assert.equal(route.followView,true,'looking with no route changes nothing');
 route.follow(corner);route.look(3,2);assert.equal(route.followView,true,'pointer jitter is not looking');
 route.look(9,5);assert.equal(route.followView,false,'a deliberate look takes the view over');
 route.cancel();assert.equal(route.active,false);assert.equal(route.followView,true,'the next walk follows again');
 route.follow(corner);assert.equal(route.followView,true);route.dispose();assert.equal(route.active,false);
});

test('a click with no route leaves a mark that fades on the frame clock',()=>{
 const overlay=new Scene(),route=new WalkRoute(overlay),mark=()=>overlay.getObjectByName('walking-refusal');
 route.refuse({x:2,y:.6,z:-1},1000);
 assert.ok(mark());near(mark().position.y,.64,1e-9,'just above the surface');assert.equal(mark().position.x,2);assert.equal(mark().material.depthTest,false,'drawn over the scene');
 route.update(1100);near(mark().material.opacity,.9,1e-9,'opaque at first');
 route.update(1700);assert.ok(mark().material.opacity<.45&&mark().material.opacity>0,'fading');
 route.update(1901);assert.equal(mark(),undefined,'gone after 0.9 s');
 // a second refusal replaces the first, and a route started meanwhile is untouched by it
 route.refuse({x:0,y:0,z:0},2000);route.refuse({x:1,y:0,z:0},2100);assert.equal(overlay.children.filter(child=>child.name==='walking-refusal').length,1);assert.equal(mark().position.x,1);
 route.follow(corner);assert.ok(mark(),'the mark runs its own time');route.update(3100);assert.equal(mark(),undefined);assert.equal(route.active,true);
 route.refuse({x:0,y:0,z:0},4000);route.dispose();assert.equal(overlay.children.length,0);
});
