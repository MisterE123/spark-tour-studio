// The desktop side of the asset manager (specs/assets/README.md section 4, plan.md T2): what the Assets list needs
// from the disk (sizes, missing, where, the not-used list), and the only code in Studio that deletes an author's file.
// Electron is not required here: dialogs, shell.trashItem and the .sources.json writer are passed in, so
// tests/asset-files.test.mjs can run every rule on temporary folders.
//
// Safety rules for deleting (they outrank everything else in this file):
// - only a folder or file inside the project folder, under media/, assets/, colliders/ or imports/, is ever moved;
// - the path is resolved with fs.realpath and must name the same place as the reference, segment by segment
//   (a symbolic link, a junction, a Windows 8.3 short name such as RUNNER~1 or a different case on Linux is refused);
// - a folder holding a link is refused, so nothing outside the project can go with it;
// - a linked file (a .sources.json prefix) is only taken off the list: its own folder is never touched;
// - a file the tour, the saved tour, the recovery copy or the Undo/Redo history (`keep`) uses is never moved;
// - when the Recycle Bin refuses, the file stays: there is no permanent delete anywhere in this file.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {contained,privateStateFile}=require('./server.cjs');
const {sourcePath}=require('./export.cjs');
const {localReference,assetReference}=require('./asset-paths.cjs');
const {ignored}=require('./tour-files.cjs');

const TRASH_FAILED="Studio couldn't move it to the Recycle Bin, so it was not deleted.";
const USED='It is used by the tour, so it was not deleted.';
const OUTSIDE='Studio only deletes files it put in the project folder (media, assets, colliders, imports).';
const WEB='This file is on the web.';
const NOT_FOUND="Studio can't find this file.";
const LINK='It is reached through a link or another name, so Studio does not delete it.';
// The folders Studio fills, and how many segments name one asset there: media/{file}, colliders/{id},
// imports/{id} (linked files copied by Tour history), assets/sogs/{id} and assets/converted/{id}.
const UNIT_DEPTH={media:2,colliders:2,imports:2,assets:3};
const SCANNED=['media','assets/sogs','assets/converted','colliders','imports'];
const IMAGE=['png','jpg','jpeg','webp','svg','gif','avif','ico'];
const ADD_KINDS={
 image:{name:'Pictures',extensions:IMAGE},
 sound:{name:'Sounds',extensions:['mp3','wav','ogg','m4a','aac','flac']},
 video:{name:'Videos',extensions:['mp4','webm']},
 object:{name:'Objects (single-file SOG)',extensions:['sog']},
 background:{name:'Background splats (SOG, SOGS folder or zip)',extensions:['sog','json','zip']},
 page:{name:'Pages',extensions:['html','htm']},
 document:{name:'Documents',extensions:['pdf']},
};

const remote=ref=>/^https?:\/\//i.test(ref);
const fold=value=>value.toLowerCase();
const sogMeta=name=>/(^|\/)(lod-)?meta\.json$/i.test(name);
// A reference whose whole folder belongs to it: a SOG folder, a retained RAD with its chunks, a custom HTML page,
// a collision manifest with its pages or its binary.
const folderKind=name=>sogMeta(name)||/\.(rad|html?)$/i.test(name)||/\.(collision|voxel)\.json$/i.test(name);
function samePart(a,b,platform=process.platform){return platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;}
// True when `relative` (from fs.realpath, with the platform's separators) names exactly the reference's unit.
function sameUnit(relative,unit,platform=process.platform){const parts=relative.split(platform==='win32'?/[\\/]/:'/'),wanted=unit.split('/');return parts.length===wanted.length&&parts.every((part,i)=>samePart(part,wanted[i],platform));}
function linkedPrefix(name,sources){return Object.keys(sources||{}).find(prefix=>name===prefix||name.startsWith(prefix+'/'));}
function sizeCache(){return {dirs:new Map(),levels:new Map()};}
const createSizeCache=sizeCache;

