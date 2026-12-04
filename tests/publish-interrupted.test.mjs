// Issue #46: an unfinished first publish can always be finished by publishing again to the same place from the
// same project, and Studio still never writes into a folder that belongs to another tour or holds other files.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {blankProject,newScene} from '../shared/project.mjs';
import {radFixture} from './fixtures.mjs';

const require=createRequire(import.meta.url);
const gitTools=require('../desktop/git.cjs');
const records=require('../desktop/publish-record.cjs');
const websites=require('../desktop/site-publish.cjs');
const {createPublishRun}=require('../desktop/publish-run.cjs');
const {localMethod,L2_OTHER,L2_UNFINISHED,INCOMPLETE_TEXT}=require('../desktop/publish-methods/local.cjs');
const {publishWording}=await import(new URL('../src/publish-wording.ts',import.meta.url).href);

const INCOMPLETE='PUBLISH_INCOMPLETE.txt',MARKER='config/site-publication.json',LAUNCHER='Launch Tour.exe';
const injected=()=>Object.assign(Error('injected fault'),{injected:true});

async function tree(root){
 const files={};
 const walk=async(folder,prefix='')=>{
  for(const entry of await fs.readdir(folder,{withFileTypes:true})){
   if(entry.name==='.git')continue;
   const name=prefix+entry.name,file=path.join(folder,entry.name);
   if(entry.isDirectory())await walk(file,name+'/');else files[name]=await fs.readFile(file);
  }
 };
 await walk(root);return files;
}
// A folder's files, with the version file reduced to what does not change from one publish to the next.
async function published(folder){
 const files=await tree(folder),marker=JSON.parse(files[MARKER]);
 delete files[MARKER];
 const {siteId,revision,publishedAt,...rest}=marker;
 return {files:Object.fromEntries(Object.entries(files).map(([name,bytes])=>[name,bytes.toString('base64')])),marker:rest,siteId,revision};
}

async function tourFixture(t,name){
 const base=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'studio '+name+' ')));
 t.after(()=>fs.rm(base,{recursive:true,force:true}));
 const dist=path.join(base,'Viewer'),launcher=path.join(base,LAUNCHER),cache=path.join(base,'cache'),userData=path.join(base,'user');
 await fs.mkdir(path.join(dist,'assets'),{recursive:true});await fs.mkdir(path.join(dist,'licenses'),{recursive:true});
 await fs.writeFile(path.join(dist,'index.html'),'<script type="module" src="./assets/viewer.js"></script>');
 await fs.writeFile(path.join(dist,'assets','viewer.js'),'// fixture viewer');
 await fs.writeFile(path.join(dist,'licenses','LICENSE.txt'),'Fixture license');
 await fs.writeFile(launcher,'FAKE-LAUNCHER');
 const project=async(folder,title='Local tour')=>{
  const root=path.join(base,folder);
  await fs.mkdir(path.join(root,'config'),{recursive:true});
  const {rad,chunk}=radFixture('source.radc');
  await fs.writeFile(path.join(root,'source.rad'),rad);await fs.writeFile(path.join(root,'source.radc'),chunk);
  const tour=blankProject();tour.title=title;tour.scenes=[newScene('scene','Scene','source.rad')];tour.startScene='scene';
  const hosting={assetBaseUrl:'./',sceneUrls:{}};
  return {root,project:tour,hosting,sources:{}};
 };
 const folder=async name=>{const dir=path.join(base,name);await fs.mkdir(dir);return dir;};
 const controller=({git=null,fault,largeFile}={})=>createPublishRun({git,userData,methods:new Map([['local',localMethod({git,dist,launcher,cache,userData,run:gitTools.runGit,fault,largeFile})]])});
 return {base,project,folder,controller,userData};
}
const publishTo=(controller,tour,folder)=>controller.now(tour,{destination:'local',setup:{folder}});

// Every write of a first publish to a folder: the stages around the files and each file in turn.
async function writePoints(t){
 const f=await tourFixture(t,'write points');
 const tour=await f.project('Tour'),dest=await f.folder('Folder');
 const points=[];
 const result=await publishTo(f.controller({fault:async point=>{points.push(point.stage||point.name);}}),tour,dest);
 assert.equal(result.state,'in-sync',JSON.stringify(result));
 return points;
}

