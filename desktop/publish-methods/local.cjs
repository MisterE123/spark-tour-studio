'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {constants}=require('node:fs');
const {contained}=require('../server.cjs');
const {atomicJson}=require('../export.cjs');
const {buildListing}=require('../publish-listing.cjs');
const {compare}=require('../publish-file-reuse.cjs');
const siteVersion=require('../site-version.cjs');
const tourFiles=require('../tour-files.cjs');
const gitTools=require('../git.cjs');
const record=require('../publish-record.cjs');
const {problem}=require('./github.cjs');

const LAUNCHER='Launch Tour.exe';
const MARKER='config/site-publication.json';
const INCOMPLETE='PUBLISH_INCOMPLETE.txt';
const INCOMPLETE_TEXT='The folder was not finished — Some files were written before it stopped. Publish again to finish it.';
const L2_OTHER='That folder has other files in it. Choose an empty folder, or the folder this tour was published to before.';
const L2_CONTAINED="The folder can't be inside the project folder, or the other way round. Choose a different place.";
const L2_WRITE="Studio can't write to that folder.";
// Issue #46: a folder with an unfinished publish that this project's record does not name (another tour's, or
// one whose start this project has no record of). Only the project that started it may finish it.
const L2_UNFINISHED='That folder holds an unfinished publish that this project did not start. Choose an empty folder, or the folder this tour was published to before.';
// A folder whose version file names a tour this project's record does not (another tour's website, or this tour's
// with the record gone): said as such, not as "other files".
const L2_DIFFERENT='That folder holds a tour website this project did not publish. Choose an empty folder, or the folder this tour was published to before.';
const L3='This folder is tracked by Git. Studio will save a version in it each time you publish, and you can put an earlier one back.';
const L4='This folder is part of a larger folder tracked by Git. Studio will update the files here and leave saving versions to you.';
const L5='This folder is tracked by Git, but Git is not installed on this computer, so Studio will only update the files.';

const describe=()=>({id:'local',name:'A folder on this computer',needs:[],setup:['folder'],options:['includeHosted'],link:'folder'});
const blocked=(code,message,details={})=>Object.assign(Error(message),{publishCode:code,...details});
// Each refusal of a folder carries its own reason, so the panel picks the L2 sentence by code and never by reading the message.
const REFUSAL={[L2_OTHER]:'other-files',[L2_CONTAINED]:'inside-project',[L2_WRITE]:'not-writable',[L2_UNFINISHED]:'unfinished-other',[L2_DIFFERENT]:'different-tour'};
const refuse=message=>blocked('folder-not-usable',message,{refusal:REFUSAL[message]});
const refusal=message=>problem('folder-not-usable',message,{refusal:REFUSAL[message]});
const gitNote=kind=>kind==='tracked'?L3:kind==='inside-larger-repository'?L4:kind==='tracked-no-git'?L5:'';

function defaultPaths(options={}){
 const root=path.resolve(__dirname,'..','..');
 return {
  dist:options.dist||path.join(root,'dist'),
  launcher:options.launcher||path.join(root,'launcher',LAUNCHER),
  cache:options.cache||path.join(os.tmpdir(),'spark-tour-publish-local'),
  run:options.run||gitTools.runGit,
  git:options.git,
  userData:options.userData,
  appVersion:options.appVersion||'',
  fault:options.fault,
  largeFile:options.largeFile,
 };
}

async function detectGit(folder,git,run){
 if(git){
  const top=await run(git.executable,folder,['rev-parse','--show-toplevel'],{allowFailure:true});
  if(top.code)return 'plain';
  const root=await fs.realpath(top.output.trim());
  const here=await fs.realpath(folder);
  if(root.toLowerCase()!==here.toLowerCase())return 'inside-larger-repository';
  try{
   const st=await fs.lstat(path.join(here,'.git'));
   if(st.isSymbolicLink()||!st.isDirectory())return 'worktree';
  }catch{return 'plain';}
  return 'tracked';
 }
 let dir=path.resolve(folder);
 const start=dir;
 for(;;){
  try{
   const st=await fs.lstat(path.join(dir,'.git'));
   if(st.isDirectory()||st.isFile())return path.resolve(dir)===start?'tracked-no-git':'inside-larger-repository';
  }catch{}
  const parent=path.dirname(dir);
  if(parent===dir)return 'plain';
  dir=parent;
 }
}

