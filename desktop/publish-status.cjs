// The publish status of a project (README 5.7): what is in the project against what is in the place it is
// published to. Returns structured states and problem codes, never UI strings; its shape lines up with
// PublishStatus in src/publish-model.ts (the panel's adapter adds the destination tiles and wording).
// Reads only. The network is touched only when `online` is true, and then only through the injected
// `destinationStatus` (GitHub's own API) and, when the web page switch is on, through readSiteVersion.
const fs=require('node:fs/promises'),path=require('node:path');
const record=require('./publish-record.cjs'),tourFiles=require('./tour-files.cjs'),siteVersion=require('./site-version.cjs');

const withTimeout=(promise,ms)=>new Promise((ok,fail)=>{const timer=setTimeout(()=>fail(Error('timeout')),ms);Promise.resolve(promise).then(value=>{clearTimeout(timer);ok(value);},error=>{clearTimeout(timer);fail(error);});});

// What Git found at a local folder (README 5.8).
async function detectTracked({folder,git,run}){
 let hasGit=false;try{hasGit=!!(await fs.stat(path.join(folder,'.git')));}catch{}
 if(hasGit)return git?'tracked':'tracked-no-git';
 if(!git)return 'plain';
 try{run=run||require('./git.cjs').runGit;const top=await run(git.executable,folder,['rev-parse','--show-toplevel'],{allowFailure:true});if(!top.code&&top.output.trim())return 'inside-larger-repository';}catch{}
 return 'plain';
}
// The hostname of a recorded own address (https://tour.example.com/ -> tour.example.com), or ''.
const ownHostname=address=>{try{const u=new URL(String(address||''));return u.protocol==='https:'?u.hostname:'';}catch{return '';}};
const failed={'upload-failed':'upload-interrupted','setup-needed':'web-page-refused'};

