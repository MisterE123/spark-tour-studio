// Pure parts of voxel collision generation: which voxel size to use, how the
// selected Gaussians move from the scene file into the tour's world frame,
// where the walkable-space search starts and which parts of a streamed scene
// need to be read at all. The worker in src/voxel-collision-worker.ts feeds
// these into PlayCanvas splat-transform's GPU voxel pipeline. Nothing here
// touches the GPU, the network or the DOM, so all of it is unit tested.
import {Euler,Matrix4,Quaternion,Vector3} from 'three';
import {CollisionAuthoringSchema,compileSelection,sceneMatrix,volumeMatrix} from './collision-selection.mjs';
import {walkingSettings} from './navigation-settings.mjs';

/** Voxel edges, in tour metres, that Automatic chooses from, finest first. */
export const AUTOMATIC_VOXEL_SIZES=[.05,.1,.2,.5,1];
// The octree is downloaded whole when a scene opens. Measured on real scenes:
// a 37 m area at 5 cm is 0.7 MB, a 188 m area at 10 cm is 27.6 MB. Keeping the
// widest side of the area at or under about 1,500 voxels keeps the file in
// the low megabytes.
export const AUTOMATIC_MAX_VOXELS_ACROSS=1500;
/** A larger scene.voxel.bin is reported to the author as slow to download. */
export const LARGE_VOXEL_FILE_BYTES=8*1024*1024;
export const VOXEL_CAPSULE_RADIUS=.2;
// splat-transform's own default for both fills. Floor fill closes holes in the
// ground narrower than twice this; exterior fill treats gaps narrower than
// twice this as closed walls.
export const VOXEL_FILL_RADIUS=1.6;
// splat-transform keeps up to four copies of the block grid while it fills and
// carves and refuses more than 1 GiB for them. Half of that leaves room for
// its per-block voxel masks.
const MAX_GRID_BLOCKS=2**29;
// Its octree addresses at most 2^17 blocks of four voxels along one axis.
const MAX_BLOCKS_PER_AXIS=2**17;

/**
 * The shapes that decide which Gaussians become collision, in scene-local
 * coordinates. "Entire scene" uses the estimated box alone.
 */
export function selectionVolumes(authoring){
 if(authoring.scope==='entire'){
  if(!authoring.bounds)throw Error('Estimate the scene bounds first.');
  return [authoring.bounds];
 }
 if(!authoring.volumes.some(volume=>volume.operation==='add'))throw Error('Add a ball or box selection first.');
 return authoring.volumes;
}

/**
 * World-space box around every "add" shape. "Remove" shapes are ignored: the
 * result only has to contain the area, and it sizes the grid before any
 * Gaussian has been read.
 */
export function selectionWorldBounds(volumes,transform){
 const scene=sceneMatrix(transform),min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity],point=new Vector3();
 const include=(x,y,z)=>{min[0]=Math.min(min[0],x);min[1]=Math.min(min[1],y);min[2]=Math.min(min[2],z);max[0]=Math.max(max[0],x);max[1]=Math.max(max[1],y);max[2]=Math.max(max[2],z);};
 for(const volume of volumes){
  if(volume.operation!=='add')continue;
  if(volume.type==='ball'){
   // A ball's size holds its radius three times and a scene scales evenly, so it stays a sphere in the world.
   point.set(...volume.position).applyMatrix4(scene);const radius=volume.size[0]*transform.scale;
   include(point.x-radius,point.y-radius,point.z-radius);include(point.x+radius,point.y+radius,point.z+radius);
   continue;
  }
  const world=scene.clone().multiply(volumeMatrix(volume));
  for(let corner=0;corner<8;corner++){point.set(corner&1?.5:-.5,corner&2?.5:-.5,corner&4?.5:-.5).applyMatrix4(world);include(point.x,point.y,point.z);}
 }
 if(!min.every(Number.isFinite))throw Error('The collision area is empty.');
 return {min,max};
}

/**
 * Whether splat-transform can hold a grid of this size. The grid is padded by
 * the fill radius on every side, as the generator pads it.
 */
