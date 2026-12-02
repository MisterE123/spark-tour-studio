import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {createRequire} from 'node:module';
import {blankProject,newScene} from '../shared/project.mjs';
import {VOXEL_BIN_NAME,VOXEL_JSON_NAME,isVoxelCollision,parseVoxelMetadata,validateVoxelMetadata,voxelBinReference} from '../shared/voxel-collision-files.mjs';
import {radFixture} from './fixtures.mjs';
const require=createRequire(import.meta.url),{saveVoxelCollision,validateLocalVoxel,verifyRemoteVoxel,voxelBinPath}=require('../desktop/voxel-collision.cjs'),{exportTour}=require('../desktop/export.cjs'),{collectTourFiles}=require('../desktop/tour-files.cjs'),{CollisionDiagnostics}=require('../desktop/collision-diagnostics.cjs'),{privateStateFile}=require('../desktop/server.cjs');

const temporary=()=>fs.mkdtemp(path.join(os.tmpdir(),'spark-voxel-files-'));
// A well-formed pair as splat-transform writes it, with the Studio's record. The octree words are not inspected here.
function metadata(changes={}){return {version:'1.1',asset:{generator:'splat-transform v3.13.1'},gridBounds:{min:[0,0,0],max:[.8,.4,.8]},sceneBounds:{min:[.05,.02,.05],max:[.7,.3,.7]},voxelResolution:.1,leafSize:4,treeDepth:1,numInteriorNodes:1,numMixedLeaves:2,nodeCount:3,leafDataCount:4,studio:{version:1,sourceTransform:{position:[0,0,0],rotation:[0,0,0],scale:1},volumes:[],scope:'selected',options:{detail:'auto',sceneType:'open',opacityCutoff:.1},seed:[0,1,0],capsule:{height:1.7,radius:.2}},...changes};}
function pair(changes){const value=metadata(changes);return {json:new TextEncoder().encode(JSON.stringify(value,null,2)),bin:Uint8Array.from({length:(value.nodeCount+value.leafDataCount)*4},(_value,index)=>index)};}
async function tour(root,collider){
 const projectRoot=path.join(root,'project'),dist=path.join(root,'dist'),launcher=path.join(root,'Launch Tour.exe');
 await fs.mkdir(projectRoot,{recursive:true});await fs.writeFile(path.join(projectRoot,'scene.rad'),radFixture().rad);
 for(const folder of ['assets','licenses'])await fs.mkdir(path.join(dist,folder),{recursive:true});await fs.writeFile(path.join(dist,'index.html'),'test');await fs.writeFile(launcher,'test');
 const project=blankProject();project.scenes=[newScene('one','One','scene.rad')];project.startScene='one';project.scenes[0].collider=collider;
 return {projectRoot,project,options:{project,hosting:{assetBaseUrl:'./',sceneUrls:{}},projectRoot,sources:{},dist,launcher}};
}

test('a voxel collider is named by its JSON and the binary is found beside it',()=>{
 for(const ref of ['colliders/a/scene.voxel.json','scene.voxel.json?v=3','https://cdn.example/x/Scene.VOXEL.JSON#part'])assert.equal(isVoxelCollision(ref),true,ref);
 for(const ref of ['','colliders/a/scene.voxel.bin','scene.collision.json','a.glb','scene.voxel.json.bak',null,7])assert.equal(isVoxelCollision(ref),false,String(ref));
 assert.equal(VOXEL_JSON_NAME,'scene.voxel.json');assert.equal(voxelBinReference(VOXEL_JSON_NAME),VOXEL_BIN_NAME);
 assert.equal(voxelBinReference('colliders/a/scene.voxel.json'),'colliders/a/scene.voxel.bin');
 // A query or fragment stays, and a folder that happens to contain the suffix is left alone.
 assert.equal(voxelBinReference('https://cdn.example/a.voxel.json/asset.voxel.json?sig=1#x'),'https://cdn.example/a.voxel.json/asset.voxel.bin?sig=1#x');
 assert.throws(()=>voxelBinReference('scene.collision.json'),/Expected a \.voxel\.json/);
});

