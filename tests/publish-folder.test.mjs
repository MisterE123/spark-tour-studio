import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {runGit}=require('../desktop/git.cjs');
const {checkFolder,useFolder,planMove,move}=require('../desktop/publish-folder.cjs');
const records=require('../desktop/publish-record.cjs');
const git={executable:'git'};
const id={siteId:'test-site-unique'};
const gitAt=(dir,...args)=>runGit(git.executable,dir,args);
const refusal=(code,phrase)=>error=>error.publishCode===code&&(!phrase||error.message.includes(phrase));
async function fixture(t){
 const base=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'studio-publish-folders-')));
 t.after(()=>fs.rm(base,{recursive:true,force:true}));
 const projectRoot=path.join(base,'project'), source=path.join(base,'website'), userData=path.join(base,'profile');
 await fs.mkdir(projectRoot);
 await fs.mkdir(path.join(source,'config'),{recursive:true});
 const marker={format:'spark-tour-site',version:1,siteId:id.siteId,files:['index.html'],title:'Museum'};
 const markerName=path.join(source,'config','site-publication.json');
 await fs.writeFile(markerName,JSON.stringify(marker));
 await fs.writeFile(path.join(source,'index.html'),'version one');
 await gitAt(source,'init','-b','main');
 await gitAt(source,'add','.');
 await gitAt(source,'-c','user.name=dot','-c','user.email=dot@example.invalid','commit','-m','first');
 await fs.writeFile(path.join(source,'index.html'),'version two');
 await gitAt(source,'add','.');
 await gitAt(source,'-c','user.name=dot','-c','user.email=dot@example.invalid','commit','-m','second');
 await records.writePlace(projectRoot,'github',{...id,repository:'someone/museum',destination:source});
 await records.rememberFolder(userData,id.siteId,source);
 return {base,source,target:path.join(base,'new website'),projectRoot,userData,git,record:id,marker,markerName};
}
test('checked find adopts a renamed website while retaining history',async t=>{
 const opts=await fixture(t);
 await fs.rename(opts.source,opts.target);
 const result=await checkFolder(opts.target,opts);
 assert.equal(result.versions,2);
 assert.equal((await records.readFolders(opts.userData))[id.siteId].folder,opts.source);
 assert.deepEqual(await useFolder(opts.target,opts),result);
 const located=await records.findFolder(opts);
 assert.equal(located.folder,opts.target);
});
test('wrong identity, overlap, absent path, and linked worktree are refused',async t=>{
 const opts=await fixture(t);
 await assert.rejects(checkFolder(opts.target,opts),refusal('folder-not-usable',"can't open"));
 await assert.rejects(checkFolder(opts.projectRoot,opts),refusal('folder-not-usable',"can't be inside"));
 await assert.rejects(checkFolder(opts.source,{...opts,record:{siteId:'different-tour'}}),refusal('folder-not-usable','different tour'));
 await gitAt(opts.source,'worktree','add','--detach',opts.target);
 await assert.rejects(checkFolder(opts.target,opts),refusal('folder-not-usable','linked Git worktree'));
 await fs.writeFile(opts.markerName,JSON.stringify({...opts.marker,siteId:'different-tour'}));
 await assert.rejects(checkFolder(opts.source,{...opts,record:{siteId:'different-tour'}}),refusal('folder-not-usable','other files'));
 assert.equal((await records.readFolders(opts.userData))[id.siteId].folder,opts.source);
});
test('move verifies both versions and keeps the original intact',async t=>{
 const opts=await fixture(t);
 await fs.mkdir(opts.target);
 const result=await move(opts);
 assert.equal(result.versions,2);
 assert.equal(result.oldFolder,opts.source);
 const [oldSite,newSite]=await Promise.all([checkFolder(opts.source,opts),checkFolder(opts.target,opts)]);
 assert.equal(oldSite.revision,newSite.revision);
 assert.equal(await fs.readFile(path.join(opts.source,'index.html'),'utf8'),'version two');
 assert.equal(await fs.readFile(path.join(opts.target,'index.html'),'utf8'),'version two');
 assert.equal((await records.readFolders(opts.userData))[id.siteId].folder,opts.target);
});
test('move refuses tracked/occupied targets and insufficient space before writing',async t=>{
 const opts=await fixture(t);
 await assert.rejects(planMove({...opts,available:async()=>0}),refusal('not-enough-space'));
 await assert.rejects(fs.stat(opts.target),{code:'ENOENT'});
 const outer=path.join(opts.base,'git-parent');
 await fs.mkdir(outer);
 await gitAt(outer,'init');
 await assert.rejects(planMove({...opts,target:path.join(outer,'nested')}),refusal('folder-not-usable','tracked by Git'));
 await fs.mkdir(opts.target);
 await fs.writeFile(path.join(opts.target,'existing.txt'),'keep me');
 await assert.rejects(move(opts),refusal('folder-not-usable','empty folder'));
 assert.equal(await fs.readFile(path.join(opts.target,'existing.txt'),'utf8'),'keep me');
});
test('interruption during copy, verification, or before switch preserves old link and cleans staging',async t=>{
 const opts=await fixture(t);
 for(const checkpoint of ['copy','verify','before-switch']){
  await assert.rejects(move({...opts,fault:async actual=>{if(actual===checkpoint)throw Error('injected stop');}}),/injected stop/);
  assert.equal((await records.readFolders(opts.userData))[id.siteId].folder,opts.source);
  assert.equal((await checkFolder(opts.source,opts)).versions,2);
  assert.deepEqual((await fs.readdir(opts.base)).sort(),['profile','project','website']);
 }
});