export function voxelGridFits(bounds,voxelSize){
 const block=voxelSize*4,pad=VOXEL_FILL_RADIUS+voxelSize;let blocks=1;
 for(let axis=0;axis<3;axis++){
  const count=Math.ceil((bounds.max[axis]-bounds.min[axis]+pad*2)/block);
  if(count>MAX_BLOCKS_PER_AXIS)return false;
  blocks*=Math.max(1,count);
 }
 return blocks<=MAX_GRID_BLOCKS;
}

/**
 * The finest voxel that keeps the area's widest horizontal side within
 * AUTOMATIC_MAX_VOXELS_ACROSS voxels: 5 cm up to 75 m, 10 cm up to 150 m,
 * 20 cm up to 300 m, then 50 cm and 1 m. The world is Y up, so horizontal
 * means X and Z.
 */
export function automaticVoxelSize(bounds){
 const across=Math.max(bounds.max[0]-bounds.min[0],bounds.max[2]-bounds.min[2]);
 for(const size of AUTOMATIC_VOXEL_SIZES)if(across/size<=AUTOMATIC_MAX_VOXELS_ACROSS+1e-6&&voxelGridFits(bounds,size))return size;
 return AUTOMATIC_VOXEL_SIZES.at(-1);
}

/** The voxel size a generation run uses for the given options and area. */
export function resolveVoxelSize(options,bounds){
 const automatic=options.detail==='auto',voxelSize=automatic?automaticVoxelSize(bounds):options.detail;
 if(!voxelGridFits(bounds,voxelSize))throw Error(automatic?'The collision area is too large. Reduce the area.':'The collision area is too large for this detail. Choose a coarser detail or reduce the area.');
 return {voxelSize,automatic};
}

/** 0.05 → "5 cm", 1 → "1 m". */
export function voxelSizeLabel(size){return size<1?Math.round(size*100)+' cm':size+' m';}

/** The capsule that must fit wherever a visitor can stand, in tour metres. */
export function voxelCapsule(project,scene){return {height:walkingSettings(project,scene).height,radius:VOXEL_CAPSULE_RADIUS};}

/**
 * What moves a Gaussian from scene-local coordinates into the world: the
 * matrix for its centre, the rotation to put in front of its own, and the
 * amount to add to its log-scale. A scene scales by one factor on all axes,
 * so a Gaussian stays a Gaussian.
 */
export function worldFrame(transform){
 const rotation=new Quaternion().setFromEuler(new Euler(...transform.rotation,'YXZ'));
 return {matrix:sceneMatrix(transform).elements.slice(),rotation:[rotation.x,rotation.y,rotation.z,rotation.w],logScale:Math.log(transform.scale)};
}

// A Gaussian file stores opacity as a logit. splat-transform's readers hand
// out the plain value; its voxelizer takes the logit back. Same conversion as
// its own opacityToLogit, including opacity above 1 (merged Gaussians), which
// reads as the largest value below 1.
const BELOW_ONE=1-2**-24;
export function opacityLogit(opacity){
 if(opacity===1)return Infinity;
 if(opacity<=0)return -Infinity;
 const p=opacity>1?BELOW_ONE:opacity;
 return Math.log(p/(1-p));
}

/**
 * Columns of the selected Gaussians, already in the world frame, in the
 * layout splat-transform's DataTable wants. Rows arrive in batches while the
 * scene is read, so each column grows in fixed blocks: memory follows the
 * selection, and no block is ever copied to make room for the next.
 */
export const GAUSSIAN_COLUMNS=['x','y','z','rot_0','rot_1','rot_2','rot_3','scale_0','scale_1','scale_2','opacity'];
export class SelectedGaussians{
 constructor(blockRows=1<<18){this.blockRows=blockRows;this.blocks=GAUSSIAN_COLUMNS.map(()=>[]);this.count=0;this.at=blockRows;this.current=null;}
 push(x,y,z,r0,r1,r2,r3,s0,s1,s2,opacity){
  if(this.at===this.blockRows){this.current=this.blocks.map(list=>{const block=new Float32Array(this.blockRows);list.push(block);return block;});this.at=0;}
  const c=this.current,at=this.at;
  c[0][at]=x;c[1][at]=y;c[2][at]=z;c[3][at]=r0;c[4][at]=r1;c[5][at]=r2;c[6][at]=r3;c[7][at]=s0;c[8][at]=s1;c[9][at]=s2;c[10][at]=opacity;
  this.at++;this.count++;
 }
 /**
  * One exact-length array per column. Columns are joined one at a time and
  * their blocks released as they go, so the peak is the selection plus one
  * column, not twice the selection.
  */
 columns(){
  const {count,blockRows}=this,out={};
  GAUSSIAN_COLUMNS.forEach((name,column)=>{
   const joined=new Float32Array(count),list=this.blocks[column];
   for(let index=0;index<list.length;index++){const start=index*blockRows;joined.set(start+blockRows<=count?list[index]:list[index].subarray(0,count-start),start);list[index]=null;}
   this.blocks[column]=[];out[name]=joined;
  });
  this.current=null;this.at=blockRows;this.count=0;
  return out;
 }
}

