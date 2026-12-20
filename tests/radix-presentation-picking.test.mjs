import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, rm} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import test from 'node:test';
import {build} from 'esbuild';
import * as THREE from 'three';
import {Splats} from '../src/rendering/radix/vendor/radix-core.module.js';
import {voxelScene} from './voxel-fixture.mjs';

const root=path.resolve('test-output');
await mkdir(root,{recursive:true});
const output=await mkdtemp(path.join(root,'radix-presentation-picking-unit-'));
test.after(()=>rm(output,{recursive:true,force:true}));
const outfile=path.join(output,'backend.mjs');
await build({stdin:{resolveDir:process.cwd(),contents:`
 export {RadixBackend,RadixAsset} from './src/rendering/radix/index.ts';
 export {SurfaceProxy} from './src/rendering/radix/surface-proxy.ts';
 export {pickBubble,pickSplat} from './src/surface-pick.ts';
 export {TourRuntime} from './src/runtime.ts';
`},outfile,bundle:true,platform:'node',format:'esm',packages:'external',logLevel:'silent',plugins:[{name:'picking-fixture',setup(builder){
 builder.onLoad({filter:/[\\/]rendering[\\/]radix[\\/]index\.ts$/},async({path:source})=>({contents:(await readFile(source,'utf8'))+'\nexport {RadixAsset};\n',loader:'ts',resolveDir:path.dirname(source)}));
 builder.onResolve({filter:/\?url&no-inline$/},args=>({path:args.path,namespace:'browser-url'}));
 builder.onLoad({filter:/.*/,namespace:'browser-url'},()=>({contents:'export default "unused-browser-url";'}));
}}]});
// The adapter's module initialization creates a default texture. No browser
// image decode, hardware renderer or worker is needed for these checks.
const bitmap=Object.getOwnPropertyDescriptor(globalThis,'ImageBitmap');
Object.defineProperty(globalThis,'ImageBitmap',{configurable:true,value:class ImageBitmap{}});
let loaded;
try{loaded=await import(pathToFileURL(outfile).href);}
finally{if(bitmap)Object.defineProperty(globalThis,'ImageBitmap',bitmap);else delete globalThis.ImageBitmap;}
const {RadixBackend,RadixAsset,SurfaceProxy,TourRuntime,pickBubble,pickSplat}=loaded;

test('bubble placement uses collision before splats and leaves near hits visible',async()=>{
 const backend={renderer:{backend:{}}},camera=new THREE.PerspectiveCamera(65,1,.05,100);
 const ndc=new THREE.Vector2(.4,.25),surface=new THREE.Group();
 let reads=0;
 surface.raycast=(_,hits)=>{reads++;hits.push({distance:1});};
 const wall=z=>voxelScene({size:[4,4,4],origin:[-2,-2,-3],res:.05}).box(-2,-2,z-.1,2,2,z).build();
 const hit=await pickBubble(backend,surface,camera,ndc,wall(-2));
 assert.equal(hit.source,'collision');
 assert.ok(hit.point.z>-2&&hit.point.z<-1.89);
 assert.equal(reads,0);
 const close=await pickBubble(backend,surface,camera,ndc,wall(-.1));
 assert.ok(close.point.z>-.1&&close.point.z<-.05);
 // A zero-length hit from inside solid offers no front face.
 const inside=await pickBubble(backend,surface,camera,ndc,wall(.05));
 assert.equal(inside.source,'approximate');
 assert.ok(Math.abs(inside.point.length()-.9)<1e-6);
 const measured=await pickSplat(backend,surface,camera,ndc);
 assert.ok(Math.abs(measured.point.length()-1)<1e-6,'ruler stays on the surface');
});

test('a miss stays half a meter along the original off-center ray even if the camera moves',async()=>{
 const camera=new THREE.PerspectiveCamera(65,1.6,.05,100);
 camera.position.set(1,2,3);camera.rotation.y=.5;camera.updateMatrixWorld(true);
 const ndc=new THREE.Vector2(-.8,.6),cast=new THREE.Raycaster();
 cast.setFromCamera(ndc,camera);
 const pending=pickBubble({renderer:{backend:{}}},new THREE.Group(),camera,ndc);
 camera.position.set(-5,2,1);camera.rotation.y=1.5;camera.updateMatrixWorld(true);
 const hit=await pending;
 assert.equal(hit.source,'empty');
 assert.ok(hit.point.distanceTo(cast.ray.at(.5,new THREE.Vector3()))<1e-8);
});