test('the reported case: stopped right after the version file is written, publishing again from the same project finishes it',async t=>{
 const f=await tourFixture(t,'reported');
 const tour=await f.project('Tour'),dest=await f.folder('Folder');
 const failed=await publishTo(f.controller({fault:async({name})=>{if(name===MARKER)throw injected();}}),tour,dest);
 assert.equal(failed.state,'failed',JSON.stringify(failed));
 assert.equal(await fs.readFile(path.join(dest,INCOMPLETE),'utf8'),INCOMPLETE_TEXT);
 const marker=JSON.parse(await fs.readFile(path.join(dest,MARKER),'utf8'));
 // The project recorded the ID and the folder before the first write.
 const saved=await records.readRecord(tour.root);
 assert.equal(saved.places.local.siteId,'');
 assert.deepEqual({siteId:saved.places.local.pending.siteId,folder:saved.places.local.pending.folder},{siteId:marker.siteId,folder:dest});
 // What the folder tells the reader is true: publishing again finishes it.
 assert.match(INCOMPLETE_TEXT,/Publish again to finish it\.$/);
 assert.equal(INCOMPLETE_TEXT,publishWording.L21);
 const checked=await f.controller().checkSetup(tour.root,{destination:'local',setup:{folder:dest}});
 assert.equal(checked.availability,'this-tour',JSON.stringify(checked));
 const again=await publishTo(f.controller(),tour,dest);
 assert.equal(again.state,'in-sync',JSON.stringify(again));
 assert.equal(again.unchanged,false);
 await assert.rejects(fs.access(path.join(dest,INCOMPLETE)));
 const after=await records.readRecord(tour.root);
 assert.equal(after.places.local.siteId,marker.siteId);
 assert.equal(after.places.local.pending,undefined);
 assert.equal(after.current,'local');
});

test('stopped at any write of a first publish: publishing again succeeds and the folder equals an uninterrupted publish',async t=>{
 const points=await writePoints(t);
 assert.ok(points.includes('incomplete')&&points.includes('version-file')&&points.includes(MARKER)&&points.includes('finished'),points.join());
 const f=await tourFixture(t,'every point');
 const tour=await f.project('Tour');
 const clean=await f.folder('Clean');
 const reference=await publishTo(f.controller(),tour,clean);
 assert.equal(reference.state,'in-sync',JSON.stringify(reference));
 const expected=await published(clean);
 // The other folder is not this project's: publishing it to a fresh folder records a new place each time.
 await fs.rm(path.join(tour.root,records.recordName));
 for(const [i,point] of points.entries()){
  const dest=await f.folder('Folder '+i);
  const failed=await publishTo(f.controller({fault:async p=>{if((p.stage||p.name)===point)throw injected();}}),tour,dest);
  assert.equal(failed.state,'failed',point+': '+JSON.stringify(failed));
  const again=await publishTo(f.controller(),tour,dest);
  assert.equal(again.state,'in-sync',point+': '+JSON.stringify(again));
  assert.equal(again.unchanged,false,point);
  const got=await published(dest);
  assert.deepEqual(got.files,expected.files,point);
  assert.deepEqual(got.marker,expected.marker,point);
  const saved=await records.readRecord(tour.root);
  assert.equal(saved.places.local.siteId,got.siteId,point);
  assert.equal(saved.places.local.folder,dest,point);
  assert.equal(saved.places.local.last.revision,got.revision,point);
  assert.equal(saved.places.local.pending,undefined,point);
  // The next publish of the same tour changes nothing.
  const repeat=await publishTo(f.controller(),tour,dest);
  assert.equal(repeat.unchanged,true,point);
  await fs.rm(path.join(tour.root,records.recordName));
 }
});

