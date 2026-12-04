// Placing a visitor, the teleport arc, and the surface shown to an author.
import test from 'node:test';
import assert from 'node:assert/strict';
import {nearestStandable,findRoute,clickRoute} from '../shared/voxel/placement.mjs';
import {findPath} from '../shared/voxel/floor.mjs';
import {VoxelWalker} from '../shared/voxel/walker.mjs';
import {traceTeleportArc,walkTeleportArc,flyTeleportArc,TELEPORT_ARC,TELEPORT_ARC_POINTS} from '../shared/voxel/teleport-arc.mjs';
import {voxelSurface,voxelSurfaceSteps} from '../shared/voxel/surface.mjs';
import {standable} from '../shared/voxel/floor.mjs';
import {voxelScene,random} from './voxel-fixture.mjs';

const near=(actual,expected,tolerance,label)=>assert.ok(Math.abs(actual-expected)<=tolerance,`${label}: ${actual} should be within ${tolerance} of ${expected}`);
const FLOOR=.2;
const hall=(x=10,y=4,z=8)=>voxelScene({size:[x,y,z]}).box(0,0,0,x,FLOOR,z);

test('a visitor is put on the floor under a point, or at the nearest place to stand around it',()=>{
 // a wall across x = 4, a table, and an upper storey over the far end
 const c=hall().box(4,FLOOR,0,4.2,3,8).box(1,FLOOR,1,1.3,.9,1.3).box(6,2,0,10,2.2,8).build();
 assert.deepEqual(nearestStandable(c,{x:2.5,y:1.7,z:4}),{x:2.5,y:FLOOR,z:4},'straight below an eye');
 near(nearestStandable(c,{x:2.5,y:FLOOR,z:4}).y,FLOOR,1e-12,'a point on the floor');near(nearestStandable(c,{x:2.5,y:FLOOR-.2,z:4}).y,FLOOR,1e-12,'and one a little under it');
 // over the table, whose top is too small to stand on, the floor beside it is found
 const beside=nearestStandable(c,{x:1.15,y:1.7,z:1.15});assert.ok(beside);near(beside.y,FLOOR,1e-12,'the floor, not the table');assert.ok(Math.hypot(beside.x-1.15,beside.z-1.15)<=.8,'close to the table');
 // inside the wall: the nearest floor beside it, on one side or the other
 const out=nearestStandable(c,{x:4.1,y:1.7,z:4});assert.ok(out&&Math.abs(out.x-4.1)<=.5&&out.y===FLOOR);
 // between the storeys the lower one; above the upper one, that one
 near(nearestStandable(c,{x:8,y:1.7,z:4}).y,FLOOR,1e-12,'under the upper storey');near(nearestStandable(c,{x:8,y:3.7,z:4}).y,2.2,1e-12,'on it');
 // limits: the drop, the radius, and a further condition
 assert.equal(nearestStandable(c,{x:2.5,y:3.9,z:4},undefined,{maxDrop:3}),null,'the floor is further down than allowed');
 assert.equal(nearestStandable(c,{x:-2,y:1.7,z:4},undefined,{radius:1}),null,'out of reach of the grid');assert.ok(nearestStandable(c,{x:-2,y:1.7,z:4},undefined,{radius:3}),'within reach');
 const picky=nearestStandable(c,{x:2.5,y:1.7,z:4},undefined,{accept:feet=>feet.x<2});assert.ok(picky&&picky.x<2&&picky.x>1.5,'the nearest place that is accepted');
 assert.equal(nearestStandable(c,{x:2.5,y:1.7,z:4},undefined,{accept:()=>false}),null);
 // every answer is a place where the walker can stand
 const rnd=random(9);for(let i=0;i<300;i++){const p={x:rnd()*12-1,y:rnd()*4,z:rnd()*10-1},feet=nearestStandable(c,p);if(feet)assert.deepEqual(standable(c,feet.x,feet.y,feet.z),feet,`point ${i}`);}
});

const length=path=>path.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p.x-path[i].x,p.z-path[i].z),0);
/** Walk a path the way the app does: head for the next point, slow down at the end. */
function follow(collision,path,options){
 const walker=new VoxelWalker(collision,options);walker.teleport(path[0].x,path[0].y,path[0].z);
 let next=1,frames=0;const limit=Math.ceil((length(path)/2*1.5+3)*60);
 for(;next<path.length&&frames<limit;frames++){
  const dx=path[next].x-walker.position.x,dz=path[next].z-walker.position.z,distance=Math.hypot(dx,dz);
  if(distance<.15){next++;continue;}
  const speed=Math.min(2,distance*8);walker.update(1/60,{moveX:dx/distance*speed,moveZ:dz/distance*speed});
 }
 return {walker,arrived:next===path.length};
}

