import test from 'node:test';
import assert from 'node:assert/strict';
import {Euler,Matrix3,Matrix4,Quaternion,Vector3} from 'three';
import {CollisionAuthoringSchema,CollisionOptionsSchema,compileSelection,sceneMatrix} from '../shared/collision-selection.mjs';
import {blankProject,newScene,ProjectSchema,validateProject} from '../shared/project.mjs';
import {AUTOMATIC_MAX_VOXELS_ACROSS,GAUSSIAN_COLUMNS,LARGE_VOXEL_FILE_BYTES,SceneBoundsSampler,SelectedGaussians,appendWorldRows,automaticVoxelSize,boundMeetsSelection,collisionChanges,collisionFacts,largeFileWarning,finestLodLeaves,groundSeed,headroomRow,insideLeafBound,logProgress,opacityLogit,resolveVoxelSize,selectLeafRows,selectionVolumes,selectionWorldBounds,viewpointSeed,voxelCapsule,voxelGridFits,voxelSizeLabel,voxelStudioBlock,voxelSummary,worldFrame} from '../shared/voxel-generation.mjs';

const box=(id,position,size,rotation=[0,0,0],operation='add')=>({id,type:'box',operation,position,rotation,size});
const ball=(id,position,radius,operation='add')=>({id,type:'ball',operation,position,rotation:[0,0,0],size:[radius,radius,radius]});
const identity={position:[0,0,0],rotation:[0,0,0],scale:1};
const close=(actual,expected,tolerance=1e-5,message='')=>assert.ok(Math.abs(actual-expected)<=tolerance,`${message} ${actual} is not within ${tolerance} of ${expected}`);
// Deterministic pseudo-random numbers in [0,1).
const random=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};

test('projects saved with the paged or GLB options load with the voxel defaults',()=>{
 const defaults={detail:'auto',sceneType:'open',opacityCutoff:.1};
 assert.deepEqual(CollisionOptionsSchema.parse({}),defaults);
 // Exactly what earlier versions wrote into config/tour.json.
 const paged={scope:'selected',format:'paged',volumes:[box('a',[0,0,0],[4,3,4])],options:{detail:.5,pageSize:8,surface:'smooth',smoothing:.35,wallHeight:3,extrudeUp:false,ignoreTransparent:true,opacityCutoff:.15}};
 const glb={scope:'entire',format:'glb',bounds:box('scene-bounds',[1,2,3],[10,4,10]),volumes:[],options:{detail:1,pageSize:16,surface:'blocky',smoothing:0,wallHeight:10,extrudeUp:true,ignoreTransparent:false,opacityCutoff:.95}};
 for(const old of [paged,glb]){
  const parsed=CollisionAuthoringSchema.parse(old);
  assert.deepEqual(parsed.options,defaults,'retired options do not carry over');
  assert.equal('format' in parsed,false);assert.equal(parsed.scope,old.scope);assert.deepEqual(parsed.volumes,old.volumes);assert.deepEqual(parsed.bounds,old.bounds);
 }
 // A detail of 1 m was only ever offered by the old generators.
 assert.deepEqual(CollisionOptionsSchema.parse({detail:1}),defaults);
 // A whole old project validates, with an old collider reference of either kind.
 const project=blankProject(),scene=newScene('one','One','one/lod-meta.json');scene.collisionAuthoring=paged;scene.collider='colliders/abc/scene.collision.json';
 const second=newScene('two','Two','two/lod-meta.json');second.collisionAuthoring=glb;second.collider='colliders/abc.collision.glb';
 project.scenes=[scene,second];project.startScene='one';
 assert.deepEqual(validateProject(project),[]);
 assert.deepEqual(ProjectSchema.parse(project).scenes[0].collisionAuthoring.options,defaults);
});

test('voxel options keep explicit choices and reject values that were never valid',()=>{
 assert.deepEqual(CollisionOptionsSchema.parse({detail:.2,sceneType:'room',opacityCutoff:.3}),{detail:.2,sceneType:'room',opacityCutoff:.3});
 for(const detail of ['auto',.05,.1,.2,.5])assert.equal(CollisionOptionsSchema.parse({detail}).detail,detail);
 for(const bad of [{detail:.3},{detail:'fine'},{sceneType:'cave'},{opacityCutoff:0},{opacityCutoff:1}])assert.equal(CollisionOptionsSchema.safeParse(bad).success,false,JSON.stringify(bad));
 // Parsing its own output changes nothing: the migration does not fire on new files.
 const saved=CollisionAuthoringSchema.parse({volumes:[box('a',[0,0,0],[1,1,1])],options:{detail:.05,sceneType:'room'}});
 assert.deepEqual(CollisionAuthoringSchema.parse(JSON.parse(JSON.stringify(saved))),saved);
});

test('a scene collider may be a voxel, paged or GLB reference and nothing else',()=>{
 const project=blankProject(),scene=newScene('one','One','one/lod-meta.json');project.scenes=[scene];project.startScene='one';
 for(const collider of ['','colliders/1/scene.voxel.json','https://cdn.example/c/scene.voxel.json?v=2','colliders/1/scene.collision.json','old.collision.glb']){scene.collider=collider;assert.deepEqual(validateProject(project),[],collider);}
 for(const collider of ['colliders/1/scene.voxel.bin','collision.json.txt']){scene.collider=collider;assert.match(validateProject(project).join('\n'),/collision must be/,collider);}
});

