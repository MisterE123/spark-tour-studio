'use strict';
// Warnings before publishing (issue #44): scene pictures (and stereo previews, issue #21) and collision that visitors will not get.
// The files come from collectTourFiles, the one list Validate project reads too; pictures are also opened to see
// that they are images. Nothing here blocks a publish: publishedTour leaves out what cannot be shown.
const fs=require('node:fs/promises'),path=require('node:path');
const {collectTourFiles}=require('./tour-files.cjs');
const {sourcePath}=require('./export.cjs');
const remote=ref=>/^[a-z][a-z0-9+.-]*:/i.test(String(ref||''));

async function exists(file){try{await fs.stat(file);return true;}catch{return false;}}
// 'missing': the folder is there, the file is not. 'moved': the reference is an old form, or its folder is gone too.
async function classify(ref,error,projectRoot,sources){
 let file;
 try{file=sourcePath(ref,projectRoot,sources);}catch{return 'moved';}
 if(error?.code==='ENOENT'||!await exists(file))return await exists(path.dirname(file))?'missing':'moved';
 return 'unreadable';
}
// 'missing': the collision file, or the binary a voxel collision keeps beside it, is not there; otherwise 'unreadable'.
async function colliderState(ref,error,projectRoot,sources){
 if(error?.code==='ENOENT')return 'missing';
 let file;try{file=sourcePath(ref,projectRoot,sources);}catch{return 'missing';}
 if(!await exists(file))return 'missing';
 if(/\.voxel\.json(?:[?#]|$)/i.test(ref))try{if(!await exists(await require('./voxel-collision.cjs').voxelBinPath(file)))return 'missing';}catch{}
 return 'unreadable';
}
async function head(file,bytes=512){const handle=await fs.open(file,'r');try{const buffer=Buffer.alloc(bytes);const {bytesRead}=await handle.read(buffer,0,bytes,0);return buffer.subarray(0,bytesRead);}finally{await handle.close();}}

/** {files: {[reference]: 'missing'|'moved'|'unreadable'}} for the scene pictures and collision files of the tour. */
async function readinessFiles({projectRoot,project,hosting={},sources={},signal}){
 const {collisionReference}=await import('../shared/project.mjs'),{imageKind}=await import('../shared/publish-readiness.mjs');
 const root=path.resolve(projectRoot);
 const pictures=new Set(project.scenes.flatMap(s=>[s.thumbnailMode==='starting-view'?'':s.thumbnail,s.stereoThumbnail,...s.viewpoints.map(v=>v.stereoThumbnail)]).filter(ref=>ref&&!remote(ref)));
 const colliders=new Set(project.scenes.map(s=>collisionReference(s.collider||'',hosting)).filter(ref=>ref&&!remote(ref)));
 const inventory=await collectTourFiles({projectRoot:root,project,hosting,sources,resolveHosting:true,signal});
 const files={};
 for(const item of inventory.failed)if(pictures.has(item.ref)||colliders.has(item.ref))files[item.ref]=pictures.has(item.ref)?await classify(item.ref,item.error,root,sources):await colliderState(item.ref,item.error,root,sources);
 for(const ref of pictures){
  if(files[ref])continue;
  try{if(!imageKind(await head(sourcePath(ref,root,sources))))files[ref]='unreadable';}
  catch(error){files[ref]=await classify(ref,error,root,sources);}
 }
 return {files,inventory};
}
/** The warning lines (shared/publish-readiness.mjs sceneReadiness). */
async function tourReadiness(options){
 const {sceneReadiness}=await import('../shared/publish-readiness.mjs');
 const {files}=await readinessFiles(options);
 return {lines:sceneReadiness(options.project,options.hosting,files)};
}
/** The tour as it is published: what cannot be shown is left out, the rest is unchanged. */
async function publishedTour(options){
 const {sceneReadiness,publishedWithout}=await import('../shared/publish-readiness.mjs');
 const {files}=await readinessFiles(options);
 return {project:publishedWithout(options.project,options.hosting,files),lines:sceneReadiness(options.project,options.hosting,files)};
}
module.exports={readinessFiles,tourReadiness,publishedTour};