const {githubMethod,attachRepository}=require('../desktop/publish-methods/github.cjs');
test('GitHub attach reads the published branch and identity without any write calls',async()=>{
 const marker={format:'spark-tour-site',version:1,siteId:id.siteId,files:['index.html']};
 const revision='1'.repeat(40),calls=[];
 const toBlob=value=>({encoding:'base64',content:Buffer.from(JSON.stringify(value)).toString('base64')});
 const client={
  authState:async()=>({authenticated:true}),
  repository:async()=>({name:'museum/tour',defaultBranch:'main',private:true,canPush:true}),
  pages:async()=>({source:{branch:'gh-pages'},html_url:'https://museum.github.io/tour/'}),
  api:async(endpoint,{method='GET'}={})=>{
   assert.equal(method,'GET');calls.push(endpoint);
   if(endpoint.includes('site-publication'))return toBlob(marker);
   if(endpoint.includes('config/tour.json'))return toBlob({title:'Museum Tour'});
   if(endpoint.includes('/commits/'))return {commit:{committer:{date:'2026-12-04T00:00:00Z'}}};
   return {size:400};
  },
 };
 const network=async(_,args)=>{assert.equal(args[0],'ls-remote');return {output:revision+'\trefs/heads/gh-pages\n'};};
 const adapter=githubMethod({git,client,network});
 const different=await adapter.inspectAttach({address:'https://museum.github.io/tour/',place:{siteId:'other-site-id'}});
 assert.equal(different.sameTour,false);assert.equal(different.hasProjectIdentity,true);
 assert.equal(different.branch,'gh-pages');assert.equal(different.title,'Museum Tour');assert.equal(different.private,true);
 assert.equal(different.revision,revision);assert.equal(different.estimateBytes,409600);assert.equal(different.webPage,true);
 assert.ok(calls.some(s=>s.includes('?ref='+revision)));
 assert.equal((await adapter.inspectAttach({address:'git@github.com:museum/tour.git',place:id})).sameTour,true);
 assert.equal(attachRepository('https://github.com/museum/tour'),'museum/tour');
 assert.throws(()=>attachRepository('https://museum.github.io/tour/subpage'));
 await assert.rejects(githubMethod({git,network,client:{...client,repository:async()=>({canPush:false})}}).inspectAttach({address:'museum/tour'}),refusal('no-permission'));
 // Issue #45: what is at the address is said as it is, never as a sign-in: something else, nothing yet, a tour from an
 // earlier Studio (a version file without a publishing ID), or a tour this account cannot open.
 await assert.rejects(githubMethod({git,network,client:{...client,api:async()=>toBlob({format:'other'})}}).inspectAttach({address:'museum/tour'}),refusal('not-a-tour'));
 await assert.rejects(githubMethod({git,network:async()=>({output:''}),client}).inspectAttach({address:'museum/tour'}),refusal('nothing-published','Nothing is published'));
 const older=githubMethod({git,network,client:{...client,api:async endpoint=>endpoint.includes('site-publication')?toBlob({format:'spark-tour-site',version:1,files:['index.html']}):client.api(endpoint)}});
 await assert.rejects(older.inspectAttach({address:'museum/tour'}),error=>error.publishCode==='published-by-earlier'&&error.values.place==='museum/tour'&&/earlier version of Studio/.test(error.message));
 const unsafe=githubMethod({git,network,client:{...client,api:async endpoint=>endpoint.includes('site-publication')?toBlob({...marker,files:['../outside']}):client.api(endpoint)}});
 await assert.rejects(unsafe.inspectAttach({address:'museum/tour'}),refusal('published-by-earlier'));
 const hidden=githubMethod({git,network,client:{...client,authState:async()=>({authenticated:true,login:'visitor'}),repository:async()=>{throw Object.assign(Error('Not Found (HTTP 404)'),{status:404});}}});
 await assert.rejects(hidden.inspectAttach({address:'museum/tour'}),error=>error.publishCode==='no-permission'&&error.values.account==='visitor'&&error.values.place==='museum/tour');
 await assert.rejects(githubMethod({git,network,client:{...client,authState:async()=>({available:true,authenticated:false,state:'signed-out'})}}).inspectAttach({address:'museum/tour'}),refusal('sign-in-needed'));
});
test('move refuses dirty working trees before writing',async t=>{
 const opts=await fixture(t);
 await fs.writeFile(path.join(opts.source,'index.html'),'a hand edit');
 await assert.rejects(move(opts),refusal('folder-changed'));
 await assert.rejects(fs.stat(opts.target),{code:'ENOENT'});
});