test('automatic detail keeps the widest horizontal side within about 1,500 voxels',()=>{
 const area=(x,y,z)=>({min:[0,0,0],max:[x,y,z]});
 assert.equal(AUTOMATIC_MAX_VOXELS_ACROSS,1500);
 for(const [across,expected] of [[4,.05],[37,.05],[75,.05],[75.1,.1],[100,.1],[150,.1],[151,.2],[188,.2],[300,.2],[301,.5],[750,.5],[751,1],[1500,1],[20000,1]]){
  assert.equal(automaticVoxelSize(area(across,10,across/2)),expected,`${across} m wide`);
  assert.equal(automaticVoxelSize(area(across/3,10,across)),expected,`${across} m deep`);
 }
 // Height does not coarsen the choice: the world is Y up and only X and Z count.
 assert.equal(automaticVoxelSize(area(30,400,30)),.05);
 assert.deepEqual(resolveVoxelSize({detail:'auto'},area(188,60,120)),{voxelSize:.2,automatic:true});
 assert.deepEqual(resolveVoxelSize({detail:.05},area(188,60,120)),{voxelSize:.05,automatic:false});
});

test('areas beyond what the voxel grid can hold are refused before anything is read',()=>{
 const area=(x,y,z)=>({min:[-x/2,0,-z/2],max:[x/2,y,z/2]});
 assert.equal(voxelGridFits(area(100,20,100),.05),true);
 // 2^17 blocks of four 5 cm voxels is 26 km; one axis beyond that cannot be addressed.
 assert.equal(voxelGridFits(area(30000,10,10),.05),false);
 // 6 km square and 300 m tall at 5 cm is far more blocks than splat-transform will hold.
 assert.equal(voxelGridFits(area(6000,300,6000),.05),false);
 assert.throws(()=>resolveVoxelSize({detail:.05},area(6000,300,6000)),/too large for this detail/);
 assert.throws(()=>resolveVoxelSize({detail:'auto'},area(600000,3000,600000)),/too large\. Reduce the area/);
 // Automatic falls back to coarser voxels where a finer grid would not fit, even under 1,500 across.
 assert.equal(automaticVoxelSize(area(70,40000,70))>.05,true);
});

test('the selection is the authored shapes, or the estimated box alone for the entire scene',()=>{
 const shapes=[box('a',[0,0,0],[1,1,1]),ball('b',[0,0,0],1,'remove')],bounds=box('scene-bounds',[0,0,0],[9,9,9]);
 assert.equal(selectionVolumes({scope:'selected',volumes:shapes}),shapes);
 assert.deepEqual(selectionVolumes({scope:'entire',bounds,volumes:shapes}),[bounds]);
 assert.throws(()=>selectionVolumes({scope:'entire',volumes:shapes}),/Estimate the scene bounds first/);
 assert.throws(()=>selectionVolumes({scope:'selected',volumes:[shapes[1]]}),/Add a ball or box selection first/);
 assert.throws(()=>selectionVolumes({scope:'selected',volumes:[]}),/Add a ball or box/);
});

test('the area is measured in the world, through the scene transform',()=>{
 // A box 2 by 1 by 4 at the scene origin, scene scaled by 3, turned a quarter about Y and moved.
 const transform={position:[100,10,-50],rotation:[0,Math.PI/2,0],scale:3},bounds=selectionWorldBounds([box('a',[0,0,0],[2,1,4])],transform);
 // The quarter turn swaps X and Z: 4*3 = 12 along X, 2*3 = 6 along Z, 1*3 = 3 high.
 [[94,8.5,-53],[106,11.5,-47]].forEach((expected,side)=>expected.forEach((value,axis)=>close((side?bounds.max:bounds.min)[axis],value,1e-9)));
 // A ball stays a sphere: radius 2 * 3 around its moved centre, whatever the rotation.
 const sphere=selectionWorldBounds([ball('b',[1,0,0],2)],{position:[0,0,0],rotation:[.3,.7,.2],scale:3}),centre=new Vector3(1,0,0).applyMatrix4(sceneMatrix({position:[0,0,0],rotation:[.3,.7,.2],scale:3}));
 for(let axis=0;axis<3;axis++){close(sphere.min[axis],centre.getComponent(axis)-6,1e-9);close(sphere.max[axis],centre.getComponent(axis)+6,1e-9);}
 // Shapes that take away do not shrink the box, and several shapes are united.
 const united=selectionWorldBounds([box('a',[0,0,0],[2,2,2]),ball('b',[10,0,0],1),box('c',[-50,0,0],[1,1,1],[0,0,0],'remove')],identity);
 assert.deepEqual(united,{min:[-1,-1,-1],max:[11,1,1]});
 // A box turned 45 degrees about Y is wider along the world axes than its own sides.
 const turned=selectionWorldBounds([box('a',[0,0,0],[2,2,2],[0,Math.PI/4,0])],identity);close(turned.max[0],Math.SQRT2,1e-9);close(turned.max[1],1,1e-9);
 assert.throws(()=>selectionWorldBounds([box('c',[0,0,0],[1,1,1],[0,0,0],'remove')],identity),/empty/);
});

