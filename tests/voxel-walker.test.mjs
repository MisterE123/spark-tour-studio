// The walking capsule on small scenes where the right outcome is plain.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {VoxelWalker} from '../shared/voxel/walker.mjs';
import {parseVoxelCollision} from '../shared/voxel/collision.mjs';
import {standable} from '../shared/voxel/floor.mjs';
import {voxelScene,walk,random} from './voxel-fixture.mjs';

const near=(actual,expected,tolerance,label)=>assert.ok(Math.abs(actual-expected)<=tolerance,`${label}: ${actual} should be within ${tolerance} of ${expected}`);
const FLOOR=.2;
/** A floor 0.2 m thick under a room `x` by `z` metres and `y` high, to add things to. */
const hall=(x=8,y=3,z=4)=>voxelScene({size:[x,y,z]}).box(0,0,0,x,FLOOR,z);
const standing=(collision,x,z,options)=>{const walker=new VoxelWalker(collision,options);walker.teleport(x,FLOOR,z);walk(walker,.5);return walker;};

test('a walker put above a floor lands on it and stands still',()=>{
 const walker=new VoxelWalker(hall().build());
 walker.teleport(1,FLOOR+.4,2);assert.equal(walker.held,false);assert.equal(walker.grounded,false);
 walk(walker,1);
 near(walker.position.y,FLOOR,1e-3,'feet on the floor');assert.equal(walker.grounded,true);
 near(walker.eye.y-walker.position.y,1.5,1e-12,'eye height');assert.deepEqual([walker.eye.x,walker.eye.z],[walker.position.x,walker.position.z]);
 const before={...walker.position};walk(walker,5);
 near(Math.hypot(walker.position.x-before.x,walker.position.y-before.y,walker.position.z-before.z),0,1e-6,'no drift');
 near(Math.hypot(walker.velocity.x,walker.velocity.y,walker.velocity.z),0,1e-6,'at rest');
});

test('walking reaches the speed asked for and stops when asked to',()=>{
 const walker=standing(hall(40).build(),1,2);
 walk(walker,1,{moveX:2});near(walker.velocity.x,2,.01,'speed');near(walker.velocity.z,0,1e-9,'straight');
 const x=walker.position.x;walk(walker,2,{moveX:2});near(walker.position.x-x,4,.02,'distance covered in two seconds');
 walk(walker,1);near(walker.velocity.x,0,.01,'stopped');
 // a limit on the speed asked for
 const limited=standing(hall(40).build(),1,2,{maxSpeed:3});walk(limited,2,{moveX:30,moveZ:0});near(limited.velocity.x,3,.01,'limited speed');
});

test('a 15 cm step is walked up and down without touching it, and the eye moves smoothly',()=>{
 const walker=standing(hall().box(4,FLOOR,0,6,FLOOR+.15,4).build(),2,2);
 let last=walker.eye.y,jerk=0,top=0;
 walk(walker,3,{moveX:2},w=>{jerk=Math.max(jerk,Math.abs(w.eye.y-last));last=w.eye.y;if(w.position.x>4.6&&w.position.x<5.4)top=Math.max(top,w.position.y);});
 near(top,FLOOR+.15,.005,'on top of the step');
 assert.ok(walker.position.x>7,'and over it: x = '+walker.position.x);near(walker.position.y,FLOOR,.005,'back on the floor');assert.equal(walker.grounded,true);
 assert.ok(jerk<.03,'the eye never moves more than 3 cm in a frame: '+jerk);
});

test('the step the walker climbs is its hover height: lower is always climbed, much higher never',()=>{
 for(const [height,climbs]of [[.05,true],[.2,true],[.45,false],[1,false]]){
  const walker=standing(hall().box(4,FLOOR,0,8,FLOOR+height,4).build(),2,2);walk(walker,4,{moveX:1.5});
  if(climbs){assert.ok(walker.position.x>5,`a ${height} m step is climbed`);near(walker.position.y,FLOOR+height,.005,`standing on the ${height} m step`);}
  else{near(walker.position.x,4-.2,.01,`a ${height} m ledge stops the walker`);near(walker.position.y,FLOOR,.005,'which stays on the floor');}
 }
 // a taller visitor, or one set to step higher, has a larger hover
 const high=standing(hall().box(4,FLOOR,0,8,FLOOR+.45,4).build(),2,2,{hover:.5});walk(high,4,{moveX:1.5});
 assert.ok(high.position.x>5,'a 0.5 m hover climbs 0.45 m');near(high.position.y,FLOOR+.45,.005,'and stands on it');
});