async function readMarker(folder){
 try{
  const value=JSON.parse(await fs.readFile(path.join(folder,MARKER),'utf8'));
  if(value?.format!=='spark-tour-site'||value.version!==1)return null;
  return value;
 }catch{return null;}
}

async function writable(folder){
 try{
  await fs.access(folder,constants.W_OK);
  const probe=path.join(folder,'.spark-tour-write-probe');
  await fs.writeFile(probe,'ok');
  await fs.rm(probe,{force:true});
  return true;
 }catch{return false;}
}

const sameFolder=(a,b)=>!!a&&!!b&&(process.platform==='win32'||process.platform==='darwin'?path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase():path.resolve(a)===path.resolve(b));
async function real(folder){try{return await fs.realpath(folder);}catch{return folder?path.resolve(folder):'';}}

// `place` is this project's record entry for a folder: its publishing ID, the folder it last finished, and the
// first publish it started and has not finished (`pending`, issue #46).
async function inspectFolder(folder,{projectRoot,place={}}){
 const siteId=place?.siteId||'';
 if(typeof folder!=='string'||!path.isAbsolute(folder))throw refuse(L2_WRITE);
 let realFolder,realProject;
 try{realFolder=await fs.realpath(folder);}
 catch(error){if(error.code==='ENOENT')throw refuse(L2_WRITE);throw error;}
 try{realProject=await fs.realpath(projectRoot);}catch{realProject=path.resolve(projectRoot);}
 if(contained(realProject,realFolder)||contained(realFolder,realProject))throw refuse(L2_CONTAINED);
 if(!(await writable(realFolder)))throw refuse(L2_WRITE);
 const names=await fs.readdir(realFolder);
 const visible=names.filter(name=>name!=='.git'&&name!==INCOMPLETE);
 const marker=await readMarker(realFolder);
 const incomplete=names.includes(INCOMPLETE);
 const ours=!!(marker&&siteId&&marker.siteId===siteId);
 // The first publish this project started here and did not finish: its version file names the recorded ID, or it
 // stopped before writing one. Only this project's own record makes such a folder its own.
 const pending=place?.pending;
 const started=!!(pending?.siteId&&sameFolder(await real(pending.folder),realFolder));
 const resumes=started&&(marker?marker.siteId===pending.siteId:incomplete);
 // An unfinished update of the folder this project last published to, from before its version file was written.
 const recorded=!!(place?.folder&&sameFolder(await real(place.folder),realFolder));
 const updateOurs=incomplete&&recorded&&(!marker||!marker.siteId);
 if(visible.length&&!ours&&!resumes&&!updateOurs)throw refuse(incomplete?L2_UNFINISHED:marker?.siteId?L2_DIFFERENT:L2_OTHER);
 const id=ours?siteId:resumes?pending.siteId:marker?.siteId||'';
 return {path:realFolder,marker,ours:ours||resumes,incomplete,finishes:resumes&&!ours,siteId:id,previousFiles:Array.isArray(marker?.files)?marker.files:[]};
}

async function listExport(root){
 const files=[];
 const walk=async(folder,prefix='')=>{
  for(const entry of await fs.readdir(folder,{withFileTypes:true})){
   if(entry.name==='.git'||entry.name===INCOMPLETE||(!prefix&&entry.name===LAUNCHER))continue;
   const name=prefix+entry.name,file=path.join(folder,entry.name);
   if(entry.isSymbolicLink())throw blocked('file-in-the-way','A website file is a symbolic link: '+name,{file:name});
   if(entry.isDirectory())await walk(file,name+'/');
   else if(entry.isFile())files.push(name);
  }
 };
 await walk(root);
 return files.sort();
}

// Files at least this large are copied in pieces, so the folder's progress moves while one large scene file is written.
const LARGE_FILE=64*1024*1024;
async function copyCounted(from,to,size,counted,large=LARGE_FILE){
 if(size<large){await fs.copyFile(from,to);counted(size);return;}
 // No stop signal here: a file that has begun is finished (L10, "Studio finishes or undoes the file it is writing").
 const {pipeline}=require('node:stream/promises'),{createReadStream,createWriteStream}=require('node:fs');
 await pipeline(createReadStream(from),async function*(source){for await(const chunk of source){counted(chunk.length);yield chunk;}},createWriteStream(to));
}

