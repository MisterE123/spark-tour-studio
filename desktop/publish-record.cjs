// Publishing record, version 2 (specs/publishing/README.md section 7).
// What the tour is published to travels with the project (.spark-tour-publish.json);
// where this computer keeps its folders stays on this computer (<userData>/publish-folders.json).
// Pure file logic: no network, no Electron. Reads never create anything.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const github=require('./github.cjs');
const recordName='.spark-tour-publish.json',foldersName='publish-folders.json',marker='config/site-publication.json';
const placeNames=['local','github','cloudflare'];
const hex=/^[a-f0-9]{40,64}$/i,idPattern=/^[A-Za-z0-9][A-Za-z0-9_-]{7,79}$/,branchPattern=/^[A-Za-z0-9][A-Za-z0-9_./-]{0,99}$/;

const isObject=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const text=(value,max)=>typeof value==='string'?value.slice(0,max):'';
const safePath=value=>typeof value==='string'&&value.length<=8192&&!value.includes('\0')&&path.isAbsolute(value)?path.normalize(value):'';
const safeId=value=>typeof value==='string'&&idPattern.test(value)?value:'';
const safeCount=value=>Number.isSafeInteger(value)&&value>=0?value:0;
function safeTime(value){if(typeof value!=='string'||!value||value.length>64)return '';const time=Date.parse(value);return Number.isFinite(time)?new Date(time).toISOString():'';}
function safeAddress(value){try{const url=new URL(value);if(url.protocol==='https:'&&!url.username&&!url.password)return url.href;}catch{}return '';}
function safeRepository(value){try{return github.githubRepository(value);}catch{return '';}}
function safeBranch(value,fallback){return typeof value==='string'&&branchPattern.test(value)&&!value.includes('..')?value:fallback;}
function newId(){return crypto.randomUUID();}
const safeVersion=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9-]{0,79}$/.test(value)?value:'';
const safeWorkerName=value=>typeof value==='string'&&/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(value)?value:'';

function cleanLast(value){
 const last={revision:'',commit:'',publishedAt:'',fingerprint:'',status:'',bytes:0,url:'',error:'',batches:0,versionId:'',manifest:'',files:0,storageBytes:0};
 if(!isObject(value))return last;
 last.revision=typeof value.revision==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(value.revision)?value.revision:'';
 last.commit=typeof value.commit==='string'&&hex.test(value.commit)?value.commit:'';
 // publishedAt: when this version went online (Cloudflare's own time for the deployment where it gives one, else
 // the moment the publish finished here), shown as "published at" and "online since". builtAt: the time written
 // into the version file when the publish began, the line for "changed since" (a file saved while a long upload
 // ran is newer than it). Records from before builtAt have only publishedAt, which was that build time.
 last.publishedAt=safeTime(value.publishedAt);const builtAt=safeTime(value.builtAt);if(builtAt)last.builtAt=builtAt;
 last.fingerprint=typeof value.fingerprint==='string'&&/^[A-Za-z0-9:_-]{1,200}$/.test(value.fingerprint)?value.fingerprint:'';
 last.status=text(value.status,80);last.bytes=safeCount(value.bytes);last.batches=safeCount(value.batches);
 last.url=safeAddress(value.url);last.error=github.redact(text(value.error,3000)).slice(0,3000);
 // Cloudflare (README 7): the version Cloudflare gave the publish, the digest of its manifest, its file count.
 last.versionId=safeVersion(value.versionId);last.manifest=typeof value.manifest==='string'&&/^[0-9a-f]{64}$/.test(value.manifest)?value.manifest:'';last.files=safeCount(value.files);last.storageBytes=safeCount(value.storageBytes);
 return last;
}
const hasLast=last=>!!(last.status||last.commit||last.revision||last.publishedAt||last.fingerprint);

