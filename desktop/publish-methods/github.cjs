'use strict';
const path = require('node:path');
const { githubRepository, redact, signedIn, unreachable } = require('../github.cjs');
const { networkRunner } = require('../git-network.cjs');
const { siteManifest } = require('../site-publish.cjs');
const { chooseWebsiteFolder } = require('../publish-folders.cjs');
const record = require('../publish-record.cjs');
const tourFiles = require('../tour-files.cjs');
const siteVersion = require('../site-version.cjs');

const G16='The files stay private, but the web page is open to anyone with the link. GitHub offers a web page from private files on some plans only; Studio asks GitHub when you publish.';
const PAGES_LIMIT=1000000000;
const describe = () => ({ id:'github', name:'GitHub', needs:['github-account','git'], fileLimit:104857600, link:'repository',
  setup:['name','private','folder'], options:['includeHosted','webPage'] });
// Technical details: the error's own diagnosis when it has one (a destination's stage, attempts, last answer), else its message.
const problem = (code, error, details={}) => ({ code, ...details, ...(error?{technical:redact(error.technical || error.message || error)}:{}) });
const blocked = (code,message,details={}) => Object.assign(Error(message),{publishCode:code,...details});
const webPageAddress = repository => { const [owner,name]=String(repository).split('/'); return 'https://'+owner+'.github.io/'+name+'/'; };
const isHomePage = repository => { const [owner,name]=String(repository).split('/'); return name && owner && name.toLowerCase()===owner.toLowerCase()+'.github.io'; };
const formatSize = bytes => { const n=Number(bytes)||0; if(n>=1000000000){const g=n/1000000000; return (Number.isInteger(g)?String(g):g.toFixed(1).replace(/\.0$/,''))+' GB';} if(n>=1000000)return Math.round(n/1000000)+' MB'; return n+' bytes'; };
const pagesOffReason = (kind, place, size) => kind==='over-limit'?'Not available for this tour: GitHub serves web pages up to 1 GB, and this tour is '+formatSize(size)+'.':kind==='no-permission'?'Not available: this GitHub account may not change the web page of '+place+'.':kind==='other-site'?'Not available: '+place+' already serves a different website.':kind==='home'?'That name is your GitHub account\'s own page. Choose another name.':'';
const repoLink = address => ({kind:'repository',address,button:'copy-address'});
const webLink = address => ({kind:'web',address,button:'copy-link'});

function delay(ms,signal){return new Promise((ok,fail)=>{const t=setTimeout(ok,ms);signal?.addEventListener('abort',()=>{clearTimeout(t);fail(signal.reason||Error('aborted'));},{once:true});if(signal?.aborted){clearTimeout(t);fail(signal.reason||Error('aborted'));}});}

function attachRepository(address){
 const value=String(address||'').trim();
 if(/^https:\/\/[^/]+\.github\.io\//i.test(value)){
  const url=new URL(value), slug=url.pathname.replace(/^\/|\/$/g,'');
  if(url.username||url.password||url.port||url.search||url.hash||!slug||slug.includes('/'))throw Error('Use the GitHub Pages address of the tour, without a path inside it.');
  return githubRepository(url.hostname.slice(0,-10)+'/'+slug);
 }
 return githubRepository(value);
}

