import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import http from 'node:http';import {createRequire} from 'node:module';
import {blankProject,newScene} from '../shared/project.mjs';import {radFixture} from './fixtures.mjs';
const require=createRequire(import.meta.url),record=require('../desktop/publish-record.cjs'),tourFiles=require('../desktop/tour-files.cjs'),siteVersion=require('../desktop/site-version.cjs'),publishStatus=require('../desktop/publish-status.cjs'),gitTools=require('../desktop/git.cjs');
const git=await gitTools.findGit();assert.ok(git);
const temp=async name=>fs.mkdtemp(path.join(os.tmpdir(),name+' '));
const SITE='site-id-0001',OTHER='another-id-9999',REVISION='revision-0001';

async function makeProject(root,{title='Status tour',extra=false}={}){
 await fs.mkdir(path.join(root,'config'),{recursive:true});const {rad,chunk}=radFixture('source.radc');
 await fs.writeFile(path.join(root,'source.rad'),rad);await fs.writeFile(path.join(root,'source.radc'),chunk);if(extra)await fs.writeFile(path.join(root,'unused.txt'),'not used by the tour');
 const project=blankProject();project.title=title;project.scenes=[newScene('scene','Scene','source.rad')];project.startScene='scene';
 return {project,hosting:{assetBaseUrl:'./',sceneUrls:{}}};
}
const base=(root,tour,extra={})=>({projectRoot:root,project:tour.project,hosting:tour.hosting,sources:{},...extra});

// ---- fingerprint ----
test('the fingerprint is the same on two computers: other folders, other file times, other key order',async()=>{
 const one=await temp('fp one'),two=await temp('fp two'),a=await makeProject(path.join(one,'My Tour')),b=await makeProject(path.join(two,'Elsewhere','Same Tour'));
 await fs.utimes(path.join(two,'Elsewhere','Same Tour','source.rad'),new Date('2020-01-01'),new Date('2020-01-01'));
 const first=await tourFiles.fingerprint(base(path.join(one,'My Tour'),a)),second=await tourFiles.fingerprint(base(path.join(two,'Elsewhere','Same Tour'),b));
 assert.match(first.fingerprint,/^[a-f0-9]{64}$/);assert.equal(first.fingerprint,second.fingerprint);assert.equal(first.files,2);
 const reordered={...b.project,scenes:b.project.scenes.map(scene=>Object.fromEntries(Object.entries(scene).reverse()))};
 assert.equal((await tourFiles.fingerprint({...base(path.join(two,'Elsewhere','Same Tour'),b),project:Object.fromEntries(Object.entries(reordered).reverse())})).fingerprint,first.fingerprint);
 // The paths and the folder name are not in it.
 assert.doesNotMatch(JSON.stringify(first),/My Tour|fp one/);
});
test('the fingerprint changes when the tour is edited or a used file is added, removed or resized, not when an unused file changes',async()=>{
 const root=await temp('fp change'),tour=await makeProject(root,{extra:true}),start=(await tourFiles.fingerprint(base(root,tour))).fingerprint;
 assert.equal((await tourFiles.fingerprint(base(root,{...tour,project:{...tour.project,title:'Edited'}}))).fingerprint!==start,true);
 assert.equal((await tourFiles.fingerprint(base(root,{...tour,hosting:{assetBaseUrl:'https://assets.example.test/',sceneUrls:{}}}))).fingerprint!==start,true);
 await fs.writeFile(path.join(root,'unused.txt'),'a much longer file that nothing uses');assert.equal((await tourFiles.fingerprint(base(root,tour))).fingerprint,start);
 const chunk=path.join(root,'source.radc'),original=await fs.readFile(chunk);
 await fs.appendFile(chunk,Buffer.from([0]));assert.notEqual((await tourFiles.fingerprint(base(root,tour))).fingerprint,start,'resized');
 await fs.writeFile(chunk,original);assert.equal((await tourFiles.fingerprint(base(root,tour))).fingerprint,start,'restored');
 await fs.rm(chunk);assert.notEqual((await tourFiles.fingerprint(base(root,tour))).fingerprint,start,'removed');
 await fs.writeFile(chunk,original);
 const added={...tour.project,scenes:[...tour.project.scenes,newScene('two','Two','second.rad')]};await fs.writeFile(path.join(root,'second.rad'),(radFixture('second.radc')).rad);await fs.writeFile(path.join(root,'second.radc'),(radFixture('second.radc')).chunk);
 assert.notEqual((await tourFiles.fingerprint(base(root,{...tour,project:added}))).fingerprint,start,'added');
});
test('touching a file changes changedSince but not the fingerprint; content hashes are reused while size and time match',async()=>{
 const root=await temp('fp touch'),tour=await makeProject(root),before=new Date(Date.now()-60000),print=(await tourFiles.fingerprint(base(root,tour))).fingerprint;
 assert.equal(await tourFiles.changedSince({...base(root,tour),time:new Date(Date.now()+60000)}),false);
 assert.equal(await tourFiles.changedSince({...base(root,tour),time:before}),true);assert.equal(await tourFiles.changedSince({...base(root,tour),time:'not a time'}),true);
 const later=new Date(Date.now()+120000);await fs.utimes(path.join(root,'source.rad'),later,later);
 assert.equal(await tourFiles.changedSince({...base(root,tour),time:new Date(Date.now()+60000)}),true);assert.equal((await tourFiles.fingerprint(base(root,tour))).fingerprint,print);
 const hashes=tourFiles.createHashCache(),first=(await tourFiles.fingerprint({...base(root,tour),hashes})).fingerprint;assert.equal(hashes.stats.reads,2);
 assert.equal((await tourFiles.fingerprint({...base(root,tour),hashes})).fingerprint,first);assert.equal(hashes.stats.reads,2);assert.equal(hashes.stats.reuses,2);
 await fs.utimes(path.join(root,'source.rad'),new Date(),new Date(Date.now()+5000));await tourFiles.fingerprint({...base(root,tour),hashes});assert.equal(hashes.stats.reads,3);
 assert.notEqual(first,print);
});

