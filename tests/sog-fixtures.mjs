import {unzipSync,zipSync} from 'fflate';
// Synthetic plyFixture(256), converted by splat-transform 3.10.3 CPU with
// three merged LoD levels and SH0. No user assets or filesystem paths.
const archive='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';
export function sogLodFixture(){return {files:unzipSync(new Uint8Array(Buffer.from(archive,'base64'))),points:Array.from({length:256},(_,i)=>[(i%8-3.5)*.12,1.7+(Math.floor(i/8)%8-3.5)*.12,Math.floor(i/64)*.08]),alpha:250/255};}

// Small, genuine standalone SOG built from the finest tile of the shared fixture.
export function singleSogFixture(){
 const {files}=sogLodFixture();
 return zipSync(Object.fromEntries(Object.entries(files).filter(([name])=>name.startsWith('0_0/')).map(([name,data])=>[name.slice(4),data])),{level:0});
}

// Version 3 streamed SOG written at test time by the installed splat-transform
// (3.13.x, whose default is version 3), so the fixture is what the real writer
// produces: 256 splats with one SH band and varied rotations, the PLY tagged
// `SplatRenderMode: mip` (model "antialiased") unless `antialiased` is false,
// and two uniformly decimated levels whose merged splats store opacity above 1.
const v3Fixtures=new Map();
export function sogV3LodFixture({antialiased=true}={}){
 if(!v3Fixtures.has(antialiased))v3Fixtures.set(antialiased,buildV3Fixture(antialiased));
 return v3Fixtures.get(antialiased);
}
// The same writer and steps, with 256 larger splats spread through the bounds
// of issue #43's scene, x [-3.3, 3.6], y [-26.5, -6], z [-3.7, 4.1], where
// the generic starting view at [0, 1.7, 3] sees none of them. Not anti-aliased.
let offOrigin;
export function sogV3OffOriginFixture(){
 return offOrigin??=buildV3Fixture(false,{place:i=>[-3.3+(i%8)/7*6.9,-26.5+(Math.floor(i/8)%8)/7*20.5,-3.7+Math.floor(i/64)/3*7.8],scale:-1.2});
}
async function buildV3Fixture(antialiased,layout){
 const {readFile,createChunkDataPool,decimateSource,stackLods,writeLodSource,writeSource,WorkerQueue,MemoryFileSystem,MemoryReadFileSystem,logger,version}=await import('@playcanvas/splat-transform');
 const path=await import('node:path');
 WorkerQueue.maxWorkers=0;logger.setRenderer({handle(){}});
 const count=256,fields=['x','y','z','f_dc_0','f_dc_1','f_dc_2',...Array.from({length:9},(_,i)=>'f_rest_'+i),'opacity','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3'];
 const header=Buffer.from(`ply\nformat binary_little_endian 1.0\n${antialiased?'comment SplatRenderMode: mip\n':''}element vertex ${count}\n${fields.map(f=>'property float '+f).join('\n')}\nend_header\n`);
 const data=Buffer.alloc(count*fields.length*4),points=[];
 for(let i=0;i<count;i++){const a=i*.37,row=[...(layout?layout.place(i):[(i%8-3.5)*.12,1.7+(Math.floor(i/8)%8-3.5)*.12,Math.floor(i/64)*.08]),0,1,0,...Array.from({length:9},(_,k)=>((i*7+k*3)%11-5)*.02),4,...(layout?[layout.scale,layout.scale,layout.scale]:[-2.8,-3.2,-3.6]),Math.cos(a),Math.sin(a)*.6,0,Math.sin(a)*.8];points.push(row.slice(0,3));row.forEach((v,j)=>data.writeFloatLE(v,(i*fields.length+j)*4));}
 const readFs=new MemoryReadFileSystem();readFs.set('source.ply',new Uint8Array(Buffer.concat([header,data])));
 const pool=createChunkDataPool(),open=async name=>(await readFile({filename:name,inputFormat:'ply',fileSystem:readFs}))[0];
 // A decimated source can only be read once, so each level is written as PLY and read again, as Studio's converter does.
 const level=async(name,targetCount)=>{const reduced=await decimateSource(await open('source.ply'),pool,{targetCount}),mem=new MemoryFileSystem();await writeSource({filename:name,source:reduced,pool,outputFormat:'ply',options:{}},mem);readFs.set(name,mem.results.get(name));return open(name);};
 const levels=[await open('source.ply'),await level('level-1.ply',128),await level('level-2.ply',64)];
 const out=new MemoryFileSystem();
 await writeLodSource({filename:'lod-meta.json',mainSource:stackLods(levels),envSource:null,iterations:2,chunkCount:128,chunkExtent:8,chunkMin:8},out);
 const files={};for(const [name,bytes] of out.results)files[path.isAbsolute(name)?path.relative(process.cwd(),name).replaceAll('\\','/'):name]=bytes;
 const bundle=new MemoryFileSystem();await writeSource({filename:'scene.sog',source:await open('source.ply'),pool,outputFormat:'sog-bundle',options:{iterations:2}},bundle);
 return {files,sog:[...bundle.results.values()][0],points,writer:version,alpha:1/(1+Math.exp(-4))};
}
// The same 256 splats as a single-file .sog archive, as splat-transform bundles it.
export async function singleSogV3Fixture(options){
 return (await sogV3LodFixture(options)).sog;
}