// Bytes of every regular file under `dir` (links not followed, Studio's private and ignored names skipped), reused
// while the folder's own modification time is unchanged, as createHashCache reuses hashes. `largest` is the biggest
// single file (GitHub's limit is per file).
async function folderStats(dir,cache){
 const stat=await fs.stat(dir),known=cache?.dirs.get(dir);
 if(known&&known.mtimeMs===stat.mtimeMs)return known;
 let bytes=0,largest=0;
 const walk=async(folder,relative)=>{for(const entry of await fs.readdir(folder,{withFileTypes:true})){const name=relative?relative+'/'+entry.name:entry.name;if(entry.isSymbolicLink()||ignored(name))continue;const file=path.join(folder,entry.name);if(entry.isDirectory())await walk(file,name);else if(entry.isFile()){const size=(await fs.lstat(file)).size;bytes+=size;largest=Math.max(largest,size);}}};
 await walk(dir,'');const result={mtimeMs:stat.mtimeMs,bytes,largest};cache?.dirs.set(dir,result);return result;
}
async function folderBytes(dir,cache){return (await folderStats(dir,cache)).bytes;}
// A streamed SOG's detail levels: `lodLevels` of its lod-meta.json (the one file whose contents are read), kept per
// modification time.
async function lodLevels(file,mtimeMs,cache){
 const known=cache?.levels?.get(file);if(known&&known.mtimeMs===mtimeMs)return known.levels;
 let levels;try{const meta=JSON.parse(await fs.readFile(file,'utf8'));if(Number.isInteger(meta?.lodLevels)&&meta.lodLevels>0)levels=meta.lodLevels;}catch{}
 if(cache){cache.levels??=new Map();cache.levels.set(file,{mtimeMs,levels});}
 return levels;
}

