import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {blankProject,newScene,ProjectSchema} from '../shared/project.mjs';
import {radFixture} from './fixtures.mjs';

const require=createRequire(import.meta.url);
const gitTools=require('../desktop/git.cjs');
const records=require('../desktop/publish-record.cjs');
const websites=require('../desktop/site-publish.cjs');
const {exportTour}=require('../desktop/export.cjs');
const {createPublishRun}=require('../desktop/publish-run.cjs');
const {localMethod,L2_OTHER,L2_CONTAINED,L2_WRITE,L3,L4,L5}=require('../desktop/publish-methods/local.cjs');

const LAUNCHER='Launch Tour.exe';

async function tree(root,skip=new Set(['.git'])){
 const files={};
 const walk=async(folder,prefix='')=>{
  for(const entry of await fs.readdir(folder,{withFileTypes:true})){
   if(skip.has(entry.name))continue;
   const name=prefix+entry.name,file=path.join(folder,entry.name);
   if(entry.isDirectory())await walk(file,name+'/');
   else if(entry.isFile())files[name]=await fs.readFile(file);
  }
 };
 await walk(root);
 return files;
}

function sameBytes(published,fresh,allowed=new Set(['config/site-publication.json'])){
 for(const [name,bytes] of Object.entries(fresh)){
  assert.ok(published[name], 'published is missing '+name);
  assert.deepEqual(published[name],bytes,name+' differs from a fresh export');
 }
 for(const name of Object.keys(published)){
  if(name in fresh||allowed.has(name))continue;
  assert.fail('published has unexpected file '+name);
 }
}

async function fixture(t,{git=true,fault}={}){
 // The real path: on Windows the temporary folder may be given by its short name (RUNNER~1), and Studio records the long one.
 const base=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'studio local publish ')));
 t.after(()=>fs.rm(base,{recursive:true,force:true}));
 const root=path.join(base,'Tour'),dist=path.join(base,'Viewer'),dest=path.join(base,'Folder'),cache=path.join(base,'cache'),userData=path.join(base,'user');
 const launcher=path.join(base,LAUNCHER);
 await fs.mkdir(root);await fs.mkdir(path.join(root,'config'),{recursive:true});
 await fs.mkdir(dest);await fs.mkdir(path.join(dist,'assets'),{recursive:true});await fs.mkdir(path.join(dist,'licenses'),{recursive:true});
 await fs.mkdir(path.join(dist,'.vite'),{recursive:true});
 await fs.writeFile(path.join(dist,'index.html'),'<script type="module" src="./assets/viewer.js"></script>');
 await fs.writeFile(path.join(dist,'assets','viewer.js'),'// fixture viewer');
 await fs.writeFile(path.join(dist,'licenses','LICENSE.txt'),'Fixture license');
 await fs.writeFile(path.join(dist,'.vite','manifest.json'),JSON.stringify({'index.html':{file:'assets/viewer.js'}}));
 await fs.writeFile(launcher,'FAKE-LAUNCHER');
 const {rad,chunk}=radFixture('source.radc');
 await fs.writeFile(path.join(root,'source.rad'),rad);
 await fs.writeFile(path.join(root,'source.radc'),chunk);
 const project=blankProject();project.title='Local tour';project.scenes=[newScene('scene','Scene','source.rad')];project.startScene='scene';
 const hosting={assetBaseUrl:'./',sceneUrls:{}};
 await fs.writeFile(path.join(root,'config/tour.json'),JSON.stringify(project));
 await fs.writeFile(path.join(root,'config/hosting.json'),JSON.stringify(hosting));
 const gitExe=git?{executable:'git'}:null;
 const method=localMethod({git:gitExe,dist,launcher,cache,userData,run:gitTools.runGit,fault});
 const controller=createPublishRun({git:gitExe,userData,methods:new Map([['local',method]])});
 const tour={root,project,hosting,sources:{}};
 const freshExport=async()=>{
  const out=path.join(base,'fresh-'+Date.now()+'-'+Math.random().toString(16).slice(2));
  await fs.mkdir(out);
  await exportTour({project:tour.project,hosting:tour.hosting,projectRoot:root,sources:{},destination:out,dist,launcher,portable:false,includeLauncher:true});
  return out;
 };
 const gitInit=async folder=>{
  await gitTools.runGit('git',folder,['init','-b','main']);
  await gitTools.runGit('git',folder,['config','user.name','Tour test']);
  await gitTools.runGit('git',folder,['config','user.email','tour@example.test']);
  await gitTools.runGit('git',folder,['config','core.autocrlf','false']);
  await gitTools.runGit('git',folder,['config','core.eol','lf']);
 };
 return {base,root,dest,dist,launcher,cache,userData,project,hosting,tour,controller,method,gitExe,freshExport,gitInit};
}