/**
 * Append the Gaussians of one read batch that lie inside the selection,
 * converted to the world frame. `position` holds x,y,z per row and `geometric`
 * holds rotation (w,x,y,z), three log-scales and opacity per row, as
 * splat-transform's `position` and `geometric` layers do. `selected` tests a
 * centre in scene-local coordinates. Returns how many rows were kept.
 */
export function appendWorldRows(frame,selected,position,geometric,count,sink){
 const m=frame.matrix,[ax,ay,az,aw]=frame.rotation,shift=frame.logScale;let kept=0;
 for(let row=0;row<count;row++){
  const p=row*3,x=position[p],y=position[p+1],z=position[p+2];
  if(!selected(x,y,z))continue;
  const g=row*8,bw=geometric[g],bx=geometric[g+1],by=geometric[g+2],bz=geometric[g+3],s0=geometric[g+4]+shift,s1=geometric[g+5]+shift,s2=geometric[g+6]+shift;
  // One unreadable Gaussian would make the grid bounds, and so the whole grid, not a number.
  if(!(Number.isFinite(x+y+z)&&Number.isFinite(bw+bx+by+bz)&&Number.isFinite(s0+s1+s2)))continue;
  sink.push(
   m[0]*x+m[4]*y+m[8]*z+m[12],m[1]*x+m[5]*y+m[9]*z+m[13],m[2]*x+m[6]*y+m[10]*z+m[14],
   // Scene rotation times the Gaussian's own rotation, stored w first.
   aw*bw-ax*bx-ay*by-az*bz,aw*bx+ax*bw+ay*bz-az*by,aw*by-ax*bz+ay*bw+az*bx,aw*bz+ax*by-ay*bx+az*bw,
   s0,s1,s2,opacityLogit(geometric[g+7]));
  kept++;
 }
 return kept;
}

/**
 * One invisible Gaussian at the top of the collision area, as a row for
 * SelectedGaussians.push. splat-transform sizes the grid from the Gaussians
 * alone, and everything outside the grid is solid at runtime. Over open
 * ground with nothing tall on it the grid would end a few centimetres above
 * the ground and leave no room to stand, let alone fly. With this row the
 * grid reaches the top of the authored area. It is far too faint to make a
 * voxel solid (opacity 1e-13, one millimetre across).
 */
export function headroomRow(bounds){
 const size=Math.log(.001);
 return [(bounds.min[0]+bounds.max[0])/2,bounds.max[1],(bounds.min[2]+bounds.max[2])/2,1,0,0,0,size,size,size,-30];
}

// The walkable-space search starts at a capsule centre. A viewpoint is an eye
// position, a capsule's height above the ground when the author placed it
// while walking. A quarter of the height below the eye is clear of the ground
// by three quarters of the height and of a ceiling by more than a head.
const SEED_BELOW_EYE=.25;

/**
 * Where the walkable-space search starts when the scene has a usable
 * viewpoint: the walking start, else the entry view, else the first other
 * viewpoint, taking the first one inside the collision area. Viewpoint
 * positions are stored in scene-local coordinates (the runtime places them
 * with the scene transform), so the area is tested there and the result is
 * converted to the world. Returns null when no viewpoint is inside.
 */
