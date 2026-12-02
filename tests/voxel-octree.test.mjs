// The octree file format: what the test builder writes, what the ported reader
// reads, and both against PlayCanvas splat-transform, which defines the format.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {buildVoxelOctree} from '../shared/voxel/octree-builder.mjs';
import {parseVoxelCollision,VoxelCollision,SOLID_LEAF_MARKER} from '../shared/voxel/collision.mjs';
import {random,voxelScene} from './voxel-fixture.mjs';

const sha256=buffer=>createHash('sha256').update(new Uint8Array(buffer)).digest('hex');
const grid=(size,fill)=>{const data=new Uint8Array(size[0]*size[1]*size[2]),at=(x,y,z)=>x+size[0]*(y+size[1]*z);for(let z=0;z<size[2];z++)for(let y=0;y<size[1];y++)for(let x=0;x<size[0];x++)data[at(x,y,z)]=fill(x,y,z)?1:0;return (x,y,z)=>data[at(x,y,z)]===1;};
/** Every voxel of the grid and a border around it reads back as it was written. */
function assertReadsBack(collision,size,solid,label){
 for(let z=-1;z<=collision.numVoxelsZ;z++)for(let y=-1;y<=collision.numVoxelsY;y++)for(let x=-1;x<=collision.numVoxelsX;x++){
  const expected=x>=0&&y>=0&&z>=0&&x<size[0]&&y<size[1]&&z<size[2]&&solid(x,y,z);
  if(collision.isVoxelSolid(x,y,z)!==expected)assert.fail(`${label}: voxel ${x},${y},${z} should be ${expected?'solid':'empty'}`);
 }
}

test('random grids written by the builder read back voxel for voxel',()=>{
 const rnd=random(7);let shallow=0,collapsed=0;
 for(let trial=0;trial<60;trial++){
  const size=[1+Math.floor(rnd()*36),1+Math.floor(rnd()*36),1+Math.floor(rnd()*36)],kind=trial%5,density=rnd();
  const solid=grid(size,(x,y,z)=>kind===0?rnd()<density:kind===1?true:kind===2?x<5&&y<5&&z<5&&rnd()<.7:kind===3?y<size[1]/2||rnd()<.02:rnd()<.002);
  const {metadata,buffer}=buildVoxelOctree({size,solid,voxelResolution:.05,origin:[-1.5,.25,3]}),collision=parseVoxelCollision(metadata,buffer);
  assert.deepEqual([collision.numVoxelsX,collision.numVoxelsY,collision.numVoxelsZ],size.map(n=>Math.ceil(n/4)*4),'the grid is whole blocks');
  assert.equal(buffer.byteLength,(metadata.nodeCount+metadata.leafDataCount)*4);
  assertReadsBack(collision,size,solid,`trial ${trial}`);
  if(metadata.treeDepth<Math.max(1,Math.ceil(Math.log2(Math.max(...size.map(n=>Math.ceil(n/4)))))))shallow++;
  if(collision.nodes.includes(SOLID_LEAF_MARKER))collapsed++;
 }
 // The cases worth having: a tree shallower than its grid, and solid regions stored as one node.
 assert.ok(shallow>5,'some trees stop short of the grid');assert.ok(collapsed>10,'some regions collapse to a solid node');
});

test('readBlock gives the same voxels as isVoxelSolid, a block at a time',()=>{
 const rnd=random(3),size=[23,17,30],solid=grid(size,(x,y,z)=>y<6||rnd()<.2),{metadata,buffer}=buildVoxelOctree({size,solid}),collision=parseVoxelCollision(metadata,buffer),mask=new Uint32Array(2);
 for(let bz=-1;bz<=8;bz++)for(let by=-1;by<=5;by++)for(let bx=-1;bx<=6;bx++){
  collision.readBlock(bx,by,bz,mask);
  for(let bit=0;bit<64;bit++)assert.equal(((mask[bit>>5]>>>(bit&31))&1)===1,collision.isVoxelSolid(bx*4+(bit&3),by*4+((bit>>2)&3),bz*4+(bit>>4)),`block ${bx},${by},${bz} bit ${bit}`);
 }
});