test('an interrupted update that had written a new file before stopping is finished by publishing again',async t=>{
 const f=await tourFixture(t,'update');
 const tour=await f.project('Tour'),dest=await f.folder('Folder');
 assert.equal((await publishTo(f.controller(),tour,dest)).state,'in-sync');
 // A new file that sorts before the version file, written before the stop.
 await fs.writeFile(path.join(tour.root,'a-cover.png'),Buffer.from('89504e470d0a1a0a','hex'));
 tour.project.cover='a-cover.png';
 const old=JSON.parse(await fs.readFile(path.join(dest,MARKER),'utf8')).files;
 let written=[];
 const failed=await publishTo(f.controller({fault:async({name})=>{if(name)written.push(name);if(name==='config/hosting.json')throw injected();}}),tour,dest);
 assert.equal(failed.state,'failed',JSON.stringify(failed));
 assert.ok(written.some(name=>!old.includes(name)),'a file the old version did not have was written: '+written.join());
 const again=await publishTo(f.controller(),tour,dest);
 assert.equal(again.state,'in-sync',JSON.stringify(again));
 const clean=await f.folder('Clean');
 assert.equal((await publishTo(f.controller(),tour,clean)).state,'in-sync');
 assert.deepEqual((await published(dest)).files,(await published(clean)).files);
});

test('a tracked folder stopped before its version is saved: publishing again saves one version',async t=>{
 const f=await tourFixture(t,'tracked');
 const tour=await f.project('Tour'),dest=await f.folder('Folder');
 const run=(args)=>gitTools.runGit('git',dest,args);
 await run(['init','-b','main']);await run(['config','user.name','Tour test']);await run(['config','user.email','tour@example.test']);
 const git={executable:'git'};
 const failed=await publishTo(f.controller({git,fault:async({stage})=>{if(stage==='finished')throw injected();}}),tour,dest);
 assert.equal(failed.state,'failed',JSON.stringify(failed));
 const again=await publishTo(f.controller({git}),tour,dest);
 assert.equal(again.state,'in-sync',JSON.stringify(again));
 assert.equal((await run(['rev-list','--count','HEAD'])).output.trim(),'1');
 assert.equal((await run(['status','--porcelain','--',MARKER])).output.trim(),'');
});

test('an unfinished publish another project started is refused, and so is one this project has no record of',async t=>{
 const f=await tourFixture(t,'refusals');
 const first=await f.project('First'),second=await f.project('Second','Another tour'),dest=await f.folder('Folder');
 const failed=await publishTo(f.controller({fault:async({name})=>{if(name===MARKER)throw injected();}}),first,dest);
 assert.equal(failed.state,'failed');
 const before=await tree(dest);
 const refuse=async(tour,why)=>{
  const result=await publishTo(f.controller(),tour,dest);
  assert.equal(result.state,'failed',why);
  assert.equal(result.problems[0].code,'folder-not-usable',why);
  assert.equal(result.problems[0].refusal,'unfinished-other',why);
  assert.equal(result.problems[0].technical,L2_UNFINISHED,why);
  const checked=await f.controller().checkSetup(tour.root,{destination:'local',setup:{folder:dest}});
  assert.equal(checked.problems?.[0]?.refusal,'unfinished-other',why);
  assert.deepEqual(await tree(dest),before,why+': nothing written');
 };
 await refuse(second,'another project');
 // The same project, its record gone: nothing on this side says this project started it.
 const saved=await fs.readFile(path.join(first.root,records.recordName));
 await fs.rm(path.join(first.root,records.recordName));
 await refuse(first,'no record');
 // The record names another ID than the folder's version file.
 const record=JSON.parse(saved);record.places.local.pending.siteId='another-tour-id-0001';
 await fs.writeFile(path.join(first.root,records.recordName),JSON.stringify(record));
 await refuse(first,'another ID');
 // The record names another folder.
 record.places.local.pending={...record.places.local.pending,siteId:JSON.parse(before[MARKER]).siteId,folder:path.join(f.base,'Elsewhere')};
 await fs.writeFile(path.join(first.root,records.recordName),JSON.stringify(record));
 await refuse(first,'another folder');
 // A folder with other files and no unfinished publish keeps its own sentence.
 const other=await f.folder('Other');await fs.writeFile(path.join(other,'notes.txt'),'mine');
 const plain=await publishTo(f.controller(),second,other);
 assert.equal(plain.problems[0].refusal,'other-files');assert.equal(plain.problems[0].technical,L2_OTHER);
 // A folder holding only the unfinished note and no version file: refused unless this project started it there.
 const bare=await f.folder('Bare');await fs.writeFile(path.join(bare,INCOMPLETE),INCOMPLETE_TEXT);await fs.writeFile(path.join(bare,'index.html'),'x');
 const lone=await publishTo(f.controller(),second,bare);
 assert.equal(lone.problems[0].refusal,'unfinished-other');
 assert.equal(await fs.readFile(path.join(bare,'index.html'),'utf8'),'x');
});