test('a click walks to the spot under the pointer, around what is in the way, or nowhere',()=>{
 // a waist-high wall across the room with a gap at its far end, a table, and a closed room in the corner
 const c=hall(12,4,10).box(6,FLOOR,0,6.2,1,8).box(2,FLOOR,2,2.3,.9,2.3).box(9,FLOOR,0,9.2,3,3).box(9,FLOOR,3,12,3,3.2).build();
 const capsule={height:1.8,radius:.2,hover:.3},feet={x:3,y:FLOOR,z:5},eye={x:3,y:1.9,z:5},toward=(x,y,z)=>({x:x-eye.x,y:y-eye.y,z:z-eye.z});
 // open floor: straight there
 const open=clickRoute(c,eye,toward(4.5,FLOOR,7),feet,capsule);assert.ok(open.path);near(open.point.x,4.5,.06,'the spot clicked');near(open.point.y,FLOOR,1e-12,'on the floor');
 assert.equal(open.path.length,2,'one straight leg');near(open.path.at(-1).x,open.point.x,1e-9,'the route ends at the spot');
 // behind the wall: through the doorway, never through the wall
 const behind=clickRoute(c,eye,toward(10,FLOOR,5),feet,capsule);
 assert.ok(behind.path,'a route around the wall');near(behind.point.x,10,.06,'the spot behind the wall, seen over it');assert.ok(length(behind.path)>9,'by the gap: '+length(behind.path).toFixed(1)+' m');
 for(const p of behind.path)assert.ok(p.x<5.8||p.x>6.4||p.z>8.2,'no point inside the wall');
 const walked=follow(c,behind.path,capsule);assert.equal(walked.arrived,true,'the walker follows it');near(walked.walker.position.x,behind.point.x,.2,'to the spot');assert.equal(walked.walker.held,false);
 // the face of the wall: the floor at its foot
 const face=clickRoute(c,eye,toward(6,.7,5),feet,capsule);assert.ok(face.path);near(face.point.y,FLOOR,1e-12,'the floor');assert.ok(face.point.x<5.8&&face.point.x>5.5,'in front of the wall');
 // the small table: the floor beside it
 const table=clickRoute(c,eye,toward(2.15,.9,2.15),feet,capsule);assert.ok(table.path,'a route to beside the table');near(table.path.at(-1).y,FLOOR,1e-12,'ending on the floor');assert.ok(Math.hypot(table.path.at(-1).x-2.15,table.path.at(-1).z-2.15)<.8);
 // inside the closed room: a place to stand, and no way to walk there
 const sealed=clickRoute(c,{x:10.5,y:3.5,z:1.5},{x:0,y:-1,z:0},feet,capsule);assert.equal(sealed.path,null);assert.ok(sealed.point);near(sealed.point.x,10.5,1e-9,'the spot is still reported, to mark it');near(sealed.point.y,FLOOR,1e-12,'on its floor');
 // the sky, and no direction at all
 assert.deepEqual(clickRoute(c,eye,{x:0,y:1,z:0},feet,capsule),{point:null,path:null});assert.deepEqual(clickRoute(c,eye,{x:0,y:0,z:0},feet,capsule),{point:null,path:null});
});

