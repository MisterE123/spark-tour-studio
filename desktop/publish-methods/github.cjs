'use strict';
const path = require('node:path');
const { githubRepository, redact } = require('../github.cjs');
const { networkRunner } = require('../git-network.cjs');
const { siteManifest } = require('../site-publish.cjs');
const { chooseWebsiteFolder } = require('../publish-folders.cjs');
const record = require('../publish-record.cjs');

const describe = () => ({ id:'github', name:'GitHub', needs:['github-account','git'], fileLimit:104857600, link:'repository',
  setup:['name','private','folder'], options:['includeHosted'] });
const problem = (code, error, details={}) => ({ code, ...details, ...(error?{technical:redact(error.message || error)}:{}) });
const blocked = (code,message) => Object.assign(Error(message),{publishCode:code});

function githubMethod({ git, gh, client, publisher, documents, userData, run, network = git && networkRunner(git,{gh,run}) }) {
 const refs = async (repository, signal) => (await network(null,['ls-remote','--heads','https://github.com/'+repository+'.git'],{signal})).output.trim()
  .split(/\r?\n/).filter(Boolean).map(line=>line.split(/\s+/));
 async function checkSetup({setup={},place={},fingerprint,signal}={}) {
  if(!git)throw blocked('git-missing','Install Git 2.30 or newer.');
  if(!client)throw blocked('no-github-support','This build cannot sign in to GitHub.');
  signal?.throwIfAborted();
  const auth=await client.authState({signal});
  if(!auth.authenticated)throw blocked('no-permission','Sign in to GitHub before publishing.');
  const name=String(setup.name||place.repository||'').trim();
  const repository=githubRepository(name.includes('/')?name:auth.login+'/'+name);
  const same=place.repository?.toLowerCase()===repository.toLowerCase(),branch=same?place.branch||'main':'main';
  let info;
  try{info=await client.repository(repository,{signal});}
  catch(error){
   if(error.status===404){
    if(same)throw blocked('place-gone','GitHub cannot find '+repository+'.');
    return { repository,branch,availability:'free',private:setup.private!==false };
   }
   throw error;
  }
  if(!info.canPush)throw blocked('no-permission','This GitHub account cannot publish to '+repository+'.');
  const heads=await refs(info.name,signal);
  if(!heads.length)return {repository:info.name,branch,availability:'empty',private:info.private,url:info.url};
  const head=heads.find(([,ref])=>ref==='refs/heads/'+branch)?.[0];
  if(!head)throw blocked('file-in-the-way','The existing GitHub repository contains a different website or project.');
  let marker;
  try{
   const data=await client.api('repos/'+info.name+'/contents/config/site-publication.json?ref='+encodeURIComponent(head),{signal});
   marker=JSON.parse(Buffer.from(data.content,'base64').toString('utf8'));
   siteManifest(marker);
  }catch(error){
   if(signal?.aborted)throw signal.reason;
   throw blocked('file-in-the-way','GitHub repository '+info.name+' already contains a different website or project.');
  }
  if(!(same&&(place.siteId?place.siteId===marker.siteId:place.last?.commit===head))&&(!fingerprint||fingerprint!==marker.source?.fingerprint))throw blocked('file-in-the-way','GitHub repository '+info.name+' already contains a different tour.');
  return {repository:info.name,branch,availability:'this-tour',siteId:marker.siteId,private:info.private,url:info.url,head};
 }
 async function status({place,signal}){
  if(!client)return {signedIn:false};
  const auth=await client.authState({signal});if(!auth.authenticated)return {signedIn:false};
  if(!place?.repository)return {signedIn:true,account:auth.login};
  const info=await client.repository(place.repository,{signal});
  let commit;try{const branch=await client.api('repos/'+info.name+'/branches/'+encodeURIComponent(place.branch||'main'),{signal});commit=branch?.commit?.sha;}catch(error){if(error.status!==404)throw error;}
  return {signedIn:true,account:auth.login,private:info.private,commit};
 }
 async function preflight(tour, { setup, place, signal }={}) {
  const {collectTourFiles,fingerprint}=require('../tour-files.cjs');
  const options={projectRoot:tour.root,...tour,resolveHosting:true,signal};
  const problems=[];
  const assets=await collectTourFiles(options).catch(error=>{signal?.throwIfAborted();problems.push(problem('files-missing',error));return null;});
  const target=assets?await fingerprint({...options,inventory:assets}).catch(()=>{signal?.throwIfAborted();return null;}):null;
  if(assets){
   if(assets.missing.length)problems.push(problem('files-missing',null,{files:assets.missing}));
   const large=assets.files.filter(file=>file.bytes>104857600).map(({path:asset,bytes})=>{
    const scene=tour.project.scenes.find(scene=>typeof scene.source==='string' && (scene.source===asset||path.posix.dirname(scene.source)!=='.'&&asset.startsWith(path.posix.dirname(scene.source)+'/')));
    return {path:asset,bytes,scene:scene?.title||scene?.name||''};
   });
   if(large.length)problems.push(problem('file-too-large',null,{files:large}));
  }
  const config=await checkSetup({setup,place,signal,fingerprint:target?.fingerprint}).catch(error=>{
   if(signal?.aborted)throw signal.reason;
   problems.push(problem(error.publishCode||'service-says',error));return null;
  });
  return {problems,config};
 }
 async function build(tour, {setup={},place={},config,progress,signal}){
  signal?.throwIfAborted();
  let found;
  const same=place.repository?.toLowerCase()===config.repository.toLowerCase();
  if(same&&!setup.folder)found=await record.findFolder({projectRoot:tour.root,place:'github',userData,git,run}).catch(()=>null);
  const destination=found?.folder||await chooseWebsiteFolder({root:tour.root,title:tour.project.title,folder:setup.folder,siteId:config.siteId||same&&place.siteId,documents});
  if(config.availability==='free'){
   signal?.throwIfAborted();
   const [owner,name]=config.repository.split('/');
   const fresh=await client.createRepository({owner,name,visibility:config.private?'private':'public'});
   if(!fresh.canPush)throw blocked('no-permission','The account cannot publish to '+fresh.name+'.');
   config={...config,repository:fresh.name,url:fresh.url,private:fresh.private};
  }
  signal?.throwIfAborted();
  const review=await publisher.prepare({...tour,mode:'local',destination,repository:config.repository,branch:config.branch,pushToGithub:true,incremental:true,portable:setup.includeHosted??(same&&place.includeHosted),progress,signal});
  return {review,config,destination};
 }
 async function upload(site,{tour,signal,progress,onFinal}){
  try{return await publisher.publish(site.review.id,{root:tour.root,progress,signal,onFinal});}
  finally{await publisher.discard(site.review.id);}
 }
 async function verify(site,result){
  const ref='refs/heads/'+site.config.branch,head=(await refs(site.config.repository)).find(([,name])=>name===ref)?.[0];
  if(head!==result.commit)throw blocked('upload-interrupted','GitHub did not confirm the new version.');
  return {head,address:site.config.url||'https://github.com/'+site.config.repository};
 }
 return {describe,checkSetup,status,preflight,build,upload,verify,discard:site=>publisher.discard(site.review.id),
  versions:undefined,rollback:undefined,attach:undefined};
}

module.exports={githubMethod,describe,problem};
