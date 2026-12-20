import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {CollisionHint} from '../src/collision-hint.ts';
import {VoxelWalker} from '../shared/voxel/walker.mjs';
import {collisionHintSurface} from '../src/collision-hint-surface.ts';
import {voxelScene} from './voxel-fixture.mjs';

const voxels=voxelScene({size:[6,4,6],origin:[-3,-.4,-3],res:.1})
 .box(-3,-.4,-3,3,0,3).box(-1,0,-.2,1,2.6,0).box(1.4,0,-.2,2.2,.55,0)
 .box(-2.6,0,-3,-1.4,3.6,0).build();
const forward=new Vector3(0,0,-1);
const idle={direction:new Vector3(),push:undefined};
function visitor(hz=60,openScene=true){
 const hint=new CollisionHint(),step=1000/hz,checks=[];
 let time=0,visible=false;
 const motion={direction:forward,push:new Vector3(0,0,.01),position:new Vector3(0,0,.2),radius:.2,height:1.8};
 const asset={wallEvidence(center,normal){checks.push({center,normal});return 'clear';}};
 const frames=(seconds,change={})=>{
  let appearances=0;
  for(let i=0;i<Math.round(seconds*hz);i++){
   time+=step;
   const show=hint.update(time,change===null?undefined:{...motion,...change},voxels,asset,openScene);
   if(show&&!visible)appearances++;
   visible=show;
  }
  return appearances;
 };
 return {hint,motion,asset,checks,frames,get visible(){return visible;}};
}

test('held movement fades in once at contact and stays visible until release at all refresh rates',()=>{
 for(const hz of [20,60,144]){
  const v=visitor(hz);
  v.frames(3,{push:undefined});
  assert.equal(v.frames(1/hz),1);
  assert.equal(v.hint.opacity,0);
  v.frames(.14);
  assert.ok(v.hint.opacity>.3&&v.hint.opacity<.7);
  assert.ok(Math.abs(v.hint.point.z)<.001);
  assert.ok(v.hint.normal.dot(forward)<-.99);
  assert.equal(v.frames(10),0);
  assert.equal(v.hint.opacity,1);
  assert.equal(v.visible,true);
  assert.equal(v.checks.length,1,'holding still does not rescan the splats');
  v.frames(1/hz,{direction:idle.direction});
  assert.equal(v.visible,false,'even while the walker finishes its last step');
  assert.equal(v.hint.opacity,0);
 }
});

test('a new press always works, even during the previous fade or immediately after a long hold',()=>{
 const v=visitor(100);
 for(const hold of [.08,.2,4,.5]){
  assert.equal(v.frames(hold),1);
  assert.ok(v.hint.opacity>0);
  v.frames(.01,idle);
  assert.equal(v.visible,false);
 }
});

test('no hint on free travel, stick drift or glancing motion, any loss of active contact clears it',()=>{
 for(const change of [null,{push:undefined},{direction:forward.clone().multiplyScalar(.15)},
                       {direction:new Vector3(1,0,-.1)},{direction:forward.clone().negate()},
                       {push:new Vector3(0,0,1e-8)}]){
  const v=visitor();
  v.frames(1,change);
  assert.equal(v.checks.length,0);
  assert.equal(v.frames(.4),1);
  v.frames(1/60,change);
  assert.equal(v.visible,false);
  assert.equal(v.frames(.01),1);
 }
});

test('continuous pressure rechecks new sections of the wall without restarting the fade',()=>{
 const v=visitor();
 v.asset.wallEvidence=center=>center.x<.25?'visible':'clear';
 assert.equal(v.frames(1),0);
 assert.equal(v.frames(.5,{position:new Vector3(.3,0,.2)}),1);
 v.frames(.02,{position:new Vector3(.6,0,.2)});
 assert.equal(v.hint.opacity,1);
 assert.equal(v.hint.point.x,.6);
 v.frames(.02);
 assert.equal(v.visible,false,'a visible section suppresses the hint immediately');
});

test('the walker reports contact on its first blocked step and clears it on separation and teleport',()=>{
 const w=new VoxelWalker(voxels,{radius:.2,height:1.8});
 w.teleport(0,0,.4);
 w.update(1/60,{moveZ:-2});
 assert.equal(w.wallContact.nz,0);
 for(let i=0;i<30&&w.wallContact.nz===0;i++)w.update(1/60,{moveZ:-2});
 assert.ok(w.wallContact.nz>0&&Math.abs(w.wallContact.z-.2)<1e-5);
 w.update(1/144,{moveZ:-2});
 assert.ok(w.wallContact.nz>0,'interpolation frames keep the last contact');
 w.update(1/60,{moveZ:2});
 assert.equal(w.wallContact.nz,0);
 w.teleport(0,0,.2);
 w.update(1/60,{moveZ:-2});
 assert.ok(w.wallContact.nz>0);
 w.teleport(0,0,.4);
 assert.equal(w.wallContact.nz,0);
});

test('a sideways push at a stepped edge still finds the wall across the attempted path',()=>{
 const v=visitor();
 const direction=new Vector3(.5,0,-Math.sqrt(.75));
 assert.equal(v.frames(.05,{direction,push:new Vector3(-.006,0,0)}),1);
 assert.ok(v.hint.normal.z>.99);
});

test('the grid edge and a flying sphere count, open air and a low step do not',()=>{
 for(const [position,height,expected] of [
  [[0,0,-2.8],1.8,1],[[0,1.7,.205],undefined,1],[[0,0,1],1.8,0],[[1.8,0,.2],1.8,0]
 ]){
  const v=visitor();
  assert.equal(v.frames(1.5,{position:new Vector3(...position),height}),expected);
  assert.equal(v.checks.length,expected);
 }
});

