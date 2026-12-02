// Free fly: a sphere moved through voxel collision.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {VoxelFlyer,findClearSphere,sphereFits} from '../shared/voxel/flyer.mjs';
import {parseVoxelCollision} from '../shared/voxel/collision.mjs';
import {voxelScene,random} from './voxel-fixture.mjs';

const near=(actual,expected,tolerance,label)=>assert.ok(Math.abs(actual-expected)<=tolerance,`${label}: ${actual} should be within ${tolerance} of ${expected}`);
// An 8 x 4 x 4 m box of space with a floor, and a wall one voxel (5 cm) thick across x = 4.
const walled=()=>voxelScene({size:[8,4,4]}).box(0,0,0,8,.2,4).box(4,.2,0,4.05,4,4);
const at=(collision,x,y,z,options)=>{const flyer=new VoxelFlyer(collision,options);flyer.teleport(x,y,z);return flyer;};
const clear=(collision,flyer)=>!collision.querySphere(flyer.position.x,flyer.position.y,flyer.position.z,flyer.radius,{x:0,y:0,z:0});

test('in open space the sphere moves by exactly what was asked',()=>{
 const flyer=at(walled().build(),1,2,2);
 assert.equal(flyer.move(.3,.2,-.4),flyer.position);near(flyer.position.x,1.3,1e-12,'x');near(flyer.position.y,2.2,1e-12,'y');near(flyer.position.z,1.6,1e-12,'z');
 flyer.move(0,0,0);near(flyer.position.x,1.3,1e-12,'no move');assert.equal(flyer.held,false);
});

test('a wall stops the sphere a radius away and it slides along at full speed',()=>{
 const collision=walled().build(),flyer=at(collision,1,2,1);
 for(let i=0;i<90;i++)flyer.move(3/60,0,1/60);
 near(flyer.position.x,4-.2,.002,'a radius from the wall');near(flyer.position.z,1+1.5,1e-6,'slid the whole way along');near(flyer.position.y,2,1e-9,'level');assert.ok(clear(collision,flyer));
 // down onto the floor and along it: there is no gravity, the floor is only another surface
 const low=at(collision,1,1,1);for(let i=0;i<60;i++)low.move(1/60,-2/60,0);
 near(low.position.y,.2+.2,.002,'resting on the floor');near(low.position.x,2,1e-6,'and sliding');
 // into the corner of wall and floor, and of wall, floor and the far side of the grid
 const corner=at(collision,3,1,3);for(let i=0;i<120;i++)corner.move(2/60,-2/60,2/60);
 near(corner.position.x,3.8,.002,'corner x');near(corner.position.y,.4,.002,'corner y');near(corner.position.z,3.8,.002,'corner z');
});

test('no speed takes the sphere through a wall one voxel thick',()=>{
 const collision=walled().build();
 for(const speed of [5,60,200,2000])for(const [dy,dz]of [[0,0],[.3,.2],[-1,1]]){
  const flyer=at(collision,1,2,2);
  for(let i=0;i<30;i++){flyer.move(speed/60,dy*speed/60,dz*speed/60);assert.ok(flyer.position.x<=3.8001,`at ${speed} m/s heading ${dy},${dz}: x = ${flyer.position.x}`);}
  assert.ok(clear(collision,flyer));
 }
 // one move the length of the room, and one far longer than anything
 for(const distance of [6,1e6]){const flyer=at(collision,1,2,2);flyer.move(distance,0,0);near(flyer.position.x,3.8,.002,'a single long move');}
 // from the other side, and from above the wall's top edge downwards
 const back=at(collision,7,2,2);back.move(-50,0,0);near(back.position.x,4.05+.2,.002,'from behind');
});

test('a hole smaller than the sphere is not a way through, though a ray fits it',()=>{
 // a 0.2 m square hole in the thin wall: the centre ray of the sweep passes straight through it
 const collision=voxelScene({size:[8,4,4]}).box(4,0,0,4.05,4,4).carve(4,1.9,1.9,4.05,2.1,2.1).build();
 for(const step of [.01,.05,.5,6]){
  const flyer=at(collision,1,2,2);for(let travelled=0;travelled<8;travelled+=step)flyer.move(step,0,0);
  assert.ok(flyer.position.x<3.9,`in steps of ${step} m: x = ${flyer.position.x}`);assert.ok(clear(collision,flyer));
 }
 // a hole it does fit
 const wide=voxelScene({size:[8,4,4]}).box(4,0,0,4.05,4,4).carve(4,1.7,1.7,4.05,2.3,2.3).build(),through=at(wide,1,2,2);
 for(let i=0;i<120;i++)through.move(.05,0,0);near(through.position.x,7,1e-6,'through a 0.6 m hole');
});