// Cloudflare (issue #32): what Studio is about to create, written before its first remote create
// and kept until a publish of that tour finishes. A first publish that stopped after making the
// Worker or the bucket resumes as the same tour by this siteId; a bucket Studio made and could not
// mark may be marked by the next run (storage.cjs). Not a publish: status ignores it.
//   { siteId, name, accountId, at, bucket?, bucketAt? }
function cleanPending(value){
 if(!isObject(value))return null;
 const siteId=safeId(value.siteId),name=safeWorkerName(value.name);if(!siteId||!name)return null;
 const out={siteId,name,accountId:typeof value.accountId==='string'&&/^[A-Za-z0-9]{8,64}$/.test(value.accountId)?value.accountId:'',at:safeTime(value.at)};
 const bucket=typeof value.bucket==='string'&&/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(value.bucket)?value.bucket:'';
 if(bucket&&safeTime(value.bucketAt)){out.bucket=bucket;out.bucketAt=safeTime(value.bucketAt);}
 // Issue #51: a new name whose site was sent and put online but did not show the tour yet: what the record becomes
 // once it does (Check again), so nothing is sent again.
 if(isObject(value.staged)&&safeAddress(value.staged.address)){const last=cleanLast(value.staged.last);if(last.versionId)out.staged={address:safeAddress(value.staged.address),storage:text(value.staged.storage,200),usesStorage:value.staged.usesStorage===true,last};}
 return out;
}

// A folder or a GitHub repository (issue #46): the publishing ID and the place a first publish is about to
// write, recorded before its first write there and dropped when a publish of it finishes. Publishing again from
// this project to that same place finishes what an interrupted first publish left; nothing else accepts it.
//   local: { siteId, folder, at }   github: { siteId, repository, at }
function cleanIntent(name,value){
 if(!isObject(value))return null;
 const siteId=safeId(value.siteId);if(!siteId)return null;
 if(name==='local'){const folder=safePath(value.folder);return folder?{siteId,folder,at:safeTime(value.at)}:null;}
 const repository=safeRepository(value.repository);return repository?{siteId,repository,at:safeTime(value.at)}:null;
}

function cleanPlace(name,value){
 if(!isObject(value))return null;
 const place={siteId:safeId(value.siteId),includeHosted:value.includeHosted===true,last:cleanLast(value.last)};
 if(name==='local'){place.folder=safePath(value.folder);place.branch=safeBranch(value.branch,'main');}
 else if(name==='github'){
  place.repository=safeRepository(value.repository);place.branch=safeBranch(value.branch,'main');
  place.private=typeof value.private==='boolean'?value.private:null;place.webPage=value.webPage===true;place.webAddress=safeAddress(value.webAddress);
  // The path an older Studio recorded (lookup rule 2). Only ever looked at.
  place.destination=safePath(value.destination);
  // Put back (issue #48): the commit GitHub shows when it is an earlier version put back, and that version's own
  // time. Cleared by the next publish; status shows "an earlier version is on GitHub" while it is the newest.
  const live=typeof value.live==='string'&&hex.test(value.live)?value.live:'';if(live){place.live=live;const liveAt=safeTime(value.liveAt);if(liveAt)place.liveAt=liveAt;}
 }else if(name==='cloudflare'){
  // README 7. No secret, and nothing about the person: the record travels with the project (Tour history's
  // online backup, a shared copy). The account ID is an identifier, not a credential; it stays because a
  // second computer, which has no credential yet, needs it to say "this token is for another account" (3.7).
  // The account's name (often the owner's e-mail address) is not kept: it comes from the live connection,
  // and an older record loses it on its next write.
  place.name=safeWorkerName(value.name);place.storage=text(value.storage,200);
  place.accountId=typeof value.accountId==='string'&&/^[A-Za-z0-9]{8,64}$/.test(value.accountId)?value.accountId:'';
  place.address=safeAddress(value.address);place.ownAddress=safeAddress(value.ownAddress);
  place.usesStorage=value.usesStorage===true;place.live=safeVersion(value.live);
  // When the live version was made (a put back puts an earlier one online), and the IDs of the versions this
  // project made, newest first: Studio's own evidence of which versions on Cloudflare are this tour's.
  const liveAt=safeTime(value.liveAt);if(liveAt)place.liveAt=liveAt;
  const versionIds=Array.isArray(value.versionIds)?[...new Set(value.versionIds.map(safeVersion).filter(Boolean))].slice(0,50):[];if(versionIds.length)place.versionIds=versionIds;
  const pending=cleanPending(value.pending);if(pending)place.pending=pending;
  // Unfinished first attempts under another name (each: name, siteId, when, and the bucket if one was
  // made): kept until Studio removes what they left, finds it gone, or the author dismisses it.
  const unfinished=Array.isArray(value.unfinished)?value.unfinished.map(cleanPending).filter(Boolean).slice(0,10):[];if(unfinished.length)place.unfinished=unfinished;
  // Issue #51: after "Change the name…", the old site of this same tour until the author removes it or keeps both,
  // and the own addresses still on it. Hostnames only; nothing about the person.
  const previous=value.previous;
  if(previous&&typeof previous==='object'&&safeWorkerName(previous.name)&&safeId(previous.siteId)){
   const host=h=>typeof h==='string'&&/^[a-z0-9.-]{4,253}$/.test(h)?h:'';
   place.previous={name:safeWorkerName(previous.name),address:safeAddress(previous.address),siteId:safeId(previous.siteId),
    accountId:typeof previous.accountId==='string'&&/^[A-Za-z0-9]{8,64}$/.test(previous.accountId)?previous.accountId:'',
    ownAddresses:Array.isArray(previous.ownAddresses)?[...new Set(previous.ownAddresses.map(host).filter(Boolean))].slice(0,20):[],recorded:host(previous.recorded)};
  }
 }
 if(name==='local'||name==='github'){const pending=cleanIntent(name,value.pending);if(pending)place.pending=pending;}
 return place;
}