// ---- the version file's fields ----
test('versionFields keeps the revision when nothing else changed, and makes a new one when something did',()=>{
 const fresh={format:'spark-tour-site',version:1,files:['a','config/site-publication.json'],source:{commit:null,modified:true,snapshot:'s',fingerprint:'f1'},appVersion:'1.2.3'};
 let n=0;const make=(previous,over={})=>siteVersion.versionFields({previous,fresh:{...fresh,...over},siteId:SITE,title:'Tour',fingerprint:'f1',now:()=>new Date('2026-12-03T10:00:00Z'),newRevision:()=>'revision-'+(++n).toString().padStart(4,'0')});
 const first=make('');assert.equal(first.revision,'revision-0001');assert.equal(first.publishedAt,'2026-12-03T10:00:00.000Z');
 const file={...fresh,siteId:SITE,title:'Tour',revision:first.revision,publishedAt:first.publishedAt};
 assert.equal(make(JSON.stringify(file)).revision,'revision-0001');assert.equal(make(file).revision,'revision-0001');
 assert.equal(make(JSON.stringify({...file,files:['a','b']}),{}).revision,'revision-0002');
 assert.equal(make(JSON.stringify(file),{appVersion:'2'}).revision,'revision-0003');
 assert.equal(make('{broken').revision,'revision-0004');assert.equal(make(JSON.stringify({format:'spark-tour-site',version:1,files:[]})).revision,'revision-0005');
 // The record's ID wins; else the folder's own; else a new one.
 const idOf=(previous,id)=>siteVersion.versionFields({previous,fresh,siteId:id,title:'T',fingerprint:'f1',newId:()=>'generated-id-1'}).siteId;
 assert.equal(idOf('',SITE),SITE);assert.equal(idOf(JSON.stringify({siteId:'carried-id-01'}),''),'carried-id-01');assert.equal(idOf(JSON.stringify({siteId:'carried-id-01'}),SITE),SITE);assert.equal(idOf('{broken',''),'generated-id-1');assert.equal(idOf(JSON.stringify({siteId:'x'}),''),'generated-id-1');
 // A file written by today's Studio has no identity: a new revision, and no throw.
 assert.equal(make(JSON.stringify({format:'spark-tour-site',version:1,files:fresh.files,source:{commit:null,modified:true,snapshot:'s'},appVersion:'1.2.3'})).revision,'revision-0006');
});