test('the intent is recorded before the first write: when the project cannot record it, the folder is left untouched',async t=>{
 const f=await tourFixture(t,'intent first');
 const tour=await f.project('Tour'),dest=await f.folder('Folder');
 const real=records.recordIntent;
 records.recordIntent=async()=>{throw Object.assign(Error('EACCES: permission denied'),{code:'EACCES'});};
 t.after(()=>{records.recordIntent=real;});
 const result=await publishTo(f.controller(),tour,dest);
 assert.equal(result.state,'failed',JSON.stringify(result));
 assert.deepEqual(await fs.readdir(dest),[]);
});

// The 3.4 GB report: a long folder write is never cut off, and its progress keeps moving, in bytes, file by file and
// inside a large file.
test('a long folder write reports the bytes written as it goes, up to the whole tour',async t=>{
 const f=await tourFixture(t,'progress');
 const tour=await f.project('Tour'),dest=await f.folder('Folder');
 // A picture larger than the size copied in pieces (lowered for the test).
 const big=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(300*1024,7)]);
 await fs.writeFile(path.join(tour.root,'cover.png'),big);tour.project.cover='cover.png';
 const updates=[];
 const slow=async()=>new Promise(done=>setTimeout(done,300));
 let staged=null;
 const result=await f.controller({largeFile:64*1024,fault:async({name,stage,staging})=>{if(stage==='incomplete')staged=Object.keys(await tree(staging));if(name)await slow();}}).now(tour,{destination:'local',setup:{folder:dest},progress:update=>updates.push(update)});
 assert.equal(result.state,'in-sync',JSON.stringify(result));
 const writing=updates.filter(u=>u.step==='uploading'&&Number.isFinite(u.sentBytes));
 assert.ok(writing.length>=3,JSON.stringify(updates));
 for(let i=1;i<writing.length;i++)assert.ok(writing[i].sentBytes>=writing[i-1].sentBytes);
 const total=writing[0].totalBytes;
 assert.ok(total>0);assert.ok(writing.every(u=>u.totalBytes===total));
 assert.equal(writing.at(-1).sentBytes,total);
 assert.ok(new Set(writing.map(u=>u.sentBytes)).size>=3,'progress moved');
 // The large file, copied in pieces, is the same file.
 assert.equal(Object.values(await tree(dest)).filter(bytes=>bytes.equals(big)).length,1);
 // Writing counts files as well as bytes.
 assert.equal(writing.at(-1).sent,writing.at(-1).total);assert.ok(writing.at(-1).total>3);
 // Building counts the tour's files as the export takes them.
 const building=updates.filter(u=>u.step==='building'&&Number.isFinite(u.total));
 assert.ok(building.length>=2,JSON.stringify(updates.filter(u=>u.step==='building')));
 assert.equal(building.at(-1).sent,building.at(-1).total);
 // Built once: the tour's own files are written from the project into the folder, not copied into staging first.
 assert.ok(staged.includes('config/tour.json'),staged.join());
 assert.ok(!staged.some(name=>name.endsWith('.radc')||name.endsWith('.png')),'no scene or picture file in staging: '+staged.join());
 // The panel says it: the step and how much of the tour is written.
 const {progressFrom}=await import(new URL('../src/editor-publish-map.ts',import.meta.url).href);
 const progress=progressFrom('local',writing[1]);
 assert.equal(progress.step,'writing');assert.equal(progress.totalBytes,total);
});

