import assert from 'node:assert/strict';
import {mkdir, mkdtemp, rm} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import test from 'node:test';
import {build} from 'esbuild';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import * as THREE from 'three';
import {voxelScene} from './voxel-fixture.mjs';

const root=path.resolve('test-output');
await mkdir(root,{recursive:true});
const output=await mkdtemp(path.join(root,'radix-bubble-occlusion-unit-'));
test.after(()=>rm(output,{recursive:true,force:true}));
const outfile=path.join(output,'bubble.mjs');
await build({stdin:{resolveDir:process.cwd(),contents:`
 export {TourRuntime} from './src/runtime.ts';
 export {ProjectBubbleSettings,SceneBubbleSettingsEditor} from './src/bubble-settings.tsx';
`},outfile,bundle:true,platform:'node',format:'esm',packages:'external',logLevel:'silent'});
const bitmap=Object.getOwnPropertyDescriptor(globalThis,'ImageBitmap');
Object.defineProperty(globalThis,'ImageBitmap',{configurable:true,value:class ImageBitmap{}});
let loaded;
try{loaded=await import(pathToFileURL(outfile).href);}
finally{if(bitmap)Object.defineProperty(globalThis,'ImageBitmap',bitmap);else delete globalThis.ImageBitmap;}
const {TourRuntime,ProjectBubbleSettings,SceneBubbleSettingsEditor}=loaded;

test('bubble settings describe when collision geometry can hide bubbles',()=>{
 const project={bubbles:{occlusion:true}};
 const render=scene=>renderToStaticMarkup(React.createElement(SceneBubbleSettingsEditor,{project,scene,onChange(){}}));
 const tour=renderToStaticMarkup(React.createElement(ProjectBubbleSettings,{project,change(){}}));
 assert.match(tour,/Hide bubbles behind collision geometry/);
 assert.match(tour,/Applies in every mode, Viewpoints included/);
 assert.match(render({modes:['jumps'],collider:'wall.glb'}),/Applies in every mode, Viewpoints included/,'a Viewpoints-only scene with collision hides bubbles too');
 assert.doesNotMatch(render({modes:['jumps'],collider:'wall.glb'}),/Viewpoints only/);
 assert.match(render({modes:['jumps','fly'],collider:''}),/This scene has no collision geometry/);
 assert.match(render({modes:['explore','fly'],collider:'wall.glb'}),/Applies in every mode, Viewpoints included/);
});

test('bubble visibility uses the scene\'s voxel collision in every mode, Viewpoints included',()=>{
 // A wall 10 cm thick across z = -5, between the eye at the origin and a bubble at z = -10.
 const collision=voxelScene({size:[4,4,12],origin:[-2,-2,-11]}).box(-2,-2,-5.1,2,2,-5).build();
 const originalRay=collision.queryRay.bind(collision);
 let collisionRays=0,splatRays=0;
 collision.queryRay=(...args)=>{collisionRays++;return originalRay(...args);};
 const bubbles=new THREE.Group(),bubble=new THREE.Mesh(new THREE.CircleGeometry(.2),new THREE.MeshBasicMaterial()),eye=new THREE.Vector3();
 bubble.position.z=-10;bubbles.add(bubble);
 const runtime=Object.assign(Object.create(TourRuntime.prototype),{
  bubbles,camera:new THREE.PerspectiveCamera(),voxels:collision,bubbleOcclusion:new WeakMap(),occlusionCursor:0,
  project:{bubbles:{occlusion:true}},active:{collider:'colliders/a/scene.voxel.json'},mesh:{raycast(){splatRays++;}}
 });
 runtime.mode='jumps';
 const visibility=()=>runtime.updateBubbleVisibility(bubble,eye).appearance;
 const probe=time=>runtime.updateBubbleOcclusion(eye,time);
 try{
  probe(200);
  assert.equal(visibility().interactive,true,'one blocked check does not hide the bubble');
  probe(400);
  assert.equal(visibility().interactive,false,'Viewpoints: the wall hides the bubble after two checks');
  assert.equal(bubble.visible,false);
  assert.equal(collisionRays,8,'the voxel wall blocks center and rim rays twice');
  probe(410);
  assert.equal(collisionRays,8,'stationary results stay cached between checks');
  runtime.mode='fly';probe(450);
  assert.equal(visibility().interactive,false,'Free fly agrees with Viewpoints');
  assert.equal(collisionRays,8,'and the evidence carries over with the same eye');
  runtime.editing=true;runtime.selected=bubble;
  assert.equal(visibility().interactive,true,'the selected authoring bubble stays visible');
  runtime.editing=false;runtime.selected=undefined;

  runtime.mode='jumps';probe(460);
  assert.equal(visibility().interactive,false,'switching to Viewpoints keeps the bubble hidden');
  runtime.mode='explore';probe(470);
  assert.equal(visibility().interactive,false,'Walk agrees');
  assert.equal(collisionRays,8,'no probes are repeated by a mode change');
  runtime.mode='jumps';

  // Collision that is loading, stale, failed or absent is not in use: `voxels` is unset.
  runtime.voxels=undefined;probe(1600);
  assert.equal(visibility().interactive,true,'a scene whose collision is not in use cannot hide a bubble');
  assert.equal(collisionRays,8,'nothing is probed without collision in use');
  // Collision coming into use again starts from fresh evidence, as the runtime clears it then.
  runtime.voxels=collision;runtime.clearBubbleOcclusion();probe(1800);
  assert.equal(visibility().interactive,true);probe(2000);assert.equal(visibility().interactive,false,'and hides it again after two checks');
  // An open doorway in the wall lets the bubble show.
  const open=voxelScene({size:[4,4,12],origin:[-2,-2,-11]}).box(-2,-2,-5.1,2,2,-5).carve(-.8,-.8,-5.1,.8,.8,-5).build();
  runtime.voxels=open;runtime.clearBubbleOcclusion();probe(2200);probe(2400);
  assert.equal(visibility().interactive,true,'seen through a doorway');
  assert.equal(splatRays,0,'sampled splats are never used for occlusion');
 }finally{
  bubble.geometry.dispose();bubble.material.dispose();
 }
});