test('a route is found near at its shortest and far at a bounded cost',()=>{
 const rnd=random(7),big=voxelScene({size:[60,3,60]}).box(0,0,0,60,FLOOR,60);
 for(let i=0;i<300;i++){const x=2+rnd()*56,z=2+rnd()*56;big.box(x,FLOOR,z,x+.4+rnd(),2.5,z+.4+rnd());}
 // a closed room
 big.box(40,FLOOR,40,46,2.5,40.2).box(40,FLOOR,46,46.2,2.5,46.2).box(40,FLOOR,40,40.2,2.5,46).box(46,FLOOR,40,46.2,2.5,46.2).carve(42,FLOOR,42,44,2.5,44);
 const c=big.build(),capsule={height:1.8,radius:.2,hover:.3},start={x:3,y:FLOOR,z:3};
 const near8=findRoute(c,start,{x:9,y:FLOOR,z:7},capsule),shortest=findPath(c,start,{x:9,y:FLOOR,z:7},{capsule,maxNodes:Infinity});
 assert.ok(near8);near(length(near8),length(shortest),1e-9,'a near route is a shortest one');
 const far=findRoute(c,start,{x:57,y:FLOOR,z:57},capsule),best=findPath(c,start,{x:57,y:FLOOR,z:57},{capsule,maxNodes:Infinity});
 assert.ok(far,'76 m across a furnished hall');assert.ok(length(far)<length(best)*1.15,`not much longer than the shortest: ${length(far).toFixed(1)} against ${length(best).toFixed(1)} m`);
 assert.equal(follow(c,far,capsule).arrived,true,'and the walker follows it');
 // The best of three, with a wide limit: a busy machine slows one run, and the point is that the search stops, not how fast this machine is.
 let quickest=Infinity;for(let i=0;i<3;i++){const started=performance.now();assert.equal(findRoute(c,start,{x:43,y:FLOOR,z:43},capsule),null,'the closed room');quickest=Math.min(quickest,performance.now()-started);}
 assert.ok(quickest<1500,'a click with no route is answered quickly: '+quickest.toFixed(0)+' ms');
});

test('the teleport arc reaches about 10 m of level ground and scales with the visitor',()=>{
 const ground=(origin,direction,unit)=>{const arc=traceTeleportArc((from,along,length)=>{const t=(from.y)/-along.y;return along.y<0&&t>=0&&t<=length?{x:from.x+along.x*t,y:0,z:from.z+along.z*t}:null;},origin,direction,unit);return arc;};
 const reach=(degrees,height=1.1,unit=1)=>{const a=degrees*Math.PI/180,arc=ground({x:0,y:height*unit,z:0},{x:Math.cos(a),y:Math.sin(a),z:0},unit);assert.ok(arc.hit,`${degrees} degrees comes down`);return arc.hit.x;};
 near(reach(0),5.2,.15,'aimed level');near(reach(20),10.3,.3,'20 degrees up');near(reach(45),13.3,.3,'45 degrees up');near(reach(-45),1,.1,'aimed down');
 assert.ok(reach(20)>reach(10)&&reach(10)>reach(0),'the reach grows as the aim rises');
 near(reach(20,1.1,10),reach(20)*10,.01*reach(20)*10,'ten times the visitor, ten times the reach');near(reach(20,1.1,.25),reach(20)*.25,.01,'a quarter the size');
 // the points lie on the parabola, start at the controller and end at the hit
 const arc=ground({x:1,y:1.1,z:2},{x:0,y:.5,z:-1},1);assert.deepEqual([arc.points[0],arc.points[1],arc.points[2]].map(v=>+v.toFixed(5)),[1,1.1,2]);
 const end=(arc.count-1)*3;near(arc.points[end+1],0,1e-6,'the last point is on the ground');near(arc.points[end],1,1e-6,'in the plane of the aim');assert.ok(arc.count>10&&arc.count<=TELEPORT_ARC_POINTS);
 for(let i=1;i<arc.count-1;i++){const t=i*TELEPORT_ARC.step,v=TELEPORT_ARC.speed/Math.hypot(.5,1);near(arc.points[i*3+1],1.1+.5*v*t-.5*TELEPORT_ARC.gravity*t*t,1e-5,`height of point ${i}`);near(arc.points[i*3+2],2-v*t,1e-5,`distance of point ${i}`);}
 // nothing in the way: the arc ends in the air after its whole flight
 const free=traceTeleportArc(()=>null,{x:0,y:0,z:0},{x:1,y:0,z:0});assert.equal(free.hit,null);assert.equal(free.count,TELEPORT_ARC_POINTS);
 const none=traceTeleportArc(()=>null,{x:0,y:0,z:0},{x:0,y:0,z:0});assert.equal(none.count,1,'no direction, no arc');
 // a costly cast can be asked for fewer, longer chords of the same arc
 let casts=0;const coarse=traceTeleportArc((from,along,length)=>{casts++;const t=from.y/-along.y;return along.y<0&&t>=0&&t<=length?{x:from.x+along.x*t,y:0,z:from.z+along.z*t}:null;},{x:0,y:1.1,z:0},{x:Math.cos(.35),y:Math.sin(.35),z:0},1,5);
 assert.ok(coarse.hit&&casts<=25,'a fifth of the casts: '+casts);near(coarse.hit.x,reach(.35*180/Math.PI),.25,'landing within a chord\'s sag of the fine arc');
});

