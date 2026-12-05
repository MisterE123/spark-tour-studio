// The Assets tab's list (issue #42, specs/assets/README.md 4.2-4.7): the scenes' own files (`sceneFiles`, the Scene
// files group), T1's inventory of the tour (`assetPlaces`) joined with T2's facts from the disk (`asset:facts`: sizes, missing, where, and the files no part of the tour uses), the
// names shown in Studio, and the files Undo can still bring back. Shared by the Assets tab, the Asset inspector and
// the asset fields, so they all list the same things under the same names.
import {useCallback,useEffect,useRef,useState} from 'react';
import type {AssetFact,AssetFacts,Hosting,Project} from './model';
import {assetGroup,assetPlaces,listedNames,sceneFiles,type AssetGroup,type AssetPlace} from '../shared/assets.mjs';
import {allReferences} from '../shared/project.mjs';
import {sogEntryType,splatEntryName} from '../shared/splat-format.mjs';
import {sceneThumbnail} from '../shared/viewpoints.mjs';
import {bubbleLabel,bubbleType} from '../shared/bubbles.mjs';
import {assetText,type RemoveLine} from './asset-text';
import type {AssetGlyphName} from './asset-icons';

/** GitHub refuses files over 100 MB (`oversizedFiles` in estimateWebsite); Cloudflare keeps files over 25 MB in its storage. Both limits are per FILE: a folder (a streamed SOG is many small files) is judged by its largest file, never its total. */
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
 /** Scene files only: what the file is, "Used by {scene}" (A53), and the (first) scene's picture for the row. */
 scene?:{kind:SceneFileKind;usedBy:string;picture?:string};
}
export type SceneFileKind='lod'|'meta'|'archive'|'rad'|'collision';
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

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const lastName=(path:string)=>path.split(/[\\/]/).filter(Boolean).at(-1)||'';
/**
 * A scene file's name (README 4.2): its file or folder name (a linked SOG folder's own folder, once the disk says
 * where it is); a folder Studio named with an id shows the scene's name instead, a collision "{scene} collision".
 */
