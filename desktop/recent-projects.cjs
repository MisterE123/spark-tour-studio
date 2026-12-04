'use strict';
// Recent projects (issue #40): the projects opened lately on this computer, kept in Studio's own user data folder
// (recent-projects.json beside git-settings.json; SPARK_TEST_PROFILE moves it with the rest of the test profile).
// Never written into a project, never exported or published, and nothing here ever deletes a file or folder on disk
// other than replacing this list's own file.
const fs=require('node:fs/promises');
const path=require('node:path');

function recentProjects({userData,atomicJson,platform=process.platform,now=Date.now}){
 const file=path.join(userData,'recent-projects.json');
 const logic=import('../shared/recent-projects.mjs');
 let writes=Promise.resolve();
 const settled=()=>writes.catch(()=>{});
 const readList=async()=>{const m=await logic;let raw;try{raw=JSON.parse(await fs.readFile(file,'utf8'));}catch{raw=undefined;}return m.parseRecentProjects(raw,{platform});};
 const update=change=>{const next=settled().then(async()=>{const m=await logic,list=change(m,await readList());await atomicJson(file,m.serializeRecentProjects(list));return list;});writes=next;return next;};
 // The real path: one entry per folder, whatever case or short name the dialog gave.
 const real=async folder=>{try{return await fs.realpath(folder);}catch{return path.resolve(folder);}};
 const exists=async target=>{try{await fs.stat(target);return true;}catch{return false;}};
 const list=async()=>{await settled();const m=await logic;return m.checkRecentProjects(await readList(),exists,path.join);};
 return {
  file,
  list,
  remember:async(folder,name)=>{const real_=await real(folder);return update((m,items)=>m.rememberProject(items,{path:real_,name,openedAt:now()},{platform}));},
  rename:async(folder,name)=>{const real_=await real(folder);return update((m,items)=>m.renameRecentProject(items,real_,name,{platform}));},
  forget:folder=>update((m,items)=>m.forgetProject(items,String(folder||''),{platform})),
  /** The listed entry for this folder, checked, or null when the folder is not on the list. */
  find:async folder=>{const m=await logic;return (await list()).find(item=>m.folderKey(item.path,platform)===m.folderKey(String(folder||''),platform))||null;},
  /** Where the Open project dialog starts: the parent of the most recently opened project that is still there. */
  startFolder:async()=>{const first=(await list()).find(item=>!item.missing);if(!first)return undefined;const parent=path.dirname(first.path);return await exists(parent)?parent:undefined;},
 };
}

module.exports={recentProjects};
