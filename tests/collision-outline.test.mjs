import test from 'node:test';
import assert from 'node:assert/strict';
import {Euler,Matrix4,PerspectiveCamera,Quaternion,Vector3} from 'three';
import {compileSelection,sceneMatrix,volumeMatrix} from '../shared/collision-selection.mjs';
import {newScene} from '../shared/project.mjs';
import {
 areaAcross,
 classifyOutline,
 duplicateOffset,
 floorOutline,
 frameArea,
 frameSegments,
 groundLevel,
 handlePlacement,
 newShape,
 shapeName,
 walkingStart
} from '../shared/collision-outline.mjs';

const box=(id,position,size,rotation=[0,0,0],operation='add')=>({id,type:'box',operation,position,rotation,size});
const ball=(id,position,radius,operation='add')=>({id,type:'ball',operation,position,rotation:[0,0,0],size:[radius,radius,radius]});
const identity={position:[0,0,0],rotation:[0,0,0],scale:1};
// A rotated, scaled scene used in at least half the cases.
const turned={position:[10,2,-4],rotation:[0,Math.PI,0],scale:2};
const close=(actual,expected,tolerance=1e-5,message='')=>assert.ok(Math.abs(actual-expected)<=tolerance,`${message} ${actual} is not within ${tolerance} of ${expected}`);
const closeVec=(actual,expected,tolerance=1e-3,message='')=>{
 const a=actual instanceof Vector3?actual:new Vector3(...actual);
 const b=Array.isArray(expected)?new Vector3(...expected):expected;
 assert.ok(a.distanceTo(b)<=tolerance,`${message} ${a.toArray()} is not within ${tolerance} of ${b.toArray()}`);
};
const worldInArea=(volumes,transform)=>{
 const selected=compileSelection(volumes),inverse=sceneMatrix(transform).clone().invert(),p=new Vector3();
 return (x,y,z)=>{p.set(x,y,z).applyMatrix4(inverse);return selected(p.x,p.y,p.z);};
};
const worldCorners=(volume,transform)=>{
 const m=sceneMatrix(transform).multiply(volumeMatrix(volume));
 return Array.from({length:8},(_,i)=>new Vector3(i&1?.5:-.5,i&2?.5:-.5,i&4?.5:-.5).applyMatrix4(m));
};
const onBoxEdge=(point,volume,transform,tolerance=1e-3)=>{
 const c=worldCorners(volume,transform),edges=[];
 for(let a=0;a<8;a++)for(const bit of [1,2,4])if(!(a&bit))edges.push([c[a],c[a|bit]]);
 return edges.some(([a,b])=>{
  const ab=b.clone().sub(a),lenSq=ab.lengthSq();
  if(lenSq<1e-16)return point.distanceTo(a)<=tolerance;
  const t=Math.min(1,Math.max(0,point.clone().sub(a).dot(ab)/lenSq));
  return a.clone().addScaledVector(ab,t).distanceTo(point)<=tolerance;
 });
};
const convexAtLevel=(points,tolerance=1e-6)=>{
 if(points.length<3)return false;
 const mid=points.reduce((sum,p)=>sum.add(p.clone()),new Vector3()).divideScalar(points.length);
 let sign=0;
 for(let i=0;i<points.length;i++){
  const a=points[i],b=points[(i+1)%points.length];
  const z=(a.x-mid.x)*(b.z-mid.z)-(a.z-mid.z)*(b.x-mid.x);
  if(Math.abs(z)<=tolerance)continue;
  const s=Math.sign(z);
  if(!sign)sign=s;else if(s!==sign)return false;
 }
 return true;
};
const sceneWithViews=(transform,views,walkStart,entry)=>{
 const scene=newScene('one','One','one/lod-meta.json');
 scene.transform=transform;
 scene.viewpoints=views;
 scene.walkStart=walkStart;
 scene.entry=entry;
 return scene;
};