export function sceneFileName(ref:string,kind:SceneFileKind,sceneName:string,fact?:AssetFact):string{
 const parts=ref.split(/[?#]/)[0].split('/').filter(Boolean).map(part=>{try{return decodeURIComponent(part);}catch{return part;}});
 const folderKind=kind==='lod'||kind==='meta';
 let name=(folderKind&&parts.length>1?parts.at(-2):parts.at(-1))||ref;
 if(folderKind&&fact?.where==='linked'&&fact.folder&&UUID.test(name))name=lastName(fact.folder)||name;
 const studioNamed=UUID.test(name)||UUID.test(parts.at(-2)||'')&&/^scene\./i.test(name);
 if(!studioNamed||!sceneName)return name;
 return kind==='collision'?assetText.sceneFiles.collisionName(sceneName):assetText.sceneFiles.name(sceneName);
}
const sceneFileKind=(ref:string,field:'source'|'collider'):SceneFileKind=>field==='collider'?'collision':(sogEntryType(splatEntryName(ref)||'') as SceneFileKind|undefined)||'rad';

/**
 * The Assets tab's items: the scenes' own files, the used ones from the tour, then the files the disk says no part of
 * the tour uses, then pending ones.
 */
export function buildInventory({project,hosting,facts,pending,known,keep,names:given,publishTo}:{project:Project;hosting:Hosting;facts:AssetFacts|null;pending:ReadonlyMap<string,PendingAsset>;known:ReadonlyMap<string,AssetGroup>;keep:ReadonlySet<string>;names:ReadonlyMap<string,string>;publishTo?:string|null}):AssetItem[]{
 const rows:Omit<AssetItem,'name'>[]=[],seen=new Set<string>(),sceneNames=new Map<string,string>();
 // GitHub's limit is per file: a folder is too large when its largest file is.
 const state=(group:AssetGroup,fact:AssetFact|undefined)=>({
  missing:!!fact?.missing,
  tooLarge:publishTo==='github'&&group!=='old'&&(fact?.largest??fact?.bytes??0)>GITHUB_FILE_LIMIT,
 });
 let files:ReturnType<typeof sceneFiles>=[];try{files=sceneFiles(project,hosting);}catch{}
 for(const file of files){
  const scene=project.scenes.find(s=>s.id===file.sceneId);if(!scene)continue;
  const place:AssetPlace={key:`scene:${scene.id}:${file.field}`,kind:file.field==='source'?'scene-splat':'scene-collision',sceneId:scene.id,field:file.field};
  const row=rows.find(r=>r.ref===file.ref);
  if(row){if(!row.places.some(p=>p.key===place.key))row.places.push(place);continue;}
  const fact=file.web?undefined:facts?.refs[file.ref],kind=sceneFileKind(file.ref,file.field);
  let picture:string|undefined;if(kind!=='collision')try{picture=sceneThumbnail(scene)||undefined;}catch{}
  rows.push({ref:file.ref,group:'scenes',web:file.web,places:[place],fact,...state('scenes',fact),undoKeep:false,scene:{kind,usedBy:'',...(picture?{picture}:{})}});
  seen.add(file.ref);sceneNames.set(file.ref,sceneFileName(file.ref,kind,scene.name,fact));
 }
 for(const entry of assetPlaces(project,hosting)){
  const fact=facts?.refs[entry.ref],row=rows.find(r=>r.ref===entry.ref);
  // A scene's splat also used as a background elsewhere stays one row, in Scene files.
  if(row){row.places.push(...entry.places);continue;}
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
 for(const row of rows)if(row.scene){
  const ids=[...new Set(row.places.filter(p=>p.kind==='scene-splat'||p.kind==='scene-collision').map(p=>p.sceneId))];
  row.scene.usedBy=assetText.sceneFiles.usedBy(project.scenes.find(s=>s.id===ids[0])?.name||'',ids.length);
 }
 const names=listedNames(namedProject(project,Object.fromEntries(given)),rows.filter(row=>row.group!=='scenes'));
 return rows.map(row=>({...row,name:sceneNames.get(row.ref)||names.get(row.ref)||row.ref}));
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
  case 'scene-splat':case 'scene-collision':return sceneName;
  case 'background-splat':case 'background-panorama':return p.background(sceneName);
  case 'scene-picture':return p.scenePicture(sceneName);
  case 'scene-stereo':return p.stereo(sceneName);
  case 'view-stereo':return p.viewStereo(sceneName,scene?.viewpoints.find(v=>v.id===place.viewpointId)?.name||'');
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
  case 'scene-splat':return 'photo';
  case 'scene-collision':return 'directions_walk';
  case 'background-splat':case 'background-panorama':return 'panorama';
  case 'scene-picture':case 'scene-stereo':case 'view-stereo':return 'image';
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
  case 'scene-stereo':return 'stereo';
  case 'view-stereo':return 'viewStereo';
  case 'branding':return 'branding';
  case 'block':return place.blockType==='image'?'imageBlock':'link';
  default:return 'link';
 }
}

/** A16, with the file's extension: "Object (.sog)"; a scene file as A52 says: "Streamed SOG · 5 detail levels". */
export function kindText(item:Pick<AssetItem,'ref'|'group'|'places'|'scene'|'fact'>):string{
 if(item.scene){
  const t=assetText.sceneFiles;
  switch(item.scene.kind){
   case 'lod':return t.streamed(item.fact?.levels||0);
   case 'meta':return t.folder;
   case 'archive':return t.single;
   case 'collision':return t.collision;
   default:return assetText.kinds.sceneFiles;
  }
 }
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
 * `reading` is true until the first answer for the open project (README 4.3: the list says so, and no number
 * looks final); later reads are quiet and keep the last answer. `failed`: that first read failed (Try again).
 */
export function useAssetFacts({project,hosting,path}:{project:Project;hosting:Hosting;path:string}){
 const [state,setState]=useState<{facts:AssetFacts|null;answered:number;failed:boolean}>({facts:null,answered:0,failed:false});
 const asked=useRef(0),live=useRef({project,hosting,path});live.current={project,hosting,path};
 const refresh=useCallback(async()=>{
  const studio=window.studio,{project,hosting,path}=live.current;
  if(!path||typeof studio?.assetFacts!=='function')return;
  const id=++asked.current;
  setState(s=>s.failed?{...s,failed:false}:s);
  try{const facts=await studio.assetFacts(project,hosting);if(id===asked.current&&live.current.path===path&&facts)setState({facts,answered:id,failed:false});}
  // The list keeps its last answer; without one, it says the read failed.
  catch{if(id===asked.current&&live.current.path===path)setState(s=>s.facts?s:{...s,failed:true});}
 },[]);
 // The set of files the tour uses: a change there (a file added, replaced or removed, Undo) asks again.
 let key='';try{key=path+'\n'+[...new Set(allReferences(project,hosting))].sort().join('\n');}catch{key=path+'\n'+JSON.stringify(project.pages.map(p=>p.objectSog))}
 useEffect(()=>{setState({facts:null,answered:asked.current,failed:false});},[path]);
 useEffect(()=>{if(!path)return;const timer=window.setTimeout(()=>void refresh(),200);return()=>window.clearTimeout(timer);},[key,refresh]);
 useEffect(()=>{const focus=()=>void refresh();window.addEventListener('focus',focus);return()=>window.removeEventListener('focus',focus);},[refresh]);
 const reading=!!path&&!state.facts&&!state.failed&&typeof window.studio?.assetFacts==='function';
 return {facts:state.facts,answered:state.answered,reading,failed:!state.facts&&state.failed,asked:()=>asked.current,refresh};
}
