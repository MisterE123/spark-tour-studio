// Small streamed SOG scenes for the voxel collision checks, written with
// splat-transform in Node (no GPU needed for scenes without spherical harmonics).
import fs from 'node:fs/promises';
import path from 'node:path';
import {Euler,Quaternion,Vector3} from 'three';
import {Column,DataTable,MemoryFileSystem,Transform,dataTableToChunkSource,logger,writeLodSource} from '@playcanvas/splat-transform';
import {sceneMatrix} from '../shared/collision-selection.mjs';

const SPACING=.075;
/**
 * Writes Gaussians as `lod-meta.json` and its unit folders into `folder`.
 * Each is {point:Vector3, scale:[three log-scales], rotation:Quaternion} in
 * file coordinates, the coordinates a scene's transform is applied to.
 */
export async function writeSogScene(folder,gaussians){
 const count=gaussians.length,names=['x','y','z','rot_0','rot_1','rot_2','rot_3','scale_0','scale_1','scale_2','opacity','f_dc_0','f_dc_1','f_dc_2'],columns=Object.fromEntries(names.map(name=>[name,new Float32Array(count)]));
 gaussians.forEach(({point,scale,rotation},index)=>{
  columns.x[index]=point.x;columns.y[index]=point.y;columns.z[index]=point.z;
  columns.rot_0[index]=rotation.w;columns.rot_1[index]=rotation.x;columns.rot_2[index]=rotation.y;columns.rot_3[index]=rotation.z;
  columns.scale_0[index]=scale[0];columns.scale_1[index]=scale[1];columns.scale_2[index]=scale[2];
  columns.opacity[index]=3;// logit of 0.95
  columns.f_dc_0[index]=columns.f_dc_1[index]=columns.f_dc_2[index]=.5;
 });
 logger.setRenderer({handle(){}});
 const files=new MemoryFileSystem();
 // Transform.PLY marks the columns as already being in file coordinates, so they are stored as given.
 // Small leaves and files, so a collision area can leave some of them unread. SOG version 2 is what the
 // Studio's converter writes and its viewer reads.
 await writeLodSource({filename:'lod-meta.json',mainSource:dataTableToChunkSource(new DataTable(names.map(name=>new Column(name,columns[name])),Transform.PLY)),envSource:null,iterations:2,chunkCount:.25,chunkExtent:1,chunkMin:.1,sogVersion:2},files);
 for(const [file,bytes] of files.results){
  // The writer names unit files by absolute path; keep the part inside the scene folder.
  const relative=file==='lod-meta.json'?file:file.split(/[\\/]/).slice(-2).join('/'),target=path.join(folder,relative);
  await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,bytes);
 }
 return JSON.parse(new TextDecoder().decode(files.results.get('lod-meta.json')));
}

/**
 * A 6 m square floor at the height of `centre` with a wall 1.2 m long and
 * 1.6 m high standing on it 0.6 m east of the centre, designed in the world
 * and stored through the inverse of `transform`. Every Gaussian is flat along
 * a world axis: 1.2 cm across its surface, 5 cm along it.
 */
export function courtyardGaussians(centre,transform){
 const toLocal=sceneMatrix(transform).invert(),turnBack=new Quaternion().setFromEuler(new Euler(...transform.rotation,'YXZ')).invert(),gaussians=[];
 // In the file every Gaussian carries the inverse scene rotation, so in the world it is axis-aligned.
 const add=(x,y,z,thinAxis)=>{const scale=[.05,.05,.05];scale[thinAxis]=.012;gaussians.push({point:new Vector3(x,y,z).applyMatrix4(toLocal),scale:scale.map(value=>Math.log(value/transform.scale)),rotation:turnBack});};
 for(let ix=0;ix<80;ix++)for(let iz=0;iz<80;iz++)add(centre[0]-3+(ix+.5)*SPACING,centre[1],centre[2]-3+(iz+.5)*SPACING,1);
 for(const side of [-.04,.04])for(let iz=0;iz<16;iz++)for(let iy=0;iy<22;iy++)add(centre[0]+.6+side,centre[1]+(iy+.5)*SPACING,centre[2]-.6+(iz+.5)*SPACING,0);
 return gaussians;
}

/** A closed room 3 m square and 3 m high with its floor centred on `centre`, in file coordinates. */
export function roomGaussians(centre){
 const room=[],upright=new Quaternion();
 const flat=(x,y,z,thinAxis)=>{const scale=[.05,.05,.05];scale[thinAxis]=.012;room.push({point:new Vector3(x,y,z),scale:scale.map(Math.log),rotation:upright});};
 for(let a=0;a<40;a++)for(let b=0;b<40;b++){const u=-1.5+(a+.5)*SPACING,v=-1.5+(b+.5)*SPACING;flat(centre[0]+u,centre[1],centre[2]+v,1);flat(centre[0]+u,centre[1]+3,centre[2]+v,1);}
 for(let a=0;a<40;a++)for(let b=0;b<40;b++){const u=-1.5+(a+.5)*SPACING,h=(b+.5)*SPACING;flat(centre[0]-1.5,centre[1]+h,centre[2]+u,0);flat(centre[0]+1.5,centre[1]+h,centre[2]+u,0);flat(centre[0]+u,centre[1]+h,centre[2]-1.5,2);flat(centre[0]+u,centre[1]+h,centre[2]+1.5,2);}
 return room;
}

/**
 * A box in scene-local coordinates whose sides follow the world axes: `size`
 * metres around `centre` in the world, for a scene with `transform`.
 */
export function worldAlignedBox(id,centre,size,transform){
 const turnBack=new Quaternion().setFromEuler(new Euler(...transform.rotation,'YXZ')).invert(),rotation=new Euler().setFromQuaternion(turnBack,'YXZ');
 return {id,type:'box',operation:'add',position:new Vector3(...centre).applyMatrix4(sceneMatrix(transform).invert()).toArray(),rotation:[rotation.x,rotation.y,rotation.z],size:size.map(value=>value/transform.scale)};
}

/**
 * Point lookup in a generated octree, for checking results: returns a test
 * of a world position. A node is a solid marker, a mixed leaf (index into
 * 64-bit masks), or a child mask with the offset of its first child.
 * Positions outside the grid count as solid.
 */
export function voxelSolidTest(metadata,words){
 const nodes=words.subarray(0,metadata.nodeCount),masks=words.subarray(metadata.nodeCount),size=metadata.voxelResolution,origin=metadata.gridBounds.min,cells=voxelGridCells(metadata);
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
export const voxelGridCells=metadata=>[0,1,2].map(axis=>Math.round((metadata.gridBounds.max[axis]-metadata.gridBounds.min[axis])/metadata.voxelResolution));
