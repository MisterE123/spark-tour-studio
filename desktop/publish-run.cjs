'use strict';
const { registry }=require('./publish-methods/index.cjs');
const { problem }=require('./publish-methods/github.cjs');
const record=require('./publish-record.cjs');
const stopped=()=>Object.assign(Error('Publishing stopped.'),{name:'AbortError'});
function code(error){
 if(error.publishCode)return error.publishCode;
 const m=String(error.message||error);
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
  stop(){if(!active||active.final)return false;active.controller.abort(stopped());return true;},
  async checkSetup(root,{destination,setup}){
   const adapter=method(destination);
   if(!adapter)return {problems:[problem('service-says','This destination is not ready.')]};
   const saved=await record.readRecord(root);
   try{return await adapter.checkSetup({setup,place:saved.places[destination]});}
   catch(error){return {problems:[problem(code(error),error)]};}
  },
  async now(tour,{destination,setup,progress=()=>{}}){
   const adapter=method(destination);
   if(!adapter)return {state:'failed',problems:[problem('service-says','This destination is not ready.')]};
   if(active)return {state:'failed',problems:[problem('service-says','A publish is already in progress.')]};
   const snapshot=structuredClone(tour);
   const controller=new AbortController(), signal=controller.signal;
   active={controller,final:false};
   let site;
   const report=(step,text)=>progress({step,text,canStop:!active.final});
   try{
    const saved=await record.readRecord(snapshot.root),place=saved.places[destination];
    report('checking','Checking tour files and destination.');
    const preflight=await adapter.preflight(snapshot,{setup,place,signal});
    signal.throwIfAborted();
    if(preflight.problems.length)return {state:'failed',problems:preflight.problems};
    const context={tour:snapshot,setup,place,config:preflight.config,signal,progress:text=>report('building',text)};
    site=await adapter.build(snapshot,context);
    signal.throwIfAborted();
    report('uploading','Sending the saved version.');
    const result=await adapter.upload(site,{...context,progress:text=>report('uploading',text),onFinal(){active.final=true;report('confirming','Confirming the final GitHub update.');}});
    active.final=true;
    if(result.status==='upload-stopped')return {state:'stopped',problems:[problem('upload-stopped',result.error)]};
    if(result.status==='upload-failed')return {state:'failed',problems:[problem('upload-interrupted',result.error)]};
    report('confirming','Checking the published version.');
    const confirmation=await adapter.verify(site,result);
    if(options.userData)await record.rememberFolder(options.userData,site.review.siteId,site.destination);
    const updated=await record.readRecord(snapshot.root);
    if(destination==='github'&&updated.places.github)await record.writePlace(snapshot.root,destination,{...updated.places.github,private:site.config.private},{publishedFrom:snapshot.root});
    const unchanged=preflight.config.head===confirmation.head;
    report('finished',unchanged?'Nothing had changed.':'GitHub has the latest version.');
    return {state:'in-sync',commit:confirmation.head,unchanged,links:[{kind:'repository',address:confirmation.address,button:'copy-address'}],folder:site.destination};
   }catch(error){
    if(signal.aborted&&!active.final)return {state:'stopped',problems:[problem('upload-stopped',error)]};
    return {state:'failed',problems:[problem(code(error),error)]};
   }finally{
    if(site)try{await adapter.discard(site);}catch{}
    active=null;
   }
  },
 };
}
// The built site as a listing (path, source file, size, time, type) for destinations without a website folder.
const listing=(...args)=>require('./publish-listing.cjs').buildListing(...args);
module.exports={createPublishRun,listing};