function readAttachPlan({git,client,refs}){
 return async function inspectAttach({address,place={},signal}){
  if(!git)throw blocked('git-missing','Install Git before reconnecting a website.');
  const auth=await signedIn(client,{signal});
  const repository=attachRepository(address||place.repository);
  const cannot=name=>blocked('no-permission',auth.login+' cannot open or publish to '+name+' on GitHub.',{values:{account:auth.login,place:name}});
  let info;
  try{info=await client.repository(repository,{signal});}
  catch(error){if([403,404].includes(error.status))throw cannot(repository);throw error;}
  if(!info.canPush)throw cannot(info.name);
  const pages=await client.pages(info.name), heads=await refs(info.name,signal);
  // Issue #45: what is there, said as it is, never as "sign in": nothing yet, something else, or a tour from an earlier Studio.
  if(!heads.length)throw blocked('nothing-published','Nothing is published at '+info.name+' yet.',{values:{place:info.name}});
  let earlier=false;
  const sameRepo=place.repository?.toLowerCase()===info.name.toLowerCase();
  const branches=[sameRepo?place.branch:undefined,pages?.source?.branch,info.defaultBranch,'main','gh-pages'].filter(Boolean);
  let selected;
  for(const branch of new Set(branches)){
   if(!/^[A-Za-z0-9][A-Za-z0-9_./-]*$/.test(branch)||branch.includes('..'))continue;
   const sha=heads.find(([,ref])=>ref==='refs/heads/'+branch)?.[0];
   if(!/^[a-f0-9]{40,64}$/i.test(sha||''))continue;
   const read=async name=>{
    try{
     const file=await client.api('repos/'+info.name+'/contents/'+name+'?ref='+encodeURIComponent(sha),{signal});
     if(file?.encoding!=='base64'||typeof file.content!=='string')return null;
     return JSON.parse(Buffer.from(file.content,'base64').toString('utf8'));
    }catch(error){if(error.status===404||error instanceof SyntaxError)return null;throw error;}
   };
   const marker=await read('config/site-publication.json');
   if(!marker)continue;
   // A version file Studio wrote, but without what this Studio needs to connect (an identity, files it accepts):
   // published by an earlier version. Old tours are not converted; publishing again from the project makes a new one.
   if(marker.format!=='spark-tour-site'){continue;}
   try{siteManifest(marker);}catch{earlier=true;continue;}
   if(!/^[a-z0-9][a-z0-9_-]{7,79}$/i.test(marker.siteId||'')){earlier=true;continue;}
   const manifest=await read('config/tour.json');
   const metadata=await client.api('repos/'+info.name+'/commits/'+sha,{signal});
   selected={branch,revision:sha,marker,title:String(manifest?.title||marker.title||info.name).slice(0,120),publishedAt:metadata?.commit?.committer?.date||''};
   break;
  }
  if(!selected&&earlier)throw blocked('published-by-earlier',info.name+' was published by an earlier version of Studio and cannot be connected. Publish the tour again from its project.',{values:{place:info.name}});
  if(!selected)throw blocked('not-a-tour','GitHub repository '+info.name+' has something else in it, not a Studio published tour.',{values:{place:info.name}});
  const {branch,revision,marker,title,publishedAt}=selected;
  const bytes=Number((await client.api('repos/'+info.name,{signal}))?.size)*1024;
  const sameTour=!!place.siteId&&place.siteId===marker.siteId;
  return {repository:info.name,branch,revision,siteId:marker.siteId,sameTour,hasProjectIdentity:!!place.siteId,
   title,publishedAt,estimateBytes:Number.isSafeInteger(bytes)&&bytes>=0?bytes:null,private:info.private,
   webPage:!!pages,webAddress:pages?.html_url||'',sourceFingerprint:marker.source?.fingerprint||'',publishedRevision:marker.revision||''};
 };
}

