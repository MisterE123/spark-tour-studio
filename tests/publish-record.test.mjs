import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import {execFileSync,spawnSync} from 'node:child_process';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),record=require('../desktop/publish-record.cjs'),github=require('../desktop/github.cjs'),gitTools=require('../desktop/git.cjs');
const git=await gitTools.findGit();assert.ok(git);
const temp=async name=>fs.mkdtemp(path.join(os.tmpdir(),name+' '));
const recordFile=root=>path.join(root,'.spark-tour-publish.json');
const readFile=async file=>fs.readFile(file,'utf8');
const commit='a'.repeat(40),abs=(...parts)=>path.join(os.tmpdir(),...parts);
// Today's reader: preferences() from commit 284a45b (the working tree's copy when the history is shallow).
function loadToday(){
 let source;try{source=execFileSync('git',['show','284a45b:desktop/site-publish.cjs'],{cwd:path.resolve(import.meta.dirname,'..'),encoding:'utf8',stdio:['ignore','pipe','ignore'],maxBuffer:1<<26});}catch{source=null;}
 source??=execFileSync(process.execPath,['-e',"process.stdout.write(require('fs').readFileSync('desktop/site-publish.cjs','utf8'))"],{cwd:path.resolve(import.meta.dirname,'..'),encoding:'utf8'});
 source=source.replace(/\r\n/g,'\n'); // a Windows checkout has CRLF line ends
 const start=source.indexOf('function preferences(value){'),end=source.indexOf('\n}\n',start);assert.ok(start>=0&&end>start);
 return new Function('github','path',source.slice(start,end+2)+'\nreturn preferences;')(github,path);
}
const today=loadToday();
const v1Github={mode:'github',destination:abs('site'),repository:'tour-author/my-tour',branch:'gh-pages',pushToGithub:true,portable:false,omitSplats:false,last:{status:'built',url:'https://tour-author.github.io/my-tour/',commit,batches:2}};
const v1Push={mode:'local',destination:abs('site'),repository:'tour-author/my-tour',branch:'main',pushToGithub:true,portable:false,omitSplats:false,last:{status:'uploaded',url:'https://github.com/tour-author/my-tour',commit,batches:3}};
const v1Local={mode:'local',destination:abs('site'),repository:'',branch:'main',pushToGithub:false,portable:false,omitSplats:false,last:{status:'committed',url:'',commit,batches:0}};

