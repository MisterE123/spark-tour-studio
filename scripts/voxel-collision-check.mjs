// End-to-end check of voxel collision generation in a real browser: the
// Studio's worker reads a small streamed SOG scene over http, selects an
// authored box, and runs the GPU voxel pipeline. The resulting octree is read
// back and compared with the scene it was made from.
//
//   node scripts/voxel-collision-check.mjs
//
// Uses a software WebGPU adapter unless SPARK_VOXEL_HARDWARE=1. Software
// voxelization is slow, so the scenes are tiny (about 7,100 and 9,600 Gaussians) and the
// voxels are 20 cm. SPARK_TEST_BROWSER_CHANNEL selects the browser (default
// chromium; `chrome` for the installed one).
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {chromium} from '@playwright/test';
import {Euler,Matrix4,Quaternion,Vector3} from 'three';
import {Column,DataTable,MemoryFileSystem,Transform,dataTableToChunkSource,logger,writeLodSource} from '@playcanvas/splat-transform';
import {buildVoxelLab} from './build-voxel-lab.mjs';
import {sceneMatrix} from '../shared/collision-selection.mjs';
import {parseVoxelMetadata} from '../shared/voxel-collision-files.mjs';
const {startServer}=createRequire(import.meta.url)('../desktop/server.cjs');

const folder=path.resolve('test-output','voxel-collision-check-'+Date.now());
const stage=async text=>{console.log(text);await fs.writeFile(path.join(folder,'progress.json'),JSON.stringify({stage:text,time:new Date().toISOString()}));};
await fs.mkdir(folder,{recursive:true});

// The scene is designed in the world: a 6 m square floor at height 5 around
// CENTRE and a wall 1.2 m long and 1.6 m high standing on it. It is stored
// through the inverse of a scene transform that flips, turns, scales and
// moves it, so a mistake in the world-frame conversion shows in the result.
const CENTRE=[20,5,-10],SPACING=.075;
const transform={position:[12,-3,7],rotation:[Math.PI,.6,0],scale:2};
const toLocal=sceneMatrix(transform).invert(),turnBack=new Quaternion().setFromEuler(new Euler(...transform.rotation,'YXZ')).invert();
const gaussians=[];
// A Gaussian flat along one world axis: thin (1.2 cm) across the surface, 5 cm along it.
// In the file every Gaussian carries the inverse scene rotation, so in the world it is axis-aligned.
const add=(x,y,z,thinAxis)=>{const point=new Vector3(x,y,z).applyMatrix4(toLocal),scale=[.05,.05,.05];scale[thinAxis]=.012;gaussians.push({point,scale:scale.map(value=>Math.log(value/transform.scale)),rotation:turnBack});};
for(let ix=0;ix<80;ix++)for(let iz=0;iz<80;iz++)add(CENTRE[0]-3+(ix+.5)*SPACING,CENTRE[1],CENTRE[2]-3+(iz+.5)*SPACING,1);
for(const side of [-.04,.04])for(let iz=0;iz<16;iz++)for(let iy=0;iy<22;iy++)add(CENTRE[0]+.6+side,CENTRE[1]+(iy+.5)*SPACING,CENTRE[2]-.6+(iz+.5)*SPACING,0);
// Writes Gaussians, given in file coordinates, as a streamed SOG scene under `name`.
async function writeScene(name,list){
 const count=list.length,names=['x','y','z','rot_0','rot_1','rot_2','rot_3','scale_0','scale_1','scale_2','opacity','f_dc_0','f_dc_1','f_dc_2'],columns=Object.fromEntries(names.map(name=>[name,new Float32Array(count)]));
 list.forEach(({point,scale,rotation},index)=>{
  columns.x[index]=point.x;columns.y[index]=point.y;columns.z[index]=point.z;
  columns.rot_0[index]=rotation.w;columns.rot_1[index]=rotation.x;columns.rot_2[index]=rotation.y;columns.rot_3[index]=rotation.z;
  columns.scale_0[index]=scale[0];columns.scale_1[index]=scale[1];columns.scale_2[index]=scale[2];
  columns.opacity[index]=3;// logit of 0.95
 });
 logger.setRenderer({handle(){}});
 const files=new MemoryFileSystem();
 // Transform.PLY marks the columns as already being in file coordinates, so they are stored as given.
 // Small leaves and files, so an area can leave some of them unread.
 await writeLodSource({filename:'lod-meta.json',mainSource:dataTableToChunkSource(new DataTable(names.map(name=>new Column(name,columns[name])),Transform.PLY)),envSource:null,iterations:2,chunkCount:.25,chunkExtent:1,chunkMin:.1},files);
 for(const [file,bytes] of files.results){
  // The writer names unit files by absolute path; keep the part inside the scene folder.
  const relative=file==='lod-meta.json'?file:file.split(/[\\/]/).slice(-2).join('/'),target=path.join(folder,name,relative);
  await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,bytes);
 }
}
await writeScene('scene',gaussians);

