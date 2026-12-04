// The Assets tab's list (issue #42, specs/assets/README.md 4.2-4.7): T1's inventory of the tour (`assetPlaces`) joined
// with T2's facts from the disk (`asset:facts`: sizes, missing, where, and the files no part of the tour uses), the
// names shown in Studio, and the files Undo can still bring back. Shared by the Assets tab, the Asset inspector and
// the asset fields, so they all list the same things under the same names.
import {useCallback,useEffect,useRef,useState} from 'react';
import type {AssetFact,AssetFacts,Hosting,Project} from './model';
import {assetGroup,assetPlaces,listedNames,sceneFiles,type AssetGroup,type AssetPlace} from '../shared/assets.mjs';
import {allReferences} from '../shared/project.mjs';
import {bubbleLabel,bubbleType} from '../shared/bubbles.mjs';
import {assetText,type RemoveLine} from './asset-text';
import type {AssetGlyphName} from './asset-icons';

/** GitHub refuses files over 100 MB (`oversizedFiles` in estimateWebsite); Cloudflare keeps files over 25 MB in its storage. */
export const GITHUB_FILE_LIMIT=100*1024*1024;
export const CLOUDFLARE_STORAGE_LIMIT=25*1024*1024;

export interface AssetItem {
 ref:string;
 group:AssetGroup;
 web:boolean;
 /** Where the tour uses it; empty when not used. */
 places:AssetPlace[];
 /** The name shown in Studio (README 4.8), unique within its group. */
 name:string;
 /** What the disk said, once it has answered. */
 fact?:AssetFact;
 /** What Delete moves (a file, or a folder such as assets/sogs/{id}); only for files that are not used. */
 unit?:string;
 missing:boolean;
 tooLarge:boolean;
 /** Not used now, and a step of Undo/Redo (or the recovery copy) still uses it: it is kept (A24). */
 undoKeep:boolean;
}
/** A file that left the tour (or was added) after the disk last answered: listed as Not used until it answers again. */
export interface PendingAsset {group:AssetGroup;since:number}