// The world covariance of a Gaussian with rotation q (x,y,z,w) and log-scales s.
function covariance(q,logScale){
 const rotation=new Matrix4().makeRotationFromQuaternion(new Quaternion(...q).normalize()),r=new Matrix3().setFromMatrix4(rotation).elements,d=logScale.map(value=>Math.exp(2*value)),out=[];
 for(let i=0;i<3;i++)for(let j=0;j<3;j++){let sum=0;for(let k=0;k<3;k++)sum+=r[k*3+i]*d[k]*r[k*3+j];out.push(sum);}
 return out;
}
test('Gaussians move into the world frame by position, rotation and log-scale',()=>{
 const next=random(7),sink=new SelectedGaussians();
 for(const transform of [identity,{position:[12,-3,7],rotation:[Math.PI,.6,0],scale:2},{position:[-4,9,.5],rotation:[.4,-1.1,2.2],scale:.37}]){
  const frame=worldFrame(transform),matrix=sceneMatrix(transform),linear=new Matrix3().setFromMatrix4(matrix).elements,count=40,position=new Float32Array(count*3),geometric=new Float32Array(count*8);
  for(let row=0;row<count;row++){
   for(let axis=0;axis<3;axis++)position[row*3+axis]=next()*20-10;
   const q=new Quaternion(next()-.5,next()-.5,next()-.5,next()-.5).normalize();
   geometric.set([q.w,q.x,q.y,q.z,Math.log(.02+next()),Math.log(.02+next()),Math.log(.02+next()),next()],row*8);
  }
  assert.equal(appendWorldRows(frame,()=>true,position,geometric,count,sink),count);
  const out=sink.columns();
  for(let row=0;row<count;row++){
   const expected=new Vector3(position[row*3],position[row*3+1],position[row*3+2]).applyMatrix4(matrix);
   close(out.x[row],expected.x,1e-4);close(out.y[row],expected.y,1e-4);close(out.z[row],expected.z,1e-4);
   // The world Gaussian must be the stored one carried through the scene matrix: covariance A·C·Aᵀ.
   const local=covariance([geometric[row*8+1],geometric[row*8+2],geometric[row*8+3],geometric[row*8]],[geometric[row*8+4],geometric[row*8+5],geometric[row*8+6]]);
   const world=covariance([out.rot_1[row],out.rot_2[row],out.rot_3[row],out.rot_0[row]],[out.scale_0[row],out.scale_1[row],out.scale_2[row]]);
   for(let i=0;i<3;i++)for(let j=0;j<3;j++){let sum=0;for(let a=0;a<3;a++)for(let b=0;b<3;b++)sum+=linear[a*3+i]*local[a*3+b]*linear[b*3+j];close(world[i*3+j],sum,1e-4*Math.max(1,Math.abs(sum)),'covariance');}
   close(Math.hypot(out.rot_0[row],out.rot_1[row],out.rot_2[row],out.rot_3[row]),1,1e-5,'rotation stays a unit quaternion');
   close(out.scale_0[row],geometric[row*8+4]+Math.log(transform.scale),1e-5);
   close(out.opacity[row],opacityLogit(geometric[row*8+7]),1e-4);
  }
 }
});

test('a known turn and scale give the expected world Gaussian',()=>{
 // Scene turned a quarter about Y, doubled and moved; a Gaussian at local (1,0,0), long along its own X.
 const frame=worldFrame({position:[5,0,0],rotation:[0,Math.PI/2,0],scale:2}),sink=new SelectedGaussians();
 appendWorldRows(frame,()=>true,Float32Array.of(1,0,0),Float32Array.of(1,0,0,0,Math.log(.5),Math.log(.1),Math.log(.1),.5),1,sink);
 const out=sink.columns();
 // A quarter turn about +Y carries +X to -Z: the centre lands at (5,0,-2).
 close(out.x[0],5);close(out.y[0],0);close(out.z[0],-2);
 // Its rotation is the scene's (half-angle 45 degrees about Y) and its long axis now points along Z.
 close(out.rot_0[0],Math.SQRT1_2);close(out.rot_1[0],0);close(out.rot_2[0],Math.SQRT1_2);close(out.rot_3[0],0);
 const world=covariance([out.rot_1[0],out.rot_2[0],out.rot_3[0],out.rot_0[0]],[out.scale_0[0],out.scale_1[0],out.scale_2[0]]);
 close(world[8],1,1e-5,'1 m along Z');close(world[0],.04,1e-5,'0.2 m along X');close(world[4],.04,1e-5,'0.2 m along Y');
 close(out.scale_0[0],Math.log(1));assert.equal(out.opacity[0],0);
});