test('metadata is accepted only when it describes its binary',()=>{
 const good=pair();assert.equal(parseVoxelMetadata(good.json,good.bin.byteLength).nodeCount,3);
 // The Studio's record is optional, so a file written by SuperSplat's own tools is accepted too.
 const plain=metadata();delete plain.studio;assert.equal(validateVoxelMetadata(plain,28),plain);
 const bad=[
  [{},27,/does not match its metadata/],[{},32,/does not match its metadata/],
  [{nodeCount:0,leafDataCount:7},28,/array sizes/],[{nodeCount:-1},28,/array sizes/],[{leafDataCount:1.5},28,/array sizes/],
  [{version:'1.0'},28,/Unsupported voxel collision version/],[{version:'2.0'},28,/Unsupported/],[{version:1.1},28,/Unsupported/],
  [{gridBounds:{min:[0,0,0],max:[.8,.4]}},28,/bounds are invalid/],[{sceneBounds:{min:[0,0,NaN],max:[1,1,1]}},28,/bounds are invalid/],
  [{gridBounds:{min:[0,0,0],max:[.75,.4,.8]}},28,/do not match the voxel size/],[{gridBounds:{min:[0,0,0],max:[.6,.4,.8]}},28,/do not match the voxel size/],
  [{voxelResolution:0},28,/grid description/],[{leafSize:8},28,/grid description/],[{treeDepth:-1},28,/grid description/],
  [{studio:{version:2}},28,/Studio record/],[{studio:'yes'},28,/Studio record/]
 ];
 for(const [changes,bytes,message] of bad)assert.throws(()=>validateVoxelMetadata(metadata(changes),bytes),message,JSON.stringify(changes));
 assert.throws(()=>validateVoxelMetadata([],28),/not an object/);
 assert.throws(()=>parseVoxelMetadata(new TextEncoder().encode('{"version":'),28),/not valid JSON/);
 assert.throws(()=>parseVoxelMetadata(new Uint8Array(0),28),/invalid size/);assert.throws(()=>parseVoxelMetadata('{}',28),/invalid size/);
});

test('saving writes both files into a new collider folder and leaves no staging behind',async()=>{const root=await temporary();try{
 const {json,bin}=pair(),ref=await saveVoxelCollision(root,json,bin);
 assert.match(ref,/^colliders\/[0-9a-f-]{36}\/scene\.voxel\.json$/);
 assert.deepEqual(new Uint8Array(await fs.readFile(path.join(root,ref))),json);assert.deepEqual(new Uint8Array(await fs.readFile(path.join(root,voxelBinReference(ref)))),bin);
 assert.deepEqual((await fs.readdir(path.join(root,'colliders'))).length,1);assert.deepEqual((await fs.readdir(path.dirname(path.join(root,ref)))).sort(),[VOXEL_BIN_NAME,VOXEL_JSON_NAME]);
 // A second save never touches the first: undo and history may still refer to it.
 const second=await saveVoxelCollision(root,json,bin);assert.notEqual(second,ref);assert.equal((await fs.readdir(path.join(root,'colliders'))).length,2);
 const local=await validateLocalVoxel(path.join(root,ref));assert.equal(local.binName,VOXEL_BIN_NAME);assert.equal(local.binPath,await voxelBinPath(path.join(root,ref)));assert.equal(local.metadata.studio.version,1);
 // The staging name is one the local server and history already treat as private.
 assert.equal(privateStateFile('colliders/.0b0e1c0e-7f0a-4c55-9a35-3a3e6a0f8d11.staging/scene.voxel.bin'),true);
}finally{await fs.rm(root,{recursive:true,force:true});}});

test('a pair that does not belong together is refused and nothing is written',async()=>{const root=await temporary();try{
 const {json,bin}=pair();
 await assert.rejects(saveVoxelCollision(root,json,bin.subarray(4)),/does not match its metadata/);
 await assert.rejects(saveVoxelCollision(root,json,new Uint8Array(0)),/Invalid voxel collision data/);
 await assert.rejects(saveVoxelCollision(root,'{}',bin),/Invalid voxel collision data/);
 await assert.rejects(saveVoxelCollision(root,pair({version:'1.0'}).json,bin),/Unsupported/);
 await assert.rejects(fs.readdir(path.join(root,'colliders')),{code:'ENOENT'});
 // A view into a larger buffer, as IPC may deliver it, is saved by its own bytes only.
 const padded=new Uint8Array(bin.byteLength+16);padded.set(bin,8);const ref=await saveVoxelCollision(root,json,padded.subarray(8,8+bin.byteLength));
 assert.deepEqual(new Uint8Array(await fs.readFile(path.join(root,voxelBinReference(ref)))),bin);
}finally{await fs.rm(root,{recursive:true,force:true});}});