test('a ramp is walked up, and one too steep is not',()=>{
 // rising 1 m over 2 m, as stairs a voxel high
 const gentle=standing(hall(8,4).where((x,y)=>x>3&&y<FLOOR+Math.min(1,(x-3)/2)).build(),2,2);
 // climbing at 1 m/s the damped spring trails the slope by about 7 cm, well inside the 20 cm hover
 walk(gentle,2.5,{moveX:2},w=>{if(w.position.x>3.3&&w.position.x<4.7)near(w.position.y,FLOOR+(w.position.x-3)/2,.12,'feet follow the slope at x = '+w.position.x.toFixed(2));});
 assert.ok(gentle.position.x>6,'over the top: x = '+gentle.position.x);near(gentle.position.y,FLOOR+1,.005,'on the upper level');
 // rising 2 m over 1 m
 const steep=standing(hall(8,4).where((x,y)=>x>3&&y<FLOOR+Math.min(2,(x-3)*2)).build(),2,2);
 walk(steep,4,{moveX:2});assert.ok(steep.position.x<3.2&&steep.position.y<FLOOR+.5,`a 63 degree slope is a wall: ${steep.position.x}, ${steep.position.y}`);
});

test('the edge of a platform is level ground, and a ramp with an open side can be climbed along its edge',()=>{
 // a platform 0.5 m above the floor; the walker goes along its edge with one rim point over the drop
 const platform=hall().box(0,FLOOR,0,8,FLOOR+.5,2).build(),walker=new VoxelWalker(platform);
 walker.teleport(1,FLOOR+.5,1.95);walk(walker,.5);
 let lowest=Infinity;walk(walker,3,{moveX:2},w=>{lowest=Math.min(lowest,w.position.y);});
 // upstream averages in the ray that sees the floor below, which would put the walker 10 cm lower here
 near(lowest,FLOOR+.5,.005,'no sinking towards the lower level');assert.ok(walker.position.x>6);
 // stepping off sideways is still a drop
 walk(walker,1.5,{moveX:-1,moveZ:1.5});near(walker.position.y,FLOOR,.005,'down on the floor');assert.ok(walker.position.z>2.2);
 // a ramp 1 m wide rising 1.5 m over 3 m, climbed along its open side
 const ramp=hall(8,4).where((x,y,z)=>z<1&&x>2&&y<FLOOR+Math.min(1.5,(x-2)/2)).build(),climber=new VoxelWalker(ramp);
 climber.teleport(1,FLOOR,.97);walk(climber,4,{moveX:1.5});
 assert.ok(climber.position.x>5.5,'reached the top: x = '+climber.position.x);near(climber.position.y,FLOOR+1.5,.005,'on the upper level');
});

test('a wall stops the walker a radius away, without lifting it, and it slides along',()=>{
 const collision=hall().box(4,FLOOR,0,4.05,3,4).build(),walker=standing(collision,2,1);
 let highest=0;walk(walker,3,{moveX:2},w=>{highest=Math.max(highest,w.position.y);});
 near(walker.position.x,4-.2,.002,'a radius from the wall');near(walker.velocity.x,0,.01,'no speed into the wall');
 // upstream's ground probe counts the rim ray that starts in the wall as ground and lifts the capsule 5 cm here
 near(highest,FLOOR,.002,'touching a wall does not lift the walker');assert.equal(walker.grounded,true);
 walk(walker,1.5,{moveX:2,moveZ:1});
 near(walker.position.x,4-.2,.002,'still against the wall');near(walker.position.z,1+1.5-.1,.03,'and moved along it at the speed asked for, less the start');
});

