import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import * as THREE from 'three';
import {radixRenderSettings} from '../shared/radix-performance.mjs';

const outputRoot=path.resolve('test-output');await fs.mkdir(outputRoot,{recursive:true});
const output=await fs.mkdtemp(path.join(outputRoot,'radix-selection-floor-unit-'));
// Expose the private asset class only in this isolated Node bundle. Metadata,
// settings and attachment methods are production code; there is no GPU/browser.
await build({entryPoints:['src/rendering/radix/index.ts'],outfile:path.join(output,'backend.mjs'),bundle:true,platform:'node',format:'esm',packages:'external',logLevel:'silent',plugins:[{name:'observe-asset',setup(builder){builder.onLoad({filter:/[\\/]rendering[\\/]radix[\\/]index\.ts$/},async({path:source})=>({contents:(await fs.readFile(source,'utf8'))+'\nexport {RadixAsset,DEFAULTS,SogLodStream};\nexport {parseLod,selectLevels,defaultLodSettings} from "./sog/lod";\nexport {StereoCoverage} from "./sog/stereo-coverage";\n',loader:'ts',resolveDir:path.dirname(source)}));}}]});
// The adapter makes a tiny default texture at module evaluation. Node has no
// ImageBitmap constructor; no browser image decode is performed by this test.
const imageBitmap=Object.getOwnPropertyDescriptor(globalThis,'ImageBitmap');Object.defineProperty(globalThis,'ImageBitmap',{configurable:true,value:class ImageBitmap{}});
let loaded;try{loaded=await import(pathToFileURL(path.join(output,'backend.mjs')).href);}finally{if(imageBitmap)Object.defineProperty(globalThis,'ImageBitmap',imageBitmap);else delete globalThis.ImageBitmap;}
const {RadixBackend,RadixAsset,DEFAULTS,SogLodStream,StereoCoverage,parseLod,selectLevels,defaultLodSettings}=loaded;
const originalLoad=RadixAsset.prototype.load;RadixAsset.prototype.load=()=>{};
test.after(async()=>{RadixAsset.prototype.load=originalLoad;assert.equal(path.dirname(output),outputRoot);await fs.rm(output,{recursive:true,force:true});});

function tree(rows,{environment}={}){
 const filenames=[],children=rows.map((counts,leaf)=>({bound:{min:[leaf*2,0,0],max:[leaf*2+1,1,1]},lods:Object.fromEntries(counts.flatMap((count,level)=>{if(count===null)return[];const file=filenames.push('level-'+level+'-leaf-'+leaf+'/meta.json')-1;return[[level,{file,offset:0,count}]];}))}));
 return parseLod({lodLevels:rows[0].length,filenames,environment,tree:{bound:{min:[0,0,0],max:[rows.length*2,1,1]},children}},'https://fixture.invalid/lod-meta.json');
}
function fixture(){
 // Keep the real hierarchy and renderer lifecycle with no device or GPU work.
 const renderer={backend:{isWebGPUBackend:true,parameters:{},device:{limits:{},features:new Set()}},hasFeature:()=>false,xr:{isPresenting:false},initTexture(){},setPixelRatio(){},setAnimationLoop(){},dispose(){},domElement:{remove(){}}};
 const density=Object.getOwnPropertyDescriptor(globalThis,'devicePixelRatio');
 Object.defineProperty(globalThis,'devicePixelRatio',{configurable:true,value:1});
 let backend;
 try{backend=new RadixBackend(renderer);}
 finally{if(density)Object.defineProperty(globalThis,'devicePixelRatio',density);else delete globalThis.devicePixelRatio;}
 const scene=new THREE.Scene(),{node}=backend;
 scene.add(node);
 const create=(lodTree,patch={})=>{
  const asset=backend.createAsset('https://fixture.invalid/asset/lod-meta.json');
  if(lodTree)asset.stream={tree:lodTree,stats:{},setDegree(){},invalidate(){},dispose(){}};
  // Exercise real asset settings/floor computation, with network/stream upload
  // disabled so neither test construction nor traversal can allocate GPU work.
  asset.applySettings({...DEFAULTS,...patch});asset.update=()=>{};scene.add(asset);return asset;
 };
 return {backend,scene,node,create,update:()=>backend.update(new THREE.PerspectiveCamera()),close:()=>backend.dispose()};
}
function selectorFloor(lodTree,rangeMin,rangeMax){const desired=new Int8Array(lodTree.leaves),distances=new Float32Array(lodTree.leaves);return selectLevels(lodTree,{x:0,y:0,z:0},{x:0,y:0,z:-1},{...defaultLodSettings(true),rangeMin,rangeMax,splatBudget:1},desired,distances);}

