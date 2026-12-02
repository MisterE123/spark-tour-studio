// Small voxel scenes for the collision tests, drawn with boxes in metres and
// turned into a real format 1.1 octree, so every test goes through the same
// reader the app uses.
import {buildVoxelOctree} from '../shared/voxel/octree-builder.mjs';
import {parseVoxelCollision} from '../shared/voxel/collision.mjs';

/**
 * @param {object} options
 * @param {[number, number, number]} options.size Extent of the grid in metres.
 * @param {number} [options.res] Voxel size in metres.
 * @param {[number, number, number]} [options.origin] World position of the grid's minimum corner.
 */
export function voxelScene({size,res=.05,origin=[0,0,0]}){
 const n=size.map(metres=>Math.round(metres/res)),data=new Uint8Array(n[0]*n[1]*n[2]);
 // A voxel belongs to a box when its centre is inside, so boxes given on voxel boundaries fill exactly.
 const range=(lo,hi,axis)=>[Math.max(0,Math.ceil((lo-origin[axis])/res-.5-1e-9)),Math.min(n[axis]-1,Math.ceil((hi-origin[axis])/res-.5-1e-9)-1)];
 const set=(value,x0,y0,z0,x1,y1,z1)=>{const [ax,bx]=range(x0,x1,0),[ay,by]=range(y0,y1,1),[az,bz]=range(z0,z1,2);for(let z=az;z<=bz;z++)for(let y=ay;y<=by;y++)for(let x=ax;x<=bx;x++)data[x+n[0]*(y+n[1]*z)]=value;};
 const scene={
  /** Fill the box from (x0,y0,z0) to (x1,y1,z1), in metres. */
  box(x0,y0,z0,x1,y1,z1){set(1,x0,y0,z0,x1,y1,z1);return scene;},
  /** Empty the box. */
  carve(x0,y0,z0,x1,y1,z1){set(0,x0,y0,z0,x1,y1,z1);return scene;},
  /** Set single voxels by a function of their centre. */
  where(fn){for(let z=0;z<n[2];z++)for(let y=0;y<n[1];y++)for(let x=0;x<n[0];x++)if(fn(origin[0]+(x+.5)*res,origin[1]+(y+.5)*res,origin[2]+(z+.5)*res))data[x+n[0]*(y+n[1]*z)]=1;return scene;},
  solid:(x,y,z)=>data[x+n[0]*(y+n[1]*z)]===1,
  octree(){return buildVoxelOctree({size:n,voxelResolution:res,origin,solid:scene.solid});},
  /** The scene as the app would load it. */
  build(){const {metadata,buffer}=scene.octree();return parseVoxelCollision(metadata,buffer);}
 };
 return scene;
}

/** A deterministic random source, so a failing case can be found again. */
export function random(seed){let state=seed>>>0;return()=>(state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296;}

/** Run a walker for some seconds at 60 updates a second. */
export function walk(walker,seconds,input={},each){const steps=Math.round(seconds*60);for(let i=0;i<steps;i++){walker.update(1/60,input);if(each&&each(walker,i)===false)break;}return walker;}
