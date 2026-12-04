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
 // One group per scene file, background or collision file: the file at the address and its companions.
 // A group is found only when every one of its files is there; only then is it left out of a publish.
 const files=new Map(),groups=[];
 const stat=async file=>{try{return (await fs.stat(file)).size;}catch{return 0;}};
 const add=(group,address,bytes)=>{
  const url=validAddress(address);
  const name=url.pathname.split('/').filter(Boolean).at(-1)||url.hostname;
  let display=name;try{display=decodeURIComponent(name);}catch{}
  if(!files.has(url.href)||files.get(url.href).bytes<bytes)files.set(url.href,{display,bytes});
  group.urls.add(url.href);
 };
 async function addGroup(key,original,address,kind){
  if(!address||!/^https?:/i.test(address))return;
  validAddress(address);
  const group={key,address,urls:new Set(),unreadable:''};groups.push(group);
  const source=localSource(original)?sourcePath(original,projectRoot,sources):null;
  add(group,address,source?await stat(source):0);
  if(!source)return;
  const addRelated=(ref,bytes)=>add(group,new URL(localReference(ref).reference,address).href,bytes);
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
  }catch{group.unreadable=path.basename(localReference(original).path)+' (could not read local file list)';}
 }
 const based=hosting.assetBaseUrl&&hosting.assetBaseUrl!=='./';
 for(const scene of project.scenes){
  const override=hosting.sceneUrls?.[scene.id];
  if(override||based)await addGroup('scene:'+scene.id,scene.source,splatReference(override||scene.source,hosting,!!override),'splat');
  if(scene.background?.type==='splat'&&based)await addGroup('background:'+scene.id,scene.background.source,splatReference(scene.background.source,hosting),'splat');
  if(hosting.collisionBaseUrl&&hosting.collisionBaseUrl!=='./')await addGroup('collision:'+scene.id,scene.collider,collisionReference(scene.collider,hosting),'collision');
 }
 const queue=[...files],out=new Array(queue.length),signal=AbortSignal.timeout(timeoutMs);
 let index=0;
 await Promise.all(Array.from({length:Math.min(6,queue.length)},async()=>{
  while(index<queue.length){
   const slot=index++,[url]=queue[slot];
   if(!signal.aborted)try{out[slot]=await probe(url,signal);}catch{out[slot]=false;}
  }
 }));
 const there=new Set(queue.filter((_,i)=>out[i]).map(([url])=>url));
 const found=[],missing=groups.map(group=>group.unreadable).filter(Boolean);
 for(const [url,item] of queue)(there.has(url)?found:missing).push(item.display);
 const result=groups.map(group=>({key:group.key,address:group.address,found:!group.unreadable&&[...group.urls].every(url=>there.has(url))}));
 // What is really saved: the files of the groups that will be left out.
 const saved=new Set(groups.filter((group,i)=>result[i].found).flatMap(group=>[...group.urls]));
 let bytesSaved=0;for(const url of saved)bytesSaved+=files.get(url).bytes;
 const scenes=result.filter(group=>group.key.startsWith('scene:')&&localSource(project.scenes.find(s=>'scene:'+s.id===group.key)?.source));
 return {found,missing,bytesSaved,scenes:{found:scenes.filter(group=>group.found).length,total:scenes.length},groups:result};
}

// ---- What a publish leaves out (the owner's decision: a scene set as hosted, and found there, is not sent) ----
// The private publishing record keeps the groups Studio found at their address (`sceneFiles`, publish-record.cjs).
// A check that found a group adds it; a check that did not find it at that same address removes it.
async function rememberChecks(projectRoot,project,groups){
 const record=require('./publish-record.cjs');
 const saved=await record.readRecord(projectRoot);
 const ids=new Set(project.scenes.map(scene=>scene.id));
 const pair=entry=>entry.key+' '+entry.address;
 const kept=new Map(saved.sceneFiles.filter(entry=>ids.has(entry.key.slice(entry.key.indexOf(':')+1))).map(entry=>[pair(entry),entry]));
 for(const group of groups){let address;try{address=new URL(group.address).href;}catch{continue;}const entry={key:group.key,address};if(group.found)kept.set(pair(entry),entry);else kept.delete(pair(entry));}
 await record.writeRecord(projectRoot,{...saved,sceneFiles:[...kept.values()]});
}