const isWeb=(ref:string)=>/^https?:\/\//i.test(ref);
const plain=(ref:string)=>ref.replace(/^\.\//,'');
const SCENE_FILE=/(?:^|\/)(?:lod-meta|meta)\.json$|\.rad$|\.(?:voxel|collision)\.json$/i;
const LINKED_KINDS:Record<string,AssetGroup>={sogs:'old',audio:'sounds',video:'videos',html:'docs',document:'docs',image:'images'};

/**
 * The group of a file no part of the tour uses: as it was last used (`known`, from the Undo history), else a scene's
 * splat folder, retained RAD or collision is an old scene file, a single `.sog` an object, and the rest by extension.
 */
export function unusedGroup(ref:string,kind:string|undefined,known:ReadonlyMap<string,AssetGroup>):AssetGroup{
 const given=known.get(ref);if(given)return given;
 if(/^colliders\//i.test(plain(ref))||SCENE_FILE.test(ref))return 'old';
 if(/\.sog$/i.test(ref))return 'objects';
 const last=ref.split('/').at(-1)||'';
 if(!last.includes('.')&&kind&&LINKED_KINDS[kind])return LINKED_KINDS[kind];
 return assetGroup(ref);
}

// Every file a snapshot of the tour can point at, and the group it had there. Snapshots are never changed once made
// (`change` clones), so the answer is kept per snapshot object.
type SnapshotInfo={refs:Set<string>;groups:Map<string,AssetGroup>};
const infoCache=new WeakMap<object,SnapshotInfo>();
const PATHS=/(?:media|assets|colliders|imports)\/[^\s"'<>()\\]+/gi;
function snapshotInfo(project:Project,hosting:Hosting|undefined):SnapshotInfo{
 const known=infoCache.get(project);if(known)return known;
 const refs=new Set<string>(),groups=new Map<string,AssetGroup>();
 const add=(ref:unknown)=>{if(typeof ref==='string'&&ref&&!isWeb(ref))refs.add(plain(ref));};
 for(const delivery of [{},hosting||{}])try{allReferences(project,delivery as Hosting).forEach(add);}catch{/* an unusable address is not a file */}
 // Beyond allReferences: any string anywhere in the tour that names a file Studio put in the project (as the desktop's own rule).
 const walk=(value:unknown)=>{if(typeof value==='string'){if(!value.startsWith('data:'))for(const match of value.match(PATHS)||[])add(match);}else if(Array.isArray(value))value.forEach(walk);else if(value&&typeof value==='object')Object.values(value).forEach(walk);};
 walk(project);
 try{for(const entry of assetPlaces(project,hosting))groups.set(entry.ref,entry.group);}catch{}
 try{for(const file of sceneFiles(project,hosting))groups.set(file.ref,'old');}catch{}
 const info={refs,groups};infoCache.set(project,info);return info;
}
/** The files the Undo/Redo history and the recovery copy still use (`keep` for asset:trash), and the groups they had there. */
export function historyFiles(snapshots:readonly (Project|null|undefined)[],hostingOf:(project:Project)=>Hosting|undefined){
 const refs=new Set<string>(),groups=new Map<string,AssetGroup>();
 for(const snapshot of snapshots){if(!snapshot)continue;const info=snapshotInfo(snapshot,hostingOf(snapshot));info.refs.forEach(ref=>refs.add(ref));info.groups.forEach((group,ref)=>{if(!groups.has(ref))groups.set(ref,group);});}
 return {refs,groups};
}
const keptBy=(ref:string,unit:string|undefined,keep:ReadonlySet<string>)=>{
 const r=plain(ref);if(keep.has(r))return true;
 const u=unit&&plain(unit);if(!u)return false;
 for(const k of keep)if(k===u||k.startsWith(u+'/'))return true;
 return false;
};

/** The Assets tab's items: used ones from the tour, then the files the disk says no part of the tour uses, then pending ones. */
export function buildInventory({project,hosting,facts,pending,known,keep,names:given,publishTo}:{project:Project;hosting:Hosting;facts:AssetFacts|null;pending:ReadonlyMap<string,PendingAsset>;known:ReadonlyMap<string,AssetGroup>;keep:ReadonlySet<string>;names:ReadonlyMap<string,string>;publishTo?:string|null}):AssetItem[]{
 const rows:Omit<AssetItem,'name'>[]=[],seen=new Set<string>();
 const state=(group:AssetGroup,fact:AssetFact|undefined)=>({
  missing:!!fact?.missing,
  tooLarge:publishTo==='github'&&group!=='old'&&(fact?.bytes??0)>GITHUB_FILE_LIMIT,
 });
 for(const entry of assetPlaces(project,hosting)){
  const fact=facts?.refs[entry.ref];
  rows.push({ref:entry.ref,group:entry.group,web:entry.web,places:entry.places,fact,...state(entry.group,fact),undoKeep:false});seen.add(entry.ref);
 }
 for(const file of facts?.notUsed||[]){
  if(seen.has(file.ref))continue;seen.add(file.ref);
  const group=pending.get(file.ref)?.group||unusedGroup(file.ref,file.kind,known);
  const fact:AssetFact={bytes:file.bytes,missing:file.missing,where:file.where,folder:file.folder};
  rows.push({ref:file.ref,group,web:false,places:[],fact,unit:file.unit,...state(group,fact),undoKeep:keptBy(file.ref,file.unit,keep)});
 }
 for(const [ref,item] of pending){
  if(seen.has(ref))continue;seen.add(ref);
  const fact=facts?.refs[ref];
  rows.push({ref,group:item.group,web:isWeb(ref),places:[],fact,...state(item.group,fact),undoKeep:keptBy(ref,undefined,keep)});
 }
 const names=listedNames(namedProject(project,Object.fromEntries(given)),rows);
 return rows.map(row=>({...row,name:names.get(row.ref)||row.ref}));
}
/** The project with the names of added files that are not in the tour yet (they are written into it when first used). */
export function namedProject(project:Project,pendingNames:Record<string,string>):Project{
 return Object.keys(pendingNames).length?{...project,assetNames:{...pendingNames,...project.assetNames}}:project;
}

/** Groups in their order, each item sorted by name (README 4.3: "listed by group, then by name"). */
export const byName=(a:AssetItem,b:AssetItem)=>a.name.localeCompare(b.name,undefined,{sensitivity:'base',numeric:true});

/** A30: where a place is, in words. */
export function placeText(project:Project,place:AssetPlace):string{
 const scene=project.scenes.find(s=>s.id===place.sceneId),sceneName=scene?.name||'';
 const p=assetText.places;
 switch(place.kind){
  case 'branding':return place.field==='logo'?p.logo:place.field==='favicon'?p.favicon:p.socialImage;
  case 'cover':return p.cover;
  case 'background-splat':case 'background-panorama':return p.background(sceneName);
  case 'scene-picture':return p.scenePicture(sceneName);
  case 'scene-sound':return p.sceneSound(sceneName);
  case 'view-sound':case 'view-text':{
   const view=scene?.viewpoints.find(v=>v.id===place.viewpointId)?.name||'';
   return place.kind==='view-sound'?p.viewSound(sceneName,view):p.view(sceneName,view);
  }
  default:{
   const bubble=scene?.hotspots.find(h=>h.id===place.bubbleId);
   const label=bubble?bubbleLabel(bubble,project,scene):project.pages.find(x=>x.id===place.pageId)?.title||'';
   return scene?p.bubble(sceneName,label):p.bubble('',label).replace(/^ › /,'');
  }
 }
}
/** The icon of a place's row in Used in and in the Remove confirmation. */
export function placeGlyph(project:Project,place:AssetPlace):AssetGlyphName{
 switch(place.kind){
  case 'branding':case 'cover':return 'settings';
  case 'background-splat':case 'background-panorama':return 'panorama';
  case 'scene-picture':return 'image';
  case 'scene-sound':return 'volume_up';
  case 'view-sound':case 'view-text':return 'photo';
  default:{
   const scene=project.scenes.find(s=>s.id===place.sceneId),bubble=scene?.hotspots.find(h=>h.id===place.bubbleId);
   return bubble&&bubbleType(bubble,project)==='object'?'view_in_ar':'chat_info';
  }
 }
}
/**
 * R4-R12: what Remove does in a place. A picture inside rich text has no sentence of its own in the design; it uses
 * the link's ("the link is removed; its text stays."), the closest one: the picture leaves, the text stays.
 */
export function removeLineKind(place:AssetPlace):RemoveLine{
 switch(place.kind){
  case 'object':return 'object';
  case 'html':return 'page';
  case 'scene-sound':case 'view-sound':return 'sound';
  case 'background-splat':case 'background-panorama':return 'background';
  case 'cover':return 'cover';
  case 'scene-picture':return 'scenePicture';
  case 'branding':return 'branding';
  case 'block':return place.blockType==='image'?'imageBlock':'link';
  default:return 'link';
 }
}

/** A16, with the file's extension: "Object (.sog)". */
export function kindText(item:Pick<AssetItem,'ref'|'group'|'places'>):string{
 const page=item.places.some(p=>p.kind==='html')||(item.group==='docs'&&/\.html?$/i.test(item.ref));
 const kind=page?assetText.kinds.page:assetText.groupKinds[item.group];
 const ext=/\.([a-z0-9]+)(?:[?#].*)?$/i.exec(item.ref.split('/').at(-1)||'')?.[1]?.toLowerCase();
 return ext?`${kind} (.${ext})`:kind;
}

/** The middle of a long folder is cut so its start (the drive) and its end (the folder's own name) stay (README 4.4). */
export function shortFolder(folder:string,max=34):string{
 if(folder.length<=max)return folder;
 const keep=max-1,head=Math.ceil(keep*.4),tail=keep-head;
 return folder.slice(0,head)+'…'+folder.slice(folder.length-tail);
}

/**
 * The disk's facts for the tour, read when a project is open: again when the tour's files change, when the window
 * regains focus and on `refresh()` (after Add files, Delete and Find file). One `stat` per file; nothing is read.
 */
export function useAssetFacts({project,hosting,path}:{project:Project;hosting:Hosting;path:string}){
 const [state,setState]=useState<{facts:AssetFacts|null;answered:number}>({facts:null,answered:0});
 const asked=useRef(0),live=useRef({project,hosting,path});live.current={project,hosting,path};
 const refresh=useCallback(async()=>{
  const studio=window.studio,{project,hosting,path}=live.current;
  if(!path||typeof studio?.assetFacts!=='function')return;
  const id=++asked.current;
  try{const facts=await studio.assetFacts(project,hosting);if(id===asked.current&&live.current.path===path&&facts)setState({facts,answered:id});}
  catch{/* the list keeps its last answer; sizes show "…" until one arrives */}
 },[]);
 // The set of files the tour uses: a change there (a file added, replaced or removed, Undo) asks again.
 let key='';try{key=path+'\n'+[...new Set(allReferences(project,hosting))].sort().join('\n');}catch{key=path+'\n'+JSON.stringify(project.pages.map(p=>p.objectSog))}
 useEffect(()=>{setState({facts:null,answered:asked.current});},[path]);
 useEffect(()=>{if(!path)return;const timer=window.setTimeout(()=>void refresh(),200);return()=>window.clearTimeout(timer);},[key,refresh]);
 useEffect(()=>{const focus=()=>void refresh();window.addEventListener('focus',focus);return()=>window.removeEventListener('focus',focus);},[refresh]);
 return {facts:state.facts,answered:state.answered,asked:()=>asked.current,refresh};
}
