// Where a visitor can stand, paths between such places, and teleport targets.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {floorBelow,standable,capsuleFits,findPath,teleportTarget} from '../shared/voxel/floor.mjs';
import {VoxelWalker} from '../shared/voxel/walker.mjs';
import {parseVoxelCollision} from '../shared/voxel/collision.mjs';
import {voxelScene,random} from './voxel-fixture.mjs';

const near=(actual,expected,tolerance,label)=>assert.ok(Math.abs(actual-expected)<=tolerance,`${label}: ${actual} should be within ${tolerance} of ${expected}`);
const FLOOR=.2;
const hall=(x=10,y=3,z=8)=>voxelScene({size:[x,y,z]}).box(0,0,0,x,FLOOR,z);
const length=path=>path.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p.x-path[i].x,p.z-path[i].z),0);
const show=path=>path?path.map(p=>`(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`).join(' '):'null';
/** Walk a path the way the app would: head for the next point, and let the walker's collision decide. */
function follow(collision,path,options){
 const walker=new VoxelWalker(collision,options);walker.teleport(path[0].x,path[0].y,path[0].z);
 let next=1,frames=0;const limit=Math.ceil((length(path)/2*1.5+2)*60);
 for(;next<path.length&&frames<limit;frames++){
  const dx=path[next].x-walker.position.x,dz=path[next].z-walker.position.z,distance=Math.hypot(dx,dz);
  if(distance<.08){next++;continue;}
  // slow down near a point so as not to overshoot it
  const speed=Math.min(2,distance*8);walker.update(1/60,{moveX:dx/distance*speed,moveZ:dz/distance*speed});
 }
 return {walker,arrived:next===path.length,seconds:frames/60};
}

test('floorBelow finds the first surface under a point, within the drop allowed',()=>{
 const c=hall().box(2,FLOOR,2,3,1,3).box(6,1.8,0,10,2,8).build();
 assert.equal(floorBelow(c,1,1.5,1,5),FLOOR);near(floorBelow(c,2.5,2.5,2.5,5),1,1e-12,'the top of a box');
 assert.equal(floorBelow(c,1,1.5,1,1.2),null,'the floor is further down than allowed');near(floorBelow(c,1,1.5,1,1.3),FLOOR,1e-12,'just within the drop');
 assert.equal(floorBelow(c,1,FLOOR,1,1),FLOOR,'a point on the surface is on that floor');assert.equal(floorBelow(c,1,FLOOR-.1,1,1),null,'a point inside geometry has no floor');
 near(floorBelow(c,8,2.5,4,5),2,1e-12,'above an upper storey');assert.equal(floorBelow(c,8,1.5,4,5),FLOOR,'under it');
 assert.equal(floorBelow(c,8,50,4,100),2,'from far above the grid');assert.equal(floorBelow(c,-1,1,1,5),null,'outside the grid');assert.equal(floorBelow(c,1,1,9,5),null);
});

test('capsuleFits agrees with the collision query the walker uses',()=>{
 // sparse enough that a capsule often fits, and sampled across the grid's faces: outside is solid to both
 const rnd=random(5),c=voxelScene({size:[3,3,3]}).where(()=>rnd()<.004).build(),out={x:0,y:0,z:0};let fits=0,blocked=0,outside=0;
 for(let i=0;i<6000;i++){
  const x=rnd()*3.4-.2,y=rnd()*3.4-.5,z=rnd()*3.4-.2,height=.4+rnd()*1.4,radius=Math.min(.05+rnd()*.25,height/2),hover=Math.min(rnd()*.3,height-2*radius);
  const expected=!c.queryCapsule(x,y+(hover+height)/2,z,Math.max(0,(height-hover)/2-radius),radius,out);
  assert.equal(capsuleFits(c,x,y,z,{height,radius,hover}),expected,`capsule ${i}`);
  const within=x-radius>=0&&x+radius<=3&&z-radius>=0&&z+radius<=3&&y+hover>=0&&y+height<=3;
  if(expected){fits++;assert.ok(within,`capsule ${i} fits although it leaves the grid`);}else within?blocked++:outside++;
 }
 assert.ok(fits>300&&blocked>300&&outside>300,`every answer is well covered: ${fits} fit, ${blocked} are blocked by voxels, ${outside} leave the grid`);
 // the default capsule is the walker's
 const room=hall().build(),walker=new VoxelWalker(room);assert.equal(capsuleFits(room,1,FLOOR,1),capsuleFits(room,1,FLOOR,1,walker.options));
});