test('an upright box crossing the level is a rectangle at that height, corners right to 1 mm',()=>{
 // Identity scene, and the same box upright in a yawed, scaled scene.
 const level=1.5,volume=box('a',[0,2,0],[10,4,6]);
 const outline=floorOutline(volume,identity,level);
 assert.equal(outline.grounded,true);
 assert.equal(outline.points.length,4);
 for(const p of outline.points)close(p.y,level,1e-9);
 const xs=outline.points.map(p=>p.x).sort((a,b)=>a-b),zs=outline.points.map(p=>p.z).sort((a,b)=>a-b);
 close(xs[0],-5,1e-3);close(xs[3],5,1e-3);close(zs[0],-3,1e-3);close(zs[3],3,1e-3);

 // Scene yaw of 180° and scale 2: local (x,y,z) becomes (10-2x, 2+2y, -4-2z).
 const world=floorOutline(volume,turned,2+2*level);
 assert.equal(world.grounded,true);
 assert.equal(world.points.length,4);
 for(const p of world.points)close(p.y,2+2*level,1e-9,'world height');
 const wx=world.points.map(p=>p.x).sort((a,b)=>a-b),wz=world.points.map(p=>p.z).sort((a,b)=>a-b);
 close(wx[0],0,1e-3);close(wx[3],20,1e-3);close(wz[0],-10,1e-3);close(wz[3],2,1e-3);
});

test('a box tilted 20° about one horizontal axis cuts a parallelogram at the level',()=>{
 const theta=20*Math.PI/180,volume=box('a',[0,0,0],[10,4,6],[theta,0,0]),level=0;
 const outline=floorOutline(volume,identity,level);
 assert.equal(outline.grounded,true);
 assert.equal(outline.points.length,4);
 for(const p of outline.points){
  close(p.y,level,1e-9);
  assert.ok(onBoxEdge(p,volume,identity,1e-3),'each point on an edge');
 }
 const depth=3/Math.cos(theta);
 const expected=[[-5,0,-depth],[-5,0,depth],[5,0,-depth],[5,0,depth]];
 for(const e of expected)assert.ok(outline.points.some(p=>p.distanceTo(new Vector3(...e))<=1e-3),`missing ${e}`);

 // Same cut in a scaled, moved scene (no extra tilt: the box stays 20° in the world).
 const scaled={position:[4,-1,7],rotation:[0,0,0],scale:2};
 const world=floorOutline(volume,scaled,scaled.position[1]);
 assert.equal(world.points.length,4);
 for(const p of world.points)close(p.y,scaled.position[1],1e-9,'world height');
 const worldDepth=depth*2;
 const wx=world.points.map(p=>p.x).sort((a,b)=>a-b);
 close(wx[0],4-10,1e-3);close(wx[3],4+10,1e-3);
 const wz=world.points.map(p=>p.z).sort((a,b)=>a-b);
 close(wz[0],7-worldDepth,1e-3);close(wz[3],7+worldDepth,1e-3);
});

test('a box tilted enough that a top or bottom face crosses the level has five or six points',()=>{
 // 50° about X and a 35° yaw so the plane clips a corner of the top or bottom.
 const volume=box('a',[0,0,0],[8,4,10],[30*Math.PI/180,0,15*Math.PI/180]);
 const outline=floorOutline(volume,identity,0);
 assert.ok(outline.points.length===5||outline.points.length===6,`got ${outline.points.length} points`);
 assert.equal(outline.grounded,true);
 for(const p of outline.points){
  close(p.y,0,1e-6,'at the level');
  assert.ok(onBoxEdge(p,volume,identity,1e-3),'on an edge of the box');
 }
 assert.ok(convexAtLevel(outline.points),'convex');

 const world=floorOutline(volume,turned,2);
 assert.ok(world.points.length===5||world.points.length===6,`world got ${world.points.length} points`);
 assert.equal(world.grounded,true);
 for(const p of world.points){
  close(p.y,2,1e-6,'world level');
  assert.ok(onBoxEdge(p,volume,turned,1e-3),'on a world edge');
 }
 assert.ok(convexAtLevel(world.points),'convex in the world');
});

