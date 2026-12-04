const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const gitTools=require('./git.cjs'),github=require('./github.cjs'),{networkRunner,auditUpload,privatePath}=require('./git-network.cjs'),{pushCommit}=require('./git-batches.cjs'),{exportTour,atomicJson}=require('./export.cjs'),{estimateWebsite}=require('./tour-files.cjs'),{contained}=require('./server.cjs');
const publishRecord=require('./publish-record.cjs'),tourFiles=require('./tour-files.cjs'),siteVersion=require('./site-version.cjs');
const {textureReuse}=require('./publish-textures.cjs'),{stageDelta}=require('./publish-index.cjs');
const marker='config/site-publication.json',preference='.spark-tour-publish.json';
function preferences(value){
 const next={mode:'folder',destination:'',repository:'',branch:'gh-pages',pushToGithub:false,portable:false,omitSplats:false};if(!value||typeof value!=='object')return next;
 try{if(typeof value.repository==='string')next.repository=github.githubRepository(value.repository);}catch{}
 next.mode=['folder','local','github'].includes(value.mode)?value.mode:next.repository?'github':'folder';
 next.pushToGithub=next.mode==='github'||next.mode==='local'&&value.pushToGithub===true;
 if(typeof value.destination==='string'&&path.isAbsolute(value.destination)&&!value.destination.includes('\0'))next.destination=path.normalize(value.destination);
 if(typeof value.branch==='string'&&/^[A-Za-z0-9][A-Za-z0-9_./-]{0,99}$/.test(value.branch))next.branch=value.branch;
 next.portable=value.portable===true;next.omitSplats=value.omitSplats===true;
 if(value.last&&typeof value.last.status==='string'){const last=value.last;next.last={mode:next.mode,destination:next.destination,repository:next.repository,branch:next.branch,url:'',status:last.status.slice(0,80),commit:typeof last.commit==='string'&&/^[a-f0-9]{40,64}$/i.test(last.commit)?last.commit:undefined,error:github.redact(typeof last.error==='string'?last.error:'').slice(0,3000)};try{const url=new URL(last.url);if(url.protocol==='https:'&&!url.username&&!url.password)next.last.url=url.href;}catch{}if(next.mode==='github'&&(!next.repository||!next.last.url))delete next.last;}
 if(next.last&&Number.isSafeInteger(value.last?.batches)&&value.last.batches>=0)next.last.batches=value.last.batches;
 if(next.last&&(next.mode==='folder'&&(!next.destination||next.last.status!=='exported')||next.mode==='local'&&!next.destination))delete next.last;
 return next;
}
function sitePath(value){if(typeof value!=='string'||!value||value.length>8192||value.includes('\\')||value.includes('\0')||path.posix.isAbsolute(value)||value.split('/').some(p=>!p||p==='.'||p==='..'||p==='.git')||privatePath(value))throw Error('Invalid website publication path.');return value;}
function siteManifest(value){if(value?.format!=='spark-tour-site'||value.version!==1||!Array.isArray(value.files)||value.files.length>200000)throw Error('This folder or branch contains another site. Choose an empty folder or a previously published tour website.');return value.files.map(sitePath);}
async function removeStage(cache,stage){const [base,target]=await Promise.all([fs.realpath(cache),fs.realpath(stage)]);if(!contained(base,target)||target===base||!path.basename(target).startsWith('publish-'))throw Error('Unexpected publishing cache path.');await fs.rm(target,{recursive:true,force:true});}
async function enumerate(root){const files=[];const walk=async(folder,prefix='')=>{for(const entry of await fs.readdir(folder,{withFileTypes:true})){if(entry.name==='.git'||!prefix&&entry.name==='Launch Tour.exe')continue;const name=prefix+entry.name,file=path.join(folder,entry.name);if(entry.isSymbolicLink())throw Error('A website file is a symbolic link: '+name);if(entry.isDirectory())await walk(file,name+'/');else if(entry.isFile()){sitePath(name);files.push({path:name,bytes:(await fs.stat(file)).size});}}};await walk(root);return files;}
async function destinationState({root,destination,git,branch,keepHandEdits=false,run=gitTools.runGit}){
 if(typeof destination!=='string'||!path.isAbsolute(destination))throw Error('Choose a local publishing folder first.');
 const [project,target]=await Promise.all([fs.realpath(root),fs.realpath(destination)]);if(contained(project,target)||contained(target,project))throw Error('Choose a publishing folder separate from the authoring project.');
 const entries=await fs.readdir(target),top=await run(git.executable,target,['rev-parse','--show-toplevel'],{allowFailure:true});
 if(!entries.length){if(!top.code)throw Error('Choose a publishing folder outside an existing parent Git repository.');return {path:target,head:'',files:[]};}
 if(top.code||(await fs.realpath(top.output.trim())).toLowerCase()!==target.toLowerCase())throw Error('Choose an empty folder or a Git-tracked tour website.');
 const metadata=await fs.lstat(path.join(target,'.git'));if(metadata.isSymbolicLink()||!metadata.isDirectory())throw Error('Choose a regular website repository, rather than a linked worktree.');
 const currentBranch=(await run(git.executable,target,['symbolic-ref','--short','HEAD'],{allowFailure:true})).output.trim(),currentResult=await run(git.executable,target,['rev-parse','--verify','HEAD'],{allowFailure:true}),currentHead=currentResult.code?'':currentResult.output.trim();
 if(!currentHead&&entries.every(name=>name==='.git'))return {path:target,head:'',seedHead:'',currentBranch,currentHead,files:[],initialized:true};
 const status=(await run(git.executable,target,['status','--porcelain=v1','-z','--no-renames','--untracked-files=no'])).output.split('\0').filter(Boolean);
 const selected=await run(git.executable,target,['rev-parse','--verify','refs/heads/'+branch],{allowFailure:true}),head=selected.code?'':selected.output.trim(),seedHead=head||currentHead;
 const data=await run(git.executable,target,['show',seedHead+':'+marker],{allowFailure:true});if(data.code)throw Error('The selected branch is not a published tour website. Choose an empty folder or a website branch.');
 const files=siteManifest(JSON.parse(data.output)),tracked=(await run(git.executable,target,['ls-files','-z'])).output.split('\0').filter(Boolean);
 const handEdits=status.map(entry=>entry.slice(3));
 if(status.length&&(!keepHandEdits||!head||currentBranch!==branch||status.some(entry=>!/^[ MD]{2} /.test(entry)||entry[0]!==' '&&entry[1]!==' ')||handEdits.some(name=>name===marker||!files.includes(name)))){
  const reason=keepHandEdits?'The website has conflicts, staged and unstaged changes to the same file, or edits to files Studio does not manage. Keep those changes separately before publishing.':'The published folder has local edits. Studio can keep a copy before publishing.';
  throw Object.assign(Error(reason),{publishCode:keepHandEdits?'service-says':'folder-changed',files:handEdits.slice(0,40)});
 }
 return {path:target,head,seedHead,currentBranch,currentHead,files,tracked,handEdits,reference:head?'refs/heads/'+branch:currentHead,initialized:true};
}
// Reading a selected folder does not check out a branch or change any remotes.
async function folderState({root,destination,git,run=gitTools.runGit}){
 if(!git)throw Error('Install or select Git first.');
 const current=(await run(git.executable,destination,['symbolic-ref','--short','HEAD'],{allowFailure:true})).output.trim()||'main';
 const target=await destinationState({root,destination,git,branch:current,run});
 if(!target.initialized)return {branch:'main',branches:[],repository:''};
 const branches=(await run(git.executable,target.path,['for-each-ref','--format=%(refname:short)','refs/heads/'])).output.trim().split('\n').filter(Boolean);let repository='';
 for(const name of (await run(git.executable,target.path,['remote'])).output.trim().split('\n').filter(Boolean)){const url=(await run(git.executable,target.path,['remote','get-url','--push',name])).output.trim();try{repository=github.githubRepository(url);break;}catch{}}
 return {branch:current,branches,repository};
}
const overlapFiles=(target,branch)=>target.currentBranch&&target.currentBranch!==branch?[...target.files,...(target.tracked||[])]:target.files;
async function safeTarget(root,name){const parts=name.split('/');let file=root;for(let i=0;i<parts.length;i++){file=path.join(file,parts[i]);try{const stat=await fs.lstat(file);if(stat.isSymbolicLink()||i<parts.length-1&&!stat.isDirectory()||i===parts.length-1&&!stat.isFile())throw Error('A publication path conflicts with an existing file: '+name);}catch(error){if(error.code!=='ENOENT')throw error;}}return file;}
async function checkOverlaps(destination,oldFiles,newFiles){const managed=new Set(oldFiles);for(const name of new Set([...oldFiles,...newFiles])){const file=await safeTarget(destination,name);if(!managed.has(name)){try{await fs.access(file);throw Error('Publishing would overwrite an unrelated file: '+name);}catch(error){if(error.code!=='ENOENT')throw error;}}}await safeTarget(destination,'Launch Tour.exe');}
async function snapshotHandEdits({git,target,indexFile,objectDir,run}){
 const opt={indexFile,...objectDir?{env:{GIT_OBJECT_DIRECTORY:objectDir,GIT_ALTERNATE_OBJECT_DIRECTORIES:path.join(target.path,'.git','objects')}}:{}};
 const inFolder=(args,options={})=>run(git.executable,target.path,args,{...opt,...options});
 await inFolder(['read-tree',target.head]);
 await inFolder(['add','-u','--pathspec-from-file=-','--pathspec-file-nul'],{input:Buffer.from(target.handEdits.join('\0')+'\0')});
 return (await inFolder(['write-tree'])).output.trim();
}
async function sourceVersion(root,project,hosting,git,run){
 const state=await gitTools.gitState({root,git}),snapshot=crypto.createHash('sha256').update(JSON.stringify({project,hosting})).digest('hex');if(!state.repository)return {commit:null,modified:true,snapshot};
 const commit=(await run(git.executable,root,['rev-parse','--verify','HEAD'],{allowFailure:true})).output.trim();let modified=true;
 try{const {ProjectSchema,HostingSchema}=await import('../shared/project.mjs'),p=ProjectSchema.parse(JSON.parse((await run(git.executable,root,['show',commit+':config/tour.json'])).output)),h=HostingSchema.parse(JSON.parse((await run(git.executable,root,['show',commit+':config/hosting.json'])).output));modified=JSON.stringify({project:p,hosting:h})!==JSON.stringify({project,hosting})||state.changes.some(change=>change.managed);}catch{}
 return {commit:/^[a-f0-9]{40,64}$/.test(commit)?commit:null,modified,snapshot};
}
function publisher({git,gh,cache,dist,launcher,client=github.client(gh),run=gitTools.runGit,exporter=exportTour,estimate=estimateWebsite,appVersion='',upload=pushCommit}){
 const prepared=new Map(),net=networkRunner(git,{gh,run});
 const sourceCompatible=(site,branch)=>{if(site&&(site.build_type==='workflow'||site.source?.branch!==branch||site.source?.path!=='/'))throw Error('This repository already publishes Pages from a different source. Choose another repository or change its Pages source in GitHub settings.');};
 const discard=async id=>{const stage=prepared.get(id);if(stage){prepared.delete(id);await removeStage(cache,stage.path);}};
 const savePreferences=async(root,review,last)=>{if((await gitTools.gitState({root,git})).repository)await gitTools.ensureIgnore(root);const record=await publishRecord.readRecord(root);if(review.mode==='folder'){if(Object.keys(record.places).length)return;await atomicJson(path.join(root,preference),{mode:review.mode,destination:review.destination,repository:review.repository,branch:review.branch,pushToGithub:review.pushToGithub,portable:review.portable,omitSplats:review.omitSplats,last});return;}const {name,place}=publishRecord.placeFromReview(review,record.places[review.mode==='local'&&!review.pushToGithub?'local':'github'],last);await publishRecord.writePlace(root,name,place,{publishedFrom:path.resolve(root)});};
 return {discard,dispose:async()=>{for(const id of [...prepared.keys()])await discard(id);},
  prepare:async({root,project,hosting,sources,destination,mode='github',repository='',branch=mode==='local'?'main':'gh-pages',pushToGithub=false,portable=false,omitSplats=false,incremental=false,replaceRemoteHead='',keepHandEdits=false,signal,progress=()=>{}})=>{
   signal?.throwIfAborted();
   const preRun=(exe,dir,args,options={})=>{signal?.throwIfAborted();return run(exe,dir,args,{...options,signal});};
   const preNet=(dir,args,options={})=>{signal?.throwIfAborted();return net(dir,args,{...options,signal});};
   if(!git)throw Error('Install or select Git first.');if(!['local','github'].includes(mode))throw Error('Choose a tracked publishing option.');if(typeof branch!=='string'||!branch||branch.length>100)throw Error('Choose a valid website branch.');if(mode==='github'&&['main','master'].includes(branch))throw Error('Choose a dedicated website branch, such as gh-pages.');await preRun(git.executable,null,['check-ref-format','--branch',branch]);
   pushToGithub=mode==='github'||pushToGithub===true;
   const target=await destinationState({root,destination,git,branch,keepHandEdits,run:preRun});let info={name:'',url:'',private:false};
   if(pushToGithub){
    repository=github.githubRepository(repository);if(mode==='github'&&repository.toLowerCase()===repository.split('/')[0].toLowerCase()+'/'+repository.split('/')[0].toLowerCase()+'.github.io')throw Error('Use a project repository rather than an account homepage repository.');
    if(!(await client.authState()).authenticated)throw Error('Sign in to GitHub first.');info=await client.repository(repository);if(!info.canPush)throw Error('You need permission to push to this GitHub repository.');repository=github.githubRepository(info.name);
    if(mode==='github'){if(!info.canManagePages)throw Error('You need permission to manage GitHub Pages in this repository.');sourceCompatible(await client.pages(repository),branch);}
   }
   const estimateResult=await estimate({projectRoot:root,project,hosting,sources,dist,omitSplats:!portable&&omitSplats,signal});if(estimateResult.missing.length)throw Error('Relink missing assets before publishing:\n'+estimateResult.missing.slice(0,8).join('\n'));if(mode==='github'&&estimateResult.overPagesLimit)throw Error('This tour is too large for GitHub Pages (1 GB). Choose local publishing or use a separate asset host.');
   if(!portable&&omitSplats){const {splatReference}=await import('../shared/project.mjs');for(const scene of project.scenes){const refs=[splatReference(hosting.sceneUrls?.[scene.id]||scene.source,hosting,!!hosting.sceneUrls?.[scene.id]),scene.background?.type==='splat'?splatReference(scene.background.source,hosting):''];if(refs.some(ref=>ref&&!/^https:\/\//i.test(ref)))throw Error('Set HTTPS asset-host URLs for every splat before leaving local splats out.');}}
   for(const id of [...prepared.keys()])await discard(id);await fs.mkdir(cache,{recursive:true});const directory=await fs.mkdtemp(path.join(await fs.realpath(cache),'publish-')),site=path.join(directory,'site');await fs.mkdir(site);
   try{
    progress('Preparing website…');const textures=incremental&&!replaceRemoteHead&&!target.handEdits?.length?await textureReuse({cache,site,target,branch,signal}):undefined;const keepLauncher=!!(launcher&&await textures?.retainLauncher(launcher));await exporter({project,hosting,projectRoot:root,sources,destination:site,dist,launcher,portable,omitSplats:!portable&&omitSplats,websiteOnly:!launcher,progress,publishTextures:textures,signal,includeLauncher:!keepLauncher});signal?.throwIfAborted();
    progress('Checking exported media and scene files…');
    const exported=JSON.parse(await fs.readFile(path.join(site,'config/tour.json'),'utf8')),exportedHosting=JSON.parse(await fs.readFile(path.join(site,'config/hosting.json'),'utf8')),inventory=await require('./tour-files.cjs').collectTourFiles({projectRoot:site,project:exported,hosting:exportedHosting,sources:{},resolveHosting:true,virtualTextures:textures?.retained,signal});if(inventory.missing.length)throw Error('Exported website has missing assets:\n'+inventory.missing.slice(0,8).join('\n'));
    await fs.writeFile(path.join(site,'.nojekyll'),'');await fs.writeFile(path.join(site,'.gitignore'),'# Local launcher and editor state\n*.exe\n*.zip\n.sources.json*\nautosave.json*\n.spark-tour-*.json*\n.spark-tour-diagnostics/\ncollision-logs/\nconversion-logs/\n*.log\n.env*\n*.pem\n*.key\n');
    progress('Indexing website files…');
    const physical=await enumerate(site),retained=textures?.names()||[],files=[...physical,...retained.map(name=>({path:name,bytes:textures.retained.get(path.join(site,name))}))],bytes=files.reduce((total,file)=>total+file.bytes,0);if(mode==='github'&&bytes>1000000000)throw Error('The exported website exceeds GitHub Pages’ 1 GB limit.');if(pushToGithub)for(const file of files)if(file.bytes>104857600)throw Error('GitHub cannot accept this website file above 100 MiB: '+file.path);
    await preRun(git.executable,site,['init','-b',branch]);let base=target.seedHead||target.head,oldFiles=target.files,remoteBase='',extraParent='',handTree='',handCommit='';
    if(base){
     const objects=path.join(target.path,'.git','objects');
     if(incremental&&!/[\r\n]/.test(objects)&&await fs.realpath(objects)===objects){
      await fs.writeFile(path.join(site,'.git','objects','info','alternates'),objects.replaceAll('\\','/')+'\n');
     }else await preRun(git.executable,site,['fetch','--no-tags',target.path,target.reference||'refs/heads/'+branch]);
    }
    if(target.handEdits?.length){
     handTree=await snapshotHandEdits({git,target,indexFile:path.join(directory,'hand-edit-index'),objectDir:path.join(site,'.git','objects'),run:preRun});
     const author=(await gitTools.gitState({root,git})).author;
     await gitTools.setAuthor(git.executable,site,{name:author.name||'Tour author',email:author.email||'Tour author@local.invalid'});
     const handIndex=path.join(directory,'hand-edit-version-index');
     await preRun(git.executable,site,['read-tree',handTree],{indexFile:handIndex});
     const prior=JSON.parse((await preRun(git.executable,site,['show',base+':'+marker])).output);
     const version={...prior,revision:crypto.randomUUID(),publishedAt:new Date().toISOString(),source:{kind:'outside-studio'}};
     const blob=(await preRun(git.executable,site,['hash-object','-w','--stdin'],{input:Buffer.from(JSON.stringify(version,null,2)+'\n')})).output.trim();
     await preRun(git.executable,site,['update-index','--add','--cacheinfo','100644,'+blob+','+marker],{indexFile:handIndex});
     const tree=(await preRun(git.executable,site,['write-tree'],{indexFile:handIndex})).output.trim();
     handCommit=(await preRun(git.executable,site,['commit-tree',tree,'-p',base,'-m','Changes made outside Studio'])).output.trim();
     base=handCommit;
    }
    if(pushToGithub){
     await preRun(git.executable,site,['remote','add','origin','https://github.com/'+repository+'.git']);remoteBase=(await preNet(site,['ls-remote','--heads','origin','refs/heads/'+branch])).output.trim().split(/\s/)[0];
     if(remoteBase){progress('Checking existing website history…');if(!incremental||remoteBase!==base){await preNet(site,['fetch','--no-tags','origin','refs/heads/'+branch]);remoteBase=(await preRun(git.executable,site,['rev-parse','FETCH_HEAD'])).output.trim();}const previous=await preRun(git.executable,site,['show',remoteBase+':'+marker],{allowFailure:true});if(previous.code)throw Error('This branch contains another site. Choose a different website branch.');const remoteFiles=siteManifest(JSON.parse(previous.output));if(base&&(await preRun(git.executable,site,['merge-base','--is-ancestor',remoteBase,base],{allowFailure:true})).code){
      const remoteIdentity=siteVersion.parseIdentity(JSON.parse(previous.output));
      const localIdentity=await publishRecord.readIdentity(target.path);
      if(!remoteIdentity?.siteId||localIdentity?.siteId!==remoteIdentity.siteId)throw Error('This branch contains another site. Choose a different website branch.');
      if(replaceRemoteHead!==remoteBase)throw Object.assign(Error('The website has a newer version on GitHub.'),{publishCode:'updated-elsewhere',remoteHead:remoteBase,updatedAt:remoteIdentity.publishedAt});
      if((await preRun(git.executable,site,['merge-base','--is-ancestor',base,remoteBase],{allowFailure:true})).code)extraParent=base;
      base=remoteBase;oldFiles=remoteFiles;
     }else if(!base){base=remoteBase;oldFiles=remoteFiles;}}
    }
    if(base&&!incremental){await preRun(git.executable,site,['read-tree',base]);if(oldFiles.length)await preRun(git.executable,site,['update-index','--force-remove','-z','--stdin'],{input:Buffer.from(oldFiles.join('\0')+'\0')});}
    const managed=[...new Set([...files.map(file=>file.path),marker])].sort();await checkOverlaps(target.path,overlapFiles(target,branch),managed);
    if(base){const tracked=(await preRun(git.executable,site,['ls-tree','-r','--name-only','-z',base])).output.split('\0').filter(Boolean),prior=new Set(oldFiles);for(const name of managed)if(tracked.includes(name)&&!prior.has(name))throw Error('Publishing would overwrite an unrelated tracked file: '+name);}
    const priorPlace=(await publishRecord.readRecord(root)).places[mode==='local'&&!pushToGithub?'local':'github'];
    const source=await sourceVersion(root,project,hosting,git,preRun);
    const print=await tourFiles.fingerprint({projectRoot:root,project,hosting,sources,signal});
    const fresh={format:'spark-tour-site',version:1,files:managed,source:{...source,fingerprint:print.fingerprint},appVersion};
    const previousMarker=base?(await preRun(git.executable,site,['show',base+':'+marker],{allowFailure:true})).output:'';
    const version={fresh,siteId:priorPlace?.siteId||'',title:project.title,fingerprint:print.fingerprint};
    let identity=siteVersion.versionFields({...version,previous:previousMarker});
    const writeMarker=()=>atomicJson(path.join(site,marker),{...fresh,siteId:identity.siteId,revision:identity.revision,publishedAt:identity.publishedAt,title:identity.title});
    await writeMarker();
    const indexFile=incremental?path.join(directory,'website-index'):undefined;
    const indexRun=(args,options={})=>preRun(git.executable,site,args,{...options,...indexFile?{indexFile}:{}});
    const addPaths=names=>indexRun(['add','--pathspec-from-file=-','--pathspec-file-nul'],{input:Buffer.from(names.join('\0')+'\0')});
    const writeTree=async()=>(await indexRun(['write-tree'])).output.trim();
    let tree;
    if(incremental){
     await textures?.check();
     tree=(await stageDelta({git,root:site,indexFile,base,previous:oldFiles,written:[...physical.map(file=>file.path),marker],retained,signal,run:preRun})).tree;
    }else{
     for(let offset=0;offset<managed.length;offset+=128){progress('Saving website files to history – '+offset+' / '+managed.length);await addPaths(managed.slice(offset,offset+128));}
     tree=await writeTree();
    }
    const baseTree=base?(await preRun(git.executable,site,['rev-parse',base+'^{tree}'])).output.trim():'';
    // Equal source fingerprints can hide different published bytes, such as a same-size texture edit.
    // Git already has the answer. Keep its staged assets and restage only the marker in the same index.
    if(base&&tree!==baseTree&&identity.reusedRevision){
     identity=siteVersion.versionFields({...version,siteId:identity.siteId});
     await writeMarker();await addPaths([marker]);tree=await writeTree();
    }
    const publication={revision:identity.revision,publishedAt:identity.publishedAt,fingerprint:identity.fingerprint,bytes:print.bytes};
    progress('Recording website version.');
    const author=(await gitTools.gitState({root,git})).author;
    await gitTools.setAuthor(git.executable,site,{name:author.name||'Tour author',email:author.email||'Tour author'+'@local.invalid'});
    const commit=base&&tree===baseTree&&!extraParent?base:(await preRun(git.executable,site,['commit-tree',tree,...base?['-p',base]:[],...extraParent?['-p',extraParent]:[],'-m','Publish '+project.title])).output.trim();
    await preRun(git.executable,site,['update-ref','refs/heads/'+branch,commit]);
    const audit=pushToGithub&&(!incremental||remoteBase!==commit)?await auditUpload({git,root:site,base:remoteBase,revision:commit,run:preRun,progress,allowBatches:true}):undefined;
    const review={id:crypto.randomUUID(),siteId:identity.siteId,publication,mode,destination:target.path,repository:pushToGithub?repository:'',repositoryUrl:info.url,branch,pushToGithub,private:info.private,url:mode==='github'?'https://'+repository.split('/')[0]+'.github.io/'+repository.split('/')[1]+'/':'',bytes,files:managed.length,remoteAssets:inventory.remoteCount,title:project.title,commit,portable,omitSplats:!portable&&omitSplats,sourceCommit:source.commit,sourceModified:source.modified,currentBranch:target.currentBranch||'',createsBranch:!target.head};prepared.set(review.id,{path:directory,site,root,target,review,textures,audit,remoteBase,replaceRemoteHead,keepHandEdits,handTree});return review;
   }catch(error){await removeStage(cache,directory);throw Object.assign(Error(github.redact(error.message)),{publishCode:error.publishCode,remoteHead:error.remoteHead,updatedAt:error.updatedAt,files:error.files});}
  },
  publish:async(id,{root,progress=()=>{},signal,onFinal}={})=>{
   signal?.throwIfAborted();
   const stage=prepared.get(id);if(!stage)throw Error('Prepare and review the website again.');if(root&&path.resolve(root)!==path.resolve(stage.root))throw Error('The open project changed. Prepare the website again.');const {review}=stage,target=await destinationState({root:stage.root,destination:review.destination,git,branch:review.branch,keepHandEdits:stage.keepHandEdits,run});if(['head','currentHead','currentBranch','seedHead'].some(key=>(target[key]||'')!==(stage.target[key]||''))||!!target.initialized!==!!stage.target.initialized)throw Error('The local website changed. Prepare it again.');
   await stage.textures?.check();const data=JSON.parse(await fs.readFile(path.join(stage.site,marker),'utf8'));await checkOverlaps(target.path,overlapFiles(target,review.branch),siteManifest(data));
   if(review.mode==='github')sourceCompatible(await client.pages(review.repository),review.branch);
   if(stage.replaceRemoteHead){
    const observed=(await net(stage.site,['ls-remote','--heads','origin','refs/heads/'+review.branch],{signal})).output.trim().split(/\s/)[0];
    if(observed!==stage.remoteBase)throw Object.assign(Error('The website changed on GitHub while Studio prepared it.'),{publishCode:'updated-elsewhere',remoteHead:observed});
   }
   signal?.throwIfAborted();
   progress('Saving published website locally…');if(!target.initialized)await run(git.executable,target.path,['init','-b',review.branch]);
   if(!stage.textures||target.head!==review.commit)await run(git.executable,target.path,['fetch','--no-tags',stage.site,'refs/heads/'+review.branch]);if(!target.head)await gitTools.setAuthor(git.executable,target.path,(await gitTools.gitState({root:stage.site,git})).author);
   if(target.initialized&&target.currentBranch!==review.branch){
    progress('Selecting website branch '+review.branch+'…');
    if(target.head)await run(git.executable,target.path,['switch','--no-guess','--no-overwrite-ignore',review.branch]);
    else if(target.seedHead)await run(git.executable,target.path,['switch','--no-overwrite-ignore','-c',review.branch,target.seedHead]);
    else await run(git.executable,target.path,['symbolic-ref','HEAD','refs/heads/'+review.branch]);
   }
   await checkOverlaps(target.path,target.files,siteManifest(data));
   const previous=target.head||target.seedHead;
   if(JSON.stringify(target.handEdits)!==JSON.stringify(stage.target.handEdits))throw Object.assign(Error('The website edits changed while Studio prepared it.'),{publishCode:'folder-changed',files:target.handEdits});
   if(stage.handTree){
    if(await snapshotHandEdits({git,target,indexFile:path.join(stage.path,'hand-recheck-index'),run})!==stage.handTree)throw Object.assign(Error('The website edits changed while Studio prepared it.'),{publishCode:'folder-changed',files:target.handEdits});
    // Put the confirmed working contents into the index without changing the files.
    // The two-tree update still refuses a late modification instead of overwriting it.
    await run(git.executable,target.path,['add','-u','--pathspec-from-file=-','--pathspec-file-nul'],{input:Buffer.from(target.handEdits.join('\0')+'\0')});
    if((await run(git.executable,target.path,['write-tree'])).output.trim()!==stage.handTree)throw Object.assign(Error('The website edits changed while Studio saved them.'),{publishCode:'folder-changed',files:target.handEdits});
   }
   await run(git.executable,target.path,previous?['read-tree','-m','-u',stage.handTree||previous,review.commit]:['read-tree','--reset','-u',review.commit]);await run(git.executable,target.path,['update-ref','refs/heads/'+review.branch,review.commit,previous||'0'.repeat(review.commit.length)]);
   try{await fs.access(path.join(stage.site,'Launch Tour.exe'));await fs.copyFile(path.join(stage.site,'Launch Tour.exe'),path.join(target.path,'Launch Tour.exe'));}catch(error){if(error.code!=='ENOENT')throw error;}
   let result={mode:review.mode,destination:target.path,repository:review.repository,branch:review.branch,url:review.url,commit:review.commit,status:'local',error:''};
   if(review.pushToGithub){
    try{const names=(await run(git.executable,target.path,['remote'])).output.trim().split('\n').filter(Boolean),url='https://github.com/'+review.repository+'.git';let remote='';for(const name of names){const pushUrl=(await run(git.executable,target.path,['remote','get-url','--push',name])).output.trim();try{if(github.githubRepository(pushUrl).toLowerCase()===review.repository.toLowerCase())remote=name;}catch{}}
     if(!remote){remote=names.includes('origin')?'github':'origin';let i=2;while(names.includes(remote))remote='github-'+i++;await run(git.executable,target.path,['remote','add',remote,url]);}
     signal?.throwIfAborted();const remoteHead=(await net(target.path,['ls-remote','--heads',remote,'refs/heads/'+review.branch])).output.trim().split(/\s/)[0];if(remoteHead&&((await run(git.executable,target.path,['cat-file','-e',remoteHead+'^{commit}'],{allowFailure:true})).code||(await run(git.executable,target.path,['merge-base','--is-ancestor',remoteHead,review.commit],{allowFailure:true})).code))throw Error('The remote website changed. Fetch and merge it before trying again.');
     if(stage.textures&&stage.audit&&stage.remoteBase===remoteHead)progress('Checking versioned files before upload.');
     const audit=stage.textures&&remoteHead===review.commit?{pendingBytes:0,pendingBlobs:[]}:stage.textures&&stage.audit&&stage.remoteBase===remoteHead?stage.audit:await auditUpload({git,root:target.path,base:remoteHead,revision:review.commit,run,progress,allowBatches:true});signal?.throwIfAborted();const pushed=await upload({git,root:target.path,remote,reference:'refs/heads/'+review.branch,revision:review.commit,audit,run,net,progress,signal,onFinal});result.status=review.mode==='github'?'queued':'uploaded';result.error=pushed.warning;result.batches=pushed.batches;
     await run(git.executable,target.path,['config','--local','branch.'+review.branch+'.remote',remote]);await run(git.executable,target.path,['config','--local','branch.'+review.branch+'.merge','refs/heads/'+review.branch]);
     if(review.mode==='github')try{progress('Enabling GitHub Pages…');const site=await client.enablePages(review.repository,review.branch);result.url=site?.html_url||result.url;}catch(error){result.status='setup-needed';result.error=github.redact(error.message);}
    }catch(error){result.status=signal?.aborted?'upload-stopped':'upload-failed';result.error=github.redact(error.message)+'\nThe website version is saved locally. Prepare and publish again to resume the upload.';}
   }
   if(stage.textures)try{await stage.textures.remember(review.commit);}catch{/* A local cache failure must not hide a successful publication. */}
   await savePreferences(stage.root,review,result);await discard(id);return result;
  },
 };
}
module.exports={publisher,siteManifest,sitePath,removeStage,enumerate,preference,preferences,destinationState,folderState};