// A second scene for the enclosed case: a closed room 3 m square and 3 m
// high around ROOM, stored without a scene transform. At 20 cm voxels the
// 1.7 m capsule needs 2 m between the voxels of floor and ceiling.
const ROOM=[0,0,0],room=[],upright=new Quaternion();
{
 const flat=(x,y,z,thinAxis)=>{const scale=[.05,.05,.05];scale[thinAxis]=.012;room.push({point:new Vector3(x,y,z),scale:scale.map(Math.log),rotation:upright});};
 for(let a=0;a<40;a++)for(let b=0;b<40;b++){const u=-1.5+(a+.5)*SPACING,v=-1.5+(b+.5)*SPACING;flat(ROOM[0]+u,ROOM[1],ROOM[2]+v,1);flat(ROOM[0]+u,ROOM[1]+3,ROOM[2]+v,1);}
 for(let a=0;a<40;a++)for(let b=0;b<40;b++){const u=-1.5+(a+.5)*SPACING,h=(b+.5)*SPACING;flat(ROOM[0]-1.5,ROOM[1]+h,ROOM[2]+u,0);flat(ROOM[0]+1.5,ROOM[1]+h,ROOM[2]+u,0);flat(ROOM[0]+u,ROOM[1]+h,ROOM[2]-1.5,2);flat(ROOM[0]+u,ROOM[1]+h,ROOM[2]+1.5,2);}
}
await writeScene('room',room);
const lodMeta=JSON.parse(await fs.readFile(path.join(folder,'scene/lod-meta.json'),'utf8'));
let leaves=0;(function walk(node){if(node.lods)leaves++;node.children?.forEach(walk);})(lodMeta.tree);
assert.ok(leaves>16&&lodMeta.filenames.length>4,'the fixture has many leaves in several files');

// The authored area: a box 3 m by 3 m wide and 4 m high in the world, from 1 m below
// the floor to 3 m above it, written in scene-local coordinates as the
// editor stores it. Its local rotation undoes the scene's, so its sides
// follow the world axes and the expected result is easy to state.
const areaRotation=new Euler().setFromQuaternion(turnBack,'YXZ');
const authoring={scope:'selected',volumes:[{id:'area',type:'box',operation:'add',position:new Vector3(CENTRE[0],CENTRE[1]+1,CENTRE[2]).applyMatrix4(toLocal).toArray(),rotation:[areaRotation.x,areaRotation.y,areaRotation.z],size:[1.5,2,1.5]}],options:{detail:.2,sceneType:'open',opacityCutoff:.1}};
const capsule={height:1.7,radius:.2},seed=[CENTRE[0]-1,CENTRE[1]+1.3,CENTRE[2]];