test('a ball outline has radius sqrt(r² − d²)',()=>{
 const volume=ball('a',[0,3,0],5),level=3+3,d=3,expect=Math.sqrt(25-9);
 const outline=floorOutline(volume,identity,level);
 assert.equal(outline.grounded,true);
 assert.ok(outline.points.length>=48&&outline.points.length<=192);
 for(const p of outline.points){
  close(p.y,level,1e-9);
  close(p.distanceTo(new Vector3(0,level,0)),expect,1e-6);
 }

 // World radius 10, world centre y=2+2*3=8, level 8+6, d=6, radius 8.
 const world=floorOutline(volume,turned,8+6);
 assert.equal(world.grounded,true);
 const centre=new Vector3(...volume.position).applyMatrix4(sceneMatrix(turned));
 close(centre.y,8,1e-9);
 const mid=new Vector3(centre.x,8+6,centre.z);
 for(const p of world.points){
  close(p.y,8+6,1e-9);
  close(p.distanceTo(mid),8,1e-6,'world radius');
 }
});

test('shapes above the level are outlined at their base, with grounded false',()=>{
 const high=box('a',[0,10,0],[6,2,4],[20*Math.PI/180,0,0]);
 const outline=floorOutline(high,identity,0);
 assert.equal(outline.grounded,false);
 assert.equal(outline.points.length,4);
 // The face whose outward normal points most nearly down is local -Y.
 const q=new Quaternion().setFromEuler(new Euler(...high.rotation,'YXZ'));
 const down=new Vector3(0,-1,0).applyQuaternion(q);
 // Every point lies on the downward face (local -Y).
 const c=worldCorners(high,identity);
 const bottom=c.filter((_,i)=>!(i&2));
 assert.equal(bottom.length,4);
 for(const p of outline.points)assert.ok(bottom.some(b=>b.distanceTo(p)<1e-6),'the downward face');
 // That face's outward normal is the most downward of the six.
 const normals=[];
 for(let axis=0;axis<3;axis++)for(const sign of [-1,1])normals.push(new Vector3().setComponent(axis,sign).applyQuaternion(q));
 const mostDown=normals.reduce((a,b)=>a.y<b.y?a:b);
 close(mostDown.x,down.x,1e-9);close(mostDown.y,down.y,1e-9);close(mostDown.z,down.z,1e-9);

 const sky=ball('b',[0,20,0],2);
 const circle=floorOutline(sky,turned,2);
 assert.equal(circle.grounded,false);
 const centre=new Vector3(...sky.position).applyMatrix4(sceneMatrix(turned));
 close(circle.centre.y,centre.y,1e-9);
 for(const p of circle.points)close(p.distanceTo(new Vector3(centre.x,centre.y,centre.z)),2*turned.scale,1e-6);
 // A null level is treated the same way.
 assert.equal(floorOutline(high,identity,null).grounded,false);
});

test('classifyOutline marks the union edge and the inner overlaps',()=>{
 const a=box('a',[0,2,0],[10,4,6]),b=box('b',[4,2,0],[10,4,6]);
 const inArea=worldInArea([a,b],identity);
 const size=10;
 const classA=classifyOutline(floorOutline(a,identity,2),inArea,size);
 const classB=classifyOutline(floorOutline(b,identity,2),inArea,size);
 const length=segs=>segs.reduce((n,[p,q])=>n+p.distanceTo(q),0);
 const mid=s=>{const [p,q]=s;return p.clone().lerp(q,.5);};
 // The overlapping strip is around x=2, inside both boxes. Those pieces are inner.
 assert.ok(classA.inner.length&&classB.inner.length,'overlap is inner');
 assert.ok(classA.edge.length&&classB.edge.length,'the union has an edge');
 for(const s of classA.inner)assert.ok(mid(s).x>=-1.2&&mid(s).x<=5.2,'inner of A sits in the overlap');
 // The far wall of A (x=-5) is the union edge; the far wall of B (x=9) too.
 assert.ok(classA.edge.some(s=>Math.abs(mid(s).x+5)<.2),'A far wall is edge');
 assert.ok(classB.edge.some(s=>Math.abs(mid(s).x-9)<.2),'B far wall is edge');
 // Shared-overlap sides should not be counted as the union's outer edge of A at x=5.
 const wall=(segs,x)=>segs.filter(s=>Math.abs(mid(s).x-x)<.05&&Math.abs(mid(s).z)<2.8);
 assert.ok(wall(classA.inner,5).length,'A\'s wall inside B is inner');
 assert.equal(wall(classA.edge,5).length,0,'A\'s wall inside B is not edge');

 const add=box('add',[0,2,0],[12,4,12]),cut=box('cut',[0,2,0],[4,4,4],[0,0,0],'remove');
 const hole=worldInArea([add,cut],turned);
 const cutOutline=classifyOutline(floorOutline(cut,turned,2+4),hole,12*turned.scale);
 assert.equal(cutOutline.inner.length,0,'a remove box inside an add box is all edge');
 assert.ok(cutOutline.edge.length);
 const outside=box('out',[40,2,0],[4,4,4],[0,0,0],'remove');
 const far=classifyOutline(floorOutline(outside,turned,2+4),hole,12*turned.scale);
 assert.equal(far.edge.length,0,'a remove box outside the area is all inner');
 assert.ok(far.inner.length);
});