test('migration: the three published shapes land on the right destination, as README 7.3',()=>{
 for(const portable of [false,true])for(const withLast of [true,false]){
  const strip=value=>{const copy={...value,portable};if(!withLast)delete copy.last;return copy;};
  const gh=record.migrate(strip(v1Github));assert.equal(gh.current,'github');assert.deepEqual(Object.keys(gh.places),['github']);
  assert.equal(gh.places.github.webPage,true);assert.equal(gh.places.github.repository,'tour-author/my-tour');assert.equal(gh.places.github.branch,'gh-pages');assert.equal(gh.places.github.destination,v1Github.destination);assert.equal(gh.places.github.includeHosted,portable);
  assert.equal(gh.places.github.webAddress,withLast?'https://tour-author.github.io/my-tour/':'');assert.equal(gh.places.github.siteId,'');
  const push=record.migrate(strip(v1Push));assert.equal(push.current,'github');assert.equal(push.places.github.webPage,false);assert.equal(push.places.github.branch,'main');assert.equal(push.places.github.webAddress,'');assert.equal(push.places.github.includeHosted,portable);
  const local=record.migrate(strip(v1Local));assert.equal(local.current,'local');assert.deepEqual(Object.keys(local.places),['local']);assert.equal(local.places.local.folder,v1Local.destination);assert.equal(local.places.local.includeHosted,portable);
  for(const migrated of [gh,push,local]){const place=migrated.places[migrated.current];assert.equal(place.last.commit,withLast?commit:'');assert.equal(place.last.revision,'');assert.equal(place.last.fingerprint,'');}
 }
});
test('migration: a folder export or nothing records no destination; omitSplats is dropped',()=>{
 for(const value of [{mode:'folder',destination:abs('out'),last:{status:'exported'}},{},null,undefined,[],'x',{mode:'local'},{mode:'local',destination:''}]){const migrated=record.migrate(value);assert.equal(migrated.current,'');assert.deepEqual(migrated.places,{});}
 const github=record.migrate({...v1Github,omitSplats:true});assert.equal('omitSplats' in github.places.github,false);
});
test('migration: edge cases (branch defaults, repository without mode, unknown mode, odd last)',()=>{
 const noBranchLocal=record.migrate({...v1Push,branch:undefined});assert.equal(noBranchLocal.places.github.branch,'main');
 const noBranchPages=record.migrate({...v1Github,branch:undefined});assert.equal(noBranchPages.places.github.branch,'gh-pages');
 const badBranch=record.migrate({...v1Push,branch:'--upload-pack=x y'});assert.equal(badBranch.places.github.branch,'main');
 assert.equal(record.migrate({repository:'tour-author/my-tour',destination:abs('x')}).current,'github');
 assert.equal(record.migrate({mode:'ftp',repository:'tour-author/my-tour'}).places.github.webPage,true);
 assert.equal(record.migrate({mode:'github',repository:'https://github.com/tour-author/my-tour.git'}).places.github.repository,'tour-author/my-tour');
 assert.equal(record.migrate({...v1Local,pushToGithub:'yes'}).current,'local');
 const odd=record.migrate({...v1Github,last:{status:'built',url:'javascript:alert(1)',commit:'zz',error:'token ghp_'+'a'.repeat(40)}});
 assert.equal(odd.places.github.webAddress,'');assert.equal(odd.places.github.last.commit,'');assert.doesNotMatch(odd.places.github.last.error,/ghp_/);
 const noStatus=record.migrate({...v1Github,last:{url:'https://x.example/'}});assert.equal(noStatus.places.github.last.status,'');
});
test('migration is not a write: reading a version 1 file leaves it byte for byte',async()=>{
 const root=await temp('record v1');await fs.writeFile(recordFile(root),JSON.stringify(v1Push,null,2));const before=await readFile(recordFile(root));
 const read=await record.readRecord(root);assert.equal(read.version,2);assert.equal(read.current,'github');assert.equal(read.migratedFrom,1);assert.equal(await readFile(recordFile(root)),before);
});
test('downgrade: the previous preferences() reads a version 2 file with the same mode, destination, repository, branch and result',async()=>{
 for(const [name,v1] of [['github',v1Github],['push',v1Push],['local',v1Local]]){
  const root=await temp('record down');await record.writeRecord(root,record.migrate(v1));
  const file=JSON.parse(await readFile(recordFile(root))),before=today(v1),after=today(file);
  assert.equal(file.version,2,name);assert.equal(after.mode,before.mode,name);assert.equal(after.destination,before.destination,name);assert.equal(after.repository,before.repository,name);assert.equal(after.branch,before.branch,name);assert.equal(after.pushToGithub,before.pushToGithub,name);assert.equal(after.portable,before.portable,name);assert.deepEqual(after.last,before.last,name);
  // Reading it again with the new code changes nothing that matters.
  assert.deepEqual((await record.readRecord(root)).places,record.migrate(v1).places);
 }
});
test('downgrade: a new GitHub tour with the web page on and branch main opens as "local Git folder + push" (README 7.3 limit)',async()=>{
 const root=await temp('record main');await record.writeRecord(root,{version:2,current:'github',places:{github:{siteId:'abcdefgh-1',repository:'tour-author/my-tour',branch:'main',webPage:true,webAddress:'https://tour-author.github.io/my-tour/',destination:abs('site'),last:{status:'uploaded',commit}}}});
 const old=today(JSON.parse(await readFile(recordFile(root))));assert.equal(old.mode,'local');assert.equal(old.pushToGithub,true);assert.equal(old.branch,'main');assert.equal(old.repository,'tour-author/my-tour');
 const pages=await temp('record pages');await record.writeRecord(pages,{version:2,current:'github',places:{github:{siteId:'abcdefgh-1',repository:'tour-author/my-tour',branch:'gh-pages',webPage:true,webAddress:'https://tour-author.github.io/my-tour/'}}});
 assert.equal(today(JSON.parse(await readFile(recordFile(pages)))).mode,'github');
});
test('entries are independent: writing one place leaves the other byte for byte',async()=>{
 const root=await temp('record indep');
 await record.writePlace(root,'github',{siteId:'github-id-1',repository:'tour-author/my-tour',branch:'main',webPage:false,includeHosted:false,last:{status:'uploaded',commit}});
 const snapshot=async name=>JSON.stringify(JSON.parse(await readFile(recordFile(root))).places[name]);
 const githubBefore=await snapshot('github');
 await record.writePlace(root,'local',{siteId:'local-id-01',folder:abs('local site'),includeHosted:true,last:{status:'committed'}});
 assert.equal(await snapshot('github'),githubBefore);const localBefore=await snapshot('local');
 await record.writePlace(root,'github',{siteId:'github-id-1',repository:'tour-author/other',branch:'main',webPage:true,webAddress:'https://tour-author.github.io/other/'},{current:false});
 assert.equal(await snapshot('local'),localBefore);
 const final=await record.readRecord(root);assert.equal(final.current,'local');assert.equal(final.places.github.repository,'tour-author/other');assert.equal(final.places.local.includeHosted,true);
});
test('malformed, empty and hostile files are "never published" and never throw',async()=>{
 const hostile=[
  '','   ','{','null','[]','42','"text"','{"version":2}','{"version":2,"places":[]}','{"version":2,"places":{"github":42,"local":null}}','{"version":3,"places":{"github":{}}}',
  JSON.stringify({version:2,current:'github',places:{github:{siteId:42,repository:{},branch:['x'],webPage:'yes',webAddress:'javascript:alert(1)',destination:'relative/path',last:{status:{},commit:'nope',bytes:-1,publishedAt:'not a date',error:42}}}}),
  JSON.stringify({version:2,current:'local',places:{local:{folder:'relative\\folder'}}}),
  JSON.stringify({version:2,current:'local',places:{local:{folder:abs('a\0b')}}}),
  JSON.stringify({version:2,current:'github',places:{github:{repository:'https://token@github.com/a/b',webAddress:'https://user:pass@x.example/'}}}),
  JSON.stringify({mode:'github',destination:'relative',repository:'../../etc',last:'oops'}),
  JSON.stringify({mode:{},destination:{},repository:7,branch:9,portable:'x',last:{status:5}}),
 ];
 for(const text of hostile){const root=await temp('record bad');await fs.writeFile(recordFile(root),text);const read=await record.readRecord(root);assert.equal(read.version,2);assert.ok(['','github','local'].includes(read.current));
  for(const place of Object.values(read.places)){assert.ok(!('folder' in place)||place.folder===''||path.isAbsolute(place.folder));assert.ok(!place.webAddress||place.webAddress.startsWith('https://'));assert.ok(!place.webAddress?.includes('@'));assert.ok(!place.destination||path.isAbsolute(place.destination));assert.ok(!place.siteId||/^[A-Za-z0-9][A-Za-z0-9_-]{7,79}$/.test(place.siteId));assert.ok(Number.isSafeInteger(place.last.bytes)&&place.last.bytes>=0);}
 }
 const none=await temp('record none');assert.deepEqual(await record.readRecord(none),{version:2,current:'',places:{},publishedFrom:'',sceneFiles:[]});
 assert.deepEqual(await record.readRecord(path.join(none,'missing')),{version:2,current:'',places:{},publishedFrom:'',sceneFiles:[]});
 const directory=await temp('record dir');await fs.mkdir(recordFile(directory));assert.equal((await record.readRecord(directory)).current,'');
});
test('credentials in last.error never reach the record file',async()=>{
 const root=await temp('record secret');const secret='ghp_'+'b'.repeat(40);
 await record.writePlace(root,'github',{siteId:'github-id-1',repository:'tour-author/my-tour',branch:'main',last:{status:'upload-failed',error:'push failed '+secret}});
 assert.doesNotMatch(await readFile(recordFile(root)),/ghp_/);
});
test('writing normalises: hostile values are dropped, the file is version 2 plus version 1 fields',async()=>{
 const root=await temp('record norm');await record.writeRecord(root,{version:2,current:'github',publishedFrom:'relative',places:{github:{repository:'tour-author/my-tour',branch:'bad branch',webAddress:'http://insecure.example/',destination:'rel'}}});
 const file=JSON.parse(await readFile(recordFile(root)));assert.equal(file.version,2);assert.equal(file.publishedFrom,'');assert.equal(file.places.github.branch,'main');assert.equal(file.places.github.webAddress,'');assert.equal(file.mode,'local');assert.equal(file.pushToGithub,true);
 await assert.rejects(()=>record.writePlace(root,'ftp',{}),/Unknown/);
});
test('an interrupted write leaves the old file intact and no temporary file behind',async()=>{
 const root=await temp('record atomic');await record.writeRecord(root,record.migrate(v1Push));const before=await readFile(recordFile(root));
 const api={...fs,rename:async()=>{throw Object.assign(Error('killed between write and rename'),{code:'EINTR'});}};
 await assert.rejects(()=>record.writeRecord(root,record.migrate(v1Local),api),/killed/);
 assert.equal(await readFile(recordFile(root)),before);assert.deepEqual((await fs.readdir(root)).filter(name=>name.endsWith('.tmp')),[]);
 // A real kill: a process that writes the temporary file and dies before the rename.
 const script=`const fs=require('fs');const r=require(${JSON.stringify(path.resolve(import.meta.dirname,'../desktop/publish-record.cjs'))});r.writeRecord(${JSON.stringify(root)},r.migrate({mode:'local',destination:${JSON.stringify(abs('x'))}}),{...fs.promises,rename:async()=>process.kill(process.pid,'SIGKILL')});`;
 spawnSync(process.execPath,['-e',script],{stdio:'ignore'});
 assert.equal(await readFile(recordFile(root)),before);
 // The next write works even if a stale temporary file is left over.
 await record.writeRecord(root,record.migrate(v1Local));assert.equal((await record.readRecord(root)).current,'local');
});
test('this computer\'s folders: remembered atomically, one entry per ID, hostile entries ignored',async()=>{
 const userData=await temp('userdata');assert.deepEqual(await record.readFolders(userData),{});
 await record.rememberFolder(userData,'site-id-0001',abs('one'),{now:()=>new Date('2026-12-03T10:00:00Z')});await record.rememberFolder(userData,'site-id-0002',abs('two'));
 const folders=await record.readFolders(userData);assert.equal(folders['site-id-0001'].folder,path.normalize(abs('one')));assert.equal(folders['site-id-0001'].usedAt,'2026-12-03T10:00:00.000Z');assert.equal(Object.keys(folders).length,2);
 await assert.rejects(()=>record.rememberFolder(userData,'x',abs('one')),/Invalid/);await assert.rejects(()=>record.rememberFolder(userData,'site-id-0001','relative'),/Invalid/);
 await fs.writeFile(path.join(userData,'publish-folders.json'),JSON.stringify({'site-id-0003':{folder:'relative'},'bad':{folder:abs('x')},'site-id-0004':{folder:abs('a\0')},'site-id-0005':{folder:abs('ok')},'site-id-0006':7}));
 assert.deepEqual(Object.keys(await record.readFolders(userData)),['site-id-0005']);
 await fs.writeFile(path.join(userData,'publish-folders.json'),'{broken');assert.deepEqual(await record.readFolders(userData),{});
 const api={...fs,rename:async()=>{throw Error('killed');}};await fs.writeFile(path.join(userData,'publish-folders.json'),JSON.stringify({'site-id-0007':{folder:abs('keep')}}));
 await assert.rejects(()=>record.rememberFolder(userData,'site-id-0008',abs('new'),{api}),/killed/);assert.deepEqual(Object.keys(await record.readFolders(userData)),['site-id-0007']);
});