test('the standalone backend uses the shared renderer defaults and the low-level pager keeps its CPU budget',()=>{
 assert.deepEqual(DEFAULTS,radixRenderSettings({}));
 assert.deepEqual(DEFAULTS.coverage,{mode:'whole-scene'});
 assert.equal(DEFAULTS.viewPriority,false);
 assert.equal(DEFAULTS.selectedSplatBudget,4_000_000);
 assert.equal(defaultLodSettings(true).splatBudget,2_000_000);
});

test('both asymmetric eye frusta must lie ahead of the shared head to omit rear coverage',()=>{
 const {backend,close}=fixture();
 const left=new THREE.PerspectiveCamera(90,1,.1,100),right=left.clone();
 left.position.x=-.032;right.position.x=.032;
 const view=new THREE.ArrayCamera([left,right]);
 const session={frameRate:72};
 backend.renderer.xr={isPresenting:true,getSession:()=>session,getCamera:()=>view};
 backend.settings.coverage={mode:'guarded-view'};
 const metadata=tree([[18,10],[18,10]]);
 metadata.bounds.set([-.5,-.5,-2,.5,.5,-1, -4.1,-.1,1.6,-4,.1,1.7]);
 const settings={...defaultLodSettings(false),splatBudget:20,viewPriority:true,coverage:{mode:'guarded-view'}};
 function levels(){
  left.updateMatrixWorld();right.updateMatrixWorld();backend.update(view);
  const chosen=new Int8Array(2);
  selectLevels(metadata,{x:0,y:0,z:0},{x:0,y:0,z:-1},settings,chosen,new Float32Array(2),1,backend.rearCoverageMargin);
  return [...chosen];
 }
 try{
  right.rotation.y=THREE.MathUtils.degToRad(35);
  assert.deepEqual(levels(),[0,-1],'ordinary canted eyes within the shared hemisphere still benefit');
  right.projectionMatrix.makePerspective(-.6,.1,.1,-.1,.1,100);
  right.projectionMatrixInverse.copy(right.projectionMatrix).invert();
  assert.deepEqual(levels(),[1,1],'an asymmetric corner past the head plane restores rear coverage');
  const rearPoint=new THREE.Vector3(-4.05,0,1.65).project(right);
  assert.ok([rearPoint.x,rearPoint.y,rearPoint.z].every(n=>Math.abs(n)<1),'the retained rear range is actually inside the right eye');
  right.updateProjectionMatrix();
  assert.deepEqual(levels(),[0,-1],'the ordinary policy resumes when both frusta fit');
 }finally{close();}
});

test('stereo omissions preserve base-file priorities and rank a newly visible region',()=>{
 const metadata=tree([[50,10],[50,10]]);
 metadata.bounds.set([-.2,-.2,-2,.2,.2,-1, -.2,-.2,3,.2,.2,4]);
 const settings={...defaultLodSettings(false),splatBudget:1,viewPriority:true,coverage:{mode:'guarded-view'}};
 const left=new THREE.PerspectiveCamera(60,1,.1,100),right=left.clone();
 left.position.x=-.032;right.position.x=.032;
 const matrixWorld=new THREE.Matrix4(),eye=new THREE.Vector3(),stereo=new StereoCoverage();
 const stream=new SogLodStream({renderer:{},tree:metadata,camera:left,matrixWorld,settings,degree:0});
 const bases=[...stream.base];
 const select=yaw=>{
  left.rotation.y=right.rotation.y=yaw;
  left.updateMatrixWorld();right.updateMatrixWorld();
  stereo.update([left,right],matrixWorld);
  const forward=left.getWorldDirection(new THREE.Vector3());
  return selectLevels(metadata,eye,forward,settings,stream.desired,stream.distance,1,.1,undefined,stereo,stream.stats);
 };
 try{
  assert.equal(select(0),10);
  assert.deepEqual([...stream.desired],[1,-1]);
  assert.equal(stream.stats.guardedCoverageSplats,10);
  assert.equal(stream.distance[1],6,'omitted region keeps the ordinary distance without a focus rank');
  assert.deepEqual([...stream.priorities().keys()],bases);
  assert.deepEqual([...stream.priorities().values()],[[3,1,-1],[3,1,-1]]);
  assert.equal(select(Math.PI),10);
  assert.deepEqual([...stream.desired],[-1,1]);
  assert.ok(stream.distance[1]<3,'the newly visible region receives the foreground focus rank');
  assert.deepEqual([...stream.priorities().values()],[[3,1,-1],[3,1,-1]]);
 }finally{stream.dispose();}
});

