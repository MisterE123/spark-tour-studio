import * as ST from '@playcanvas/splat-transform';
import {WebgpuGraphicsDevice,Mat4,Quat,Vec3} from 'playcanvas';
import {VoxelCollision} from './supersplat-viewer/src/collision/voxel-collision.ts';
const log=[];window.voxLog=log;
const note=(...a)=>{log.push([Math.round(performance.now()),a.join(' ')]);};
ST.logger.setRenderer({handle:e=>{if(e.kind!=='barTick'&&e.kind!=='barStart')log.push([Math.round(performance.now()),JSON.stringify(e).slice(0,300)]);}});
let device;
const createDevice=async()=>{if(device)return device;const canvas=document.createElement('canvas');canvas.width=64;canvas.height=64;const d=new WebgpuGraphicsDevice(canvas,{antialias:false,depth:false,stencil:false});await d.createDevice();device=d;return d;};
const inside=(vols,x,y,z)=>{let s=false;for(const v of vols){const m=v.inverse,a=m[0]*x+m[4]*y+m[8]*z+m[12],b=m[1]*x+m[5]*y+m[9]*z+m[13],c=m[2]*x+m[6]*y+m[10]*z+m[14];if(v.ball?a*a+b*b+c*c<=1:Math.max(Math.abs(a),Math.abs(b),Math.abs(c))<=.5)s=v.add;}return s;};
window.voxelize=async o=>{
 const t0=performance.now(),times={};let last=t0;const lap=k=>{const n=performance.now();times[k]=Math.round(n-last);last=n;note('lap',k,times[k]);};
 ST.WebPCodec.wasmUrl=new URL('webp.wasm',import.meta.url).href;
 const fs=new ST.UrlReadFileSystem(o.base),file=o.file||'lod-meta.json';
 const sources=await ST.readFile({filename:file,inputFormat:ST.getInputFormat(file),fileSystem:fs});
 let src=sources[0];note('meta',JSON.stringify({numLods:src.meta.numLods,lodCounts:src.meta.lodCounts&&Array.from(src.meta.lodCounts),count:src.meta.count,transform:src.meta.transform}).slice(0,400));
 if(src.meta.numLods>1)src=ST.selectLod(src,0);
 const pool=ST.createChunkDataPool(),table=await ST.materializeToDataTable(src,pool,new Set(['position','geometric']));lap('read');
 const n=table.numRows,col=k=>table.getColumnByName(k).data,X=col('x'),Y=col('y'),Z=col('z'),R=[0,1,2,3].map(i=>col('rot_'+i)),S=[0,1,2].map(i=>col('scale_'+i)),O=col('opacity');
 note('rows',n,'cols',table.columnNames.join(','),'transform',JSON.stringify(table.transform));
 const m=o.matrix,M=new Mat4();M.data.set(m);const q=new Quat().setFromMat4(M),sc=Math.log(Math.hypot(m[0],m[1],m[2]));
 const keep=new Uint32Array(n);let k=0;const vols=o.volumes||[];
 for(let i=0;i<n;i++){const x=X[i],y=Y[i],z=Z[i],wx=m[0]*x+m[4]*y+m[8]*z+m[12],wy=m[1]*x+m[5]*y+m[9]*z+m[13],wz=m[2]*x+m[6]*y+m[10]*z+m[14];if(!vols.length||inside(vols,x,y,z))keep[k++]=i;}
 const out={};for(const name of ['x','y','z','rot_0','rot_1','rot_2','rot_3','scale_0','scale_1','scale_2','opacity'])out[name]=new Float32Array(k);
 const t=new Quat(),r=new Quat();
 for(let j=0;j<k;j++){const i=keep[j],x=X[i],y=Y[i],z=Z[i];out.x[j]=m[0]*x+m[4]*y+m[8]*z+m[12];out.y[j]=m[1]*x+m[5]*y+m[9]*z+m[13];out.z[j]=m[2]*x+m[6]*y+m[10]*z+m[14];
  t.set(R[1][i],R[2][i],R[3][i],R[0][i]);r.mul2(q,t);out.rot_0[j]=r.w;out.rot_1[j]=r.x;out.rot_2[j]=r.y;out.rot_3[j]=r.z;
  out.scale_0[j]=S[0][i]+sc;out.scale_1[j]=S[1][i]+sc;out.scale_2[j]=S[2][i]+sc;out.opacity[j]=O[i];}
 lap('select');note('selected',k,'of',n);
 const dataTable=new ST.DataTable(Object.entries(out).map(([name,data])=>new ST.Column(name,data)));
 const mem=new ST.MemoryFileSystem();
 await ST.writeVoxel({filename:'scene.voxel.json',dataTable,voxelResolution:o.voxel||.05,opacityCutoff:o.opacity||.1,createDevice,navSeed:o.seed&&{x:o.seed[0],y:o.seed[1],z:o.seed[2]},navCapsule:o.carve,floorFill:!!o.floorFill,floorFillDilation:o.floorFillDilation??1.6,navExteriorRadius:o.exterior,collisionMesh:o.mesh},mem);lap('voxel');
 window.voxResult=mem.results;
 {const j=JSON.parse(new TextDecoder().decode(mem.results.get('scene.voxel.json'))),b=mem.results.get('scene.voxel.bin'),u=new Uint32Array(b.buffer,b.byteOffset,b.byteLength>>2);window.vc=new VoxelCollision(j,u.slice(0,j.nodeCount),u.slice(j.nodeCount,j.nodeCount+j.leafDataCount));window.vmeta=j;}
 const files={};for(const [name,bytes] of mem.results)files[name]=bytes.byteLength;
 const json=JSON.parse(new TextDecoder().decode(mem.results.get('scene.voxel.json')));
 return {total:Math.round(performance.now()-t0),times,rows:n,selected:k,files,json};
};
window.voxReady=true;

// Solid runs along Y at a world XZ, as [yFrom,yTo] pairs.
window.column=(x,z)=>{const c=window.vc,m=window.vmeta,r=m.voxelResolution,ix=Math.floor((x-m.gridBounds.min[0])/r),iz=Math.floor((z-m.gridBounds.min[2])/r),runs=[];let start=null;for(let iy=0;iy<=c.numVoxelsY;iy++){const solid=iy<c.numVoxelsY&&c.isVoxelSolid(ix,iy,iz);if(solid&&start===null)start=iy;if(!solid&&start!==null){runs.push([+(m.gridBounds.min[1]+start*r).toFixed(2),+(m.gridBounds.min[1]+iy*r).toFixed(2)]);start=null;}}return runs;};
// Top-down picture: for each XZ cell the height of the highest solid voxel below yTop, as text rows.
window.heightMap=(step,yTop)=>{const c=window.vc,m=window.vmeta,r=m.voxelResolution,rows=[];for(let z=m.gridBounds.min[2];z<m.gridBounds.max[2];z+=step){let row='';for(let x=m.gridBounds.min[0];x<m.gridBounds.max[0];x+=step){const ix=Math.floor((x-m.gridBounds.min[0])/r),iz=Math.floor((z-m.gridBounds.min[2])/r);let top=-1;for(let iy=Math.min(c.numVoxelsY-1,Math.floor((yTop-m.gridBounds.min[1])/r));iy>=0;iy--)if(c.isVoxelSolid(ix,iy,iz)){top=iy;break;}row+=top<0?' ':String.fromCharCode(48+Math.min(74,Math.floor(top*r*2)));}rows.push(row);}return rows;};
