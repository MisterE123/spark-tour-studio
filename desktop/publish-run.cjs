'use strict';
const { registry }=require('./publish-methods/index.cjs');
const { problem }=require('./publish-methods/github.cjs');
const record=require('./publish-record.cjs');
const sceneHost=require('./publish-scene-host.cjs');
// V13 (specs/publishing/README.md 6.4, src/publish-wording.ts): the one refusal for put back and delete earlier versions
// while a publish runs, here and at desktop/main.cjs's busy gate.
const WAIT_FOR_PUBLISH='Wait until publishing has finished.';
const stopped=()=>Object.assign(Error('Publishing stopped.'),{name:'AbortError'});
function code(error){
 if(error.publishCode)return error.publishCode;
 const m=String(error.message||error);
 // GitHub not reached or answering with a server error: "did not answer" with Try again (issue #48).
 if(require('./github.cjs').unreachable(m))return 'no-answer';
 if(/Git 2\.30|newer is required/i.test(m))return 'git-old';
 if(/local edits/i.test(m))return 'folder-changed';
 if(/unrelated|another site|conflict/i.test(m))return 'file-in-the-way';
 if(/changed.*prepare/i.test(m))return 'folder-moved-during';
 if(/credential was found/i.test(m))return 'looks-private';
 if(/private .* files are already/i.test(m))return 'private-in-history';
 if(error.code==='ENOSPC'||/no space/i.test(m))return 'no-space';
 if(/permission|sign in/i.test(m))return 'no-permission';
 if(/100 MiB/i.test(m))return 'file-too-large';
 if(/missing assets/i.test(m))return 'files-missing';
 return 'service-says';
}
function createPublishRun(options){
 const methods=options.methods||registry(options);
 let active;
 const method=destination=>methods.get(destination);
 return {
  stop(){if(!active)return false;if(active.waitingForPage){active.controller.abort(stopped());return true;}if(active.final)return false;active.controller.abort(stopped());return true;},
  async setWebPage(on,{root,confirm,progress=()=>{}}={}){
   const adapter=method('github');
   if(!adapter?.setWebPage)return {state:'failed',problems:[problem('service-says','This destination cannot change the web page.')]};
   const saved=await record.readRecord(root);
   const controller=new AbortController();
   active={controller,final:true};
   try{return await adapter.setWebPage(on,{place:saved.places.github,root,confirm,signal:controller.signal,progress:text=>progress({step:'waiting',text,canStop:!!active.waitingForPage}),onPagesWait(){active.waitingForPage=true;}});}
   catch(error){return {state:'failed',problems:[problem(code(error),error)]};}
   finally{active=null;}
  },
  async webPageAvailable(root,{setup,tour,signal}={}){
   const adapter=method('github');
   if(!adapter?.available)return {available:false,reason:'This destination cannot serve a web page.'};
   const saved=await record.readRecord(root);
   const sized=tour?.project&&tour.hosting?{...tour,root,hosting:(await sceneHost.forPublishing({root,project:tour.project,hosting:tour.hosting})).hosting}:{...tour,root};
   return adapter.available({setup,place:saved.places.github,tour:sized,signal});
  },
  async checkSetup(root,{destination,setup}){
   const adapter=method(destination);
   if(!adapter)return {problems:[problem('service-says','This destination is not ready.')]};
   const saved=await record.readRecord(root);
   try{return await adapter.checkSetup({setup:{...setup,projectRoot:root},place:saved.places[destination],root});}
   catch(error){return {problems:[problem(code(error),error)]};}
  },
  // Earlier versions, put back and delete earlier versions, one shape for every destination (issue #31):
  // listPublishedVersions -> {kept, versions:[{id, publishedAt, fingerprint, newest, live?, title?}]}, newest first.
  // Every destination takes the contract's object arguments. `running` is true while a publish runs: put back and delete wait for it.
  async listPublishedVersions({destination,root}={}){
   const adapter=method(destination);
   if(!adapter?.versions)return {kept:false,versions:[]};
   const place=(await record.readRecord(root)).places[destination];
   const found=versionList(await adapter.versions({place}));
   // The version this project last published shows the time it went online, as the status line does; the
   // others keep the time their destination gives (on GitHub and in a folder, when each was built).
   const own=place?.last?.versionId||place?.last?.commit,at=place?.last?.publishedAt;
   if(own&&at)for(const v of found.versions)if(v.id===own)v.publishedAt=at;
   return found;
  },
  async putBack(id,{destination,root,tour,progress,running=false}={}){
   const adapter=method(destination);
   if(!adapter?.rollback)return {state:'failed',problems:[problem('service-says','Earlier versions are not kept for this folder.')]};
   if(running||active)return {state:'failed',problems:[problem('service-says',WAIT_FOR_PUBLISH)]};
   try{
    const saved=await record.readRecord(root);
    return await adapter.rollback({place:saved.places[destination],id:String(id||''),tour:tour||{root},progress});
   }catch(error){return {state:'failed',problems:[problem(code(error),error,error.problemValues?{values:error.problemValues}:{})]};}
  },
  async deleteEarlierVersions({destination,root,running=false}={}){
   const adapter=method(destination);
   if(!adapter?.deleteVersions)return {state:'failed',problems:[problem('service-says','Earlier versions are not kept for this folder.')]};
   if(running||active)return {state:'failed',problems:[problem('service-says',WAIT_FOR_PUBLISH)]};
   try{const saved=await record.readRecord(root);return {state:'done',...await adapter.deleteVersions({place:saved.places[destination],root,running:false})};}
   catch(error){return {state:'failed',problems:[problem(code(error),error,error.problemValues?{values:error.problemValues}:{})]};}
  },
  async now(tour,{destination,setup,confirm=[],remoteHead,progress=()=>{}}){
   const adapter=method(destination);
   if(!adapter)return {state:'failed',problems:[problem('service-says','This destination is not ready.')]};
   if(active)return {state:'failed',problems:[problem('service-says','A publish is already in progress.')]};
   const snapshot=structuredClone(tour);
   const controller=new AbortController(), signal=controller.signal;
   active={controller,final:false};
   let site,pre;
   // A destination reports a line of text, or a structured update ({text, stage, sent, total, waitSeconds}).
   // GitHub and a folder: the steps only move forward (issue #48); a late line from an earlier step is shown under the step
   // already reached. Cloudflare may send again after a retry and names its own stage.
   const rank={checking:0,building:1,uploading:2,confirming:3,waiting:3,finished:4};let reached='checking';
   const report=(step,update,canStop)=>{if(destination!=='cloudflare'&&rank[step]<rank[reached])step=reached;else reached=step;progress({step,...(update&&typeof update==='object'?update:{text:update}),canStop:canStop??(!active.final||!!active.waitingForPage)});};
   try{
    const saved=await record.readRecord(snapshot.root),place=saved.places[destination];
    // Scene files set as hosted and found there are left out of what every destination writes; the rest are published as usual.
    if(snapshot.project&&snapshot.hosting)snapshot.hosting=(await sceneHost.forPublishing({root:snapshot.root,project:snapshot.project,hosting:snapshot.hosting})).hosting;
    // A scene picture that cannot be shown, or a collision file that is missing or unreadable, never stops a publish:
    // the published copy leaves it out, as the warnings before publishing said (issue #44). The project is unchanged.
    if(snapshot.project&&snapshot.hosting&&snapshot.root)try{snapshot.project=(await require('./publish-readiness.cjs').publishedTour({projectRoot:snapshot.root,project:snapshot.project,hosting:snapshot.hosting,sources:snapshot.sources||{},signal})).project;}catch(error){if(signal.aborted)throw error;}
    report('checking','Checking tour files and destination.');
    // A long check of the tour's files says how far it is ("{checked} of {toCheck}" files, README 5.2).
    const preflight=pre=await adapter.preflight(snapshot,{setup,place,confirm,signal,progress:update=>report('checking',update)});
    signal.throwIfAborted();
    if(preflight.problems.length)return {state:'failed',problems:preflight.problems,...(preflight.storage?{storage:preflight.storage}:{})};
    const context={tour:snapshot,setup,place,config:preflight.config,confirm,remoteHead,signal,progress:text=>report('building',text)};
    site=await adapter.build(snapshot,context);
    signal.throwIfAborted();
    report('uploading',destination==='local'?'Writing the folder.':destination==='cloudflare'?'Sending to Cloudflare.':'Sending the saved version.');
    const result=await adapter.upload(site,{...context,progress:text=>report('uploading',text),onFinal(){active.final=true;if(destination!=='github')report('confirming',destination==='local'?'Checking the folder.':{text:'Putting it online.',stage:'online'});}});
    active.final=true;
    if(result.status==='upload-stopped')return {state:'stopped',problems:[problem('upload-stopped',result.error)]};
    if(result.status==='upload-failed')return {state:'failed',problems:[problem('upload-interrupted',result.error)]};
    report('confirming',destination==='local'?'Checking the folder.':'Checking the published version.');
    const confirmation=await adapter.verify(site,result,{signal,progress:text=>report(site.includeWebPage?'waiting':'confirming',text),onPagesWait(){active.waitingForPage=true;report('waiting','Waiting for GitHub to show the web page.',true);}});
    // A destination without a website folder writes its own record entry and names its own links.
    if(adapter.finish){const done=await adapter.finish(site,confirmation,{tour:snapshot});report('finished',done.unchanged?'Nothing had changed.':'The tour online is up to date.');return {state:done.state||'in-sync',...((done.state||'in-sync')==='in-sync'?{verified:true}:{}),unchanged:done.unchanged,links:done.links,...(done.problems?.length?{problems:done.problems}:{})};}
    const siteId=site.review?.siteId||confirmation.place?.siteId;
    if(options.userData&&siteId&&site.destination)await record.rememberFolder(options.userData,siteId,site.destination);
    const updated=await record.readRecord(snapshot.root);
    if(destination==='github'&&updated.places.github){
     const {live:_live,liveAt:_liveAt,...publishedPlace}=updated.places.github;
     // A publish ends a put back (issue #48): the newest version is this project's again.
     const githubPlace={...publishedPlace,private:site.config.private};
     if(confirmation.webPage==='on'||confirmation.webPage==='behind'||confirmation.webPage==='failed'){githubPlace.webPage=true;githubPlace.webAddress=confirmation.webAddress||githubPlace.webAddress||'';}
     else if(confirmation.webPage==='refused'){githubPlace.webPage=false;githubPlace.webAddress='';githubPlace.last={...(githubPlace.last||{}),status:'setup-needed',error:confirmation.message||''};}
     await record.writePlace(snapshot.root,destination,githubPlace,{publishedFrom:snapshot.root});
    }
    if(destination==='local'&&confirmation.place)await record.writePlace(snapshot.root,'local',confirmation.place,{publishedFrom:snapshot.root});
    const unchanged=confirmation.unchanged||preflight.config.head===confirmation.head;
    report('finished',unchanged?'Nothing had changed.':destination==='local'?'The folder is up to date.':'GitHub has the latest version.');
    const links=confirmation.links||[{kind:'repository',address:confirmation.address,button:'copy-address'}];
    // verify() read the place back (GitHub: the pushed branch is this commit; a folder: its version file is this
    // version), so the panel may say up to date without asking again.
    return {state:'in-sync',verified:true,commit:confirmation.head,unchanged,links,folder:site.destination,gitKind:confirmation.gitKind,versionsKept:confirmation.versionsKept,webPage:confirmation.webPage||'off',webAddress:confirmation.webAddress,message:confirmation.message,visibilityChanged:confirmation.visibilityChanged};
   }catch(error){
    if(signal.aborted&&!active.final)return {state:'stopped',problems:[problem('upload-stopped',error,error?.problemValues?{values:error.problemValues}:{})]};
    if(error.publishCode==='updated-elsewhere')return {state:'updated-elsewhere',remoteHead:error.remoteHead,updatedAt:error.updatedAt};
    return {state:'failed',problems:[problem(code(error),error,error.problemValues?{values:error.problemValues}:error.files?{values:{files:error.files.join(', ')}}:{})]};
   }finally{
    if(site)try{await adapter.discard(site);}catch{}
    else if(pre?.config&&adapter.discardConfig)try{await adapter.discardConfig(pre.config);}catch{}
    active=null;
   }
  },
 };
}
// Any destination's list of earlier versions in the one shape above.
function versionList(found){
 if(found?.kept===false)return {kept:false,versions:[]};
 const list=Array.isArray(found)?found:Array.isArray(found?.versions)?found.versions:[];
 const versions=list.filter(v=>v&&typeof v.id==='string'&&v.id).map((v,i)=>({id:v.id,publishedAt:String(v.publishedAt||''),fingerprint:typeof v.source==='string'&&v.source!=='outside-studio'?v.source:typeof v.fingerprint==='string'?v.fingerprint:'',...(v.source&&typeof v.source==='object'&&typeof v.source.kind==='string'?{source:v.source}:v.source==='outside-studio'?{source:{kind:'outside-studio'}}:{}),newest:i===0,...(typeof v.live==='boolean'?{live:v.live}:{}),...(typeof v.title==='string'&&v.title?{title:v.title}:{})}));
 return {kept:true,versions};
}
// The built site as a listing (path, source file, size, time, type) for destinations without a website folder.
const listing=(...args)=>require('./publish-listing.cjs').buildListing(...args);
module.exports={createPublishRun,listing,versionList,WAIT_FOR_PUBLISH};