test('guarded coverage keeps the head-plane fallback and the unbounded margin safeguard',()=>{
 const metadata=tree([[50,10],[50,10]]);
 metadata.bounds.set([-.2,-.2,3,.2,.2,4, -.2,-.2,5,.2,.2,6]);
 const settings={...defaultLodSettings(false),splatBudget:20,budgetMode:'target',viewPriority:true,coverage:{mode:'guarded-view'}};
 const left=new THREE.PerspectiveCamera(60,1,.1,100),right=left.clone();
 left.position.x=-.032;right.position.x=.032;
 left.updateMatrixWorld();right.updateMatrixWorld();
 const matrix=new THREE.Matrix4(),stereo=new StereoCoverage(),chosen=new Int8Array(2),distances=new Float32Array(2),stats={};
 const select=margin=>selectLevels(metadata,new THREE.Vector3(),new THREE.Vector3(0,0,-1),settings,chosen,distances,1,margin,undefined,stereo,stats);
 stereo.update([left,right],matrix);
 assert.equal(select(.1),0,'two valid eye frusta can omit the complete asset');
 assert.deepEqual([...chosen],[-1,-1]);
 assert.equal(stats.guardedCoverageSplats,0);
 assert.equal(select(Infinity),20);
 assert.deepEqual([...chosen],[1,1]);
 assert.equal(stats.guardedCoverageSplats,undefined);
 const unboundedDistances=distances.slice();
 stereo.update([left],matrix);
 assert.equal(select(.1),20,'head-plane uncertainty keeps the complete asset drawable');
 assert.deepEqual([...chosen],[1,1]);
 assert.deepEqual(distances,unboundedDistances);
 assert.equal(stats.guardedCoverageSplats,undefined);
});

test('Whole-scene coarse count matches full-coverage selection and excludes fixed environment',()=>{
 const f=fixture(),metadata=tree([[100,40,10],[200,80,20]],{environment:'fixed-environment/meta.json'}),asset=f.create(metadata);
 try{
  assert.equal(asset.stats.coarseCoverageSplats,30);assert.equal(asset.stats.coarseCoverageSplats,selectorFloor(metadata,0,7));
  assert.equal(asset.stats.selectionFloor,30,'the existing diagnostics alias exposes the same whole-scene reference');
  asset.applySettings({...DEFAULTS,lodRangeMax:1});assert.equal(asset.stats.coarseCoverageSplats,120);assert.equal(asset.stats.coarseCoverageSplats,selectorFloor(metadata,0,1));
  asset.applySettings({...DEFAULTS,lodRangeMin:0,lodRangeMax:0});assert.equal(asset.stats.coarseCoverageSplats,300);assert.equal(asset.stats.coarseCoverageSplats,selectorFloor(metadata,0,0));
  asset.applySettings({...DEFAULTS,lodRangeMin:20,lodRangeMax:31});assert.equal(asset.stats.coarseCoverageSplats,30);assert.equal(asset.stats.coarseCoverageSplats,selectorFloor(metadata,20,31));
 }finally{f.close();}
});

test('sparse levels use the selector fallback rather than the last level total',()=>{
 const f=fixture(),metadata=tree([[100,null,10],[null,50,null]]),asset=f.create(metadata);
 try{
  assert.equal(metadata.levelTotals[2],10);assert.equal(asset.stats.coarseCoverageSplats,60);
  for(const[min,max,expected]of[[0,1,60],[0,0,150],[2,0,150],[2,2,60]]){
   asset.applySettings({...DEFAULTS,lodRangeMin:min,lodRangeMax:max});assert.equal(asset.stats.coarseCoverageSplats,expected);assert.equal(asset.stats.coarseCoverageSplats,selectorFloor(metadata,min,max));
  }
 }finally{f.close();}
});