function githubMethod({ git, gh, client, publisher, documents, userData, run = require('../git.cjs').runGit, network = git && networkRunner(git,{gh,run}), estimate=tourFiles.estimateWebsite, readVersion=siteVersion.readSiteVersion, transport, pagesWaitMs=180000, pagesPollMs=2000 }) {
 const refs = async (repository, signal) => (await network(null,['ls-remote','--heads','https://github.com/'+repository+'.git'],{signal})).output.trim()
  .split(/\r?\n/).filter(Boolean).map(line=>line.split(/\s+/));
 function wantWebPage(setup={},place={}){return setup.webPage===true||(setup.webPage==null&&place.webPage===true);}
 async function resolveName({setup={},place={},signal}={}){
  if(!git)throw blocked('git-missing','Install Git 2.30 or newer.');
  signal?.throwIfAborted();
  const auth=await signedIn(client,{signal});
  const name=String(setup.name||place.repository||'').trim();
  const repository=githubRepository(name.includes('/')?name:auth.login+'/'+name);
  return {auth,repository,same:place.repository?.toLowerCase()===repository.toLowerCase(),branch:(place.repository?.toLowerCase()===repository.toLowerCase())?place.branch||'main':'main'};
 }
  const inspectAttach=readAttachPlan({git,client,refs});
 // `bring` (issue #47): the published tour also becomes the project at `root` (an empty project, or a new folder for it),
 // which then matches the published version. Without it, only the website folder is connected to this project.
 async function attach({root,address,confirm,bring=false,clearRecovery,progress=()=>{},signal}={}){
  const fs=require('node:fs/promises'),{attachFolder}=require('../publish-folder.cjs');
  const project=await record.readRecord(root),old=project.places.github||{};
  const plan=await inspectAttach({address,place:old,signal});
  if((!plan.sameTour||confirm)&&(confirm?.siteId!==plan.siteId||confirm?.revision!==plan.revision||confirm?.repository!==plan.repository)){
   return {...plan,needsConfirmation:true};
  }
  const gitLocal=(folder,args)=>run(git.executable,folder,args,{signal});
  const remote='https://github.com/'+plan.repository+'.git';
  const result=await attachFolder({projectRoot:root,record:plan,git,run,download:async folder=>{
   progress('Downloading published website history.');
   await network(null,['-c','protocol.file.allow=never','clone','--no-checkout','--no-tags','--single-branch','--branch',plan.branch,'--',remote,folder],{signal,timeout:900000});
   const head=(await gitLocal(folder,['rev-parse','--verify','HEAD'])).output.trim();
   if(head!==plan.revision)throw blocked('attach-changed','The GitHub website changed. Check it again before connecting.');
   const listing=(await gitLocal(folder,['ls-tree','-rz',head])).output.split('\0').filter(Boolean);
   if(listing.some(entry=>!/^100(?:644|755) blob [a-f0-9]+\t/.test(entry)))throw blocked('file-in-the-way','The published website contains a link or submodule that Studio cannot reconnect.');
   await gitLocal(folder,['-c','core.hooksPath='+path.join(folder,'.git','studio-no-hooks'),'reset','--hard',head]);
  }});
  if(result.adopted){
   const origin=githubRepository((await gitLocal(result.folder,['remote','get-url','origin'])).output.trim());
   const branch=(await gitLocal(result.folder,['branch','--show-current'])).output.trim();
   if(origin.toLowerCase()!==plan.repository.toLowerCase()||branch!==plan.branch)throw blocked('file-in-the-way','That folder has another Git remote or branch. Studio did not change it.');
  }
  const publishedFrom=await fs.realpath(root);
  let brought=null;
  if(bring){progress('Opening the published tour as the project.');brought=await require('../publish-recover.cjs').bringTour({root,website:result.folder,clearRecovery});}
  const last={...(plan.sameTour?old.last:null),commit:plan.revision,revision:plan.publishedRevision||'',publishedAt:plan.publishedAt,fingerprint:brought?.fingerprint||plan.sourceFingerprint,...(brought?{builtAt:brought.builtAt}:{}),status:'built',url:plan.webAddress||'https://github.com/'+plan.repository};
  await record.rememberFolder(userData,plan.siteId,result.folder);
  await record.writePlace(root,'github',{siteId:plan.siteId,repository:plan.repository,branch:plan.branch,private:plan.private,webPage:plan.webPage,webAddress:plan.webAddress,destination:result.folder,includeHosted:plan.sameTour&&old.includeHosted,last},{publishedFrom});
  return {...plan,...result,remoteRevision:plan.revision,needsConfirmation:false,...(brought?{projectRoot:publishedFrom,files:brought.files}:{})};
 }

 // The tour's version file at a commit on GitHub, or null when there is none. The contents API leaves out the text of a
 // file over 1 MB (a tour with many files); then it is read as a blob. Any other failure is thrown as it is.
 async function markerAt(name,ref,signal){
  let data;
  try{data=await client.api('repos/'+name+'/contents/config/site-publication.json?ref='+encodeURIComponent(ref),{signal});}
  catch(error){if(error.status===404)return null;throw error;}
  let text=data?.content&&data.encoding!=='none'?Buffer.from(data.content,'base64').toString('utf8'):'';
  if(!text&&data?.sha&&data.size>0){const blob=await client.api('repos/'+name+'/git/blobs/'+data.sha,{signal});text=Buffer.from(blob?.content||'',blob?.encoding==='base64'?'base64':'utf8').toString('utf8');}
  return JSON.parse(text);
 }
 async function checkSetup({setup={},place={},fingerprint,signal}={}) {
  const {repository,same,branch}=await resolveName({setup,place,signal});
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
  if(!heads.length)return {repository:info.name,branch,availability:'empty',private:info.private,url:info.url,canManagePages:info.canManagePages===true};
  const head=heads.find(([,ref])=>ref==='refs/heads/'+branch)?.[0];
  if(!head)throw blocked('file-in-the-way','The existing GitHub repository contains a different website or project.');
  // Issue #48: only what GitHub really has there refuses (no version file, or one that is not a tour's). GitHub not
  // answering, or answering with an error, is that, never "a file is in the way" (a retry used to work).
  let marker=null;
  try{marker=await markerAt(info.name,head,signal);}
  catch(error){if(signal?.aborted)throw signal.reason;if(!(error instanceof SyntaxError))throw error;}
  try{if(!marker)throw Error('no version file');siteManifest(marker);}
  catch{throw blocked('file-in-the-way','GitHub repository '+info.name+' already contains a different website or project.');}
  // Issue #38: the repository holds this tour when its version file names this project's publishing ID, under
  // whatever name the project recorded (a renamed or moved repository too). A project with no ID cannot be this
  // tour, except a version 1 record (no ID yet) of this very repository whose last publish is its newest version.
  // `fingerprint` comes from a publish's own preflight only, never from the setup check.
  // Issue #46: a first publish this project started records the ID and the repository before it makes or sends
  // anything. The repository it reached holds this tour, whatever was edited since.
  const identity=siteVersion.parseIdentity(marker);
  const started=!place.siteId&&!!place.pending?.siteId&&place.pending.repository?.toLowerCase()===info.name.toLowerCase()&&identity?.siteId===place.pending.siteId;
  const ours=place.siteId?identity?.siteId===place.siteId:started||same&&!!place.last?.commit&&place.last.commit===head;
  if(!ours&&(!fingerprint||fingerprint!==marker.source?.fingerprint))throw blocked('file-in-the-way','GitHub repository '+info.name+' already contains a different tour.');
  return {repository:info.name,branch,availability:'this-tour',siteId:marker.siteId,private:info.private,url:info.url,head,canManagePages:info.canManagePages===true,
   ...(identity?.title?{title:identity.title}:{}),...(identity?.publishedAt?{publishedAt:identity.publishedAt}:{})};
 }
 async function available({setup={},place={},tour,signal}={}){
  let sized={bytes:0,overPagesLimit:false};
  if(tour?.root)try{sized=await estimate({projectRoot:tour.root,...tour,signal});}catch{}
  const bytes=sized.bytes||0;
  let repository,branch='main';
  try{
   const resolved=await resolveName({setup,place,signal});
   repository=resolved.repository;branch=resolved.branch;
  }catch(error){
   return {available:false,reason:error.message||String(error),bytes};
  }
  if(isHomePage(repository))return {available:false,reason:pagesOffReason('home',repository,bytes),bytes,repository};
  if(sized.overPagesLimit||bytes>PAGES_LIMIT)return {available:false,reason:pagesOffReason('over-limit',repository,bytes),bytes,repository};
  let info;
  try{info=await client.repository(repository,{signal});}
  catch(error){
   if(error.status===404){
    const hidden=setup.private!==false&&place.private!==false;
    return {available:true,reason:'',note:hidden?G16:'',bytes,repository,address:webPageAddress(repository),private:hidden};
   }
   throw error;
  }
  if(!info.canManagePages)return {available:false,reason:pagesOffReason('no-permission',info.name,bytes),bytes,repository:info.name};
  let site=null;
  try{site=await client.pages(info.name);}catch(error){if(error.status&&error.status!==404)throw error;}
  if(site&&(site.build_type==='workflow'||(site.source?.branch&&site.source.branch!==branch)||(site.source?.path&&site.source.path!=='/')))
   return {available:false,reason:pagesOffReason('other-site',info.name,bytes),bytes,repository:info.name};
  return {available:true,reason:'',note:info.private?G16:'',bytes,repository:info.name,address:webPageAddress(info.name),private:info.private};
 }
 async function status({place,signal}){
  // Signed out is "sign in"; any other sign-in answer (no permission, another server, no answer, a failed check)
  // is its own problem with the tool's message, never shown as signed out (issue #45).
  // The three questions go to GitHub at once (each starts the sign-in tool; one after another they could outlast the check).
  const branchOf=repository=>client.api('repos/'+repository+'/branches/'+encodeURIComponent(place.branch||'main'),{signal});
  // Issue #48: and whether GitHub serves the web page now (it may have been switched outside Studio).
  const [signIn,repo,head,site]=await Promise.allSettled([signedIn(client,{signal}),place?.repository?client.repository(place.repository,{signal}):null,place?.repository?branchOf(place.repository):null,place?.repository&&client.pages?client.pages(place.repository):null]);
  let auth;
  if(signIn.status==='fulfilled')auth=signIn.value;
  else{const error=signIn.reason;if(!error.signIn)throw error;return {signedIn:false,...(error.signIn==='signed-out'?{}:{problem:{code:error.publishCode,values:error.values||{},...(error.technical?{technical:error.technical}:{})}})};}
  if(!place?.repository)return {signedIn:true,account:auth.login};
  let info;
  try{if(repo.status==='rejected')throw repo.reason;info=repo.value;}
  catch(error){
   if(![403,404].includes(error.status))throw error;
   // Signed in, but this account cannot see the tour: another account's tour, or the tour is gone.
   const owner=String(place.repository).split('/')[0].toLowerCase();
   return {signedIn:true,account:auth.login,problem:owner!==String(auth.login).toLowerCase()?{code:'no-permission',values:{account:auth.login,place:place.repository}}:{code:'place-gone',values:{place:place.repository}}};
  }
  // Issue #48: no published version where Studio sent it (the branch was deleted) is its own answer, never "the same".
  let commit,updatedAt,missing=false;try{const branch=head.status==='fulfilled'&&info.name.toLowerCase()===place.repository.toLowerCase()?head.value:await branchOf(info.name);commit=branch?.commit?.sha;updatedAt=branch?.commit?.commit?.committer?.date;}catch(error){if(error.status!==404)throw error;missing=true;}
  const outside=commit&&place.last?.commit&&commit!==place.last.commit?await outsideChange({name:info.name,place,head:commit,signal}).catch(()=>null):null;
  const webPage=site.status==='fulfilled'&&client.pages?{on:!!site.value&&site.value.build_type!=='workflow',address:site.value?.html_url||''}:null;
  return {signedIn:true,account:auth.login,private:info.private,commit,...(missing?{missing:true}:{}),...updatedAt?{updatedAt}:{},...(outside?{outside}:{}),...(webPage?{webPage}:{})};
 }
 // Issue #48: GitHub's newest commit is not the one Studio last published. Published by Studio elsewhere (its version
 // file has a new revision of this tour), or changed outside Studio (the version file is as Studio left it, or gone):
 // then the files changed since Studio's commit, as GitHub lists them.
 async function outsideChange({name,place,head,signal}){
  let marker=null;
  try{marker=await markerAt(name,head,signal);}
  catch(error){if(!(error instanceof SyntaxError))throw error;}
  const identity=marker?siteVersion.parseIdentity(marker):null;
  if(identity?.siteId===place.siteId&&identity.revision&&identity.revision!==place.last.revision)return null;
  let files=[];
  try{const compared=await client.api('repos/'+name+'/compare/'+place.last.commit+'...'+head,{signal});files=(compared?.files||[]).map(file=>String(file.filename||'')).filter(Boolean);}
  catch(error){if(signal?.aborted)throw error;}
  return {files:files.slice(0,20),count:files.length};
 }
 // The Git work tree the automatic website folder would be inside, if any; nothing when a folder is chosen or found.
 async function trackedParent({tour,setup={},place={},config}){
  if(setup.folder||!git)return '';
  if(place.repository&&place.repository.toLowerCase()===config.repository.toLowerCase()){
   const found=await record.findFolder({projectRoot:tour.root,place:'github',userData,git,run}).catch(()=>null);
   if(found?.folder)return '';
  }
  const parent=path.dirname(await require('node:fs/promises').realpath(tour.root));
  const top=await run(git.executable,parent,['rev-parse','--show-toplevel'],{allowFailure:true});
  return !top.code&&top.output.trim()?path.resolve(top.output.trim()):'';
 }
 async function preflight(tour, { setup, place, signal, progress }={}) {
  const options={projectRoot:tour.root,...tour,resolveHosting:true,signal};
  const problems=[];
  const assets=await tourFiles.collectTourFiles({...options,onFile:tourFiles.fileCounter(tour.root,progress,'Checking the tour.')}).catch(error=>{signal?.throwIfAborted();problems.push(problem('files-missing',error));return null;});
  const target=assets?await tourFiles.fingerprint({...options,inventory:assets}).catch(()=>{signal?.throwIfAborted();return null;}):null;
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
   problems.push(problem(error.publishCode||(unreachable(error.message)?'no-answer':'service-says'),error));return null;
  });
  // Issue #47: the website folder goes next to the project. If that place is inside a folder Git already tracks,
  // say so now, before anything is created on GitHub.
  if(config){
   const tracked=await trackedParent({tour,setup,place,config}).catch(()=>'');
   if(tracked)problems.push(problem('website-inside-git',null,{values:{folder:tracked},technical:'Choose a publishing folder outside an existing parent Git repository: '+tracked}));
  }
  if(config&&wantWebPage(setup,place)){
   const pages=await available({setup,place,tour,signal}).catch(error=>{problems.push(problem(error.publishCode||'service-says',error));return null;});
   if(pages&&!pages.available)problems.push(problem('service-says',pages.reason));
   if(config)config.pages=pages;
  }
  return {problems,config};
 }
 async function build(tour, {setup={},place={},config,confirm=[],remoteHead,progress,signal}){
  signal?.throwIfAborted();
  let found;
  const same=place.repository?.toLowerCase()===config.repository.toLowerCase();
  if(same&&!setup.folder)found=await record.findFolder({projectRoot:tour.root,place:'github',userData,git,run}).catch(()=>null);
  // Issue #46: a first publish records the ID and the repository in the project before it makes the repository,
  // writes the website folder or sends anything. Stopped anywhere after that, publishing again finishes it.
  let siteId=config.siteId||same&&place.siteId||'';
  if(!place.siteId){
   const intent=place.pending?.repository?.toLowerCase()===config.repository.toLowerCase()?place.pending:null;
   siteId=config.siteId||intent?.siteId||require('node:crypto').randomUUID();
   if(intent?.siteId!==siteId)await record.recordIntent(tour.root,'github',{siteId,repository:config.repository});
  }
  const destination=found?.folder||await chooseWebsiteFolder({root:tour.root,title:tour.project.title,folder:setup.folder,siteId,documents});
  if(config.availability==='free'){
   signal?.throwIfAborted();
   const [owner,name]=config.repository.split('/');
   const fresh=await client.createRepository({owner,name,visibility:config.private?'private':'public'});
   if(!fresh.canPush)throw blocked('no-permission','The account cannot publish to '+fresh.name+'.');
   config={...config,repository:fresh.name,url:fresh.url,private:fresh.private};
  }
  signal?.throwIfAborted();
  const review=await publisher.prepare({...tour,mode:'local',destination,repository:config.repository,branch:config.branch,pushToGithub:true,incremental:true,replaceRemoteHead:confirm.includes('replace-newer')?remoteHead:'',keepHandEdits:confirm.includes('keep-hand-edits'),siteId,portable:setup.includeHosted??(same&&place.includeHosted),progress,signal});
  return {review,config,destination,includeWebPage:wantWebPage(setup,place)};
 }
 async function upload(site,{tour,signal,progress,onFinal}){
  try{return await publisher.publish(site.review.id,{root:tour.root,progress,signal,onFinal});}
  finally{await publisher.discard(site.review.id);}
 }
 async function waitForPage({address,expected,account,signal,progress,onWait}){
  onWait?.();
  const start=Date.now();
  let last={shows:false,reason:'unreachable'};
  while(Date.now()-start<pagesWaitMs){
   signal?.throwIfAborted();
   progress?.('Waiting for GitHub to show the web page.');
   last=await readVersion(address,expected,{account,transport,timeoutMs:Math.min(10000,pagesWaitMs)});
   if(last.shows)return last;
   const left=pagesWaitMs-(Date.now()-start);
   if(left<=0)break;
   await delay(Math.min(pagesPollMs,Math.max(0,left)),signal);
  }
  return last;
 }
 async function identityOf(site){
  try{
   const marker=JSON.parse(await require('node:fs/promises').readFile(require('node:path').join(site.destination,'config/site-publication.json'),'utf8'));
   return siteVersion.parseIdentity(marker)||{siteId:site.review?.siteId,revision:''};
  }catch{return {siteId:site.review?.siteId,revision:''};}
 }
 async function verify(site,result,{signal,progress,onPagesWait}={}){
  const ref='refs/heads/'+site.config.branch,head=(await refs(site.config.repository)).find(([,name])=>name===ref)?.[0];
  if(head!==result.commit)throw blocked('upload-interrupted','GitHub did not confirm the new version.');
  const address=site.config.url||'https://github.com/'+site.config.repository;
  if(!site.includeWebPage)return {head,address,links:[repoLink(address)]};
  const repo=site.config.repository,account=repo.split('/')[0];
  try{
   const enabled=await client.enablePages(repo,site.config.branch,{signal});
   const webAddress=(enabled&&enabled.html_url)||webPageAddress(repo);
   const expected=await identityOf(site);
   let stopped=false,read;
   try{read=await waitForPage({address:webAddress,expected,account,signal,progress,onWait:onPagesWait});}
   catch(error){
    if(signal?.aborted||error?.name==='AbortError'){stopped=true;read={shows:false,reason:'stopped'};}
    else throw error;
   }
   if(!read.shows&&client.publicationStatus){
    try{
     const build=await client.publicationStatus(repo);
     if(build?.error||build?.status==='errored'||build?.status==='failed')
      return {head,address,webAddress,webPage:'failed',message:build.error||'GitHub could not build the web page.',links:[repoLink(address),webLink(webAddress)]};
    }catch{}
   }
   return {head,address,webAddress,webPage:read.shows?'on':(stopped||read.reason==='stopped'?'behind':'behind'),links:[repoLink(address),webLink(webAddress)],stopped};
  }catch(error){
   if(error.publishCode==='web-page-refused')return {head,address,webPage:'refused',message:error.githubMessage||error.message,private:true,visibilityChanged:false,links:[repoLink(address)]};
   if(error.publishCode==='file-in-the-way')throw error;
   throw error;
  }
 }
 async function setWebPage(on,{place={},root,confirm=[],signal,progress,onPagesWait}={}){
  if(!place.repository)throw blocked('place-gone','Studio can\'t find the tour on GitHub any more.');
  const address='https://github.com/'+place.repository;
  await signedIn(client,{signal});
  if(!on){
   // Turned off even when Studio's record says off: GitHub may serve it, switched on outside Studio (issue #48).
   {
    const site=await client.pages(place.repository);
    if(site&&(site.build_type==='workflow'||site.source?.branch&&site.source.branch!==(place.branch||'main')||site.source?.path&&site.source.path!=='/'))throw blocked('file-in-the-way','This repository already serves a different web page.');
    if(site)await client.disablePages(place.repository,{signal});
   }
   if(root){
    const saved=await record.readRecord(root);
    if(saved.places.github)await record.writePlace(root,'github',{...saved.places.github,webPage:false,webAddress:'',last:saved.places.github.last?.status==='setup-needed'?{...saved.places.github.last,status:'built',error:''}:saved.places.github.last},{publishedFrom:root});
   }
   return {state:'in-sync',webPage:'off',address,links:[repoLink(address)]};
  }
  const pages=await available({place,signal});
  if(!pages.available)throw blocked('service-says',pages.reason);
  const makePublic=Array.isArray(confirm)&&confirm.includes('make-public');
  let info=await client.repository(place.repository,{signal});
  let visibilityChanged=false;
  if(makePublic&&info.private){
   info=await client.setVisibility(place.repository,'public',{signal});
   visibilityChanged=true;
  }
  try{
   const enabled=await client.enablePages(place.repository,place.branch||'main',{signal});
   const webAddress=(enabled&&enabled.html_url)||webPageAddress(info.name);
   const expected={siteId:place.siteId,revision:place.last?.revision||''};
   let read={shows:false};
   try{read=await waitForPage({address:webAddress,expected,account:info.name.split('/')[0],signal,progress,onWait:onPagesWait});}
   catch(error){if(!(signal?.aborted||error?.name==='AbortError'))throw error;}
   if(root){
    const saved=await record.readRecord(root);
    if(saved.places.github)await record.writePlace(root,'github',{...saved.places.github,webPage:true,webAddress,private:info.private,last:saved.places.github.last?.status==='setup-needed'?{...saved.places.github.last,status:'built',error:''}:saved.places.github.last},{publishedFrom:root});
   }
   return {state:'in-sync',webPage:read.shows?'on':'behind',address,webAddress,private:info.private,visibilityChanged,links:[repoLink(address),webLink(webAddress)]};
  }catch(error){
   if(error.publishCode==='web-page-refused'){
    if(root){
     const saved=await record.readRecord(root);
     const last={...(saved.places.github?.last||{}),status:'setup-needed',error:error.githubMessage||error.message};
     if(saved.places.github)await record.writePlace(root,'github',{...saved.places.github,webPage:false,webAddress:'',private:info.private,last},{publishedFrom:root});
    }
    return {state:'in-sync',webPage:'refused',message:error.githubMessage||error.message,private:info.private,visibilityChanged,links:[repoLink(address)]};
   }
   throw error;
  }
 }
 const history=require('./github-history.cjs').githubHistory({git,client,network,run,userData});
 return {describe,checkSetup,available,status,preflight,build,upload,verify,setWebPage,discard:site=>publisher.discard(site.review.id),
  ...history,attach,inspectAttach,webPageAddress,G16};
}

module.exports={githubMethod,describe,problem,webPageAddress,G16,formatSize,pagesOffReason,attachRepository};