test('a pending bubble read cannot duplicate a click or finish after cancellation or a change of frame',async()=>{
 const placed=[],reads=[];
 const runtime=Object.assign(Object.create(TourRuntime.prototype),{
  editing:true,mesh:{},content:new THREE.Group(),gizmo:{},renderer:{domElement:{style:{}}},
  pointerNdc:()=>new THREE.Vector2(),onCollisionPickCancel(){},onViewPickCancel(){},onPick:point=>placed.push(point)
 });
 const arm=()=>runtime.pickNext(()=>new Promise(resolve=>reads.push(()=>resolve({point:new THREE.Vector3(1,2,3),source:'splats'}))));
 arm();
 const first=runtime.placeBubble({});
 await runtime.placeBubble({});
 assert.equal(reads.length,1);
 runtime.cancelBubblePick();arm();
 reads.shift()();await first;
 assert.equal(runtime.gizmo.enabled,false,'the new tool is still armed');
 const second=runtime.placeBubble({});
 runtime.transformKey='rescaled';reads.shift()();await second;
 assert.deepEqual(placed,[]);
 assert.equal(runtime.gizmo.enabled,true);
 arm();
 const third=runtime.placeBubble({});reads.shift()();await third;
 assert.deepEqual(placed,[[1,2,3]]);
});

test('first view accepts a completed empty CPU sort for the current collection',()=>{
 const renderer={backend:{gl:{getParameter:()=>4096,getExtension:()=>null}},info:{render:{drawCalls:0}},xr:{isPresenting:false},setPixelRatio(){},initTexture(){},setAnimationLoop(){},dispose(){},domElement:{remove(){}}};
 const density=Object.getOwnPropertyDescriptor(globalThis,'devicePixelRatio');
 Object.defineProperty(globalThis,'devicePixelRatio',{configurable:true,value:1});
 let backend;
 try{backend=new RadixBackend(renderer);}
 finally{if(density)Object.defineProperty(globalThis,'devicePixelRatio',density);else delete globalThis.devicePixelRatio;}
 const {node}=backend;
 const current={count:256,objects:[]},old={count:256,objects:[]};
 const asset={stats:{shown:256,phase:'ready'}};
 backend.members.add(asset);
 node.collection=current;
 const finishFrame=()=>{node.onAfterRender();backend.markRendered();};
 try{
  finishFrame();
  assert.equal(backend.hasPresented(asset),false,'ordering is still pending');
  node.view._order={collection:old,visible:0};
  finishFrame();
  assert.equal(backend.hasPresented(asset),false,'old collection sorted empty');
  node.view._order={collection:current,visible:256};
  node.geometry.instanceCount=1;
  finishFrame();
  assert.equal(backend.hasPresented(asset),false,'nonempty draw still pending');
  node.geometry.instanceCount=0;
  finishFrame();
  assert.equal(backend.hasPresented(asset),false,'positive visible order is not an empty frame');
  node.view._order={collection:current,visible:0};
  backend.markRendered();
  assert.equal(backend.hasPresented(asset),false,'the splat render pass has not completed');
  node.onAfterRender();
  node.collection=old;
  backend.markRendered();
  assert.equal(backend.hasPresented(asset),false,'the collection changed after the empty render pass');
  node.collection=current;
  finishFrame();
  assert.equal(backend.hasPresented(asset),true,'current empty order completed the render pass');
  backend.presented.clear();
  backend.markRendered();
  assert.equal(backend.hasPresented(asset),false,'an empty render pass is consumed only once');
  node.view._order={collection:current,visible:256};
  node.geometry.instanceCount=1;
  renderer.info.render.drawCalls++;
  finishFrame();
  assert.equal(backend.hasPresented(asset),true,'normal nonempty draw still requires a draw call');
 }finally{backend.dispose();}
});