test('a visitor stands only where the whole capsule is inside the grid',()=>{
 // a bare floor in a grid 2 m high, and a platform whose top is 1 m under the grid's top face
 const c=hall(6,2,4).box(4,FLOOR,0,6,1,4).build();
 assert.ok(standable(c,2,FLOOR,2),'1.8 m of grid above the floor holds the 1.6 m capsule');assert.ok(capsuleFits(c,2,FLOOR,2));
 assert.equal(standable(c,5,1,2),null,'the platform has 1 m of grid above it');assert.equal(capsuleFits(c,5,1,2),false);
 assert.ok(standable(c,5,1,2,{height:.9}),'which a shorter visitor fits');assert.equal(standable(c,5,1,2,{height:1.05}),null);
 assert.ok(standable(c,2,FLOOR,2,{height:1.8}),'a capsule that reaches the top face exactly is inside');
 // at the grid's side, with floor right up to the face
 assert.ok(standable(c,.2,FLOOR,2),'a radius from the face');assert.equal(standable(c,.15,FLOOR,2),null,'nearer than a radius');assert.equal(capsuleFits(c,.15,FLOOR,2),false);
 assert.equal(standable(c,2,FLOOR,3.9),null);assert.equal(standable(c,-1,FLOOR,2),null,'outside altogether');
 // nobody stands on the grid's own top: a slab that fills it to the top face
 const full=hall(4,2,4).box(0,FLOOR,0,2,2,4).build();
 assert.equal(standable(full,1,2,2,undefined,{maxDrop:1,maxRise:1}),null);assert.equal(standable(full,1,5,2,undefined,{maxDrop:Infinity}),null,'nor is put there from above');
 // a teleport ray that lands on the low platform's top is refused, and one onto the floor near the grid's side is moved clear of the face or refused
 assert.equal(teleportTarget(c,{x:2,y:1.6,z:2},{x:1,y:-.2,z:0},10).valid,false,'onto the platform');
 const side=teleportTarget(c,{x:2,y:1.6,z:2},{x:-1.9,y:-1.4,z:0},10);assert.ok(!side.valid||side.x>=.2-1e-9,'never nearer the face than the capsule radius');
 // a path keeps the capsule inside too
 const path=findPath(c,{x:3,y:FLOOR,z:.3},{x:.3,y:FLOOR,z:3.7});assert.ok(path);for(const p of path)assert.ok(p.x>=.2-1e-9&&p.z>=.2-1e-9&&p.z<=3.8+1e-9,show(path));
 assert.equal(findPath(c,{x:3,y:FLOOR,z:2},{x:5,y:1,z:2},{stepHeight:1}),null,'no route ends where the capsule would leave the grid');
});