// GitHub, with the stand-in of tests/publish-run.test.mjs: a bare repository on disk for github.com.
async function githubFixture(t){
 const base=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'studio github interrupted ')));
 t.after(()=>fs.rm(base,{recursive:true,force:true}));
 const root=path.join(base,'Tour'),dist=path.join(base,'Viewer'),bare=path.join(base,'remote.git'),userData=path.join(base,'user');
 const git={executable:'git'},raw=(dir,args,options)=>gitTools.runGit(git.executable,dir,args,options);
 await Promise.all([fs.mkdir(root),fs.mkdir(path.join(dist,'assets'),{recursive:true}),fs.mkdir(path.join(dist,'licenses'),{recursive:true})]);
 await fs.writeFile(path.join(dist,'assets','viewer.js'),'export {};');
 await fs.writeFile(path.join(dist,'index.html'),'<!doctype html><title>Tour</title>');
 const project=blankProject();project.scenes=[newScene('first','First','https://example.invalid/scene.sog')];project.startScene='first';
 const hosting={assetBaseUrl:'./',sceneUrls:{}};
 const repository='tour-author/demo',url='https://github.com/'+repository;
 let exists=false;
 const state={createFault:false,remoteFault:false,apiFault:0,bigMarker:false,apiCalls:[]};
 const info=()=>({name:repository,url,canPush:true,private:true});
 const client={
  authState:async()=>({authenticated:true,login:'tour-author'}),
  repository:async()=>{if(!exists)throw Object.assign(Error('Not found'),{status:404});return info();},
  createRepository:async()=>{exists=true;await raw(null,['init','--bare',bare]);if(state.createFault)throw injected();return info();},
  pages:async()=>{throw Error('No Pages calls expected.');},
  api:async endpoint=>{
   state.apiCalls.push(endpoint);
   if(state.apiFault>0){state.apiFault--;throw Object.assign(Error('HTTP 502: Server Error (https://api.github.com/'+endpoint+')'),{status:502});}
   // A version file over 1 MB: the contents API leaves out its text (encoding "none"); the blob API has it.
   if(endpoint.includes('/git/blobs/')){const data=await raw(bare,['cat-file','blob',endpoint.split('/').at(-1)]);return {encoding:'base64',content:Buffer.from(data.output).toString('base64')};}
   const head=endpoint.split('=').at(-1);const data=await raw(bare,['show',head+':'+MARKER]);
   if(state.bigMarker){const sha=(await raw(bare,['rev-parse',head+':'+MARKER])).output.trim();return {encoding:'none',content:'',size:2e6,sha};}
   return {content:Buffer.from(data.output).toString('base64')};
  },
 };
 const run=async(exe,dir,args,options)=>{
  if(args[0]==='remote'&&args[1]==='get-url')return {code:0,output:url+'.git\n',error:''};
  // Stop at the first remote command of publish(), after the website folder on this computer is written.
  if(state.remoteFault&&args[0]==='remote'&&args.length===1)throw injected();
  return raw(dir,args.map(arg=>arg===url+'.git'?bare:arg),options);
 };
 const publisher=websites.publisher({git,cache:path.join(base,'cache'),dist,client,run,estimate:async()=>({missing:[]})});
 const controller=()=>createPublishRun({git,client,publisher,userData,run});
 const remoteHead=()=>raw(bare,['rev-parse','refs/heads/main']).then(r=>r.output.trim());
 const remoteMarker=async()=>JSON.parse((await raw(bare,['show','refs/heads/main:'+MARKER])).output);
 return {base,root,project,hosting,tour:{root,project,hosting,sources:{}},controller,remoteHead,remoteMarker,state,publisher};
}

test('GitHub: stopped after the repository is made, publishing again finishes with the same ID',async t=>{
 const f=await githubFixture(t);
 f.state.createFault=true;
 const failed=await f.controller().now(f.tour,{destination:'github',setup:{name:'demo'}});
 assert.equal(failed.state,'failed',JSON.stringify(failed));
 const intent=(await records.readRecord(f.root)).places.github.pending;
 assert.equal(intent.repository,'tour-author/demo');
 f.state.createFault=false;
 const again=await f.controller().now(f.tour,{destination:'github',setup:{name:'demo'}});
 assert.equal(again.state,'in-sync',JSON.stringify(again));
 const saved=await records.readRecord(f.root);
 assert.equal(saved.places.github.siteId,intent.siteId);
 assert.equal((await f.remoteMarker()).siteId,intent.siteId);
 assert.equal(saved.places.github.pending,undefined);
});

