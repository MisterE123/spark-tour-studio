import {adoptFramedStartingView} from './scene-view.mjs';
import {richTextReferences,normalizeContentReference,normalizeContentResource} from './rich-text.mjs';

// Only generated pages have a predictable project-relative address. Custom
// HTML stays opaque: its scripts and links are not interpreted as tour actions.
export function generatedContentId(project,reference){
 reference=normalizeContentReference(reference);if(!reference)return;
 const match=/^(?:\.\/)?pages\/([^/?#]+)\.html(?:[?#].*)?$/.exec(reference);if(!match)return;
 let id;try{id=decodeURIComponent(match[1]);}catch{return;}
 if(!/^[a-zA-Z0-9_-]+$/.test(id))return;
 return project.pages.some(page=>page.id===id&&!normalizeContentResource(page.html))?id:undefined;
}
function richLinks(value){return value?richTextReferences(value).filter(ref=>ref.kind==='link').map(ref=>ref.ref):[];}
function contentLinks(page){return normalizeContentResource(page.html)?[]:page.blocks.flatMap(block=>block.type==='text'?richLinks(block.richText):block.type==='link'||block.type==='embed'?[normalizeContentReference(block.url)].filter(Boolean):[]);}
export function bubblePageIds(project){return new Set(project.scenes.flatMap(scene=>scene.hotspots.filter(bubble=>bubble.kind==='page').map(bubble=>bubble.target)).filter(Boolean));}
function contentRoots(project){return [
 ...bubblePageIds(project),
 ...project.scenes.flatMap(scene=>scene.viewpoints.flatMap(view=>richLinks(view.extendedDescription?.richText).map(ref=>generatedContentId(project,ref))))
 ].filter(Boolean);}
function reachableContent(project,roots){
 const pages=new Map(project.pages.map(page=>[page.id,page])),seen=new Set(),pending=[...roots];
 while(pending.length){const id=pending.pop(),page=pages.get(id);if(!page||seen.has(id))continue;seen.add(id);for(const ref of contentLinks(page)){const next=generatedContentId(project,ref);if(next&&!seen.has(next))pending.push(next);}}
 return seen;
}
function pruneContent(project,candidates){
 // Keep unrelated legacy content, including its links into candidate pages.
 // Deleting authoring records must never delete files from the project folder.
 const keep=reachableContent(project,[...contentRoots(project),...project.pages.filter(page=>!candidates.has(page.id)).map(page=>page.id)]);
 // Retained local HTML may contain ordinary links into generated pages. It is
 // safer to retain records than guess at dependencies hidden in HTML/scripts.
 const opaqueLink=ref=>{if(!ref||/^https?:\/\//i.test(ref)||ref.startsWith('#')||generatedContentId(project,ref))return false;try{return /\.html?$/i.test(decodeURIComponent(ref.split(/[?#]/)[0]));}catch{return true;}};
 if(project.pages.some(page=>keep.has(page.id)&&(page.html||contentLinks(page).some(opaqueLink)))||project.scenes.some(scene=>scene.viewpoints.some(view=>richLinks(view.extendedDescription?.richText).some(opaqueLink))))return;
 project.pages=project.pages.filter(page=>!candidates.has(page.id)||keep.has(page.id));
}
// Pure authoring operations keep IDs and inbound links consistent and undoable.
export function deleteScene(project,id){
 const deleted=project.scenes.find(scene=>scene.id===id);if(!deleted)return;
 const candidates=new Set(deleted.hotspots.filter(bubble=>bubble.kind==='page').map(bubble=>bubble.target));
 project.scenes=project.scenes.filter(s=>s.id!==id);
 for(const scene of project.scenes)scene.hotspots=scene.hotspots.filter(h=>!(h.kind==='scene'&&h.target===id));
 for(const s of project.scenes)for(const v of s.viewpoints)if(v.extendedDescription)v.extendedDescription.links=v.extendedDescription.links.filter(link=>link.sceneId!==id);
 if(project.startScene===id)project.startScene=project.scenes[0]?.id||'';
 pruneContent(project,candidates);
}
export function deleteViewpoint(project,sceneId,id){
 const scene=project.scenes.find(s=>s.id===sceneId);if(!scene||scene.viewpoints.length<2)return;
 scene.viewpoints=scene.viewpoints.filter(v=>v.id!==id);const fallback=scene.viewpoints[0].id;
 if(scene.entry===id)scene.entry=fallback;if(scene.walkStart===id)scene.walkStart=fallback;
 scene.hotspots=scene.hotspots.filter(h=>!(h.kind==='viewpoint'&&h.target===id));
 for(const s of project.scenes)for(const v of s.viewpoints)for(const link of v.extendedDescription?.links||[])if(link.sceneId===sceneId&&link.viewpointId===id)delete link.viewpointId;
 for(const s of project.scenes)for(const h of s.hotspots)if(h.kind==='scene'&&h.target===sceneId&&h.viewpoint===id)delete h.viewpoint;
}
/** Moves a scene to index `to` of the tour order (the visitor's scene card numbers). Returns whether it moved. */
export function moveScene(project,id,to){
 const from=project.scenes.findIndex(s=>s.id===id);if(from<0||!Number.isInteger(to))return false;
 const target=Math.max(0,Math.min(project.scenes.length-1,to));if(target===from)return false;
 const [scene]=project.scenes.splice(from,1);project.scenes.splice(target,0,scene);return true;
}
export function reorder(items,id,direction){const index=items.findIndex(x=>x.id===id),to=index+direction;if(index>=0&&to>=0&&to<items.length)[items[index],items[to]]=[items[to],items[index]];}
function sharedBubbleContent(project,bubble,id){
 return project.scenes.some(scene=>scene.hotspots.some(h=>h!==bubble&&h.kind==='page'&&h.target===id));
}
export function ensureBubbleContent(project,sceneId,bubbleId,sourceId){
 const bubble=project.scenes.find(s=>s.id===sceneId)?.hotspots.find(h=>h.id===bubbleId);if(!bubble)return;
 const current=bubble.kind==='page'?project.pages.find(p=>p.id===bubble.target):undefined;
 const base='content-'+bubbleId,previous=project.pages.find(p=>p.id===base);
 let content=!sourceId&&(current||previous&&!sharedBubbleContent(project,bubble,base)&&previous);
 if(!content){
  const source=project.pages.find(p=>p.id===sourceId);
  const own=current&&!sharedBubbleContent(project,bubble,current.id)?current:undefined;
  let id=own?.id||base;
  if(!own){let suffix=2;while(project.pages.some(p=>p.id===id))id=base+'-'+suffix++;}
  content=source?{...structuredClone(source),id}:{id,title:bubble.label,html:'',blocks:[{type:'text',text:'',url:''}]};
  if(own)project.pages[project.pages.indexOf(own)]=content;else project.pages.push(content);
 }
 content.title=bubble.label;bubble.kind='page';bubble.target=content.id;delete bubble.viewpoint;return content;
}
/** @param {'page'|'object'|'scene'|'viewpoint'} type */
export function setBubbleType(project,sceneId,bubbleId,type){
 const bubble=project.scenes.find(scene=>scene.id===sceneId)?.hotspots.find(h=>h.id===bubbleId);if(!bubble)return;
 if(type==='scene'||type==='viewpoint'){
  if(bubble.kind!==type){bubble.kind=type;bubble.target='';delete bubble.viewpoint;}
  return;
 }
 const current=bubble.kind==='page'?project.pages.find(page=>page.id===bubble.target):undefined;
 if(current&&(current.objectSog!==undefined)===(type==='object'))return current;
 if(!bubble.label)bubble.label=type==='object'?'New object inspector':'New bubble';
 const content=ensureBubbleContent(project,sceneId,bubbleId,current&&sharedBubbleContent(project,bubble,current.id)?current.id:undefined);
 if(type==='object')content.objectSog??='';else delete content.objectSog;
 return content;
}
export function copyBubbleContent(project,sceneId,bubbleId,sourceId){
 const bubble=project.scenes.find(scene=>scene.id===sceneId)?.hotspots.find(h=>h.id===bubbleId);
 if(bubble?.kind!=='page'||!project.pages.some(page=>page.id===sourceId))return;
 const objectSog=project.pages.find(page=>page.id===bubble.target)?.objectSog;
 const content=ensureBubbleContent(project,sceneId,bubbleId,sourceId);
 if(objectSog===undefined)delete content.objectSog;else content.objectSog=objectSog;
 return content;
}
export function addContentBubble(project,sceneId,id,position){
 const scene=project.scenes.find(s=>s.id===sceneId);if(!scene)return;
 scene.hotspots.push({id,label:'New bubble',position,kind:'page',target:'',createdAt:Date.now()});ensureBubbleContent(project,sceneId,id);
}
export function removeBubble(project,sceneId,id){
 const scene=project.scenes.find(s=>s.id===sceneId),bubble=scene?.hotspots.find(h=>h.id===id);if(!scene||!bubble)return;
 scene.hotspots=scene.hotspots.filter(h=>h.id!==id);
 if(bubble.kind==='page')pruneContent(project,new Set([bubble.target]));
}

export function renameBubble(project,sceneId,id,label){
 const bubble=project.scenes.find(s=>s.id===sceneId)?.hotspots.find(h=>h.id===id);if(!bubble)return;
 bubble.label=label;if(bubble.kind!=='page')return;
 const shared=sharedBubbleContent(project,bubble,bubble.target);
 ensureBubbleContent(project,sceneId,id,shared?bubble.target:undefined);
}

// Repair the pre-inline-content workflow without guessing at broken explicit links.
// Stable content IDs win; a unique, unclaimed title recovers older empty references.
export function normalizeBubbleContent(project){
 const claimed=new Set(project.scenes.flatMap(s=>s.hotspots.filter(h=>h.kind==='page'&&h.target).map(h=>h.target)));
 for(const scene of project.scenes)for(const bubble of scene.hotspots){
  if(bubble.kind!=='page'||project.pages.some(p=>p.id===bubble.target))continue;
  let content=project.pages.find(p=>p.id==='content-'+bubble.id);
  if(!content&&!bubble.target){const matches=project.pages.filter(p=>p.title===bubble.label&&!claimed.has(p.id));if(matches.length===1)content=matches[0];}
  if(content){bubble.target=content.id;claimed.add(content.id);continue;}
  if(bubble.target)continue;
  let id='content-'+bubble.id,index=2;while(project.pages.some(p=>p.id===id))id='content-'+bubble.id+'-'+index++;
  project.pages.push({id,title:bubble.label,html:'',blocks:[]});bubble.target=id;claimed.add(id);
 }
 return project;
}
export function usedContent(project){
 const targets=reachableContent(project,contentRoots(project)),active=project.pages.filter(page=>targets.has(page.id));
 const local=ref=>ref&&!/^https?:\/\//i.test(ref)&&!ref.startsWith('#');
 const opaqueLink=ref=>{if(!local(ref)||generatedContentId(project,ref))return false;try{return /\.html?$/i.test(decodeURIComponent(ref.split(/[?#]/)[0]));}catch{return true;}};
 // An active local HTML page may link to any generated page, including records
 // deliberately retained by cleanup. Keep their data and media in exports and
 // file inventories too; opaque HTML/scripts are not a complete dependency graph.
 if(active.some(page=>local(normalizeContentResource(page.html))||contentLinks(page).some(opaqueLink))||project.scenes.some(scene=>scene.viewpoints.some(view=>richLinks(view.extendedDescription?.richText).some(opaqueLink))))return [...project.pages];
 return active;
}
// Direct HTML links still open retained stories. Only a bubble can open their
// object inspector, so dormant object selections belong to the authoring copy.
export function publicationPages(project){
 const active=bubblePageIds(project);
 return usedContent(project).map(page=>{
  if(active.has(page.id)||page.objectSog===undefined)return page;
  const {objectSog,...story}=page;
  return story;
 });
}

// A conversion result only commits after it is complete. Re-import changes the
// source on the current scene object, so edits made during conversion survive.
export function applySceneImport(project,job){
 if(job.state!=='completed'||!job.result?.source)return {status:'ignored'};
 if(job.replaceSceneId){
  const scene=project.scenes.find(s=>s.id===job.replaceSceneId);
  if(!scene)return {status:'discarded',message:`${job.name}: the scene was deleted while importing.`};
  if(scene.source===job.result.source)return {status:'already'};
  if(job.expectedSource!==undefined&&scene.source!==job.expectedSource)return {status:'discarded',message:`${scene.name}: its source changed while importing. The generated splat was kept without replacing the scene.`};
  scene.source=job.result.source;
  // The importer framed its own new starting view from the new files' bounds
  // (issue #43). Use it only while this scene has the untouched generic view.
  adoptFramedStartingView(scene,job.result);
  return {status:'replaced',sceneId:scene.id,source:scene.source};
 }
 if(project.scenes.some(s=>s.id===job.result.id))return {status:'already'};
 project.scenes.push(structuredClone(job.result));if(!project.startScene)project.startScene=job.result.id;
 return {status:'added',sceneId:job.result.id};
}

export function applyQueuedImport(project,job){
 const target=job.objectTarget;
 if(!target)return applySceneImport(project,job);
 if(job.state!=='completed'||!job.result?.source)return {status:'ignored'};
 const scene=project.scenes.find(item=>item.id===target.sceneId);
 const bubble=scene?.hotspots.find(item=>item.id===target.bubbleId);
 const page=project.pages.find(item=>item.id===target.pageId);
 if(bubble?.kind!=='page'||bubble.target!==target.pageId||page?.objectSog===undefined){
  return {status:'discarded',message:`${job.name}: this bubble no longer inspects that object. The converted file is in the project.`};
 }
 if(page.objectSog===job.result.source)return {status:'already'};
 if(page.objectSog!==target.expectedSource){
  return {status:'discarded',message:`${job.name}: the object file changed during conversion. The converted file is in the project.`};
 }
 page.objectSog=job.result.source;
 return {status:'object'};
}

// Keep an explicitly edited source effective when delivery has a scene
// override. Native file relinks are project-local even with a CDN asset base.
export function setSceneSource(project,hosting,sceneId,source,local=false){
 const scene=project.scenes.find(s=>s.id===sceneId);if(!scene)return false;
 let otherBase=false;if(local){const base='https://spark-tour.local/project/';try{otherBase=new URL('asset.rad',new URL(hosting.assetBaseUrl||'./',base)).href!==new URL('asset.rad',base).href;}catch{otherBase=true;}}
 if(hosting.sceneUrls?.[sceneId]||otherBase)hosting.sceneUrls={...hosting.sceneUrls,[sceneId]:source};
 scene.source=source;return true;
}

export function duplicateBubble(project,sceneId,id,newId){
 const scene=project.scenes.find(s=>s.id===sceneId),source=scene?.hotspots.find(h=>h.id===id);if(!source)return;
 const copy={...structuredClone(source),id:newId,createdAt:Date.now()};
 if(copy.kind==='page')copy.label=copy.label+' copy';scene.hotspots.push(copy);
 if(copy.kind==='page')ensureBubbleContent(project,sceneId,newId,source.target);
 return copy;
}
export function duplicateViewpoint(project,sceneId,id,newId){
 const scene=project.scenes.find(s=>s.id===sceneId),source=scene?.viewpoints.find(v=>v.id===id);if(!source)return;
 const copy={...structuredClone(source),id:newId,name:source.name+' copy'};delete copy.creationOrder;scene.viewpoints.push(copy);return copy;
}
export function duplicateScene(project,id,newId,makeId){
 const source=project.scenes.find(s=>s.id===id);if(!source)return;
 const copy={...structuredClone(source),id:newId,name:source.name+' copy'},views=new Map();
 for(const view of copy.viewpoints){const next=makeId();views.set(view.id,next);view.id=next;}
 copy.entry=views.get(copy.entry)||'';copy.walkStart=views.get(copy.walkStart)||'';
 for(const bubble of copy.hotspots){bubble.id=makeId();bubble.createdAt=Date.now();if(bubble.kind==='viewpoint')bubble.target=views.get(bubble.target)||bubble.target;if(bubble.kind==='scene'&&bubble.target===id){bubble.target=newId;if(bubble.viewpoint)bubble.viewpoint=views.get(bubble.viewpoint)||bubble.viewpoint;}}
 project.scenes.push(copy);for(const bubble of copy.hotspots)if(bubble.kind==='page')ensureBubbleContent(project,newId,bubble.id,bubble.target);
 return copy;
}