// ---- readSiteVersion ----
async function stand(handler){
 const server=http.createServer(handler);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));const port=server.address().port,calls=[];
 // The transport stands in for HTTPS: the host check has already happened, the request goes to the local server.
 const transport=async(url,{signal})=>new Promise((ok,fail)=>{calls.push(url);const request=http.get({host:'127.0.0.1',port,path:new URL(url).pathname,headers:{host:new URL(url).host},signal},response=>ok({status:response.statusCode,headers:response.headers,body:response}));request.on('error',fail);});
 return {server,transport,calls,close:()=>new Promise(ok=>{server.closeAllConnections?.();server.close(ok);})};
}
const versionFile=(over={})=>JSON.stringify({format:'spark-tour-site',version:1,files:['index.html'],siteId:SITE,revision:REVISION,publishedAt:'2026-12-03T10:00:00Z',title:'Tour',source:{fingerprint:'abc'},...over});
const address='https://tour-author.github.io/my-tour/',expected={siteId:SITE,revision:REVISION};
test('readSiteVersion answers "shows it" only when the publishing ID and the version number both match',async()=>{
 let body=versionFile(),status=200,headers={'content-type':'application/json'},delay=0,location='';
 const s=await stand((req,res)=>{setTimeout(()=>{if(location){res.writeHead(302,{location});res.end();return;}res.writeHead(status,headers);res.end(body);},delay);});
 try{
  const read=(options={})=>siteVersion.readSiteVersion(address,expected,{account:'tour-author',transport:s.transport,...options});
  let result=await read();assert.equal(result.shows,true);assert.equal(result.reason,'shows-it');assert.equal(result.identity.revision,REVISION);
  assert.equal(s.calls[0],'https://tour-author.github.io/my-tour/config/site-publication.json');
  body=versionFile({revision:'revision-0000'});result=await read();assert.equal(result.shows,false);assert.equal(result.reason,'other-version');
  body=versionFile({siteId:OTHER});result=await read();assert.equal(result.shows,false);assert.equal(result.reason,'other-tour');
  body=JSON.stringify({format:'spark-tour-site',version:1,files:['index.html'],source:{snapshot:'x'},appVersion:'1'});result=await read();assert.equal(result.shows,false);assert.equal(result.reason,'no-id');
  body='<!doctype html><title>404</title>';result=await read();assert.equal(result.shows,false);assert.equal(result.reason,'not-json');
  body=JSON.stringify({hello:1});result=await read();assert.equal(result.reason,'not-a-tour');
  body=versionFile();status=404;result=await read();assert.equal(result.shows,false);assert.equal(result.reason,'status');status=200;
  delay=300;result=await read({timeoutMs:50});assert.equal(result.shows,false);assert.equal(result.reason,'timeout');delay=0;
  location='https://evil.example/config/site-publication.json';result=await read();assert.equal(result.shows,false);assert.equal(result.reason,'redirect');location='';
  body=versionFile({title:'x'.repeat(5000)});result=await read({maxBytes:1000});assert.equal(result.shows,false);assert.equal(result.reason,'too-large');
  body=versionFile();assert.equal((await read()).shows,true);
  // No credentials or cookies are sent.
  let seen;const spy=await stand((req,res)=>{seen=req.headers;res.end(versionFile());});try{await siteVersion.readSiteVersion(address,expected,{account:'tour-author',transport:spy.transport});assert.equal(seen.authorization,undefined);assert.equal(seen.cookie,undefined);}finally{await spy.close();}
 }finally{await s.close();}
});
test('readSiteVersion refuses any host Studio did not set up, without making a request',async()=>{
 const calls=[];const transport=async url=>{calls.push(url);throw Error('must not be called');};
 const refused=[['https://evil.example/my-tour/',{account:'tour-author'}],['https://other-author.github.io/my-tour/',{account:'tour-author'}],['https://tour-author.github.io.evil.example/',{account:'tour-author'}],['https://evil.github.io/',{account:'tour-author'}],['https://tour-author.github.io/my-tour/',{}],['https://tour-author.github.io/my-tour/',{account:''}],['http://tour-author.github.io/my-tour/',{account:'tour-author'}],['https://user:pass@tour-author.github.io/my-tour/',{account:'tour-author'}],['https://tour-author.github.io:8443/my-tour/',{account:'tour-author'}],['ftp://tour-author.github.io/',{account:'tour-author'}],['not an address',{account:'tour-author'}],['https://api.github.com/',{account:'tour-author'}],['https://tour.example.net/',{account:'tour-author',cloudflareAddress:'https://tour.example.com/'}]];
 for(const [target,options] of refused){const result=await siteVersion.readSiteVersion(target,expected,{...options,transport});assert.deepEqual([result.shows,result.reason],[false,'host-refused'],target);}
 assert.deepEqual(calls,[]);
 // The recorded Cloudflare address, and the recorded account's page, are the two that are allowed.
 const ok=async url=>{calls.push(url);return {status:404,headers:{},body:(async function*(){})()};};
 assert.equal((await siteVersion.readSiteVersion('https://tours.example.com/my-tour/',expected,{cloudflareAddress:'https://tours.example.com/',transport:ok})).reason,'status');
 assert.equal((await siteVersion.readSiteVersion('https://Tour-Author.github.io/my-tour/',expected,{account:'tour-author',transport:ok})).reason,'status');
 assert.equal(calls.length,2);
});
test('readSiteVersion never throws, even when the transport does',async()=>{
 const result=await siteVersion.readSiteVersion(address,expected,{account:'tour-author',transport:async()=>{throw Error('offline');}});assert.deepEqual([result.shows,result.reason],[false,'unreachable']);
});

