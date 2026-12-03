import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { blankProject,newScene } from '../shared/project.mjs';
import publishing from '../desktop/publish-run.cjs';
import websites from '../desktop/site-publish.cjs';
import records from '../desktop/publish-record.cjs';
import gitTools from '../desktop/git.cjs';

async function fixture(t) {
 const base=await fs.mkdtemp(path.join(os.tmpdir(),'studio one step '));
 t.after(()=>fs.rm(base,{recursive:true,force:true}));
 const root=path.join(base,'Tour'), dist=path.join(base,'Viewer'), bare=path.join(base,'remote.git'), userData=path.join(base,'user');
 const git={executable:'git'},raw=(dir,args,options)=>gitTools.runGit(git.executable,dir,args,options);
 await Promise.all([fs.mkdir(root),fs.mkdir(path.join(dist,'assets'),{recursive:true}),fs.mkdir(path.join(dist,'licenses'),{recursive:true})]);
 await fs.writeFile(path.join(dist,'assets','viewer.js'),'export {};');
 await fs.writeFile(path.join(dist,'index.html'),'<!doctype html><title>Tour</title>');
 const project=blankProject();project.scenes=[newScene('first','First','https://example.invalid/scene.sog')];project.startScene='first';
 const hosting={assetBaseUrl:'./',sceneUrls:{}};
 const repository='tour-author/demo', url='https://github.com/'+repository;
 let exists=false,privateRepo;
 const creations=[],remoteHead=()=>raw(bare,['rev-parse','refs/heads/main']).then(r=>r.output.trim());
 const info=()=>({name:repository,url,canPush:true,private:privateRepo});
 const client={
  authState:async()=>({authenticated:true,login:'tour-author'}),
  repository:async()=>{if(!exists)throw Object.assign(Error('Not found'),{status:404});return info();},
  createRepository:async spec=>{creations.push(spec);exists=true;privateRepo=spec.visibility==='private';await raw(null,['init','--bare',bare]);return info();},
  pages:async()=>{throw Error('No Pages calls expected.');},
  api:async endpoint=>{assert.match(endpoint,/\/contents\/config\/site-publication.json\?ref=/);const head=endpoint.split('=').at(-1);const data=await raw(bare,['show',head+':config/site-publication.json']);return {content:Buffer.from(data.output).toString('base64')};},
 };
 const run=async(exe,dir,args,options)=>{
  if(args[0]==='remote'&&args[1]==='get-url')return {code:0,output:url+'.git\n',error:''};
  return raw(dir,args.map(arg=>arg===url+'.git'?bare:arg),options);
 };
 const publisher=websites.publisher({git,cache:path.join(base,'cache'),dist,client,run,estimate:async()=>({missing:[]})});
 const controller=publishing.createPublishRun({git,client,publisher,userData,run});
 return {base,root,project,hosting,controller,creations,remoteHead,url,raw,bare};
}

for(const visibility of ['private','public'])test('one-step creates '+visibility+' GitHub destination without Pages, then reuses it',async t=>{
 const f=await fixture(t);
 const tour={root:f.root,project:f.project,hosting:f.hosting,sources:{}};
 const result=await f.controller.now(tour,{destination:'github',setup:{name:'demo',...(visibility==='public'?{private:false}:{})}});
 assert.equal(result.state,'in-sync',JSON.stringify(result));
 assert.equal(result.links[0].address,f.url);assert.equal(result.commit,await f.remoteHead());assert.equal(result.unchanged,false);
 assert.deepEqual(f.creations,[{owner:'tour-author',name:'demo',visibility}]);
 const saved=await records.readRecord(f.root);
 assert.equal(saved.places.github.private,visibility==='private');
 assert.equal(saved.places.github.webPage,false);
 assert.equal((await records.readFolders(path.join(f.base,'user')))[saved.places.github.siteId].folder,result.folder);
 const repeat=await f.controller.now(tour,{destination:'github',setup:{}});
 assert.equal(repeat.state,'in-sync',JSON.stringify(repeat));assert.equal(repeat.unchanged,true);assert.equal(result.commit,repeat.commit);
 if(visibility==='private'){
  const shallow=path.join(f.base,'shallow');
  await f.raw(null,['clone','--depth','1','--branch','main',new URL('file:///'+f.bare.replaceAll('\\','/')).href,shallow]);
  f.project.title='Changed';
  const update=await f.controller.now(tour,{destination:'github',setup:{}});
  assert.equal(update.state,'in-sync',JSON.stringify(update));assert.notEqual(update.commit,repeat.commit);
  await f.raw(shallow,['pull','--ff-only']);
  assert.equal((await f.raw(shallow,['rev-parse','HEAD'])).output.trim(),update.commit);
 }
});

