// The ported SuperSplat Viewer queries on shapes whose answers are known.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PENETRATION_EPSILON} from '../shared/voxel/collision.mjs';
import {voxelScene,random} from './voxel-fixture.mjs';

const near=(actual,expected,tolerance,label)=>assert.ok(Math.abs(actual-expected)<=tolerance,`${label}: ${actual} should be within ${tolerance} of ${expected}`);
// A 4 m room: a floor 0.2 m thick, a wall 0.1 m thick across x = 2 with its near face at x = 2,
// and a 0.4 m cube standing free on the floor at (1, 1).
const room=()=>voxelScene({size:[4,3,4]}).box(0,0,0,4,.2,4).box(2,.2,0,2.1,3,4).box(.8,.2,.8,1.2,.6,1.2).build();

test('a ray stops at the first surface, and reports nothing where there is none',()=>{
 const c=room();
 const floor=c.queryRay(.4,2,.4,0,-1,0,10);near(floor.y,.2,1e-9,'floor');assert.equal(floor.x,.4);assert.equal(floor.exit,false);
 near(c.queryRay(.4,1,3,1,0,0,10).x,2,1e-9,'wall');
 near(c.queryRay(3.5,1,3,-1,0,0,10).x,2.1,1e-9,'the wall from behind');
 near(c.queryRay(1,2,1,0,-1,0,10).y,.6,1e-9,'top of the cube');
 const d=Math.SQRT1_2,slant=c.queryRay(.5,1.5,3,d,-d,0,10);near(slant.x,1.8,1e-9,'slanted ray x');near(slant.y,.2,1e-9,'slanted ray y');
 assert.equal(c.queryRay(.4,2,.4,0,-1,0,1.7),null,'out of reach');
 assert.equal(c.queryRay(.4,1,.4,0,1,0,10),null,'nothing above');
 assert.equal(c.queryRay(.4,1,3,0,0,1,10),null,'a ray sees voxels only: it ends without a hit where it leaves the grid');
 // from outside the grid, in through its side and down to the floor
 near(c.queryRay(-3,5,.4,d,-d,0,20).y,.2,1e-9,'entering from outside');
 assert.equal(c.queryRay(-3,5,.4,-d,-d,0,20),null,'pointing away from the grid');
});

test('a ray that starts inside geometry hits at once, or where it leaves when asked to',()=>{
 const c=room();
 const inside=c.queryRay(2.05,1,1,-1,0,0,10);assert.deepEqual([inside.x,inside.y,inside.z],[2.05,1,1]);
 const leaving=c.queryRay(2.05,1,1,-1,0,0,10,true);near(leaving.x,2,1e-9,'exit');assert.equal(leaving.exit,true);
 // the floor runs to the bottom of the grid, and beyond the grid is no free space to come out into
 assert.equal(c.queryRay(1,.1,1,0,-1,0,10,true),null,'no exit through the bottom of the grid');
 assert.equal(c.queryRay(2.05,1,1,-1,0,0,.01,true),null,'the exit is out of reach');
});

test('the surface normal faces the ray: floor, wall, and a 45 degree slope',()=>{
 const c=room(),copy=n=>({x:n.nx+0,y:n.ny+0,z:n.nz+0}); // + 0 turns a negative zero into zero
 assert.deepEqual(copy(c.querySurfaceNormal(.4,.2,.4,0,-1,0)),{x:0,y:1,z:0});
 assert.deepEqual(copy(c.querySurfaceNormal(2,1,3,1,0,0)),{x:-1,y:0,z:0});
 assert.deepEqual(copy(c.querySurfaceNormal(2.1,1,3,-1,0,0)),{x:1,y:0,z:0});
 // a ramp rising along X at 45 degrees, made of voxel-high stairs
 const ramp=voxelScene({size:[3,3,2]}).where((x,y)=>y<x-.5).build(),hit=ramp.queryRay(1.52,2.5,1,0,-1,0,10),normal=ramp.querySurfaceNormal(hit.x,hit.y,hit.z,0,-1,0);
 near(normal.nx,-Math.SQRT1_2,1e-9,'slope normal x');near(normal.ny,Math.SQRT1_2,1e-9,'slope normal y');near(normal.nz,0,0,'slope normal z');
});

test('a sphere is pushed out of a floor, a wall, a corner and an edge by exactly its overlap',()=>{
 const c=room(),out={x:0,y:0,z:0},r=.25;
 assert.equal(c.querySphere(.4,.2+r+.01,.4,r,out),false,'resting just above the floor');assert.deepEqual(out,{x:0,y:0,z:0},'a miss leaves the result alone');
 assert.equal(c.querySphere(.4,.2+r-.1,.4,r,out),true);near(out.y,.1,1e-9,'out of the floor');near(Math.hypot(out.x,out.z),0,1e-9,'straight up');
 assert.equal(c.querySphere(2-r+.07,1.5,3,r,out),true);near(out.x,-.07,1e-9,'out of the wall');near(Math.hypot(out.y,out.z),0,1e-9,'straight back');
 // where the floor meets the wall, both pushes apply
 assert.equal(c.querySphere(2-r+.05,.2+r-.08,3,r,out),true);near(out.x,-.05,1e-6,'corner x');near(out.y,.08,1e-6,'corner y');
 // against the cube's upper edge the push is along the line from the edge to the centre
 const cx=.8-.1,cy=.6+.1;assert.equal(c.querySphere(cx,cy,1,r,out),true);
 near(out.x,-(r-Math.hypot(.1,.1))*Math.SQRT1_2,1e-6,'edge x');near(out.y,(r-Math.hypot(.1,.1))*Math.SQRT1_2,1e-6,'edge y');
 // a centre inside a voxel is pushed through the nearest face until the sphere is flush with it
 assert.equal(c.querySphere(2.01,1.525,3.025,.1,out),true);near(out.x,-.11,1e-6,'from inside the wall');near(Math.hypot(out.y,out.z),0,1e-9,'through the near face');
 // After a push the sphere is clear, when its centre started in open space. One that starts
 // inside geometry is not always freed (the walker and the flyer hold collision for that case).
 const rnd=random(9),solidAt=(x,y,z)=>c.isVoxelSolid(Math.floor(x/.05),Math.floor(y/.05),Math.floor(z/.05));let pushed=0;
 for(let i=0;i<600;i++){
  const x=.3+rnd()*1.6,y=.25+rnd()*.8,z=.3+rnd()*1.6,radius=.1+rnd()*.15;
  if(solidAt(x,y,z))continue;
  if(c.querySphere(x,y,z,radius,out))pushed++;
  if(c.querySphere(x,y,z,radius,out)){const again={x:0,y:0,z:0};assert.equal(c.querySphere(x+out.x,y+out.y,z+out.z,radius-2*PENETRATION_EPSILON,again),false,`sphere ${i} is still inside after its push`);}
 }
 assert.ok(pushed>100,'enough of the spheres overlapped something');
});