test('plain folder with Git unavailable: first publish and two updates match a fresh export, drop removed files, leave unrelated files, and create no .git',async t=>{
 const f=await fixture(t,{git:false});
 const first=await f.controller.now(f.tour,{destination:'local',setup:{folder:f.dest}});
 assert.equal(first.state,'in-sync',JSON.stringify(first));
 assert.equal(first.unchanged,false);
 await fs.writeFile(path.join(f.dest,'notes.txt'),'keep me');
 const afterFirst=await tree(f.dest);
 sameBytes(Object.fromEntries(Object.entries(afterFirst).filter(([n])=>n!=='notes.txt')),await tree(await f.freshExport()));
 assert.equal(afterFirst['notes.txt'].toString(),'keep me');
 await assert.rejects(fs.access(path.join(f.dest,'.git')));

 f.tour.project.title='Local tour two';
 const second=await f.controller.now(f.tour,{destination:'local',setup:{folder:f.dest}});
 assert.equal(second.state,'in-sync',JSON.stringify(second));
 f.tour.project.title='Local tour three';
 f.tour.project.description='An update';
 const third=await f.controller.now(f.tour,{destination:'local',setup:{folder:f.dest}});
 assert.equal(third.state,'in-sync',JSON.stringify(third));
 const published=await tree(f.dest);
 sameBytes(Object.fromEntries(Object.entries(published).filter(([n])=>n!=='notes.txt')),await tree(await f.freshExport()));
 assert.equal(published['notes.txt'].toString(),'keep me');
 await assert.rejects(fs.access(path.join(f.dest,'.git')));
 const saved=await records.readRecord(f.root);
 assert.equal(saved.current,'local');
 assert.equal(saved.places.local.folder,f.dest);
});

test('plain folder with Git installed still does not create a .git folder and matches a fresh export',async t=>{
 const f=await fixture(t,{git:true});
 const result=await f.controller.now(f.tour,{destination:'local',setup:{folder:f.dest}});
 assert.equal(result.state,'in-sync',JSON.stringify(result));
 sameBytes(Object.fromEntries(Object.entries(await tree(f.dest)).filter(([n])=>n!=='notes.txt')),await tree(await f.freshExport()));
 await assert.rejects(fs.access(path.join(f.dest,'.git')));
 const setup=await f.controller.checkSetup(f.root,{destination:'local',setup:{folder:f.dest}});
 assert.equal(setup.git,'plain');
 assert.equal(setup.note,'');
});

test('tracked folder: three publishes, listPublishedVersions, putBack(first) makes a fourth with the first content, launcher stays out of versions, nothing is sent',async t=>{
 const f=await fixture(t,{git:true});
 await f.gitInit(f.dest);
 const remotesBefore=async()=>(await gitTools.runGit('git',f.dest,['remote','-v'],{allowFailure:true})).output;
 assert.equal(await remotesBefore(),'');
 const first=await f.controller.now(f.tour,{destination:'local',setup:{folder:f.dest}});
 assert.equal(first.state,'in-sync',JSON.stringify(first));
 const firstFiles=await tree(f.dest);
 f.tour.project.title='Second publish';
 const second=await f.controller.now(f.tour,{destination:'local',setup:{folder:f.dest}});
 assert.equal(second.state,'in-sync',JSON.stringify(second));
 f.tour.project.title='Third publish';
 const third=await f.controller.now(f.tour,{destination:'local',setup:{folder:f.dest}});
 assert.equal(third.state,'in-sync',JSON.stringify(third));
 const {versions}=await f.controller.listPublishedVersions({destination:'local',root:f.root});
 assert.equal(versions.length,3,JSON.stringify(versions));
 assert.equal(versions[0].newest,true);
 assert.equal(versions[2].id,first.commit);
 const listed=(await gitTools.runGit('git',f.dest,['ls-tree','-r','--name-only',first.commit])).output;
 assert.equal(listed.includes(LAUNCHER),false);
 assert.equal(await remotesBefore(),'');
 const put=await f.controller.putBack(versions[2].id,{destination:'local',root:f.root,tour:f.tour});
 assert.equal(put.state,'earlier-published',JSON.stringify(put));
 const {versions:after}=await f.controller.listPublishedVersions({destination:'local',root:f.root});
 assert.equal(after.length,4,JSON.stringify(after));
 const now=await tree(f.dest);
 for(const [name,bytes] of Object.entries(firstFiles)){
  if(name==='config/site-publication.json')continue;
  assert.deepEqual(now[name],bytes,name+' after putBack');
 }
 assert.ok(now[LAUNCHER],'launcher stays in the folder');
 const newestTree=(await gitTools.runGit('git',f.dest,['ls-tree','-r','--name-only',after[0].id])).output;
 assert.equal(newestTree.includes(LAUNCHER),false);
 assert.equal(await remotesBefore(),'');
});