test('the builder writes the bytes splat-transform 3.13.1 writes for the same voxels',()=>{
 // Recorded from upstream's buildSparseOctree (src/lib/writers/sparse-octree.ts at v3.13.1) run on
 // these grids. Upstream is not a dependency of this repository, so its output is pinned here.
 const noise=(()=>{const r=random(11),d=new Uint8Array(20*13*9).map(()=>r()<.3?1:0);return (x,y,z)=>d[x+20*(y+13*z)]===1;})();
 const cases=[
  ['noise',[20,13,9],noise,{treeDepth:3,numInteriorNodes:15,numMixedLeaves:59,nodeCount:74,leafDataCount:118},'a6f2e9e0161a24a1407a7510f2c1e19cace3033a2bd9cdd82842b8f4afdf5e37'],
  // everything occupied sits in the grid's low corner: upstream stops the tree at depth 1 of the 4 the grid spans
  ['low corner',[40,8,8],(x,y,z)=>x<6&&y<5&&z<7&&(x+2*y+3*z)%4!==0,{treeDepth:1,numInteriorNodes:1,numMixedLeaves:8,nodeCount:9,leafDataCount:16},'13f34fa3278b3e110669188a3f6fb471ec715094a9be441c21e6a9101672da12'],
  // the lower half is solid: upstream stores it as four solid nodes
  ['slab',[32,32,32],(x,y,z)=>y<16||(x===20&&z===9),{treeDepth:3,numInteriorNodes:4,numMixedLeaves:4,nodeCount:12,leafDataCount:8},'08a52e3510cadf9311b2b031dd1e01cfdb18eb70d8c17ad426c9c0ec5e10daa8']
 ];
 for(const [name,size,solid,counts,hash]of cases){
  const {metadata,buffer}=buildVoxelOctree({size,solid});
  assert.deepEqual({treeDepth:metadata.treeDepth,numInteriorNodes:metadata.numInteriorNodes,numMixedLeaves:metadata.numMixedLeaves,nodeCount:metadata.nodeCount,leafDataCount:metadata.leafDataCount},counts,name);
  assert.equal(sha256(buffer),hash,name);
  assert.equal(metadata.version,'1.1');assert.equal(metadata.leafSize,4);
  assertReadsBack(parseVoxelCollision(metadata,buffer),size,solid,name);
 }
});

test('a tree shallower than its grid reads as empty beyond the tree',()=>{
 // Upstream's reader keeps only the low bits of a block's position, so it would find the one solid
 // voxel again 8 and 16 voxels along. Its own pipeline never writes such a grid; ours might.
 const {metadata,buffer}=buildVoxelOctree({size:[64,8,8],solid:(x,y,z)=>x===0&&y===0&&z===0}),collision=parseVoxelCollision(metadata,buffer),mask=new Uint32Array(2);
 assert.equal(metadata.treeDepth,1);assert.equal(collision.numVoxelsX,64);
 assert.equal(collision.isVoxelSolid(0,0,0),true);
 for(const x of [8,16,32,56])assert.equal(collision.isVoxelSolid(x,0,0),false,`voxel ${x},0,0`);
 collision.readBlock(2,0,0,mask);assert.deepEqual([...mask],[0,0]);
 assert.equal(collision.queryRay(3.1,.025,.025,-1,0,0,10)?.x.toFixed(3),'0.050','a ray from the far end crosses the empty grid to the one voxel');
});

