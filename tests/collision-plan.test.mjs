import test from 'node:test';
import assert from 'node:assert/strict';
import {fitCollisionPlan,footprintArea,pickCollisionPlanShape,PLAN_WIDTH,PLAN_HEIGHT} from '../shared/collision-plan.mjs';
import {floorOutline} from '../shared/collision-outline.mjs';

const transform={position:[0,0,0],rotation:[0,0,0],scale:1};
const box=(id,position,size,rotation=[0,0,0])=>({id,type:'box',operation:'add',position,size,rotation});
const ball=(id,position,r)=>({id,type:'ball',operation:'remove',position,size:[r,r,r],rotation:[0,0,0]});
const shapes=(volumes)=>volumes.map(v=>{const {points}=floorOutline(v,transform,0);return {id:v.id,points,area:footprintArea(points)};});
test('room, rotated graveyard and aerial plans fit their complete outlines with readable scale bars',()=>{
 const cases=[
  [10,[box('room',[0,1.5,0],[5,3,5]),ball('hole',[1.2,.8,-1],1),ball('side',[2.6,1.2,1.8],1.6)]],
  [10,[box('yard',[0,4,-2],[37,8,25],[0,.5,0]),box('chapel',[7,3,-9],[8,7,11]),ball('side',[-16,2,10],7),box('shed',[-9,1.5,6],[4,3.2,4],[0,.3,0])]],
  [50,[ball('aerial',[0,0,0],93),box('block',[40,10,35],[24,30,24],[0,.2,0]),box('addition',[-70,10,-70],[60,24,40],[0,.7,0]),ball('pond',[-30,0,-60],14)]]
 ];
 for(const [expected,volumes] of cases){
  const footprints=shapes(volumes),fit=fitCollisionPlan(footprints);
  assert.equal(fit.metres,expected);
  for(const s of footprints)for(const p of s.points){
   const at=fit.project(p);
   assert.ok(at.x>=9.999&&at.x<=PLAN_WIDTH-9.999);
   assert.ok(at.y>=9.999&&at.y<=PLAN_HEIGHT-21.999);
  }
  const center=fit.project({x:0,z:0});
  assert.ok(Math.abs(fit.project({x:1,z:0}).x-center.x-fit.scale)<1e-9);
  assert.ok(Math.abs(fit.project({x:0,z:1}).y-center.y-fit.scale)<1e-9);
 }
});
test('selects the smallest footprint, including boundary, using the tilted ground cut',()=>{
 const [whole,cut]=shapes([ball('whole',[0,0,0],30),box('cut',[2,1,3],[5,4,6],[.3,.4,.5])]);
 assert.notEqual(cut.points.length,4);
 assert.equal(pickCollisionPlanShape([whole,cut],2,3),'cut');
 assert.equal(pickCollisionPlanShape([cut,whole],cut.points[0].x,cut.points[0].z),'cut');
 assert.equal(pickCollisionPlanShape([cut,whole],10,10),'whole');
 assert.equal(pickCollisionPlanShape([cut,whole],31,0),'');
});
test('an empty plan has no fit and fine authored areas get a fractional scale',()=>{
 assert.equal(fitCollisionPlan([]),null);
 const plan=fitCollisionPlan(shapes([box('tiny',[1,0,0],[.2,.2,.2])]));
 assert.ok(plan.metres<1);
});
