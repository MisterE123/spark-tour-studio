import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {runGit}=require('../desktop/git.cjs');
const {writePlace,rememberFolder,readRecord}=require('../desktop/publish-record.cjs');
const {createPublishRun}=require('../desktop/publish-run.cjs');
const {githubMethod}=require('../desktop/publish-methods/github.cjs');

async function fixture(t){
 const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'studio-history-check-')));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const folder=path.join(root,'website'),project=path.join(root,'author'),profile=path.join(root,'profile'),remote=path.join(root,'remote.git');
 await fs.mkdir(project);await fs.mkdir(folder);await fs.mkdir(path.join(folder,'config'));
 const git={executable:'git'},go=(where,...args)=>runGit(git.executable,where,args), repository='tour-owner/fixture',url='https://github.com/'+repository+'.git';
 const mark='config/site-publication.json',siteId='studio-history-fixture';
 await go(root,'init','--bare','-b','main',remote);
 await go(remote,'config','receive.denyNonFastForwards','true');
 await go(folder,'init','-b','main');
 await go(folder,'config','user.name','Fixture author');
 await go(folder,'config','user.email','fixture@example.invalid');
 await go(folder,'remote','add','origin',url);
 await fs.writeFile(path.join(project,'untouched.txt'),'author files');
 const history=[];
 for(let i=1;i<=3;i++){
  await fs.writeFile(path.join(folder,'index.html'),'version '+i);
  await fs.writeFile(path.join(folder,mark),JSON.stringify({format:'spark-tour-site',version:1,siteId,revision:'revision'+i,title:'Tour '+i,publishedAt:'2026-12-0'+i+'T00:00:00Z',files:['index.html',mark],source:{fingerprint:'fingerprint-'+i}}));
  await go(folder,'add','.');
  await go(folder,'commit','-m','Publish '+i);
  history.push((await go(folder,'rev-parse','HEAD')).output.trim());
 }
 await go(folder,'push',remote,'HEAD:refs/heads/main');
 const place={siteId,repository,branch:'main',destination:folder,private:true,last:{commit:history[2],revision:'revision3',fingerprint:'fingerprint-3'}};
 await writePlace(project,'github',place,{publishedFrom:project});await rememberFolder(profile,siteId,folder);
 const client={authState:async()=>({authenticated:true}),repository:async name=>{assert.equal(name,repository);return {name:repository,canPush:true,private:true,url:url.slice(0,-4)};}};
 const netOps=[];
 const network=async(where,args,opts)=>{
  netOps.push(args[0]);
  if(args[0]==='remote'&&args[1]==='get-url')return {output:remote+'\n'};
  return runGit(git.executable,where,args.map(s=>s==='origin'||s===url?remote:s),opts);
 };
 const adapter=githubMethod({git,client,network,userData:profile});
 const controller=createPublishRun({methods:new Map([['github',adapter]])});
 const tip=async()=> (await go(remote,'rev-parse','main')).output.trim();
 return {root,folder,project,profile,mark,remote,go,history,controller,place,tip,adapter,netOps};
}
test('controller lists historical publications newest first and keeps unsupported destinations explicit',async t=>{
 const f=await fixture(t);
 assert.deepEqual(await f.controller.listPublishedVersions({destination:'local',root:f.project}),{kept:false,versions:[]});
 const {kept,versions:actual}=await f.controller.listPublishedVersions({destination:'github',root:f.project});
 assert.equal(kept,true);
 assert.deepEqual(actual.map(x=>[x.id,x.newest,x.title]),[[f.history[2],true,'Tour 3'],[f.history[1],false,'Tour 2'],[f.history[0],false,'Tour 1']]);
 assert.equal(await f.tip(),f.history[2]);
 assert.deepEqual(f.netOps,['ls-remote'],'reading an up-to-date checkout does not download the website');
});
test('put back restores an earlier tree as a fresh fast-forward and preserves history and the project',async t=>{
 const f=await fixture(t);
 const shallow=path.join(f.root,'visitor');await f.go(f.root,'clone','--depth','1',new URL('file:///'+f.remote.split(path.sep).join('/')).href,shallow);
 const next=await f.controller.putBack(f.history[0],{destination:'github',root:f.project,tour:{root:f.project,project:{title:'Author project'}}});
 assert.equal(next.state,'earlier-published');assert.equal(next.commit,await f.tip());assert.notEqual(next.commit,f.history[0]);
 assert.equal((await f.go(f.remote,'rev-parse','main^')).output.trim(),f.history[2]);
 assert.equal((await f.go(f.remote,'rev-list','--count','main')).output.trim(),'4');
 assert.equal(await fs.readFile(path.join(f.folder,'index.html'),'utf8'),'version 1');
 await f.go(shallow,'pull','--ff-only');
 assert.equal(await fs.readFile(path.join(shallow,'index.html'),'utf8'),'version 1');
 assert.equal(await fs.readFile(path.join(f.project,'untouched.txt'),'utf8'),'author files');
 const marker=JSON.parse(await fs.readFile(path.join(f.folder,f.mark),'utf8'));
 assert.equal(marker.source.fingerprint,'fingerprint-1');assert.notEqual(marker.revision,'revision1');
 assert.equal((await readRecord(f.project)).places.github.last.commit,next.commit);
 // Issue #48: the project's own last publish is kept; the put-back version is recorded as live, with its own time.
 const saved=(await readRecord(f.project)).places.github;
 assert.equal(saved.live,next.commit);assert.equal(saved.liveAt,'2026-12-01T00:00:00.000Z');assert.equal(saved.last.fingerprint,'fingerprint-3');
 assert.equal((await f.controller.listPublishedVersions({destination:'github',root:f.project})).versions.length,4);
});
test('invalid versions and local hand edits cannot move the remote',async t=>{
 const f=await fixture(t), request={destination:'github',root:f.project,tour:{root:f.project}};
 // The run controller answers a failed put back as a problem, as for every destination.
 const missing=await f.controller.putBack('0'.repeat(40),request);
 assert.equal(missing.state,'failed');assert.match(missing.problems[0].technical,/could not find/);
 await fs.writeFile(path.join(f.folder,'index.html'),'keep this');
 const edited=await f.controller.putBack(f.history[0],request);
 assert.equal(edited.state,'failed');assert.match(edited.problems[0].technical,/local edits/);
 assert.equal(await f.tip(),f.history[2]);assert.equal(await fs.readFile(path.join(f.folder,'index.html'),'utf8'),'keep this');
});