// ---- status ----
async function website(folder,siteId,extra={}){await fs.mkdir(path.join(folder,'config'),{recursive:true});await fs.writeFile(path.join(folder,'config/site-publication.json'),JSON.stringify({format:'spark-tour-site',version:1,files:['index.html'],...(siteId?{siteId}:{}),...extra}));}
async function setup(name='github',{last={},place={},siteFolder=true}={}){
 const dir=await temp('status'),root=path.join(dir,'My Tour'),userData=path.join(dir,'userData');await fs.mkdir(userData);const tour=await makeProject(root);
 const print=(await tourFiles.fingerprint(base(root,tour))).fingerprint,site=path.join(dir,'My Tour website');
 if(siteFolder)await website(site,SITE,{revision:REVISION});
 const full={siteId:SITE,...(name==='github'?{repository:'tour-author/my-tour',branch:'main',webPage:false}:{folder:site}),...place,last:{revision:REVISION,commit:'a'.repeat(40),publishedAt:new Date(Date.now()+60000).toISOString(),fingerprint:print,status:'uploaded',bytes:10,...last}};
 await record.writePlace(root,name,full);
 return {dir,root,tour,userData,site,print,args:(extra={})=>({...base(root,tour),userData,git,...extra})};
}
test('status: each state from fixtures',async()=>{
 const never=await temp('status never');const t=await makeProject(path.join(never,'p'));assert.deepEqual(await publishStatus.status({...base(path.join(never,'p'),t),userData:never,git}),{current:null,state:'never',links:[],checked:false});
 let f=await setup('github');let s=await publishStatus.status(f.args());assert.equal(s.state,'in-sync');assert.equal(s.current,'github');assert.equal(s.folder,path.normalize(f.site));assert.deepEqual(s.links,[{kind:'repository',address:'https://github.com/tour-author/my-tour',button:'copy-address'}]);assert.deepEqual(s.webPage,{state:'off'});assert.equal(s.last.id,REVISION);
 // edited tour
 s=await publishStatus.status({...f.args(),project:{...f.tour.project,title:'Edited'}});assert.equal(s.state,'changes');
 // a used file touched without change
 const later=new Date(Date.now()+300000);await fs.utimes(path.join(f.root,'source.rad'),later,later);s=await publishStatus.status(f.args());assert.equal(s.state,'changes');
 // a used file missing
 f=await setup('github');await fs.rm(path.join(f.root,'source.radc'));s=await publishStatus.status(f.args());assert.equal(s.state,'problem');assert.equal(s.problem.code,'files-missing');assert.equal(s.problem.values.count>=1,true);
 // recorded fingerprint empty (migrated): changes
 f=await setup('github',{last:{fingerprint:'',revision:''}});assert.equal((await publishStatus.status(f.args())).state,'changes');
 // upload failed
 f=await setup('github',{last:{status:'upload-failed',error:'push failed ghp_'+'a'.repeat(40)}});s=await publishStatus.status(f.args());assert.equal(s.state,'problem');assert.equal(s.problem.code,'upload-interrupted');
 // folder missing / not set up here
 f=await setup('github',{siteFolder:false,place:{destination:path.join(os.tmpdir(),'gone-'+Date.now())}});assert.equal((await publishStatus.status(f.args())).state,'folder-missing');
 f=await setup('github',{siteFolder:false});assert.equal((await publishStatus.status(f.args())).state,'not-set-up-here');
 await record.rememberFolder(f.userData,SITE,path.join(f.dir,'moved away'));assert.equal((await publishStatus.status(f.args())).state,'folder-missing');
 // a folder that carries another tour
 f=await setup('github',{siteFolder:false});await website(f.site,OTHER);await record.rememberFolder(f.userData,SITE,f.site);assert.equal((await publishStatus.status(f.args())).state,'folder-missing');
 // local destination
 f=await setup('local');s=await publishStatus.status(f.args());assert.equal(s.state,'in-sync');assert.deepEqual(s.links,[{kind:'folder',address:path.normalize(f.site),button:'open-folder'}]);assert.equal(s.tracked,'plain');
 await fs.mkdir(path.join(f.site,'.git'));assert.equal((await publishStatus.status(f.args())).tracked,'tracked');assert.equal((await publishStatus.status({...f.args(),git:null})).tracked,'tracked-no-git');
 f=await setup('local',{siteFolder:false});assert.equal((await publishStatus.status(f.args())).state,'folder-missing');
 // a copy of another project folder
 f=await setup('github');const original=await temp('status original');await record.writePlace(original,'github',{siteId:SITE,repository:'tour-author/my-tour',branch:'main'},{publishedFrom:original});await record.writePlace(f.root,'github',(await record.readRecord(f.root)).places.github,{publishedFrom:original});
 s=await publishStatus.status(f.args());assert.equal(s.copyOf.place,original);
 // placed but never published
 f=await setup('github',{last:{revision:'',commit:'',publishedAt:'',fingerprint:'',status:'',bytes:0}});assert.equal((await publishStatus.status(f.args())).state,'never');
});
test('status: offline touches no network and returns the last known state; a hanging check falls back within the limit',async()=>{
 const f=await setup('github',{place:{webPage:true,webAddress:address}});const calls=[];
 const spy={destinationStatus:async()=>{calls.push('api');return {signedIn:true};},readVersion:async()=>{calls.push('web');return {shows:true};}};
 const offline=await publishStatus.status(f.args({online:false,...spy}));assert.equal(offline.state,'in-sync');assert.equal(offline.checked,false);assert.deepEqual(calls,[]);assert.deepEqual(offline.webPage,{state:'on',address:address});
 const started=Date.now(),hung=await publishStatus.status(f.args({online:true,timeoutMs:100,destinationStatus:()=>new Promise(()=>{}),readVersion:async()=>{calls.push('web');return {shows:true};}}));
 assert.equal(hung.state,'in-sync');assert.equal(hung.checked,false);assert.equal(Date.now()-started<3000,true);assert.deepEqual(calls,[]);
 const failing=await publishStatus.status(f.args({online:true,destinationStatus:async()=>{throw Error('ENOTFOUND api.github.com');}}));assert.equal(failing.state,'in-sync');assert.equal(failing.checked,false);
 // A project that cannot be read never makes status throw.
 const odd=await publishStatus.status({projectRoot:path.join(f.dir,'nothing here'),project:null,hosting:null,userData:f.userData});assert.equal(odd.state,'never');
 const broken=await publishStatus.status({...f.args(),project:null});assert.ok(['problem','never'].includes(broken.state));
});
test('status: online, GitHub states from its own answer; the web address is read only when the switch is on',async()=>{
 const web=[];const readVersion=async(target,exp,options)=>{web.push({target,exp,options});return {shows:true,reason:'shows-it'};};
 let f=await setup('github');let calls=[];
 let s=await publishStatus.status(f.args({online:true,readVersion,destinationStatus:async arg=>{calls.push(arg.destination);return {signedIn:true,account:'tour-author',private:true,commit:'a'.repeat(40)};}}));
 assert.equal(s.state,'in-sync');assert.equal(s.checked,true);assert.equal(s.private,true);assert.equal(s.account,'tour-author');assert.deepEqual(web,[]);assert.deepEqual(calls,['github']);
 s=await publishStatus.status(f.args({online:true,readVersion,destinationStatus:async()=>({signedIn:false})}));assert.equal(s.state,'sign-in-needed');
 // Issue #45: a sign-in Studio cannot use, or an account that cannot open the tour, is a problem with its reason, not "sign in".
 for(const problem of [{code:'sign-in-permission',values:{account:'tour-author',permission:'repo'}}]){
  s=await publishStatus.status(f.args({online:true,readVersion,destinationStatus:async()=>({signedIn:false,problem})}));assert.equal(s.state,'problem');assert.deepEqual(s.problem,problem);
 }
 // GitHub not reached (offline) while the sign-in is checked: not a sign-in problem, Studio could not check (W9, Try again).
 for(const code of ['sign-in-unreachable','no-answer']){
  s=await publishStatus.status(f.args({online:true,readVersion,destinationStatus:async()=>({signedIn:false,problem:{code,values:{},technical:'dial tcp: no such host'}})}));
  assert.equal(s.state,'in-sync',code);assert.equal(s.problem,undefined,code);assert.equal(s.checked,false,code);assert.equal(s.checkFailed,true,code);
 }
 s=await publishStatus.status(f.args({online:true,readVersion,destinationStatus:async()=>({signedIn:true,account:'other-person',problem:{code:'no-permission',values:{account:'other-person',place:'tour-author/demo'}}})}));
 assert.equal(s.state,'problem');assert.equal(s.problem.code,'no-permission');assert.equal(s.account,'other-person');
 s=await publishStatus.status(f.args({online:true,readVersion,destinationStatus:async()=>({signedIn:true,account:'tour-author',commit:'b'.repeat(40)})}));assert.equal(s.state,'updated-elsewhere');
 s=await publishStatus.status(f.args({online:true,readVersion,destinationStatus:async()=>({signedIn:true,account:'tour-author',commit:'a'.repeat(40)})}));assert.equal(s.state,'in-sync');
 f=await setup('github',{place:{webPage:true,webAddress:address}});
 s=await publishStatus.status(f.args({online:true,readVersion,destinationStatus:async()=>({signedIn:true,account:'tour-author'})}));assert.equal(s.webPage.state,'on');assert.equal(web.length,1);assert.equal(web[0].target,address);assert.deepEqual(web[0].exp,{siteId:SITE,revision:REVISION});assert.equal(web[0].options.account,'tour-author');
 assert.deepEqual(s.links.map(link=>link.kind),['repository','web']);
 for(const [result,state] of [[{shows:false,reason:'other-version'},'behind'],[{shows:false,reason:'unreachable'},'failed'],[{shows:false,reason:'timeout'},'failed'],[{shows:false,reason:'no-id'},'behind']]){s=await publishStatus.status(f.args({online:true,readVersion:async()=>result,destinationStatus:async()=>({signedIn:true,account:'tour-author'})}));assert.equal(s.webPage.state,state);assert.equal(s.state,'in-sync');}
});
test('status makes no request to any web address for a local folder or GitHub with the web page off (recording network layer)',async()=>{
 const requested=[],transport=async url=>{requested.push(url);throw Error('no web request is allowed');},api=[];
 for(const [name,place] of [['local',{}],['github',{webPage:false}]]){const f=await setup(name,{place});await publishStatus.status(f.args({online:true,transport,destinationStatus:async arg=>{api.push(arg.destination);return {signedIn:true,account:'tour-author'};}}));}
 assert.deepEqual(requested,[]);assert.deepEqual(api,['github']);
 // With the switch on, the only web request is the version file of the recorded address.
 const f=await setup('github',{place:{webPage:true,webAddress:address}});await publishStatus.status(f.args({online:true,transport,destinationStatus:async()=>({signedIn:true,account:'tour-author'})}));
 assert.deepEqual(requested,['https://tour-author.github.io/my-tour/config/site-publication.json']);
});
test('status carries no UI strings: its fields are ids, states and codes',async()=>{
 const f=await setup('github',{last:{status:'upload-failed',error:'boom'}}),s=await publishStatus.status(f.args());
 const states=['never','in-sync','changes','earlier-published','problem','folder-missing','not-set-up-here','updated-elsewhere','sign-in-needed'];assert.ok(states.includes(s.state));
 assert.match(s.problem.code,/^[a-z]+(-[a-z]+)*$/);assert.deepEqual(Object.keys(s.problem).sort(),['code','technical','values']);
});test('status: after Put back on GitHub, an earlier version is online with its own time, until the next publish (issue #48)',async()=>{
 const liveAt='2026-11-01T10:00:00.000Z';
 let f=await setup('github',{place:{live:'a'.repeat(40),liveAt}});
 let s=await publishStatus.status(f.args());
 assert.equal(s.state,'earlier-published');assert.equal(s.last.publishedAt,liveAt);
 // Online, GitHub's newest commit is the put-back one: not "updated elsewhere".
 s=await publishStatus.status(f.args({online:true,destinationStatus:async()=>({signedIn:true,account:'tour-author',commit:'a'.repeat(40)})}));
 assert.equal(s.state,'earlier-published');
 // A publish since (another newest commit) ends it.
 f=await setup('github',{place:{live:'b'.repeat(40),liveAt}});
 assert.equal((await publishStatus.status(f.args())).state,'in-sync');
});
test('status: the web page state is read from GitHub, also when it was switched outside Studio (issue #48)',async()=>{
 const readVersion=async()=>({shows:true,reason:'shows-it'});
 let f=await setup('github');
 let s=await publishStatus.status(f.args({online:true,readVersion,destinationStatus:async()=>({signedIn:true,account:'tour-author',commit:'a'.repeat(40),webPage:{on:true,address:'https://tour-author.github.io/my-tour/'}})}));
 assert.deepEqual(s.webPage,{state:'on',address:'https://tour-author.github.io/my-tour/'});
 assert.ok(s.links.some(link=>link.kind==='web'&&link.address==='https://tour-author.github.io/my-tour/'));
 f=await setup('github',{place:{webPage:true,webAddress:'https://tour-author.github.io/my-tour/'}});
 s=await publishStatus.status(f.args({online:true,readVersion,destinationStatus:async()=>({signedIn:true,account:'tour-author',commit:'a'.repeat(40),webPage:{on:false,address:''}})}));
 assert.deepEqual(s.webPage,{state:'off'});assert.ok(!s.links.some(link=>link.kind==='web'));
 // Offline, the record is all there is.
 assert.equal((await publishStatus.status(f.args())).webPage.state,'on');
});