test('a visitor can stand on open floor, on a table and at a platform edge, and not where there is no room or no ground',()=>{
 const c=hall(10,4,8).box(4,FLOOR,0,4.1,3,8).box(1,FLOOR,1,2,.9,2).box(1,FLOOR,5,1.1,1.2,7).box(6,2,0,10,2.2,3).box(6,1.4,5,10,1.5,8).build();
 assert.deepEqual(standable(c,3,FLOOR,4),{x:3,y:FLOOR,z:4});
 near(standable(c,3,FLOOR+.15,4).y,FLOOR,1e-12,'a point just above the floor is put on it');near(standable(c,3,FLOOR-.15,4).y,FLOOR,1e-12,'and one just under it');
 assert.equal(standable(c,3,FLOOR+.5,4),null,'half a metre up is not on the floor');near(standable(c,3,FLOOR+.5,4,undefined,{maxDrop:1}).y,FLOOR,1e-12,'unless the drop allowed reaches it');
 assert.equal(standable(c,3.9,FLOOR,4),null,'closer to a wall than the capsule radius');assert.ok(standable(c,3.75,FLOOR,4),'a radius and a voxel from the wall');
 // the table is 1 m square: its middle and its edge are places to stand, its corner is not
 near(standable(c,1.5,.9,1.5).y,.9,1e-12,'on the table');assert.ok(standable(c,1.95,.9,1.5),'at its edge, one rim point over the drop');assert.equal(standable(c,1.9,.9,1.9),null,'at its corner, two rim points over the drop');
 // the top of a wall 10 cm thick has ground under the middle and two rim points only
 assert.equal(standable(c,1.05,1.2,6),null,'a wall top narrower than the capsule');
 // under the upper storey there is 1.8 m of room; under the shelf 1.2 m
 assert.ok(standable(c,8,FLOOR,1.5),'under a 1.8 m ceiling');assert.equal(standable(c,8,FLOOR,6.5),null,'under a 1.2 m shelf');
 near(standable(c,8,2.2,1.5).y,2.2,1e-12,'on the upper storey');
 // between two storeys the lower one is taken; from under a floor, the floor above within the rise allowed
 near(standable(c,8,1.9,1.5,undefined,{maxDrop:Infinity,maxRise:2}).y,FLOOR,1e-12,'down before up');
 near(standable(c,8,2.1,1.5,undefined,{maxDrop:0,maxRise:.2}).y,2.2,1e-12,'sunk into the upper floor, raised onto it');
 assert.equal(standable(c,-1,FLOOR,4),null,'outside the grid');assert.equal(standable(c,3,5,4),null,'in the air');
 // a smaller visitor fits under the shelf
 assert.ok(standable(c,8,FLOOR,6.5,{height:1,radius:.15}),'a 1 m visitor under the 1.2 m shelf');
});

test('a path across open floor is one straight leg',()=>{
 const c=hall().build(),path=findPath(c,{x:1,y:FLOOR,z:1},{x:8.3,y:FLOOR,z:6.6});
 assert.equal(path.length,2,show(path));assert.deepEqual(path[0],{x:1,y:FLOOR,z:1});assert.deepEqual(path[1],{x:8.3,y:FLOOR,z:6.6});
 assert.equal(findPath(c,{x:1,y:FLOOR,z:1},{x:1.02,y:FLOOR,z:1.01}).length,2,'a path within one cell');
});

test('a path goes through a doorway and round an obstacle, in a few straight legs the walker can follow',()=>{
 // a wall across x = 5 with a 0.6 m doorway at z = 4, and a block 1 m by 4 m in front of it
 const c=hall().box(5,FLOOR,0,5.1,3,8).carve(5,FLOOR,3.7,5.1,2.4,4.3).box(2,FLOOR,2,3,1,6).build();
 const from={x:1,y:FLOOR,z:4},to={x:9,y:FLOOR,z:7},path=findPath(c,from,to);
 assert.ok(path,'a path exists');assert.deepEqual(path[0],from);assert.deepEqual(path.at(-1),to);
 assert.ok(path.length>=4&&path.length<=6,'a handful of legs, not a staircase of grid moves: '+show(path));
 for(const p of path)assert.equal(p.y,FLOOR);
 // it passes the doorway: some leg crosses the wall's plane inside the opening
 const crossing=path.findIndex((p,i)=>i>0&&path[i-1].x<5&&p.x>5.1),a=path[crossing-1],b=path[crossing],z=a.z+(b.z-a.z)*(5.05-a.x)/(b.x-a.x);
 assert.ok(crossing>0&&z>3.9&&z<4.1,'through the doorway at z = '+z);
 // no leg enters the block grown by the capsule radius
 for(let i=1;i<path.length;i++)for(let t=0;t<=1;t+=.01){const x=path[i-1].x+(path[i].x-path[i-1].x)*t,pz=path[i-1].z+(path[i].z-path[i-1].z)*t;assert.ok(!(x>1.85&&x<3.15&&pz>1.85&&pz<6.15),`leg ${i} cuts the block at ${x}, ${pz}`);}
 // close to the shortest way round: block corner, doorway, target
 const shortest=Math.hypot(2.2,2.2)+Math.hypot(4.8-3.2,4-6.2)+.4+Math.hypot(9-5.2,7-4);
 assert.ok(length(path)<shortest*1.08,`length ${length(path)} against about ${shortest}`);
 const walked=follow(c,path);assert.ok(walked.arrived,'the walker reaches the end');near(walked.walker.position.x,to.x,.1,'x');near(walked.walker.position.z,to.z,.1,'z');
 assert.ok(walked.seconds<length(path)/2*1.5+1,'without getting stuck on the way: '+walked.seconds+' s');
});