test('a capsule is pushed out along its whole length',()=>{
 const c=room(),out={x:0,y:0,z:0},r=.2,half=.5;
 // upright from 0.7 to 2.1 with its centre at 1.4: standing clear of everything
 assert.equal(c.queryCapsule(.4,1.4,.4,half,r,out),false);
 // lowered into the floor: its lower end is pushed up
 assert.equal(c.queryCapsule(.4,.2+half+r-.06,.4,half,r,out),true);near(out.y,.06,1e-9,'out of the floor');
 // against the wall the side of the capsule, not its ends, is what touches
 assert.equal(c.queryCapsule(2-r+.04,1.4,3,half,r,out),true);near(out.x,-.04,1e-9,'out of the wall');near(out.y,0,1e-9,'no lift from a wall');
 // over the cube: only the lower end reaches it
 assert.equal(c.queryCapsule(1,.6+half+r-.03,1,half,r,out),true);near(out.y,.03,1e-9,'out of the cube');
 // under a ceiling
 const low=voxelScene({size:[2,3,2]}).box(0,0,0,2,.2,2).box(0,1.8,0,2,2,2).build();
 assert.equal(low.queryCapsule(1,1.8-half-r+.05,1,half,r,out),true);near(out.y,-.05,1e-9,'down from the ceiling');
 // a capsule of no length is a sphere
 const sphere={x:0,y:0,z:0};assert.equal(c.queryCapsule(.4,.35,.4,0,r,out),c.querySphere(.4,.35,.4,r,sphere));assert.deepEqual(out,sphere);
});

test('outside the grid is solid to a sphere and a capsule: its faces are walls, a floor and a ceiling',()=>{
 // a bare floor in a 4 x 3 x 4 m grid, with nothing in the voxels at its sides or above
 const c=voxelScene({size:[4,3,4]}).box(0,0,0,4,.2,4).build(),out={x:0,y:0,z:0};
 assert.equal(c.blocksShape(-1,5,5),true);assert.equal(c.blocksShape(5,60,5),true);assert.equal(c.blocksShape(5,5,80),true);
 assert.equal(c.blocksShape(5,5,5),false,'free space inside');assert.equal(c.blocksShape(5,2,5),true,'a solid voxel');
 assert.equal(c.isVoxelSolid(-1,5,5),false,'the file itself has nothing outside');
 // a sphere wholly inside touches nothing, up to exactly touching a face
 assert.equal(c.querySphere(2,1.5,2,.3,out),false);assert.equal(c.querySphere(.3,1.5,2,.3,out),false,'touching the side');assert.equal(c.querySphere(2,2.7,2,.3,out),false,'touching the top');
 // one that crosses a face is pushed back in, straight along the face's normal
 assert.equal(c.querySphere(.2,1.5,2,.3,out),true);near(out.x,.1,1e-9,'in from the low X face');near(out.y,0,1e-9,'y');near(out.z,0,1e-9,'z');
 assert.equal(c.querySphere(2,2.9,2,.3,out),true);near(out.y,-.2,1e-9,'down from the top face');near(out.x,0,1e-9,'x');
 assert.equal(c.querySphere(3.9,1.5,3.85,.3,out),true);near(out.x,-.2,1e-9,'out of a corner, x');near(out.z,-.15,1e-9,'and z');
 // the same for a capsule: its segment runs from y = 1.9 to 2.5, so its top is at 2.8
 assert.equal(c.queryCapsule(2,2.2,2,.3,.3,out),false);
 assert.equal(c.queryCapsule(2,2.5,2,.3,.3,out),true);near(out.y,-.1,1e-9,'the top face is a ceiling');
 assert.equal(c.queryCapsule(3.8,1.5,2,.3,.3,out),true);near(out.x,-.1,1e-9,'the side is a wall');near(out.y,0,1e-9,'level');
 // wholly outside, every query overlaps, however far away
 assert.equal(c.querySphere(-5,1,2,.3,out),true);assert.equal(c.querySphere(2,40,2,.3,out),true);assert.equal(c.queryCapsule(2,-9,2,.3,.3,out),true);
 // rays are not stopped by a face, from inside or from outside
 assert.equal(c.queryRay(2,1,2,0,1,0,50),null,'up and out');assert.equal(c.queryRay(2,1,2,1,0,0,50),null,'out through the side');
 near(c.queryRay(2,10,2,0,-1,0,50).y,.2,1e-9,'from above the grid down to the floor');assert.equal(c.queryRay(-3,1,2,-1,0,0,50),null,'outside, heading away');
});