test('status: up to date only after the place\'s own version was read and matched; otherwise not checked, missing, or changed (issue #48)',async()=>{
 const A='a'.repeat(40),B='b'.repeat(40);let f=await setup('github');
 const ask=answer=>publishStatus.status(f.args({online:true,timeoutMs:200,readVersion:async()=>({shows:true}),destinationStatus:typeof answer==='function'?answer:async()=>answer}));
 // The first look, from the record only: in-sync as far as the project goes, but nothing was checked.
 let s=await publishStatus.status(f.args());assert.equal(s.state,'in-sync');assert.equal(s.checked,false);assert.equal(s.checkFailed,undefined);
 // GitHub's newest version is the one this project last sent: checked.
 s=await ask({signedIn:true,account:'tour-author',commit:A});assert.equal(s.state,'in-sync');assert.equal(s.checked,true);assert.equal(s.checkFailed,undefined);
 // No answer in time, an error, or an answer without the version: could not check (never "up to date").
 s=await ask(()=>new Promise(()=>{}));assert.equal(s.checked,false);assert.equal(s.checkFailed,true);
 s=await ask(async()=>{throw Error('connectex: No connection could be made because the target machine actively refused it.');});assert.equal(s.checkFailed,true);
 s=await ask({signedIn:true,account:'tour-author'});assert.equal(s.checked,false);assert.equal(s.checkFailed,true);
 // Signed in, the repository is there but the published version is not (the branch is gone): its own problem.
 s=await ask({signedIn:true,account:'tour-author',missing:true});assert.equal(s.state,'problem');assert.deepEqual(s.problem,{code:'published-missing',values:{place:'tour-author/my-tour'}});assert.equal(s.checked,true);
 // Another version: updated elsewhere, from Studio elsewhere or by a commit that only adds an unrelated file.
 s=await ask({signedIn:true,account:'tour-author',commit:B});assert.equal(s.state,'updated-elsewhere');assert.equal(s.remoteHead,B);assert.equal(s.outside,undefined);
 s=await ask({signedIn:true,account:'tour-author',commit:B,outside:{files:['notes.txt'],count:1}});assert.equal(s.state,'updated-elsewhere');assert.deepEqual(s.outside,{files:['notes.txt'],count:1});
 // Cloudflare: the version it shows against the one this computer last put online.
 f=await setup('cloudflare',{place:{name:'my-tour',live:'v1'},last:{versionId:'v1'}});
 s=await ask({signedIn:true,versionId:'v1'});assert.equal(s.state,'in-sync');assert.equal(s.checked,true);
 s=await ask({signedIn:true,versionId:'v2'});assert.equal(s.state,'updated-elsewhere');
 // Cloudflare answered that it has no version online: its own sentence (W11), not "could not check".
 s=await ask({signedIn:true});assert.equal(s.state,'in-sync');assert.equal(s.checkReason,'no-live');assert.equal(s.checkFailed,undefined);
 s=await ask(()=>new Promise(()=>{}));assert.equal(s.checkFailed,true);
 // A folder on this computer is read every time: up to date only with the version this project last wrote there.
 f=await setup('local');s=await publishStatus.status(f.args());assert.equal(s.state,'in-sync');assert.equal(s.checked,true);
 await website(f.site,SITE,{revision:'revision-9999',publishedAt:'2026-11-02T09:00:00.000Z'});
 s=await publishStatus.status(f.args());assert.equal(s.state,'changes');assert.equal(s.last.publishedAt,'2026-11-02T09:00:00.000Z');
});
test('status: one read of the tour\'s files, counted through onFile (the check right after a publish)',async()=>{
 const f=await setup('github');const counts=[];
 const s=await publishStatus.status(f.args({onFile:n=>counts.push(n)}));
 assert.equal(s.state,'in-sync');assert.ok(counts.length>0,'counted');
 for(let i=1;i<counts.length;i++)assert.ok(counts[i]>counts[i-1],'only forward');
});
test('status: GitHub read, with nothing to compare: an old record without the version it sent is its own state, not "could not check"',async()=>{
 const f=await setup('github',{last:{commit:''}});
 const s=await publishStatus.status(f.args({online:true,destinationStatus:async()=>({signedIn:true,account:'tour-author',commit:'b'.repeat(40)})}));
 assert.equal(s.state,'in-sync');assert.equal(s.checked,false);assert.equal(s.checkReason,'no-record');assert.equal(s.checkFailed,undefined);
});
test('status: Cloudflare read with no version online, or a record that names none, is its own state',async()=>{
 const f=await setup('cloudflare',{place:{name:'my-tour',accountId:'acc'},last:{commit:'',versionId:''}});
 const localStatus=async()=>({connected:true,publishedHere:true});
 let s=await publishStatus.status(f.args({online:true,localStatus,destinationStatus:async()=>({signedIn:true,account:'x'})}));
 assert.equal(s.checkReason,'no-live');assert.equal(s.checkFailed,undefined);
 s=await publishStatus.status(f.args({online:true,localStatus,destinationStatus:async()=>({signedIn:true,account:'x',versionId:'v-9'})}));
 assert.equal(s.checkReason,'no-record');assert.equal(s.checkFailed,undefined);
 // Unreachable stays "could not check".
 s=await publishStatus.status(f.args({online:true,localStatus,destinationStatus:async()=>{throw Error('ENOTFOUND');}}));
 assert.equal(s.checkReason,undefined);assert.equal(s.checkFailed,true);
});