test('frameSegments of a tilted box stay on its edges and not below the level',()=>{
 const volume=box('a',[0,0,0],[8,4,10],[35*Math.PI/180,.4,0]),level=0;
 const segs=frameSegments(volume,identity,level);
 assert.ok(segs.length);
 for(const [a,b] of segs){
  assert.ok(a.y>=level-1e-9&&b.y>=level-1e-9,`point below the level: ${a.y}, ${b.y}`);
  assert.ok(onBoxEdge(a,volume,identity,1e-3),'start on an edge');
  assert.ok(onBoxEdge(b,volume,identity,1e-3),'end on an edge');
 }
 const world=frameSegments(volume,turned,2);
 assert.ok(world.length);
 for(const [a,b] of world){
  assert.ok(a.y>=2-1e-9&&b.y>=2-1e-9,`world point below the level: ${a.y}, ${b.y}`);
  assert.ok(onBoxEdge(a,volume,turned,1e-3),'world start on an edge');
  assert.ok(onBoxEdge(b,volume,turned,1e-3),'world end on an edge');
 }
});

test('handlePlacement puts every handle on its wall with the wall\'s world normal',()=>{
 const volume=box('a',[0,2,0],[10,4,6]),level=1.5;
 const inside=handlePlacement(volume,identity,level,new Vector3(0,1.5,0));
 const outside=handlePlacement(volume,identity,level,new Vector3(40,1.5,80));
 assert.equal(inside.length,6);
 assert.equal(outside.length,6);
 const q=new Quaternion();
 for(const handles of [inside,outside])for(const h of handles){
  if(h.axis!==1)close(h.position.y,level,1e-6,'side walls sit on the ground line');
  const expected=new Vector3().setComponent(h.axis,h.sign);
  closeVec(h.normal,expected,1e-6,'upright normal');
  // On the wall: the matching local face coordinate is ±0.5.
  const local=h.position.clone().applyMatrix4(volumeMatrix(volume).invert());
  close(local.getComponent(h.axis),h.sign*.5,1e-6,'on the wall');
 }
 // Focus inside: the +X handle is near x=5, towards the centre; far-away focus slides to the 90% end toward the look point.
 const plusX=outside.find(h=>h.axis===0&&h.sign===1);
 assert.ok(plusX.position.x>4.9);
 assert.ok(plusX.position.z>0,'slides toward the outside focus');

 const tilted=box('t',[0,0,0],[8,4,6],[25*Math.PI/180,.3,-.2]);
 const tiltedHandles=handlePlacement(tilted,turned,2,new Vector3(8,5,-2));
 assert.equal(tiltedHandles.length,6);
 const worldQ=new Quaternion().setFromEuler(new Euler(...turned.rotation,'YXZ'))
  .multiply(new Quaternion().setFromEuler(new Euler(...tilted.rotation,'YXZ')));
 const inv=sceneMatrix(turned).multiply(volumeMatrix(tilted)).invert();
 for(const h of tiltedHandles){
  const expected=new Vector3().setComponent(h.axis,h.sign).applyQuaternion(worldQ).normalize();
  closeVec(h.normal,expected,1e-6,'tilted world normal');
  const local=h.position.clone().applyMatrix4(inv);
  close(local.getComponent(h.axis),h.sign*.5,1e-5,'on the tilted wall');
 }
});