test('a 0.6 m doorway lets the walker through, at an angle too, and a 0.3 m gap does not',()=>{
 const doorway=width=>hall().box(4,FLOOR,0,4.1,3,4).carve(4,FLOOR,2-width/2,4.1,2.4,2+width/2).build();
 const straight=standing(doorway(.6),2,2);walk(straight,3,{moveX:2});assert.ok(straight.position.x>6,'straight through: x = '+straight.position.x);
 // heading for the wall beside the opening and steering at it only a little
 const oblique=standing(doorway(.6),2,1.2);walk(oblique,6,{moveX:2,moveZ:.5},w=>w.position.x<5);assert.ok(oblique.position.x>=5,'slides along the wall into the doorway: x = '+oblique.position.x);
 near(oblique.position.y,FLOOR,.005,'on the floor all the way');
 const narrow=standing(doorway(.3),2,2);walk(narrow,3,{moveX:2});assert.ok(narrow.position.x<4,'a gap narrower than the capsule stops it: x = '+narrow.position.x);
 // a doorway too low for the capsule (1.6 m) stops it; a smaller visitor walks under
 const low=hall().box(4,FLOOR,0,4.1,3,4).carve(4,FLOOR,1.5,4.1,FLOOR+1.2,2.5).build();
 const tall=standing(low,2,2);walk(tall,3,{moveX:2});assert.ok(tall.position.x<4,'too tall for the opening');
 const small=standing(low,2,2,{height:1,radius:.15});walk(small,3,{moveX:2});assert.ok(small.position.x>6,'a 1 m visitor fits: x = '+small.position.x);
 assert.equal(small.options.hover,.125);near(small.eye.y-small.position.y,1-.125/2,1e-12,'sizes follow the height');
});

test('walking off a ledge falls and lands on the floor below',()=>{
 const walker=standing(hall(8,5).box(0,FLOOR,0,4,FLOOR+2,4).build(),3,2);
 walker.teleport(3,FLOOR+2,2);walk(walker,.5);near(walker.position.y,FLOOR+2,.002,'on the ledge');
 let airborne=0,fastest=0;walk(walker,2,{moveX:2},w=>{if(!w.grounded)airborne++;fastest=Math.min(fastest,w.velocity.y);});
 assert.ok(airborne>25&&airborne<50,'in the air for about 0.6 s: '+airborne+' frames');assert.ok(fastest<-5,'falling at speed: '+fastest);
 near(walker.position.y,FLOOR,.002,'landed');assert.equal(walker.grounded,true);assert.equal(walker.held,false);near(walker.velocity.y,0,.01,'and at rest');
 assert.ok(walker.position.x>4.2,'beyond the ledge');
});

test('no speed takes the walker through a wall one voxel thick, or a fall through a floor one voxel thick',()=>{
 const collision=hall(8,3,4).box(4,FLOOR,0,4.05,3,4).build();
 for(const speed of [10,100,1000])for(const dt of [1/60,1/30,.5]){
  const walker=standing(collision,2,2);
  for(let i=0;i<60;i++)walker.update(dt,{moveX:speed});
  assert.ok(walker.position.x<=4-.2+.002,`at ${speed} m/s with ${dt.toFixed(4)} s frames the walker is at x = ${walker.position.x}`);assert.equal(walker.held,false);
 }
 // diagonally into a corner
 const corner=standing(hall(8,3,4).box(4,FLOOR,0,4.05,3,4).box(0,FLOOR,3,8,3,3.05).build(),2,2);walk(corner,2,{moveX:200,moveZ:200});
 assert.ok(corner.position.x<=3.802&&corner.position.z<=2.802,`held by the corner: ${corner.position.x}, ${corner.position.z}`);
 // a 30 m drop onto a floor a single voxel thick, with nothing under it
 const shaft=voxelScene({size:[4,34,2]}).box(0,1,0,4,1.05,2).box(.5,31,.5,1.5,31.05,1.5).build(),faller=new VoxelWalker(shaft,{floorSearch:40});
 faller.teleport(1,31.05,1);walk(faller,.5);near(faller.position.y,31.05,.002,'on the top platform');
 let fastest=0;walk(faller,1,{moveX:1.5});walk(faller,5,{},w=>{fastest=Math.min(fastest,w.velocity.y);});
 assert.ok(fastest<-20,'the fall is fast: '+fastest);near(faller.position.y,1.05,.002,'and stops on the thin floor');assert.equal(faller.grounded,true);
});

