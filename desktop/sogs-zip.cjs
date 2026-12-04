// A SOG scene downloaded as a .zip (for example a streamed SOG from
// superspl.at): find the scene in it, extract it safely into the project and
// hand the extracted entry to the ordinary SOG import checks.
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const zlib=require('node:zlib');
const {createReadStream,createWriteStream}=require('node:fs');
const {Transform}=require('node:stream');
const {pipeline}=require('node:stream/promises');
const {zipDirectory,entryDataStart,sogFiles}=require('./sogs.cjs');
const {assetReference}=require('./asset-paths.cjs');
const {contained}=require('./server.cjs');
const {MAX_SOG_FILE_BYTES}=require('../shared/sog-metadata.mjs');

const LABEL='zip';
const MAX_ZIP_FILES=100000,MAX_ZIP_BYTES=64*1024**3,MAX_ZIP_DIRECTORY=32*1024*1024;
// Deflate rarely reaches 1000:1 on real files; past that a large entry is a zip bomb.
const MAX_RATIO=1000,RATIO_FLOOR=16*1024*1024;
const NOT_SOG='This zip holds no SOG scene. Studio looks for lod-meta.json, meta.json or a single .sog file at the top of the zip or one folder down.';
const base=name=>name.split('/').at(-1);
const folderOf=name=>name.slice(0,name.length-base(name).length);
const cancelled=()=>Object.assign(Error('SOG import cancelled.'),{name:'AbortError'});

// The scene in the zip: lod-meta.json, else meta.json, else a .sog file, at
// the top or one folder down. Two candidates of the same kind are ambiguous.
function findScene(names){
 const shallow=[...names.keys()].filter(name=>name.split('/').length<=2&&!name.startsWith('__MACOSX/'));
 for(const [test,kind] of [[name=>base(name)==='lod-meta.json','streamed SOG scenes'],[name=>base(name)==='meta.json','SOG scenes'],[name=>/\.sog$/i.test(name),'.sog files']]){
  const found=shallow.filter(test);
  if(found.length>1)throw Error(`This zip holds several ${kind} (${found.slice(0,3).join(', ')}). Extract it and choose the one to import.`);
  if(found.length===1)return found[0];
 }
 throw Error(NOT_SOG);
}

// Stops a stream that inflates past the entry's stated size.
function limit(size){let seen=0,crc=0;const hasCrc=typeof zlib.crc32==='function';const stream=new Transform({transform(chunk,_encoding,done){seen+=chunk.length;if(seen>size)return done(Error('A zip entry is larger than its directory says.'));if(hasCrc)crc=zlib.crc32(chunk,crc);done(null,chunk);}});stream.result=()=>({seen,crc:hasCrc?crc>>>0:undefined});return stream;}

async function extractEntry(source,handle,entry,name,directoryOffset,target,signal){
 const start=await entryDataStart(handle,entry,name,directoryOffset);
 const counter=limit(entry.size),streams=[createReadStream(source,{start,end:start+entry.compressed-1})];
 if(entry.method===8)streams.push(zlib.createInflateRaw());
 if(entry.compressed===0)streams.length=0;
 await fs.mkdir(path.dirname(target),{recursive:true});
 if(streams.length)await pipeline(...streams,counter,createWriteStream(target,{flags:'wx'}),{signal});
 else await fs.writeFile(target,'',{flag:'wx'});
 const {seen,crc}=counter.result();
 if(seen!==entry.size||crc!==undefined&&entry.size&&crc!==entry.crc)throw Error(`The zip entry ${name} is damaged.`);
}

/**
 * Extract the SOG scene of `source` (a .zip) into `<projectRoot>/assets/sogs/<id>/`
 * and validate it as if its entry file had been chosen. Returns the project
 * reference of the entry, the validated graph and whether a licence file came
 * with it. Nothing is left behind on failure or cancellation.
 */
async function extractSogZip({source,projectRoot,signal,progress=()=>{}}){
 const root=path.resolve(projectRoot),id=crypto.randomUUID(),staging=path.join(root,'.sogs-extract-'+id),relative='assets/sogs/'+id,destination=path.join(root,relative);
 let promoted=false;
 const check=()=>{if(signal?.aborted)throw cancelled();};
 try{
  const handle=await fs.open(source,'r');let scene,license;
  try{
   const stat=await handle.stat();if(!stat.isFile())throw Error('Choose a .zip file.');
   const {names,directoryOffset}=await zipDirectory(handle,stat.size,{maxEntries:MAX_ZIP_FILES,maxDirectory:MAX_ZIP_DIRECTORY,label:LABEL});
   scene=findScene(names);
   const folder=folderOf(scene),wanted=[...names].filter(([name])=>name.startsWith(folder)&&!name.startsWith('__MACOSX/'));
   // A licence beside the scene, or at the top of the zip when the scene is in a folder
   const licenses=[...names.keys()].filter(name=>/^license\.txt$/i.test(base(name)));
   const licenseName=licenses.find(name=>folderOf(name)===folder)??licenses.find(name=>folderOf(name)==='');
   if(licenseName&&!licenseName.startsWith(folder))wanted.push([licenseName,names.get(licenseName)]);
   let total=0;
   for(const [name,entry] of wanted){
    if(entry.size>MAX_SOG_FILE_BYTES)throw Error(`The zip entry ${name} is over 2 GB, which no SOG file may be.`);
    if(entry.size>RATIO_FLOOR&&entry.size>entry.compressed*MAX_RATIO)throw Error(`The zip entry ${name} expands more than ${MAX_RATIO} times, which Studio refuses as unsafe.`);
    total+=entry.size;
   }
   if(total>MAX_ZIP_BYTES)throw Error('This zip would extract to more than 64 GB, which Studio refuses.');
   const free=await fs.statfs?.(root).catch(()=>undefined);
   if(free&&total>Number(free.bavail)*Number(free.bsize))throw Error(`Extracting this zip needs ${(total/1024**3).toFixed(1)} GB, more than the free space on the project drive.`);
   check();await fs.mkdir(staging);
   let done=0;
   for(const [name,entry] of wanted){
    check();
    const rel=name.startsWith(folder)?name.slice(folder.length):base(name),target=path.join(staging,...rel.split('/'));
    if(!contained(staging,target)||target===staging)throw Error('Unsafe zip entry: '+name);
    await extractEntry(source,handle,entry,name,directoryOffset,target,signal);
    done+=entry.size;progress(`Extracting the zip… ${Math.round(done/Math.max(total,1)*100)}%`);
   }
   if(licenseName)license=base(licenseName);
  }finally{await handle.close();}
  check();
  await fs.mkdir(path.dirname(destination),{recursive:true});await fs.rename(staging,destination);promoted=true;
  const entryRel=scene.slice(folderOf(scene).length),entryPath=path.join(destination,entryRel);
  progress('Checking SOG metadata and companion textures…');
  const graph=await sogFiles(entryPath,{signal});check();
  return {reference:relative+'/'+assetReference(entryRel),graph,license,folder:relative,discard:()=>fs.rm(destination,{recursive:true,force:true})};
 }catch(error){
  await fs.rm(staging,{recursive:true,force:true}).catch(()=>{});
  if(promoted&&contained(root,destination))await fs.rm(destination,{recursive:true,force:true}).catch(()=>{});
  if(signal?.aborted)throw cancelled();
  throw error;
 }
}

const isZip=file=>/\.zip$/i.test(file);
module.exports={extractSogZip,findScene,isZip,NOT_SOG};