test('a path never squeezes between obstacles that touch at a corner',()=>{
 // two blocks meeting corner to corner across the room: the only way past is round an end
 const c=hall(8,3,8).box(0,FLOOR,3,4,2,4).box(4,FLOOR,4,7,2,5).build(),path=findPath(c,{x:4,y:FLOOR,z:1},{x:4,y:FLOOR,z:7});
 assert.ok(path,'there is a way round');assert.ok(path.some(p=>p.x>7.15),'round the far end of the second block: '+show(path));
 assert.ok(follow(c,path).arrived);
 // closed off completely, there is none
 const closed=hall(8,3,8).box(0,FLOOR,3,4,2,4).box(4,FLOOR,4,8,2,5).build();assert.equal(findPath(closed,{x:4,y:FLOOR,z:1},{x:4,y:FLOOR,z:7}),null);
});

test('steps within the step height are part of a path; a ledge above it is not, and stairs are the way up',()=>{
 const from={x:1,y:FLOOR,z:2},up=h=>({x:7,y:FLOOR+h,z:2});
 const low=hall(8,3,4).box(4,FLOOR,0,8,FLOOR+.15,4).build(),path=findPath(low,from,up(.15));
 assert.ok(path,'a 15 cm step');near(path.at(-1).y,FLOOR+.15,1e-12,'ends on the upper level');assert.ok(follow(low,path).arrived);
 assert.equal(findPath(hall(8,3,4).box(4,FLOOR,0,8,FLOOR+.4,4).build(),from,up(.4)),null,'a 40 cm ledge');
 // the same ledge with a flight of 10 cm stairs at one side of the room
 const stairs=hall(8,3,4).box(4,FLOOR,0,8,FLOOR+.4,4);for(let i=0;i<4;i++)stairs.box(4-.3*(4-i),FLOOR,3,4,FLOOR+.1*i+.1,4).box(4-.3*(3-i),FLOOR,3,4,FLOOR+.1*i+.1,4);
 const built=stairs.build(),climb=findPath(built,from,up(.4));
 assert.ok(climb,'up the stairs');assert.ok(climb.some(p=>p.z>3&&p.x<4.2&&p.y>FLOOR),'by way of the stairs at the side: '+show(climb));near(climb.at(-1).y,FLOOR+.4,1e-12,'to the top');
 const walked=follow(built,climb);assert.ok(walked.arrived);near(walked.walker.position.y,FLOOR+.4,.01,'the walker is on the upper level');
 // a higher step height lets the path take the ledge directly, for a walker set up to climb it
 const direct=findPath(built,from,up(.4),{capsule:{hover:.45},stepHeight:.45});assert.ok(direct&&direct.every(p=>p.z<3),'straight up the ledge with a 0.45 m step');
 assert.ok(follow(built,direct,{hover:.45}).arrived);
});