const blockedNoWrite=(error,name)=>error.code==='EACCES'||error.code==='EPERM'?blocked('no-permission',"Studio can't write to "+name+' in the folder.',{file:name}):error;
// `sources` names the file each managed path is written from (the project's own file, or one built in staging); a
// path it does not name comes from staging. `launcher`: Launch Tour.exe to put beside the website, if not in staging.
async function updateFolder({staging,sources,launcher,destination,previousFiles,managed,signal,fault,progress,largeFile}){
 const source=name=>sources?.get(name)||path.join(staging,name);
 const markerPath=path.join(destination,INCOMPLETE);
 await fs.writeFile(markerPath,INCOMPLETE_TEXT);
 // `fault` (tests only) runs after each write: {stage} for the steps around the files, {copied, name} after each file.
 if(fault)await fault({stage:'incomplete',destination,staging});
 // The version file goes in first (issue #46), listing every file the folder may now hold from Studio: the old
 // version's and the new one's. A publish that stops part way leaves a folder that names this tour and every file
 // Studio wrote, so publishing again finishes it, removes what the tour no longer uses, and never takes another file.
 const versionFile=path.join(destination,MARKER);
 try{const st=await fs.lstat(versionFile);if(!st.isFile()||st.isSymbolicLink())throw blocked('file-in-the-way','The website folder has a file Studio did not put there, in a spot the tour needs: '+MARKER,{file:MARKER});}
 catch(error){if(error.publishCode)throw error;if(error.code!=='ENOENT')throw blockedNoWrite(error,MARKER);}
 try{await atomicJson(versionFile,{...JSON.parse(await fs.readFile(source(MARKER),'utf8')),files:[...new Set([...previousFiles,...managed])].sort()});}
 catch(error){throw blockedNoWrite(error,MARKER);}
 if(fault)await fault({stage:'version-file',destination,staging});
 const sizes=new Map();let total=0,sent=0,shown=0,copied=0;
 for(const name of managed){const size=(await fs.stat(source(name))).size;sizes.set(name,size);total+=size;}
 // Progress in bytes, at most four times a second, so a long write is seen to move.
 const tell=(force=false)=>{const now=Date.now();if(!progress||(!force&&now-shown<250))return;shown=now;progress({text:'Writing the folder.',sent:copied,total:managed.length,sentBytes:sent,totalBytes:total});};
 const counted=bytes=>{sent+=bytes;tell();};
 tell(true);
 for(const name of managed){
  signal?.throwIfAborted();
  const from=source(name),to=path.join(destination,name);
  try{
   const st=await fs.lstat(to);
   if(st.isSymbolicLink()||st.isDirectory()||(previousFiles.length&&!previousFiles.includes(name)&&name!==MARKER))
    throw blocked('file-in-the-way','The website folder has a file Studio did not put there, in a spot the tour needs: '+name,{file:name});
  }catch(error){
   if(error.publishCode)throw error;
   if(error.code!=='ENOENT')throw blockedNoWrite(error,name);
  }
  await fs.mkdir(path.dirname(to),{recursive:true});
  let same=false;
  try{same=(await compare(from,to,undefined,{signal})).unchanged;}catch{same=false;}
  if(same)counted(sizes.get(name));
  else{
   try{await copyCounted(from,to,sizes.get(name),counted,largeFile);}
   catch(error){throw blockedNoWrite(error,name);}
  }
  copied++;tell();
  if(fault)await fault({copied,name,destination,staging});
 }
 tell(true);
 const fromLauncher=launcher||path.join(staging,LAUNCHER);
 try{await fs.access(fromLauncher);await fs.copyFile(fromLauncher,path.join(destination,LAUNCHER));}
 catch(error){if(error.code!=='ENOENT')throw error;}
 if(fault)await fault({stage:'launcher',destination,staging});
 for(const name of previousFiles){
  if(!managed.includes(name)&&name!==LAUNCHER)await fs.rm(path.join(destination,name),{force:true});
 }
 if(fault)await fault({stage:'removed',destination,staging});
 await fs.rm(markerPath,{force:true});
 if(fault)await fault({stage:'finished',destination,staging});
}