for(const point of ['before-push','after-push'])test('GitHub: a first publish that stopped '+point.replace('-',' the ')+' with nothing recorded is finished by publishing again, even after an edit',async t=>{
 const f=await githubFixture(t);
 const publisher=f.publisher,real=publisher.publish;
 const recordFile=path.join(f.root,records.recordName);
 publisher.publish=async(id,options)=>{
  publisher.publish=real;
  const saved=await fs.readFile(recordFile);
  f.state.remoteFault=point==='before-push';
  try{await real(id,options);}catch{}finally{f.state.remoteFault=false;}
  // The crash: whatever publish() recorded never reached the disk.
  await fs.writeFile(recordFile,saved);
  throw injected();
 };
 const failed=await f.controller().now(f.tour,{destination:'github',setup:{name:'demo'}});
 assert.equal(failed.state,'failed',JSON.stringify(failed));
 const intent=(await records.readRecord(f.root)).places.github.pending;
 assert.ok(intent?.siteId,'the intent was recorded before the repository was made');
 assert.equal((await records.readRecord(f.root)).places.github.siteId,'');
 if(point==='after-push')assert.equal((await f.remoteMarker()).siteId,intent.siteId);
 // An edit between the two attempts: the repository no longer matches the tour's files, only the recorded intent.
 f.project.title='Edited before publishing again';
 const again=await f.controller().now(f.tour,{destination:'github',setup:{name:'demo'}});
 assert.equal(again.state,'in-sync',JSON.stringify(again));
 assert.equal(again.commit,await f.remoteHead());
 const marker=await f.remoteMarker();
 assert.equal(marker.siteId,intent.siteId);assert.equal(marker.title,'Edited before publishing again');
 const saved=await records.readRecord(f.root);
 assert.equal(saved.places.github.siteId,intent.siteId);assert.equal(saved.places.github.pending,undefined);
 // The website folder on this computer is the one the first attempt wrote, not a second one beside it.
 assert.deepEqual((await fs.readdir(f.base)).filter(name=>name.startsWith('Tour website')),['Tour website']);
});

test('GitHub: a repository holding another tour stays refused, with or without an intent for it',async t=>{
 const f=await githubFixture(t);
 // Another project publishes there first.
 const otherRoot=path.join(f.base,'Other');await fs.mkdir(otherRoot);
 const other={...f.tour,root:otherRoot,project:{...structuredClone(f.project),title:'Other tour'}};
 assert.equal((await f.controller().now(other,{destination:'github',setup:{name:'demo'}})).state,'in-sync');
 const head=await f.remoteHead();
 f.project.title='This tour';
 const refused=await f.controller().now(f.tour,{destination:'github',setup:{name:'demo'}});
 assert.equal(refused.state,'failed');assert.equal(refused.problems[0].code,'file-in-the-way');
 await records.recordIntent(f.root,'github',{siteId:'this-tour-id-000001',repository:'tour-author/demo'});
 const still=await f.controller().now(f.tour,{destination:'github',setup:{name:'demo'}});
 assert.equal(still.state,'failed');assert.equal(still.problems[0].code,'file-in-the-way');
 assert.equal(await f.remoteHead(),head);
});

// The owner's screen (1.27.0-test.8): a red "That folder has other files in it…" over an empty Folder field. The
// refusal came from finding a folder (desktop/publish-folder.cjs) and the field from the status. Now the status
// names the folder an unfinished first publish started in, and finding a folder says what is in it.
test('after an interrupted first publish: the status names the folder, and finding it says what it holds',async t=>{
 const f=await tourFixture(t,'owner screen');
 const tour=await f.project('Tour'),other=await f.project('Other','Another tour'),dest=await f.folder('Folder');
 const publishStatus=require('../desktop/publish-status.cjs');
 const {checkFolder}=require('../desktop/publish-folder.cjs');
 const failed=await publishTo(f.controller({fault:async({name})=>{if(name===MARKER)throw injected();}}),tour,dest);
 assert.equal(failed.state,'failed');
 const shown=await publishStatus.status({projectRoot:tour.root,project:tour.project,hosting:tour.hosting,destination:'local',userData:f.userData});
 assert.equal(shown.current,'local');assert.equal(shown.state,'never');
 assert.equal(shown.folder,dest,'the Folder field shows the folder the unfinished publish is in');
 const find=async(project,folder,destination='local')=>{
  const place=(await records.readRecord(project.root)).places[destination];
  try{await checkFolder(folder,{record:place,projectRoot:project.root,requireGit:destination!=='local'});return {ok:true};}
  catch(error){return {why:error.reason,message:error.message,folder:error.folder};}
 };
 assert.deepEqual(await find(tour,dest),{why:'unfinished-this-tour',message:INCOMPLETE_TEXT,folder:dest});
 assert.deepEqual(await find(other,dest),{why:'unfinished-other',message:L2_UNFINISHED,folder:dest});
 const empty=await f.folder('Empty');
 assert.equal((await find(tour,empty)).why,'empty');
 const stray=await f.folder('Stray');await fs.writeFile(path.join(stray,'notes.txt'),'mine');
 assert.deepEqual(await find(tour,stray),{why:'other-files',message:L2_OTHER,folder:stray});
 // One sentence for a folder with other files, wherever it is said.
 assert.ok(publishWording.M11.split(' / ').includes(L2_OTHER));
 assert.ok(publishWording.L2.split(' / ').includes(L2_OTHER));
 // Finished by publishing again: the status is the usual one.
 assert.equal((await publishTo(f.controller(),tour,dest)).state,'in-sync');
 const after=await publishStatus.status({projectRoot:tour.root,project:tour.project,hosting:tour.hosting,destination:'local',userData:f.userData});
 assert.equal(after.state,'in-sync');assert.equal(after.folder,dest);
});

