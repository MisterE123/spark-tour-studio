// Builds a static page that runs the Studio's voxel collision worker outside
// Electron, for trying the generator on real tour data with a real GPU.
//
//   node scripts/build-voxel-lab.mjs [output folder, default test-output/voxel-lab]
//
// Serve the folder (and the scene, or allow CORS on the scene's host) from any
// static http server on localhost or https, open index.html in a WebGPU
// browser and call from the console:
//
//   const result = await voxelLab.run({url, transform, authoring, seed, capsule})
//   // -> {stats, files:{json:Uint8Array, bin:Uint8Array}}
//   voxelLab.progress            // latest progress message of the running job
//   voxelLab.download(result)    // saves scene.voxel.json and scene.voxel.bin
//
// url        lod-meta.json, meta.json or .sog of the scene (relative to the page or absolute)
// transform  the scene's transform {position,rotation,scale}; identity when omitted
// authoring  the scene's collisionAuthoring ({scope,bounds,volumes,options})
// seed       optional world position [x,y,z] in open space; picked above the ground when omitted
// capsule    optional {height,radius}; 1.7 m by 0.2 m when omitted
//
// Everything is addressed relative to index.html, so the folder works from any path.
import {build} from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');

export async function buildVoxelLab(output){
 await fs.mkdir(output,{recursive:true});
 await build({
  entryPoints:[path.join(root,'src/voxel-collision-worker.ts')],outfile:path.join(output,'worker.js'),
  bundle:true,format:'esm',platform:'browser',target:'es2022',minify:true,legalComments:'none',logLevel:'warning',
  // splat-transform keeps Node-only branches behind runtime checks.
  external:['node:*'],
  plugins:[{name:'wasm-url',setup(builder){
   // Vite gives the worker a URL for `webp.wasm?url`; here the file is copied beside worker.js.
   builder.onResolve({filter:/\.wasm\?url$/},args=>({path:args.path,namespace:'wasm-url'}));
   builder.onLoad({filter:/.*/,namespace:'wasm-url'},()=>({contents:"export default new URL('./webp.wasm',import.meta.url).href;",loader:'js'}));
  }}]
 });
 await fs.copyFile(path.join(root,'node_modules/@playcanvas/splat-transform/lib/webp.wasm'),path.join(output,'webp.wasm'));
 await fs.writeFile(path.join(output,'lab.js'),LAB);
 await fs.writeFile(path.join(output,'index.html'),PAGE);
 return output;
}

const PAGE=`<!doctype html><html lang="en"><meta charset="utf-8"><title>Voxel collision lab</title><link rel="icon" href="data:,">
<style>body{font:15px/1.5 system-ui;max-width:760px;margin:40px auto;padding:0 20px}pre{background:#f2f4f6;padding:12px;overflow:auto}</style>
<h1>Voxel collision lab</h1>
<p>Runs the Studio's collision generator in this browser. Open the console and call:</p>
<pre>const result = await voxelLab.run({url, transform, authoring, seed, capsule})
voxelLab.progress
voxelLab.download(result)</pre>
<p id="gpu"></p><pre id="status">Idle.</pre>
<script type="module" src="./lab.js"></script></html>
`;

const LAB=`// Main-thread side of the lab: starts the worker, keeps the latest progress and hands back the files.
const status=document.getElementById('status'),show=text=>{if(status)status.textContent=text;};
let worker;
function start(message){
 lab.cancel();lab.progress=null;lab.log=[];
 const started=performance.now(),current=worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});
 return new Promise((resolve,reject)=>{
  current.onmessage=({data})=>{
   if(data.type==='progress'){
    lab.progress=data;
    // One log line per phase with the time it began, for reading stage timings afterwards.
    if(lab.log.at(-1)?.phase!==data.phase)lab.log.push({phase:data.phase,seconds:+((performance.now()-started)/1000).toFixed(2)});
    show(data.phase+(data.total?' '+data.completed+' / '+data.total:''));return;
   }
   current.terminate();if(worker===current)worker=undefined;
   if(data.type==='error'){show('Failed: '+data.message);reject(new Error(data.message));}
   else{show('Done in '+((performance.now()-started)/1000).toFixed(1)+' s\\n'+JSON.stringify(data.stats||data.bounds,null,1));resolve(data);}
  };
  current.onerror=event=>{current.terminate();if(worker===current)worker=undefined;show('Failed: '+event.message);reject(new Error(event.message||'The worker failed to start.'));};
  current.postMessage(message);
 });
}
const identity=()=>({position:[0,0,0],rotation:[0,0,0],scale:1});
const request=options=>({url:new URL(options.url,location.href).href,transform:options.transform||identity(),authoring:options.authoring||{}});
const lab={
 progress:null,log:[],
 async run(options){
  const data=await start({type:'generate',request:{...request(options),seed:options.seed||null,capsule:options.capsule||{height:1.7,radius:.2}}});
  return {stats:data.stats,files:data.files};
 },
 /** Suggests the box for {scope:'entire'} authoring, in scene-local coordinates. */
 async estimate(options){return (await start({type:'estimate',request:request(options)})).bounds;},
 cancel(){worker?.terminate();worker=undefined;},
 download(result){
  for(const [name,bytes] of [['scene.voxel.json',result.files.json],['scene.voxel.bin',result.files.bin]]){
   const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([bytes]));link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),10000);
  }
 }
};
window.voxelLab=lab;
const gpu=document.getElementById('gpu');
if(gpu)gpu.textContent=navigator.gpu?'WebGPU is available in this browser.':'This browser has no WebGPU; the generator cannot run here.';
`;

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const output=await buildVoxelLab(path.resolve(process.argv[2]||'test-output/voxel-lab'));
 console.log('Voxel collision lab written to '+output);
}
