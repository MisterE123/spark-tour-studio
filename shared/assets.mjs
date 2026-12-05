// The asset inventory (issue #42, specs/assets/README.md section 4): every file a tour uses that is not a scene's
// own splat or collision, where each one is used, and the tour edits the Assets tab makes (replace, remove,
// rename) as pure functions over the project. The walk follows `allReferences` in shared/project.mjs place by
// place, so the inventory finds exactly the references publishing and validation follow (tests/assets.test.mjs
// checks that). No file system here: sizes, missing files and the not-used list come from the desktop side.
import {splatReference,collisionReference,objectSogReference} from './project.mjs';
import {publicationPages,generatedContentId} from './authoring.mjs';
import {normalizeContentReference,normalizeContentResource,isContentNavigationReference} from './rich-text.mjs';
import {brandingReferences} from './branding.mjs';

/**
 * The groups of the Assets tab, in their order (README 4.2); `assetGroups` in src/asset-text.ts has the same ids.
 * `scenes` holds the scenes' own files (`sceneFiles`), listed by the Assets tab but never edited by the functions here.
 */
export const ASSET_GROUPS=['scenes','objects','images','sounds','videos','docs','bgsplats','old'];
/** The background a removed background splat or panorama leaves: the editor's own "Solid color" default. */
export const PLAIN_BACKGROUND={type:'solid',color:'#0b151d'};
const NAME_LIMIT=200;

