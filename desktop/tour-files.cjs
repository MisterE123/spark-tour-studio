const fs=require('node:fs/promises'),path=require('node:path');
const {contained,privateStateFile}=require('./server.cjs');
const {sourcePath,radMeta,radCompanion}=require('./export.cjs');
const {localReference}=require('./asset-paths.cjs');
const {sogFiles,sogKind}=require('./sogs.cjs');
const remote=ref=>/^https?:\/\//i.test(ref);
const ignored=name=>privateStateFile(name)||name.split(/[\\/]/).some(part=>part.startsWith('.')||['node_modules','collision-logs','conversion-logs'].includes(part))||/\.(exe|zip|ply|ckpt|safetensors|log|pem|key|pfx|p12)$/i.test(name);
function assetPath(root,name){if(!name||name.includes('\0')||name.includes('\\')||name.split('/').some(p=>p==='..'||p==='.git'))throw Error('Invalid tour asset path.');const target=path.resolve(root,name);if(!contained(root,target)||ignored(name))throw Error('Asset cannot be included in tour history: '+name);return target;}
async function safeParents(root,file){let current=file;while(contained(root,current)&&current!==root){try{if((await fs.lstat(current)).isSymbolicLink())throw Error('Symbolic links cannot be used for versioned tour files.');}catch(error){if(error.code!=='ENOENT')throw error;}current=path.dirname(current);}}
async function collectTourFiles({projectRoot,project,hosting={},sources={},resolveHosting=false,includeDormantObjects=false,virtualTextures,signal,onFile}){
 signal?.throwIfAborted();
 const {allReferences,splatReference,collisionReference,objectSogReference}=await import('../shared/project.mjs');const root=path.resolve(projectRoot),files=new Map(),missing=[],failed=[],remoteRefs=new Set(),prefixes=new Set();
 const delivery=resolveHosting?hosting:{},radRefs=new Set(project.scenes.flatMap(s=>[splatReference(resolveHosting&&hosting.sceneUrls?.[s.id]||s.source,delivery,resolveHosting&&!!hosting.sceneUrls?.[s.id]),s.background?.type==='splat'?splatReference(s.background.source,delivery):'']).filter(Boolean));
 const {normalizeContentResource,richTextReferences}=await import('../shared/rich-text.mjs'),{publicationPages,generatedContentId}=await import('../shared/authoring.mjs');const htmlRefs=new Set(),pages=publicationPages(project),objectRefs=new Set(pages.map(page=>objectSogReference(page.objectSog)).filter(Boolean));
 const required=new Set(allReferences(project,delivery)),references=new Set(required);
 // History can retain an inspector asset for an inactive authoring page. A
 // dormant draft should still be saveable when its asset is missing or invalid.
 if(includeDormantObjects)for(const page of project.pages){const ref=objectSogReference(page.objectSog);if(ref&&!required.has(ref)){objectRefs.add(ref);references.add(ref);}}
 const htmlReference=(value,custom=false)=>{const ref=normalizeContentResource(value);if(!ref||remote(ref)||generatedContentId(project,ref))return;try{if(custom||/\.html?$/i.test(localReference(ref).path))htmlRefs.add(ref);}catch{}};
 const richHtml=value=>{if(value)for(const link of richTextReferences(value))if(link.kind==='link')htmlReference(link.ref);};
 // Opaque local documents need their containing asset directory regardless of
 // whether they open from a bubble page, a structured link/embed or a view.
 for(const page of pages){const html=normalizeContentResource(page.html);if(html){htmlReference(html,true);continue;}for(const block of page.blocks){if(block.type==='text')richHtml(block.richText);else if(block.type==='link'||block.type==='embed')htmlReference(block.url);}}
 for(const scene of project.scenes)for(const view of scene.viewpoints)richHtml(view.extendedDescription?.richText);
 const collisionRefs=new Set(project.scenes.map(s=>collisionReference(s.collider,delivery)).filter(ref=>/\.collision\.json(?:[?#]|$)/i.test(ref)));
 // A voxel collider is a pair of files; the reference names the JSON and the binary sits beside it.
 const voxelRefs=new Set(project.scenes.map(s=>collisionReference(s.collider,delivery)).filter(ref=>/\.voxel\.json(?:[?#]|$)/i.test(ref)));
 const put=async(name,source)=>{signal?.throwIfAborted();assetPath(root,name);await safeParents(root,path.resolve(root,name));const virtual=virtualTextures?.get(source);if(virtual!==undefined){if(!/\.(?:radc|webp|jpe?g|png|avif|gif|mp4|webm|mp3|ogg|wav|glb)$/i.test(name)||!Number.isSafeInteger(virtual)||virtual<1)throw Error('Invalid retained SOG texture.');files.set(name,{path:name,source,bytes:virtual});return;}const stat=await fs.stat(source);if(!stat.isFile())throw Error('Asset is not a file: '+name);files.set(name,{path:name,source,bytes:stat.size});onFile?.(files.size);};
 const walk=async(dir,target)=>{for(const entry of await fs.readdir(dir,{withFileTypes:true})){const name=path.posix.join(target,entry.name);if(ignored(name))continue;const from=path.join(dir,entry.name);if(entry.isSymbolicLink())throw Error('Custom content contains a symbolic link: '+name);if(entry.isDirectory())await walk(from,name);else if(entry.isFile())await put(name,from);}};
 for(const ref of references){
  signal?.throwIfAborted();
  if(remote(ref)){remoteRefs.add(ref);continue;}
  let name=ref;
  try{
   name=localReference(ref).path;
   const source=sourcePath(ref,root,sources);if(objectRefs.has(ref))await sogFiles(source,{archiveOnly:true});await put(name,source);
   for(const prefix of Object.keys(sources))if(name.startsWith(prefix+'/'))prefixes.add(prefix);
   if(htmlRefs.has(ref))await walk(path.dirname(source),path.posix.dirname(name));
   if(collisionRefs.has(ref)){const api=require('./paged-collision.cjs'),manifest=await api.validateLocalManifest(source);for(const entry of api.entries(manifest)){const to=path.posix.join(path.posix.dirname(name),api.relativeAsset(entry.url)),from=path.resolve(path.dirname(source),entry.url);await put(to,from);}}
   if(voxelRefs.has(ref)){const local=await require('./voxel-collision.cjs').validateLocalVoxel(source);await put(path.posix.join(path.posix.dirname(name),local.binName),local.binPath);}
   if(objectRefs.has(ref))continue;
   if(radRefs.has(ref)&&sogKind(source)){const graph=await sogFiles(source,{virtualTextures});for(const file of graph.files){if(!file.path)continue;await put(path.posix.join(path.posix.dirname(name),file.path),file.source);}}
   else if(radRefs.has(ref)){const meta=await radMeta(source);for(const chunk of meta.chunks){if(!chunk.filename)continue;const companion=await radCompanion(source,chunk.filename,virtualTextures),to=path.posix.join(path.posix.dirname(name),companion.path);await put(to,companion.source);}}
  }catch(error){signal?.throwIfAborted();if(required.has(ref)){missing.push(name+': '+error.message);failed.push({ref,name,error});}}
 }
 // `failed`: the same entries as `missing`, with the reference and the error, for the publish warnings (issue #44).
 lastCounts.set(root,files.size);
 return {files:[...files.values()],missing,failed,remoteCount:remoteRefs.size,prefixes:[...prefixes]};
}
// How many files the last full read of each project's tour found: the total a later read counts towards, so a
// long check shows "{done} of {total} files" (README 5.2). Kept in memory only.
const lastCounts=new Map();
/** A counter for a read of the tour's files: calls `progress({text, checked, toCheck})` at most four times a second,
 *  never above the total and never lower than before. No total known yet (the first read): nothing is said. */
function fileCounter(projectRoot,progress,text,total=lastCounts.get(path.resolve(projectRoot))||0){
 let shown=0,last=0;
 return done=>{if(!total||!progress)return;const now=Date.now(),value=Math.min(done,total);if(value<=last||now-shown<250&&value<total)return;shown=now;last=value;progress({text,checked:value,toCheck:total});};
}
async function viewerBytes(dist){
 const entries=new Set(['index.html']),manifest=JSON.parse(await fs.readFile(path.join(dist,'.vite/manifest.json'),'utf8')),visited=new Set();
 const visit=key=>{if(visited.has(key))return;visited.add(key);const entry=manifest[key];if(!entry)throw Error('Missing viewer build entry.');for(const file of [entry.file,...entry.css||[],...entry.assets||[]])entries.add(file);for(const dependency of [...entry.imports||[],...entry.dynamicImports||[]])visit(dependency);};visit('index.html');
 let total=0;for(const name of entries)total+=(await fs.stat(path.join(dist,name))).size;
 const walk=async dir=>{for(const entry of await fs.readdir(dir,{withFileTypes:true})){const file=path.join(dir,entry.name);if(entry.isDirectory())await walk(file);else if(entry.isFile())total+=(await fs.stat(file)).size;}};for(const folder of ['licenses','performance-spec'])try{await walk(path.join(dist,folder));}catch(error){if(error.code!=='ENOENT')throw error;}return total;
}
async function estimateWebsite(options){const {renderPage}=await import('../shared/project.mjs'),{publicationPages}=await import('../shared/authoring.mjs');const inventory=await collectTourFiles({...options,resolveHosting:true}),pages=publicationPages(options.project);const configBytes=Buffer.byteLength(JSON.stringify({...options.project,pages}))+Buffer.byteLength(JSON.stringify(options.hosting||{}))+pages.filter(p=>!p.html).reduce((sum,p)=>sum+Buffer.byteLength(renderPage(p)),0);const runtimeBytes=options.dist?await viewerBytes(options.dist):0;const bytes=inventory.files.reduce((sum,f)=>sum+f.bytes,configBytes+runtimeBytes);return {bytes,limit:1000000000,overPagesLimit:bytes>1000000000,files:inventory.files.length,remoteCount:inventory.remoteCount,missing:inventory.missing,oversizedFiles:inventory.files.filter(f=>f.bytes>104857600).map(({path,bytes})=>({path,bytes})),largeFiles:inventory.files.filter(f=>f.bytes>26214400).map(({path,bytes})=>({path,bytes}))};}

// ---- Fingerprint (README 5.7, task C) ----
const crypto=require('node:crypto');
function stable(value){if(Array.isArray(value))return '['+value.map(stable).join(',')+']';if(value&&typeof value==='object'){return '{'+Object.keys(value).filter(key=>value[key]!==undefined).sort().map(key=>JSON.stringify(key)+':'+stable(value[key])).join(',')+'}';}return JSON.stringify(value)??'null';}
// A file's content hash, reused while its size and modification time still match.
function createHashCache(){
 const entries=new Map(),stats={reads:0,reuses:0};
 return {stats,entries,async hash(file){const stat=await fs.stat(file),known=entries.get(file);if(known&&known.bytes===stat.size&&known.mtimeMs===stat.mtimeMs){stats.reuses++;return known.hash;}const hash=crypto.createHash('sha256');await new Promise((ok,fail)=>{require('node:fs').createReadStream(file).on('data',chunk=>hash.update(chunk)).on('error',fail).on('end',ok);});stats.reads++;const value=hash.digest('hex');entries.set(file,{bytes:stat.size,mtimeMs:stat.mtimeMs,hash:value});return value;}};
}
async function usedFiles(options){const {projectRoot,project,hosting={},sources={},signal,inventory,onFile}=options;return inventory||collectTourFiles({projectRoot,project,hosting,sources,resolveHosting:true,signal,onFile});}
// Same on two computers for the same tour and files: the tour and hosting data and the sorted list of used local
// files by published path and size. No folder outside the project, no times. With `hashes`, content hashes are
// added (reused through the cache while size and time match); by default no file is read.
async function fingerprint(options){
 const {project,hosting={},hashes=null}=options,inventory=await usedFiles(options);
 const files=inventory.files.map(file=>({path:file.path,bytes:file.bytes,source:file.source})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 const list=[];for(const file of files)list.push(hashes?[file.path,file.bytes,await hashes.hash(file.source)]:[file.path,file.bytes]);
 const value=crypto.createHash('sha256').update(stable({tour:project,hosting,files:list,missing:inventory.missing.length?inventory.missing.map(name=>name.split(':')[0]).sort():undefined})).digest('hex');
 return {fingerprint:value,files:files.length,bytes:files.reduce((sum,file)=>sum+file.bytes,0),missing:inventory.missing,remoteCount:inventory.remoteCount};
}
// True when any used file was modified after `time` (a Date, a number of milliseconds or an ISO string).
async function changedSince(options){
 const limit=options.time instanceof Date?options.time.getTime():typeof options.time==='number'?options.time:Date.parse(options.time);
 if(!Number.isFinite(limit))return true;
 const inventory=await usedFiles(options);
 for(const file of inventory.files){try{if((await fs.stat(file.source)).mtimeMs>limit)return true;}catch{return true;}}
 return false;
}
module.exports={collectTourFiles,estimateWebsite,assetPath,safeParents,ignored,fingerprint,changedSince,createHashCache,fileCounter,usedFiles};