test('GitHub: sending reports the bytes sent of the total, as the wording promises ("{sent} of {total}")',async t=>{
 const f=await githubFixture(t);
 const updates=[];
 const result=await f.controller().now(f.tour,{destination:'github',setup:{name:'demo'},progress:update=>updates.push(update)});
 assert.equal(result.state,'in-sync',JSON.stringify(result));
 const sending=updates.filter(u=>u.step==='uploading'&&Number.isFinite(u.sentBytes));
 assert.ok(sending.length>=1,JSON.stringify(updates.map(u=>u.text)));
 assert.ok(sending.every(u=>u.totalBytes>0&&u.sentBytes<=u.totalBytes));
 assert.equal(sending.at(-1).sentBytes,sending.at(-1).totalBytes);
 // Issue #48: one count (no second event per count), never backwards, and the step never goes back to Sending.
 for(let i=1;i<sending.length;i++)assert.ok(sending[i].sentBytes>=sending[i-1].sentBytes,JSON.stringify(sending));
 assert.ok(!sending.some(u=>u.text==='Sending to GitHub.'),'one event per count');
 const rank={checking:0,building:1,uploading:2,confirming:3,waiting:3,finished:4};
 for(let i=1;i<updates.length;i++)assert.ok(rank[updates[i].step]>=rank[updates[i-1].step],updates.map(u=>u.step+': '+u.text).join('\n'));
 // The final push can no longer be stopped; it is still Sending, with its count.
 const final=sending.filter(u=>u.canStop===false);
 assert.ok(final.length>=1&&final.at(-1).sentBytes===final.at(-1).totalBytes,JSON.stringify(sending));
 const {progressFrom}=await import(new URL('../src/editor-publish-map.ts',import.meta.url).href);
 const shown=progressFrom('github',sending.at(-1));
 assert.equal(shown.step,'sending');assert.equal(shown.totalBytes,sending.at(-1).totalBytes);
});

test('GitHub update: GitHub failing to answer for the version file is not "a file is in the way"; a large version file is read whole (issue #48)',async t=>{
 const f=await githubFixture(t);
 assert.equal((await f.controller().now(f.tour,{destination:'github',setup:{name:'demo'}})).state,'in-sync');
 f.project.title='Edited once';
 f.state.apiFault=1;
 const failed=await f.controller().now(f.tour,{destination:'github',setup:{name:'demo'}});
 assert.equal(failed.state,'failed',JSON.stringify(failed));
 assert.equal(failed.problems[0].code,'no-answer',JSON.stringify(failed));
 assert.match(failed.problems[0].technical||'',/502/);
 // Publishing right after it works, and so does a tour whose version file is too large for the contents API.
 assert.equal((await f.controller().now(f.tour,{destination:'github',setup:{name:'demo'}})).state,'in-sync');
 f.project.title='Edited twice';f.state.bigMarker=true;f.state.apiCalls.length=0;
 assert.equal((await f.controller().now(f.tour,{destination:'github',setup:{name:'demo'}})).state,'in-sync');
 assert.ok(f.state.apiCalls.some(endpoint=>endpoint.includes('/git/blobs/')),JSON.stringify(f.state.apiCalls));
});