test('Stop during preflight prevents build or upload',async t=>{
 const f=await fixture(t);
 const tour={root:f.root,project:f.project,hosting:f.hosting,sources:{}};
 const result=await f.controller.now(tour,{destination:'github',setup:{name:'demo'},progress:update=>{if(update.step==='checking')assert.equal(f.controller.stop(),true);}});
 assert.equal(result.state,'stopped');
 assert.deepEqual(f.creations,[]);
 assert.equal(f.controller.stop(),false);
});
test('preflight reports missing and oversized files at once, without creating the repository',async t=>{
 const f=await fixture(t),file=path.join(f.root,'big.webp');
 const fd=await fs.open(file,'w');try{await fd.truncate(150*1024*1024);}finally{await fd.close();}
 f.project.cover='big.webp';
 f.project.scenes[0].source='missing.sog';
 const result=await f.controller.now({root:f.root,project:f.project,hosting:f.hosting,sources:{}},{destination:'github',setup:{name:'demo'}});
 assert.equal(result.state,'failed',JSON.stringify(result));
 assert.deepEqual(result.problems.map(p=>p.code).sort(),['file-too-large','files-missing']);
 assert.deepEqual(f.creations,[]);
 await assert.rejects(fs.access(path.join(f.base,'Tour website')));
});
test('Stop during assembly removes the build and leaves no published revision',async t=>{
 const f=await fixture(t),tour={root:f.root,project:f.project,hosting:f.hosting,sources:{}};
 const result=await f.controller.now(tour,{destination:'github',setup:{name:'demo'},progress:update=>{
  if(update.step==='building'&&update.text.startsWith('Preparing website'))assert.equal(f.controller.stop(),true);
 }});
 assert.equal(result.state,'stopped',JSON.stringify(result));
 assert.deepEqual((await fs.readdir(path.join(f.base,'cache'))).filter(n=>n.startsWith('publish-')),[]);
 assert.deepEqual(await fs.readdir(path.join(f.base,'Tour website')),[]);
 await assert.rejects(f.remoteHead);
});
test('Stop after the final ref begins is no longer offered',async t=>{
 const f=await fixture(t),tour={root:f.root,project:f.project,hosting:f.hosting,sources:{}};
 let checks=0;
 const result=await f.controller.now(tour,{destination:'github',setup:{name:'demo'},progress:update=>{
  if(update.step==='confirming'){checks++;assert.equal(update.canStop,false);assert.equal(f.controller.stop(),false);}
 }});
 assert.equal(result.state,'in-sync',JSON.stringify(result));assert.ok(checks>0);
 assert.equal(await f.remoteHead(),result.commit);
});
test('Stop after the local save leaves a complete website and permits resume',async t=>{
 const f=await fixture(t), tour={root:f.root,project:f.project,hosting:f.hosting,sources:{}};
 let stopped=0;
 const result=await f.controller.now(tour,{destination:'github',setup:{name:'demo'},progress:update=>{
  if(update.step==='uploading'&&update.text.startsWith('Checking versioned files')){stopped++;assert.equal(f.controller.stop(),true);}
 }});
 assert.equal(result.state,'stopped',JSON.stringify(result));assert.equal(stopped,1);
 const local=path.join(f.base,'Tour website');
 const localHead=(await f.raw(local,['rev-parse','HEAD'])).output.trim();
 assert.equal((await f.raw(local,['status','--porcelain','--untracked-files=no'])).output.trim(),'');
 assert.deepEqual((await fs.readdir(path.join(f.base,'cache'))).filter(n=>n.startsWith('publish-')),[]);
 await assert.rejects(f.remoteHead);
 const resumed=await f.controller.now(tour,{destination:'github',setup:{}});
 assert.equal(resumed.state,'in-sync',JSON.stringify(resumed));
 assert.equal(resumed.commit,localHead);
 assert.equal(await f.remoteHead(),localHead);
});