test('shape names use world metres and do not change when the box is rotated',()=>{
 assert.equal(shapeName(box('a',[0,0,0],[5,2,4]),1),'Box · 5.0 × 4.0 m');
 assert.equal(shapeName(box('a',[0,0,0],[37,8,25]),1),'Box · 37 × 25 m');
 assert.equal(shapeName(box('a',[0,0,0],[186,20,90]),1),'Box · 186 × 90 m');
 assert.equal(shapeName(box('a',[0,0,0],[5,2,4],[.4,.7,-.2]),1),'Box · 5.0 × 4.0 m');
 assert.equal(shapeName(ball('b',[0,0,0],7),1),'Ball · 14 m across');
 // Scale 2: a 2.5 × 2 × 1.5 local box is 5 × 4 × 3 m in the world.
 assert.equal(shapeName(box('a',[0,0,0],[2.5,1,2]),2),'Box · 5.0 × 4.0 m');
 assert.equal(shapeName(ball('b',[0,0,0],7),2),'Ball · 28 m across');
});

test('newShape stands on the point, is sized from the distance, and a box is upright in the world',()=>{
 const at3=newShape('box','add',[1,2,3],3,identity,'n3');
 assert.equal(at3.type,'box');
 assert.equal(at3.operation,'add');
 assert.equal(at3.id,'n3');
 // width = clamp(0.9, 2, 120) = 2; height = max(4, 0.8) = 4; bottom at y=2-1=1, centre at 1+2=3.
 closeVec(at3.size,[2,4,2],1e-9);
 closeVec(at3.position,[1,3,3],1e-9);
 closeVec(at3.rotation,[0,0,0],1e-9);

 const at900=newShape('box','add',[0,0,0],900,identity,'n900');
 closeVec(at900.size,[120,48,120],1e-9);

 const ball3=newShape('ball','remove',[1,2,3],3,identity,'b3');
 assert.equal(ball3.type,'ball');
 assert.equal(ball3.operation,'remove');
 closeVec(ball3.position,[1,2,3],1e-9,'centre on the ground');
 closeVec(ball3.size,[1,1,1],1e-9,'radius is half of 2 m');

 const transform={position:[5,-3,1],rotation:[Math.PI,.6,0],scale:2};
 const point=[1,2,3];
 const shaped=newShape('box','add',point,3,transform,'up');
 // World size is the specified 2 × 4 × 2 m, not doubled by the scene scale.
 const worldSize=shaped.size.map(v=>v*transform.scale);
 closeVec(worldSize,[2,4,2],1e-6,'world size');
 // Upright and untilted in the world: local +Y maps to world +Y, no lean.
 const worldQ=new Quaternion().setFromEuler(new Euler(...transform.rotation,'YXZ'))
  .multiply(new Quaternion().setFromEuler(new Euler(...shaped.rotation,'YXZ')));
 closeVec(new Vector3(0,1,0).applyQuaternion(worldQ),[0,1,0],1e-6,'upright');
 closeVec(new Vector3(1,0,0).applyQuaternion(worldQ),[1,0,0],1e-6,'no world tilt');
 closeVec(new Vector3(0,0,1).applyQuaternion(worldQ),[0,0,1],1e-6);
 // Stands on the point, reaching 1 m below it in the world.
 const bottom=new Vector3(...point).applyMatrix4(sceneMatrix(transform));
 bottom.y-=1;
 const centre=new Vector3(...shaped.position).applyMatrix4(sceneMatrix(transform));
 close(centre.y,bottom.y+2,1e-6,'centre is half the world height above the buried bottom');
 close(centre.x,new Vector3(...point).applyMatrix4(sceneMatrix(transform)).x,1e-6);
 close(centre.z,new Vector3(...point).applyMatrix4(sceneMatrix(transform)).z,1e-6);
});