test('empty and fully solid grids are valid files',()=>{
 const empty=buildVoxelOctree({size:[8,8,8],solid:()=>false});
 assert.equal(empty.buffer.byteLength,0);assert.equal(empty.metadata.treeDepth,1);
 const nothing=parseVoxelCollision(empty.metadata,empty.buffer),out={x:9,y:9,z:9};
 assert.equal(nothing.isVoxelSolid(1,1,1),false);assert.equal(nothing.queryRay(.2,1,.2,0,-1,0,5),null);
 assert.equal(nothing.querySphere(.2,.2,.2,.1,out),false);assert.equal(nothing.queryCapsule(.2,.2,.2,.05,.1,out),false);assert.deepEqual(out,{x:9,y:9,z:9});
 assert.equal(nothing.querySphere(.2,.2,.2,.3,out),true,'an empty grid still has its faces');
 const full=buildVoxelOctree({size:[16,16,16],solid:()=>true});
 assert.deepEqual([...new Uint32Array(full.buffer)],[SOLID_LEAF_MARKER],'one solid node');
 const everything=parseVoxelCollision(full.metadata,full.buffer);
 assert.equal(everything.isVoxelSolid(15,0,7),true);assert.equal(everything.isVoxelSolid(16,0,7),false,'outside the grid there is no data');assert.equal(everything.blocksShape(16,0,7),true,'and no room for a shape');
});

for(const name of ['tiny','carved'])test(`an octree written by splat-transform itself reads as the scene it was made from (${name})`,async()=>{
 // tests/fixtures/voxel/make-ply.mjs wrote the splats: a 4 m square floor at y = 0, a wall along
 // z = 1 up to 1.6 m with a doorway 0.8 m wide and 1.2 m high at x = 0, and a post 1 m tall at
 // (1.2, -1.2). splat-transform 3.13.1 voxelized them at 0.1 m: `tiny` as they are, `carved` with
 // --voxel-floor-fill --voxel-carve 1.6,0.2 --seed-pos 0,1,-1. Neither is symmetric in X or Z,
 // so a flipped or swapped axis in the reader would show.
 const directory=new URL('./fixtures/voxel/',import.meta.url),metadata=JSON.parse(await fs.readFile(new URL(name+'.voxel.json',directory),'utf8'));
 assert.match(metadata.asset.generator,/^splat-transform v3\.13\.1$/);assert.equal(metadata.version,'1.1');
 const collision=parseVoxelCollision(metadata,await fs.readFile(new URL(name+'.voxel.bin',directory)));
 assert.ok(collision instanceof VoxelCollision);assert.equal(collision.voxelResolution,.1);assert.equal(collision.treeDepth,metadata.treeDepth);
 const solid=(x,y,z)=>collision.isVoxelSolid(Math.floor((x-collision.gridMinX)/.1),Math.floor((y-collision.gridMinY)/.1),Math.floor((z-collision.gridMinZ)/.1));
 const down=(x,z)=>collision.queryRay(x,1.85,z,0,-1,0,5);
 // the open floor, seen from above
 for(const [x,z]of [[0,-1],[-1.5,-1.5],[1.5,0]]){const hit=down(x,z);assert.ok(hit&&Math.abs(hit.y-.1)<.11,`floor at ${x},${z}: ${hit?.y}`);}
 // the post is where it was put and not at its mirror images
 assert.ok(solid(1.2,.6,-1.2),'post');assert.ok(!solid(-1.2,.6,-1.2),'no post mirrored in X');assert.ok(!solid(-1.2,.6,.4)&&!solid(1.2,.6,.4),'nor in Z');
 const post=collision.queryRay(-1,.6,-1.2,1,0,0,5);assert.ok(post&&Math.abs(post.x-1.05)<.11,`a ray along X meets the post: ${post?.x}`);
 if(name==='tiny'){
  // the wall with its doorway: solid beside and above the opening, open through it
  assert.ok(solid(-1,.6,1)&&solid(1,.6,1)&&solid(0,1.45,1),'wall');assert.ok(!solid(0,.6,1),'doorway');assert.ok(!solid(-1,.6,-1)&&!solid(1,.6,-1),'no wall mirrored in Z');
  const through=collision.queryRay(0,.6,-1,0,0,1,1.9),blocked=collision.queryRay(1,.6,-1,0,0,1,5);
  assert.equal(through,null,'a ray passes through the doorway');assert.ok(blocked&&Math.abs(blocked.z-.85)<.11,`a ray beside it stops at the wall: ${blocked?.z}`);
  assert.equal(collision.isVoxelSolid(0,0,0),false,'nothing in the grid corner');
 }else{
  // carving from a seed in front of the wall leaves that room and fills the rest: the doorway is
  // too low for the 1.6 m capsule, so the wall is closed, and the grid's border is solid
  assert.ok(solid(0,.6,1),'the doorway is filled');assert.ok(solid(-2.6,.6,-1)&&solid(2.6,.6,-1)&&solid(0,.6,-2.6),'the border is solid');
  assert.ok(!solid(0,.6,-1)&&!solid(0,1.85,-1),'the room is open, to the top of the grid');
 }
});

