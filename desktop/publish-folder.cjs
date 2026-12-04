'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {contained}=require('./server.cjs');
const {runGit}=require('./git.cjs');
const records=require('./publish-record.cjs');
const MARKER='config/site-publication.json';
const INCOMPLETE='MOVE_INCOMPLETE.txt';
const fail=(code,message,details={})=>Object.assign(Error(message),{publishCode:code,...details});
const unusable=(message,details)=>fail('folder-not-usable',message,details);
// Issue #46: the same sentences as a folder chosen for publishing (L2, desktop/publish-methods/local.cjs), each with
// its reason, so the panel can say what is wrong with the folder it names.
const {L2_OTHER:other,L2_UNFINISHED}=require('./publish-methods/local.cjs');
const L2_EMPTY='That folder is empty. Choose the folder this tour was published to before.';
const PUBLISH_INCOMPLETE='PUBLISH_INCOMPLETE.txt';
const sameFolder=(a,b)=>!!a&&!!b&&(process.platform==='win32'||process.platform==='darwin'?path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase():path.resolve(a)===path.resolve(b));
const mismatch="The website folder can't be inside the project folder, or the other way round. Choose a different place.";
const overlaps=(a,b)=>contained(a,b)||contained(b,a);
const same=(a,b)=>path.relative(a,b)==='';
const missing=e=>e?.code==='ENOENT';
const gitRun=(git,run,folder,args,options)=>run(git.executable,folder,args,options);
async function readMarker(folder){
 try {
  const config=await fs.lstat(path.join(folder,'config'));
  const file=path.join(folder,MARKER), st=await fs.lstat(file);
  if(!config.isDirectory()||config.isSymbolicLink()||!st.isFile()||st.isSymbolicLink()||st.size>64*1024*1024)return null;
  const value=JSON.parse(await fs.readFile(file,'utf8'));
  return value?.format==='spark-tour-site'&&value.version===1&&value.siteId?value:null;
 }catch(e){if(missing(e)||e instanceof SyntaxError)return null;throw e;}
}
async function checkedProject(projectRoot,folder){
 if(typeof folder!=='string'||!path.isAbsolute(folder))throw unusable("Studio can't open that folder.");
 const project=await fs.realpath(projectRoot);
 const parent=await fs.realpath(path.dirname(path.resolve(folder))).catch(()=>{throw unusable("Studio can't open that folder.");});
 const target=path.join(parent,path.basename(path.resolve(folder)));
 if(overlaps(project,target))throw unusable(mismatch);
 return {project,target};
}
async function checkFolder(folder,{record,projectRoot,git,run=runGit,requireGit=true}={}){
 const {project,target}=await checkedProject(projectRoot,folder);
 let real,names;
 try{
  const stat=await fs.lstat(target);
  if(!stat.isDirectory()||stat.isSymbolicLink())throw Error();
  real=await fs.realpath(target);
  names=await fs.readdir(real);
 }catch{throw unusable("Studio can't open that folder.");}
 if(overlaps(project,real))throw unusable(mismatch);
 if(names.includes(INCOMPLETE))throw unusable(other,{reason:'other-files',folder:real});
 const visible=names.filter(name=>name!=='.git'&&name!==PUBLISH_INCOMPLETE);
 // A folder with nothing in it holds no website to find. A folder on this computer can be published to (the panel
 // takes it as the folder to write); GitHub's working folder is one Studio made.
 if(!visible.length&&!names.includes(PUBLISH_INCOMPLETE))throw unusable(L2_EMPTY,{reason:'empty',folder:real});
 if(names.includes(PUBLISH_INCOMPLETE)){
  // An unfinished publish to a folder on this computer: this tour's when its version file carries the ID the project
  // recorded for it, or for the first publish it started there. Publishing again finishes it; it is not a folder to adopt.
  const started=await readMarker(real),pending=record?.pending;
  const mine=started?(record?.siteId&&started.siteId===record.siteId)||(pending?.siteId===started.siteId&&sameFolder(await fs.realpath(pending.folder).catch(()=>pending.folder),real)):!!(pending?.siteId&&sameFolder(await fs.realpath(pending.folder).catch(()=>pending.folder),real))||!!(record?.folder&&sameFolder(await fs.realpath(record.folder).catch(()=>record.folder),real));
  if(mine)throw unusable(require('./publish-methods/local.cjs').INCOMPLETE_TEXT,{reason:'unfinished-this-tour',folder:real});
  throw unusable(L2_UNFINISHED,{reason:'unfinished-other',folder:real});
 }
 let hasGit=false;
 if(names.includes('.git')){
  const dot=await fs.lstat(path.join(real,'.git'));
  if(!dot.isDirectory()||dot.isSymbolicLink())throw unusable("That folder is a linked Git worktree, which Studio can't publish into. Choose a different place.");
  hasGit=true;
 }
 if(requireGit&&!hasGit)throw unusable(other,{reason:'other-files',folder:real});
 const marker=await readMarker(real);
 if(!marker)throw unusable(other,{reason:'other-files',folder:real});
 if(!record?.siteId||record.siteId!==marker.siteId)throw unusable('That folder is the website for a different tour'+(typeof marker.title==='string'&&marker.title?' (\''+marker.title.slice(0,100)+'\')':'')+'.',{reason:'different-tour',folder:real});
 let revision='',versions=0;
 if(hasGit&&git){
  const root=(await gitRun(git,run,real,['rev-parse','--show-toplevel'])).output.trim();
  if(!same(await fs.realpath(root),real))throw unusable(other);
  revision=(await gitRun(git,run,real,['rev-parse','--verify','HEAD'])).output.trim();
  versions=Number((await gitRun(git,run,real,['rev-list','--count','HEAD'])).output.trim());
  if(!Number.isSafeInteger(versions)||versions<1)throw unusable(other);
  // A forged or hand-edited working marker may not adopt another tour's history.
  const committed=JSON.parse((await gitRun(git,run,real,['show','HEAD:'+MARKER])).output);
  if(committed?.format!==marker.format||committed?.version!==marker.version||committed?.siteId!==marker.siteId)throw unusable(other);
 }
 return {folder:real,siteId:marker.siteId,revision,versions};
}
async function useFolder(folder,{projectRoot,destination='github',git,userData,run=runGit}){
 const {places}=await records.readRecord(projectRoot);
 const result=await checkFolder(folder,{record:places[destination],projectRoot,git,run,requireGit:destination!=='local'});
 await records.rememberFolder(userData,result.siteId,result.folder);
 return result;
}
async function inventory(root){
 const entries=[];
 async function walk(dir,prefix){
  for(const item of await fs.readdir(dir,{withFileTypes:true})){
   const local=prefix+item.name, full=path.join(dir,item.name);
   if(item.isDirectory())await walk(full,local+'/');
   else if(item.isFile()){const st=await fs.lstat(full);if(!st.isFile())throw unusable('The folder changed during inspection.');entries.push([local,st.size]);}
   else throw unusable('The website folder contains a link or other unsupported file: '+local);
  }
 }
 await walk(root,'');
 return entries.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
}
async function planMove({source,target,projectRoot,record,git,run=runGit,available=async folder=>{const st=await fs.statfs(folder,{bigint:true});return Number(st.bavail*st.bsize);}}){
 if(!git)throw fail('git-missing','Install Git before moving the website folder.');
 const from=await checkFolder(source,{record,projectRoot,git,run});
 const {target:to}=await checkedProject(projectRoot,target);
 if(overlaps(from.folder,to))throw unusable('Choose a place outside the existing website folder.');
 const state=await fs.lstat(to).catch(e=>{if(!missing(e))throw e;return null;});
 if(state&&(!state.isDirectory()||state.isSymbolicLink()||(await fs.readdir(to)).length))throw unusable('Choose an empty folder or a new folder.');
 const parent=path.dirname(to);
 const enclosing=await gitRun(git,run,parent,['rev-parse','--git-dir'],{allowFailure:true});
 if(!enclosing.code)throw unusable('Choose a place outside a folder already tracked by Git.');
 if((await gitRun(git,run,from.folder,['status','--porcelain','-uno'])).output.trim())throw fail('folder-changed','The website folder has local edits. Save them before moving it.');
 const files=await inventory(from.folder);
 const bytes=files.reduce((sum,[,size])=>sum+size,0), required=Math.ceil(bytes*1.1), free=await available(parent);
 if(free<required)throw fail('not-enough-space','The new drive does not have enough room.');
 return {from,to,bytes,required,free,files,targetExists:!!state};
}
async function move(options){
 const {git,run=runGit,userData,record,projectRoot,fault=async()=>{}}=options;
 const plan=await planMove(options);
 // Keep the old folder untouched even on one drive. A rename would invalidate
 // its path and the stated recovery guarantee if the profile write failed.
 const stage=await fs.mkdtemp(path.join(path.dirname(plan.to),'.studio-move-'));
 const token=randomUUID(),flag=path.join(stage,INCOMPLETE);let placed=false;
 try{
  await fs.writeFile(flag,token,{flag:'wx'});
  for(const [name] of plan.files){
   await fault('copy',name);
   const dest=path.join(stage,name);
   await fs.mkdir(path.dirname(dest),{recursive:true});
   await fs.copyFile(path.join(plan.from.folder,name),dest,require('node:fs').constants.COPYFILE_EXCL);
  }
  await fault('verify');
  const copied=(await inventory(stage)).filter(([name])=>name!==INCOMPLETE);
  if(JSON.stringify(copied)!==JSON.stringify(plan.files))throw Error('The copied website did not match.');
  const head=(await gitRun(git,run,stage,['rev-parse','--verify','HEAD'])).output.trim();
  const count=Number((await gitRun(git,run,stage,['rev-list','--count','HEAD'])).output.trim());
  if(head!==plan.from.revision||count!==plan.from.versions||(await readMarker(stage))?.siteId!==record.siteId||(await gitRun(git,run,stage,['status','--porcelain','-uno'])).output.trim())throw Error('The copied history did not match.');
  await fault('before-switch');
  // rmdir can remove only an empty pre-existing target; no recursive deletion.
  if(plan.targetExists)await fs.rmdir(plan.to);
  try{await fs.rename(stage,plan.to);placed=true;}catch(error){
   if(plan.targetExists)await fs.mkdir(plan.to).catch(()=>{});
   throw error;
  }
  await records.rememberFolder(userData,record.siteId,plan.to);
  await fs.unlink(path.join(plan.to,INCOMPLETE)).catch(()=>{});
  return {folder:plan.to,oldFolder:plan.from.folder,revision:head,versions:count};
 }catch(error){
  const dir=placed?plan.to:stage;
  // Remove only files we created, and only under a staging directory whose
  // ownership marker still matches. Never delete a source or unrelated path.
  if(await fs.readFile(path.join(dir,INCOMPLETE),'utf8').catch(()=>null)===token){
   const canonical=await fs.realpath(dir).catch(()=>null);
   if(canonical&&same(canonical,dir)&&!overlaps(canonical,projectRoot)&&!overlaps(canonical,plan.from.folder)){
    await fs.rm(canonical,{recursive:true,force:true}).catch(()=>{});
    if(placed&&plan.targetExists)await fs.mkdir(dir).catch(()=>{});
   }
  }
  throw error;
 }
}
async function attachFolder({projectRoot,record,git,run=runGit,download}){
 const real=await fs.realpath(projectRoot);
 const {target}=await checkedProject(real,path.join(path.dirname(real),path.basename(real)+' website'));
 const stat=await fs.lstat(target).catch(error=>{if(!missing(error))throw error;return null;});
 if(stat&&(!stat.isDirectory()||stat.isSymbolicLink()))throw unusable(other);
 if(stat&&(await fs.readdir(target)).length){
  return {...await checkFolder(target,{projectRoot:real,record,git,run}),adopted:true};
 }
 const parent=path.dirname(target), enclosing=await gitRun(git,run,parent,['rev-parse','--git-dir'],{allowFailure:true});
 if(!enclosing.code)throw unusable('Choose a place outside a folder already tracked by Git.');
 const stage=await fs.mkdtemp(path.join(parent,'.studio-attach-'));
 let removedEmpty=false;
 try {
  await download(stage);
  const found=await checkFolder(stage,{projectRoot:real,record,git,run});
  if(found.revision!==record.revision)throw fail('attach-changed','The GitHub website changed. Check it again before connecting.');
  if(stat){await fs.rmdir(target);removedEmpty=true;}
  else if(await fs.lstat(target).catch(error=>{if(!missing(error))throw error;return null;}))throw unusable(other);
  await fs.rename(stage,target);
  return {...found,folder:target,adopted:false};
 }catch(error){
  const canonical=await fs.realpath(stage).catch(()=>null);
  if(canonical&&same(canonical,stage)&&same(path.dirname(canonical),parent)&&path.basename(canonical).startsWith('.studio-attach-')){
   await fs.rm(canonical,{recursive:true,force:true}).catch(()=>{});
  }
  if(removedEmpty)await fs.mkdir(target).catch(()=>{});
  throw error;
 }
}

module.exports={checkFolder,useFolder,planMove,move,readMarker,attachFolder};
