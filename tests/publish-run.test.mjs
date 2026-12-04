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

async function fixture(t,{estimate=async()=>({missing:[]})}={}) {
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
  api:async endpoint=>{assert.match(endpoint,/\/contents\/config\/site-publication.json\?ref=/);const head=endpoint.split('=').at(-1);const data=await raw(bare,['show',head+':config/site-publication.json']).catch(()=>{throw Object.assign(Error('HTTP 404: Not Found'),{status:404});});return {content:Buffer.from(data.output).toString('base64')};},
 };
 const run=async(exe,dir,args,options)=>{
  if(args[0]==='remote'&&args[1]==='get-url')return {code:0,output:url+'.git\n',error:''};
  return raw(dir,args.map(arg=>arg===url+'.git'?bare:arg),options);
 };
 const publisher=websites.publisher({git,cache:path.join(base,'cache'),dist,client,run,estimate});
 const controller=publishing.createPublishRun({git,client,publisher,userData,run});
 const seedRemote=async hidden=>{exists=true;privateRepo=hidden;await raw(null,['init','--bare',bare]);};
 return {base,root,project,hosting,controller,creations,remoteHead,url,raw,bare,seedRemote,publisher};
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

for(const visibility of ['private','public'])test('uses an existing empty '+visibility+' repository without changing its visibility',async t=>{
 const f=await fixture(t);
 await f.seedRemote(visibility==='private');
 const result=await f.controller.now({root:f.root,project:f.project,hosting:f.hosting,sources:{}},{destination:'github',setup:{name:'demo',private:visibility!=='private'}});
 assert.equal(result.state,'in-sync',JSON.stringify(result));
 assert.equal((await records.readRecord(f.root)).places.github.private,visibility==='private');
 assert.deepEqual(f.creations,[]);
 assert.equal(await f.remoteHead(),result.commit);
});
test('refuses a non-tour GitHub repository before creating a working website',async t=>{
 const f=await fixture(t),foreign=path.join(f.base,'unrelated');
 await f.seedRemote(false);
 await fs.mkdir(foreign);
 await f.raw(foreign,['init','-b','main']);
 await f.raw(foreign,['config','user.name','Test']);
 await f.raw(foreign,['config','user.email','test@example.invalid']);
 await fs.writeFile(path.join(foreign,'README.md'),'A different project');
 await f.raw(foreign,['add','README.md']);await f.raw(foreign,['commit','-m','Unrelated']);
 await f.raw(foreign,['push',f.bare,'main']);
 const head=await f.remoteHead();
 const result=await f.controller.now({root:f.root,project:f.project,hosting:f.hosting,sources:{}},{destination:'github',setup:{name:'demo'}});
 assert.equal(result.state,'failed');
 assert.equal(result.problems[0].code,'file-in-the-way');
 assert.equal(await f.remoteHead(),head);
 await assert.rejects(fs.access(path.join(f.base,'Tour website')));
});
test('a migrated include-hosted preference downloads the RAD graph for the repository',async t=>{
 const f=await fixture(t);
 await f.seedRemote(true);
 const {createServer}=await import('node:http'),{radFixture}=await import('./fixtures.mjs'),sample=radFixture('part.radc');
 const server=createServer((request,response)=>{
  if(request.url==='/scene.rad')return response.end(sample.rad);
  if(request.url==='/part.radc')return response.end(sample.chunk);
  response.writeHead(404).end();
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 f.project.scenes[0].source='http://127.0.0.1:'+server.address().port+'/scene.rad';
 const legacy={mode:'local',repository:'tour-author/demo',branch:'main',pushToGithub:true,portable:true};
 await fs.writeFile(path.join(f.root,'.spark-tour-publish.json'),JSON.stringify(legacy));
 const result=await f.controller.now({root:f.root,project:f.project,hosting:f.hosting,sources:{}},{destination:'github',setup:{}});
 assert.equal(result.state,'in-sync',JSON.stringify(result));
 const published=JSON.parse(await fs.readFile(path.join(result.folder,'config','tour.json'),'utf8'));
 assert.match(published.scenes[0].source,/^imports\/remote-\d+\/asset\.rad$/);
 assert.deepEqual(await fs.readFile(path.join(result.folder,path.dirname(published.scenes[0].source),'part.radc')),sample.chunk);
 assert.equal((await records.readRecord(f.root)).places.github.includeHosted,true);
});
test('online GitHub status checks the recorded branch through GitHub, not the tour URL',async()=>{
 const {default:module}=await import('../desktop/publish-methods/github.cjs');
 const calls=[],commit='1'.repeat(40);
 const method=module.githubMethod({client:{
  authState:async()=>({authenticated:true,login:'owner'}),
  repository:async value=>{calls.push(value);return {name:value,private:true};},
  api:async endpoint=>{calls.push(endpoint);return {commit:{sha:commit}};},
 }});
 assert.deepEqual(await method.status({place:{repository:'owner/tour',branch:'release/site'}}),{signedIn:true,account:'owner',private:true,commit});
 assert.deepEqual(calls,['owner/tour','repos/owner/tour/branches/release%2Fsite']);
});

test('the old two-step publisher can update a folder made by the new publisher',async t=>{
 const f=await fixture(t),tour={root:f.root,project:f.project,hosting:f.hosting,sources:{}};
 const first=await f.controller.now(tour,{destination:'github',setup:{name:'demo'}});
 assert.equal(first.state,'in-sync',JSON.stringify(first));
 f.project.title='Updated from the old workflow';
 const review=await f.publisher.prepare({...tour,destination:first.folder,mode:'local',pushToGithub:true,repository:'tour-author/demo',branch:'main'});
 const second=await f.publisher.publish(review.id);
 assert.equal(second.status,'uploaded',second.error);
 assert.notEqual(second.commit,first.commit);
 assert.equal(await f.remoteHead(),second.commit);
 const repeated=await f.controller.now(tour,{destination:'github',setup:{}});
 assert.equal(repeated.state,'in-sync',JSON.stringify(repeated));assert.equal(repeated.commit,second.commit);
});

// Issue #38: the setup check through the run controller says what a GitHub name holds, by the publishing ID in
// the repository's version file: free, this tour (the panel offers "Connect to that tour"), or something else.
test('the GitHub setup check through the run controller: free, this tour, another tour, something else',async t=>{
 const f=await fixture(t),tour={root:f.root,project:f.project,hosting:f.hosting,sources:{}};
 const check=()=>f.controller.checkSetup(f.root,{destination:'github',setup:{name:'demo'}});
 const free=await check();
 assert.equal(free.availability,'free',JSON.stringify(free));
 const published=await f.controller.now(tour,{destination:'github',setup:{name:'demo'}});
 assert.equal(published.state,'in-sync',JSON.stringify(published));
 const saved=await records.readRecord(f.root),siteId=saved.places.github.siteId;
 assert.ok(siteId);
 const marker=JSON.parse((await f.raw(f.bare,['show','main:config/site-publication.json'])).output);
 assert.equal(marker.siteId,siteId);
 const same=await check();
 assert.equal(same.availability,'this-tour',JSON.stringify(same));
 assert.equal(same.title,marker.title);assert.equal(same.publishedAt,marker.publishedAt);
 // The project's record names this tour under another repository name (renamed or moved on GitHub): still this tour.
 await records.writePlace(f.root,'github',{...saved.places.github,repository:'tour-author/old-name'});
 const renamed=await check();
 assert.equal(renamed.availability,'this-tour',JSON.stringify(renamed));
 assert.equal(renamed.siteId,siteId);assert.equal(renamed.title,marker.title);
 // Another Studio tour: the project's ID is a different one.
 await records.writePlace(f.root,'github',{...saved.places.github,siteId:'another-tour-id-0001'});
 const other=await check();
 assert.equal(other.problems?.[0]?.code,'file-in-the-way',JSON.stringify(other));
 // A project with no publishing ID cannot be this tour, even with the same content and the same name.
 await fs.rm(path.join(f.root,records.recordName));
 const none=await check();
 assert.equal(none.problems?.[0]?.code,'file-in-the-way',JSON.stringify(none));
 // Something that is not a Studio tour at all.
 const foreign=path.join(f.base,'unrelated');
 await fs.mkdir(foreign);await f.raw(foreign,['init','-b','main']);
 await f.raw(foreign,['config','user.name','Test']);await f.raw(foreign,['config','user.email','test@example.invalid']);
 await fs.writeFile(path.join(foreign,'README.md'),'A different project');
 await f.raw(foreign,['add','README.md']);await f.raw(foreign,['commit','-m','Unrelated']);
 await f.raw(foreign,['push','--force',f.bare,'main']);
 await records.writePlace(f.root,'github',saved.places.github);
 const elsewhere=await check();
 assert.equal(elsewhere.problems?.[0]?.code,'file-in-the-way',JSON.stringify(elsewhere));
});

// README 5.16 through the GitHub destination: a scene found where it is hosted is not sent, the others are,
// the 1 GB check sees only what is sent, and the next version removes files that are now hosted.
test('GitHub: a scene found where it is hosted is not sent; the next version removes its files; the size check counts only what is sent',async t=>{
 const sized=[];
 const f=await fixture(t,{estimate:async options=>{sized.push(structuredClone(options.hosting));return {missing:[],bytes:1,overPagesLimit:false};}});
 const {radFixture}=await import('./fixtures.mjs'),sceneHost=(await import('../desktop/publish-scene-host.cjs')).default;
 for(const name of ['near','far']){const {rad,chunk}=radFixture(name+'.radc');await fs.mkdir(path.join(f.root,name));await fs.writeFile(path.join(f.root,name,name+'.rad'),rad);await fs.writeFile(path.join(f.root,name,name+'.radc'),chunk);}
 f.project.scenes=[newScene('near','Near','near/near.rad'),newScene('far','Far','far/far.rad')];f.project.startScene='near';
 const address='https://files.example.test/tour/';
 const tour={root:f.root,project:f.project,hosting:{assetBaseUrl:address,sceneUrls:{}},sources:{}};
 const tree=async()=>(await f.raw(f.bare,['ls-tree','-r','--name-only','main'])).output.split('\n').filter(Boolean);
 const hostingOnGithub=async()=>JSON.parse((await f.raw(f.bare,['show','main:config/hosting.json'])).output);
 // Not checked: both scenes are sent and the published tour loads them from its own files.
 let result=await f.controller.now(tour,{destination:'github',setup:{name:'demo'}});
 assert.equal(result.state,'in-sync',JSON.stringify(result));
 let files=await tree();
 for(const name of ['near/near.rad','near/near.radc','far/far.rad','far/far.radc'])assert.ok(files.includes(name),name);
 assert.deepEqual(await hostingOnGithub(),{assetBaseUrl:'./',sceneUrls:{}});
 assert.equal(sized.at(-1).assetBaseUrl,'./');
 // Far found there, near not: far's files leave GitHub in an ordinary new version; near stays.
 await sceneHost.rememberChecks(f.root,f.project,[{key:'scene:far',address:address+'far/far.rad',found:true},{key:'scene:near',address:address+'near/near.rad',found:false}]);
 const first=result.commit;
 result=await f.controller.now(tour,{destination:'github',setup:{}});
 assert.equal(result.state,'in-sync',JSON.stringify(result));
 assert.notEqual(result.commit,first);
 assert.equal((await f.raw(f.bare,['rev-parse','main~1'])).output.trim(),first,'one ordinary version on top of the last');
 files=await tree();
 assert.equal(files.some(name=>name.startsWith('far/')),false);
 for(const name of ['near/near.rad','near/near.radc'])assert.ok(files.includes(name),name);
 assert.deepEqual(await hostingOnGithub(),{assetBaseUrl:'./',sceneUrls:{far:address+'far/far.rad'}});
 assert.deepEqual(sized.at(-1),{assetBaseUrl:'./',sceneUrls:{far:address+'far/far.rad'}},'the size check is given the hosting that is published');
});