// The hosting a publish uses: everything set as hosted and found there stays at its address; everything else
// is pointed back at the project's own files, which are then published as usual. Never throws on a bad address:
// a reference that cannot be resolved is left for the exporter to report as today.
// `found(key,address)` says whether a check found that group there. The summary counts scenes only.
async function publishedHosting({project,hosting,found=()=>false}){
 const {splatReference,collisionReference}=await import('../shared/project.mjs');
 const remote=value=>/^https?:\/\//i.test(value||'');
 const resolve=(fn,...args)=>{try{return fn(...args);}catch{return '';}};
 const out={...hosting,sceneUrls:{...(hosting.sceneUrls||{})}};
 let changed=false;
 const scenes=[],based=[];
 for(const scene of project.scenes){
  const override=hosting.sceneUrls?.[scene.id];
  if(localSource(scene.source)){
   const address=resolve(splatReference,override||scene.source,hosting,!!override);
   if(remote(address)){
    const group={kind:'scene',scene,address,found:found('scene:'+scene.id,address)};
    scenes.push(group);
    if(!override)based.push(group);
    else if(!group.found){out.sceneUrls[scene.id]=localReference(scene.source).reference;changed=true;}
   }
  }
  if(scene.background?.type==='splat'&&localSource(scene.background.source)&&remote(hosting.assetBaseUrl)){
   const address=resolve(splatReference,scene.background.source,hosting);
   if(remote(address))based.push({kind:'background',address,found:found('background:'+scene.id,address)});
  }
 }
 // One address serves every scene without its own: when any of them is not there, the tour's own files are
 // used for the address, and the scenes found there keep it one by one. A background has no address of its own.
 if(based.some(group=>!group.found)){
  out.assetBaseUrl='./';changed=true;
  for(const group of based)if(group.kind==='scene'&&group.found)out.sceneUrls[group.scene.id]=group.address;
 }
 if(remote(hosting.collisionBaseUrl)){
  const colliders=project.scenes.filter(scene=>localSource(scene.collider)).map(scene=>({key:'collision:'+scene.id,address:resolve(collisionReference,scene.collider,hosting)})).filter(group=>remote(group.address));
  if(colliders.some(group=>!found(group.key,group.address))){delete out.collisionBaseUrl;changed=true;}
 }
 const fromAddress=scenes.filter(group=>group.found).length,used=changed?out:hosting;
 // Files the published tour loads from the internet: those left out here and scenes added by their address.
 const hostedFiles=new Set(project.scenes.flatMap(scene=>[resolve(splatReference,used.sceneUrls?.[scene.id]||scene.source,used,!!used.sceneUrls?.[scene.id]),scene.background?.type==='splat'?resolve(splatReference,scene.background.source,used):'',resolve(collisionReference,scene.collider,used)]).filter(remote)).size;
 return {hosting:used,sceneFiles:{total:scenes.length,fromAddress,notFound:scenes.length-fromAddress,hostedFiles}};
}
// The same from the project's record: what publishing, its size and its status use.
async function forPublishing({root,project,hosting}){
 const record=require('./publish-record.cjs');
 const saved=await record.readRecord(root);
 const pairs=new Set(saved.sceneFiles.map(entry=>entry.key+' '+entry.address));
 const href=address=>{try{return new URL(address).href;}catch{return '';}};
 return publishedHosting({project,hosting,found:(key,address)=>pairs.has(key+' '+href(address))});
}
module.exports={checkSceneFiles,rememberChecks,publishedHosting,forPublishing,validAddress};