// A streamed SOG version 3 scene whose one chunk has a color palette past
// 65,536 entries, as superspl.at's Casual_03_Urban has (206,144): 70,000
// splats with one SH band, written by the installed splat-transform with a
// palette larger than the splat count, so every splat keeps its own entry and
// no clustering runs. The chunk is splat-transform's output; the one-level
// manifest that points at it is written here.
let widePalette;
export function sogV3WidePaletteFixture(){return widePalette??=buildWidePalette();}
async function buildWidePalette(){
 const {readFile,createChunkDataPool,writeSource,WorkerQueue,MemoryFileSystem,MemoryReadFileSystem,logger}=await import('@playcanvas/splat-transform');
 const path=await import('node:path');
 WorkerQueue.maxWorkers=0;logger.setRenderer({handle(){}});
 const count=70000,side=Math.ceil(Math.sqrt(count)),fields=['x','y','z','f_dc_0','f_dc_1','f_dc_2',...Array.from({length:9},(_,i)=>'f_rest_'+i),'opacity','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3'];
 const header=Buffer.from(`ply\nformat binary_little_endian 1.0\nelement vertex ${count}\n${fields.map(f=>'property float '+f).join('\n')}\nend_header\n`);
 const data=Buffer.alloc(count*fields.length*4),min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
 // A wall facing +z: each splat's view-dependent color is its own, so palette entries matter
 for(let i=0;i<count;i++){const u=i%side,v=Math.floor(i/side),row=[(u/side-.5)*1.6,1.7+(v/side-.5)*1.6,0,(u%7-3)*.15,(v%5-2)*.15,.4,...Array.from({length:9},(_,k)=>Math.sin(i*.013+k*1.7)*.3),4,-5.2,-5.2,-7,1,0,0,0];for(let a=0;a<3;a++){min[a]=Math.min(min[a],row[a]);max[a]=Math.max(max[a],row[a]);}row.forEach((value,j)=>data.writeFloatLE(value,(i*fields.length+j)*4));}
 const readFs=new MemoryReadFileSystem();readFs.set('wall.ply',new Uint8Array(Buffer.concat([header,data])));
 const source=(await readFile({filename:'wall.ply',inputFormat:'ply',fileSystem:readFs}))[0],out=new MemoryFileSystem();
 await writeSource({filename:'0_0/meta.json',source,pool:createChunkDataPool(),outputFormat:'sog',options:{iterations:1,sogPaletteSize:count+1}},out);
 const files={};for(const [name,bytes] of out.results)files[path.isAbsolute(name)?path.relative(process.cwd(),name).replaceAll('\\','/'):name]=bytes;
 files['lod-meta.json']=Buffer.from(JSON.stringify({version:1,count,counts:[count],lodLevels:1,filenames:['0_0/meta.json'],tree:{bound:{min,max},lods:{0:{file:0,offset:0,count}}}}));
 return {files,count,ply:readFs};
}