test('XR draws each newest pose while sharing one outstanding streamed upload',async()=>{
 const commands=[],fences=[];
 const queue={onSubmittedWorkDone(){const fence=Promise.withResolvers();fences.push(fence);return fence.promise;}};
 const camera=new THREE.PerspectiveCamera();
 const eyes=[new THREE.PerspectiveCamera(),new THREE.PerspectiveCamera()];
 const stereo=new THREE.ArrayCamera(eyes);
 const session={frameRate:72};
 const renderer={backend:{isWebGPUBackend:true,parameters:{},device:{queue,limits:{},features:new Set()}},hasFeature:()=>false,info:{render:{drawCalls:0}},xr:{isPresenting:true,getSession:()=>session,getCamera:()=>stereo},initTexture(){},setAnimationLoop(){},dispose(){},domElement:{remove(){}}};
 const backend=new RadixBackend(renderer),scene=new THREE.Scene();
 scene.add(backend.node);
 for(const name of ['first','second']){
  const asset=new THREE.Group();
  asset.stats={selected:0,shown:0,residentSplats:0,loading:0,failed:0};
  asset.collection={count:0,objects:[]};
  asset.uploadAfterRender=()=>{commands.push(name);return true;};
  asset.update=(_time,_eyes,defer)=>{if(!defer)asset.uploadAfterRender();};
  asset.dispose=()=>asset.removeFromParent();
  scene.add(asset);
  backend.assets.add(asset);
 }
 const frame=pose=>{
  camera.position.x=pose;
  for(const [index,eye] of eyes.entries()){
   eye.position.x=pose+(index===0?-.03:.03);
   eye.updateMatrixWorld();
  }
  backend.update(camera,pose);
  commands.push(backend.head.matrixWorld.elements[12]);
  backend.markRendered();
 };
 try{
  for(let pose=1;pose<=5;pose++) frame(pose);
  assert.deepEqual(commands,[1,'first',2,3,4,5]);
  assert.equal(fences.length,1);
  fences[0].resolve();
  await fences[0].promise;
  frame(6);
  assert.deepEqual(commands.slice(-2),[6,'second']);
  assert.equal(fences.length,2);
  fences[1].reject(new Error('queue interrupted'));
  await fences[1].promise.catch(()=>{});
  frame(7);
  assert.deepEqual(commands.slice(-2),[7,'first']);
  renderer.xr.isPresenting=false;
  frame(8);
  assert.deepEqual(commands.slice(-3),['first','second',8]);
 }finally{backend.dispose();}
});

function packedSplat(center,scales,rotation){
 const splat=Splats.makeExtSplat(),data=Splats.make(1);
 Object.assign(splat.center,center);
 Object.assign(splat.scales,scales);
 Object.assign(splat.quaternion,rotation);
 splat.opacity=1;
 Splats.encodeExt(data.bundles.extSplats,0,splat);
 return data;
}

for(const immersive of [false,true])test(`Viewpoints-only visitor defers surface reads in ${immersive?'WebGPU XR':'desktop WebGL'}`,async()=>{
 const session={frameRate:72};
 const graphics=immersive?{isWebGPUBackend:true,parameters:{},device:{limits:{},features:new Set()}}:{gl:{getParameter:()=>4096,getExtension:()=>null}};
 const camera=new THREE.PerspectiveCamera(),stereo=new THREE.ArrayCamera([camera,camera.clone()]);
 const renderer={backend:graphics,hasFeature:()=>false,info:{render:{drawCalls:0}},xr:{isPresenting:immersive,getSession:()=>immersive?session:null,getCamera:()=>stereo},setPixelRatio(){},initTexture(){},setAnimationLoop(){},dispose(){},domElement:{remove(){}}};
 const density=Object.getOwnPropertyDescriptor(globalThis,'devicePixelRatio');
 Object.defineProperty(globalThis,'devicePixelRatio',{configurable:true,value:1});
 let backend;
 try{backend=new RadixBackend(renderer);}
 finally{if(density)Object.defineProperty(globalThis,'devicePixelRatio',density);else delete globalThis.devicePixelRatio;}

 const scene=new THREE.Scene(),reads=[];
 scene.add(backend.node);
 const runtime=()=>Object.assign(Object.create(TourRuntime.prototype),{mode:'jumps',editing:false,active:{modes:['jumps']},audio:{setSuspended(){}}});
 const step=async()=>{backend.update(camera);await new Promise(resolve=>setImmediate(resolve));};
 const assetFor=runtime=>{
  const load=RadixAsset.prototype.load;
  let asset;
  RadixAsset.prototype.load=()=>{};
  try{asset=backend.createAsset('fixture.sog',{prepareSurfacePicking:()=>runtime.shouldPrepareSurfacePicking()});}
  finally{RadixAsset.prototype.load=load;}
  scene.add(asset);
  return asset;
 };
 const queue=(asset,key,x)=>asset.proxy.enqueue({key,arrays:{count:1,read:async()=>{
  reads.push(key);return packedSplat({x,y:0,z:-5},{x:.5,y:.5,z:.5},{x:0,y:0,z:0,w:1});
 }},retain:()=>()=>{}});
 const hit=(asset,x)=>new THREE.Raycaster(new THREE.Vector3(x,0,0),new THREE.Vector3(0,0,-1)).intersectObject(asset,false)[0];

 try{
  const visitor=runtime(),asset=assetFor(visitor);
  queue(asset,'first',0);queue(asset,'second',4);
  await step();await step();
  assert.deepEqual(reads,[]);
  assert.equal(hit(asset,0),undefined);

  visitor.active.modes=['jumps',immersive?'fly':'explore'];
  await step();
  assert.deepEqual(reads,['first'],'movement mode prewarms before its first possible aim');
  visitor.mode=immersive?'fly':'explore';
  assert.ok(hit(asset,0));
  visitor.mode='jumps';visitor.active.modes=['jumps'];
  await step();
  assert.deepEqual(reads,['first'],'pausing leaves the later source unread');
  assert.ok(hit(asset,0),'already prepared samples survive the pause');
  visitor.active.modes=['jumps','fly','explore'];
  await step();
  assert.deepEqual(reads,['first','second'],'sampling resumes without rereading prepared sources');
  assert.ok(hit(asset,4));

  const studio=runtime();studio.setEditing(false);
  const preview=assetFor(studio);queue(preview,'studio',0);
  await step();
  assert.deepEqual(reads,['first','second','studio'],'Studio preview warms the picker for a return to placement tools');
  assert.ok(hit(preview,0));
 }finally{backend.dispose();}
});