test('a jump rises, comes down, and needs the button released before the next',()=>{
 const walker=standing(hall().build(),2,2);
 let peak=0,jumps=0,wasGrounded=true;
 walk(walker,3,{jump:true},w=>{peak=Math.max(peak,w.position.y-FLOOR);if(wasGrounded&&!w.grounded)jumps++;wasGrounded=w.grounded;});
 near(peak,4*4/(2*9.8),.05,'height of a 4 m/s jump');assert.equal(jumps,1,'holding the button jumps once');
 near(walker.position.y,FLOOR,.002,'landed');assert.equal(walker.grounded,true);
 walk(walker,.1);walk(walker,1.5,{jump:true},w=>{if(wasGrounded&&!w.grounded)jumps++;wasGrounded=w.grounded;});assert.equal(jumps,2,'released and pressed again');
 // a press shorter than a simulation step is not lost
 walk(walker,.5);walker.update(.004,{jump:true});walker.update(.004);walk(walker,.2);assert.ok(walker.position.y>FLOOR+.3,'a tap between steps still jumps');
 // a ceiling 1.9 m above the floor stops a 1.6 m visitor's jump at 0.3 m
 const low=standing(hall().box(0,FLOOR+1.9,0,8,FLOOR+2,4).build(),2,2);peak=0;walk(low,2,{jump:true},w=>{peak=Math.max(peak,w.position.y-FLOOR);});
 near(peak,.3,.01,'head against the ceiling');near(low.position.y,FLOOR,.002,'and back down');
 // jumping forward onto a ledge too high to step on
 const ledge=standing(hall().box(4,FLOOR,0,8,FLOOR+.6,4).build(),3,2);walk(ledge,.25,{moveX:2});walk(ledge,1.5,{moveX:2,jump:true});
 near(ledge.position.y,FLOOR+.6,.005,'jumped onto a 0.6 m ledge');
 const none=standing(hall().build(),2,2,{jumpSpeed:0});walk(none,1,{jump:true});near(none.position.y,FLOOR,.002,'a jump speed of zero disables jumping');
});

test('the same walk comes out the same at any frame rate',()=>{
 const collision=hall().box(4,FLOOR,0,6,FLOOR+.15,4).box(6.5,FLOOR,0,6.55,3,1.5).build(),ends=[];
 for(const rate of [60,30,144,90,17]){
  const walker=new VoxelWalker(collision);walker.teleport(2,FLOOR,1);
  for(let i=0;i<rate*3;i++)walker.update(1/rate,{moveX:1.6,moveZ:i<rate?0:.4});
  ends.push({...walker.position});
 }
 for(const end of ends.slice(1)){near(end.x,ends[0].x,.03,'x');near(end.y,ends[0].y,.005,'y');near(end.z,ends[0].z,.03,'z');}
 // a frame of several seconds runs at most ten steps and does not throw the walker forward
 const walker=standing(collision,2,3);walker.update(30,{moveX:2});assert.ok(walker.position.x<2.4,'a long pause is not replayed: x = '+walker.position.x);
 // the position shown moves between steps
 const smooth=standing(collision,2,3);walk(smooth,1,{moveX:2});const a=smooth.position.x;smooth.update(1/240,{moveX:2});const b=smooth.position.x;smooth.update(1/240,{moveX:2});
 assert.ok(b>a&&smooth.position.x>b,'each quarter step advances the displayed position');
});

test('collision is held while the capsule is inside geometry, and takes over when it is out',()=>{
 const collision=hall().box(4,FLOOR,0,5,3,4).build(),walker=new VoxelWalker(collision);
 walker.teleport(4.5,FLOOR,2);assert.equal(walker.held,true,'inside a 1 m wall');assert.equal(walker.grounded,true);
 walk(walker,.4,{moveX:-2});assert.equal(walker.held,true,'still inside');near(walker.position.y,FLOOR,1e-9,'on the level it was put');
 walk(walker,1,{moveX:-2});assert.equal(walker.held,false,'out of the wall');assert.ok(walker.position.x<3.8);
 walk(walker,2,{moveX:2});near(walker.position.x,3.8,.002,'and now the wall is solid');
 // a capsule that only clips a surface is moved clear and not held
 walker.teleport(3.9,FLOOR,2);assert.equal(walker.held,false);near(walker.position.x,3.8,1e-6,'pushed out of the wall it clipped');
 walker.teleport(2,FLOOR-.3,2);assert.equal(walker.held,false,'feet a little under the floor');walk(walker,1);near(walker.position.y,FLOOR,.002,'raised onto it');
});