// Version 1 -> version 2, exactly the tables of README 7.3. Never throws.
function migrate(value){
 const record={version:2,current:'',places:{},publishedFrom:'',sceneFiles:[],migratedFrom:1};
 if(!isObject(value))return record;
 const repository=safeRepository(value.repository),destination=safePath(value.destination);
 const mode=['folder','local','github'].includes(value.mode)?value.mode:repository?'github':'folder';
 const push=mode==='github'||mode==='local'&&value.pushToGithub===true;
 const last=isObject(value.last)&&typeof value.last.status==='string'?cleanLast({status:value.last.status,commit:value.last.commit,url:value.last.url,error:value.last.error,batches:value.last.batches}):cleanLast(null);
 const portable=value.portable===true;
 if(push){
  record.places.github={siteId:'',repository,branch:safeBranch(value.branch,mode==='github'?'gh-pages':'main'),private:null,webPage:mode==='github',webAddress:mode==='github'?last.url:'',destination,includeHosted:portable,last};
  record.current='github';
 }else if(mode==='local'&&destination){
  record.places.local={siteId:'',folder:destination,branch:safeBranch(value.branch,'main'),includeHosted:portable,last};record.current='local';
 }
 return record;
}

// Scene files Studio found where the author hosts them (desktop/publish-scene-host.cjs): one entry per scene file,
// background or collision file and the address it was found at. Only these are left out of a publish.
const sceneKey=/^(?:scene|background|collision):[^\u0000-\u001f\u007f]{1,200}$/;
function cleanSceneFiles(value){
 if(!Array.isArray(value))return [];
 const seen=new Set(),out=[];
 for(const entry of value.slice(0,4000)){
  if(!isObject(entry)||typeof entry.key!=='string'||!sceneKey.test(entry.key))continue;
  const address=safeAddress(entry.address);if(!address||address.length>4096)continue;
  const pair=entry.key+' '+address;if(seen.has(pair))continue;seen.add(pair);out.push({key:entry.key,address});
 }
 return out;
}

function clean(value){
 if(!isObject(value))return {version:2,current:'',places:{},publishedFrom:'',sceneFiles:[]};
 if(value.version!==2)return migrate(value);
 const record={version:2,current:'',places:{},publishedFrom:safePath(value.publishedFrom),sceneFiles:cleanSceneFiles(value.sceneFiles)};
 if(isObject(value.places))for(const name of placeNames){const place=cleanPlace(name,value.places[name]);if(place)record.places[name]=place;}
 record.current=placeNames.includes(value.current)&&record.places[value.current]?value.current:'';
 return record;
}

async function readText(file){try{return await fs.readFile(file,'utf8');}catch(error){if(error.code==='ENOENT'||error.code==='ENOTDIR'||error.code==='EISDIR')return null;throw error;}}
// A missing, empty, malformed or hostile file is "never published".
async function readRecord(projectRoot){
 let data;try{data=await readText(path.join(projectRoot,recordName));}catch{return clean(null);}
 if(!data)return clean(null);
 let value;try{value=JSON.parse(data);}catch{return clean(null);}
 try{return clean(value);}catch{return clean(null);}
}