// Minimal point lookup of SuperSplat's octree: a node is a solid marker, a
// mixed leaf (index into 64-bit masks), or a child mask with the offset of
// its first child. Returns a test of a world position; outside the grid is
// solid, as it is at runtime.
const gridCells=metadata=>[0,1,2].map(axis=>Math.round((metadata.gridBounds.max[axis]-metadata.gridBounds.min[axis])/metadata.voxelResolution));
function octree(metadata,words){
 const nodes=words.subarray(0,metadata.nodeCount),masks=words.subarray(metadata.nodeCount),size=metadata.voxelResolution,origin=metadata.gridBounds.min,cells=gridCells(metadata);
 const popcount=value=>{let n=0;for(;value;value&=value-1)n++;return n;};
 const leaf=(node,x,y,z)=>{const bit=(z&3)*16+(y&3)*4+(x&3),word=masks[(node&0xffffff)*2+(bit<32?0:1)];return (word>>>(bit&31)&1)===1;};
 const solidCell=(x,y,z)=>{
  if(x<0||y<0||z<0||x>=cells[0]||y>=cells[1]||z>=cells[2])return true;
  let index=0;
  for(let level=metadata.treeDepth-1;level>=0;level--){
   const node=nodes[index];if(node===0xff000000)return true;
   const children=node>>>24;if(!children)return leaf(node,x,y,z);
   const octant=((z>>2)>>>level&1)<<2|((y>>2)>>>level&1)<<1|((x>>2)>>>level&1);
   if(!(children&1<<octant))return false;
   index=(node&0xffffff)+popcount(children&((1<<octant)-1));
  }
  return nodes[index]===0xff000000||leaf(nodes[index],x,y,z);
 };
 return (x,y,z)=>solidCell(Math.floor((x-origin[0])/size),Math.floor((y-origin[1])/size),Math.floor((z-origin[2])/size));
}