test('stairs steeper than the walker climbs are not part of a path, though each step is low enough',()=>{
 // five 0.2 m steps: with treads of 0.3 m a 34 degree flight, with treads of 0.1 m a 63 degree one
 const flight=tread=>{const scene=hall(8,4,4);for(let i=0;i<5;i++)scene.box(3+i*tread,FLOOR,0,8,FLOOR+.2*(i+1),4);return scene.build();},from={x:1,y:FLOOR,z:2},to={x:7,y:FLOOR+1,z:2};
 const walkable=flight(.3),path=findPath(walkable,from,to);assert.ok(path,'the 34 degree flight');near(path.at(-1).y,FLOOR+1,1e-12,'to the top');assert.ok(follow(walkable,path).arrived);
 const steep=flight(.1);assert.equal(findPath(steep,from,to),null,'the 63 degree flight');
 // and the walker agrees: it does not get up the steep one at walking pace
 const walker=new VoxelWalker(steep);walker.teleport(1,FLOOR,2);for(let i=0;i<300;i++)walker.update(1/60,{moveX:1.5});assert.ok(walker.position.y<FLOOR+.5,'the walker is still near the bottom: '+walker.position.y);
 // a place beside a kerb taller than a step is not one to stand on, as beside a wall
 const kerb=hall(8,3,4).box(4,FLOOR,0,8,FLOOR+.3,4).build();assert.equal(standable(kerb,3.9,FLOOR,2),null,'within a radius of a 0.3 m kerb');assert.ok(standable(kerb,3.75,FLOOR,2));
 assert.equal(standable(kerb,3.82,FLOOR,2),null);assert.ok(capsuleFits(kerb,3.82,FLOOR,2),'though the capsule, with its round end, fits there');
});

test('every path found in cluttered rooms can be walked',()=>{
 const rnd=random(4);let paths=0,none=0;
 for(let room=0;room<8;room++){
  const scene=hall(10,3,10).box(0,FLOOR,0,10,3,.1).box(0,FLOOR,9.9,10,3,10).box(0,FLOOR,0,.1,3,10).box(9.9,FLOOR,0,10,3,10);
  // boxes of every height from a ripple in the floor to a pillar, overlapping into stairs, ledges and alcoves
  for(let i=0;i<14;i++){const x=.5+rnd()*8,z=.5+rnd()*8;scene.box(x,FLOOR,z,x+.1+rnd()*1.5,FLOOR+[.05,.1,.15,.2,.3,.5,1,2.5][Math.floor(rnd()*8)],z+.1+rnd()*1.5);}
  const c=scene.build(),place=()=>{for(let i=0;i<200;i++){const p=standable(c,.3+rnd()*9.4,FLOOR,.3+rnd()*9.4,undefined,{maxDrop:.05,maxRise:2.6});if(p)return p;}return null;};
  for(let i=0;i<5;i++){
   const from=place(),to=place(),path=findPath(c,from,to);
   if(!path){none++;continue;}
   paths++;const walked=follow(c,path);
   assert.ok(walked.arrived,`room ${room}: the walker stopped at ${show([walked.walker.position])} on ${show(path)}`);
   // the walker's height is the mean of the ground under it, which a low box beside it raises
   near(walked.walker.position.y,to.y,.2,'at the height of the destination');
  }
 }
 assert.ok(paths>25,'most pairs of places are connected: '+paths);assert.ok(none>0,'and some are not, on top of a pillar');
});

test('there is no path across a gap wider than the capsule can stand over, and a bridge is used when there is one',()=>{
 const from={x:2,y:1,z:2},to={x:6,y:1,z:2},gap=width=>voxelScene({size:[8,3,4]}).box(0,0,0,8,1,4).carve(4,FLOOR,0,4+width,1,4);
 assert.equal(findPath(gap(.5).build(),from,to),null,'a 0.5 m trench');assert.equal(findPath(gap(.3).build(),from,to),null,'a 0.3 m trench');
 const crack=gap(.1).build(),over=findPath(crack,from,to);assert.equal(over.length,2,'a 10 cm crack is walked over: '+show(over));assert.ok(follow(crack,over).arrived);
 // a 0.6 m bridge across the trench, at the far side of the room from the straight line
 const bridged=gap(.5).box(4,FLOOR,3.2,4.5,1,3.8).build(),path=findPath(bridged,from,to);
 assert.ok(path,'over the bridge');const onBridge=path.filter(p=>p.x>3.9&&p.x<4.6);assert.ok(onBridge.length>0,'by way of the bridge: '+show(path));for(const p of onBridge)assert.ok(p.z>3.2&&p.z<3.8,'on it: '+show(path));
 assert.ok(follow(bridged,path).arrived);
});

