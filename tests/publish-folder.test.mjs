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