test('only Gaussians inside the selection are kept, tested in scene-local coordinates',()=>{
 // The box is authored in scene units; the scene is scaled and moved, so world coordinates would give another answer.
 const transform={position:[100,0,0],rotation:[0,0,0],scale:10},selected=compileSelection([box('a',[0,0,0],[2,2,2]),ball('b',[0,0,0],.5,'remove')]),sink=new SelectedGaussians();
 const points=[[0,0,0],[.9,.9,.9],[1.1,0,0],[0,.6,0],[100,0,0]],position=Float32Array.from(points.flat()),geometric=new Float32Array(points.length*8);
 points.forEach((_point,row)=>geometric.set([1,0,0,0,0,0,0,.9],row*8));
 assert.equal(appendWorldRows(worldFrame(transform),selected,position,geometric,points.length,sink),2);
 const out=sink.columns();
 assert.deepEqual([...out.x].map(Math.round),[109,100]);assert.deepEqual([...out.y].map(Math.round),[9,6]);
 // Unreadable rows never reach the voxelizer.
 const broken=new SelectedGaussians(),bad=Float32Array.of(1,0,0,0,NaN,0,0,.9,  1,0,0,0,0,0,0,.9,  NaN,0,0,0,0,0,0,.9);
 assert.equal(appendWorldRows(worldFrame(identity),()=>true,Float32Array.of(0,0,0, 1,1,1, 2,2,2),bad,3,broken),1);
 assert.deepEqual([...broken.columns().x],[1]);
 assert.equal(appendWorldRows(worldFrame(identity),()=>true,Float32Array.of(Infinity,0,0),bad.subarray(8,16),1,broken),0);
});

test('opacity is handed to the voxelizer as a logit, as splat-transform stores it',()=>{
 close(opacityLogit(.5),0,1e-12);close(opacityLogit(.95),Math.log(19),1e-12);close(opacityLogit(.1),Math.log(1/9),1e-12);
 assert.equal(opacityLogit(1),Infinity);assert.equal(opacityLogit(0),-Infinity);assert.equal(opacityLogit(-.2),-Infinity);
 // Opacity above 1 (merged Gaussians) reads as the largest value below 1.
 assert.ok(Number.isFinite(opacityLogit(1.4))&&opacityLogit(1.4)>16);assert.ok(Number.isNaN(opacityLogit(NaN)));
});

test('selected Gaussians grow in blocks and come out as exact columns in order',()=>{
 const sink=new SelectedGaussians(4);
 assert.deepEqual(Object.keys(sink.columns()),GAUSSIAN_COLUMNS);
 for(let row=0;row<11;row++)sink.push(...GAUSSIAN_COLUMNS.map((_name,column)=>row*100+column));
 assert.equal(sink.count,11);assert.equal(sink.blocks.length,GAUSSIAN_COLUMNS.length);assert.ok(sink.blocks.every(list=>list.length===3),'three blocks of four rows per column');
 const out=sink.columns();
 GAUSSIAN_COLUMNS.forEach((name,column)=>{assert.equal(out[name].length,11);assert.deepEqual([...out[name]],Array.from({length:11},(_value,row)=>row*100+column));});
 assert.equal(sink.count,0);assert.ok(sink.blocks.every(list=>list.length===0),'the blocks are released');
 sink.push(1,2,3,4,5,6,7,8,9,10,11);assert.deepEqual([...sink.columns().opacity],[11]);
});

test('the walkable-space search starts at the walking start, in world coordinates',()=>{
 const capsule={height:1.6,radius:.2},scene=newScene('one','One','one/lod-meta.json');
 scene.transform={position:[10,2,-4],rotation:[0,Math.PI,0],scale:2};
 scene.viewpoints=[{id:'start',name:'Start',position:[0,1.7,3],rotation:[0,0,0]},{id:'walk',name:'Walk',position:[1,1.5,-1],rotation:[0,0,0]},{id:'far',name:'Far',position:[50,1,0],rotation:[0,0,0]}];
 scene.entry='start';scene.walkStart='walk';
 const area=[box('a',[0,1,0],[8,4,8])];
 // The walking start (1,1.5,-1) turned half about Y is (-1,1.5,1); doubled and moved: (8,5,-2). A quarter of the capsule lower.
 const seed=viewpointSeed(scene,area,capsule);assert.equal(seed.viewpoint,'walk');
 close(seed.seed[0],8,1e-9);close(seed.seed[1],5-.4,1e-9);close(seed.seed[2],-2,1e-9);
 // Without a usable walking start the entry view is next, then any other view inside the area.
 scene.walkStart='missing';assert.equal(viewpointSeed(scene,area,capsule).viewpoint,'start');
 scene.walkStart='far';assert.equal(viewpointSeed(scene,area,capsule).viewpoint,'start','a walking start outside the area is passed over');
 scene.entry='far';assert.equal(viewpointSeed(scene,area,capsule).viewpoint,'start');
 // The area is tested where viewpoints are stored: in scene coordinates. In the world this view is at (110,…).
 assert.equal(viewpointSeed(scene,[box('a',[50,1,0],[2,2,2])],capsule).viewpoint,'far');
 assert.equal(viewpointSeed(scene,[box('a',[0,1,0],[8,4,8]),ball('b',[0,1,0],6,'remove')],capsule),null,'no viewpoint inside the area');
 assert.equal(viewpointSeed({...scene,viewpoints:[]},area,capsule),null);
});