test('the sphere stays inside the voxel grid, which is the authored collision area',()=>{
 // open sky above the floor and no walls: no voxel stops a flight out, the grid's faces do
 const collision=voxelScene({size:[4,3,4]}).box(0,0,0,4,.2,4).build(),flyer=at(collision,2,1,2);
 for(let i=0;i<120;i++)flyer.move(0,5/60,0);near(flyer.position.y,3-.2,.002,'the top of the grid is a ceiling');assert.ok(flyer.position.y<=3-.2);
 for(let i=0;i<60;i++)flyer.move(5/60,0,1/60);near(flyer.position.x,4-.2,.002,'its side is a wall');near(flyer.position.z,3,1e-6,'and the sphere slides along it at full speed');
 for(let i=0;i<120;i++)flyer.move(5/60,0,3/60);near(flyer.position.z,4-.2,.002,'into the corner');assert.ok(clear(collision,flyer));
 flyer.move(-50,-50,-50);near(flyer.position.x,.2,.002,'x after a long move');near(flyer.position.y,.4,.002,'y: the floor, not the grid');near(flyer.position.z,.2,.002,'z');
 // no speed gets out, in one move or in many
 for(const speed of [5,60,2000])for(const heading of [[0,1,0],[1,1,1],[-1,.2,0],[0,-1,-1]]){
  const fast=at(collision,2,1.5,2);
  for(let i=0;i<30;i++){fast.move(heading[0]*speed/60,heading[1]*speed/60,heading[2]*speed/60);const p=fast.position;if(p.x<.2-1e-9||p.x>3.8+1e-9||p.y<.4-1e-9||p.y>2.8+1e-9||p.z<.2-1e-9||p.z>3.8+1e-9)assert.fail(`at ${speed} m/s heading ${heading}: ${p.x}, ${p.y}, ${p.z}`);}
  assert.ok(clear(collision,fast));
 }
 // a camera that starts outside is held, so it is not dragged in; once it has flown in, it stays
 const outside=at(collision,-3,1,2);assert.equal(outside.held,true);outside.move(-1,0,0);near(outside.position.x,-4,1e-12,'free outside the grid');
 for(let i=0;i<100;i++)outside.move(.1,0,0);assert.equal(outside.held,false);near(outside.position.x,3.8,.002,'entered, crossed and stopped at the far side');
 // a place to put the camera is looked for inside the grid
 const nudged=findClearSphere(collision,2,2.95,2,.2);near(nudged.y,2.8,1e-9,'below the top face');assert.equal(findClearSphere(collision,2,5,2,.2),null,'far outside there is nowhere near');
});

test('sphereFits agrees with the sphere query, inside the grid and across its faces',()=>{
 const rnd=random(8),collision=voxelScene({size:[3,3,3]}).where(()=>rnd()<.01).build(),out={x:0,y:0,z:0};let fits=0,blocked=0,outside=0;
 for(let i=0;i<8000;i++){
  const x=rnd()*3.4-.2,y=rnd()*3.4-.2,z=rnd()*3.4-.2,radius=.03+rnd()*.4,expected=!collision.querySphere(x,y,z,radius,out);
  assert.equal(sphereFits(collision,x,y,z,radius),expected,`sphere ${i} at ${x}, ${y}, ${z} radius ${radius}`);
  const within=x-radius>=0&&y-radius>=0&&z-radius>=0&&x+radius<=3&&y+radius<=3&&z+radius<=3;
  if(expected){fits++;assert.ok(within,`sphere ${i} fits although it leaves the grid`);}else within?blocked++:outside++;
 }
 assert.ok(fits>500&&blocked>500&&outside>500,`every answer is well covered: ${fits} fit, ${blocked} are blocked by voxels, ${outside} leave the grid`);
 // spheres that exactly touch a voxel or a face fit, as they do for the query
 const wall=voxelScene({size:[4,4,4]}).box(2,0,0,2.2,4,4).build();
 assert.equal(sphereFits(wall,1.7,2,2,.3),true);assert.equal(sphereFits(wall,1.71,2,2,.3),false);assert.equal(sphereFits(wall,.3,2,2,.3),true,'touching the face');assert.equal(sphereFits(wall,.29,2,2,.3),false);
 assert.equal(sphereFits(wall,NaN,2,2,.3),false);
});