test('connect preserves remote history, requires matching confirmation, and adopts the folder next time',async t=>{
 const opts=await fixture(t);
 const freshRoot=path.join(opts.base,'second project');
 await fs.mkdir(freshRoot);
 const head=(await gitAt(opts.source,'rev-parse','HEAD')).output.trim();
 const markerBlob={encoding:'base64',content:Buffer.from(JSON.stringify(opts.marker)).toString('base64')};
 const client={authState:async()=>({authenticated:true}),repository:async()=>({name:'someone/museum',defaultBranch:'main',private:true,canPush:true}),pages:async()=>null,
  api:async endpoint=>endpoint.includes('site-publication')?markerBlob:endpoint.includes('config/tour.json')?{encoding:'base64',content:Buffer.from('{"title":"Museum"}').toString('base64')}:endpoint.includes('/commits/')?{commit:{committer:{date:'2026-12-04T00:00:00Z'}}}:{size:100}};
 let downloads=0;
 const network=async(_,args)=>{
  if(args[0]==='ls-remote')return {output:head+'\trefs/heads/main\n'};
  assert.equal(args[2],'clone');assert.equal(args.at(-2),'https://github.com/someone/museum.git');downloads++;
  const folder=args.at(-1);
  await gitAt(opts.base,'clone','--no-local','--no-checkout','--single-branch','--branch','main','--',opts.source,folder);
  await gitAt(folder,'remote','set-url','origin',args.at(-2));
 };
 const api=githubMethod({git,client,network,userData:opts.userData});
 const params={root:freshRoot,address:'someone/museum'}, target=path.join(opts.base,'second project website');
 const found=await api.attach(params);
 assert.equal(found.needsConfirmation,true);
 assert.equal((await api.attach({...params,confirm:{...found,revision:'0'.repeat(40)}})).needsConfirmation,true);
 assert.equal(downloads,0);await assert.rejects(fs.stat(target),{code:'ENOENT'});
 await fs.mkdir(target);
 await fs.writeFile(path.join(target,'keep.txt'),'not Studio');
 await assert.rejects(api.attach({...params,confirm:found}),refusal('folder-not-usable','other files'));
 assert.equal(await fs.readFile(path.join(target,'keep.txt'),'utf8'),'not Studio');
 await fs.unlink(path.join(target,'keep.txt'));
 const connected=await api.attach({...params,confirm:found});
 assert.equal(connected.adopted,false);assert.equal(connected.versions,2);assert.equal(connected.folder,target);
 assert.equal(downloads,1);
 assert.equal((await records.readRecord(freshRoot)).places.github.last.commit,head);
 const again=await api.attach(params);
 assert.equal(again.adopted,true);assert.equal(downloads,1);
 assert.equal((await gitAt(opts.source,'rev-parse','HEAD')).output.trim(),head);
});