test('backend uses the smallest attached visible LoD floor and skips fixed or detached assets',()=>{
 const f=fixture(),small=f.create(tree([[100,40,10],[200,80,20]])),large=f.create(tree([[100,null,10],[null,50,null]])),fixed=f.create();
 try{
  assert.equal(fixed.stats.coarseCoverageSplats,undefined);f.update();assert.equal(f.backend.stats.coarseCoverageSplats,30,'minimum per-asset floor, never sum or maximum');
  small.removeFromParent();f.update();assert.equal(f.backend.stats.coarseCoverageSplats,60);
  f.scene.add(small);small.visible=false;f.update();assert.equal(f.backend.stats.coarseCoverageSplats,60);
  const hidden=new THREE.Group();hidden.visible=false;f.scene.add(hidden);hidden.add(large);f.update();assert.equal(f.backend.stats.coarseCoverageSplats,undefined,'hidden ancestors exclude a LoD asset');
  hidden.visible=true;f.update();assert.equal(f.backend.stats.coarseCoverageSplats,60);
  small.visible=true;f.update();assert.equal(f.backend.stats.coarseCoverageSplats,30);
  small.dispose();assert.equal(small.stats.coarseCoverageSplats,undefined);assert.equal(f.backend.stats.coarseCoverageSplats,60,'disposing refreshes immediately');
  f.node.removeFromParent();f.update();assert.equal(f.backend.stats.coarseCoverageSplats,undefined,'assets in another render root do not constrain this backend');
 }finally{f.close();}
});

test('settings immediately refresh floors without a renderer update or changing authored budgets',()=>{
 const f=fixture(),a=f.create(tree([[100,40,10],[200,80,20]])),b=f.create(tree([[100,null,10],[null,50,null]]));
 const descriptor=Object.getOwnPropertyDescriptor(globalThis,'devicePixelRatio');Object.defineProperty(globalThis,'devicePixelRatio',{configurable:true,value:1});
 try{
  f.update();assert.equal(f.backend.stats.coarseCoverageSplats,30);
  f.backend.applySettings({lodRangeMax:0});assert.equal(a.stats.coarseCoverageSplats,300);assert.equal(b.stats.coarseCoverageSplats,150);assert.equal(f.backend.stats.coarseCoverageSplats,150);
  const budget=f.backend.settings.selectedSplatBudget;f.backend.applySettings({selectedSplatBudget:1});assert.equal(f.backend.stats.coarseCoverageSplats,150);assert.equal(f.backend.settings.selectedSplatBudget,1,'diagnostics never force a renderer budget');
  f.backend.applySettings({selectedSplatBudget:budget,lodRangeMax:7});assert.equal(f.backend.stats.coarseCoverageSplats,30);
 }finally{if(descriptor)Object.defineProperty(globalThis,'devicePixelRatio',descriptor);else delete globalThis.devicePixelRatio;f.close();}
});

test('budget-only changes preserve an observed stereo floor, and unobserved empty assets stay pending',()=>{
 const f=fixture(),asset=f.create(tree([[40,10],[40,10]]),{coverage:{mode:'guarded-view'}});
 try{
  asset.stats.guardedCoverageSplats=asset.stream.stats.guardedCoverageSplats=10;
  f.update();assert.equal(f.backend.stats.guardedCoverageSplats,10);
  asset.applySettings({...asset.ownSettings,selectedSplatBudget:5});
  f.update();assert.equal(f.backend.stats.guardedCoverageSplats,10);
  asset.applySettings({...asset.ownSettings,lodRangeMax:0});
  assert.equal(asset.stream.stats.guardedCoverageSplats,undefined);
  f.update();assert.equal(f.backend.stats.guardedCoverageSplats,80);
  asset.stats.guardedCoverageSplats=0;
  f.update();f.backend.markRendered();
  assert.equal(f.backend.hasPresented(asset),false,'metadata or base residency is still pending');
  asset.settled='ready';asset.stats.phase='ready';f.update();
  assert.equal(f.backend.hasPresented(asset),false,'wait for the completed scene and overlay frame');
  f.backend.markRendered();assert.equal(f.backend.hasPresented(asset),true);
 }finally{f.close();}
});

