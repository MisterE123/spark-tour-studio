// A scene's voxel collision is two files in SuperSplat's voxel format 1.1:
// `scene.voxel.json` (bounds, voxel size, array lengths, and the Studio's own
// `studio` object) and its sibling `scene.voxel.bin` (the octree: nodes, then
// leaf data, as little-endian Uint32). A scene's `collider` names the JSON;
// the binary is found by name beside it, as SuperSplat Viewer finds it.
// Saving, export and asset validation share these checks.
export const VOXEL_JSON_NAME='scene.voxel.json',VOXEL_BIN_NAME='scene.voxel.bin';
// The JSON holds a dozen numbers and at most 128 authored shapes.
export const MAX_VOXEL_JSON_BYTES=1024*1024;
// Far above anything a visitor should download; it only bounds what the Studio will write or copy.
export const MAX_VOXEL_BIN_BYTES=1024*1024*1024;

export function isVoxelCollision(reference){return typeof reference==='string'&&/\.voxel\.json(?:[?#].*)?$/i.test(reference);}

/** The reference of the binary beside a `.voxel.json` reference; a query or fragment is kept. */
export function voxelBinReference(reference){
 if(!isVoxelCollision(reference))throw Error('Expected a .voxel.json collision reference.');
 return reference.replace(/\.voxel\.json(?=[?#]|$)/i,'.voxel.bin');
}

const finite=value=>typeof value==='number'&&Number.isFinite(value);
const count=value=>Number.isSafeInteger(value)&&value>=0;
const bounds=value=>!!value&&[value.min,value.max].every(side=>Array.isArray(side)&&side.length===3&&side.every(finite));

/**
 * Checks parsed `.voxel.json` metadata against the size of its binary and
 * returns it. Rejects a file whose arrays would not fit the binary, so a
 * truncated or mismatched pair is caught when saving, validating or
 * exporting, before a visitor's browser reads past the end.
 */
export function validateVoxelMetadata(metadata,binBytes){
 if(!metadata||typeof metadata!=='object'||Array.isArray(metadata))throw Error('Voxel collision metadata is not an object.');
 if(typeof metadata.version!=='string'||!(parseFloat(metadata.version)>=1.1&&parseFloat(metadata.version)<2))throw Error('Unsupported voxel collision version.');
 if(!bounds(metadata.gridBounds)||!bounds(metadata.sceneBounds))throw Error('Voxel collision bounds are invalid.');
 if(!finite(metadata.voxelResolution)||metadata.voxelResolution<=0||metadata.leafSize!==4||!count(metadata.treeDepth)||metadata.treeDepth>24)throw Error('Voxel collision grid description is invalid.');
 for(let axis=0;axis<3;axis++){
  // The grid is whole 4-voxel blocks; anything else means bounds and voxel size disagree.
  const voxels=(metadata.gridBounds.max[axis]-metadata.gridBounds.min[axis])/metadata.voxelResolution;
  if(!(voxels>=0)||Math.abs(voxels-Math.round(voxels))>1e-3||Math.round(voxels)%4)throw Error('Voxel collision bounds do not match the voxel size.');
 }
 if(!count(metadata.nodeCount)||!count(metadata.leafDataCount)||metadata.nodeCount<1)throw Error('Voxel collision array sizes are invalid.');
 if(!count(binBytes)||binBytes>MAX_VOXEL_BIN_BYTES||binBytes!==(metadata.nodeCount+metadata.leafDataCount)*4)throw Error('Voxel collision data does not match its metadata.');
 if(metadata.studio!==undefined&&(!metadata.studio||typeof metadata.studio!=='object'||metadata.studio.version!==1))throw Error('Voxel collision Studio record is invalid.');
 return metadata;
}

/** Parses and checks the bytes of a `.voxel.json` for a binary of `binBytes` bytes. */
export function parseVoxelMetadata(jsonBytes,binBytes){
 if(!(jsonBytes instanceof Uint8Array)||!jsonBytes.byteLength||jsonBytes.byteLength>MAX_VOXEL_JSON_BYTES)throw Error('Voxel collision metadata has an invalid size.');
 let metadata;try{metadata=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(jsonBytes));}catch{throw Error('Voxel collision metadata is not valid JSON.');}
 return validateVoxelMetadata(metadata,binBytes);
}