test('a path between storeys keeps to its own floor',()=>{
 // an upper floor over half the room, reached by a ramp along one side
 const c=hall(10,5,6).box(5,2,0,10,2.2,6).where((x,y,z)=>z>4.6&&x>1&&x<=5&&y<FLOOR+(x-1)/2).build();
 const below={x:8,y:FLOOR,z:2},above={x:8,y:2.2,z:2};
 const under=findPath(c,{x:2,y:FLOOR,z:2},below);assert.equal(under.length,2);assert.equal(under[1].y,FLOOR);
 const up=findPath(c,{x:2,y:FLOOR,z:2},above);assert.ok(up,'up the ramp');near(up.at(-1).y,2.2,1e-12,'onto the upper floor');assert.ok(up.some(p=>p.z>4.6&&p.x<5.5),'by the ramp: '+show(up));
 const walked=follow(c,up);assert.ok(walked.arrived);near(walked.walker.position.y,2.2,.01,'the walker ends upstairs');
 const down=findPath(c,above,below);assert.ok(down&&down.some(p=>p.z>4.6),'and down again');
});

test('the ends of a path are moved to somewhere a visitor can stand',()=>{
 const c=hall().box(5,FLOOR,0,5.1,3,8).box(0,FLOOR,0,10,3,.1).box(2,FLOOR,5,2.4,1,5.4).build(),from={x:1,y:FLOOR,z:2};
 // a click on the wall, 1 m up: the floor at its foot
 const wall=findPath(c,from,{x:5,y:1.2,z:3});near(wall.at(-1).x,4.75,.06,'a capsule radius from the wall');near(wall.at(-1).z,3,.06,'opposite the click');assert.equal(wall.at(-1).y,FLOOR);
 // a click on top of a post too small to stand on: the floor beside it
 const post=findPath(c,from,{x:2.2,y:1,z:5.2}),end=post.at(-1);assert.equal(end.y,FLOOR);
 assert.ok(Math.max(Math.abs(end.x-2.2),Math.abs(end.z-5.2))<.6&&!(end.x>1.8&&end.x<2.6&&end.z>4.8&&end.z<5.6),'beside the post: '+show(post));
 // a visitor pressed into a corner, where the cell under them has no room
 const corner=new VoxelWalker(c);corner.teleport(4.5,FLOOR,.5);for(let i=0;i<120;i++)corner.update(1/60,{moveX:2,moveZ:-2});
 near(corner.position.x,4.8,.002,'against one wall');near(corner.position.z,.3,.002,'and the other');
 const out=findPath(c,corner.position,{x:1,y:FLOOR,z:6});assert.ok(out,'a path starts from there');assert.deepEqual(out[0],{x:corner.position.x,y:FLOOR,z:corner.position.z});
 // nowhere to stand within reach of the click
 assert.equal(findPath(c,from,{x:5.05,y:2.9,z:3}),null,'near the top of a 3 m wall');assert.equal(findPath(c,from,{x:20,y:FLOOR,z:3}),null,'outside the grid');
 assert.equal(findPath(c,{x:1,y:2.5,z:2},{x:3,y:FLOOR,z:3}),null,'from mid-air well above the floor');
 // a wider snap reaches the floor from further inside an obstacle
 const big=hall().box(4,FLOOR,2,6,1.5,4).build();assert.equal(findPath(big,from,{x:5,y:1,z:3}),null,'the middle of a 2 m block');assert.ok(findPath(big,from,{x:5,y:1,z:3},{snap:1.5}),'with a 1.5 m snap');
});