test('picker includes rotated anisotropic edges and new streamed samples in local bounds',async()=>{
 const proxy=new SurfaceProxy(),parent=new THREE.Group(),asset=new THREE.Group();
 parent.position.set(7,3,1);parent.rotation.y=.47;parent.scale.setScalar(3);
 asset.position.set(-2,.5,-1);asset.rotation.x=-.31;
 parent.add(asset);
 const ray=(x,y)=>new THREE.Raycaster(asset.localToWorld(new THREE.Vector3(x,y,0)),new THREE.Vector3(0,0,-1).transformDirection(asset.matrixWorld));
 const hit=(x,y)=>{const result=[];proxy.intersect(ray(x,y),asset,result);return result[0];};
 const rotation={x:0,y:0,z:Math.SQRT1_2,w:Math.SQRT1_2};
 const data=x=>packedSplat({x,y:0,z:-5},{x:.5,y:.05,z:.125},rotation);
 const sample=(key,x)=>new Promise(resolve=>{
  proxy.enqueue({key,arrays:{count:1,read:async()=>data(x)},retain:()=>resolve});
  proxy.update();
 });
 await sample('first',0);
 assert.equal(proxy.count,1);
 assert.ok(hit(0,0),'center ray intersects');
 const silhouette=hit(0,.7);
 assert.ok(silhouette,'edge ray hits the long axis even though it misses the center bounds');
 assert.ok(Math.abs(asset.worldToLocal(silhouette.point.clone()).y-.7)<1e-7);
 assert.ok(silhouette.distance>13.5&&silhouette.distance<15);
 assert.equal(hit(.7,0),undefined,'the narrow axis remains a miss');
 assert.equal(hit(10,.7),undefined);
 await sample('second',10);
 assert.ok(hit(10,.7),'streamed samples grow the same asset-space bounds');
 proxy.dispose();
 assert.equal(proxy.count,0);
 assert.equal(hit(10,.7),undefined);
});

test('collision hints look for nearby splats at body height in world metres, independent of the viewing ray',async()=>{
 const proxy=new SurfaceProxy(),parent=new THREE.Group(),asset=new THREE.Group();
 parent.position.set(7,0,1);parent.rotation.y=Math.PI/2;parent.scale.setScalar(2);
 parent.add(asset);
 const normal=new THREE.Vector3(1,0,0);
 const evidence=(x,y,z)=>proxy.hasWallSplats(asset,new THREE.Vector3(x,y,z),normal,.65,.25);
 const sample=(key,center)=>new Promise(resolve=>{
  const data=packedSplat(center,{x:.05,y:.05,z:.05},{x:0,y:0,z:0,w:1});
  proxy.enqueue({key,arrays:{count:1,read:async()=>data},retain:()=>resolve});
  proxy.update();
 });
 assert.equal(evidence(7,1.1,1),undefined);
 await sample('ground',{x:0,y:0,z:0});
 assert.equal(evidence(7,1.1,1),false);
 const pending=sample('wall',{x:.2,y:.8,z:0});
 assert.equal(evidence(7,1.1,1),undefined);
 await pending;
 assert.equal(evidence(7,1.1,1),true,'near the face even though off the centre ray');
 assert.equal(evidence(8,1.1,1),false,'a wall behind the actual obstruction');
 assert.equal(evidence(7,1.1,2),false,'a wall to the side');
 parent.position.x++;
 assert.equal(evidence(8,1.1,1),true);
 proxy.dispose();
 assert.equal(evidence(8,1.1,1),undefined);
});

