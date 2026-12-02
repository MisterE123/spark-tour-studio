const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {contained}=require('./server.cjs');
// The file checks are shared with the editor and the tests as an ES module.
const format=()=>import('../shared/voxel-collision-files.mjs');
const bytes=value=>value instanceof Uint8Array?Buffer.from(value.buffer,value.byteOffset,value.byteLength):null;

/**
 * Saves a generated `scene.voxel.json` and `scene.voxel.bin` as
 * `colliders/<uuid>/` in the project and returns the JSON's reference.
 * Both files are written to a hidden staging folder that is renamed into
 * place, so a project never holds half of a pair. Earlier collision of the
 * scene is left alone: history and undo may still refer to it.
 */
async function saveVoxelCollision(projectRoot,json,bin){
 const {parseVoxelMetadata,MAX_VOXEL_BIN_BYTES,VOXEL_JSON_NAME,VOXEL_BIN_NAME}=await format(),jsonData=bytes(json),binData=bytes(bin);
 if(!jsonData||!binData||!binData.byteLength||binData.byteLength>MAX_VOXEL_BIN_BYTES)throw Error('Invalid voxel collision data.');
 parseVoxelMetadata(jsonData,binData.byteLength);
 const id=crypto.randomUUID(),folder=path.join(projectRoot,'colliders'),stage=path.join(folder,'.'+id+'.staging'),target=path.join(folder,id);
 await fs.mkdir(folder,{recursive:true});
 if(!contained(await fs.realpath(projectRoot),await fs.realpath(folder)))throw Error('Collision output folder leaves the project.');
 try{
  await fs.mkdir(stage);
  await fs.writeFile(path.join(stage,VOXEL_JSON_NAME),jsonData,{flag:'wx'});
  await fs.writeFile(path.join(stage,VOXEL_BIN_NAME),binData,{flag:'wx'});
  await fs.rename(stage,target);
 }catch(error){
  // Only this job's own staging folder, by its exact generated name.
  await fs.rm(stage,{recursive:true,force:true});
  throw error;
 }
 return 'colliders/'+id+'/'+VOXEL_JSON_NAME;
}

/** The path of the binary that belongs to a local `.voxel.json`. */
async function voxelBinPath(jsonPath){
 const {voxelBinReference}=await format();
 return path.join(path.dirname(jsonPath),voxelBinReference(path.basename(jsonPath)));
}

/**
 * Checks a local `.voxel.json` and its binary and returns the binary's path.
 * The binary must be a real file in the same folder as the JSON.
 */
async function validateLocalVoxel(jsonPath){
 const {parseVoxelMetadata,MAX_VOXEL_JSON_BYTES}=await format(),binPath=await voxelBinPath(jsonPath);
 const [jsonStat,binStat]=await Promise.all([fs.stat(jsonPath),fs.lstat(binPath).catch(()=>null)]);
 if(!jsonStat.isFile()||jsonStat.size>MAX_VOXEL_JSON_BYTES)throw Error('Voxel collision metadata has an invalid size.');
 if(!binStat?.isFile())throw Error('Voxel collision data file is missing: '+path.basename(binPath));
 if(!contained(await fs.realpath(path.dirname(jsonPath)),await fs.realpath(binPath)))throw Error('Voxel collision data leaves its folder.');
 const metadata=parseVoxelMetadata(new Uint8Array(await fs.readFile(jsonPath)),binStat.size);
 return {metadata,binPath,binName:path.basename(binPath)};
}

/**
 * Checks a hosted `.voxel.json` and that its binary is served with the
 * length the metadata needs, without downloading the binary.
 */
async function verifyRemoteVoxel(url){
 const {parseVoxelMetadata,voxelBinReference,MAX_VOXEL_JSON_BYTES}=await format();
 const response=await fetch(url,{signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw Error(`Voxel collision request failed: ${response.status} ${url}`);
 const json=new Uint8Array(await response.arrayBuffer());
 if(json.byteLength>MAX_VOXEL_JSON_BYTES)throw Error('Voxel collision metadata is too large.');
 const metadata=JSON.parse(new TextDecoder().decode(json)),expected=(metadata.nodeCount+metadata.leafDataCount)*4;
 parseVoxelMetadata(json,expected);
 const binUrl=voxelBinReference(url),head=await fetch(binUrl,{method:'HEAD',signal:AbortSignal.timeout(30000)});
 if(!head.ok)throw Error(`Voxel collision data request failed: ${head.status} ${binUrl}`);
 // A compressing host may leave the length out; when it is given it must match.
 const length=head.headers.get('content-encoding')?null:head.headers.get('content-length');
 if(length!==null&&Number(length)!==expected)throw Error('Hosted voxel collision data does not match its metadata.');
 return {metadata,binUrl};
}
module.exports={saveVoxelCollision,voxelBinPath,validateLocalVoxel,verifyRemoteVoxel};