const isWeb=ref=>/^https?:\/\//i.test(ref);
function fileName(ref){
 let pathname=String(ref).split(/[?#]/)[0];
 if(isWeb(pathname)){try{pathname=new URL(pathname).pathname;}catch{/* keep it */}}
 try{pathname=decodeURIComponent(pathname);}catch{/* keep it encoded */}
 return pathname.split('/').filter(part=>part&&part!=='.');
}
const extensionOf=ref=>{const name=fileName(ref).at(-1)||'';const dot=name.lastIndexOf('.');return dot>0?name.slice(dot+1).toLowerCase():'';};
const IMAGE=new Set(['png','jpg','jpeg','webp','svg','gif','avif','ico']);
const SOUND=new Set(['mp3','wav','ogg','oga','m4a','aac','flac','opus','weba']);
const VIDEO=new Set(['mp4','webm','m4v','mov','ogv']);

/**
 * The group of a reference: from the place it is used in when that says it (an inspector object, a background
 * splat, a sound field, a picture field), else from its extension. Unknown kinds are documents.
 */
export function assetGroup(ref,kind=''){
 if(kind==='object')return 'objects';
 if(kind==='background-splat')return 'bgsplats';
 if(kind==='scene-sound'||kind==='view-sound')return 'sounds';
 if(['branding','cover','scene-picture','scene-stereo','view-stereo','background-panorama'].includes(kind))return 'images';
 if(kind==='html')return 'docs';
 const ext=extensionOf(ref);
 if(IMAGE.has(ext))return 'images';
 if(SOUND.has(ext))return 'sounds';
 if(VIDEO.has(ext))return 'videos';
 return 'docs';
}

// One rich-text document: the same nodes, marks and filter as `allReferences` (image nodes, and local links that
// are not navigation within the tour). Removing an image takes the node out; removing a link drops the mark.
function walkRichText(richText,emit){
 if(!richText?.doc)return;
 let index=0;
 const visit=(node,parent)=>{
  const image=node.type==='image'?normalizeContentResource(node.attrs?.src):'';
  if(image)emit(image,index++,'image',{set:value=>{node.attrs={...node.attrs,src:value};},clear:()=>parent&&{array:parent.content,item:node}});
  for(const mark of node.marks||[]){
   const link=mark.type==='link'?normalizeContentReference(mark.attrs?.href):'';
   if(link&&!isWeb(link)&&!isContentNavigationReference(link))emit(link,index++,'link',{set:value=>{mark.attrs={...mark.attrs,href:value};},clear:()=>({array:node.marks,item:mark,owner:node})});
  }
  for(const child of node.content||[])visit(child,node);
 };
 visit(richText.doc,null);
}

function firstBubble(project,pageId){
 for(const scene of project.scenes)for(const bubble of scene.hotspots)if(bubble.kind==='page'&&bubble.target===pageId)return {sceneId:scene.id,bubbleId:bubble.id};
 return {};
}

/**
 * Every place an asset is used, in `allReferences` order. `emit(ref, place, edit)` where `edit.set(value)` points
 * that place at another file and `edit.clear()` empties it as the field's own Clear does; a clear may return an
 * `{array,item}` to take out after the walk (rich text).
 */
function walkPlaces(p,hosting,emit){
 const out=(ref,place,edit)=>{if(ref&&!generatedContentId(p,ref))emit(ref,place,edit);};
 for(const field of ['logo','favicon','socialImage']){
  const value=p.branding?.[field];
  if(value)out(value,{key:'branding:'+field,kind:'branding',field},{set:v=>{p.branding[field]=v;},clear:()=>{p.branding[field]='';}});
 }
 out(p.cover,{key:'cover',kind:'cover',field:'cover'},{set:v=>{p.cover=v;},clear:()=>{p.cover='';}});
 for(const s of p.scenes){
  const bg=s.background;
  if(bg?.type==='splat'&&bg.source){
   let ref=bg.source;try{ref=splatReference(bg.source,hosting);}catch{/* allReferences would refuse it too; list it as stored */}
   out(ref,{key:`scene:${s.id}:background`,kind:'background-splat',sceneId:s.id,field:'background.source'},{set:v=>{s.background={...s.background,source:v};},clear:()=>{s.background={...PLAIN_BACKGROUND};}});
  }else if(bg?.type==='panorama'){
   out(bg.source,{key:`scene:${s.id}:background`,kind:'background-panorama',sceneId:s.id,field:'background.source'},{set:v=>{s.background={...s.background,source:v};},clear:()=>{s.background={...PLAIN_BACKGROUND};}});
  }
  if(s.thumbnailMode!=='starting-view')out(s.thumbnail,{key:`scene:${s.id}:picture`,kind:'scene-picture',sceneId:s.id,field:'thumbnail'},{set:v=>{s.thumbnail=v;},clear:()=>{s.thumbnail='';s.thumbnailMode='starting-view';}});
  // The stereo preview for VR cards (issue #21): a picture file of its own; Clear leaves the card its flat picture.
  out(s.stereoThumbnail,{key:`scene:${s.id}:stereo`,kind:'scene-stereo',sceneId:s.id,field:'stereoThumbnail'},{set:v=>{s.stereoThumbnail=v;},clear:()=>{delete s.stereoThumbnail;}});
  out(s.audio?.source,{key:`scene:${s.id}:sound`,kind:'scene-sound',sceneId:s.id,field:'audio.source'},{set:v=>{s.audio={...s.audio,source:v};},clear:()=>{delete s.audio;}});
  for(const v of s.viewpoints){
   // A view's stereo preview (issue #21): a picture file of its own, as the scene's; Clear leaves the view's card flat.
   out(v.stereoThumbnail,{key:`view:${s.id}:${v.id}:stereo`,kind:'view-stereo',sceneId:s.id,viewpointId:v.id,field:'stereoThumbnail'},{set:x=>{v.stereoThumbnail=x;},clear:()=>{delete v.stereoThumbnail;}});
   out(v.audio?.source,{key:`view:${s.id}:${v.id}:sound`,kind:'view-sound',sceneId:s.id,viewpointId:v.id,field:'audio.source'},{set:x=>{v.audio={...v.audio,source:x};},clear:()=>{delete v.audio;}});
   if(v.extendedDescription)walkRichText(v.extendedDescription.richText,(ref,n,node,edit)=>out(ref,{key:`view:${s.id}:${v.id}:text:${n}`,kind:'view-text',node,sceneId:s.id,viewpointId:v.id,field:'extendedDescription.richText'},edit));
  }
 }
 for(const published of publicationPages(p)){
  const page=p.pages.find(x=>x.id===published.id);if(!page)continue;
  const owner=firstBubble(p,page.id),at={pageId:page.id,...owner};
  if('objectSog' in published)out(objectSogReference(published.objectSog),{key:`page:${page.id}:object`,kind:'object',...at,field:'objectSog'},{set:v=>{page.objectSog=v;},clear:()=>{page.objectSog='';}});
  const html=normalizeContentResource(page.html);
  if(html){out(html,{key:`page:${page.id}:html`,kind:'html',...at,field:'html'},{set:v=>{page.html=v;},clear:()=>{page.html='';}});continue;}
  page.blocks.forEach((block,blockIndex)=>{
   if(block.type==='text'){
    if(block.richText)walkRichText(block.richText,(ref,n,node,edit)=>out(ref,{key:`page:${page.id}:block:${blockIndex}:text:${n}`,kind:'block-text',node,...at,blockIndex,field:'richText'},edit));
    return;
   }
   const ref=block.type==='link'?normalizeContentReference(block.url):normalizeContentResource(block.url);
   if(ref&&!isContentNavigationReference(ref)&&(block.type==='image'||!isWeb(ref)))out(ref,{key:`page:${page.id}:block:${blockIndex}`,kind:'block',blockType:block.type,...at,blockIndex,field:'url'},{set:v=>{block.url=v;},clear:()=>{block.url='';}});
  });
 }
}

/**
 * Every asset of the tour, in the order the tour first uses it: `{ref, group, web, places}`. A scene's own splat
 * and collision are not here (see `sceneFiles`): the Assets tab lists them in their own group, managed by the scene. The place keys are stable strings
 * (`branding:logo`, `cover`, `scene:{scene}:background|picture|stereo|sound`, `view:{scene}:{view}:sound`,
 * `view:{scene}:{view}:text:{n}`, `page:{page}:object|html`, `page:{page}:block:{i}`, `page:{page}:block:{i}:text:{n}`);
 * a page's places also carry the scene and bubble that open it, if any.
 */
export function assetPlaces(project,hosting={}){
 const byRef=new Map();
 walkPlaces(project,hosting,(ref,place)=>{
  let entry=byRef.get(ref);
  if(!entry)byRef.set(ref,entry={ref,group:assetGroup(ref,place.kind),web:isWeb(ref),places:[]});
  if(!entry.places.some(known=>known.key===place.key))entry.places.push(place);
 });
 return [...byRef.values()];
}

/** The scenes' own files: splat (`field: 'source'`, with the hosting override) and collision (`field: 'collider'`). */
export function sceneFiles(project,hosting={}){
 return project.scenes.flatMap(s=>{
  const files=[];
  const override=hosting.sceneUrls?.[s.id];
  try{const ref=splatReference(override||s.source,hosting,!!override);if(ref)files.push({sceneId:s.id,ref,field:'source',web:isWeb(ref)});}catch{/* an unusable address is not a file */}
  try{const ref=collisionReference(s.collider,hosting);if(ref)files.push({sceneId:s.id,ref,field:'collider',web:isWeb(ref)});}catch{/* as above */}
  return files;
 });
}

/**
 * Points every place that uses `oldRef` at `newRef`, in one pass (fields, blocks, rich-text images and links), and
 * moves its name with it. Mutates `project` (call it inside `change`). Returns the number of places changed.
 */
export function replaceReference(project,hosting,oldRef,newRef){
 if(!oldRef||!newRef||oldRef===newRef)return 0;
 let changed=0;
 walkPlaces(project,hosting||{},(ref,place,edit)=>{if(ref===oldRef){edit.set(newRef);changed++;}});
 if(changed&&project.assetNames?.[oldRef]!==undefined){
  if(project.assetNames[newRef]===undefined)project.assetNames[newRef]=project.assetNames[oldRef];
  delete project.assetNames[oldRef];
 }
 return changed;
}

/**
 * Takes `ref` out of every place that uses it, as each field's Clear does (README 4.5): an object or a block keeps
 * its bubble or block, empty; a custom page goes back to its blocks; a sound is removed; a background becomes
 * the plain colour; a scene picture goes back to the starting view's; a rich-text image leaves the text and a
 * link loses its mark. The name stays (the file is still listed, Not used). Mutates `project`; returns the places.
 */
export function removeReference(project,ref,hosting={}){
 const places=[],later=[];
 walkPlaces(project,hosting,(found,place,edit)=>{if(found!==ref)return;places.push(place);const take=edit.clear();if(take)later.push(take);});
 for(const {array,item,owner} of later){const i=array?.indexOf(item)??-1;if(i>=0)array.splice(i,1);if(owner&&!owner.marks?.length)delete owner.marks;}
 return places;
}

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/**
 * The name a file has before anyone renames it: its file name without the extension; a SOG folder or a custom
 * page by its folder; a picture Studio copied as `media/{uuid}.ext` (whose original name was not recorded) "Picture".
 */
export function defaultAssetName(ref){
 const parts=fileName(ref);
 let name=parts.at(-1)||String(ref);
 if(parts.length>1&&/^(?:lod-meta|meta)\.json$|^index\.html?$/i.test(name))return parts.at(-2);
 const dot=name.lastIndexOf('.');if(dot>0)name=name.slice(0,dot);
 if(UUID.test(name)&&parts.length>1&&parts.at(-2)==='media')return 'Picture';
 return name||String(ref);
}

/** The name shown in Studio: the one given in Studio (or recorded at import), else `defaultAssetName`. */
export function assetName(project,ref){return project.assetNames?.[ref]||defaultAssetName(ref);}

/**
 * Gives `ref` a name shown in Studio (README 4.8: the file keeps its own). An empty name, or the default one, takes
 * the entry out; the map goes when it is empty. Mutates `project`; returns the name now shown.
 */
export function setAssetName(project,ref,name){
 const value=String(name??'').trim().slice(0,NAME_LIMIT);
 const names={...project.assetNames};
 if(!value||value===defaultAssetName(ref))delete names[ref];else names[ref]=value;
 if(Object.keys(names).length)project.assetNames=names;else delete project.assetNames;
 return assetName(project,ref);
}

const same=(a,b)=>a.trim().toLocaleLowerCase()===b.trim().toLocaleLowerCase();
/**
 * The names to list, unique within each group (README 4.8): two files with the same name get "(2)", "(3)" in
 * list order; a name given in Studio is never changed. `items` is `[{ref, group}]` (the inventory, plus the
 * desktop's not-used files). Returns a `Map` from ref to name.
 */
export function listedNames(project,items){
 const names=new Map(),taken=new Map();
 const takenIn=group=>{if(!taken.has(group))taken.set(group,[]);return taken.get(group);};
 for(const {ref,group} of items){const given=project.assetNames?.[ref];if(given){names.set(ref,given);takenIn(group).push(given);}}
 for(const {ref,group} of items){
  if(names.has(ref))continue;
  const base=defaultAssetName(ref),used=takenIn(group);
  let name=base,n=2;while(used.some(other=>same(other,name)))name=`${base} (${n++})`;
  names.set(ref,name);used.push(name);
 }
 return names;
}

/**
 * Another asset of the same group already shown as `name` (README A42): its ref, or '' when the name is free.
 * `items` defaults to the tour's inventory; pass the listed items to include files that are not used.
 */
export function nameClash(project,ref,name,items=assetPlaces(project)){
 const group=items.find(item=>item.ref===ref)?.group??assetGroup(ref);
 const names=listedNames(project,items);
 for(const item of items){
  if(item.ref===ref||item.group!==group)continue;
  if(same(names.get(item.ref)??assetName(project,item.ref),String(name??'')))return item.ref;
 }
 return '';
}