test('without a viewpoint the search starts above the ground at the centre of the first area',()=>{
 const next=random(3),x=[],y=[],z=[];
 // Ground near height 5 with a little noise, a canopy at 12, and a few strays below the ground, in the world.
 for(let i=0;i<4000;i++){x.push(20+next()*10-5);z.push(-10+next()*10-5);y.push(5+next()*.06-.03);}
 for(let i=0;i<1500;i++){x.push(20+next()*10-5);z.push(-10+next()*10-5);y.push(12+next());}
 for(let i=0;i<40;i++){x.push(20+next()*10-5);z.push(-10+next()*10-5);y.push(2+next());}
 const transform={position:[0,0,0],rotation:[0,0,0],scale:2},capsule={height:1.6,radius:.2};
 // The first "add" shape is centred at (10,3,-5) in scene units, (20,6,-10) in the world; earlier "remove" shapes do not count.
 const seed=groundSeed(Float32Array.from(x),Float32Array.from(y),Float32Array.from(z),x.length,[ball('r',[0,0,0],1,'remove'),box('a',[10,3,-5],[4,4,4]),box('b',[90,0,0],[1,1,1])],transform,capsule);
 close(seed[0],20,1e-9);close(seed[2],-10,1e-9);close(seed[1],5+1.2,.05,'three quarters of the capsule above the ground');
 // A sparse scene: the column widens until it holds enough Gaussians.
 const sparse=groundSeed(Float32Array.from({length:40},(_v,i)=>30+i),new Float32Array(40).fill(7),new Float32Array(40),40,[box('a',[0,0,0],[1,1,1])],identity,capsule);
 close(sparse[1],7+1.2,1e-6);assert.equal(sparse[0],0);
 // Only the first `count` rows are looked at.
 assert.equal(groundSeed(Float32Array.of(0),Float32Array.of(0),Float32Array.of(0),0,[box('a',[0,0,0],[1,1,1])],identity,capsule),null);
 assert.equal(groundSeed(Float32Array.of(0),Float32Array.of(0),Float32Array.of(0),1,[ball('r',[0,0,0],1,'remove')],identity,capsule),null);
});

const bound=(min,max)=>({min,max});
const lodMeta=()=>({lodLevels:2,filenames:['0_0/meta.json','0_1/meta.json','1_0/meta.json'],tree:{bound:bound([0,0,0],[40,2,10]),children:[
 // File 1 is listed first in the tree, but its rows come after file 0's.
 {bound:bound([20,0,0],[30,2,10]),lods:{0:{file:1,offset:0,count:300},1:{file:2,offset:0,count:30}}},
 {bound:bound([0,0,0],[20,2,10]),children:[
  {bound:bound([10,0,0],[20,2,10]),lods:{0:{file:0,offset:100,count:150}}},
  {bound:bound([0,0,0],[10,2,10]),lods:{0:{file:0,offset:0,count:100},1:{file:2,offset:30,count:10}}}
 ]},
 {bound:bound([30,0,0],[40,2,10]),lods:{0:{file:1,offset:300,count:50}}},
 // A node with only a coarse level contributes no level-0 rows.
 {bound:bound([0,0,0],[40,2,10]),lods:{1:{file:2,offset:40,count:5}}}
]}});
test('leaves of a streamed scene map to level-0 rows in file order',()=>{
 const index=finestLodLeaves(lodMeta());
 assert.equal(index.total,600);
 assert.deepEqual(index.leaves.map(leaf=>[leaf.start,leaf.count,leaf.bound.min[0]]),[[0,100,0],[100,150,10],[250,300,20],[550,50,30]]);
 // Anything that does not pin every row down means the scene is read whole.
 const broken=[
  meta=>{delete meta.tree.children[0].bound;},
  meta=>{meta.tree.children[0].bound.min[0]=NaN;},
  meta=>{meta.tree.children[0].bound.min[0]=99;},
  meta=>{meta.tree.children[1].children[0].lods[0].offset=120;},// a gap inside file 0
  meta=>{meta.tree.children[2].lods[0].offset=250;},// overlapping rows in file 1
  meta=>{meta.tree.children[0].lods[0].file=7;},
  meta=>{meta.tree.children[0].lods[0].count=-1;},
  meta=>{meta.tree.children='none';},
  meta=>{meta.tree={bound:bound([0,0,0],[1,1,1])};},
  meta=>{delete meta.filenames;}
 ];
 for(const change of broken){const meta=lodMeta();change(meta);assert.equal(finestLodLeaves(meta),null,change.toString());}
 for(const value of [null,undefined,'text',{}])assert.equal(finestLodLeaves(value),null);
});