// Version 1 fields for the destination shown, so the previous Studio still opens the project.
function legacyFields(record){
 const out={mode:'folder',destination:'',repository:'',branch:'gh-pages',pushToGithub:false,portable:false,omitSplats:false};
 const place=record.places[record.current];if(!place)return out;
 const last=place.last;
 const v1Last=hasLast(last)||last.url?{status:last.status||'built',url:last.url,commit:last.commit||undefined,error:last.error,batches:last.batches}:undefined;
 if(record.current==='github'){
  // The previous Studio's Pages option refuses `main`: such a project opens there as "local Git folder + push".
  out.mode=place.webPage&&place.branch!=='main'?'github':'local';out.pushToGithub=true;out.repository=place.repository;out.branch=place.branch;out.destination=place.destination;out.portable=place.includeHosted;
  if(v1Last)out.last={...v1Last,url:place.webPage?place.webAddress||last.url:last.url};
 }else if(record.current==='local'){
  out.mode='local';out.destination=place.folder;out.branch=place.branch;out.portable=place.includeHosted;if(v1Last)out.last=v1Last;
 }
 if(out.last&&!out.last.url)delete out.last.url;
 if(out.last&&!out.last.error)delete out.last.error;
 if(out.last&&out.last.commit===undefined)delete out.last.commit;
 return out;
}

async function atomicWrite(file,data,api=fs){
 const temp=file+'.tmp';
 await api.mkdir(path.dirname(file),{recursive:true});
 try{await api.writeFile(temp,data);await api.rename(temp,file);}catch(error){try{await api.rm(temp,{force:true});}catch{}throw error;}
}
// `api` lets a test interrupt the write between the temporary file and the rename.
async function writeRecord(projectRoot,record,api=fs){
 const next=clean(isObject(record)?{...record,version:2}:null);
 const file={version:2,current:next.current,places:next.places,publishedFrom:next.publishedFrom,...(next.sceneFiles.length?{sceneFiles:next.sceneFiles}:{}),...legacyFields(next)};
 await atomicWrite(path.join(projectRoot,recordName),JSON.stringify(file,null,2),api);
 return next;
}

// Replace one destination's entry; every other entry is left as it was read.
async function writePlace(projectRoot,name,place,{current=true,publishedFrom,api}={}){
 if(!placeNames.includes(name))throw Error('Unknown publishing destination.');
 const record=await readRecord(projectRoot);delete record.migratedFrom;
 record.places={...record.places,[name]:place};
 if(current)record.current=name;
 if(publishedFrom!==undefined)record.publishedFrom=publishedFrom;
 return writeRecord(projectRoot,record,api);
}

// Issue #46: what a first publish is about to write (see cleanIntent), kept in the project before the place is touched.
// The rest of the entry stays as it was; the destination shown does not change.
async function recordIntent(projectRoot,name,intent,{now=()=>new Date(),api}={}){
 if(name!=='local'&&name!=='github')throw Error('Unknown publishing destination.');
 const pending=cleanIntent(name,{...intent,at:now().toISOString()});if(!pending)throw Error('Invalid publishing intent.');
 const old=(await readRecord(projectRoot)).places[name]||{};
 await writePlace(projectRoot,name,{...old,pending},{current:false,api});
 return pending;
}

// This computer's folders, one entry per publishing ID.
async function readFolders(userData){
 const out={};let value;try{value=JSON.parse(await readText(path.join(userData,foldersName))||'null');}catch{return out;}
 if(!isObject(value))return out;
 for(const [id,entry] of Object.entries(value)){const siteId=safeId(id),folder=safePath(entry?.folder);if(siteId&&folder)out[siteId]={folder,usedAt:safeTime(entry.usedAt)};}
 return out;
}
async function rememberFolder(userData,siteId,folder,{now=()=>new Date(),api}={}){
 if(!safeId(siteId))throw Error('Invalid publishing ID.');if(!safePath(folder))throw Error('Invalid folder.');
 const folders=await readFolders(userData);folders[siteId]={folder:path.normalize(folder),usedAt:now().toISOString()};
 await atomicWrite(path.join(userData,foldersName),JSON.stringify(folders,null,2),api);return folders;
}

async function isDirectory(folder){try{return (await fs.stat(folder)).isDirectory();}catch{return false;}}
// What a website folder says about itself. Read only; null when it is not a tour website.
async function readIdentity(folder){
 const data=await readText(path.join(folder,marker));if(!data)return null;
 let value;try{value=JSON.parse(data);}catch{return null;}
 if(!isObject(value)||value.format!=='spark-tour-site')return null;
 // The version the folder holds (issue #48): status says a folder is up to date only when it is the one last written.
 return {siteId:safeId(value.siteId),revision:typeof value.revision==='string'?value.revision.slice(0,200):'',publishedAt:safeTime(value.publishedAt)};
}
const sameFolder=(a,b)=>path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase();
const sameRepository=(a,b)=>!!a&&!!b&&a.toLowerCase()===b.toLowerCase();
async function remoteRepository({git,run,folder}){
 try{const result=await run(git.executable,folder,['remote','get-url','origin'],{allowFailure:true});if(result.code)return '';return safeRepository(String(result.output).trim());}catch{return '';}
}