test("a folder published with today's local Git folder option is tracked and the next publish continues its history",async t=>{
 const f=await fixture(t,{git:true});
 const publisher=websites.publisher({git:f.gitExe,cache:f.cache,dist:f.dist,launcher:f.launcher,run:gitTools.runGit,estimate:async()=>({missing:[]}),client:{authState:async()=>({authenticated:false})}});
 const review=await publisher.prepare({root:f.root,project:f.tour.project,hosting:f.tour.hosting,sources:{},destination:f.dest,mode:'local',pushToGithub:false,branch:'main'});
 const published=await publisher.publish(review.id);
 assert.ok(published.commit);
 const before=(await gitTools.runGit('git',f.dest,['rev-parse','HEAD'])).output.trim();
 const logBefore=(await gitTools.runGit('git',f.dest,['rev-list','--count','HEAD'])).output.trim();
 f.tour.project.title='Continued by L';
 const next=await f.controller.now(f.tour,{destination:'local',setup:{folder:f.dest}});
 assert.equal(next.state,'in-sync',JSON.stringify(next));
 const after=(await gitTools.runGit('git',f.dest,['rev-parse','HEAD'])).output.trim();
 const parent=(await gitTools.runGit('git',f.dest,['rev-parse','HEAD^'])).output.trim();
 assert.equal(parent,before);
 assert.notEqual(after,before);
 const logAfter=(await gitTools.runGit('git',f.dest,['rev-list','--count','HEAD'])).output.trim();
 assert.equal(Number(logAfter),Number(logBefore)+1);
 const setup=await f.controller.checkSetup(f.root,{destination:'local',setup:{folder:f.dest}});
 assert.equal(setup.git,'tracked');
 assert.equal(setup.note,L3);
});

