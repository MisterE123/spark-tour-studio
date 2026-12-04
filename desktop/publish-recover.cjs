'use strict';
// Issue #47: connecting a project to a tour already published, made safe and distinct.
// - "same": the open project is this tour (its publishing ID, or its content is what was published): connect it.
// - "empty": the open project is new and empty (no scenes, never published): put the published tour into its folder and open it.
// - "different": the open project is another tour: never connected silently; the published tour is put in a new project
//   folder next to this one and opened there, unless the author explicitly chooses to connect this project anyway.
// The published website holds the tour as a project (config/tour.json, config/hosting.json and its files), so the
// recovered project is the website's files without its Git folder, its version file and the launcher.
const fs=require('node:fs/promises');
const path=require('node:path');
const record=require('./publish-record.cjs');
const tourFiles=require('./tour-files.cjs');
const {atomicJson}=require('./export.cjs');

// What a publish is compared with: the tour as it would be published (publish-status.cjs does the same).
async function projectFingerprint({root,project,hosting,sources={}}){
 const shown=(await require('./publish-scene-host.cjs').forPublishing({root,project,hosting})).hosting;
 const published=(await require('./publish-readiness.cjs').publishedTour({projectRoot:root,project,hosting:shown,sources}).catch(()=>({project}))).project;
 return (await tourFiles.fingerprint({projectRoot:root,project:published,hosting:shown,sources})).fingerprint;
}

async function relationTo({root,project,hosting,sources={},plan}){
 if(plan?.sameTour)return 'same';
 const saved=await record.readRecord(root);
 const published=Object.keys(saved.places||{}).length>0;
 if(!published&&!(project?.scenes?.length))return 'empty';
 if(project&&hosting&&plan?.sourceFingerprint){
  try{if(await projectFingerprint({root,project,hosting,sources})===plan.sourceFingerprint)return 'same';}catch{}
 }
 return 'different';
}

const skipped=name=>name==='.git'||name==='config/site-publication.json'||name==='Launch Tour.exe'||/^\.studio-/.test(name);
// Copy the tour out of the downloaded website folder into a project folder. Existing files of the same name are replaced
// (the project is empty, or a new folder); nothing else in the project is touched.
async function copyTour(website,root){
 let files=0,bytes=0;
 const walk=async relative=>{
  for(const entry of await fs.readdir(path.join(website,relative),{withFileTypes:true})){
   const name=relative?relative+'/'+entry.name:entry.name;
   if(skipped(name))continue;
   if(entry.isSymbolicLink())continue;
   if(entry.isDirectory()){await fs.mkdir(path.join(root,name),{recursive:true});await walk(name);continue;}
   if(!entry.isFile())continue;
   await fs.mkdir(path.dirname(path.join(root,name)),{recursive:true});
   await fs.copyFile(path.join(website,name),path.join(root,name));
   files++;bytes+=(await fs.stat(path.join(root,name))).size;
  }
 };
 await walk('');
 return {files,bytes};
}

// The project as it is on disk after copying, read with the editor's own schema.
async function readProject(root){
 const model=await import('../shared/project.mjs');
 const read=async(name,fallback)=>{try{return JSON.parse(await fs.readFile(path.join(root,name),'utf8'));}catch(error){if(error.code==='ENOENT'&&fallback!==undefined)return fallback;throw error;}};
 return {project:model.ProjectSchema.parse(await read('config/tour.json')),hosting:model.HostingSchema.parse(await read('config/hosting.json',{assetBaseUrl:'./',sceneUrls:{}}))};
}

const safeName=title=>String(title||'').replace(/[<>:"/\\|?*\x00-\x1f]/g,' ').replace(/\s+/g,' ').trim().replace(/[. ]+$/g,'').slice(0,80)||'Recovered tour';
// A new, empty project folder next to `beside`, named after the tour.
async function newProjectFolder(beside,title){
 const parent=path.dirname(await fs.realpath(beside)),name=safeName(title);
 for(let i=1;i<=99;i++){
  const folder=path.join(parent,name+(i===1?'':' ('+i+')'));
  try{await fs.mkdir(folder);return folder;}catch(error){if(error.code!=='EEXIST')throw error;}
 }
 throw Error('Studio could not make a new project folder next to this project.');
}

// After the download: the tour becomes the project at `root`, which then matches the published version.
async function bringTour({root,website,clearRecovery}){
 const copied=await copyTour(website,root);
 if(clearRecovery)await clearRecovery(root);
 const {project,hosting}=await readProject(root);
 if(!(await fs.stat(path.join(root,'config','hosting.json')).catch(()=>null)))await atomicJson(path.join(root,'config','hosting.json'),hosting);
 const fingerprint=await projectFingerprint({root,project,hosting});
 return {...copied,project,hosting,fingerprint,builtAt:new Date().toISOString()};
}

// Which choice fits which relation: another tour is never connected without the explicit "connect anyway".
const choices={same:['connect','open-new'],empty:['open-here','open-new'],different:['open-new','connect-anyway']};
const allowed=(relation,how)=>!!choices[relation]?.includes(how);

module.exports={allowed,relationTo,projectFingerprint,copyTour,readProject,newProjectFolder,bringTour,safeName};