test('only leaves whose bounds can hold selected Gaussians are read',()=>{
 const index=finestLodLeaves(lodMeta());
 // A box over x 12 to 26 touches the second and third leaves; their rows are adjacent and merge.
 const middle=selectLeafRows(index,[box('a',[19,1,5],[14,4,12])]);
 assert.deepEqual(middle.ranges,[{start:100,count:450}]);assert.equal(middle.rows,450);assert.equal(middle.leaves.length,2);
 // Two separate areas give two ranges.
 const ends=selectLeafRows(index,[box('a',[2,1,5],[2,2,2]),ball('b',[38,1,5],1.5)]);
 assert.deepEqual(ends.ranges,[{start:0,count:100},{start:550,count:50}]);
 // Shapes that take away never cause a leaf to be skipped, and alone they select nothing.
 assert.equal(selectLeafRows(index,[box('a',[20,1,5],[60,8,20]),box('r',[20,1,5],[60,8,20],[0,0,0],'remove')]).rows,600);
 assert.equal(selectLeafRows(index,[box('r',[20,1,5],[60,8,20],[0,0,0],'remove')]).rows,0);
 assert.equal(selectLeafRows(index,[box('a',[20,50,5],[60,8,20])]).rows,0);
});

test('the bounds test never skips a box that holds a selected point',()=>{
 const next=random(11);
 for(let trial=0;trial<300;trial++){
  const volumes=Array.from({length:1+Math.floor(next()*3)},(_value,index)=>next()<.5
   ?box('s'+index,[next()*20-10,next()*20-10,next()*20-10],[.5+next()*8,.5+next()*8,.5+next()*8],[next()*6,next()*6,next()*6],next()<.8?'add':'remove')
   :ball('s'+index,[next()*20-10,next()*20-10,next()*20-10],.5+next()*5,next()<.8?'add':'remove'));
  const selected=compileSelection(volumes),min=[next()*24-12,next()*24-12,next()*24-12],leaf=bound(min,min.map(value=>value+.2+next()*4)),meets=boundMeetsSelection(leaf,volumes);
  for(let sample=0;sample<60;sample++){
   const point=leaf.min.map((low,axis)=>low+next()*(leaf.max[axis]-low));
   if(selected(...point))assert.equal(meets,true,`trial ${trial}: a selected point lies in a skipped box`);
  }
 }
 // And it does skip: boxes clearly apart from a turned box and from a ball.
 assert.equal(boundMeetsSelection(bound([5,0,0],[6,1,1]),[box('a',[0,0,0],[2,2,2],[0,Math.PI/4,0])]),false);
 assert.equal(boundMeetsSelection(bound([1.2,0,0],[1.4,1,1]),[box('a',[0,0,0],[2,2,2],[0,Math.PI/4,0])]),true,'the turned corner reaches past x = 1');
 assert.equal(boundMeetsSelection(bound([2.1,2.1,2.1],[3,3,3]),[ball('b',[0,0,0],3)]),false,'outside the ball although inside its bounding box');
 assert.equal(boundMeetsSelection(bound([1,1,1],[3,3,3]),[ball('b',[0,0,0],3)]),true);
});

test('a Gaussian is checked against the box of the leaf it was read from',()=>{
 const leaf=bound([0,0,0],[10,2,10]);
 assert.equal(insideLeafBound(leaf,5,1,5),true);assert.equal(insideLeafBound(leaf,10.05,2.05,-.05),true,'rounding of stored positions is allowed for');
 assert.equal(insideLeafBound(leaf,5,-1,5),false);
 // A tree in another frame than the Gaussians, such as a flipped Y, is caught.
 assert.equal(insideLeafBound(bound([0,3,0],[10,5,10]),5,-4,5),false);
});

test('pipeline log events become progress phases, and warnings are kept',()=>{
 const events=logProgress(),feed=list=>list.map(event=>events(event));
 assert.deepEqual(feed([
  {kind:'scopeStart',depth:0,name:'Build voxels'},
  {kind:'scopeStart',depth:1,name:'Building BVH'},
  {kind:'scopeEnd',depth:1,name:'Building BVH',durationMs:5},
  {kind:'barStart',depth:1,name:'Voxelizing',total:40},
  {kind:'barTick',depth:1,name:'Voxelizing',current:12,total:40},
  {kind:'barEnd',depth:1,name:'Voxelizing',durationMs:900,current:40,total:40},
  {kind:'scopeStart',depth:1,name:'Fill floor'},
  {kind:'barStart',depth:2,name:'Dilating',total:8},
  {kind:'barTick',depth:2,name:'Dilating',current:3,total:8},
  {kind:'barEnd',depth:2,name:'Dilating',durationMs:9,current:8,total:8},
  {kind:'scopeEnd',depth:1,name:'Fill floor',durationMs:20},
  {kind:'scopeStart',depth:1,name:'Carve'},
  {kind:'message',depth:2,level:'warn',text:'seed (1, 2, 3) outside grid, skipping carve'},
  {kind:'message',depth:2,level:'info',text:'octree depth: 7'},
  {kind:'barTick',depth:2,name:'BFS',current:5,total:90},
  {kind:'scopeEnd',depth:1,name:'Carve',durationMs:3},
  {kind:'scopeStart',depth:1,name:'Something new'},
  {kind:'output',text:'ignored'}
 ]),[
  {phase:'Building collision voxels…'},
  {phase:'Indexing Gaussians…'},
  null,
  {phase:'Voxelizing on the GPU…',completed:0,total:40},
  {phase:'Voxelizing on the GPU…',completed:12,total:40},
  null,
  {phase:'Filling below the ground…'},
  {phase:'Filling below the ground…',completed:0,total:8},
  {phase:'Filling below the ground…',completed:3,total:8},
  null,
  null,
  {phase:'Finding walkable space…'},
  null,
  null,
  {phase:'Finding walkable space…',completed:5,total:90},
  null,
  // A stage this version does not know keeps the overall phase.
  {phase:'Building collision voxels…'},
  null
 ]);
 assert.deepEqual(events.warnings,['seed (1, 2, 3) outside grid, skipping carve']);
 assert.equal(events(undefined),null);
});