export function viewpointSeed(scene,volumes,capsule){
 const selected=compileSelection(volumes),views=scene.viewpoints||[];
 const ordered=[views.find(view=>view.id===scene.walkStart),views.find(view=>view.id===scene.entry),...views].filter(Boolean);
 const view=ordered.find(view=>selected(...view.position));
 if(!view)return null;
 const eye=new Vector3(...view.position).applyMatrix4(sceneMatrix(scene.transform));
 return {seed:[eye.x,eye.y-capsule.height*SEED_BELOW_EYE,eye.z],viewpoint:view.id};
}

/**
 * A starting point for a scene without a usable viewpoint: above the ground
 * at the centre of the first "add" shape. The ground is the low end of the
 * selected Gaussians in a column around that centre; the column widens until
 * it holds enough of them to tell ground from stray points. `x`, `y`, `z` are
 * world positions of the selected Gaussians.
 */
export function groundSeed(x,y,z,count,volumes,transform,capsule){
 const first=volumes.find(volume=>volume.operation==='add');
 if(!first||!count)return null;
 const centre=new Vector3(...first.position).applyMatrix4(sceneMatrix(transform)),heights=[];
 for(let radius=1;radius<=1e5&&heights.length<32;radius*=2){
  heights.length=0;const limit=radius*radius;
  for(let index=0;index<count;index++){const dx=x[index]-centre.x,dz=z[index]-centre.z;if(dx*dx+dz*dz<=limit)heights.push(y[index]);}
 }
 if(!heights.length)return null;
 heights.sort((a,b)=>a-b);
 // The tenth percentile is ground under trees and under a ceiling alike, and
 // sits above the few Gaussians that float below a reconstructed floor.
 const ground=heights[Math.floor((heights.length-1)*.1)];
 return [centre.x,ground+capsule.height*(1-SEED_BELOW_EYE),centre.z];
}

/**
 * Leaves of a streamed scene (lod-meta.json) at its finest level, each with
 * its row range in the order splat-transform reads level 0: files by index,
 * and inside a file the leaf's own offset. Returns null when the tree does
 * not describe level 0 that way, in which case the whole scene is read.
 */
export function finestLodLeaves(meta){
 if(!meta||typeof meta!=='object'||!Array.isArray(meta.filenames)||!meta.tree||typeof meta.tree!=='object')return null;
 const leaves=[],perFile=new Map();let valid=true;
 const visit=node=>{
  if(!node||typeof node!=='object'){valid=false;return;}
  const ref=node.lods?.['0'];
  if(ref){
   const bound=node.bound;
   if(!Number.isSafeInteger(ref.file)||ref.file<0||ref.file>=meta.filenames.length||!Number.isSafeInteger(ref.offset)||ref.offset<0||!Number.isSafeInteger(ref.count)||ref.count<0||!validBound(bound)){valid=false;return;}
   if(ref.count){leaves.push({file:ref.file,offset:ref.offset,count:ref.count,bound:{min:bound.min.slice(0,3),max:bound.max.slice(0,3)}});perFile.set(ref.file,(perFile.get(ref.file)||0)+ref.count);}
  }
  if(node.children!==undefined){if(!Array.isArray(node.children)){valid=false;return;}for(const child of node.children)visit(child);}
 };
 visit(meta.tree);
 if(!valid||!leaves.length)return null;
 const starts=new Map();let total=0;
 for(const file of [...perFile.keys()].sort((a,b)=>a-b)){starts.set(file,total);total+=perFile.get(file);}
 // The leaves of one file must tile it exactly; otherwise an offset does not say which row is meant.
 const byFile=new Map();
 for(const leaf of leaves){if(!byFile.has(leaf.file))byFile.set(leaf.file,[]);byFile.get(leaf.file).push(leaf);}
 for(const [file,list] of byFile){
  list.sort((a,b)=>a.offset-b.offset);let next=0;
  for(const leaf of list){if(leaf.offset!==next)return null;next+=leaf.count;}
  if(next!==perFile.get(file))return null;
 }
 return {total,leaves:leaves.map(leaf=>({start:starts.get(leaf.file)+leaf.offset,count:leaf.count,bound:leaf.bound})).sort((a,b)=>a.start-b.start)};
}
const validBound=bound=>!!bound&&[bound.min,bound.max].every(side=>Array.isArray(side)&&side.length>=3&&side.slice(0,3).every(Number.isFinite))&&bound.min.slice(0,3).every((low,axis)=>low<=bound.max[axis]);