test('collision is held over a void and outside the collision area, so the walker never falls out of the scene',()=>{
 // a platform at the top of a 14 m grid: nothing within 10 m below its edge
 const tower=voxelScene({size:[6,14,4]}).box(0,12,0,3,12.2,4).build(),walker=new VoxelWalker(tower);
 walker.teleport(2,12.2,2);walk(walker,.5);assert.equal(walker.held,false);near(walker.position.y,12.2,.002,'on the platform');
 walk(walker,2,{moveX:2});assert.equal(walker.held,true,'past the edge there is nothing to land on');near(walker.position.y,12.2,.01,'so it walks on level');assert.ok(walker.position.x>5);
 walk(walker,1.7,{moveX:-2});assert.equal(walker.held,false,'back over the platform');near(walker.position.y,12.2,.002,'standing on it again');
 // a floor that ends at the edge of the grid: the grid's face is a wall
 const edge=standing(hall(4).build(),3,2);walk(edge,2,{moveX:2});near(edge.position.x,4-.2,.002,'a radius from the face');assert.equal(edge.held,false);near(edge.position.y,FLOOR,.002,'on the floor');
 walk(edge,1,{moveX:2,moveZ:1});near(edge.position.x,3.8,.002,'still at the face');assert.ok(edge.position.z>2.5,'sliding along it');
 // put outside the grid, the walker is held, and walks in
 const outside=new VoxelWalker(hall(4).build());outside.teleport(6,FLOOR,2);assert.equal(outside.held,true);
 walk(outside,2,{moveX:-2});assert.equal(outside.held,false,'engaged once inside');near(outside.position.y,FLOOR,.002,'on the floor');
 walk(outside,3,{moveX:2});near(outside.position.x,3.8,.002,'and does not leave again');
 // the top face is a ceiling: a jump under a grid that ends just above the head goes nowhere
 const low=standing(voxelScene({size:[4,2,4]}).box(0,0,0,4,FLOOR,4).build(),2,2);let top=0;assert.equal(low.held,false);
 walk(low,1,{jump:true},w=>{top=Math.max(top,w.position.y);});near(top,FLOOR+.2,.002,'the jump ends where the capsule meets the top face');
 // a drop within reach is a fall, not a hold
 const drop=voxelScene({size:[6,14,4]}).box(0,12,0,3,12.2,4).box(0,3,0,6,3.2,4).build(),faller=new VoxelWalker(drop);
 faller.teleport(2,12.2,2);walk(faller,1,{moveX:2});walk(faller,3);assert.equal(faller.held,false);near(faller.position.y,3.2,.002,'fell 9 m to the floor below');
});

test('a walker with no collision yet stands on its own level, and engages when collision arrives',()=>{
 const walker=new VoxelWalker(null);walker.teleport(2,FLOOR+.3,2);
 assert.equal(walker.held,true);assert.equal(walker.collision,null);
 walk(walker,1,{moveX:2});near(walker.position.y,FLOOR+.3,1e-9,'level');assert.ok(walker.position.x>3.5);
 walker.collision=hall().box(6,FLOOR,0,6.05,3,4).build();
 assert.equal(walker.held,false,'there is room and a floor here');walk(walker,2,{moveX:2});
 near(walker.position.y,FLOOR,.002,'dropped onto the floor');near(walker.position.x,5.8,.002,'and stopped by the wall');
 walker.collision=null;walk(walker,1,{moveX:2});assert.ok(walker.position.x>6.5,'without collision again it walks on');assert.equal(walker.held,true);
});

test('the capsule can be resized while walking',()=>{
 const collision=hall().box(4,FLOOR+1,0,4.1,3,4).build(),walker=standing(collision,2,2);
 walk(walker,2,{moveX:2});assert.ok(walker.position.x<4,'a beam 1 m above the floor stops a 1.6 m visitor');
 walker.configure({height:.8,radius:.1});assert.deepEqual([walker.options.height,walker.options.radius,walker.options.hover],[.8,.1,.1]);
 walk(walker,2,{moveX:2});assert.ok(walker.position.x>5,'a 0.8 m visitor walks under it');near(walker.position.y,FLOOR,.002,'feet stay on the floor');
 walker.teleport(4.05,FLOOR,2);walker.configure({height:1.6,radius:.2});assert.equal(walker.held,true,'grown under the beam, where it no longer fits');
 walk(walker,1,{moveX:2});assert.equal(walker.held,false,'until it has walked out');
 // nonsense sizes fall back to something usable
 const odd=new VoxelWalker(collision,{height:-1,radius:5,hover:NaN});assert.deepEqual([odd.options.height,odd.options.radius,odd.options.hover],[1.6,.8,0]);
});