function publishMessage(title){return 'Publish '+String(title||'tour').replace(/[\r\n\0]/g,' ');}

async function commitTour({git,run,folder,files,title,author}){
 await gitTools.setAuthor(git.executable,folder,{name:author?.name||'Tour author',email:author?.email||'tour-author@local.invalid'});
 const input=Buffer.from(files.join('\0')+'\0');
 await run(git.executable,folder,['add','--pathspec-from-file=-','--pathspec-file-nul'],{input});
 await run(git.executable,folder,['reset','HEAD','--',LAUNCHER],{allowFailure:true});
 const staged=(await run(git.executable,folder,['diff','--cached','--name-only','-z'])).output.split('\0').filter(Boolean);
 const head=(await run(git.executable,folder,['rev-parse','HEAD'],{allowFailure:true})).output.trim();
 if(!staged.length)return head;
 const message=publishMessage(title);
 const result=await run(git.executable,folder,['commit','--only','-m',message,'--pathspec-from-file=-','--pathspec-file-nul'],{input,allowFailure:true});
 if(result.code){
  const again=await run(git.executable,folder,['commit','-m',message],{allowFailure:true});
  if(again.code)throw blocked('service-says',again.error||result.error||'Git could not save a version in the folder.');
 }
 return (await run(git.executable,folder,['rev-parse','HEAD'])).output.trim();
}