test('scene bounds are estimated from the main cloud, not from stray Gaussians',()=>{
 const next=random(5),sampler=new SceneBoundsSampler({padding:.5});
 for(let i=0;i<30000;i++)sampler.add(next()*20-10,next()*4,next()*10-5);
 // Far strays and unreadable positions.
 for(let i=0;i<20;i++)sampler.add(5000+i,-3000,900);
 sampler.add(NaN,0,0);sampler.add(0,Infinity,0);sampler.add(1e9,0,0);
 const result=sampler.finish();
 assert.deepEqual({id:result.id,type:result.type,operation:result.operation,rotation:result.rotation},{id:'scene-bounds',type:'box',operation:'add',rotation:[0,0,0]});
 [[0,2,0],[21,5,11]].forEach((expected,part)=>expected.forEach((value,axis)=>close((part?result.size:result.position)[axis],value,.35)));
 assert.equal(sampler.points.length,8192,'memory stays bounded however many Gaussians pass');
 assert.throws(()=>new SceneBoundsSampler().finish(),/No finite splat positions/);
 assert.throws(()=>new SceneBoundsSampler({padding:-1}),/Invalid/);
 // One point still gives a box with a size.
 const single=new SceneBoundsSampler({padding:.25});single.add(1,2,3);assert.deepEqual(single.finish().size,[.5,.5,.5]);
});

test('open scenes get one invisible Gaussian at the top of the area for headroom',()=>{
 const row=headroomRow({min:[-4,1,10],max:[6,9,30]});
 assert.equal(row.length,GAUSSIAN_COLUMNS.length);
 assert.deepEqual(row.slice(0,3),[1,9,20],'centred over the area, at its top');
 assert.deepEqual(row.slice(3,7),[1,0,0,0]);
 // A millimetre across and far below any opacity threshold the editor allows (1%).
 assert.ok(Math.exp(row[7])<.0011&&1/(1+Math.exp(-row[10]))<1e-9);
 const sink=new SelectedGaussians();sink.push(...row);assert.equal(sink.count,1);
});

test('the capsule follows the walking height of the scene, then the project',()=>{
 assert.deepEqual(voxelCapsule(undefined,{}),{height:1.7,radius:.2});
 assert.deepEqual(voxelCapsule({navigation:{baseSpeed:2,walkHeight:1.5}},{}),{height:1.5,radius:.2});
 assert.deepEqual(voxelCapsule({navigation:{baseSpeed:2,walkHeight:1.5}},{walkHeight:2}),{height:2,radius:.2});
});

test('the saved record names what the voxels were made from and shares nothing with the project',()=>{
 const transform={position:[1,2,3],rotation:[0,.5,0],scale:2},volumes=[box('a',[0,0,0],[1,1,1])],options={detail:'auto',sceneType:'open',opacityCutoff:.1},seed=[1,2,3],capsule={height:1.7,radius:.2};
 const record=voxelStudioBlock({transform,scope:'selected',volumes,options,seed,capsule});
 assert.deepEqual(record,{version:1,sourceTransform:transform,volumes,scope:'selected',options,seed,capsule});
 assert.deepEqual(Object.keys(record),['version','sourceTransform','volumes','scope','options','seed','capsule']);
 transform.position[0]=99;volumes[0].size[0]=99;seed[0]=99;capsule.height=9;options.detail=.5;
 assert.equal(record.sourceTransform.position[0],1);assert.equal(record.volumes[0].size[0],1);assert.equal(record.seed[0],1);assert.equal(record.capsule.height,1.7);assert.equal(record.options.detail,'auto');
});

test('the summary gives voxel size, file size and time, and warns above about 8 MB',()=>{
 const stats={voxelSize:.05,automatic:true,selected:12484546,jsonBytes:1400,binBytes:686000,seconds:{read:9.5,voxel:21.2,total:30.7},warnings:[]};
 assert.deepEqual(voxelSummary(stats),{text:'5 cm voxels (automatic) · 671 kB · 31 s',warnings:[]});
 const large=voxelSummary({...stats,voxelSize:.1,automatic:false,binBytes:27.6*1048576,seconds:{read:28,voxel:42,total:70.4},warnings:['Something the pipeline said.']});
 assert.equal(large.text,'10 cm voxels · 27.6 MB · 70 s');
 assert.deepEqual(large.warnings,['The collision file is 27.6 MB, which visitors download whole. Choose a coarser detail or a smaller area.','Something the pipeline said.']);
 assert.equal(LARGE_VOXEL_FILE_BYTES,8*1048576);
 assert.equal(voxelSummary({...stats,binBytes:LARGE_VOXEL_FILE_BYTES}).warnings.length,0);assert.equal(voxelSummary({...stats,binBytes:LARGE_VOXEL_FILE_BYTES+1}).warnings.length,1);
 assert.equal(voxelSummary({...stats,jsonBytes:100,binBytes:200,seconds:{read:0,voxel:0,total:.2}}).text,'5 cm voxels (automatic) · 1 kB · 1 s');
 assert.deepEqual([.05,.1,.2,.5,1].map(voxelSizeLabel),['5 cm','10 cm','20 cm','50 cm','1 m']);
});