// ---- lookup (README 5.11) ----
async function website(folder,siteId,extra={}){await fs.mkdir(path.join(folder,'config'),{recursive:true});await fs.writeFile(path.join(folder,'config/site-publication.json'),JSON.stringify({format:'spark-tour-site',version:1,files:['index.html'],...(siteId?{siteId}:{}),...extra}));}
async function setup({siteId='site-id-0001',place={}}={}){
 const base=await temp('lookup'),projectRoot=path.join(base,'My Tour'),userData=path.join(base,'userData');await fs.mkdir(projectRoot);await fs.mkdir(userData);
 await record.writePlace(projectRoot,'github',{siteId,repository:'tour-author/my-tour',branch:'main',webPage:false,...place});
 return {base,projectRoot,userData,beside:path.join(base,'My Tour website')};
}
const find=(f,extra={})=>record.findFolder({projectRoot:f.projectRoot,place:'github',userData:f.userData,git,...extra});
test('lookup rule 1: this computer\'s folder wins when it exists and carries the ID',async()=>{
 const f=await setup({place:{destination:abs('does-not-exist-'+Date.now())}}),mine=path.join(f.base,'elsewhere');await website(mine,'site-id-0001');await website(f.beside,'site-id-0001');
 await record.rememberFolder(f.userData,'site-id-0001',mine);const result=await find(f);assert.equal(result.rule,1);assert.equal(result.folder,path.normalize(mine));assert.equal(result.adopted,false);
});
test('lookup: a folder that exists but carries another tour\'s ID is not used',async()=>{
 const f=await setup(),other=path.join(f.base,'other site');await website(other,'another-id-9999');await record.rememberFolder(f.userData,'site-id-0001',other);
 assert.equal((await find(f)).rule,0);assert.equal((await find(f)).folder,'');
 await website(f.beside,'another-id-9999');assert.equal((await find(f)).folder,'');
});
test('lookup rule 2: the folder next to the project carrying the ID is adopted and remembered',async()=>{
 const f=await setup();await website(f.beside,'site-id-0001');const result=await find(f);assert.equal(result.rule,2);assert.equal(result.adopted,true);assert.equal(result.folder,path.normalize(f.beside));
 assert.equal((await record.readFolders(f.userData))['site-id-0001'].folder,path.normalize(f.beside));assert.equal((await find(f)).rule,1);
});
test('lookup rule 2: the path an older Studio recorded, when it carries the ID',async()=>{
 const f=await setup(),old=path.join(f.base,'old place');await website(old,'site-id-0001');await record.writePlace(f.projectRoot,'github',{...(await record.readRecord(f.projectRoot)).places.github,destination:old});
 const result=await find(f);assert.equal(result.rule,2);assert.equal(result.folder,path.normalize(old));
});
async function legacy(remoteUrl){
 const base=await temp('legacy'),projectRoot=path.join(base,'My Tour'),userData=path.join(base,'userData'),site=path.join(base,'published');await fs.mkdir(projectRoot);await fs.mkdir(userData);await website(site,'');
 if(remoteUrl!==undefined){await gitTools.runGit(git.executable,site,['init','-q']);if(remoteUrl)await gitTools.runGit(git.executable,site,['remote','add','origin',remoteUrl]);}
 await fs.writeFile(recordFile(projectRoot),JSON.stringify({...v1Push,destination:site}));return {base,projectRoot,userData,site};
}
test('lookup: a version 1 folder without an ID is adopted only at exactly the recorded path with a matching remote, and gets an ID in both records',async()=>{
 const f=await legacy('https://github.com/Tour-Author/my-tour.git');
 const result=await record.findFolder({projectRoot:f.projectRoot,place:'github',userData:f.userData,git});assert.equal(result.rule,2);assert.equal(result.adopted,true);assert.match(result.siteId,/^[0-9a-f-]{36}$/);
 assert.equal((await record.readRecord(f.projectRoot)).places.github.siteId,result.siteId);assert.equal((await record.readFolders(f.userData))[result.siteId].folder,path.normalize(f.site));
 assert.equal(JSON.parse(await readFile(path.join(f.site,'config/site-publication.json'))).siteId,undefined);// written into the folder by the next publish (task C), not by a lookup
 assert.equal(today(JSON.parse(await readFile(recordFile(f.projectRoot)))).repository,'tour-author/my-tour');
});
test('lookup: a version 1 folder is refused when the remote differs, is missing, or Git is unavailable',async()=>{
 for(const remote of ['https://github.com/someone-else/other.git','',undefined]){const f=await legacy(remote);const result=await record.findFolder({projectRoot:f.projectRoot,place:'github',userData:f.userData,git});assert.equal(result.folder,'',String(remote));assert.equal((await record.readRecord(f.projectRoot)).places.github.siteId,'');assert.deepEqual(await record.readFolders(f.userData),{});}
 const f=await legacy('https://github.com/tour-author/my-tour.git');assert.equal((await record.findFolder({projectRoot:f.projectRoot,place:'github',userData:f.userData})).folder,'');
 // A folder without an ID next to the project is not adopted: only the recorded path is trusted.
 const g=await legacy('https://github.com/tour-author/my-tour.git');await website(path.join(g.base,'My Tour website'),'');await record.writePlace(g.projectRoot,'github',{...(await record.readRecord(g.projectRoot)).places.github,destination:path.join(g.base,'moved')});
 assert.equal((await record.findFolder({projectRoot:g.projectRoot,place:'github',userData:g.userData,git})).folder,'');
});
test('lookup: a folder that is not a tour website is never adopted',async()=>{
 const f=await setup();await fs.mkdir(f.beside);await fs.writeFile(path.join(f.beside,'readme.txt'),'hello');assert.equal((await find(f)).folder,'');
 await fs.mkdir(path.join(f.beside,'config'));await fs.writeFile(path.join(f.beside,'config/site-publication.json'),JSON.stringify({format:'something-else',siteId:'site-id-0001'}));assert.equal((await find(f)).folder,'');
 await fs.writeFile(path.join(f.beside,'config/site-publication.json'),'{broken');assert.equal((await find(f)).folder,'');
});
test('lookup never creates anything, and a path from another computer is only looked at',async()=>{
 const f=await setup({place:{destination:'D:\\Another Computer\\Sites\\My Tour website'}});
 const foreign=path.join(os.tmpdir(),'foreign-computer-'+Date.now(),'site'),folders=path.join(f.userData,'publish-folders.json');
 await fs.writeFile(folders,JSON.stringify({'site-id-0001':{folder:foreign}}));
 const before=JSON.stringify(await fs.readdir(f.base));const result=await find(f);assert.equal(result.folder,'');
 await assert.rejects(()=>fs.stat(foreign),{code:'ENOENT'});await assert.rejects(()=>fs.stat(path.dirname(foreign)),{code:'ENOENT'});assert.equal(JSON.stringify(await fs.readdir(f.base)),before);
 assert.equal(await readFile(folders),JSON.stringify({'site-id-0001':{folder:foreign}}));
 // No record at all, no place: nothing found, nothing written.
 const empty=await temp('lookup empty');assert.equal((await record.findFolder({projectRoot:empty,place:'github',userData:empty,git})).rule,0);assert.deepEqual(await fs.readdir(empty),[]);
});
test('local destination: found at its recorded path only when it carries the ID or is a version 1 folder',async()=>{
 const base=await temp('lookup local'),projectRoot=path.join(base,'project'),userData=path.join(base,'ud'),folder=path.join(base,'site');await fs.mkdir(projectRoot);await fs.mkdir(userData);await website(folder,'local-id-001');
 await record.writePlace(projectRoot,'local',{siteId:'local-id-001',folder});
 const result=await record.findFolder({projectRoot,place:'local',userData,git});assert.equal(result.rule,2);assert.equal(result.folder,path.normalize(folder));assert.equal((await record.findFolder({projectRoot,place:'local',userData,git})).rule,1);
 await website(folder,'someone-else-1');const wrong=await temp('lookup local2');await record.writePlace(wrong,'local',{siteId:'local-id-001',folder});assert.equal((await record.findFolder({projectRoot:wrong,place:'local',userData:await temp('ud2'),git})).folder,'');
});
test('two profiles using one project each keep their own website folder, and neither write disturbs the other',async()=>{
 const f=await setup(),second=await temp('userdata second'),mineA=path.join(f.base,'A site'),mineB=path.join(f.base,'B site');await website(mineA,'site-id-0001');await website(mineB,'site-id-0001');
 await record.rememberFolder(f.userData,'site-id-0001',mineA);await record.rememberFolder(second,'site-id-0001',mineB);
 assert.equal((await find(f)).folder,path.normalize(mineA));assert.equal((await record.findFolder({projectRoot:f.projectRoot,place:'github',userData:second,git})).folder,path.normalize(mineB));
 const recordBefore=await readFile(recordFile(f.projectRoot));await record.rememberFolder(second,'site-id-0001',path.join(f.base,'B moved'));
 assert.equal((await record.readFolders(f.userData))['site-id-0001'].folder,path.normalize(mineA));assert.equal(await readFile(recordFile(f.projectRoot)),recordBefore);
});