test('disposal during a pending pick read releases its source without new samples',async()=>{
 const proxy=new SurfaceProxy(),kept=[];
 let provide;
 const pending=new Promise(resolve=>{provide=resolve;});
 const released=new Promise(resolve=>proxy.enqueue({key:'pending',arrays:{count:1,read:()=>pending},retain:()=>resolve}));
 proxy.enqueue({key:'waiting',arrays:{count:1},retain:()=>{kept.push('waiting');return ()=>{};}});
 proxy.update();
 proxy.dispose();
 provide(packedSplat({x:0,y:0,z:-5},{x:.5,y:.5,z:.5},{x:0,y:0,z:0,w:1}));
 await released;
 proxy.update();
 assert.equal(proxy.count,0);
 assert.deepEqual(kept,[],'queued sources acquire no hold after disposal');
});

test('a failed pick read retries without resampling completed coarse sources',async()=>{
 const proxy=new SurfaceProxy(),reads=[],leases=[];
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 const data=packedSplat({x:0,y:0,z:-5},{x:.1,y:.1,z:.1},{x:0,y:0,z:0,w:1});
 const source=key=>({key,arrays:{count:1,read:async()=>{
  reads.push(key);
  if(reads.length===1)throw Error('temporary readback failure');
  return data;
 }},retain:()=>{leases.push(`keep ${key}`);return ()=>leases.push(`release ${key}`);}});
 proxy.enqueue(source('retry'));proxy.enqueue(source('ready'));proxy.enqueue(source('ready'));
 for(let frame=0;frame<6;frame++){proxy.update(2);await flush();}
 proxy.enqueue(source('ready'));proxy.update(2);await flush();
 assert.deepEqual(reads,['retry','ready','retry']);
 assert.deepEqual(leases,reads.flatMap(key=>[`keep ${key}`,`release ${key}`]));
 assert.equal(proxy.count,2);proxy.dispose();
});

test('coarse read windows pause between updates and resume at the first unread window',async()=>{
 const proxy=new SurfaceProxy(),starts=[];
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 const data=packedSplat({x:0,y:0,z:-5},{x:.1,y:.1,z:.1},{x:0,y:0,z:0,w:1});
 let failures=0,holds=0;
 proxy.enqueue({key:'coarse',arrays:{count:1024,read:async({start})=>{
  starts.push(start);
  if(start===256&&failures++===0)throw Error('temporary readback failure');
  return data;
 }},retain:()=>{holds++;return ()=>{holds--;};}});
 proxy.update();await flush();
 assert.equal(proxy.count,1,'the first read makes the surface pickable immediately');
 for(let frame=0;frame<4;frame++)await flush();
 assert.deepEqual(starts,[0],'a paused renderer starts no additional readbacks');
 assert.equal(holds,0,'the paused source only retains through a submitted read');
 for(let frame=0;frame<5;frame++){proxy.update();await flush();}
 assert.deepEqual(starts,[0,256,256,512,768]);
 assert.equal(proxy.count,4);assert.equal(holds,0);proxy.dispose();
});

test('a permanently failing source stops issuing readbacks and cannot starve another source',async()=>{
 const proxy=new SurfaceProxy(),reads=[];
 const data=packedSplat({x:0,y:0,z:-5},{x:.1,y:.1,z:.1},{x:0,y:0,z:0,w:1});
 for(const key of ['failing','good'])proxy.enqueue({key,arrays:{count:1,read:async()=>{
  reads.push(key);if(key==='failing')throw Error('readback unavailable');return data;
 }},retain:()=>()=>{}});
 for(let frame=0;frame<8;frame++){
  proxy.update(2);await new Promise(resolve=>setImmediate(resolve));
 }
 assert.deepEqual(reads,['failing','good','failing','failing']);
 assert.equal(proxy.count,1);proxy.dispose();
});

test('small coarse sources fit the sampling budget with a single contiguous read',async()=>{
 const proxy=new SurfaceProxy(),reads=[];
 const data=packedSplat({x:0,y:0,z:-5},{x:.1,y:.1,z:.1},{x:0,y:0,z:0,w:1});
 proxy.enqueue({key:'small',arrays:{count:64,read:async options=>{reads.push(options);return data;}},retain:()=>()=>{}});
 for(let frame=0;frame<5;frame++){
  proxy.update(128);await new Promise(resolve=>setImmediate(resolve));
 }
 assert.deepEqual(reads,[{bundles:['extSplats'],start:0,count:64}]);
 proxy.dispose();
});