test('desktop automatic reductions pass the authored ceiling to every asset and clear it on mode changes',()=>{
 const f=fixture(),foreground=f.create(tree([[100,50]])),background=f.create(tree([[80,40]]));
 const descriptor=Object.getOwnPropertyDescriptor(globalThis,'devicePixelRatio');Object.defineProperty(globalThis,'devicePixelRatio',{configurable:true,value:1});
 const settings={adaptiveDetail:true,radix:{selectedSplatBudget:120000,residentSplatBudget:240000}};
 const check=(values,budget,ceiling)=>{
  f.backend.applySettings(values);
  for(const asset of [foreground,background]){
   assert.equal(asset.lod.splatBudget,budget);
   assert.equal(asset.lod.coverage.authoredBudget,ceiling);
   assert.equal(asset.lod.residentBudget,240000);
  }
 };
 try{
  for(const next of [radixRenderSettings(settings),radixRenderSettings({...settings,adaptiveDetail:false}),radixRenderSettings(settings,.25,true)]){
   check(radixRenderSettings(settings,.5),60000,120000);
   check(next,next.selectedSplatBudget,undefined);
  }
 }finally{if(descriptor)Object.defineProperty(globalThis,'devicePixelRatio',descriptor);else delete globalThis.devicePixelRatio;f.close();}
});

test('nearby refinement adds only a bounded amount of work on an overloaded browser',()=>{
 const metadata=tree([[2_000_000,1_060_000,1_000_000]]);
 const settings={...defaultLodSettings(false),coverage:{mode:'whole-scene-with-allowance',authoredBudget:4_000_000}};
 const select=budget=>selectLevels(metadata,{x:0,y:0,z:0},{x:0,y:0,z:-1},
  {...settings,splatBudget:budget},new Int8Array(1),new Float32Array(1));
 assert.equal(select(1_000_000),1_060_000,'the 60k step fits the 100k allowance; the 1M step does not');
 assert.equal(select(400_000),1_000_000,'when the request shrinks, its 40k allowance cannot fund the 60k step');
});

test('a fixed budget follows the camera view, preserving coarse coverage and authored eligibility',()=>{
 const metadata=tree([[270,150,100],[270,150,100],[270,null,100]]);
 metadata.bounds.set([-1,-1,-6,1,1,-4, -1,-1,4,1,1,6, 20,-1,-1,22,1,1]);
 const select=(z,patch={})=>{
  const settings={...defaultLodSettings(false),viewPriority:true,baseDistance:10,splatBudget:500,...patch};
  const levels=new Int8Array(3),distances=new Float32Array(3);
  const count=selectLevels(metadata,{x:0,y:0,z:0},{x:0,y:0,z},settings,levels,distances);
  return {levels:[...levels],count,distances:[...distances]};
 };
 for(const mode of ['limit','target']){
  const front=select(-1,{budgetMode:mode}),back=select(1,{budgetMode:mode});
  assert.equal(front.levels[0],0);assert.equal(back.levels[1],0);
  assert.ok(front.levels[1]>0 && back.levels[0]>0);
  assert.ok(front.distances[0]<front.distances[1] && back.distances[1]<back.distances[0]);
  assert.ok(front.count<=500 && back.count<=500);
  assert.ok(front.levels.every(level=>level>=0) && back.levels.every(level=>level>=0));
 }
 const uncapped=select(-1,{splatBudget:5000}),distance=select(-1,{splatBudget:5000,viewPriority:false});
 assert.deepEqual(uncapped.levels,distance.levels,'when all authored upgrades fit there is no reason to drop detail');
 assert.deepEqual(select(-1,{baseDistance:0.1}).levels,[2,2,2],'facing a distant region cannot bypass the authored distance limit');
 assert.deepEqual(select(-1,{rangeMin:2,rangeMax:2}).levels,[2,2,2]);
 assert.deepEqual(select(-1,{behindPenalty:1}).levels,select(1,{behindPenalty:1}).levels,'directional weighting can be disabled');
});

test('a region that spans the center of the screen gets priority even with an off-axis centroid',()=>{
 const metadata=tree([[200,100],[200,100]]);
 // Same centroid at (2,0,-4). Only the first box spans the viewing ray.
 metadata.bounds.set([0,-0.1,-4,4,0.1,-4, 1.9,-0.1,-4,2.1,0.1,-4]);
 const distances=new Float32Array(2),levels=new Int8Array(2);
 const settings={...defaultLodSettings(false),viewPriority:true,splatBudget:300};
 const select=z=>selectLevels(metadata,{x:0,y:0,z:0},{x:0,y:0,z},settings,levels,distances);
 assert.equal(select(-1),300);assert.deepEqual([...levels],[0,1]);
 const centerRatio=()=> (distances[0]/4)/(distances[1]/Math.hypot(1.9,4));
 assert.ok(centerRatio()<0.75,'covering the focus area adds priority beyond ordinary distance and centroid');
 select(1);assert.ok(Math.abs(centerRatio()-1)<1e-6,'a box behind the camera receives no focus bonus');
});