// What the collision was made from, as `collisionChanges` reads it back.
const madeFrom=(scene,navigation)=>{
 const volumes=selectionVolumes(scene.collisionAuthoring),capsule=voxelCapsule({navigation},scene);
 return voxelStudioBlock({transform:scene.transform,scope:scene.collisionAuthoring.scope,volumes,options:scene.collisionAuthoring.options,seed:viewpointSeed(scene,volumes,capsule)?.seed||[0,0,0],capsule});
};
const authoredScene=()=>{
 const scene=newScene('one','One','one/lod-meta.json');
 scene.transform={position:[10,2,-4],rotation:[0,Math.PI,0],scale:2};
 scene.viewpoints=[{id:'start',name:'Start',position:[0,1.7,3],rotation:[0,0,0]}];
 scene.collisionAuthoring={scope:'selected',volumes:[box('a',[0,1,0],[8,4,8]),box('b',[0,1,6],[4,4,4],[0,.4,0]),ball('r',[2,1,0],1,'remove')],options:{detail:'auto',sceneType:'open',opacityCutoff:.1}};
 return scene;
};

test('what changed since a collision was generated: the area, or only the settings',()=>{
 const scene=authoredScene(),studio=madeFrom(scene);
 assert.deepEqual(collisionChanges(studio,scene),{area:false,settings:false},'an unchanged scene');
 const edit=change=>{const next=structuredClone(scene);change(next);return collisionChanges(studio,next);};
 assert.deepEqual(edit(s=>{s.collisionAuthoring.volumes[0].position[0]+=.01;}),{area:true,settings:false},'a moved shape');
 assert.deepEqual(edit(s=>{s.collisionAuthoring.volumes[1].rotation[1]+=.01;}),{area:true,settings:false},'a rotated box');
 assert.deepEqual(edit(s=>{s.collisionAuthoring.volumes[0].position[0]+=1e-8;}),{area:false,settings:false},'a shape moved by less than the tolerance');
 assert.deepEqual(edit(s=>{s.collisionAuthoring.volumes[2].operation='add';}),{area:true,settings:false},'a shape that changes sides');
 assert.deepEqual(edit(s=>{s.collisionAuthoring.volumes.reverse();s.collisionAuthoring.volumes.forEach((volume,index)=>{volume.id='renamed-'+index;});}),{area:false,settings:false},'a reordered, renamed list');
 assert.deepEqual(edit(s=>{s.collisionAuthoring.volumes.pop();}),{area:true,settings:false},'a shape fewer');
 assert.deepEqual(edit(s=>{s.collisionAuthoring.options.opacityCutoff=.2;}),{area:false,settings:true},'the opacity threshold');
 assert.deepEqual(edit(s=>{s.collisionAuthoring.options.detail=.2;}),{area:false,settings:true},'the detail');
 assert.deepEqual(edit(s=>{s.collisionAuthoring.options.sceneType='room';}),{area:false,settings:true},'the scene type');
 assert.deepEqual(collisionChanges(studio,scene,{walkHeight:1.9}),{area:false,settings:true},'the walking height');
 assert.deepEqual(edit(s=>{s.viewpoints[0].position=[0,1.72,3];}),{area:false,settings:true},'a walking start moved by 2 cm');
 assert.deepEqual(edit(s=>{s.viewpoints[0].position=[0,1.7005,3];}),{area:false,settings:false},'a walking start moved by 0.5 mm (1 mm in the world is the limit)');
 assert.deepEqual(collisionChanges(undefined,scene),{area:false,settings:false},'a file without a Studio record');
 // scope: an entire-scene area is its bounds
 const whole=structuredClone(scene);whole.collisionAuthoring={...whole.collisionAuthoring,scope:'entire',bounds:box('scene-bounds',[0,1,0],[20,6,20])};
 const wholeStudio=madeFrom(whole);
 assert.deepEqual(collisionChanges(wholeStudio,whole),{area:false,settings:false});
 whole.collisionAuthoring.bounds.size[0]=21;assert.deepEqual(collisionChanges(wholeStudio,whole),{area:true,settings:false});
});

test('the facts of a collision that was loaded leave out the time and "(automatic)"',()=>{
 assert.equal(collisionFacts({voxelSize:.05,bytes:{json:1400,bin:686000}}),'5 cm voxels · 671 kB');
 assert.equal(collisionFacts({voxelSize:.1,bytes:{json:1500,bin:27.6*1048576}}),'10 cm voxels · 27.6 MB');
 assert.equal(largeFileWarning(27.6*1048576),'The collision file is 27.6 MB, which visitors download whole. Choose a coarser detail or a smaller area.');
});