/**
 * Whether a box in scene-local coordinates can contain a selected centre.
 * Errs towards yes: the box is tested against each "add" shape through its
 * own bounding box in that shape's space, and "remove" shapes are ignored.
 */
export function boundMeetsSelection(bound,volumes){
 const point=new Vector3(),inverse=new Matrix4();
 for(const volume of volumes){
  if(volume.operation!=='add')continue;
  inverse.copy(volumeMatrix(volume)).invert();
  const low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];
  for(let corner=0;corner<8;corner++){
   point.set(corner&1?bound.max[0]:bound.min[0],corner&2?bound.max[1]:bound.min[1],corner&4?bound.max[2]:bound.min[2]).applyMatrix4(inverse);
   low[0]=Math.min(low[0],point.x);low[1]=Math.min(low[1],point.y);low[2]=Math.min(low[2],point.z);high[0]=Math.max(high[0],point.x);high[1]=Math.max(high[1],point.y);high[2]=Math.max(high[2],point.z);
  }
  if(volume.type==='ball'){
   // Distance from the unit ball's centre to the nearest point of the box.
   let squared=0;for(let axis=0;axis<3;axis++){const nearest=Math.max(low[axis],Math.min(0,high[axis]));squared+=nearest*nearest;}
   if(squared<=1+1e-6)return true;
  }else if(low.every((value,axis)=>value<=.5+1e-6&&high[axis]>=-.5-1e-6))return true;
 }
 return false;
}

/**
 * The level-0 rows worth reading: those of leaves whose bounds meet the
 * selection, as sorted, merged ranges. `leaves` keeps the surviving leaves
 * so the reader can check a few rows of each against its bound.
 */
export function selectLeafRows(index,volumes){
 const leaves=index.leaves.filter(leaf=>boundMeetsSelection(leaf.bound,volumes)),ranges=[];let rows=0;
 for(const leaf of leaves){
  const last=ranges.at(-1);
  if(last&&last.start+last.count===leaf.start)last.count+=leaf.count;else ranges.push({start:leaf.start,count:leaf.count});
  rows+=leaf.count;
 }
 return {ranges,rows,leaves};
}

/**
 * Whether a Gaussian centre lies in the box of the leaf it was read from,
 * with slack for the rounding of stored positions. A scene whose tree is in
 * another coordinate frame than its Gaussians fails this at once, and is
 * then read whole instead of trusting its bounds.
 */
export function insideLeafBound(bound,x,y,z){
 const slack=.01*Math.hypot(bound.max[0]-bound.min[0],bound.max[1]-bound.min[1],bound.max[2]-bound.min[2])+1e-3;
 return x>=bound.min[0]-slack&&x<=bound.max[0]+slack&&y>=bound.min[1]-slack&&y<=bound.max[1]+slack&&z>=bound.min[2]-slack&&z<=bound.max[2]+slack;
}

// What the author reads for each stage of splat-transform's voxel pipeline.
// Keys are its logger scope and bar names.
const STAGES={
 'Build voxels':'Building collision voxels…',
 'Building BVH':'Indexing Gaussians…',
 Voxelizing:'Voxelizing on the GPU…',
 Filtering:'Cleaning voxels…',
 'Loading grid':'Loading the voxel grid…',
 'Fill exterior':'Closing the room from outside…',
 'Fill floor':'Filling below the ground…',
 Carve:'Finding walkable space…',
 Cropping:'Trimming the grid…',
 Writing:'Writing collision files…'
};
/**
 * Turns splat-transform's logger events into the editor's progress messages.
 * Returns a function to call with every event. It yields
 * {phase,completed?,total?} when the visible state changed and null
 * otherwise. Warnings are collected in `warnings` on the returned function:
 * the pipeline reports a skipped carve or an empty result that way.
 */