await stage('Building the lab page');
await buildVoxelLab(folder);
const {server,url}=await startServer({root:folder});
const hardware=process.env.SPARK_VOXEL_HARDWARE==='1',channel=process.env.SPARK_TEST_BROWSER_CHANNEL||'chromium';
// Same software-adapter flags as the Radix checks.
const args=['--enable-unsafe-webgpu',...(hardware?[]:['--enable-unsafe-swiftshader','--use-webgpu-adapter=swiftshader',...(process.platform==='win32'?['--use-angle=d3d11-warp']:[])])];
const launch={...(process.env.SPARK_BROWSER_EXECUTABLE?{executablePath:process.env.SPARK_BROWSER_EXECUTABLE}:{channel:channel==='bundled'?undefined:channel}),headless:true,timeout:30000,args};
let browser;const errors=[],requests=[];
try{
 browser=await chromium.launch(launch);
 const page=await browser.newPage();
 page.on('pageerror',error=>errors.push(String(error)));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
 page.on('request',request=>requests.push(new URL(request.url()).pathname));
 await page.goto(url+'index.html');await page.waitForFunction(()=>!!window.voxelLab);
 const adapter=await page.evaluate(async()=>{const found=await navigator.gpu?.requestAdapter();return found?{vendor:found.info?.vendor,architecture:found.info?.architecture,description:found.info?.description}:null;});
 assert.ok(adapter,'the browser offers a WebGPU adapter');

 await stage('Estimating scene bounds');
 const bounds=await page.evaluate(options=>window.voxelLab.estimate(options),{url:'scene/lod-meta.json',transform,authoring});
 assert.equal(bounds.type,'box');
 // The estimate is in scene-local units (half the world's), around the stored Gaussians.
 const localCentre=new Vector3(CENTRE[0],CENTRE[1]+.4,CENTRE[2]).applyMatrix4(toLocal);
 assert.ok(new Vector3(...bounds.position).distanceTo(localCentre)<.5,'the estimated box is centred on the scene');
 // The floor is 3 units square in the file and turned by 0.6 rad there, so its axis-aligned box is about 4.2 wide.
 assert.ok(Math.max(...bounds.size)>3.7&&Math.max(...bounds.size)<4.5,'the estimated box spans the floor');

 await stage('Generating voxel collision ('+(hardware?'hardware':'software')+' WebGPU)');
 const started=Date.now();
 const generate=options=>page.evaluate(async options=>{
  const {stats,files}=await window.voxelLab.run(options);
  return {stats,log:window.voxelLab.log,json:new TextDecoder().decode(files.json),bin:Array.from(new Uint32Array(files.bin.buffer,files.bin.byteOffset,files.bin.byteLength>>2))};
 },options);
 const result=await generate({url:'scene/lod-meta.json',transform,authoring,seed,capsule});
 const wallSeconds=(Date.now()-started)/1000,{stats}=result;
 await fs.writeFile(path.join(folder,'stats.json'),JSON.stringify({stats,stages:result.log,wallSeconds},null,2));
 await fs.writeFile(path.join(folder,'scene.voxel.json'),result.json);
 const words=Uint32Array.from(result.bin),metadata=parseVoxelMetadata(new TextEncoder().encode(result.json),words.byteLength);

 // What was read and kept. The box holds the middle 3 m of the floor and the whole wall.
 const expectedSelected=gaussians.filter(({point})=>{const world=point.clone().applyMatrix4(sceneMatrix(transform));return Math.abs(world.x-CENTRE[0])<=1.5&&Math.abs(world.z-CENTRE[2])<=1.5;}).length;
 assert.equal(stats.total,gaussians.length);
 assert.ok(Math.abs(stats.selected-expectedSelected)<=expectedSelected*.02,`selected ${stats.selected}, expected about ${expectedSelected}`);
 assert.ok(stats.read<stats.total,'leaves outside the area were not read');
 assert.ok(stats.read>=stats.selected);
 assert.equal(stats.voxelSize,.2);assert.equal(stats.automatic,false);assert.equal(stats.sceneType,'open');
 assert.deepEqual(stats.warnings,[],'the pipeline reported no problems');
 assert.ok(result.log.some(entry=>/Voxelizing/.test(entry.phase))&&result.log.some(entry=>/walkable/.test(entry.phase)),'progress named the pipeline stages');

 // The Studio's record of what the voxels were made from.
 assert.equal(metadata.version,'1.1');assert.equal(metadata.voxelResolution,.2);
 assert.deepEqual(metadata.studio,{version:1,sourceTransform:transform,volumes:authoring.volumes,scope:'selected',options:authoring.options,seed,capsule});

 const solid=octree(metadata,words),size=metadata.voxelResolution,cells=gridCells(metadata);
 const [cx,cy,cz]=CENTRE;
 // Expected in the world frame, with a voxel of slack around every surface.
 assert.ok(!solid(...seed),'the starting point is open');
 for(const [dx,dz] of [[-1.1,-1.1],[-1,0],[0,1.1],[1.1,-1.1],[-1.1,1.1]])for(const height of [.6,1.2,2,2.6])assert.ok(!solid(cx+dx,cy+height,cz+dz),`open air above the floor at ${dx},${height},${dz}`);
 for(const [dx,dz] of [[-1.1,-1.1],[0,0],[1.1,1.1],[1.2,-.5]])for(const depth of [.3,.7])assert.ok(solid(cx+dx,cy-depth,cz+dz),`solid below the floor at ${dx},${dz}`);
 for(const dz of [-.3,0,.3])for(const height of [.5,1])assert.ok(solid(cx+.6,cy+height,cz+dz),`the wall is solid at ${dz},${height}`);
 assert.ok(!solid(cx+.6,cy+1,cz+1.1)&&!solid(cx+.6,cy+1,cz-1.1),'open past both ends of the wall');
 assert.ok(!solid(cx+1.1,cy+1,cz),'open behind the wall: the walkable-space search went around it');
 assert.ok(!solid(cx+.6,cy+2.4,cz),'open above the wall');
 // Beyond the area there is no ground in the selection, so those columns are walls.
 for(const [dx,dz] of [[2.1,0],[-2.1,0],[0,2.1],[0,-2.1],[2.2,2.2]])for(const height of [.5,1.5])assert.ok(solid(cx+dx,cy+height,cz+dz),`blocked outside the area at ${dx},${dz}`);
 // The grid reaches the top of the authored area (3 m above the floor) although nothing in the scene is taller than 1.6 m.
 assert.ok(metadata.gridBounds.max[1]>=cy+2.8,'the grid has headroom up to the top of the area');
 assert.ok(metadata.gridBounds.max[0]-metadata.gridBounds.min[0]<8&&metadata.gridBounds.max[2]-metadata.gridBounds.min[2]<8,'the grid covers the area, not the scene');

 // Without a starting point the worker finds one above the ground itself.
 await stage('Generating without a starting point');
 const unseeded=await page.evaluate(async options=>(await window.voxelLab.run(options)).stats,{url:'scene/lod-meta.json',transform,authoring,capsule});
 assert.equal(unseeded.seedProvided,false);assert.deepEqual(unseeded.warnings,[]);
 assert.ok(Math.abs(unseeded.seed[0]-cx)<.01&&Math.abs(unseeded.seed[2]-cz)<.01&&unseeded.seed[1]>cy+1&&unseeded.seed[1]<cy+1.6,'the chosen starting point stands on the floor at the centre of the area');
 assert.equal(unseeded.binBytes,stats.binBytes,'both starting points lead to the same walkable space');

 // An enclosed room: everything the outside can reach is solid, the inside stays open.
 await stage('Generating an enclosed room');
 const roomAuthoring={scope:'selected',volumes:[{id:'room',type:'box',operation:'add',position:[ROOM[0],ROOM[1]+1.5,ROOM[2]],rotation:[0,0,0],size:[5,5,5]}],options:{detail:.2,sceneType:'room',opacityCutoff:.1}};
 const enclosed=await generate({url:'room/lod-meta.json',authoring:roomAuthoring,seed:[ROOM[0],ROOM[1]+1.5,ROOM[2]],capsule});
 const roomWords=Uint32Array.from(enclosed.bin),roomMetadata=parseVoxelMetadata(new TextEncoder().encode(enclosed.json),roomWords.byteLength),inRoom=octree(roomMetadata,roomWords);
 assert.equal(enclosed.stats.selected,room.length);assert.equal(enclosed.stats.sceneType,'room');assert.deepEqual(enclosed.stats.warnings,[]);
 assert.ok(enclosed.log.some(entry=>/Closing the room/.test(entry.phase)),'the exterior fill ran');
 for(const [dx,dz] of [[0,0],[-1,-1],[1,1],[-1,1]])for(const height of [.6,1.2,1.8,2.4])assert.ok(!inRoom(ROOM[0]+dx,ROOM[1]+height,ROOM[2]+dz),`open inside the room at ${dx},${height},${dz}`);
 for(const [dx,dy,dz] of [[2.1,1.5,0],[-2.1,1.5,0],[0,1.5,2.1],[0,1.5,-2.1],[0,3.6,0],[0,-.6,0],[2.2,3.6,2.2]])assert.ok(inRoom(ROOM[0]+dx,ROOM[1]+dy,ROOM[2]+dz),`solid outside the room at ${dx},${dy},${dz}`);

 assert.deepEqual(errors,[]);
 const report={browser:browser.version(),adapter,hardware,gaussians:gaussians.length,leaves,stats,stages:result.log,wallSeconds,grid:cells,unseededSeed:unseeded.seed,estimate:bounds,room:{gaussians:room.length,stats:enclosed.stats,grid:gridCells(roomMetadata)}};
 await fs.writeFile(path.join(folder,'result.json'),JSON.stringify(report,null,2));
 console.log(`PASS voxel collision generated in a browser worker: ${stats.selected} of ${stats.total} Gaussians (${stats.read} read), grid ${cells.join(' x ')} at ${size} m, ${stats.binBytes} bytes, ${stats.seconds.total.toFixed(1)} s. ${folder}`);
}catch(error){await fs.writeFile(path.join(folder,'failure.json'),JSON.stringify({error:String(error),stack:error.stack,errors},null,2));throw error;}
finally{await browser?.close();server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));}