test('a place for a large sphere is searched in proportion to its size',()=>{
 // a visitor scaled up tenfold has a head 1 m in radius: at 5 cm voxels the search must not try every voxel
 const collision=voxelScene({size:[8,6,8]}).box(0,0,0,8,.2,8).build();
 let started=performance.now();const up=findClearSphere(collision,4,.5,4,1);assert.ok(up,'above the floor');near(up.y,1.25,.26,'a radius above it, to the step of the search');assert.ok(sphereFits(collision,up.x,up.y,up.z,1));
 assert.equal(findClearSphere(voxelScene({size:[8,1.6,8]}).box(0,0,0,8,.2,8).build(),4,.8,4,1),null,'no room for it anywhere');
 assert.ok(performance.now()-started<1500,'both searches are quick: '+(performance.now()-started).toFixed(0)+' ms');
 // the reach can be shortened
 assert.ok(findClearSphere(collision,4,.25,4,.2));assert.equal(findClearSphere(collision,4,.05,4,.2,1),null,'a radius is not enough from inside the floor');
});

test('collision is held while the sphere is inside geometry, and takes over once it is out',()=>{
 const collision=voxelScene({size:[8,4,4]}).box(4,0,0,5,4,4).build(),flyer=at(collision,4.5,2,2);
 assert.equal(flyer.held,true);
 flyer.move(.2,0,0);near(flyer.position.x,4.7,1e-9,'moves freely inside');assert.equal(flyer.held,true);
 flyer.move(1,0,0);assert.equal(flyer.held,false,'out the far side');near(flyer.position.x,5.7,1e-9,'x');
 flyer.move(-3,0,0);near(flyer.position.x,5.2,.002,'now the wall is solid');
 // a position that clips a surface can be nudged clear first
 assert.equal(at(collision,3.9,2,2).held,true);
 const nudged=findClearSphere(collision,3.9,2,2,.2);near(nudged.x,3.8,1e-9,'the nearest clear place is a radius from the wall');assert.deepEqual([nudged.y,nudged.z],[2,2]);
 assert.equal(at(collision,nudged.x,nudged.y,nudged.z).held,false);
 assert.deepEqual(findClearSphere(collision,2,2,2,.2),{x:2,y:2,z:2},'a clear position is returned as it is');
 assert.equal(findClearSphere(collision,4.5,2,2,.1),null,'deep inside geometry there is nowhere near');
});

test('a flyer with no collision yet moves freely, and engages when collision arrives',()=>{
 const flyer=new VoxelFlyer(null,{radius:.3});flyer.teleport(1,2,2);flyer.move(10,0,0);near(flyer.position.x,11,1e-12,'free');assert.equal(flyer.held,false);
 flyer.teleport(1,2,2);flyer.collision=walled().build();assert.equal(flyer.held,false);
 flyer.move(10,0,0);near(flyer.position.x,4-.3,.002,'stopped by the wall, at its own radius');
 assert.equal(new VoxelFlyer(null).radius,.2);
});

test('on collision written by splat-transform a random flight stays in the carved room',async()=>{
 const directory=new URL('./fixtures/voxel/',import.meta.url);
 const collision=parseVoxelCollision(JSON.parse(await fs.readFile(new URL('carved.voxel.json',directory),'utf8')),await fs.readFile(new URL('carved.voxel.bin',directory)));
 const flyer=at(collision,0,1,-1),rnd=random(21);assert.equal(flyer.held,false);
 let heading=[1,0,0],furthest=0;
 for(let i=0;i<3000;i++){
  if(i%40===0){heading=[rnd()*2-1,rnd()*2-1,rnd()*2-1];const length=Math.hypot(...heading)||1;heading=heading.map(v=>v/length);}
  const speed=i%400<40?80:6;flyer.move(heading[0]*speed/60,heading[1]*speed/60,heading[2]*speed/60);
  const p=flyer.position;furthest=Math.max(furthest,Math.abs(p.x),Math.abs(p.z+.6));
  if(!clear(collision,flyer))assert.fail(`move ${i} left the sphere inside geometry at ${p.x}, ${p.y}, ${p.z}`);
  // the room: about 4 m square around the origin, closed at z = 1, floor near y = 0, grid top at y = 2
  if(Math.abs(p.x)>2.3||p.z<-2.3||p.z>.9||p.y<.1||p.y>2-.2+1e-9)assert.fail(`move ${i} left the room: ${p.x}, ${p.y}, ${p.z}`);
 }
 assert.ok(furthest>1.5,'the flight did reach the walls');
});