test('asset validation and tour history include the binary and report a broken pair',async()=>{const root=await temporary();try{
 const {projectRoot,project}=await tour(root,''),{json,bin}=pair(),ref=await saveVoxelCollision(projectRoot,json,bin);project.scenes[0].collider=ref;
 let inventory=await collectTourFiles({projectRoot,project});
 assert.deepEqual(inventory.missing,[]);assert.deepEqual(inventory.files.map(file=>file.path).filter(name=>name.startsWith('colliders/')).sort(),[voxelBinReference(ref),ref]);
 assert.equal(inventory.files.find(file=>file.path===voxelBinReference(ref)).bytes,bin.byteLength);
 // A truncated binary no longer matches the metadata.
 await fs.writeFile(path.join(projectRoot,voxelBinReference(ref)),bin.subarray(0,8));
 inventory=await collectTourFiles({projectRoot,project});assert.match(inventory.missing.join('\n'),/scene\.voxel\.json: Voxel collision data does not match its metadata/);
 await fs.rm(path.join(projectRoot,voxelBinReference(ref)));
 inventory=await collectTourFiles({projectRoot,project});assert.match(inventory.missing.join('\n'),/Voxel collision data file is missing: scene\.voxel\.bin/);
 await fs.rm(path.join(projectRoot,ref));
 inventory=await collectTourFiles({projectRoot,project});assert.equal(inventory.missing.length,1);
}finally{await fs.rm(root,{recursive:true,force:true});}});

test('portable and referenced export copy both files and keep the reference',async()=>{const root=await temporary();try{
 const {projectRoot,project,options}=await tour(root,''),{json,bin}=pair(),ref=await saveVoxelCollision(projectRoot,json,bin);project.scenes[0].collider=ref;
 for(const portable of [true,false]){
  const destination=path.join(root,'out-'+portable);await exportTour({...options,destination,portable});
  const saved=JSON.parse(await fs.readFile(path.join(destination,'config/tour.json'),'utf8'));assert.equal(saved.scenes[0].collider,ref);
  assert.deepEqual(new Uint8Array(await fs.readFile(path.join(destination,ref))),json);assert.deepEqual(new Uint8Array(await fs.readFile(path.join(destination,voxelBinReference(ref)))),bin);
 }
 // An export does not go out with half a pair.
 await fs.rm(path.join(projectRoot,voxelBinReference(ref)));const failed=path.join(root,'failed');
 await assert.rejects(exportTour({...options,destination:failed,portable:true}),/Voxel collision data file is missing/);await fs.access(path.join(failed,'EXPORT_INCOMPLETE.txt'));
}finally{await fs.rm(root,{recursive:true,force:true});}});

test('collision under a separate collision base exports from that folder',async()=>{const root=await temporary();try{
 const {projectRoot,project,options}=await tour(root,''),{json,bin}=pair();await fs.mkdir(path.join(projectRoot,'physics'));
 const ref=await saveVoxelCollision(path.join(projectRoot,'physics'),json,bin);project.scenes[0].collider=ref;
 for(const portable of [true,false]){
  const destination=path.join(root,'out-'+portable);await exportTour({...options,hosting:{assetBaseUrl:'./',collisionBaseUrl:'physics/',sceneUrls:{}},destination,portable});
  const saved=JSON.parse(await fs.readFile(path.join(destination,'config/tour.json'),'utf8')),hosting=JSON.parse(await fs.readFile(path.join(destination,'config/hosting.json'),'utf8'));
  assert.equal(saved.scenes[0].collider,portable?'physics/'+ref:ref);assert.equal(hosting.collisionBaseUrl,portable?undefined:'physics/');
  await validateLocalVoxel(path.join(destination,'physics',ref));
 }
}finally{await fs.rm(root,{recursive:true,force:true});}});