async function status(options){
 const {projectRoot,project,sources={},online=false,userData,git,run,destinationStatus,localStatus,readVersion=siteVersion.readSiteVersion,transport,timeoutMs=10000,hashes=null,now=()=>new Date()}=options;
 const out={current:null,state:'never',links:[],checked:false};
 try{
  const saved=await record.readRecord(projectRoot);
  // What a publish would really write: scene files set as hosted and found there are left out (publish-scene-host.cjs).
  let hosting=options.hosting||{};
  if(project&&options.hosting){const published=await require('./publish-scene-host.cjs').forPublishing({root:projectRoot,project,hosting});hosting=published.hosting;if(published.sceneFiles.total||published.sceneFiles.hostedFiles)out.sceneFiles=published.sceneFiles;}
  const name=options.destination??saved.current,place=name?saved.places[name]:null;
  if(!place)return out;
  out.current=name;
  out.includeHosted=place.includeHosted===true;
  if(await record.isCopy({projectRoot,record:saved}))out.copyOf={place:saved.publishedFrom};
  const found=await record.findFolder({projectRoot,place:name,userData,git,run}).catch(()=>({folder:''}));
  if(found.folder)out.folder=found.folder;
  if(name==='local'&&found.folder)out.tracked=await detectTracked({folder:found.folder,git,run});
  if(name==='github'){
   if(typeof place.private==='boolean')out.private=place.private;
   if(place.repository){out.links.push({kind:'repository',address:'https://github.com/'+place.repository,button:'copy-address'});}
   if(place.webPage)out.webPage={state:'on',...(place.webAddress?{address:place.webAddress}:{})};else out.webPage={state:'off'};
   if(place.webPage&&place.webAddress)out.links.push({kind:'web',address:place.webAddress,button:'copy-link'});
  }
  if(name==='local'&&place.folder)out.links.push({kind:'folder',address:found.folder||place.folder,button:'open-folder'});
  if(name==='cloudflare'){if(place.ownAddress||place.address)out.links.push({kind:'web',address:place.ownAddress||place.address,button:'copy-link'});if(place.address)out.workersAddress=place.address;if(place.pending?.name&&place.pending.name!==place.name&&place.siteId&&place.pending.siteId===place.siteId&&place.address){let address=place.pending.staged?.address||'';if(!address)try{const u=new URL(place.address);address='https://'+place.pending.name+'.'+u.hostname.split('.').slice(1).join('.')+'/';}catch{}out.renaming={name:place.pending.name,address};}
  if(place.previous?.name&&place.previous.address)out.previousSite={name:place.previous.name,address:place.previous.address,ownAddresses:Array.isArray(place.previous.ownAddresses)?place.previous.ownAddresses.filter(h=>typeof h==='string'):[]};{const own=ownHostname(place.ownAddress);if(own)out.ownAddresses=[{hostname:own}];}if(Array.isArray(place.unfinished)&&place.unfinished.length)out.unfinished=place.unfinished.map(u=>({name:u.name,...(u.bucket?{bucket:u.bucket}:{})}));if(place.pending?.name&&place.pending.name!==place.name)out.pendingName=place.pending.name;}
  const last=place.last;
  // Cloudflare: the size and file count of the last published version, from the listing it was sent from.
  // Records from before storageBytes counted storage in bytes; they show no storage part.
  if(name==='cloudflare'&&Number.isFinite(last?.bytes))out.size={bytes:last.bytes,hostedFiles:0,hostedBytes:0,...(Number.isFinite(last.files)?{files:last.files}:{}),...(Number.isFinite(last.storageBytes)?{storageBytes:last.storageBytes}:{})};
  if(last.publishedAt||last.revision)out.last={id:last.revision,publishedAt:last.publishedAt};
  // Where the project is against the record.
  let state='in-sync';
  if(!last.status&&!last.commit&&!last.revision&&!last.fingerprint)state='never';
  else{
   // Compared as it is published: scene pictures and collision that cannot be used are left out (issue #44), so they
   // are not counted as missing files and a publish that left them out is up to date.
   const published=(await require('./publish-readiness.cjs').publishedTour({projectRoot,project,hosting,sources}).catch(()=>({project}))).project;
   // One read of the tour's files for both comparisons; `onFile` counts it (right after a publish, README 5.2).
   const inventory=await tourFiles.usedFiles({projectRoot,project:published,hosting,sources,onFile:options.onFile});
   const print=await tourFiles.fingerprint({projectRoot,project:published,hosting,sources,hashes,inventory});
   if(print.missing.length){out.problem={code:'files-missing',values:{count:print.missing.length}};state='problem';}
   const changed=!last.fingerprint||print.fingerprint!==last.fingerprint||(last.builtAt||last.publishedAt?await tourFiles.changedSince({projectRoot,project:published,hosting,sources,inventory,time:last.builtAt||last.publishedAt}):true);
   if(state!=='problem')state=changed?'changes':'in-sync';
   if(!out.problem&&failed[last.status]){out.problem={code:failed[last.status],values:{}};if(last.error)out.problem.technical=last.error;state='problem';}
  }
  // Where the place is. Never published there (issue #46: an entry holding only a first publish's intent): the
  // setup, with the folder that publish started in, so publishing again finishes it.
  if(state==='never'){
   if(name==='local'&&place.pending?.folder&&!out.folder){try{if((await fs.stat(place.pending.folder)).isDirectory())out.folder=place.pending.folder;}catch{}}
  }else if(!found.folder&&(name==='local'||name==='github')){
   const used=userData&&place.siteId&&(await record.readFolders(userData))[place.siteId];
   state=name==='local'||used||place.destination?'folder-missing':'not-set-up-here';
   // The folder Studio can't find is named (L18 "It was at {folder}.").
   if(state==='folder-missing'){const gone=name==='local'?place.folder:used?.folder||place.destination;if(gone)out.folder=gone;}
  }else if(found.folder){
   const identity=await record.readIdentity(found.folder);
   if(identity?.siteId&&place.siteId&&identity.siteId!==place.siteId)state='folder-missing';
   // A folder on this computer is read every time (issue #48): up to date only when it holds the version this project
   // last wrote; another version of the tour there (written from another copy of the project) is not this project's.
   else if(name==='local'&&last.revision){
    if(identity?.revision===last.revision)out.checked=true;
    else if(identity?.revision&&state==='in-sync'){state='changes';if(identity.publishedAt)out.last={...out.last,publishedAt:identity.publishedAt};out.checked=true;}
   }
  }
  // Cloudflare has no folder: whether this computer is connected, and whether it published this tour (no request).
  if(name==='cloudflare'&&state!=='never'&&localStatus){
   const local=await localStatus({destination:name,place}).catch(()=>null);
   if(local&&!local.connected)state=local.publishedHere?'sign-in-needed':'not-set-up-here';
   if(local?.accountName)out.account=local.accountName;
  }
  if(name==='cloudflare'&&state==='in-sync'&&place.live&&place.last.versionId&&place.live!==place.last.versionId)state='earlier-published';
  // GitHub after Put back (issue #48): the newest commit there is an earlier version put back, and nothing was published since.
  if(name==='github'&&state==='in-sync'&&place.live&&place.live===last.commit)state='earlier-published';
  // Only when asked, and only through the destination's own interface.
  if(online&&(name==='github'||name==='cloudflare')&&destinationStatus&&state!=='folder-missing'&&state!=='not-set-up-here'&&!(name==='cloudflare'&&state==='sign-in-needed')){
   try{
    const remote=await withTimeout(destinationStatus({destination:name,place}),timeoutMs);
    // Issue #45: only a real "signed out" asks to sign in; a sign-in Studio cannot use, or an account that cannot
    // open the tour, is its own problem with the tool's message as Technical details.
    // GitHub not reached while checking the sign-in is not a sign-in problem: Studio could not check (W9, Try again).
    if(remote?.problem&&name==='github'&&(remote.problem.code==='sign-in-unreachable'||remote.problem.code==='no-answer')){}
    else if(remote?.problem&&name==='github'){out.problem=remote.problem;state='problem';out.checked=true;if(remote.account)out.account=remote.account;}
    else if(remote?.signedIn===false){state='sign-in-needed';out.checked=true;}
    else{
     if(typeof remote?.private==='boolean')out.private=remote.private;if(remote?.account)out.account=remote.account;
     // Issue #48: "the same tour you have here" only once GitHub's newest version is the one this project last sent.
     // Nothing there where Studio sent it is its own problem; a different one is "updated elsewhere"; no answer is not checked.
     if(name==='github'&&state!=='problem'&&last.commit){
      if(remote?.missing){out.problem={code:'published-missing',values:{place:place.repository||''}};state='problem';out.checked=true;}
      else if(remote?.commit)out.checked=true;
     }
     // GitHub answered, but an old record names no version it sent: nothing to compare (W11), not "could not check".
     else if(name==='github'&&state!=='problem'&&remote?.commit)out.checkReason='no-record';
     if(remote?.commit&&last.commit&&remote.commit!==last.commit&&state!=='problem'){state='updated-elsewhere';out.remoteHead=remote.commit;if(remote.updatedAt)out.updatedAt=remote.updatedAt;
      // Issue #48: changed outside Studio (a file added or edited on GitHub), with the files GitHub names.
      if(remote.outside)out.outside={files:Array.isArray(remote.outside.files)?remote.outside.files.slice(0,20):[],count:Number(remote.outside.count)||0};}
     // Cloudflare: the live version against the one this computer last put online (published or put back).
     if(name==='cloudflare'&&state!=='problem'){
      // The version Cloudflare shows against the one this computer last put online; none to compare is not checked.
      const mine=place.live||last.versionId;
      if(remote?.gone){out.problem={code:'place-gone',values:{name:place.name,...(remote.taken?{taken:'yes'}:{})}};state='problem';out.checked=true;}
      // CF12: the own addresses Cloudflare lists for the Worker replace the record's (README 4.1): the first one shown
      // (the recorded one when listed) is the tour's link, even while Cloudflare is still setting it up (K25).
      if(!remote?.gone&&Array.isArray(remote?.ownAddresses)){
       const listed=remote.ownAddresses.filter(a=>a&&typeof a.hostname==='string');
       const shown=listed.find(a=>a.ready!==undefined)||listed[0];
       out.ownAddresses=shown?[shown,...listed.filter(a=>a!==shown)]:[];
       out.links=out.links.filter(link=>link.kind!=='web');
       const address=shown?'https://'+shown.hostname+'/':place.address;
       if(address)out.links.push({kind:'web',address,button:'copy-link'});
      }
      if(remote?.gone){}
      else if(remote?.versionId&&mine&&remote.versionId!==mine){state='updated-elsewhere';out.checked=true;}
      else if(remote?.versionId&&mine){out.checked=true;if(place.live&&place.live!==last.versionId&&state==='in-sync')state='earlier-published';}
      // Cloudflare answered with nothing to compare (W11): no version online, or a record that names none (connected from its link).
      else if(remote&&!remote.gone&&remote.signedIn!==false&&place.name&&place.siteId)out.checkReason=remote.versionId?'no-record':'no-live';
     }
    }
    // Issue #48: the web page as GitHub serves it now, which can differ from Studio's record (switched outside Studio).
    const page=name==='github'&&remote?.webPage&&typeof remote.webPage.on==='boolean'?remote.webPage:null;
    if(page&&page.on!==!!place.webPage){
     const address=page.address||place.webAddress||'';
     out.links=out.links.filter(link=>link.kind!=='web');
     if(page.on){out.webPage={state:'on',...(address?{address}:{})};if(address)out.links.push({kind:'web',address,button:'copy-link'});}
     else out.webPage={state:'off'};
    }
    if(name==='github'&&place.webPage&&place.webAddress&&page?.on!==false&&remote?.signedIn!==false&&state!=='problem'){
     const read=await readVersion(place.webAddress,{siteId:place.siteId,revision:last.revision},{account:remote?.account||(place.repository||'').split('/')[0],timeoutMs,transport});
     out.webPage={state:read.shows||!last.revision?'on':read.reason==='unreachable'||read.reason==='timeout'?'failed':'behind',address:place.webAddress};
    }
   }catch{/* checked only if the version was already compared */}
   // Asked and not answered (no answer in time, no network, an answer without the version): Studio could not check.
   if(!out.checked&&!out.checkReason)out.checkFailed=true;
  }
  // An earlier version is online (put back): its own time, not the newest publish's.
  if((name==='cloudflare'||name==='github')&&state==='earlier-published'&&place.liveAt&&out.last)out.last={...out.last,publishedAt:place.liveAt};
  out.state=state;return out;
 }catch(error){
  // Never throws: the last known state with a generic problem.
  out.state='problem';out.problem={code:'no-answer',values:{},technical:String(error?.message||error).slice(0,500)};return out;
 }
}
module.exports={status,detectTracked};