test('random walking, running and jumping in cluttered rooms never leaves the room or ends inside anything',()=>{
 const rnd=random(8),out={x:0,y:0,z:0};
 for(let room=0;room<6;room++){
  const scene=hall(10,4,10).box(0,FLOOR,0,10,4,.1).box(0,FLOOR,9.9,10,4,10).box(0,FLOOR,0,.1,4,10).box(9.9,FLOOR,0,10,4,10);
  for(let i=0;i<16;i++){const x=.5+rnd()*8,z=.5+rnd()*8;scene.box(x,FLOOR,z,x+.1+rnd()*1.5,FLOOR+[.05,.1,.15,.2,.3,.5,1,2.5][Math.floor(rnd()*8)],z+.1+rnd()*1.5);}
  if(room%3===0)scene.box(0,2,0,10,2.1,10); // a ceiling low enough to jump into
  const collision=scene.build(),walker=new VoxelWalker(collision),frame=[1/60,1/72,1/90,1/30,1/120][room%5];
  let start=null;while(!start)start=standable(collision,.3+rnd()*9.4,FLOOR,.3+rnd()*9.4);
  walker.teleport(start.x,start.y,start.z);
  let moveX=0,moveZ=0,jump=false;
  for(let i=0;i<1200;i++){
   if(i%45===0){const heading=rnd()*Math.PI*2,speed=[0,1.5,2,4,8,30][Math.floor(rnd()*6)];moveX=Math.cos(heading)*speed;moveZ=Math.sin(heading)*speed;jump=rnd()<.3;}
   walker.update(frame,{moveX,moveZ,jump});
   const p=walker.position,o=walker.options,where=`room ${room}, frame ${i}: ${p.x}, ${p.y}, ${p.z}`;
   assert.ok(Number.isFinite(p.x+p.y+p.z),where);assert.equal(walker.held,false,where);
   assert.ok(p.x>.25&&p.x<9.75&&p.z>.25&&p.z<9.75,'inside the walls at '+where);assert.ok(p.y>FLOOR-.02&&p.y<4,'above the floor at '+where);
   // between two steps the capsule may still overlap what the second step pushes it out of, by a little
   if(collision.queryCapsule(p.x,p.y+(o.hover+o.height)/2,p.z,(o.height-o.hover)/2-o.radius,o.radius,out))assert.ok(Math.hypot(out.x,out.y,out.z)<.05,'not inside anything at '+where);
  }
 }
});

test('on collision written by splat-transform the walker stays in the carved room',async()=>{
 const directory=new URL('./fixtures/voxel/',import.meta.url);
 const collision=parseVoxelCollision(JSON.parse(await fs.readFile(new URL('carved.voxel.json',directory),'utf8')),await fs.readFile(new URL('carved.voxel.bin',directory)));
 const walker=new VoxelWalker(collision);walker.teleport(0,.5,-1);assert.equal(walker.held,false);walk(walker,1);
 near(walker.position.y,.1,.11,'on the scanned floor');assert.equal(walker.grounded,true);
 // every way out is a wall: the room is about 4 m square around the origin, closed at z = 1
 for(const [moveX,moveZ]of [[3,0],[-3,0],[0,3],[0,-3],[3,3],[-3,-3]]){
  walker.teleport(0,walker.position.y,-1);walk(walker,5,{moveX,moveZ});
  assert.equal(walker.held,false);assert.ok(Math.abs(walker.position.x)<2.3&&walker.position.z>-2.3&&walker.position.z<1,`walking ${moveX},${moveZ} ends inside at ${walker.position.x.toFixed(2)}, ${walker.position.z.toFixed(2)}`);
  near(walker.position.y,.1,.11,'still on the floor');
 }
});