test('a walking teleport lands on floor that can be stood on, and nowhere else',()=>{
 // a wall with its top at 1.2 m across x = 6, a low platform under a ceiling beyond it
 const c=hall(12,4,8).box(6,FLOOR,0,6.2,1.2,8).box(9,FLOOR,0,12,1,8).box(9,2,0,12,2.2,8).build();
 const hand={x:2,y:1.1,z:4},aim=degrees=>({x:Math.cos(degrees*Math.PI/180),y:Math.sin(degrees*Math.PI/180),z:0});
 const level=walkTeleportArc(c,hand,aim(-5));assert.equal(level.hit,true);assert.equal(level.valid,true);near(level.target.y,FLOOR,1e-12,'feet on the floor');assert.ok(level.target.x>4&&level.target.x<5.8,'in front of the wall: '+level.target.x);
 assert.deepEqual(standable(c,level.target.x,level.target.y,level.target.z),level.target,'the target is a place to stand');
 // aimed up and far: the arc comes down on the floor beyond the wall, which a straight ray would never reach
 const beyond=walkTeleportArc(c,hand,aim(14));assert.equal(beyond.valid,true);assert.ok(beyond.target.x>6.4&&beyond.target.x<8.8,'over the wall onto the floor behind it: '+beyond.target.x);near(beyond.target.y,FLOOR,1e-12,'floor');
 const lobbed=walkTeleportArc(c,hand,aim(75));assert.equal(lobbed.valid,true,'thrown high, out of the open top of the grid and back in');assert.ok(lobbed.target.x>6.4&&lobbed.target.x<8.8,'onto the same floor: '+lobbed.target.x);
 // the platform beyond has 1 m of room under its ceiling
 let platform;for(let degrees=5;degrees<30&&!platform;degrees+=.1){const arc=walkTeleportArc(c,hand,aim(degrees));if(arc.hit&&Math.abs(arc.surface.y-1)<1e-6&&arc.surface.x>9.4)platform=arc;}
 assert.ok(platform,'some aim lands on the platform');assert.equal(platform.valid,false,'where there is no room to stand');
 // the top of the wall is 20 cm wide: not a place to stand
 let top;for(let degrees=-4;degrees<30&&!top;degrees+=.05){const arc=walkTeleportArc(c,hand,aim(degrees));if(arc.hit&&Math.abs(arc.surface.y-1.2)<1e-6&&arc.surface.x>=6&&arc.surface.x<=6.2)top=arc;}
 assert.ok(top,'some aim lands on the wall top');assert.equal(top.valid,false,'which is refused');
 // the wall's face, below head height, gives the floor at its foot
 const face=walkTeleportArc(c,hand,aim(-2.5));assert.ok(face.hit&&Math.abs(face.surface.x-6)<1e-6,'the arc ends on the wall face: '+JSON.stringify(face.surface));assert.equal(face.valid,true);near(face.target.y,FLOOR,1e-12,'the floor in front of it');assert.ok(face.target.x<5.8);
 // out through the side of the grid
 const side=walkTeleportArc(c,{x:2,y:1.1,z:4},{x:-1,y:.3,z:0});assert.equal(side.hit,false,'the arc leaves the grid and meets nothing');assert.equal(side.valid,false);
 // a taller visitor does not fit where a shorter one does
 const low=hall(12,4,8).box(4,2.1,0,12,2.3,8).build(),short=walkTeleportArc(low,hand,aim(-3),{height:1.6}),tall=walkTeleportArc(low,hand,aim(-3),{height:2.2});
 assert.equal(short.valid,true);assert.equal(tall.valid,false,'1.9 m of room under the ceiling');
 // a scaled-up visitor reaches further with the same aim
 const big=hall(40,12,8).build(),one=walkTeleportArc(big,{x:2,y:1.1,z:4},aim(10),undefined,1),three=walkTeleportArc(big,{x:2,y:FLOOR+.9*3,z:4},aim(10),undefined,3);
 assert.ok(one.valid&&three.valid);near(three.target.x-2,(one.target.x-2)*3,.2,'three times as far');
});