// A large streamed SOG version 3 room, generated at test time by the installed splat-transform: `count` splats on the
// floor, ceiling and four walls of a 6 x 3 x 6 m room around the default eye at [0, 1.7, 0], SH0 only, with
// `levels` detail levels (each a quarter of the previous) cut into leaves of a few thousand splats so that the
// renderer streams it in steps, as a real scene. Nothing large is committed: it is built in memory, deterministically.
const largeRooms=new Map();
export function sogLargeLodFixture({count=600000,levels=4}={}){
 const key=count+':'+levels;
 if(!largeRooms.has(key))largeRooms.set(key,buildLargeRoom(count,levels));
 return largeRooms.get(key);
}
async function buildLargeRoom(count,levelCount){
 const {readFile,stackLods,writeLodSource,WorkerQueue,MemoryFileSystem,MemoryReadFileSystem,logger}=await import('@playcanvas/splat-transform');
 const path=await import('node:path');
 WorkerQueue.maxWorkers=0;logger.setRenderer({handle(){}});
 const fields=['x','y','z','f_dc_0','f_dc_1','f_dc_2','opacity','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3'];
 // A deterministic sequence: the same bytes on every run. The splats are in random order, so the first quarter of them
 // covers the room as evenly as all of them: each coarser level is that quarter, twice the size (as a decimation would
 // make it, without its nearest-neighbour search, which would take minutes here).
 let seed=12345;const random=()=>(seed=(seed*1103515245+12345)>>>0)/4294967296;
 const half=3,height=3,rows=new Float32Array(count*fields.length);
 for(let i=0;i<count;i++){
  const face=i%6,u=random()*2-1,v=random()*2-1;let x,y,z;
  if(face===0){x=u*half;y=0;z=v*half;}else if(face===1){x=u*half;y=height;z=v*half;}
  else if(face===2){x=u*half;y=(v+1)/2*height;z=-half;}else if(face===3){x=u*half;y=(v+1)/2*height;z=half;}
  else if(face===4){x=-half;y=(v+1)/2*height;z=u*half;}else{x=half;y=(v+1)/2*height;z=u*half;}
  const stripe=Math.floor((x+y+z)*2)&1;
  rows.set([x,y,z,stripe?.8:-.6,(face-2.5)*.3,stripe?-.6:.8,3,-3.6,-3.6,-3.6,1,0,0,0],i*fields.length);
 }
 const readFs=new MemoryReadFileSystem(),levels=[];
 for(let l=0;l<levelCount;l++){
  const n=Math.max(64,Math.round(count/4**l)),name=`level-${l}.ply`,body=Buffer.alloc(n*fields.length*4);
  for(let i=0;i<n;i++)for(let j=0;j<fields.length;j++)body.writeFloatLE(rows[i*fields.length+j]+(j>=7&&j<=9?l*Math.LN2:0),(i*fields.length+j)*4);
  readFs.set(name,new Uint8Array(Buffer.concat([Buffer.from(`ply\nformat binary_little_endian 1.0\nelement vertex ${n}\n${fields.map(f=>'property float '+f).join('\n')}\nend_header\n`),body])));
  levels.push((await readFile({filename:name,inputFormat:'ply',fileSystem:readFs}))[0]);
 }
 const out=new MemoryFileSystem();
 await writeLodSource({filename:'lod-meta.json',mainSource:stackLods(levels),envSource:null,iterations:1,chunkCount:16,chunkExtent:2,chunkMin:4},out);
 const files={};for(const [name,bytes] of out.results)files[path.isAbsolute(name)?path.relative(process.cwd(),name).replaceAll('\\','/'):name]=bytes;
 return {files,count,levels:levelCount};
}