// Every place a tour (or any snapshot of one: saved, recovery, Undo) can point at a local file. Beyond
// allReferences, every string anywhere in the tour that reads as a path counts, so a dormant page, a draft or a
// field added later still protects its file. Returns folded paths; `folders` are the folders that belong whole to a
// reference (an HTML page publishes its folder).
async function referencedPaths(snapshots){
 const {allReferences,objectSogReference}=await import('../shared/project.mjs');
 const exact=new Set(),folders=new Set();
 const add=value=>{if(typeof value!=='string'||!value||remote(value))return;let name;try{name=localReference(value).path;}catch{return;}exact.add(fold(name));if(folderKind(name))folders.add(fold(path.posix.dirname(name)));};
 const strings=value=>{if(typeof value==='string'){add(value);for(const match of value.match(/(?:media|assets|colliders|imports)\/[^\s"'<>()\\]+/gi)||[])add(match);}else if(Array.isArray(value))value.forEach(strings);else if(value&&typeof value==='object')Object.values(value).forEach(strings);};
 for(const snapshot of snapshots){
  if(!snapshot)continue;
  if(typeof snapshot==='string'){add(snapshot);continue;}
  const project=snapshot.project&&typeof snapshot.project==='object'?snapshot.project:snapshot,hosting=snapshot.project?snapshot.hosting:undefined;
  for(const delivery of [{},hosting||{}])try{allReferences(project,delivery).forEach(add);}catch{}
  try{for(const page of project.pages||[]){add(objectSogReference(page.objectSog));add(page.html);if(page.html)folders.add(fold(path.posix.dirname(localReference(page.html).path)));}}catch{}
  strings(snapshot);
 }
 return {exact,folders};
}
function isUsed(unit,{exact,folders}){
 const u=fold(unit);
 for(const p of exact)if(p===u||p.startsWith(u+'/'))return true;
 for(const d of folders)if(d==='.'||d===u||u.startsWith(d+'/')||d.startsWith(u+'/'))return true;
 return false;
}

async function factFor(ref,{root,sources,cache,pages}){
 if(remote(ref))return {bytes:null,missing:false,where:'web'};
 let name,file;try{name=localReference(ref).path;file=sourcePath(ref,root,sources);}catch{return {bytes:null,missing:true,where:'project'};}
 const prefix=linkedPrefix(name,sources),where=prefix?'linked':'project',folder=prefix?path.resolve(sources[prefix].dir):path.dirname(file);
 try{
  const stat=await fs.stat(file);if(!stat.isFile())throw Error('not a file');
  if(!(folderKind(name)||pages.has(ref)))return {bytes:stat.size,missing:false,where,folder,largest:stat.size};
  const {bytes,largest}=await folderStats(path.dirname(file),cache),fact={bytes,missing:false,where,folder,largest};
  if(/(^|\/)lod-meta\.json$/i.test(name)){const levels=await lodLevels(file,stat.mtimeMs,cache);if(levels)fact.levels=levels;}
  return fact;
 }
 catch{return {bytes:null,missing:true,where,folder};}
}

// The main file of a folder Studio made (what a reference to it names), or the folder itself.
async function mainFile(dir,unit){
 let names;try{names=(await fs.readdir(dir,{withFileTypes:true})).filter(e=>e.isFile()).map(e=>e.name);}catch{return assetReference(unit);}
 const pick=names.find(n=>n.toLowerCase()==='lod-meta.json')||names.find(n=>n.toLowerCase()==='meta.json')||names.find(n=>/\.(voxel|collision)\.json$/i.test(n))||names.find(n=>/\.(sog|rad)$/i.test(n))||names.find(n=>/\.html?$/i.test(n))||(names.length===1?names[0]:undefined);
 return assetReference(pick?unit+'/'+pick:unit);
}

// Files Studio put in the project or linked that no reference uses (README 4.7). Hand-made files elsewhere in the
// project, Studio's own logs and recovery copy are never listed.
async function unusedFiles({root,sources,used,cache}){
 const out=[],linked=new Set(Object.keys(sources||{}).map(fold));
 for(const top of SCANNED){
  const dir=path.join(root,...top.split('/'));let entries;
  try{entries=await fs.readdir(dir,{withFileTypes:true});}catch(error){if(error.code==='ENOENT'||error.code==='ENOTDIR')continue;throw error;}
  for(const entry of entries){
   if(entry.name.startsWith('.')||entry.isSymbolicLink())continue;
   const unit=top+'/'+entry.name,file=path.join(dir,entry.name);
   if(linked.has(fold(unit))||privateStateFile(unit)||isUsed(unit,used))continue;
   try{
    if(entry.isFile())out.push({ref:assetReference(unit),unit,bytes:(await fs.lstat(file)).size,missing:false,where:'project',folder:dir});
    else if(entry.isDirectory())out.push({ref:await mainFile(file,unit),unit,bytes:await folderBytes(file,cache),missing:false,where:'project',folder:file});
   }catch{}
  }
 }
 for(const [prefix,info] of Object.entries(sources||{})){
  if(!info||typeof info.dir!=='string'||isUsed(prefix,used))continue;
  const folder=path.resolve(info.dir),item={ref:prefix,unit:prefix,bytes:null,missing:false,where:'linked',folder,...(typeof info.kind==='string'?{kind:info.kind}:{})};
  if(typeof info.file==='string'&&info.file){
   item.ref=prefix+'/'+info.file;
   try{const name=decodeURIComponent(info.file),file=path.resolve(folder,name);if(!contained(folder,file))throw Error('escapes');const stat=await fs.stat(file);if(!stat.isFile())throw Error('not a file');item.bytes=folderKind(name)?await folderBytes(path.dirname(file),cache):stat.size;}catch{item.missing=true;}
  }else{try{if(!(await fs.stat(folder)).isDirectory())throw Error('not a folder');}catch{item.missing=true;}}
  out.push(item);
 }
 return out;
}

// asset:facts: per reference bytes (folders summed, with the largest file), missing and where, and a streamed SOG's
// detail levels; plus the not-used list. Reads no file's contents but a lod-meta.json: one stat per file, folders
// walked once and cached.
async function assetFacts({projectRoot,project,hosting={},sources={},cache,refs:extra=[]}){
 const root=path.resolve(projectRoot),{allReferences,objectSogReference}=await import('../shared/project.mjs');
 const list=new Set(),pages=new Set();
 for(const delivery of [{},hosting])try{allReferences(project,delivery).forEach(ref=>list.add(ref));}catch{}
 for(const page of project.pages||[]){const object=objectSogReference(page.objectSog);if(object)list.add(object);if(page.html){list.add(page.html);pages.add(page.html);}}
 for(const ref of extra)if(typeof ref==='string'&&ref)list.add(ref);
 const facts={};for(const ref of list)facts[ref]=await factFor(ref,{root,sources,cache,pages});
 const used=await referencedPaths([{project,hosting}]);
 return {refs:facts,notUsed:await unusedFiles({root,sources,used,cache})};
}

// The file Show in folder selects. Refuses the web; a missing file has nothing to show.
async function revealPath({projectRoot,sources={},ref}){
 if(typeof ref!=='string'||!ref)throw Error(NOT_FOUND);
 if(remote(ref))throw Error(WEB);
 const name=localReference(ref).path;
 if(Object.hasOwn(sources,name))return path.resolve(sources[name].dir);
 const file=sourcePath(ref,path.resolve(projectRoot),sources);
 try{await fs.stat(file);}catch{throw Error(NOT_FOUND);}
 return file;
}

// Resolve a project unit for deleting, or throw why not. See the safety rules at the top.
async function safeTarget(root,realRoot,unit,platform=process.platform){
 const parts=unit.split('/');
 if(parts.length<2||!UNIT_DEPTH[parts[0]]||privateStateFile(unit)||parts.some(p=>!p||p==='.'||p==='..'||p.startsWith('.')))throw Error(OUTSIDE);
 const lexical=path.resolve(root,...parts);if(!contained(root,lexical)||lexical===root)throw Error(OUTSIDE);
 let current=root,stat;
 for(const part of parts){current=path.join(current,part);try{stat=await fs.lstat(current);}catch(error){if(error.code==='ENOENT'||error.code==='ENOTDIR')throw Error(NOT_FOUND);throw error;}if(stat.isSymbolicLink())throw Error(LINK);}
 const real=await fs.realpath(lexical);
 if(!contained(realRoot,real)||real===realRoot||!sameUnit(path.relative(realRoot,real),unit,platform))throw Error(LINK);
 if(stat.isDirectory()){
  if(parts.length!==UNIT_DEPTH[parts[0]])throw Error(OUTSIDE);
  let bytes=0;const walk=async folder=>{for(const entry of await fs.readdir(folder,{withFileTypes:true})){const file=path.join(folder,entry.name);if(entry.isSymbolicLink())throw Error(LINK);if(entry.isDirectory())await walk(file);else if(entry.isFile())bytes+=(await fs.lstat(file)).size;else throw Error(LINK);}};
  await walk(real);return {target:real,bytes};
 }
 if(!stat.isFile())throw Error(LINK);
 return {target:real,bytes:stat.size};
}
function unitOf(name){
 const parts=name.split('/'),depth=UNIT_DEPTH[parts[0]];
 if(!depth||parts.length<2)throw Error(OUTSIDE);
 // media/ is flat: its unit is the file itself (a folder there only by its own name).
 if(parts[0]==='media')return name;
 return parts.length>depth?parts.slice(0,depth).join('/'):name;
}

// asset:trash. `projects` are tour snapshots whose files must stay (the current tour, the saved tour, the recovery
// copy); `keep` the references the renderer's Undo/Redo history still uses. Returns what happened to each ref.
async function trashFiles({projectRoot,sources={},refs,keep=[],projects=[],trashItem,persist=async()=>{},assertCurrent=()=>{},platform=process.platform}){
 if(typeof trashItem!=='function')throw Error('No Recycle Bin.');
 const root=path.resolve(projectRoot),realRoot=await fs.realpath(root);
 const used=await referencedPaths(projects),kept=await referencedPaths((Array.isArray(keep)?keep:[]).filter(r=>typeof r==='string'));
 const result={deleted:[],forgotten:[],kept:[],failed:[],bytes:0},units=new Map();
 for(const ref of Array.isArray(refs)?refs:[]){
  try{
   if(typeof ref!=='string'||!ref)throw Error(NOT_FOUND);
   if(remote(ref))throw Error(WEB);
   const name=localReference(ref).path;if(privateStateFile(name))throw Error(OUTSIDE);
   const prefix=linkedPrefix(name,sources),unit=prefix||unitOf(name);
   if(!units.has(unit))units.set(unit,{linked:!!prefix,refs:[]});units.get(unit).refs.push(ref);
  }catch(error){result.failed.push({ref:String(ref),error:error.message});}
 }
 const forgotten=[];
 for(const [unit,{linked,refs:unitRefs}] of units){
  const fail=error=>unitRefs.forEach(ref=>result.failed.push({ref,error}));
  if(isUsed(unit,used)){fail(USED);continue;}
  if(isUsed(unit,kept)){result.kept.push(...unitRefs);continue;}
  if(linked){forgotten.push({unit,prior:sources[unit],refs:unitRefs});delete sources[unit];continue;}
  let found;try{found=await safeTarget(root,realRoot,unit,platform);}catch(error){fail(error.message);continue;}
  try{assertCurrent();}catch(error){fail(error.message);continue;}
  try{await trashItem(found.target);}catch{fail(TRASH_FAILED);continue;}
  // A Recycle Bin that answered but left the file has not deleted it either.
  try{await fs.lstat(found.target);fail(TRASH_FAILED);continue;}catch(error){if(error.code!=='ENOENT'){fail(TRASH_FAILED);continue;}}
  result.deleted.push(...unitRefs);result.bytes+=found.bytes;
 }
 if(forgotten.length){
  try{await persist();for(const item of forgotten){result.deleted.push(...item.refs);result.forgotten.push(...item.refs);}}
  catch{for(const item of forgotten){if(!Object.hasOwn(sources,item.unit))sources[item.unit]=item.prior;item.refs.forEach(ref=>result.failed.push({ref,error:"Studio couldn't update its list of linked folders, so nothing changed."}));}await persist().catch(()=>{});}
 }
 return result;
}

// Find file…: the dialog's starting folder and filter for a missing reference.
function findDialog({projectRoot,sources={},ref}){
 if(typeof ref!=='string'||!ref)throw Error(NOT_FOUND);
 if(remote(ref))throw Error(WEB);
 const name=localReference(ref).path,file=sourcePath(ref,path.resolve(projectRoot),sources),base=path.posix.basename(name),ext=path.extname(base).slice(1).toLowerCase();
 return {title:'Find '+base,defaultPath:path.dirname(file),filters:ext?[{name:base,extensions:[ext]}]:[]};
}
function sameKind(name,file){const a=path.posix.basename(name).toLowerCase(),b=path.basename(file).toLowerCase();if(sogMeta(a)||sogMeta(b))return a===b;return path.extname(a)===path.extname(b);}
// Find file…: a linked reference gets its folder record changed so the same reference finds the chosen file
// (`update(prefix, info)` writes .sources.json with registerSource's rollback); a project reference gets the chosen
// file (or its SOG folder / page folder) copied to the missing path. No tour change. Returns the new facts.
async function findFile({projectRoot,sources={},ref,file,update,cache,platform=process.platform}){
 const root=path.resolve(projectRoot);
 if(remote(ref))throw Error(WEB);
 if(typeof file!=='string'||!path.isAbsolute(file))throw Error(NOT_FOUND);
 const name=localReference(ref).path;
 if(!sameKind(name,file))throw Error('That is not the same kind of file. Choose a '+(path.extname(name)||path.posix.basename(name))+' file.');
 const stat=await fs.stat(file);if(!stat.isFile())throw Error(NOT_FOUND);
 const prefix=linkedPrefix(name,sources),pages=new Set();
 if(prefix){
  const rest=name.slice(prefix.length+1).split('/'),chosen=path.resolve(file).split(path.sep);
  if(rest.length>=chosen.length||!rest.every((part,i)=>samePart(part,chosen[chosen.length-rest.length+i],platform)))throw Error('Choose the file called “'+rest.join('/')+'”: the tour finds it by that name.');
  const dir=chosen.slice(0,chosen.length-rest.length).join(path.sep)||path.sep,info=sources[prefix];
  if(samePart(path.resolve(info.dir),path.resolve(dir),platform))return {ref,same:true,fact:await factFor(ref,{root,sources,cache,pages})};
  await update(prefix,{...info,dir});
  return {ref,same:false,fact:await factFor(ref,{root,sources,cache,pages})};
 }
 const target=sourcePath(ref,root,sources);
 try{await fs.lstat(target);throw Error('That file is not missing.');}catch(error){if(error.code!=='ENOENT')throw error;}
 // Copy only into the project itself: the nearest folder that exists must be the same place by its real path.
 const realRoot=await fs.realpath(root);let existing=path.dirname(target);
 while(true){try{await fs.lstat(existing);break;}catch(error){if(error.code!=='ENOENT')throw error;existing=path.dirname(existing);}}
 const relative=path.relative(root,existing),real=await fs.realpath(existing);
 if(!contained(root,existing)||!contained(realRoot,real)||(relative&&!sameUnit(path.relative(realRoot,real),relative.split(path.sep).join('/'),platform)))throw Error(LINK);
 if(folderKind(name)){
  const from=path.dirname(file),walk=async folder=>{for(const entry of await fs.readdir(folder,{withFileTypes:true})){if(entry.isSymbolicLink())throw Error(LINK);if(entry.isDirectory())await walk(path.join(folder,entry.name));}};
  await walk(from);
  if(samePart(path.resolve(from),path.dirname(target),platform))return {ref,same:true,fact:await factFor(ref,{root,sources,cache,pages})};
  await fs.cp(from,path.dirname(target),{recursive:true,force:false,errorOnExist:false});
 }else{await fs.mkdir(path.dirname(target),{recursive:true});await fs.copyFile(file,target,require('node:fs').constants.COPYFILE_EXCL);}
 return {ref,same:false,fact:await factFor(ref,{root,sources,cache,pages})};
}

// The name an added file shows until renamed: its file name without the extension; a SOG folder's meta.json is
// named after its folder.
function originalName(file){const base=path.basename(file);return sogMeta(base)?path.basename(path.dirname(file)):path.basename(base,path.extname(base));}
// Copy a picture into media/{uuid}.{ext}, as asset:image-file always has. Returns {ref, name}.
async function copyImage(root,file,assertCurrent=()=>{}){
 if(typeof file!=='string'||!path.isAbsolute(file)||!IMAGE.includes(path.extname(file).slice(1).toLowerCase()))throw Error('Choose a PNG, JPEG, WebP, SVG, GIF, AVIF or ICO image file.');
 const stat=await fs.stat(file);assertCurrent();
 if(!stat.isFile()||stat.size>64*1024*1024)throw Error('Choose an image smaller than 64 MB.');
 const ref='media/'+crypto.randomUUID()+path.extname(file).toLowerCase(),target=path.join(root,ref);
 await fs.mkdir(path.dirname(target),{recursive:true});assertCurrent();await fs.copyFile(file,target);assertCurrent();
 return {ref,name:originalName(file)};
}
// asset:preview-save (issue #21, plan T12): a stereo preview the editor made (captured from the starting view, or a
// chosen side-by-side picture cropped and redrawn at 1280 x 360) written into media/. Only a JPEG data address of at
// most 2 MB is accepted; the name says whether Studio captured it (shared/stereo-preview.mjs previewReference).
const PREVIEW_BYTES=2*1024*1024;
async function savePreview(root,data,captured,assertCurrent=()=>{}){
 const match=typeof data==='string'?/^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(data):null;
 if(!match||match[1].length>Math.ceil(PREVIEW_BYTES/3)*4)throw Error('Studio could not save the 3D preview.');
 const bytes=Buffer.from(match[1],'base64');
 if(bytes.length>PREVIEW_BYTES||bytes[0]!==0xff||bytes[1]!==0xd8||bytes[2]!==0xff)throw Error('Studio could not save the 3D preview.');
 const {previewReference}=await import('../shared/stereo-preview.mjs');
 const ref=previewReference(!!captured,crypto.randomUUID()),target=path.join(root,ref);
 await fs.mkdir(path.dirname(target),{recursive:true});assertCurrent();await fs.writeFile(target,bytes,{flag:'wx'});assertCurrent();
 return {ref};
}
function addFilters(kinds){const wanted=Array.isArray(kinds)&&kinds.length?kinds.filter(k=>Object.hasOwn(ADD_KINDS,k)):Object.keys(ADD_KINDS);if(!wanted.length)throw Error('Invalid asset type.');const all=[...new Set(wanted.flatMap(k=>ADD_KINDS[k].extensions))];return [{name:'Files Studio can use',extensions:all},...wanted.map(k=>ADD_KINDS[k])];}
// How Add files… takes one file: copied (pictures), extracted (a SOG zip) or linked with its .sources.json kind.
function classify(file){
 const base=path.basename(file).toLowerCase(),ext=path.extname(base).slice(1);
 if(IMAGE.includes(ext))return {action:'copy'};
 if(ext==='zip')return {action:'zip'};
 if(ext==='sog')return {action:'link',kind:'sogs',validate:{archiveOnly:true}};
 if(ext==='json'){if(sogMeta(base))return {action:'link',kind:'sogs',validate:{}};throw Error('Choose a SOG folder’s meta.json or lod-meta.json.');}
 if(ADD_KINDS.sound.extensions.includes(ext))return {action:'link',kind:'audio'};
 if(ADD_KINDS.video.extensions.includes(ext))return {action:'link',kind:'video'};
 if(ADD_KINDS.page.extensions.includes(ext))return {action:'link',kind:'html'};
 if(ADD_KINDS.document.extensions.includes(ext))return {action:'link',kind:'document'};
 throw Error('Studio cannot use this kind of file.');
}
// asset:add for chosen files. `link(info, filename)` registers a linked folder (registerSource); `extractZip(file)`
// returns the project reference of an extracted SOG zip; `validateSog(file, options)` checks a SOG as asset:import does.
async function addFiles({projectRoot,files,link,extractZip,validateSog,assertCurrent=()=>{}}){
 const root=path.resolve(projectRoot),out=[];
 for(const file of files){
  const name=originalName(file);
  try{
   const how=classify(file);
   if(how.action==='copy'){out.push(await copyImage(root,file,assertCurrent));continue;}
   if(how.action==='zip'){out.push({ref:await extractZip(file),name});continue;}
   if(!(await fs.stat(file)).isFile())throw Error(NOT_FOUND);
   if(how.validate)await validateSog(file,how.validate);
   assertCurrent();
   out.push({ref:await link({dir:path.dirname(file),kind:how.kind,file:assetReference(path.basename(file))},path.basename(file)),name});
  }catch(error){assertCurrent();out.push({name,error:error.message});}
 }
 return out;
}

module.exports={assetFacts,unusedFiles,referencedPaths,isUsed,revealPath,trashFiles,safeTarget,sameUnit,findDialog,findFile,addFilters,addFiles,classify,copyImage,savePreview,originalName,createSizeCache,folderBytes,TRASH_FAILED};
