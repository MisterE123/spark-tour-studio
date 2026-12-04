'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const {sourcePath,radMeta,radCompanion}=require('./export.cjs');
const {sogFiles,sogKind}=require('./sogs.cjs');
const {localReference}=require('./asset-paths.cjs');

function validAddress(value){
 let parsed;
 try{parsed=new URL(value);}catch{throw Error('The address must start with https://');}
 if(parsed.protocol!=='https:'||parsed.username||parsed.password)throw Error('The address must start with https:// and must not contain sign-in details.');
 return parsed;
}
function localSource(value){
 try{return !!value&&!/^[a-z][a-z0-9+.-]*:/i.test(value)&&!!localReference(value).path;}catch{return false;}
}
async function probeFile(address,signal){
 const request=async(method,headers)=>{
  const response=await fetch(address,{method,headers,signal,redirect:'manual',credentials:'omit'});
  const type=response.headers.get('content-type')||'';
  if(response.body)await response.body.cancel().catch(()=>{});
  return {status:response.status,ok:response.ok&&!/^text\/html\b/i.test(type)};
 };
 try{
  const head=await request('HEAD');
  if(head.ok)return true;
  if(head.status===405||head.status===501)return (await request('GET',{Range:'bytes=0-0'})).ok;
 }catch{}
 return false;
}

async function checkSceneFiles({projectRoot,project,hosting,sources={},timeoutMs=12000,probe=probeFile}){
 const {splatReference,collisionReference}=await import('../shared/project.mjs');
 const files=new Map(),unreadable=new Set();
 const stat=async file=>{try{return (await fs.stat(file)).size;}catch{return 0;}};
 const add=(address,bytes)=>{
  const url=validAddress(address);
  const name=url.pathname.split('/').filter(Boolean).at(-1)||url.hostname;
  let display=name;try{display=decodeURIComponent(name);}catch{}
  if(!files.has(url.href)||files.get(url.href).bytes<bytes)files.set(url.href,{display,bytes});
 };
 async function addGroup(original,address,kind){
  if(!address||!/^https?:/i.test(address))return;
  validAddress(address);
  const source=localSource(original)?sourcePath(original,projectRoot,sources):null;
  add(address,source?await stat(source):0);
  if(!source)return;
  const addRelated=(ref,bytes)=>add(new URL(localReference(ref).reference,address).href,bytes);
  try{
   if(kind==='collision'&&/\.voxel\.json$/i.test(source)){
    const pair=await require('./voxel-collision.cjs').validateLocalVoxel(source);
    addRelated(pair.binName,await stat(pair.binPath));
   }else if(kind==='collision'&&/\.collision\.json$/i.test(source)){
    const collision=require('./paged-collision.cjs'),manifest=await collision.validateLocalManifest(source);
    for(const entry of collision.entries(manifest)){const ref=collision.relativeAsset(entry.url);addRelated(ref,await stat(path.join(path.dirname(source),ref)));}
   }else if(kind==='splat'&&sogKind(source)){
    const graph=await sogFiles(source);
    for(const file of graph.files)if(file.path)addRelated(file.path,await stat(file.source));
   }else if(kind==='splat'&&/\.rad$/i.test(source)){
    const meta=await radMeta(source);
    for(const chunk of meta.chunks)if(chunk.filename){const file=await radCompanion(source,chunk.filename);addRelated(file.reference,await stat(file.source));}
   }
  }catch{unreadable.add(path.basename(localReference(original).path)+' (could not read local file list)');}
 }
 for(const scene of project.scenes){
  const override=hosting.sceneUrls?.[scene.id];
  if(override||hosting.assetBaseUrl&&hosting.assetBaseUrl!=='./')await addGroup(scene.source,splatReference(override||scene.source,hosting,!!override),'splat');
  if(scene.background?.type==='splat'&&hosting.assetBaseUrl&&hosting.assetBaseUrl!=='./')await addGroup(scene.background.source,splatReference(scene.background.source,hosting),'splat');
  if(hosting.collisionBaseUrl&&hosting.collisionBaseUrl!=='./')await addGroup(scene.collider,collisionReference(scene.collider,hosting),'collision');
 }
 const queue=[...files],out=new Array(queue.length),signal=AbortSignal.timeout(timeoutMs);
 let index=0;
 await Promise.all(Array.from({length:Math.min(6,queue.length)},async()=>{
  while(index<queue.length){
   const slot=index++,[url]=queue[slot];
   if(!signal.aborted)try{out[slot]=await probe(url,signal);}catch{out[slot]=false;}
  }
 }));
 const found=[],missing=[...unreadable];
 let bytesSaved=0;
 for(let i=0;i<queue.length;i++){const item=queue[i][1];if(out[i]){found.push(item.display);bytesSaved+=item.bytes;}else missing.push(item.display);}
 return {found,missing,bytesSaved};
}
module.exports={checkSceneFiles,validAddress};