// ---- isCopy ----
test('isCopy is true only when publishedFrom differs from this folder, still exists, and carries the same ID',async()=>{
 const base=await temp('copy'),original=path.join(base,'original'),copy=path.join(base,'copy');await fs.mkdir(original);await fs.mkdir(copy);
 const place={siteId:'site-id-0001',repository:'tour-author/my-tour',branch:'main'};
 await record.writePlace(original,'github',place,{publishedFrom:original});
 await record.writePlace(copy,'github',place,{publishedFrom:original});
 assert.equal(await record.isCopy({projectRoot:copy}),true);assert.equal(await record.isCopy({projectRoot:original}),false);
 // Same folder, different case or trailing separator on a case-insensitive name.
 assert.equal(await record.isCopy({projectRoot:original+path.sep}),false);
 // Moved: the old folder is gone.
 await fs.rm(original,{recursive:true});assert.equal(await record.isCopy({projectRoot:copy}),false);
 // The old folder exists but is another tour.
 await fs.mkdir(original);await record.writePlace(original,'github',{...place,siteId:'another-id-9999'},{publishedFrom:original});assert.equal(await record.isCopy({projectRoot:copy}),false);
 // The old folder exists with no record, or with a record without an ID.
 await fs.rm(recordFile(original));assert.equal(await record.isCopy({projectRoot:copy}),false);
 const never=await temp('copy never');assert.equal(await record.isCopy({projectRoot:never}),false);
 const noId=await temp('copy noid');await fs.writeFile(recordFile(noId),JSON.stringify({...v1Push,destination:abs('a')}));assert.equal(await record.isCopy({projectRoot:noId}),false);
});