function localMethod(options={}){
 const opts=defaultPaths(options);
 const run=opts.run;

 async function checkSetup({setup={},place={},signal}={}){
  signal?.throwIfAborted();
  const folder=setup.folder||place.folder;
  if(!folder)return {problems:[refusal(L2_WRITE)]};
  try{
   const info=await inspectFolder(folder,{projectRoot:setup.projectRoot||place.projectRoot,place});
   const kind=await detectGit(info.path,opts.git,run);
   if(kind==='worktree')return {problems:[refusal(L2_OTHER)]};
   return {folder:info.path,git:kind,availability:info.ours?'this-tour':'empty',note:gitNote(kind),siteId:info.siteId||place.siteId||'',versionsKept:kind==='tracked'};
  }catch(error){return {problems:[problem(error.publishCode||'service-says',error,error.refusal?{refusal:error.refusal}:{})]};}
 }

 async function preflight(tour,{setup,place,signal,progress}={}){
  const problems=[];
  const onFile=tourFiles.fileCounter(tour.root,progress,'Checking the tour.');
  const assets=await tourFiles.collectTourFiles({projectRoot:tour.root,...tour,resolveHosting:true,signal,onFile}).catch(error=>{
   signal?.throwIfAborted();problems.push(problem('files-missing',error));return null;
  });
  if(assets?.missing.length)problems.push(problem('files-missing',null,{files:assets.missing}));
  let config=null;
  try{
   const folder=setup?.folder||place?.folder;
   const info=await inspectFolder(folder,{projectRoot:tour.root,place});
   const kind=await detectGit(info.path,opts.git,run);
   if(kind==='worktree')throw refuse(L2_OTHER);
   // The files just read, not a second read of the whole tour.
   const print=await tourFiles.fingerprint({projectRoot:tour.root,...tour,signal,...(assets?{inventory:assets}:{})}).catch(()=>null);
   // An unfinished folder's version file, or one a first publish wrote and never recorded, is not a version this
   // tour has published: the publish that finishes it is never "nothing had changed".
   const done=info.incomplete||info.finishes?null:info.marker;
   config={folder:info.path,git:kind,siteId:info.siteId||place?.siteId||'',previousFiles:info.previousFiles,marker:done,incomplete:info.incomplete,fingerprint:print?.fingerprint,head:done?.revision||'',versionsKept:kind==='tracked',note:gitNote(kind),files:assets?.files?.length||0};
  }catch(error){
   if(signal?.aborted)throw signal.reason;
   problems.push(problem(error.publishCode||'service-says',error,error.refusal?{refusal:error.refusal}:{}));
  }
  return {problems,config};
 }

 async function build(tour,{setup={},place={},config,progress,signal}){
  signal?.throwIfAborted();
  const includeHosted=setup.includeHosted??place.includeHosted??false;
  try{await fs.access(opts.launcher);}catch{throw Error('Launcher is missing. Run npm run launcher before exporting.');}
  // Issue #46: the website is built as a listing (desktop/publish-listing.cjs): the tour's own files are not copied
  // into staging, the write copies each one from the project straight into the folder. Only what the export
  // generates (configuration, pages, downloaded hosted files) is written to staging. The files taken are counted.
  const total=config.files||0,viewer=path.resolve(opts.dist);let done=0,shown=0;
  const tell=(force=false)=>{const now=Date.now();if(!force&&now-shown<250)return;shown=now;progress?.({text:'Building the website.',...(total?{sent:Math.min(done,total),total}:{})});};
  tell(true);
  const listing=await buildListing({tour,cache:opts.cache,dist:opts.dist,signal,portable:includeHosted,keepFlagged:true,launcher:opts.launcher,
   onFile:from=>{if(!contained(viewer,path.resolve(from)))done++;tell();},progress:()=>tell()});
  const directory=listing.stage,staging=listing.site;
  const sources=new Map(listing.files.filter(file=>file.path!==INCOMPLETE&&file.path!==LAUNCHER).map(file=>[file.path,file.source]));
  sources.set(MARKER,path.join(staging,...MARKER.split('/')));
  const managed=[...sources.keys()].sort();
  done=total;tell(true);
  const previous=config.marker?JSON.stringify(config.marker):'';
  const fresh={format:'spark-tour-site',version:1,files:managed,source:{fingerprint:config.fingerprint||''},appVersion:opts.appVersion};
  const identity=siteVersion.versionFields({previous,fresh,siteId:config.siteId,title:tour.project.title,fingerprint:config.fingerprint||''});
  await atomicJson(path.join(staging,MARKER),{...fresh,siteId:identity.siteId,revision:identity.revision,publishedAt:identity.publishedAt,title:identity.title});
  return {staging,directory,sources,destination:config.folder,config,identity,managed,includeHosted,review:{siteId:identity.siteId},previousLast:place?.last||null};
 }

 async function upload(site,{tour,place,signal,progress}){
  progress?.('Writing the folder.');
  const kind=await detectGit(site.destination,opts.git,run);
  // Issue #46: before the first write to a folder this project has not finished a publish to, the project records
  // the ID and the folder. If the write stops part way, publishing again from this project finishes it.
  if(!(place?.siteId===site.identity.siteId&&sameFolder(await real(place?.folder),site.destination))&&!(place?.pending?.siteId===site.identity.siteId&&sameFolder(await real(place.pending.folder),site.destination)))
   await record.recordIntent(tour.root,'local',{siteId:site.identity.siteId,folder:site.destination});
  await updateFolder({staging:site.staging,sources:site.sources,launcher:opts.launcher,destination:site.destination,previousFiles:site.config.previousFiles||[],managed:site.managed,signal,fault:opts.fault,progress,largeFile:opts.largeFile});
  let head=site.identity.revision;
  if(kind==='tracked'&&opts.git){
   const state=await gitTools.gitState({root:tour.root,git:opts.git}).catch(()=>({author:{}}));
   head=await commitTour({git:opts.git,run,folder:site.destination,files:site.managed,title:tour.project.title,author:state.author});
  }
  site.git=kind;site.head=head;
  // The folder holds this version from now on: its "published at" (the version file keeps the build time).
  site.writtenAt=new Date().toISOString();
  return {status:'uploaded',commit:head,kind};
 }

 async function currentBranch(folder){
  if(!opts.git)return 'main';
  return (await run(opts.git.executable,folder,['symbolic-ref','--short','HEAD'],{allowFailure:true})).output.trim()||'main';
 }

 async function verify(site,result){
  const marker=await readMarker(site.destination);
  // The version file now in the folder, read back: this tour, and the version just written (README 5.7).
  if(!marker||marker.siteId!==site.identity.siteId||site.identity.revision&&marker.revision!==site.identity.revision)throw blocked('upload-interrupted','The folder does not have the new version.');
  try{await fs.access(path.join(site.destination,INCOMPLETE));throw blocked('upload-interrupted','The folder was not finished.');}
  catch(error){if(error.publishCode)throw error;}
  const unchanged=!!(site.config.marker&&site.identity.revision===site.config.marker.revision);
  // Published at: when the folder got this version. Unchanged: the time recorded for that same version stays.
  const before=site.previousLast;
  const publishedAt=unchanged&&before?.revision===site.identity.revision&&before.publishedAt?before.publishedAt:site.writtenAt||site.identity.publishedAt;
  const place={siteId:site.identity.siteId,folder:site.destination,branch:result.kind==='tracked'?await currentBranch(site.destination):'main',includeHosted:!!site.includeHosted,last:{status:'exported',commit:result.commit,revision:site.identity.revision,publishedAt,builtAt:site.identity.publishedAt,fingerprint:site.identity.fingerprint}};
  return {head:result.commit,unchanged,place,gitKind:result.kind,versionsKept:result.kind==='tracked',links:[{kind:'folder',address:site.destination,button:'open-folder'}]};
 }

 async function discard(site){
  if(!site?.directory)return;
  try{await fs.rm(site.directory,{recursive:true,force:true});}catch{}
 }

 async function versions({place,signal}={}){
  if(!opts.git||!place?.folder)return {kept:false};
  const kind=await detectGit(place.folder,opts.git,run);
  if(kind!=='tracked')return {kept:false};
  signal?.throwIfAborted();
  const log=await run(opts.git.executable,place.folder,['log','--format=%H%x00%cI%x00%s','--',MARKER],{allowFailure:true});
  if(log.code)return [];
  const items=[];
  for(const line of log.output.split(/\r?\n/).filter(Boolean)){
   const [id,publishedAt,subject]=line.split('\0');
   if(!id)continue;
   let identity={};
   try{
    const shown=await run(opts.git.executable,place.folder,['show',id+':'+MARKER],{allowFailure:true});
    if(!shown.code)identity=siteVersion.parseIdentity(JSON.parse(shown.output))||{};
   }catch{}
   items.push({id,publishedAt:identity.publishedAt||publishedAt,source:identity.fingerprint||'',newest:items.length===0,title:identity.title||subject});
  }
  items.forEach((item,i)=>{item.newest=i===0;});
  return items;
 }

 async function rollback({place,id,tour,signal,progress}={}){
  if(!opts.git)throw blocked('git-missing',L5);
  if(typeof id!=='string'||!/^[a-f0-9]{40,64}$/i.test(id))throw blocked('service-says','Choose a saved version.');
  const folder=place.folder;
  const kind=await detectGit(folder,opts.git,run);
  if(kind!=='tracked')throw blocked('service-says',L4);
  const sha=(await run(opts.git.executable,folder,['rev-parse','--verify',id+'^{commit}'])).output.trim();
  await fs.mkdir(opts.cache,{recursive:true});
  const directory=await fs.mkdtemp(path.join(await fs.realpath(opts.cache),'publish-'));
  const staging=path.join(directory,'site');
  await fs.mkdir(staging);
  progress?.('Putting the earlier version back.');
  await run(opts.git.executable,null,['-c','core.autocrlf=false','-c','core.eol=lf','--git-dir='+path.join(folder,'.git'),'--work-tree='+staging,'checkout',sha,'--','.']);
  try{await fs.access(path.join(staging,LAUNCHER));}catch{try{await fs.copyFile(path.join(folder,LAUNCHER),path.join(staging,LAUNCHER));}catch{}}
  const previous=await readMarker(folder);
  const managed=await listExport(staging);
  if(!managed.includes(MARKER))managed.push(MARKER);
  managed.sort();
  const marker=await readMarker(staging);
  await updateFolder({staging,destination:folder,previousFiles:Array.isArray(previous?.files)?previous.files:[],managed,signal,fault:opts.fault});
  const state=await gitTools.gitState({root:tour?.root||folder,git:opts.git}).catch(()=>({author:{}}));
  const head=await commitTour({git:opts.git,run,folder,files:managed,title:marker?.title||tour?.project?.title,author:state.author});
  await fs.rm(directory,{recursive:true,force:true});
  return {state:'earlier-published',commit:head,folder,unchanged:false};
 }

 return {describe,checkSetup,status:async()=>({}),preflight,build,upload,verify,discard,versions,rollback,attach:undefined};
}

module.exports={localMethod,describe,detectGit,L2_OTHER,L2_CONTAINED,L2_WRITE,L2_UNFINISHED,L2_DIFFERENT,L3,L4,L5,INCOMPLETE_TEXT};