test('a flying teleport puts the head clear of the surface the arc meets',()=>{
 const c=hall(12,4,8).box(6,FLOOR,0,6.2,4,8).box(0,2.4,0,3,2.6,8).build(),out={x:0,y:0,z:0};
 const head={radius:.2,height:1.6},clear=p=>!c.querySphere(p.x,p.y,p.z,head.radius,out);
 // onto open floor: as if standing there
 const floor=flyTeleportArc(c,{x:4,y:1.3,z:4},{x:1,y:-.6,z:0},head);assert.equal(floor.valid,true);near(floor.target.y,FLOOR+1.6,1e-9,'head at standing height');near(floor.target.x,floor.surface.x,1e-9,'over the spot');assert.ok(clear(floor.target));
 // onto the wall: the standing position is inside it, so the head is nudged clear
 const wall=flyTeleportArc(c,{x:4,y:1.3,z:4},{x:1,y:.3,z:0},head);assert.equal(wall.valid,true);near(wall.surface.x,6,1e-9,'on the wall face');assert.ok(wall.target.x<=5.8+1e-9&&wall.target.x>5.2,'a radius off the wall: '+wall.target.x);near(wall.target.y,wall.surface.y,.051,'at the height pointed at');assert.ok(clear(wall.target));
 // under a ceiling too low to stand under, beside the floor instead
 const lowCeiling=hall(12,4,8).box(0,1.2,0,12,1.4,8).build(),under=flyTeleportArc(lowCeiling,{x:4,y:.8,z:4},{x:1,y:-.3,z:0},head);
 assert.equal(under.valid,true);assert.ok(under.target.y<1.2-.2+1e-9&&under.target.y>=FLOOR+.2-1e-9,'between floor and ceiling: '+under.target.y);assert.ok(!lowCeiling.querySphere(under.target.x,under.target.y,under.target.z,.2,out));
 // a visitor so large that the standing head is above the grid lands beside the surface
 const giant=flyTeleportArc(c,{x:4,y:3,z:4},{x:1,y:-.6,z:0},{radius:1,height:17},10);assert.equal(giant.valid,true);assert.ok(giant.target.y<3.001&&!c.querySphere(giant.target.x,giant.target.y,giant.target.z,1,out));
 // nothing met, nothing to land on
 const away=flyTeleportArc(hall(12,4,8).build(),{x:4,y:1.3,z:4},{x:-1,y:.3,z:0},head);assert.equal(away.hit,false,'the arc leaves through the side of the grid');assert.equal(away.valid,false);
 // the far side of a thin ceiling is not reached, although there is room for the head there
 const deck=hall(12,4,8).box(0,1.4,0,12,1.45,8).build(),below=flyTeleportArc(deck,{x:4,y:.9,z:4},{x:1,y:-.3,z:0},head);
 assert.equal(below.valid,true);assert.ok(below.target.y<1.4-.2+1e-9,'the head stays under the deck: '+below.target.y);
 // a slot too narrow for the head anywhere near
 const slot=voxelScene({size:[4,4,4]}).box(0,0,0,4,4,4).carve(1.9,1,0,2.1,3,4).build(),stuck=flyTeleportArc(slot,{x:2,y:2.5,z:.5},{x:0,y:-.4,z:1},head);
 assert.equal(stuck.hit,true);assert.equal(stuck.valid,false);
});

