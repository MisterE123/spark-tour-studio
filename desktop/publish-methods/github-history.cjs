'use strict';
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {githubRepository,signedIn}=require('../github.cjs');
const {parseIdentity,marker}=require('../site-version.cjs');
const {readRecord,readFolders,findFolder,writePlace}=require('../publish-record.cjs');
const {siteManifest}=require('../site-publish.cjs');
const {checkFolder}=require('../publish-folder.cjs');
const {auditUpload}=require('../git-network.cjs');
const {pushCommit}=require('../git-batches.cjs');

const hash=/^[a-f0-9]{40,64}$/;
const refBranch=/^[A-Za-z0-9][A-Za-z0-9_./-]{0,99}$/;
const empty=()=>({kept:false});
const stop=(code,message)=>Object.assign(Error(message),{publishCode:code});
const readError='Studio could not find that published version.';

function githubHistory({git,client,network,run,userData,now=()=>new Date(),revision=randomUUID}){
 async function destination(place,signal,write=false){
  if(!git||!network)throw stop('git-missing','Install Git before opening earlier versions.');
  await signedIn(client,{signal});
  const repository=githubRepository(place?.repository);
  const info=await client.repository(repository,{signal});
  if(write&&!info.canPush)throw stop('no-permission','This GitHub account cannot publish to '+repository+'.');
  const branch=place.branch||'main';
  if(!refBranch.test(branch)||branch.includes('..'))throw stop('service-says','The saved GitHub branch is invalid.');
  return {info,branch,ref:'refs/heads/'+branch,remote:'https://github.com/'+repository+'.git'};
 }
 const execute=(folder,args,opts={})=>run(git.executable,folder,args,opts);
 async function identityAt(folder,id,signal){
  const result=await execute(folder,['show',id+':'+marker],{allowFailure:true,signal});
  if(result.code)return null;
  let value;try{value=JSON.parse(result.output);siteManifest(value);}catch{return null;}
  const identity=parseIdentity(value);
  return identity?.siteId&&identity.revision?{identity,value}:null;
 }
 async function local({place,tour,signal}){
  const root=tour?.root;
  const location=root?(await findFolder({projectRoot:root,place:'github',userData,git,run})).folder:place.destination;
  if(!location)return null;
  if(!root)return null;
  const result=await checkFolder(location,{projectRoot:root,record:place,git,run});
  const branch=(await execute(location,['branch','--show-current'],{signal})).output.trim();
  const remote=(await execute(location,['remote','get-url','origin'],{signal,allowFailure:true})).output.trim();
  if(branch!==(place.branch||'main')||!remote||githubRepository(remote).toLowerCase()!==place.repository.toLowerCase()){
   throw stop('file-in-the-way','The website folder has another branch or remote. Reconnect it before restoring a version.');
  }
  return result;
 }
 async function workspace(dest,localRepo,signal,task){
  const base=await fs.realpath(os.tmpdir()),folder=await fs.mkdtemp(path.join(base,'studio-website-history-'));
  try{
   await execute(folder,['init','--bare'],{signal});
   if(localRepo)await execute(folder,['fetch','--no-tags','--',localRepo,'HEAD:refs/studio/local'],{signal});
   await execute(folder,['remote','add','origin',dest.remote],{signal});
   await network(folder,['fetch','--no-tags','origin',dest.ref+':refs/studio/published'],{signal});
   const head=(await execute(folder,['rev-parse','--verify','refs/studio/published'],{signal})).output.trim();
   if(!hash.test(head))throw stop('service-says',readError);
   return await task(folder,head);
  }finally{
   const resolved=await fs.realpath(folder).catch(()=>null);
   if(resolved&&path.relative(base,path.dirname(resolved))===''&&resolved===folder&&path.basename(resolved).startsWith('studio-website-history-')){
    await fs.rm(resolved,{recursive:true,force:true}).catch(()=>{});
   }
  }
 }
 async function versions({place,signal}={}){
  if(!place?.repository||!place.siteId)return empty();
  const dest=await destination(place,signal);
  const list=async(folder,head)=>{
   const latest=await identityAt(folder,head,signal);
   if(latest?.identity.siteId!==place.siteId)throw stop('file-in-the-way','The latest GitHub version belongs to another tour.');
   const history=(await execute(folder,['log','--topo-order','--full-history','--format=%H%x00%cI%x00%s',head,'--',marker],{signal})).output;
   const result=[],seen=new Set();
   for(const line of history.split(/\r?\n/).filter(Boolean)){
    const [id,date,subject]=line.split('\0');
    if(!hash.test(id))continue;
    const saved=await identityAt(folder,id,signal);
    if(saved?.identity.siteId!==place.siteId||seen.has(saved.identity.revision))continue;
    seen.add(saved.identity.revision);
    result.push({id,publishedAt:saved.identity.publishedAt||date,source:saved.value.source?.kind==='outside-studio'?'outside-studio':saved.value.source?.commit||saved.identity.fingerprint,newest:result.length===0,title:saved.value.source?.kind==='outside-studio'?subject:saved.identity.title||subject});
   }
   // Issue #48: GitHub's newest commit left the version file alone (a file added or edited on GitHub): it is a version
   // too, changed outside Studio, and the newest one.
   if(result.length&&result[0].id!==head){
    const [date,subject]=(await execute(folder,['log','-1','--format=%cI%x00%s',head],{signal})).output.trim().split('\0');
    for(const item of result)item.newest=false;
    result.unshift({id:head,publishedAt:date,source:'outside-studio',newest:true,title:subject||''});
   }
   return result;
  };
  // Prefer the existing object database when it already contains the newest version.
  const known=userData?(await readFolders(userData))[place.siteId]?.folder:undefined;
  let nearby;
  for(const candidate of new Set([known,place.destination].filter(Boolean))){
   try{
    const state=await fs.lstat(path.join(candidate,'.git'));
    if(!state.isDirectory()||state.isSymbolicLink())continue;
    const localTip=(await execute(candidate,['rev-parse','--verify','HEAD'],{signal})).output.trim();
    if((await identityAt(candidate,localTip,signal))?.identity.siteId!==place.siteId)continue;
    nearby=candidate;break;
   }catch{signal?.throwIfAborted();}
  }
  if(nearby){
   const head=(await network(null,['ls-remote','--heads',dest.remote,dest.ref],{signal})).output.trim().split(/\s/)[0];
   if(!hash.test(head))throw stop('place-gone','The published GitHub branch is no longer available.');
   if(!(await execute(nearby,['cat-file','-e',head+'^{commit}'],{allowFailure:true,signal})).code)return list(nearby,head);
  }
  return workspace(dest,nearby,signal,list);
 }
 async function rollback({place,id,tour,progress=()=>{},signal}={}){
  if(typeof id!=='string'||!hash.test(id)||!tour?.root||!place?.siteId)throw stop('service-says',readError);
  const root=await fs.realpath(tour.root),saved=await readRecord(root);
  if(saved.places.github?.siteId!==place.siteId||saved.places.github?.repository!==place.repository||saved.places.github?.branch!==place.branch){
   throw stop('folder-moved-during','The publication changed. Open Earlier versions again.');
  }
  const dest=await destination(place,signal,true);
  const current=await local({place,tour,signal});
  if(!current)throw stop('folder-not-usable','Reconnect the website folder before putting a version back.');
  const status=async()=> (await execute(current.folder,['status','--porcelain','-uno'],{signal})).output.trim();
  if(await status())throw stop('folder-changed','The website folder has local edits. Keep those changes before restoring a version.');
  progress('Checking saved GitHub versions.');
  return workspace(dest,current.folder,signal,async(folder,head)=>{
   const source=await identityAt(folder,id,signal), latest=await identityAt(folder,head,signal);
   if(!source||source.identity.siteId!==place.siteId||latest?.identity.siteId!==place.siteId
      ||(await execute(folder,['merge-base','--is-ancestor',id,head],{signal,allowFailure:true})).code)throw stop('file-in-the-way',readError);
   if((await execute(folder,['merge-base','--is-ancestor',current.revision,head],{signal,allowFailure:true})).code)throw stop('folder-changed','This folder has an unpublished version. Publish or save it before restoring a version.');
   if(head===id)return {state:'earlier-published',commit:head,folder:current.folder,unchanged:true};
   const publication={...source.value,revision:revision(),publishedAt:now().toISOString()};
   await execute(folder,['read-tree',id],{signal});
   const blob=(await execute(folder,['hash-object','-w','--stdin'],{signal,input:Buffer.from(JSON.stringify(publication,null,2)+'\n')})).output.trim();
   await execute(folder,['update-index','--add','--cacheinfo','100644,'+blob+','+marker],{signal});
   const tree=(await execute(folder,['write-tree'],{signal})).output.trim();
   const commit=(await execute(folder,['-c','user.name=3DGS Perspectives Studio','-c','user.email=publisher@3dgs-perspectives.invalid','commit-tree',tree,'-p',head,'-m','Restore earlier published version '+id.slice(0,10)],{signal})).output.trim();
   if((await execute(current.folder,['rev-parse','--verify','HEAD'],{signal})).output.trim()!==current.revision||await status()){
    throw stop('folder-changed','The website folder changed while Studio checked the version. Nothing was published.');
   }
   const audit=await auditUpload({git,root:folder,base:head,revision:commit,run,progress,allowBatches:true});
   await pushCommit({git,root:folder,remote:'origin',reference:dest.ref,revision:commit,audit,net:network,run,progress,signal});
   const confirmed=(await network(folder,['ls-remote','--heads','origin',dest.ref])).output.trim().split(/\s/)[0];
   if(confirmed!==commit)throw stop('upload-interrupted','GitHub did not confirm the restored version.');
   // GitHub has already committed the change. A late local change must not
   // reset the local working copy or hide that the publish succeeded.
   let warning='';
   try{
    if(await status()||(await execute(current.folder,['rev-parse','--verify','HEAD'])).output.trim()!==current.revision)throw Error('Website folder changed.');
    await execute(current.folder,['fetch','--no-tags','--',folder,commit]);
    await execute(current.folder,['merge','--ff-only','FETCH_HEAD']);
   }catch{warning='The version was restored on GitHub. Reconnect to update the website folder on this computer.';}
   const webStatus=place.webPage?'queued':'uploaded';
   // Published at: when GitHub took the restored version, not when Studio began restoring it.
   // Issue #48: the project's own last publish stays what it was (its fingerprint and time); GitHub's newest commit is
   // the put-back one, recorded as `live` with the restored version's own time, as Cloudflare does. Status then says
   // "an earlier version is on GitHub" until the next publish. Putting back the project's own version is no put back.
   const own=!!place.last?.fingerprint&&source.identity.fingerprint===place.last.fingerprint;
   const {live:_live,liveAt:_liveAt,...rest}=place;
   await writePlace(root,'github',{...rest,...(own?{}:{live:commit,liveAt:source.identity.publishedAt||source.value?.publishedAt||''}),last:{...place.last,commit,revision:publication.revision,status:webStatus,url:place.webAddress||dest.info.url}});
   return {state:'earlier-published',commit,folder:current.folder,unchanged:false,warning};
  });
 }
 return {versions,rollback};
}
module.exports={githubHistory};