// ---- privacy: the record never leaves the project ----
test('the record stays private: ignored by project history, never served, never in an export or upload audit',async()=>{
 const root=await temp('record private');await gitTools.runGit(git.executable,root,['init','-q']);await gitTools.ensureIgnore(root);
 await record.writeRecord(root,record.migrate(v1Push));await fs.writeFile(recordFile(root)+'.tmp','x');
 const status=(await gitTools.runGit(git.executable,root,['status','--porcelain','--ignored'])).output;assert.match(status,/!! \.spark-tour-publish\.json/);assert.doesNotMatch(status,/\?\? \.spark-tour-publish/);
 const {privateStateFile}=require('../desktop/server.cjs');assert.equal(privateStateFile('.spark-tour-publish.json'),true);assert.equal(privateStateFile('.spark-tour-publish.json.tmp'),true);
 const {privatePath}=require('../desktop/git-network.cjs');assert.equal(privatePath('.spark-tour-publish.json'),true);assert.equal(privatePath('sub/.spark-tour-publish.json.tmp'),true);
 const {ignored}=require('../desktop/tour-files.cjs');assert.equal(ignored('.spark-tour-publish.json'),true);
});
test('site-publish.savePreferences path: placeFromReview maps today\'s review onto one destination',()=>{
 const github=record.placeFromReview({mode:'github',destination:abs('s'),repository:'tour-author/my-tour',branch:'gh-pages',portable:true},{siteId:'site-id-0001',private:true},{status:'built',url:'https://tour-author.github.io/my-tour/',commit});
 assert.equal(github.name,'github');assert.equal(github.place.webPage,true);assert.equal(github.place.siteId,'site-id-0001');assert.equal(github.place.private,true);assert.equal(github.place.includeHosted,true);assert.equal(github.place.webAddress,'https://tour-author.github.io/my-tour/');
 const push=record.placeFromReview({mode:'local',pushToGithub:true,destination:abs('s'),repository:'tour-author/my-tour',branch:'main'},undefined,{status:'uploaded',commit});assert.equal(push.name,'github');assert.equal(push.place.webPage,false);assert.equal(push.place.webAddress,'');
 const local=record.placeFromReview({mode:'local',pushToGithub:false,destination:abs('s'),branch:'main'},undefined,{status:'committed'});assert.equal(local.name,'local');assert.equal(local.place.folder,path.normalize(abs('s')));
});