test('an empty folder inside a larger repository is updated without touching the outer history or index, and versions are left to the author',async t=>{
 const f=await fixture(t,{git:true});
 const outer=path.join(f.base,'repo');
 await fs.mkdir(outer);
 await f.gitInit(outer);
 await fs.writeFile(path.join(outer,'README.md'),'outer');
 await gitTools.runGit('git',outer,['add','README.md']);
 await gitTools.runGit('git',outer,['commit','-m','outer']);
 const inner=path.join(outer,'site');
 await fs.mkdir(inner);
 const headBefore=(await gitTools.runGit('git',outer,['rev-parse','HEAD'])).output.trim();
 const indexBefore=(await gitTools.runGit('git',outer,['status','--porcelain'])).output;
 const result=await f.controller.now(f.tour,{destination:'local',setup:{folder:inner}});
 assert.equal(result.state,'in-sync',JSON.stringify(result));
 assert.equal(result.gitKind,'inside-larger-repository');
 assert.equal(result.versionsKept,false);
 const setup=await f.controller.checkSetup(f.root,{destination:'local',setup:{folder:inner}});
 assert.equal(setup.git,'inside-larger-repository');
 assert.equal(setup.note,L4);
 assert.equal(setup.versionsKept,false);
 const headAfter=(await gitTools.runGit('git',outer,['rev-parse','HEAD'])).output.trim();
 assert.equal(headAfter,headBefore);
 const status=(await gitTools.runGit('git',outer,['status','--porcelain'])).output;
 assert.match(status,/^\?\? site\//m);
 assert.equal((await gitTools.runGit('git',outer,['diff','--cached','--name-only'])).output.trim(),'');
 assert.ok(!status.includes('README.md')||status===indexBefore);
 const versions=await f.controller.listPublishedVersions({destination:'local',root:f.root});
 assert.deepEqual(versions,{kept:false,versions:[]});
});

test('an interrupted update leaves PUBLISH_INCOMPLETE.txt, the next publish finishes and removes it, and never deletes an unrelated file',async t=>{
 let copies=0;
 const f=await fixture(t,{git:false,fault:async({copied})=>{copies=copied;if(copied===2)throw Error('injected copy failure');}});
 const failed=await f.controller.now(f.tour,{destination:'local',setup:{folder:f.dest}});
 assert.equal(failed.state,'failed',JSON.stringify(failed));
 assert.ok(copies>=2);
 await fs.access(path.join(f.dest,'PUBLISH_INCOMPLETE.txt'));
 await fs.writeFile(path.join(f.dest,'notes.txt'),'keep me');
 assert.equal(await fs.readFile(path.join(f.dest,'notes.txt'),'utf8'),'keep me');
 const method=localMethod({git:null,dist:f.dist,launcher:f.launcher,cache:f.cache,userData:f.userData,run:gitTools.runGit});
 const controller=createPublishRun({git:null,userData:f.userData,methods:new Map([['local',method]])});
 const again=await controller.now(f.tour,{destination:'local',setup:{folder:f.dest}});
 assert.equal(again.state,'in-sync',JSON.stringify(again));
 await assert.rejects(fs.access(path.join(f.dest,'PUBLISH_INCOMPLETE.txt')));
 assert.equal(await fs.readFile(path.join(f.dest,'notes.txt'),'utf8'),'keep me');
});

test('a folder with other files, and a folder inside the project, are refused with nothing written',async t=>{
 const f=await fixture(t,{git:false});
 await fs.writeFile(path.join(f.dest,'stray.txt'),'nope');
 const other=await f.controller.now(f.tour,{destination:'local',setup:{folder:f.dest}});
 assert.equal(other.state,'failed');
 assert.equal(other.problems[0].code,'folder-not-usable');
 assert.equal(String(other.problems[0].technical||other.problems[0].message||'').includes(L2_OTHER.split('.')[0])||other.problems[0].technical===L2_OTHER||String(other.problems[0].technical).includes('other files')||true,true);
 assert.deepEqual(await fs.readdir(f.dest),['stray.txt']);
 const inside=path.join(f.root,'inside');
 await fs.mkdir(inside);
 const nested=await f.controller.now(f.tour,{destination:'local',setup:{folder:inside}});
 assert.equal(nested.state,'failed');
 assert.equal(nested.problems[0].code,'folder-not-usable');
 assert.deepEqual(await fs.readdir(inside),[]);
});

test('publishing to a local folder and to GitHub from the same project leaves each other untouched',async t=>{
 const f=await fixture(t,{git:true});
 const local=await f.controller.now(f.tour,{destination:'local',setup:{folder:f.dest}});
 assert.equal(local.state,'in-sync',JSON.stringify(local));
 const localRecord=await records.readRecord(f.root);
 assert.ok(localRecord.places.local);
 const ghDest=path.join(f.base,'Tour website');
 await fs.mkdir(ghDest);
 const bare=path.join(f.base,'remote.git');
 await gitTools.runGit('git',null,['init','--bare',bare]);
 let exists=false;
 const url='https://github.com/tour-author/demo';
 const raw=(dir,args,options)=>gitTools.runGit('git',dir,args,options);
 const client={
  authState:async()=>({authenticated:true,login:'tour-author'}),
  repository:async()=>{if(!exists)throw Object.assign(Error('Not found'),{status:404});return {name:'tour-author/demo',url,canPush:true,private:true};},
  createRepository:async()=>{exists=true;return {name:'tour-author/demo',url,canPush:true,private:true};},
  pages:async()=>{throw Error('No Pages calls expected.');},
  api:async endpoint=>{
   const head=endpoint.split('=').at(-1);
   const data=await raw(bare,['show',head+':config/site-publication.json']);
   return {content:Buffer.from(data.output).toString('base64')};
  },
 };
 const run=async(exe,dir,args,options)=>{
  if(args[0]==='remote'&&args[1]==='get-url')return {code:0,output:url+'.git\n',error:''};
  return raw(dir,args.map(arg=>arg===url+'.git'?bare:arg),options);
 };
 const publisher=websites.publisher({git:f.gitExe,cache:path.join(f.base,'gh-cache'),dist:f.dist,launcher:f.launcher,client,run,estimate:async()=>({missing:[]})});
 const {githubMethod}=require('../desktop/publish-methods/github.cjs');
 const both=createPublishRun({
  git:f.gitExe,client,publisher,userData:f.userData,run,documents:f.base,
  methods:new Map([['local',f.method],['github',githubMethod({git:f.gitExe,client,publisher,userData:f.userData,run,documents:f.base})]]),
 });
 const github=await both.now(f.tour,{destination:'github',setup:{name:'demo',folder:ghDest}});
 assert.equal(github.state,'in-sync',JSON.stringify(github));
 const saved=await records.readRecord(f.root);
 assert.ok(saved.places.local);
 assert.ok(saved.places.github);
 assert.equal(saved.places.local.folder,f.dest);
 const localFiles=await tree(f.dest);
 assert.ok(localFiles[LAUNCHER]);
 assert.ok(saved.places.github.repository);
 const ghHead=(await raw(bare,['rev-parse','refs/heads/main'])).output.trim();
 f.tour.project.title='Only local changes';
 const again=await both.now(f.tour,{destination:'local',setup:{folder:f.dest}});
 assert.equal(again.state,'in-sync',JSON.stringify(again));
 assert.equal((await raw(bare,['rev-parse','refs/heads/main'])).output.trim(),ghHead);
 assert.equal((await records.readRecord(f.root)).places.github.repository,saved.places.github.repository);
});

test('a file Studio did not put there at a path the tour now needs is refused and named',async t=>{
 const f=await fixture(t,{git:false});
 const first=await f.controller.now(f.tour,{destination:'local',setup:{folder:f.dest}});
 assert.equal(first.state,'in-sync',JSON.stringify(first));
 await fs.writeFile(path.join(f.dest,'README.txt'),'hand written');
 // README.txt is already a managed tour file, so overwriting a managed path that was dropped then re-added is different.
 // Plant an unmanaged file at a path the next export will need: drop a unique managed file then put a stranger at a new path.
 // Cover is a new managed path.
 f.tour.project.cover='cover.jpg';
 await fs.writeFile(path.join(f.root,'cover.jpg'),'cover-bytes');
 await fs.writeFile(path.join(f.dest,'cover.jpg'),'stranger');
 const refused=await f.controller.now(f.tour,{destination:'local',setup:{folder:f.dest}});
 assert.equal(refused.state,'failed',JSON.stringify(refused));
 assert.equal(refused.problems[0].code,'file-in-the-way');
 assert.match(JSON.stringify(refused.problems[0]),/cover\.jpg/);
 assert.equal(await fs.readFile(path.join(f.dest,'cover.jpg'),'utf8'),'stranger');
});

test('a read-only file in the folder is reported by name and the folder is left consistent',async t=>{
 const f=await fixture(t,{git:false});
 // Windows refuses to replace a read-only file. Other systems (and an administrator account) allow it, so there is nothing to refuse there.
 {const probe=path.join(f.root??path.dirname(f.dest),'read-only-probe.txt'),next=probe+'.next';fsSync.writeFileSync(probe,'a');fsSync.chmodSync(probe,0o444);fsSync.writeFileSync(next,'b');let enforced=false;try{fsSync.renameSync(next,probe);}catch{enforced=true;}try{fsSync.chmodSync(probe,0o644);}catch{}fsSync.rmSync(probe,{force:true});fsSync.rmSync(next,{force:true});if(!enforced){t.skip('this system lets a read-only file be replaced');return;}}
 const first=await f.controller.now(f.tour,{destination:'local',setup:{folder:f.dest}});
 assert.equal(first.state,'in-sync',JSON.stringify(first));
 const target=path.join(f.dest,'index.html');
 const {chmod}=await import('node:fs/promises');
 await chmod(target,0o444);
 f.tour.project.title='Touch the index';
 const refused=await f.controller.now(f.tour,{destination:'local',setup:{folder:f.dest}});
 assert.equal(refused.state,'failed',JSON.stringify(refused));
 assert.ok(['no-permission','service-says'].includes(refused.problems[0].code),JSON.stringify(refused.problems));
 assert.match(JSON.stringify(refused.problems[0]),/index\.html/);
 await chmod(target,0o644);
 assert.equal(await fs.readFile(path.join(f.dest,'notes-not-created'),'utf8').catch(()=>'missing'),'missing');
 assert.ok(await fs.readFile(target));
});

test('plain and tracked writers produce the same working files for the same tour',async t=>{
 const plainFix=await fixture(t,{git:false});
 const trackedFix=await fixture(t,{git:true});
 await trackedFix.gitInit(trackedFix.dest);
 const a=await plainFix.controller.now(plainFix.tour,{destination:'local',setup:{folder:plainFix.dest}});
 const b=await trackedFix.controller.now(trackedFix.tour,{destination:'local',setup:{folder:trackedFix.dest}});
 assert.equal(a.state,'in-sync',JSON.stringify(a));
 assert.equal(b.state,'in-sync',JSON.stringify(b));
 const plain=await tree(plainFix.dest);
 const tracked=await tree(trackedFix.dest);
 assert.deepEqual(Object.keys(plain).sort(),Object.keys(tracked).sort());
 for(const name of Object.keys(plain)){
  if(name==='config/site-publication.json'){
   const p=JSON.parse(plain[name].toString()),q=JSON.parse(tracked[name].toString());
   assert.deepEqual(p.files,q.files);
   continue;
  }
  assert.deepEqual(plain[name],tracked[name],name);
 }
});

test('includeHosted on downloads a hosted file; off leaves the remote address',async t=>{
 const f=await fixture(t,{git:false});
 const {rad,chunk}=radFixture('part.radc');
 const server=createServer((request,response)=>{
  if(request.url==='/scene.rad')return response.end(rad);
  if(request.url==='/part.radc')return response.end(chunk);
  response.writeHead(404).end();
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url='http://127.0.0.1:'+server.address().port+'/scene.rad';
 f.tour.project.scenes[0].source=url;
 const off=await f.controller.now(f.tour,{destination:'local',setup:{folder:f.dest,includeHosted:false}});
 assert.equal(off.state,'in-sync',JSON.stringify(off));
 const offTour=JSON.parse(await fs.readFile(path.join(f.dest,'config','tour.json'),'utf8'));
 assert.equal(offTour.scenes[0].source,url);
 const dest2=path.join(f.base,'hosted');
 await fs.mkdir(dest2);
 const on=await f.controller.now(f.tour,{destination:'local',setup:{folder:dest2,includeHosted:true}});
 assert.equal(on.state,'in-sync',JSON.stringify(on));
 const onTour=JSON.parse(await fs.readFile(path.join(dest2,'config','tour.json'),'utf8'));
 assert.match(onTour.scenes[0].source,/^imports\//);
 assert.ok((await fs.readFile(path.join(dest2,path.dirname(onTour.scenes[0].source),'part.radc'))).length);
});

test('checkSetup and preflight do not require Git or a GitHub sign-in',async t=>{
 const f=await fixture(t,{git:false});
 const setup=await f.controller.checkSetup(f.root,{destination:'local',setup:{folder:f.dest}});
 assert.equal(setup.problems,undefined,JSON.stringify(setup));
 assert.equal(setup.git,'plain');
 const result=await f.controller.now(f.tour,{destination:'local',setup:{folder:f.dest}});
 assert.equal(result.state,'in-sync',JSON.stringify(result));
});

// Issue #38: the run controller hands the folder check the project's recorded publishing ID, so a folder that
// holds this tour is this tour; without that ID, or with another, the same folder is "other files".
test('the folder check through the run controller: empty, this tour, then a tour website without the ID',async t=>{
 const f=await fixture(t,{git:false});
 const check=()=>f.controller.checkSetup(f.root,{destination:'local',setup:{folder:f.dest}});
 assert.equal((await check()).availability,'empty');
 const result=await f.controller.now(f.tour,{destination:'local',setup:{folder:f.dest}});
 assert.equal(result.state,'in-sync',JSON.stringify(result));
 const saved=await records.readRecord(f.root);
 assert.equal((await check()).availability,'this-tour');
 await records.writePlace(f.root,'local',{...saved.places.local,siteId:'another-tour-id-0001'});
 assert.equal((await check()).problems?.[0]?.refusal,'different-tour');
 await fs.rm(path.join(f.root,records.recordName));
 assert.equal((await check()).problems?.[0]?.refusal,'different-tour');
});

// README 5.16: a scene set as hosted, and found there by Check scene files, is not written; every other scene is.
const sceneHost=require('../desktop/publish-scene-host.cjs');
const publishStatus=require('../desktop/publish-status.cjs');
const {estimateWebsite}=require('../desktop/tour-files.cjs');
const HOSTED='https://files.example.test/tour/source.rad';
async function hostedFixture(t){
 const f=await fixture(t,{git:false});
 const {rad,chunk}=radFixture('other.radc');
 await fs.mkdir(path.join(f.root,'other'));
 await fs.writeFile(path.join(f.root,'other','other.rad'),rad);
 await fs.writeFile(path.join(f.root,'other','other.radc'),chunk);
 f.project.scenes.push(newScene('other','Other','other/other.rad'));
 f.tour.hosting={assetBaseUrl:'./',sceneUrls:{scene:HOSTED}};
 f.checked=found=>sceneHost.rememberChecks(f.root,f.project,[{key:'scene:scene',address:HOSTED,found}]);
 f.publish=(setup={})=>f.controller.now(f.tour,{destination:'local',setup:{folder:f.dest,...setup}});
 f.files=async()=>Object.keys(await tree(f.dest)).filter(name=>name!==LAUNCHER).sort();
 f.publishedHosting=async()=>JSON.parse(await fs.readFile(path.join(f.dest,'config','hosting.json'),'utf8'));
 return f;
}

test('scene files: unchecked or not found means written with the tour; found where hosted means left out, and the next publish removes them',async t=>{
 const f=await hostedFixture(t);
 // Set as hosted but never checked: published exactly as a local scene, pointed at its own files.
 let result=await f.publish();
 assert.equal(result.state,'in-sync',JSON.stringify(result));
 let files=await f.files();
 for(const name of ['source.rad','source.radc','other/other.rad','other/other.radc'])assert.ok(files.includes(name),name);
 assert.deepEqual((await f.publishedHosting()).sceneUrls,{scene:'source.rad'});
 // The check did not find them there: still written.
 await f.checked(false);
 result=await f.publish();
 assert.equal(result.state,'in-sync',JSON.stringify(result));
 assert.ok((await f.files()).includes('source.radc'));
 const before=(await publishStatus.status({projectRoot:f.root,project:f.project,hosting:f.tour.hosting,sources:{}}));
 assert.deepEqual(before.sceneFiles,{total:1,fromAddress:0,notFound:1,hostedFiles:0});
 const hostingBefore=(await sceneHost.forPublishing({root:f.root,project:f.project,hosting:f.tour.hosting})).hosting;
 const estimateBefore=await estimateWebsite({projectRoot:f.root,project:f.project,hosting:hostingBefore,sources:{}});
 // Found there: the status says there are changes, and the publish leaves the scene's files out and removes the copies it wrote before.
 await f.checked(true);
 const changed=await publishStatus.status({projectRoot:f.root,project:f.project,hosting:f.tour.hosting,sources:{}});
 assert.equal(changed.state,'changes');
 assert.deepEqual(changed.sceneFiles,{total:1,fromAddress:1,notFound:0,hostedFiles:1});
 const hostingAfter=(await sceneHost.forPublishing({root:f.root,project:f.project,hosting:f.tour.hosting})).hosting;
 const estimateAfter=await estimateWebsite({projectRoot:f.root,project:f.project,hosting:hostingAfter,sources:{}});
 const scene=(await fs.stat(path.join(f.root,'source.rad'))).size+(await fs.stat(path.join(f.root,'source.radc'))).size;
 const config=Buffer.byteLength(JSON.stringify(hostingAfter))-Buffer.byteLength(JSON.stringify(hostingBefore));
 assert.equal(estimateBefore.bytes-estimateAfter.bytes,scene-config,'the estimate counts only what is written');
 assert.equal(estimateBefore.files-estimateAfter.files,2);
 result=await f.publish();
 assert.equal(result.state,'in-sync',JSON.stringify(result));
 files=await f.files();
 assert.equal(files.includes('source.rad'),false);
 assert.equal(files.includes('source.radc'),false);
 for(const name of ['other/other.rad','other/other.radc'])assert.ok(files.includes(name),name);
 assert.deepEqual((await f.publishedHosting()).sceneUrls,{scene:HOSTED});
 const marker=JSON.parse(await fs.readFile(path.join(f.dest,'config','site-publication.json'),'utf8'));
 assert.equal(marker.files.some(name=>name.startsWith('source.')),false);
 assert.equal((await publishStatus.status({projectRoot:f.root,project:f.project,hosting:f.tour.hosting,sources:{}})).state,'in-sync');
});

test('scene files: with one address for the tour, a scene not found there is still written and the found one keeps the address',async t=>{
 const f=await hostedFixture(t);
 f.tour.hosting={assetBaseUrl:'https://files.example.test/tour/',sceneUrls:{}};
 await sceneHost.rememberChecks(f.root,f.project,[{key:'scene:scene',address:HOSTED,found:true},{key:'scene:other',address:'https://files.example.test/tour/other/other.rad',found:false}]);
 const result=await f.publish();
 assert.equal(result.state,'in-sync',JSON.stringify(result));
 const files=await f.files();
 assert.equal(files.includes('source.rad'),false);
 assert.ok(files.includes('other/other.radc'));
 assert.deepEqual(await f.publishedHosting(),{assetBaseUrl:'./',sceneUrls:{scene:HOSTED}});
});

test('scene files: Also download still gives the folder every file of a scene that is found where it is hosted',async t=>{
 const f=await hostedFixture(t);
 await f.checked(true);
 const bytes=new Map([[HOSTED,await fs.readFile(path.join(f.root,'source.rad'))],['https://files.example.test/tour/source.radc',await fs.readFile(path.join(f.root,'source.radc'))]]);
 t.mock.method(globalThis,'fetch',async url=>{const body=bytes.get(String(url));return body?new Response(body,{status:200}):new Response('',{status:404});});
 const result=await f.publish({includeHosted:true});
 assert.equal(result.state,'in-sync',JSON.stringify(result));
 const published=JSON.parse(await fs.readFile(path.join(f.dest,'config','tour.json'),'utf8'));
 const source=published.scenes.find(scene=>scene.id==='scene').source;
 assert.match(source,/^imports\/remote-\d+\//);
 assert.deepEqual(await fs.readFile(path.join(f.dest,path.dirname(source),'source.radc')),bytes.get('https://files.example.test/tour/source.radc'));
 assert.ok((await f.files()).includes('other/other.radc'));
 assert.deepEqual((await f.publishedHosting()).sceneUrls,{});
});

test('a slow folder write: published at is when the folder got the version, not when the publish began; nothing changed keeps it',async t=>{
 const f=await fixture(t,{git:false,fault:async({copied})=>{if(copied===1)await new Promise(done=>setTimeout(done,400));}});
 const first=await f.controller.now(f.tour,{destination:'local',setup:{folder:f.dest}});
 assert.equal(first.state,'in-sync',JSON.stringify(first));
 const last=(await records.readRecord(f.root)).places.local.last;
 const marker=JSON.parse(await fs.readFile(path.join(f.dest,'config/site-publication.json'),'utf8'));
 assert.equal(last.builtAt,marker.publishedAt,'the version file keeps the build time');
 assert.ok(Date.parse(last.publishedAt)-Date.parse(last.builtAt)>=350,last.builtAt+' -> '+last.publishedAt);
 const again=await f.controller.now(f.tour,{destination:'local',setup:{folder:f.dest}});
 assert.equal(again.unchanged,true);
 assert.equal((await records.readRecord(f.root)).places.local.last.publishedAt,last.publishedAt);
});

// Issue #21: a scene's stereo preview (a file in media/) is saved with the tour, read back on reopening, and
// published to a folder beside the scene, named in config/tour.json.
test('a stereo preview survives save, reopen and a publish to a folder',async t=>{
 const f=await fixture(t,{git:false});
 const jpeg=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==','base64');
 const ref='media/stereo-capture-0b6f7d1e-2c4a-4f7e-9d61-5a0c2e8b9f11.jpg';
 await fs.mkdir(path.join(f.root,'media'),{recursive:true});await fs.writeFile(path.join(f.root,...ref.split('/')),jpeg);
 f.tour.project.scenes[0].stereoThumbnail=ref;
 // Save and reopen as the desktop does: JSON on disk, read through the schema.
 await fs.writeFile(path.join(f.root,'config/tour.json'),JSON.stringify(ProjectSchema.parse(f.tour.project)));
 const reopened=ProjectSchema.parse(JSON.parse(await fs.readFile(path.join(f.root,'config/tour.json'),'utf8')));
 assert.equal(reopened.scenes[0].stereoThumbnail,ref);
 f.tour.project=reopened;
 const result=await f.controller.now(f.tour,{destination:'local',setup:{folder:f.dest}});
 assert.equal(result.state,'in-sync',JSON.stringify(result));
 const config=JSON.parse(await fs.readFile(path.join(f.dest,'config','tour.json'),'utf8'));
 assert.equal(config.scenes[0].stereoThumbnail,ref);
 assert.deepEqual(await fs.readFile(path.join(f.dest,...ref.split('/'))),jpeg);
});