test('adjoining pieces of a surface share focus when their bounds cross the view at different depths', () => {
 const metadata = tree(Array.from({length: 4}, () => [160, 100]));
 const forward = new THREE.Vector3(.42, .89, -.18).normalize();
 const distant = forward.clone().multiplyScalar(2.6);
 // A compact piece, a thin slab and the near tip of a long region project
 // onto the same marker. Only three of the four upgrades fit.
 metadata.bounds.set([
  .29, .66, -.70, .97, 1.02, 1.10,
  -2.84, .75, -.37, .38, 1.01, 1.17,
  -4.1, -1.35, -50.9, 1.13, 1.89, -.28,
  ...distant.toArray().map(n => n - .1), ...distant.toArray().map(n => n + .1),
 ]);
 const levels = new Int8Array(4), distances = new Float32Array(4);
 const settings = {...defaultLodSettings(false), viewPriority: true, splatBudget: 580};
 for (const degrees of [-2, 0, 2]) {
  const heading = forward.clone().applyAxisAngle(new THREE.Vector3(0,1,0), THREE.MathUtils.degToRad(degrees));
  assert.equal(selectLevels(metadata, new THREE.Vector3(), heading, settings, levels, distances), 580);
  assert.deepEqual([...levels], [0,0,0,1], `heading offset ${degrees}°`);
 }
});

test('an eye-containing foreground region can take the next upgrade from a farther region', () => {
 const metadata = tree([[240, 100], [240, 100]]);
 const eye = new THREE.Vector3(1.5, 2.5, -1.5);
 const budget = 340;
 const settings = {...defaultLodSettings(false), viewPriority: true, splatBudget: budget};
 const levels = new Int8Array(metadata.leaves);
 const distances = new Float32Array(metadata.leaves);

 for (const axis of [0, 2]) {
  for (const sign of [-1, 1]) {
   const forward = new THREE.Vector3().setComponent(axis, sign);
   const setBounds = (leaf, halfWidth, rearDepth, frontDepth) => {
    const min = eye.toArray().map(value => value - halfWidth);
    const max = eye.toArray().map(value => value + halfWidth);
    min[axis] = eye.getComponent(axis) + Math.min(sign * rearDepth, sign * frontDepth);
    max[axis] = eye.getComponent(axis) + Math.max(sign * rearDepth, sign * frontDepth);
    metadata.bounds.set([...min, ...max], leaf * 6);
   };
   const select = (patch = {}) => selectLevels(metadata, eye, forward, {...settings, ...patch}, levels, distances);
   const direction = `axis ${axis}, direction ${sign}`;

   setBounds(1, 0.3, 1.45, 1.75);
   // The camera can see the foreground along its viewing ray even though the
   // center of that region is well behind the eye.
   setBounds(0, 1.4, -4, 0.9);
   assert.equal(select(), budget, direction);
   assert.deepEqual([...levels], [0, 1], direction);

   assert.equal(select({rangeMin: 1}), 200, direction);
   assert.deepEqual([...levels], [1, 1], direction);
   assert.equal(select({splatBudget: 500, baseDistance: 1}), budget, direction);
   assert.deepEqual([...levels], [0, 1], direction);

   // Merely touching the eye plane or extending just through it should not
   // let a largely rearward region displace the region in front of the eye.
   const away = forward.clone().negate();
   for (const frontDepth of [-0.1, 0, 0.01]) {
    setBounds(0, 1.4, -4, frontDepth);
    assert.equal(select(), budget, `${direction}, front depth ${frontDepth}`);
    assert.deepEqual([...levels], [1, 0], `${direction}, front depth ${frontDepth}`);
    assert.equal(selectLevels(metadata, eye, away, settings, levels, distances), budget, `${direction}, looking back`);
    assert.deepEqual([...levels], [0, 1], `${direction}, looking back`);
   }
  }
 }
});