test('hosted voxel collision is downloaded whole for a portable export and checked in place for a referenced one',async()=>{const root=await temporary();const {json,bin}=pair();let served=bin,requests=[];
 const server=http.createServer((request,response)=>{requests.push(request.method+' '+request.url);const body=request.url.startsWith('/c/scene.voxel.json')?json:request.url.startsWith('/c/scene.voxel.bin')?served:null;if(!body){response.writeHead(404).end();return;}response.writeHead(200,{'Content-Length':body.byteLength});response.end(request.method==='HEAD'?undefined:body);});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const base=`http://127.0.0.1:${server.address().port}/c/`,{project,options}=await tour(root,base+'scene.voxel.json');
  const portable=path.join(root,'portable');await exportTour({...options,destination:portable,portable:true});
  const saved=JSON.parse(await fs.readFile(path.join(portable,'config/tour.json'),'utf8'));
  // The local copy keeps the pairing by name: <name>.voxel.json and <name>.voxel.bin.
  assert.match(saved.scenes[0].collider,/^imports\/remote-\d+\/asset\.voxel\.json$/);
  const local=await validateLocalVoxel(path.join(portable,saved.scenes[0].collider));assert.equal(local.binName,'asset.voxel.bin');assert.deepEqual(new Uint8Array(await fs.readFile(local.binPath)),bin);
  // Referenced: the reference stays hosted, and only the binary's headers are requested.
  requests=[];const referenced=path.join(root,'referenced');await exportTour({...options,destination:referenced,portable:false});
  assert.equal(JSON.parse(await fs.readFile(path.join(referenced,'config/tour.json'),'utf8')).scenes[0].collider,project.scenes[0].collider);
  assert.deepEqual(requests,['GET /c/scene.voxel.json','HEAD /c/scene.voxel.bin']);
  assert.equal((await verifyRemoteVoxel(base+'scene.voxel.json')).binUrl,base+'scene.voxel.bin');
  // A host serving a binary of the wrong length, or none, fails the export.
  served=bin.subarray(0,12);const short=path.join(root,'short');await assert.rejects(exportTour({...options,destination:short,portable:false}),/does not match its metadata/);await fs.access(path.join(short,'EXPORT_INCOMPLETE.txt'));
  await assert.rejects(exportTour({...options,destination:path.join(root,'short-portable'),portable:true}),/does not match its metadata/);
  project.scenes[0].collider=base+'missing/scene.voxel.json';await assert.rejects(exportTour({...options,destination:path.join(root,'missing'),portable:false}),/request failed: 404/);
 }finally{await new Promise(resolve=>server.close(resolve));await fs.rm(root,{recursive:true,force:true});}
});

test('collision diagnostics record a voxel job with its options and result',async()=>{const root=await temporary();try{
 const log=await CollisionDiagnostics.create(root,{sceneId:'scene',source:'https://user:password@assets.example/scene/lod-meta.json?token=secret',format:'voxel',scope:'entire',volumeCount:0,hasBounds:true,options:{detail:'auto',sceneType:'room',opacityCutoff:.1,unknown:'dropped'}},'1.25.0');
 await log.append({type:'success',ref:'colliders/x/scene.voxel.json',stats:{total:15000000,read:13000000,selected:12484546,voxelSize:.05,binBytes:686000,seconds:30.7}});
 const lines=(await fs.readFile(log.file,'utf8')).trim().split('\n').map(line=>JSON.parse(line));
 assert.equal(lines[0].format,'voxel');assert.deepEqual(lines[0].options,{detail:'auto',sceneType:'room',opacityCutoff:.1});assert.equal(lines[0].source,'https://assets.example/scene/lod-meta.json');
 assert.deepEqual(lines[1].stats,{selected:12484546,total:15000000,read:13000000,voxelSize:.05,binBytes:686000,seconds:30.7});
 await assert.rejects(CollisionDiagnostics.create(root,{sceneId:'scene',source:'',format:'voxel',scope:'selected',volumeCount:1,hasBounds:false,options:{sceneType:'cave'}}),/scene type/);
 // An explicit detail is still a number.
 const explicit=await CollisionDiagnostics.create(root,{sceneId:'scene',source:'',format:'voxel',scope:'selected',volumeCount:1,hasBounds:false,options:{detail:.2}});
 assert.equal(JSON.parse((await fs.readFile(explicit.file,'utf8')).trim()).options.detail,.2);await explicit.append({type:'cancelled'});
}finally{await fs.rm(root,{recursive:true,force:true});}});
