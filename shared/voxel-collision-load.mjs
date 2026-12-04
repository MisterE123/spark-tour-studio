// Loading a scene's voxel collision in the viewer and the editor: where the
// two files are, fetching and checking them, and whether the collision still
// belongs to the scene as it now stands.
//
// The voxels are in the scene's world frame as it was when they were
// generated, and the file's `studio.sourceTransform` records that transform.
// A scene that has been moved, turned or scaled since has collision in the
// wrong place: it is stale, and is not used until it is generated again.
import {Euler,Quaternion} from 'three';
import {colliderUrl} from './project.mjs';
import {isVoxelCollision,voxelBinReference,parseVoxelMetadata,MAX_VOXEL_JSON_BYTES} from './voxel-collision-files.mjs';
import {parseVoxelCollision} from './voxel/collision.mjs';
import {fetchWithRetry,HttpError} from './resilient-fetch.mjs';

/**
 * The URLs of a scene's collision pair. Both go through `colliderUrl`, so the
 * hosting's `collisionBaseUrl` applies to both; the binary is the JSON's
 * reference with `.voxel.json` replaced by `.voxel.bin`.
 */
export function voxelCollisionUrls(scene,hosting,base){
 if(!isVoxelCollision(scene?.collider))throw Error('Expected a .voxel.json collision reference.');
 return {json:colliderUrl(scene,hosting,base),bin:colliderUrl({collider:voxelBinReference(scene.collider)},hosting,base)};
}

// A tenth of a millimetre, a hundredth of a milliradian (1 mm at 100 m) and a
// part in a million of scale: far below a voxel, far above what saving and
// reopening a project does to a number.
const POSITION_TOLERANCE=1e-4,ANGLE_TOLERANCE=1e-5,SCALE_TOLERANCE=1e-6;
const vector=value=>Array.isArray(value)&&value.length===3&&value.every(Number.isFinite);
const rotation=value=>new Quaternion().setFromEuler(new Euler(value[0],value[1],value[2],'YXZ'));

/**
 * Whether two scene transforms put the scene in the same place. Rotations are
 * compared as rotations, so angles that differ by a whole turn are the same.
 */
export function sceneTransformMatches(recorded,current){
 if(!recorded||!current||!vector(recorded.position)||!vector(current.position)||!vector(recorded.rotation)||!vector(current.rotation)||!Number.isFinite(recorded.scale)||!Number.isFinite(current.scale))return false;
 for(let axis=0;axis<3;axis++)if(Math.abs(recorded.position[axis]-current.position[axis])>POSITION_TOLERANCE)return false;
 if(Math.abs(recorded.scale-current.scale)>SCALE_TOLERANCE*Math.max(1,Math.abs(recorded.scale)))return false;
 return rotation(recorded.rotation).angleTo(rotation(current.rotation))<=ANGLE_TOLERANCE;
}

/** What the author is told when a scene has moved since its collision was generated. */
export const STALE_COLLISION_MESSAGE='This scene has been moved, turned or scaled since its collision was generated. Generate collision again.';
/** What the author is told about a collider reference from before voxel collision. */
export const OLD_COLLISION_MESSAGE='This scene’s collision was made by an earlier version and is not used. Generate collision again.';

async function readBody(response,limit,what,progress,signal){
 const total=Number(response.headers.get('content-length'))||0;
 if(total>limit)throw Error(`${what} is larger than expected.`);
 if(!response.body?.getReader){
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(bytes.byteLength>limit)throw Error(`${what} is larger than expected.`);
  return bytes;
 }
 const reader=response.body.getReader(),chunks=[];let received=0;
 // A stalled or canceled download stops here (the fetch's own signal also ends the body).
 const stop=()=>{void reader.cancel(signal?.reason).catch(()=>{});};
 signal?.addEventListener('abort',stop,{once:true});
 try{for(;;){
  const {done,value}=await reader.read();if(done)break;
  received+=value.byteLength;
  if(received>limit){await reader.cancel().catch(()=>{});throw Error(`${what} is larger than expected.`);}
  chunks.push(value);progress?.(received,total||limit);
 }}finally{signal?.removeEventListener('abort',stop);}
 signal?.throwIfAborted();
 if(chunks.length===1)return chunks[0];
 const bytes=new Uint8Array(received);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.byteLength;}
 return bytes;
}

/**
 * Fetch and check a collision pair. Resolves with the collider, the file's
 * `studio` block and the sizes in bytes of both files (`bytes: {json, bin}`)
 * and, where the file has one, the scene transform it was generated with. Rejects with a
 * message that names what is wrong; an aborted load rejects with the fetch's
 * AbortError.
 *
 * @param {{json:string,bin:string}} urls From `voxelCollisionUrls`.
 * A download that fails on the way (network error, body cut off or stalled,
 * HTTP 408, 429 or 5xx) is fetched again, as the scene's own files are
 * (`fetchWithRetry`); a canceled one is not.
 *
 * @param {{signal?:AbortSignal,progress?:(fraction:number)=>void,fetch?:typeof fetch,retry?:{attempts?:number,delay?:(attempt:number)=>number}}} [options]
 */
export async function loadVoxelCollision(urls,{signal,progress,fetch:request=globalThis.fetch,retry}={}){
 // Collision has its own line: the scene's detail gives way to it while a visitor waits (`holdDetailLoads`).
 const download=(url,what,read)=>fetchWithRetry(url,read,{signal,limiter:null,fetch:request,...retry}).catch(error=>{
  if(error instanceof HttpError)throw Error(`${what} request failed (${error.status}).`,{cause:error});
  throw error;
 });
 const jsonBytes=await download(urls.json,'Collision',(response,active)=>readBody(response,MAX_VOXEL_JSON_BYTES,'The collision description',undefined,active));
 let described;try{described=JSON.parse(new TextDecoder().decode(jsonBytes));}catch{throw Error('The collision description is not valid JSON.');}
 const expected=(Number(described?.nodeCount)+Number(described?.leafDataCount))*4;
 if(!Number.isSafeInteger(expected)||expected<4)throw Error('The collision description has no voxel data.');
 const bin=await download(urls.bin,'Collision data',(response,active)=>readBody(response,expected,'The collision data',(received,total)=>progress?.(Math.min(1,received/total)),active));
 // The saved-file check (shared with saving and export), then the reader's own, which walks the tree.
 const metadata=parseVoxelMetadata(jsonBytes,bin.byteLength);
 const collision=parseVoxelCollision(metadata,bin);
 return {collision,metadata,sourceTransform:metadata.studio?.sourceTransform,studio:metadata.studio,bytes:{json:jsonBytes.byteLength,bin:bin.byteLength}};
}