test('the search stops at its budget',()=>{
 const c=hall(20,3,20).box(10,FLOOR,0,10.1,3,19).build(),from={x:9,y:FLOOR,z:1},to={x:11,y:FLOOR,z:1};
 // the target is 2 m away behind a wall whose only opening is 18 m off
 const counted=()=>{let reads=0;const solid=c.isVoxelSolid.bind(c),block=c.readBlock.bind(c);c.isVoxelSolid=(x,y,z)=>{reads++;return solid(x,y,z);};c.readBlock=(x,y,z,out)=>{reads++;block(x,y,z,out);};return ()=>{delete c.isVoxelSolid;delete c.readBlock;return reads;};};
 let done=counted();assert.ok(findPath(c,from,to,{maxNodes:100000}),'found with a generous budget');const full=done();
 done=counted();assert.equal(findPath(c,from,to,{maxNodes:500}),null,'given up at 500 places');const capped=done();
 assert.ok(capped<full/8,`a budget of 500 does a fraction of the work: ${capped} voxel reads against ${full}`);
 // each place expanded costs its eight neighbours at most
 done=counted();findPath(c,from,to,{maxNodes:50});const fifty=done();done=counted();findPath(c,from,to,{maxNodes:100});const hundred=done();
 assert.ok(hundred<fifty*3,'the work grows with the budget, not faster');
 assert.equal(findPath(c,from,to,{maxNodes:0}),null);
 // the default budget finds this one, and a coarser lattice finds it in less work
 done=counted();assert.ok(findPath(c,from,to));const fine=done();done=counted();assert.ok(findPath(c,from,to,{cell:.2}));assert.ok(done()<fine/2,'a 0.2 m lattice');
});

test('a narrow doorway needs a lattice as fine as the voxels',()=>{
 // 0.45 m wide for a 0.4 m capsule: the middle of the capsule fits on a band 5 cm wide
 const c=hall().box(5,FLOOR,0,5.1,3,8).carve(5,FLOOR,3.75,5.1,2.4,4.2).build(),from={x:2,y:FLOOR,z:4},to={x:8,y:FLOOR,z:4};
 const path=findPath(c,from,to,{cell:.05});assert.ok(path,'found on a 5 cm lattice');assert.ok(follow(c,path).arrived,'and the walker fits');
});