test('history includes the newest remote-only version and restores without rewriting it',async t=>{
 const f=await fixture(t),another=path.join(f.root,'other machine');
 await f.go(f.root,'clone',f.remote,another);
 await f.go(another,'config','user.name','Other publisher');
 await f.go(another,'config','user.email','other@example.invalid');
 const marker=JSON.parse(await fs.readFile(path.join(another,f.mark),'utf8'));
 await fs.writeFile(path.join(another,f.mark),JSON.stringify({...marker,revision:'revision4',title:'Tour 4',source:{fingerprint:'fingerprint-4'}}));
 await fs.writeFile(path.join(another,'index.html'),'version 4');
 await f.go(another,'add','.');
 await f.go(another,'commit','-m','Publish from another computer');
 await f.go(another,'push','origin','main');
 const remoteOnly=await f.tip();
 const {versions}=await f.controller.listPublishedVersions({destination:'github',root:f.project});
 assert.equal(versions[0].id,remoteOnly);assert.equal(versions.length,4);
 assert.equal((await f.go(f.folder,'rev-parse','HEAD')).output.trim(),f.history[2]);
 const result=await f.controller.putBack(f.history[0],{destination:'github',root:f.project,tour:{root:f.project}});
 assert.equal(result.commit,await f.tip());assert.equal((await f.go(f.remote,'rev-parse','main^')).output.trim(),remoteOnly);
 assert.equal((await f.go(f.remote,'rev-list','--count','main')).output.trim(),'5');
 assert.equal(await fs.readFile(path.join(f.folder,'index.html'),'utf8'),'version 1');
});