export function logProgress(){
 const scopes=[],warnings=[];let bar=null;
 const phase=()=>{for(let index=scopes.length-1;index>=0;index--)if(STAGES[scopes[index]])return STAGES[scopes[index]];return STAGES['Build voxels'];};
 const handle=event=>{
  switch(event?.kind){
   case 'scopeStart':scopes.length=Math.max(0,event.depth);scopes.push(event.name);bar=null;return {phase:phase()};
   case 'scopeEnd':scopes.length=Math.max(0,event.depth);bar=null;return null;
   case 'barStart':bar=event.name;return {phase:STAGES[bar]||phase(),completed:0,total:event.total};
   case 'barTick':return {phase:STAGES[event.name]||phase(),completed:event.current,total:event.total};
   case 'barEnd':bar=null;return null;
   case 'message':if(event.level==='warn'||event.level==='error')warnings.push(String(event.text));return null;
   default:return null;
  }
 };
 handle.warnings=warnings;
 return handle;
}

/**
 * Suggests the "entire scene" box from a stream of Gaussian centres in
 * scene-local coordinates. It keeps a fixed-size random sample, drops points
 * far outside the main cloud, and boxes the middle 99% of each axis, so a few
 * stray Gaussians do not decide the size. `padding` is in the same units.
 */
export class SceneBoundsSampler{
 constructor({capacity=8192,padding=.25}={}){
  if(!Number.isInteger(capacity)||capacity<1||capacity>65536||!Number.isFinite(padding)||padding<0)throw Error('Invalid scene-bounds sampling settings.');
  this.capacity=capacity;this.padding=padding;this.points=[];this.count=0;this.random=0x1a4f3c9d;
 }
 add(x,y,z){
  if(!Number.isFinite(x+y+z)||Math.max(Math.abs(x),Math.abs(y),Math.abs(z))>100000000)return;
  this.count++;
  if(this.points.length<this.capacity){this.points.push([x,y,z]);return;}
  // Reservoir sampling: every centre seen so far is equally likely to be kept.
  this.random=(Math.imul(this.random,1664525)+1013904223)>>>0;
  const index=Math.floor(this.random/4294967296*this.count);
  if(index<this.capacity)this.points[index]=[x,y,z];
 }
 finish(){
  if(!this.points.length)throw Error('No finite splat positions remain for estimating scene bounds.');
  const padding=this.padding,min=[],max=[];let points=this.points;
  // Trimming a fixed share of each axis cannot remove one extreme point from
  // a small capture, so first drop points far beyond the main cloud. The
  // fence is generous: long structures and thin extensions stay in.
  if(points.length>=3){
   const centre=[0,1,2].map(axis=>points.map(point=>point[axis]).sort((a,b)=>a-b)[Math.floor((points.length-1)/2)]);
   const distances=points.map(point=>Math.hypot(point[0]-centre[0],point[1]-centre[1],point[2]-centre[2])),ordered=[...distances].sort((a,b)=>a-b);
   const q1=ordered[Math.floor((ordered.length-1)*.25)],q3=ordered[Math.floor((ordered.length-1)*.75)],fence=Math.max(q3*16,q3+(q3-q1)*16,padding*32);
   const inliers=points.filter((_point,index)=>distances[index]<=fence);
   if(inliers.length>=2)points=inliers;
  }
  for(let axis=0;axis<3;axis++){
   const values=points.map(point=>point[axis]).sort((a,b)=>a-b);
   min[axis]=values[Math.floor((values.length-1)*.005)]-padding;max[axis]=values[Math.ceil((values.length-1)*.995)]+padding;
  }
  return {id:'scene-bounds',type:'box',operation:'add',position:min.map((low,axis)=>(low+max[axis])/2),rotation:[0,0,0],size:max.map((high,axis)=>Math.max(padding||1e-3,high-min[axis]))};
 }
}

/**
 * The `studio` object written into scene.voxel.json beside splat-transform's
 * own fields. It records what the voxels were made from, so the viewer can
 * tell that a scene has moved since and the editor can tell that the
 * authored area or options have changed.
 */
export function voxelStudioBlock({transform,scope,volumes,options,seed,capsule}){
 return {version:1,sourceTransform:structuredClone(transform),volumes:structuredClone(volumes),scope,options:structuredClone(options),seed:[...seed],capsule:{...capsule}};
}

export const bytesLabel=bytes=>bytes>=1048576?(bytes/1048576).toFixed(1)+' MB':Math.max(1,Math.round(bytes/1024))+' kB';
/**
 * The line shown to the author after generating, and the warnings under it.
 * A scene.voxel.bin over LARGE_VOXEL_FILE_BYTES gets one, because every
 * visitor downloads the whole file.
 */