test('crossing the edge of a foreground box with the center ray keeps nearby detail', () => {
 const metadata = tree([[160, 100], [160, 100]]);
 metadata.bounds.set([-.25, -3, -2.2, .25, .1, -2, -.25, -.2, -2.7, .25, .2, -2.5]);
 const settings = {...defaultLodSettings(false), viewPriority: true, splatBudget: 260};
 const levels = new Int8Array(2);
 // The ray just touches the top edge at atan(0.1 / 2), about 2.86 degrees.
 for (const pitch of [2.8, 2.9]) {
  const radians = THREE.MathUtils.degToRad(pitch);
  const forward = new THREE.Vector3(0, Math.sin(radians), -Math.cos(radians));
  assert.equal(selectLevels(metadata, new THREE.Vector3(), forward, settings, levels, new Float32Array(2)), 260);
  assert.deepEqual([...levels], [0, 1]);
 }
});

test('a thin region extending behind the head cannot take the foreground upgrade by touching the eye', () => {
 const metadata = tree([[160, 100], [160, 100]]);
 const settings = {...defaultLodSettings(false), viewPriority: true, splatBudget: 260};
 const levels = new Int8Array(2);
 for (const halfWidth of [0, .005, .01]) {
  metadata.bounds.set([-halfWidth,-1,-.01, halfWidth,1,4, -.3,-.3,-1.75, .3,.3,-1.45]);
  assert.equal(selectLevels(metadata, new THREE.Vector3(), new THREE.Vector3(0,0,-1),
   settings, levels, new Float32Array(2)), 260);
  assert.deepEqual([...levels], [1,0]);
 }
});

test('a budgeted view can finish an already refined surface after an unaffordable upgrade', () => {
 for (const sparse of [false, true]) {
  const rows = [[106, 103, 100], [330, 300, 100], [160, 148, 100]];
  const metadata = tree(sparse ? rows.map(([fine, middle, coarse]) => [fine, null, middle, coarse]) : rows);
  // Leaves are parsed in reverse child order. The near surface gets its first
  // upgrade before the expensive background step blocks the histogram. A
  // later region also has an affordable upgrade but still sits at coarse.
  metadata.bounds.set([
   -.1, -.1, -2.1, .1, .1, -2,
   -.1, -.1, -3.1, .1, .1, -3,
   -.1, -.1, -7.3, .1, .1, -7.2,
  ]);
  const middle = sparse ? 2 : 1;
  const coarse = middle + 1;
  const select = (patch = {}, fov = 1) => {
   const settings = {...defaultLodSettings(false), viewPriority: true, splatBudget: 366, ...patch};
   const levels = new Int8Array(metadata.leaves);
   const count = selectLevels(metadata, {x: 0, y: 0, z: 0}, {x: 0, y: 0, z: -1},
    settings, levels, new Float32Array(metadata.leaves), fov);
   return {count, levels: [...levels]};
  };
  const partial = {count: 348, levels: [middle, coarse, coarse]};
  const finished = {count: 360, levels: [0, coarse, coarse]};
  assert.deepEqual(select(), finished);
  assert.deepEqual(select({budgetMode: 'target'}), finished);
  assert.deepEqual(select({budgetMode: 'target'}, 10), partial);
  assert.deepEqual(select({splatBudget: 359}), partial);
  assert.deepEqual(select({viewPriority: false}), partial);
  assert.deepEqual(select({behindPenalty: 1}), partial);
  assert.deepEqual(select({baseDistance: 1.6}), partial);
  assert.deepEqual(select({rangeMin: middle}), partial);
 }
});

test('competing surface finishes weigh camera distance against the splats they add', () => {
 const metadata = tree([[380, 350, 100], [151, 145, 100], [165, 145, 100]]);
 metadata.bounds.set([
  -.1, -.1, -2.1, .1, .1, -2,
  -.1, -.1, -3.3, .1, .1, -3.2,
  -.1, -.1, -4.3, .1, .1, -4.2,
 ]);
 const levels = new Int8Array(metadata.leaves);
 const settings = {...defaultLodSettings(false), viewPriority: true, splatBudget: 410};
 const select = () => selectLevels(metadata, {x: 0, y: 0, z: 0}, {x: 0, y: 0, z: -1},
  settings, levels, new Float32Array(metadata.leaves));
 // Both surfaces reach the middle level. Their 20- and 6-splat finishes
 // each fit in the remaining 20 slots. The cheaper surface wins until
 // moving it farther outweighs the cost difference.
 assert.equal(select(), 396);
 assert.deepEqual([...levels], [1, 0, 2]);
 metadata.bounds.set([-.1, -.1, -3.9, .1, .1, -3.8], 6);
 assert.equal(select(), 410);
 assert.deepEqual([...levels], [0, 1, 2]);
});