// README 5.11. Takes the first folder that exists and carries this tour's ID; creates nothing.
// Rule 2 adopts: it writes the (possibly new) ID to the project record and this computer's record.
async function findFolder({projectRoot,place:name='github',userData,git,run}){
 run=run||require('./git.cjs').runGit;
 const record=await readRecord(projectRoot),place=record.places[name];
 if(!place)return {folder:'',rule:0,siteId:'',adopted:false};
 const folders=userData?await readFolders(userData):{};
 if(place.siteId){
  const known=folders[place.siteId];
  if(known&&await isDirectory(known.folder)){const identity=await readIdentity(known.folder);if(identity?.siteId===place.siteId)return {folder:known.folder,rule:1,siteId:place.siteId,adopted:false};}
 }
 const recorded=name==='local'?place.folder:place.destination;
 const candidates=[];if(recorded)candidates.push({folder:recorded,recorded:true});
 if(name==='github')candidates.push({folder:path.join(path.dirname(path.resolve(projectRoot)),path.basename(path.resolve(projectRoot))+' website'),recorded:false});
 for(const candidate of candidates){
  if(!await isDirectory(candidate.folder))continue;
  const identity=await readIdentity(candidate.folder);if(!identity)continue;
  if(identity.siteId){if(!place.siteId||identity.siteId!==place.siteId)continue;}
  else{
   // A version 1 folder carries no ID: only the exact recorded path, and a matching GitHub remote when one is recorded.
   if(!candidate.recorded||!sameFolder(candidate.folder,recorded))continue;
   if(name==='github'&&place.repository&&!(git&&sameRepository(await remoteRepository({git,run,folder:candidate.folder}),place.repository)))continue;
  }
  const siteId=place.siteId||newId();
  if(userData)await rememberFolder(userData,siteId,candidate.folder);
  if(!place.siteId){delete record.migratedFrom;record.places[name]={...place,siteId};await writeRecord(projectRoot,record);}
  return {folder:path.normalize(candidate.folder),rule:2,siteId,adopted:true};
 }
 return {folder:'',rule:0,siteId:place.siteId,adopted:false};
}

// A copy has been published from another project folder that still exists and carries the same ID.
async function isCopy({projectRoot,record}){
 try{
  record=record||await readRecord(projectRoot);
  const from=record.publishedFrom;if(!from||sameFolder(from,projectRoot)||!await isDirectory(from))return false;
  const ids=Object.values(record.places).map(place=>place.siteId).filter(Boolean);if(!ids.length)return false;
  const other=await readRecord(from);
  return Object.values(other.places).some(place=>place.siteId&&ids.includes(place.siteId));
 }catch{return false;}
}

// Today's publish settings (the `review` of site-publish) as a version 2 entry.
function placeFromReview(review,existing,last){
 const done=isObject(last)?last:{},publication=isObject(review.publication)?review.publication:{};
 // publishedAt: when the version reached its place (the publish sets it once the push or the folder write is
 // done); a publish that changed nothing keeps the time recorded for that same version; else the build time.
 const kept=existing?.last?.revision&&existing.last.revision===publication.revision?existing.last.publishedAt:'';
 const publishedAt=safeTime(done.publishedAt)||kept||publication.publishedAt;
 const base={siteId:existing?.siteId||safeId(review.siteId),includeHosted:review.portable===true,last:cleanLast({...done,...publication,...(publication.publishedAt?{builtAt:publication.publishedAt}:{}),publishedAt})};
 // A publish that reached its place has nothing left to finish: an intent recorded for it goes (issue #46).
 const {pending:_finished,...earlier}=existing||{};
 if(review.mode==='local'&&review.pushToGithub!==true)return {name:'local',place:{...earlier,...base,folder:safePath(review.destination)}};
 const webPage=review.mode==='github';
 return {name:'github',place:{...earlier,...base,repository:safeRepository(review.repository),branch:safeBranch(review.branch,'main'),private:existing?.private??null,webPage,webAddress:webPage?cleanLast(last).url:existing?.webAddress||'',destination:safePath(review.destination)}};
}

module.exports={recordIntent,recordName,foldersName,placeNames,readRecord,writeRecord,writePlace,migrate,legacyFields,readFolders,rememberFolder,findFolder,isCopy,placeFromReview,readIdentity};