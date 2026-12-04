// Recent projects and the window title (issue #40).
// The list belongs to Studio on this computer: desktop/recent-projects.cjs keeps it in Studio's user data folder,
// never in a project, never exported or published. This module is the pure part: no files, no Electron.

export const RECENT_PROJECT_LIMIT=12;
export const STUDIO_NAME='3DGS Perspectives Studio';
export const UNTITLED_TOUR='Untitled tour';

/** The key two folder paths share when they name the same folder. Callers pass real paths (fs.realpath), so short
 * and long Windows names are already one; Windows paths also compare without case and with either slash. */
export function folderKey(folder,platform){
 let key=String(folder||'');
 if(platform==='win32')key=key.replace(/\//g,'\\').toLowerCase();
 const trimmed=key.replace(/[\\/]+$/,'');
 return trimmed&&!/^[a-z]:$/i.test(trimmed)?trimmed:key;
}

const cleanName=name=>String(name??'').replace(/\s+/g,' ').trim().slice(0,200);

function entry(value){
 if(!value||typeof value!=='object'||typeof value.path!=='string'||!value.path)return null;
 return {path:value.path,name:cleanName(value.name),openedAt:Number.isFinite(value.openedAt)?value.openedAt:0};
}

function unique(list,{platform,limit=RECENT_PROJECT_LIMIT}={}){
 const seen=new Set(),out=[];
 for(const item of list){const key=folderKey(item.path,platform);if(seen.has(key))continue;seen.add(key);out.push(item);if(out.length>=limit)break;}
 return out;
}

/** The saved file's contents as a clean list: unknown or broken entries are dropped, duplicates keep the first. */
export function parseRecentProjects(value,options={}){
 const list=Array.isArray(value?.projects)?value.projects:[];
 return unique(list.map(entry).filter(Boolean),options);
}

export function serializeRecentProjects(list){return {version:1,projects:list.map(({path,name,openedAt})=>({path,name,openedAt}))};}

/** Puts the project first, replacing any entry for the same folder, and keeps the list to its fixed length. */
export function rememberProject(list,project,options={}){
 const item=entry(project);if(!item)return list.slice();
 return unique([item,...list],options);
}

export function forgetProject(list,folder,{platform}={}){
 const key=folderKey(folder,platform);
 return list.filter(item=>folderKey(item.path,platform)!==key);
}

/** After a plain Save: the entry keeps its place and takes the tour's current name. */
export function renameRecentProject(list,folder,name,{platform}={}){
 const key=folderKey(folder,platform);
 return list.map(item=>folderKey(item.path,platform)===key?{...item,name:cleanName(name)}:item);
}

export function findRecentProject(list,folder,{platform}={}){
 const key=folderKey(folder,platform);
 return list.find(item=>folderKey(item.path,platform)===key)||null;
}

export const recentTourFile=(folder,join)=>join(folder,'config','tour.json');

/** Marks each entry missing when its folder or its tour file is gone. `exists` is asked about paths only. */
export async function checkRecentProjects(list,exists,join){
 const there=async file=>{try{return !!(await exists(file));}catch{return false;}};
 return Promise.all(list.map(async item=>({...item,missing:!(await there(item.path)&&await there(recentTourFile(item.path,join)))})));
}

/** The window title: the tour's name and its project folder, or only Studio's name when no project is open. */
export function windowTitle({name,path}={}){
 if(!path)return STUDIO_NAME;
 return `${cleanName(name)||UNTITLED_TOUR} — ${path} — ${STUDIO_NAME}`;
}