export function voxelSummary(stats){
 const text=`${voxelSizeLabel(stats.voxelSize)} voxels${stats.automatic?' (automatic)':''} · ${bytesLabel(stats.jsonBytes+stats.binBytes)} · ${Math.max(1,Math.round(stats.seconds.total))} s`;
 const warnings=[...(stats.warnings||[])];
 if(stats.binBytes>LARGE_VOXEL_FILE_BYTES)warnings.unshift(largeFileWarning(stats.binBytes));
 return {text,warnings};
}
/** The large-file sentence, for a size in bytes of scene.voxel.bin. */
export const largeFileWarning=binBytes=>`The collision file is ${bytesLabel(binBytes)}, which visitors download whole. Choose a coarser detail or a smaller area.`;
/**
 * What is known of a collision that was loaded, without the time and the
 * "(automatic)" that only the run that made it knows: `5 cm voxels · 688 kB`.
 * `bytes` is `{json, bin}`, the sizes of the two files.
 */
export function collisionFacts({voxelSize,bytes}){
 return `${voxelSizeLabel(voxelSize)} voxels · ${bytesLabel((bytes?.json||0)+(bytes?.bin||0))}`;
}

const SAME_SHAPE_TOLERANCE=1e-6;
const closeAll=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((value,index)=>Math.abs(value-b[index])<=SAME_SHAPE_TOLERANCE);
const sameShape=(a,b)=>a.type===b.type&&a.operation===b.operation&&closeAll(a.position,b.position)&&closeAll(a.rotation,b.rotation)&&closeAll(a.size,b.size);
/** Whether two lists hold the same shapes, ids and order ignored. */
function sameShapes(a,b){
 if(a.length!==b.length)return false;
 const left=[...b];
 for(const shape of a){const index=left.findIndex(other=>sameShape(shape,other));if(index<0)return false;left.splice(index,1);}
 return true;
}
/** The shapes the next generation would use, whatever state the authoring is in. */
function shapesNow(scene){
 let authoring;try{authoring=CollisionAuthoringSchema.parse(scene.collisionAuthoring||{});}catch{return {authoring:undefined,volumes:[]};}
 try{return {authoring,volumes:selectionVolumes(authoring)};}catch{return {authoring,volumes:authoring.scope==='entire'?(authoring.bounds?[authoring.bounds]:[]):authoring.volumes};}
}
/**
 * Whether the scene's authoring has changed since a collision was generated
 * (the `studio` block of its file). `area` is true when the shapes that would
 * be used now are not the shapes it was made from. `settings` is true when the
 * options, the walking height or the starting point differ. A file without a
 * `studio` block (made by another tool) gives both false.
 * @param {object|undefined} studio The record in scene.voxel.json.
 * @param {object} scene The tour scene as it stands.
 * @param {object} [navigation] The project's navigation settings (walking height).
 */
export function collisionChanges(studio,scene,navigation){
 if(!studio||typeof studio!=='object')return {area:false,settings:false};
 const {authoring,volumes}=shapesNow(scene);
 const area=!sameShapes(volumes,Array.isArray(studio.volumes)?studio.volumes:[]);
 let settings=false;
 const options=authoring?.options,recorded=studio.options||{};
 if(options&&(options.detail!==recorded.detail||options.sceneType!==recorded.sceneType||Math.abs((options.opacityCutoff??0)-(recorded.opacityCutoff??0))>1e-9))settings=true;
 const capsule=voxelCapsule({navigation},scene);
 if(!settings&&studio.capsule&&Math.abs(capsule.height-studio.capsule.height)>1e-9)settings=true;
 if(!settings&&Array.isArray(studio.seed)){
  // A start that cannot be found now (no view inside the area) is the area's change, not a settings one.
  let seed;try{seed=viewpointSeed(scene,volumes,capsule)?.seed;}catch{}
  if(seed&&!closeSeed(seed,studio.seed))settings=true;
 }
 return {area,settings};
}
const closeSeed=(a,b)=>a.length===b.length&&a.every((value,index)=>Math.abs(value-b[index])<=1e-3);