test('the surface shown to an author is the boundary between solid and free voxels',()=>{
 // one 4x4x4 block of solid in the middle of a grid: a cube with one quad per side
 const cube=voxelScene({size:[.6,.6,.6]}).box(.2,.2,.2,.4,.4,.4).build(),mesh=voxelSurface(cube,{x:.3,y:.3,z:.3});
 assert.equal(mesh.quads,6);assert.equal(mesh.capped,false);assert.equal(mesh.positions.length,72);assert.equal(mesh.indices.length,36);
 // every triangle faces away from the solid it bounds
 const outward=m=>{for(let t=0;t<m.indices.length;t+=3){const [a,b,c]=[0,1,2].map(k=>[0,1,2].map(axis=>m.positions[m.indices[t+k]*3+axis]));const u=b.map((v,i)=>v-a[i]),v=c.map((w,i)=>w-a[i]),n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],centre=a.map((value,i)=>(value+b[i]+c[i])/3),length=Math.hypot(...n);
  const probe=(sign)=>centre.map((value,i)=>value+sign*n[i]/length*.01),solid=p=>cube===m.of?false:m.collision.isVoxelSolid(...p.map((value,i)=>Math.floor((value-[m.collision.gridMinX,m.collision.gridMinY,m.collision.gridMinZ][i])/m.collision.voxelResolution)));
  if(!solid(probe(-1))||solid(probe(1)))assert.fail(`triangle ${t/3} does not face out of the solid`);}};
 outward({...mesh,collision:cube});
 const kinds=[0,0,0];for(let q=0;q<mesh.quads;q++)kinds[mesh.facing[q*4]]++;assert.deepEqual(kinds,[1,4,1],'one face up, four sides, one down');
 // area is conserved however the faces are joined: a random scene against a count of exposed voxel faces
 const rnd=random(4),scene=voxelScene({size:[1.6,1.2,1.6]}).box(0,0,0,1.6,.2,1.6).where(()=>rnd()<.08),c=scene.build(),full=voxelSurface(c,{x:.8,y:.6,z:.8});
 let faces=0;for(let z=0;z<c.numVoxelsZ;z++)for(let y=0;y<c.numVoxelsY;y++)for(let x=0;x<c.numVoxelsX;x++)if(c.isVoxelSolid(x,y,z))for(const [dx,dy,dz]of [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]){const nx=x+dx,ny=y+dy,nz=z+dz;if(nx<0||ny<0||nz<0||nx>=c.numVoxelsX||ny>=c.numVoxelsY||nz>=c.numVoxelsZ)continue;if(!c.isVoxelSolid(nx,ny,nz))faces++;}
 let area=0;for(let q=0;q<full.quads;q++){const p=k=>[0,1,2].map(axis=>full.positions[(q*4+k)*3+axis]),a=p(0),b=p(1),d=p(3);area+=Math.hypot(...b.map((v,i)=>v-a[i]))*Math.hypot(...d.map((v,i)=>v-a[i]));}
 near(area,faces*.05*.05,1e-6,'total area');assert.ok(full.quads<faces,'faces are joined: '+full.quads+' quads for '+faces+' faces');outward({...full,collision:c});
 // texture coordinates are in voxels, so a grid texture lines up with the voxels
 for(let q=0;q<full.quads;q++){const du=full.uvs[(q*4+1)*2]-full.uvs[q*4*2],dv=full.uvs[(q*4+3)*2+1]-full.uvs[q*4*2+1],p=k=>[0,1,2].map(axis=>full.positions[(q*4+k)*3+axis]),a=p(0),b=p(1),d=p(3);near(Math.abs(du)*.05,Math.hypot(...b.map((v,i)=>v-a[i])),1e-6,'u');near(Math.abs(dv)*.05,Math.hypot(...d.map((v,i)=>v-a[i])),1e-6,'v');}
 // only what is near the centre, the nearest first when the number of quads is limited
 const long=voxelScene({size:[40,1,2]}).box(0,0,0,40,.2,2).build(),part=voxelSurface(long,{x:20,y:.5,z:1},{radius:3});
 let lowX=Infinity,highX=-Infinity;for(let i=0;i<part.positions.length;i+=3){lowX=Math.min(lowX,part.positions[i]);highX=Math.max(highX,part.positions[i]);}
 assert.ok(lowX>=17-.2-1e-6&&highX<=23+.2+1e-6,`the cube around the centre: ${lowX} to ${highX}`);assert.ok(highX-lowX>5.5);
 const few=voxelSurface(long,{x:20,y:.5,z:1},{radius:3,maxQuads:40});assert.equal(few.quads,40);assert.equal(few.capped,true);
 for(let i=0;i<few.positions.length;i+=3)assert.ok(Math.abs(few.positions[i]-20)<1.5,'the quads kept are those nearest the centre');
 // far from any collision, and on an empty grid, there is nothing
 assert.equal(voxelSurface(long,{x:200,y:.5,z:1}).quads,0);assert.equal(voxelSurface(voxelScene({size:[1,1,1]}).build(),{x:.5,y:.5,z:.5}).quads,0);
 // the work can be spread: the generator yields, and ends with the same mesh
 const big=hall(30,3,30).where((x,y,z)=>y<.4&&Math.sin(x*7)*Math.cos(z*5)>.6).build(),steps=voxelSurfaceSteps(big,{x:15,y:1,z:15});let pauses=0,result;
 for(;;){const step=steps.next();if(step.done){result=step.value;break;}pauses++;}
 assert.ok(pauses>3,'the work pauses: '+pauses);assert.equal(result.quads,voxelSurface(big,{x:15,y:1,z:15}).quads);assert.ok(result.quads>1000);
});