test('parseVoxelCollision accepts a Node Buffer at an odd offset and copies the data',()=>{
 const {metadata,buffer}=voxelScene({size:[1,1,1],res:.1}).box(0,0,0,1,.3,1).octree(),bytes=new Uint8Array(buffer.byteLength+3);
 bytes.set(new Uint8Array(buffer),3);
 const view=bytes.subarray(3),collision=parseVoxelCollision(metadata,view);
 assert.equal(collision.isVoxelSolid(5,2,5),true);assert.equal(collision.isVoxelSolid(5,3,5),false);
 bytes.fill(0);assert.equal(collision.isVoxelSolid(5,2,5),true,'the collider keeps its own copy');
});

test('parseVoxelCollision says what is wrong with a file it cannot use',()=>{
 const {metadata,buffer}=voxelScene({size:[2,1,2],res:.1}).box(0,0,0,2,.2,2).box(.5,.2,.5,.9,.7,.9).octree();
 assert.ok(metadata.nodeCount>3&&metadata.leafDataCount>0);
 const rejects=(change,pattern,data=buffer)=>assert.throws(()=>parseVoxelCollision(typeof change==='function'?change():{...metadata,...change},data),error=>error instanceof Error&&/^Voxel collision cannot be read: /.test(error.message)&&pattern.test(error.message),String(pattern));
 parseVoxelCollision(metadata,buffer);parseVoxelCollision({...metadata,version:'1.2'},buffer);
 rejects(()=>null,/metadata/);
 rejects({version:undefined},/version/);rejects({version:'2.0'},/version 2\.0 is not supported/);
 // 1.0 stored X and Y negated; reading it as 1.1 would mirror the scene without a word
 rejects({version:'1.0'},/version 1\.0 is not supported/);
 rejects({gridBounds:{min:[0,0,0]}},/gridBounds/);rejects({gridBounds:{min:[0,0,0],max:[1,NaN,1]}},/gridBounds/);rejects({gridBounds:{min:[0,0,0],max:[2,0,2]}},/gridBounds spans 0 voxels on axis y/);
 rejects({voxelResolution:0},/resolution/);rejects({voxelResolution:-.1},/resolution/);rejects({voxelResolution:'0.1'},/resolution/);
 rejects({leafSize:8},/leaf size 8 is not 4/);rejects({treeDepth:0},/tree depth/);rejects({treeDepth:2.5},/tree depth/);rejects({treeDepth:18},/tree depth/);
 rejects({nodeCount:-1},/nodeCount/);rejects({leafDataCount:metadata.leafDataCount+1},/odd/);
 // counts that do not fit the buffer: a truncated download, or a .bin from another generation
 rejects({},/binary file is \d+ bytes, and its metadata describes \d+/,buffer.slice(0,buffer.byteLength-4));
 rejects({nodeCount:metadata.nodeCount+1},/binary file/);rejects({},/binary file/,new ArrayBuffer(buffer.byteLength+8));
 rejects({},/ArrayBuffer/,'not bytes');
 // counts that fit but split the file in the wrong place, and damaged nodes
 rejects({nodeCount:metadata.nodeCount-2,leafDataCount:metadata.leafDataCount+2},/damaged/);
 const damage=(index,value)=>{const copy=buffer.slice(0);new Uint32Array(copy)[index]=value;return copy;};
 rejects({},/damaged: node 0 names children/,damage(0,0x03000000|metadata.nodeCount));
 rejects({},/damaged/,damage(metadata.nodeCount-1,0x00ffffff));
 rejects({treeDepth:metadata.treeDepth-1},/damaged/);
});