test('a teleport target is the floor the ray reaches, or the foot of the wall it hits',()=>{
 const c=hall().box(5,FLOOR,0,5.1,3,8).box(1,FLOOR,5,3,1,7).box(7,FLOOR,1,7.1,1,7).box(8,1.4,0,10,1.5,8).build(),eye={x:2,y:1.7,z:2};
 const aim=(x,y,z,from=eye,reach=20)=>teleportTarget(c,from,{x:x-from.x,y:y-from.y,z:z-from.z},reach);
 // the floor
 const floor=aim(3,FLOOR,3);assert.equal(floor.valid,true);near(floor.x,3,1e-9,'x');assert.equal(floor.y,FLOOR);near(floor.z,3,1e-9,'z');assert.deepEqual(floor.normal,{x:0,y:1,z:0});
 // the top of a box 2 m square, seen from above
 const table=aim(2,1,6,{x:2,y:2.5,z:3});assert.equal(table.valid,true);near(table.y,1,1e-12,'on the box');
 // a wall at chest height: the floor in front of it
 const wall=aim(5,1.2,2);assert.equal(wall.valid,true);near(wall.x,5-.25,1e-9,'a radius and a voxel from the wall');assert.equal(wall.y,FLOOR);near(wall.z,2,.01,'opposite the hit');assert.deepEqual(wall.normal,{x:0,y:1,z:0});
 assert.ok(standable(c,wall.x,wall.y,wall.z),'and a visitor can stand there');
 // high on a 3 m wall: not a place, but the ray's end is reported with the wall's normal
 const high=aim(5,2.6,2);assert.equal(high.valid,false);near(high.x,5,1e-9,'the hit');near(high.y,2.6,.01,'its height');near(high.normal.x,-1,1e-12,'facing back');
 // open air: nothing within reach
 const air=aim(2,10,2);assert.equal(air.valid,false);near(air.y,1.7+20,1e-9,'the end of the ray');assert.deepEqual(air.normal,{x:0,y:1,z:0});
 assert.equal(aim(3,FLOOR,3,eye,.5).valid,false,'the floor is out of reach of a short ray');
 // the top of a wall 10 cm thick, from above: too narrow to stand on
 const edge=aim(7.05,1,4,{x:6,y:2.5,z:4});assert.equal(edge.valid,false);near(edge.y,1,1e-9,'the ray did reach the top');assert.deepEqual(edge.normal,{x:0,y:1,z:0});
 // the floor under a shelf 1.2 m up, and the underside of the shelf from below
 assert.equal(aim(9,FLOOR,4,{x:7.5,y:.8,z:4}).valid,false,'no headroom under the shelf');
 const ceiling=aim(9,1.4,4,{x:9,y:.5,z:4});assert.equal(ceiling.valid,false);near(ceiling.normal.y,-1,1e-12,'a ceiling');
 // pointing at the floor right beside a wall, too close to stand: the nearest place clear of it
 const beside=aim(4.95,FLOOR,2);assert.equal(beside.valid,true);near(beside.x,4.8,.002,'moved a radius from the wall');near(beside.z,2,1e-9,'straight out');assert.ok(standable(c,beside.x,beside.y,beside.z));
 // no direction, no reach
 assert.equal(teleportTarget(c,eye,{x:0,y:0,z:0},20).valid,false);assert.equal(teleportTarget(c,eye,{x:0,y:-1,z:0},0).valid,false);
 // a smaller visitor may stand under the shelf
 assert.equal(teleportTarget(c,{x:7.5,y:.8,z:4},{x:1.5,y:-.6,z:0},20,{height:1,radius:.15}).valid,true);
});

test('a slope is a teleport target and part of a path',()=>{
 // rising 1 m over 2 m
 const c=hall(8,4,4).where((x,y)=>x>3&&y<FLOOR+Math.min(1,(x-3)/2)).build();
 const target=teleportTarget(c,{x:1,y:1.7,z:2},{x:3,y:-1,z:0},20);assert.equal(target.valid,true);near(target.y,FLOOR+(target.x-3)/2,.051,'on the slope');assert.ok(target.normal.y>.7,'facing up');
 const path=findPath(c,{x:1,y:FLOOR,z:2},{x:7,y:FLOOR+1,z:2});assert.ok(path);near(path.at(-1).y,FLOOR+1,1e-12,'to the top');assert.ok(follow(c,path).arrived);
});

test('on collision written by splat-transform there is a path round the post and none out of the room',async()=>{
 const directory=new URL('./fixtures/voxel/',import.meta.url);
 const c=parseVoxelCollision(JSON.parse(await fs.readFile(new URL('carved.voxel.json',directory),'utf8')),await fs.readFile(new URL('carved.voxel.bin',directory)));
 const start=standable(c,-1.5,.5,-1.5,undefined,{maxDrop:2}),end=standable(c,1.9,.5,-1.2,undefined,{maxDrop:2});
 assert.ok(start&&end,'both ends are on the scanned floor');near(start.y,.1,.11,'floor height');
 // the post stands at (1.2, -1.2), between the two
 const path=findPath(c,start,end);assert.ok(path&&path.length>=3,'round the post: '+show(path));assert.ok(follow(c,path).arrived);
 assert.equal(findPath(c,start,{x:0,y:.1,z:1.9}),null,'beyond the closed wall');
 const target=teleportTarget(c,{x:0,y:1.6,z:-1.5},{x:.3,y:-1,z:.4},10);assert.equal(target.valid,true);near(target.y,start.y,1e-12,'a teleport target on the same floor');
});