test('silence on visible walls and missing samples, retry unfinished samples at a bounded rate',()=>{
 const v=visitor();
 let result,calls=0;
 v.asset.wallEvidence=()=>{calls++;return result;};
 assert.equal(v.frames(2),0);
 assert.ok(calls>=2&&calls<=10);
 result='visible';
 assert.equal(v.frames(2),0);
 result='clear';
 assert.equal(v.frames(2),0,'a wall already recognised stays quiet');
 v.frames(.1,null);
 assert.equal(v.frames(1.3),1);
 v.frames(.1,null);
 assert.equal(v.visible,false);
});

test('a sparse miss needs a grid edge or an open-scene fill column, and a matching splat always wins',()=>{
 for(const [position,openScene,expected] of [
  [[0,0,.2],true,0],[[0,0,-2.8],true,1],[[0,0,-2.8],false,1],
  [[-2,0,.2],true,1],[[-2,0,.2],false,0]
 ]){
  for(const evidence of ['sparse','visible']){
   const v=visitor(60,openScene);
   v.asset.wallEvidence=()=>evidence;
   assert.equal(v.frames(1.4,{position:new Vector3(...position)}),evidence==='visible'?0:expected);
  }
 }
});

test('a broad feathered surface keeps the same grid alignment as the visitor slides',()=>{
 const eye=new Vector3(0,1.5,.2);
 for(const x of [0,.2]){
  const geometry=collisionHintSurface(voxels,new Vector3(x,1.5,0),eye,forward);
  const {position:p,uv,color}=geometry.attributes;
  let centre=0,edge=0,outer=0;
  for(let i=0;i<p.count;i++){
   const dx=p.getX(i)-x,dy=p.getY(i)-1.5,r=Math.hypot(dx,dy);
   if(r<.04)centre=Math.max(centre,color.getW(i));
   if(r>.45&&r<.5)edge=Math.max(edge,color.getW(i));
   if(r>.72)outer++;
   assert.ok(Math.abs(uv.getX(i)*.24-(p.getX(i)+3))<1e-5);
   assert.ok(Math.abs(uv.getY(i)*.24-(p.getY(i)+.4))<1e-5);
  }
  assert.ok(centre>.95&&edge>.25&&edge<centre&&outer>0);
 }
});

test('the pattern continues across an inside bend onto the adjacent wall',()=>{
 const grid=voxelScene({size:[2,2,2],origin:[-1,-1,-1],res:.05})
  .box(-1,-1,-1,1,1,0).box(.05,-1,0,1,1,1).build();
 const geometry=collisionHintSurface(grid,new Vector3(0,0,0),new Vector3(0,0,.2),forward);
 const p=geometry.attributes.position;
 let turned=false;
 for(let i=0;i<p.count;i++){
  const x=p.getX(i),z=p.getZ(i);
  assert.ok(Math.abs(z)<1e-6||Math.abs(x-.05)<1e-6,'all vertices lie on exposed faces');
  if(z>.06)turned=true;
  assert.ok(Math.abs(geometry.attributes.uv.getX(i)*.24-(1+x+z))<1e-6);
 }
 assert.ok(turned);
});

test('an outside edge folds onto the side without lighting the separate slab across a gap',()=>{
 const grid=voxelScene({size:[2,2,2],origin:[-1,-1,-1],res:.05})
  .box(-1,-1,-1,.05,1,0).box(.1,-1,-1,.5,1,0).build();
 const geometry=collisionHintSurface(grid,new Vector3(0,0,0),new Vector3(0,0,.2),forward);
 const p=geometry.attributes.position;
 let turned=false;
 for(let i=0;i<p.count;i++){
  const x=p.getX(i),z=p.getZ(i);
  assert.ok(x<.051);
  if(z<-.06)turned=true;
  assert.ok(Math.abs(geometry.attributes.uv.getX(i)*.24-(1+x-z))<1e-6);
 }
 assert.ok(turned);
});

test('only real contact surfaces are drawn, including the empty outer grid boundary',()=>{
 const eye=new Vector3(0,1,-2.8);
 assert.equal(collisionHintSurface(voxels,new Vector3(0,1,-2),eye,forward),undefined);
 const geometry=collisionHintSurface(voxels,new Vector3(0,1,-3),eye,forward);
 const p=geometry.attributes.position;
 for(let i=0;i<p.count;i++)assert.ok(Math.abs(p.getZ(i)+3)<1e-6);
});

test('every triangle faces free space on a stepped collision, including vertical folds',()=>{
 const grid=voxelScene({size:[2,2,2],origin:[-1,-1,-1],res:.05})
  .box(-1,-1,-1,1,1,0).box(.05,-1,0,1,1,.05).box(-1,.05,0,1,1,.05).build();
 const geometry=collisionHintSurface(grid,new Vector3(0,0,0),new Vector3(0,0,.2),forward);
 const p=geometry.attributes.position,index=geometry.index;
 const vertex=i=>new Vector3().fromBufferAttribute(p,index.getX(i));
 const solid=p=>grid.blocksShape(...p.addScalar(1).divideScalar(.05).floor().toArray());
 const axes=new Set();
 for(let i=0;i<index.count;i+=3){
  const a=vertex(i),b=vertex(i+1),c=vertex(i+2);
  const mid=a.clone().add(b).add(c).divideScalar(3);
  const normal=b.sub(a).cross(c.sub(a)).normalize();
  axes.add(normal.toArray().findIndex(n=>Math.abs(n)>.99));
  assert.equal(solid(mid.clone().addScaledVector(normal,.001)),false);
  assert.equal(solid(mid.clone().addScaledVector(normal,-.001)),true);
 }
 assert.deepEqual(axes,new Set([0,1,2]));
});