test('walkingStart, groundLevel, areaAcross and duplicateOffset follow the scene transform',()=>{
 const views=[
  {id:'start',name:'Start',position:[0,1.7,3],rotation:[0,0,0]},
  {id:'walk',name:'Walk',position:[1,1.5,-1],rotation:[0,0,0]},
  {id:'far',name:'Far',position:[50,1,0],rotation:[0,0,0]}
 ];
 const scene=sceneWithViews(turned,views,'walk','start');
 const area=[box('a',[0,1,0],[8,4,8])];
 const start=walkingStart(scene,area);
 assert.equal(start.view.id,'walk');
 assert.equal(start.inside,true);
 assert.equal(start.seedView.id,'walk');
 const feet=groundLevel(scene,area,{height:1.6,radius:.2});
 // Walk view (1,1.5,-1) in this scene is world (8, 5, -2); feet at 5-1.6.
 close(feet,5-1.6,1e-9);

 scene.walkStart='far';
 const outside=walkingStart(scene,area);
 assert.equal(outside.view.id,'far');
 assert.equal(outside.inside,false);
 assert.equal(outside.seedView.id,'start');
 const startFeet=groundLevel(scene,area,{height:1.6,radius:.2});
 const startEye=new Vector3(...views[0].position).applyMatrix4(sceneMatrix(turned));
 close(startFeet,startEye.y-1.6,1e-9);

 scene.walkStart='far';scene.entry='far';
 const onlyFar=walkingStart(scene,[box('a',[50,1,0],[2,2,2])]);
 assert.equal(onlyFar.seedView.id,'far');

 const empty=walkingStart({...scene,viewpoints:[]},area);
 assert.equal(empty.view,undefined);
 assert.equal(empty.inside,false);
 assert.equal(empty.seedView,undefined);
 assert.equal(groundLevel({...scene,viewpoints:[]},area,{height:1.6}),null);

 const across=areaAcross([box('a',[0,0,0],[2,1,4])],turned);
 // World horizontal sides: width 4, depth 8.
 close(across,8,1e-6);

 const copy=duplicateOffset(box('a',[0,2,0],[10,4,6]),turned,new Vector3(1,5,0));
 const from=new Vector3(0,2,0).applyMatrix4(sceneMatrix(turned));
 const to=new Vector3(...copy.position).applyMatrix4(sceneMatrix(turned));
 const step=to.clone().sub(from);
 close(step.y,0,1e-6,'levelled');
 close(step.length(),10*turned.scale/4,1e-6,'a quarter of the largest side');
 closeVec(step.clone().normalize(),[1,0,0],1e-6);
});

test('a ball handle sits on the outline toward the focus',()=>{
 const volume=ball('a',[0,3,0],5);
 const handles=handlePlacement(volume,turned,8,new Vector3(100,8,0));
 assert.equal(handles.length,1);
 const outline=floorOutline(volume,turned,8);
 close(handles[0].position.y,outline.centre.y,1e-6);
 close(handles[0].position.distanceTo(outline.centre),outline.points[0].distanceTo(outline.centre),1e-6);
 assert.ok(handles[0].position.x>outline.centre.x);
});

test('frameArea puts every shape, tilted boxes and balls included, inside the view, from above or from the side',()=>{
 const volumes=[box('a',[0,2,0],[37,8,25],[.3,.5,.2]),ball('b',[-16,2,10],7),box('r',[7,3,-9],[8,7,11],[0,0,0],'remove')];
 for(const transform of [identity,turned])for(const aspect of [.6,1.78])for(const above of [true,false]){
  const camera=new PerspectiveCamera(65,aspect,.05,20000);
  const framing=frameArea(volumes,transform,{fov:65*Math.PI/180,aspect,direction:[.3,-.4,-1],above});
  camera.position.copy(framing.position);camera.up.set(above?0:0,above?0:1,above?-1:0);camera.lookAt(framing.target);camera.updateMatrixWorld(true);camera.updateProjectionMatrix();
  const scene=sceneMatrix(transform),points=[];
  for(const volume of volumes){
   if(volume.type==='box'){const m=scene.clone().multiply(volumeMatrix(volume));for(let i=0;i<8;i++)points.push(new Vector3(i&1?.5:-.5,i&2?.5:-.5,i&4?.5:-.5).applyMatrix4(m));}
   else{const c=new Vector3(...volume.position).applyMatrix4(scene),r=volume.size[0]*transform.scale;for(const axis of [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]])points.push(c.clone().addScaledVector(new Vector3(...axis),r));}
  }
  for(const point of points){const ndc=point.clone().project(camera);assert.ok(Math.abs(ndc.x)<=1&&Math.abs(ndc.y)<=1&&ndc.z>-1&&ndc.z<1,`inside the view (above ${above}, aspect ${aspect}): ${ndc.toArray()}`);}
  if(above)close(framing.position.x,framing.target.x,1e-9),close(framing.position.z,framing.target.z,1e-9);
 }
});
