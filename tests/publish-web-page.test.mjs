import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { blankProject,newScene } from '../shared/project.mjs';
import { createPublishRun } from '../desktop/publish-run.cjs';
import websites from '../desktop/site-publish.cjs';
import records from '../desktop/publish-record.cjs';
import gitTools from '../desktop/git.cjs';
import { githubMethod, G16, formatSize, webPageAddress } from '../desktop/publish-methods/github.cjs';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const siteVersion=require('../desktop/site-version.cjs');

const PAGES_LIMIT=1000000000;

async function treeMarker(folder){
 return JSON.parse(await fs.readFile(path.join(folder,'config/site-publication.json'),'utf8'));
}

async function fixture(t,{pages='allow',estimate}={}){
 const base=await fs.mkdtemp(path.join(os.tmpdir(),'studio web page '));
 t.after(()=>fs.rm(base,{recursive:true,force:true}));
 const root=path.join(base,'Tour'), dist=path.join(base,'Viewer'), bare=path.join(base,'remote.git'), userData=path.join(base,'user');
 const git={executable:'git'},raw=(dir,args,options)=>gitTools.runGit(git.executable,dir,args,options);
 await Promise.all([fs.mkdir(root),fs.mkdir(path.join(dist,'assets'),{recursive:true}),fs.mkdir(path.join(dist,'licenses'),{recursive:true})]);
 await fs.writeFile(path.join(dist,'assets','viewer.js'),'export {};');
 await fs.writeFile(path.join(dist,'index.html'),'<!doctype html><title>Tour</title>');
 const project=blankProject();project.title='Web page tour';project.scenes=[newScene('first','First','https://example.invalid/scene.sog')];project.startScene='first';
 const hosting={assetBaseUrl:'./',sceneUrls:{}};
 const repository='tour-author/demo', url='https://github.com/'+repository, pagesUrl='https://tour-author.github.io/demo/';
 let exists=false,privateRepo=true,pagesSource=null,visibilityChanges=[],pageEnables=[],pageDisables=[],pagesCalls=0;
 const creations=[],remoteHead=(branch='main')=>raw(bare,['rev-parse','refs/heads/'+branch]).then(r=>r.output.trim());
 const info=()=>({name:repository,url,canPush:true,canManagePages:true,private:privateRepo,html_url:url});
 const refusal=Object.assign(Error('GitHub Pages is not available for this private repository on this account\'s plan.'),{status:422});
 const client={
  authState:async()=>({authenticated:true,login:'tour-author'}),
  repository:async()=>{if(!exists)throw Object.assign(Error('Not found'),{status:404});return info();},
  createRepository:async spec=>{creations.push(spec);exists=true;privateRepo=spec.visibility==='private';await raw(null,['init','--bare',bare]);return info();},
  pages:async()=>{pagesCalls++;if(!pagesSource)return null;return {build_type:'legacy',source:{branch:pagesSource.branch,path:'/'},html_url:pagesUrl,status:'built'};},
  enablePages:async(name,branch)=>{
   pageEnables.push({name,branch});
   if(pages==='refuse'&&privateRepo)throw Object.assign(Error(refusal.message),{status:422,publishCode:'web-page-refused',githubMessage:refusal.message});
   if(pages==='other-source')throw Object.assign(Error('This repository already publishes Pages from a different source. Choose another repository or change its Pages source in GitHub settings.'),{publishCode:'file-in-the-way'});
   pagesSource={branch,path:'/'};return {html_url:pagesUrl,source:{branch,path:'/'},build_type:'legacy',status:'built'};
  },
  disablePages:async()=>{pageDisables.push(true);pagesSource=null;return {enabled:false};},
  setVisibility:async(name,visibility)=>{visibilityChanges.push({name,visibility});privateRepo=visibility==='private';return info();},
  publicationStatus:async()=>{
   if(pages==='build-failed')return {status:'errored',url:pagesUrl,error:'GitHub Pages failed to build the site.'};
   return {status:pagesSource?'built':'not-enabled',url:pagesSource?pagesUrl:'',error:''};
  },
  api:async endpoint=>{
   if(/\/contents\/config\/site-publication.json\?ref=/.test(endpoint)){const head=endpoint.split('=').at(-1);const data=await raw(bare,['show',head+':config/site-publication.json']);return {content:Buffer.from(data.output).toString('base64')};}
   throw Error('unexpected api '+endpoint);
  },
 };
 const run=async(exe,dir,args,options)=>{
  if(args[0]==='remote'&&args[1]==='get-url')return {code:0,output:url+'.git\n',error:''};
  return raw(dir,args.map(arg=>arg===url+'.git'?bare:arg),options);
 };
 const publisher=websites.publisher({git,cache:path.join(base,'cache'),dist,client,run,estimate:async()=>({missing:[]})});
 let shown=false,reads=0;
 const transport=async()=>({status:shown?200:404,headers:{'content-length':shown?'12':undefined},body:(async function*(){if(shown){const folder=path.join(base,'Tour website');let text='{}';try{text=await fs.readFile(path.join(folder,'config/site-publication.json'),'utf8');}catch{}yield Buffer.from(text);}})()});
 const method=githubMethod({git,client,publisher,userData,run,documents:base,estimate:estimate||(async()=>({missing:[],bytes:12000,overPagesLimit:false})),readVersion:async(address,expected,options)=>{
  reads++;
  return siteVersion.readSiteVersion(address,expected,{...options,account:'tour-author',transport});
 },transport,pagesWaitMs:120,pagesPollMs:15});
 // Use the method's readVersion which calls site-version with our transport. HTTPS host must be allowed.
 const controller=createPublishRun({git,client,publisher,userData,run,methods:new Map([['github',method]])});
 const seedRemote=async(hidden,branch='main')=>{
  exists=true;privateRepo=hidden;
  await raw(null,['init','--bare',bare]);
  if(branch!=='main'){
   // leave bare empty; first push will create the branch
  }
 };
 const servePage=()=>{shown=true;};
 const hidePage=()=>{shown=false;};
 return {base,root,project,hosting,controller,method,creations,remoteHead,url,pagesUrl,raw,bare,seedRemote,client,pageEnables,pageDisables,visibilityChanges,get pagesCalls(){return pagesCalls;},get pagesSource(){return pagesSource;},setPages(kind){pages=kind;},servePage,hidePage,get reads(){return reads;},repository};
}

test('a new public tour published with the web page on uses main, serves Pages from main, and is in-sync with two links',async t=>{
 const f=await fixture(t);
 const tour={root:f.root,project:f.project,hosting:f.hosting,sources:{}};
 f.servePage();
 const result=await f.controller.now(tour,{destination:'github',setup:{name:'demo',private:false,webPage:true}});
 assert.equal(result.state,'in-sync',JSON.stringify(result));
 assert.equal(result.webPage,'on');
 assert.equal(f.creations[0].visibility,'public');
 assert.deepEqual(f.pageEnables,[{name:'tour-author/demo',branch:'main'}]);
 assert.equal(await f.remoteHead('main'),result.commit);
 const links=Object.fromEntries(result.links.map(l=>[l.kind,l.address]));
 assert.equal(links.repository,f.url);
 assert.equal(links.web,f.pagesUrl);
 const saved=await records.readRecord(f.root);
 assert.equal(saved.places.github.webPage,true);
 assert.equal(saved.places.github.webAddress,f.pagesUrl);
 assert.equal(saved.places.github.branch,'main');
 assert.equal(saved.places.github.private,false);
});

test('a new private tour with the web page on, against a stand-in that refuses: repository stays private, one version, no visibility change; then the two ways on',async t=>{
 const f=await fixture(t,{pages:'refuse'});
 const tour={root:f.root,project:f.project,hosting:f.hosting,sources:{}};
 const result=await f.controller.now(tour,{destination:'github',setup:{name:'demo',webPage:true}});
 assert.equal(result.state,'in-sync',JSON.stringify(result));
 assert.equal(result.webPage,'refused');
 assert.match(result.message||'',/private|plan/i);
 assert.equal(result.visibilityChanged,false);
 assert.deepEqual(f.visibilityChanges,[]);
 assert.equal(f.creations[0].visibility,'private');
 const head=await f.remoteHead('main');
 assert.equal(result.commit,head);
 const saved=await records.readRecord(f.root);
 assert.equal(saved.places.github.private,true);
 assert.equal(saved.places.github.webPage,false);
 assert.equal(saved.places.github.last.status,'setup-needed');
 assert.ok(!result.links.some(l=>l.kind==='web'));

 const off=await f.controller.setWebPage(false,{root:f.root});
 assert.equal(off.webPage,'off');
 assert.equal((await records.readRecord(f.root)).places.github.webPage,false);
 assert.equal(await f.remoteHead('main'),head);

 const without=await f.controller.setWebPage(true,{root:f.root,confirm:[]});
 assert.equal(without.webPage,'refused',JSON.stringify(without));
 assert.equal(without.visibilityChanged,false);
 assert.deepEqual(f.visibilityChanges,[]);
 assert.equal((await records.readRecord(f.root)).places.github.private,true);
 assert.equal(await f.remoteHead('main'),head);

 f.servePage();
 const made=await f.controller.setWebPage(true,{root:f.root,confirm:['make-public']});
 assert.equal(made.webPage,'on',JSON.stringify(made));
 assert.equal(made.visibilityChanged,true);
 assert.deepEqual(f.visibilityChanges,[{name:'tour-author/demo',visibility:'public'}]);
 const after=await records.readRecord(f.root);
 assert.equal(after.places.github.private,false);
 assert.equal(after.places.github.webPage,true);
 assert.equal(after.places.github.webAddress,f.pagesUrl);
 assert.equal(await f.remoteHead('main'),head);
});

test('against a stand-in that allows it: private repository, web page on, files stay private and the web page is open',async t=>{
 const f=await fixture(t);
 const tour={root:f.root,project:f.project,hosting:f.hosting,sources:{}};
 f.servePage();
 const avail=await f.method.available({setup:{name:'demo',private:true,webPage:true},tour});
 assert.equal(avail.available,true);
 assert.equal(avail.note,G16);
 const result=await f.controller.now(tour,{destination:'github',setup:{name:'demo',webPage:true}});
 assert.equal(result.state,'in-sync',JSON.stringify(result));
 assert.equal(result.webPage,'on');
 assert.equal(f.creations[0].visibility,'private');
 assert.deepEqual(f.visibilityChanges,[]);
 const saved=await records.readRecord(f.root);
 assert.equal(saved.places.github.private,true);
 assert.equal(saved.places.github.webPage,true);
 assert.ok(result.links.some(l=>l.kind==='web'&&l.address===f.pagesUrl));
});

test('turning the web page on later for a private tour with no web page, then off again, leaves the versions and repository address unchanged',async t=>{
 const f=await fixture(t);
 const tour={root:f.root,project:f.project,hosting:f.hosting,sources:{}};
 const first=await f.controller.now(tour,{destination:'github',setup:{name:'demo'}});
 assert.equal(first.webPage,'off');
 assert.equal(f.pageEnables.length,0);
 const head=first.commit;
 f.servePage();
 const on=await f.controller.setWebPage(true,{root:f.root});
 assert.equal(on.webPage,'on',JSON.stringify(on));
 assert.equal(await f.remoteHead('main'),head);
 assert.equal((await records.readRecord(f.root)).places.github.repository,'tour-author/demo');
 const off=await f.controller.setWebPage(false,{root:f.root});
 assert.equal(off.webPage,'off');
 assert.equal(f.pageDisables.length,1);
 assert.equal(await f.remoteHead('main'),head);
 const saved=await records.readRecord(f.root);
 assert.equal(saved.places.github.webPage,false);
 assert.equal(saved.places.github.repository,'tour-author/demo');
 assert.ok(off.links.every(l=>l.kind!=='web'));
});

test('over 1 GB: the option is not available with the size; publishing with the web page on is refused before anything is sent; publishing with it off works',async t=>{
 const bytes=1.4*PAGES_LIMIT;
 const f=await fixture(t,{estimate:async()=>({missing:[],bytes,overPagesLimit:true})});
 const tour={root:f.root,project:f.project,hosting:f.hosting,sources:{}};
 const avail=await f.method.available({setup:{name:'demo',webPage:true},tour});
 assert.equal(avail.available,false);
 assert.match(avail.reason,/1 GB/);
 assert.match(avail.reason,new RegExp(formatSize(bytes).replace('.','\\.')));
 const refused=await f.controller.now(tour,{destination:'github',setup:{name:'demo',webPage:true}});
 assert.equal(refused.state,'failed',JSON.stringify(refused));
 assert.deepEqual(f.creations,[]);
 assert.equal(f.pageEnables.length,0);
 await assert.rejects(f.remoteHead('main'));
 const off=await f.controller.now(tour,{destination:'github',setup:{name:'demo',webPage:false}});
 assert.equal(off.state,'in-sync',JSON.stringify(off));
 assert.equal(off.webPage,'off');
 assert.equal(f.creations.length,1);
 assert.equal(f.pageEnables.length,0);
});

test('a migrated gh-pages tour publishes to gh-pages and its web page keeps working',async t=>{
 const f=await fixture(t);
 const tour={root:f.root,project:f.project,hosting:f.hosting,sources:{}};
 // First publish on main without pages, then rewrite the record as a migrated Pages tour on gh-pages by republishing through today's mode... 
 // Seed a gh-pages history with today's publisher so the record migrates like a saved GitHub Pages site.
 await f.seedRemote(false);
 const service=f.controller;
 // Use the old publisher path to put a gh-pages site in the bare repo and a v1-like record.
 const dest=path.join(f.base,'legacy-site');
 await fs.mkdir(dest);
 const publisher=websites.publisher({git:{executable:'git'},cache:path.join(f.base,'legacy-cache'),dist:path.join(f.base,'Viewer'),client:f.client,run:async(exe,dir,args,options)=>{
  if(args[0]==='remote'&&args[1]==='get-url')return {code:0,output:f.url+'.git\n',error:''};
  return f.raw(dir,args.map(arg=>arg===f.url+'.git'?f.bare:arg),options);
 },estimate:async()=>({missing:[]})});
 const review=await publisher.prepare({root:f.root,project:f.project,hosting:f.hosting,sources:{},destination:dest,mode:'github',repository:'tour-author/demo',branch:'gh-pages',pushToGithub:true});
 const published=await publisher.publish(review.id);
 assert.ok(published.commit);
 await records.writePlace(f.root,'github',{
  siteId:review.siteId,repository:'tour-author/demo',branch:'gh-pages',private:false,webPage:true,webAddress:f.pagesUrl,
  last:{status:'published',commit:published.commit,revision:'',publishedAt:new Date().toISOString()}
 },{publishedFrom:f.root});
 f.setPages('allow');
 f.servePage();
 f.project.title='Migrated update';
 const next=await service.now(tour,{destination:'github',setup:{webPage:true}});
 assert.equal(next.state,'in-sync',JSON.stringify(next));
 assert.ok(f.pageEnables.some(e=>e.branch==='gh-pages'),JSON.stringify(f.pageEnables));
 assert.equal((await records.readRecord(f.root)).places.github.branch,'gh-pages');
 assert.equal(await f.remoteHead('gh-pages'),next.commit);
 assert.equal(next.webPage,'on');
});

test('GitHub Pages already serving another source, and a failed build, map to their problem codes',async t=>{
 const other=await fixture(t,{pages:'other-source'});
 const tour={root:other.root,project:other.project,hosting:other.hosting,sources:{}};
 const failed=await other.controller.now(tour,{destination:'github',setup:{name:'demo',private:false,webPage:true}});
 assert.equal(failed.state,'failed',JSON.stringify(failed));
 assert.equal(failed.problems[0].code,'file-in-the-way');
 assert.ok(failed.problems[0].technical||failed.problems[0].code);

 const f=await fixture(t,{pages:'build-failed'});
 const tour2={root:f.root,project:f.project,hosting:f.hosting,sources:{}};
 const result=await f.controller.now(tour2,{destination:'github',setup:{name:'demo',private:false,webPage:true}});
 assert.equal(result.state,'in-sync',JSON.stringify(result));
 assert.equal(result.webPage,'failed');
 assert.match(result.message||'',/build|failed/i);
 assert.equal((await records.readRecord(f.root)).places.github.webPage,true);
});

test('the web page stays behind, then catches up',async t=>{
 const f=await fixture(t);
 const tour={root:f.root,project:f.project,hosting:f.hosting,sources:{}};
 const behind=await f.controller.now(tour,{destination:'github',setup:{name:'demo',private:false,webPage:true}});
 assert.equal(behind.state,'in-sync',JSON.stringify(behind));
 assert.equal(behind.webPage,'behind');
 assert.ok(behind.links.some(l=>l.kind==='web'));
 assert.equal((await records.readRecord(f.root)).places.github.webPage,true);
 f.servePage();
 const again=await f.method.setWebPage(true,{place:(await records.readRecord(f.root)).places.github,root:f.root});
 assert.equal(again.webPage,'on',JSON.stringify(again));
});

test('Stop while waiting for the web page leaves GitHub\'s version in place',async t=>{
 const f=await fixture(t);
 const tour={root:f.root,project:f.project,hosting:f.hosting,sources:{}};
 let stopped=0;
 const result=await f.controller.now(tour,{destination:'github',setup:{name:'demo',private:false,webPage:true},progress:update=>{
  if(update.step==='waiting'){stopped++;assert.equal(f.controller.stop(),true);}
 }});
 assert.ok(stopped>0,'expected to be able to stop while waiting');
 assert.equal(result.state,'in-sync',JSON.stringify(result));
 assert.equal(result.webPage,'behind');
 const head=await f.remoteHead('main');
 assert.equal(result.commit,head);
 assert.equal((await records.readRecord(f.root)).places.github.webPage,true);
});

test('the refusal path is reached without an earlier error, and no string promises a private web page will be served',async t=>{
 const f=await fixture(t,{pages:'refuse'});
 const tour={root:f.root,project:f.project,hosting:f.hosting,sources:{}};
 const avail=await f.method.available({setup:{name:'demo',private:true,webPage:true},tour});
 assert.equal(avail.available,true);
 assert.equal(avail.note,G16);
 assert.doesNotMatch(avail.note||'',/will serve|always|guaranteed/i);
 const result=await f.controller.now(tour,{destination:'github',setup:{name:'demo',webPage:true}});
 assert.equal(result.state,'in-sync');
 assert.equal(result.webPage,'refused');
 assert.ok(result.message);
});

test('checkSetup and a publish with the web page off still do not call Pages',async t=>{
 const f=await fixture(t);
 const tour={root:f.root,project:f.project,hosting:f.hosting,sources:{}};
 const result=await f.controller.now(tour,{destination:'github',setup:{name:'demo'}});
 assert.equal(result.state,'in-sync');
 assert.equal(f.pageEnables.length,0);
 assert.equal(f.pagesCalls,0);
});

test('publishing over the confirmed remote tip keeps both histories and never forces the remote',async t=>{
 const f=await fixture(t);
 const tour={root:f.root,project:f.project,hosting:f.hosting,sources:{}};
 const setup={name:'demo',webPage:false};
 const first=await f.controller.now(tour,{destination:'github',setup});
 assert.equal(first.state,'in-sync',JSON.stringify(first));
 const saved=await records.readRecord(f.root),local=saved.places.github.destination;
 const fanout=async(where,title)=>{
  const head=(await f.raw(where,['rev-parse','main'])).output.trim();
  const marker=JSON.parse((await f.raw(where,['show',head+':config/site-publication.json'])).output);
  marker.title=title;marker.revision=crypto.randomUUID();
  await fs.writeFile(path.join(where,'config/site-publication.json'),JSON.stringify(marker));
  await f.raw(where,['add','config/site-publication.json']);
  await f.raw(where,['-c','user.name=Tester','-c','user.email=test@local.invalid','commit','-m',title]);
  return (await f.raw(where,['rev-parse','main'])).output.trim();
 };
 const writer=path.join(f.base,'Other computer'),reader=path.join(f.base,'Visitor');
 await f.raw(f.bare,['config','receive.denyNonFastForwards','true']);
 await f.raw(null,['clone','-b','main',f.bare,writer]);
 const localOnly=await fanout(local,'Local unpublished version');
 const other=await fanout(writer,'Other computer version');await f.raw(writer,['push','origin','main']);
 await f.raw(null,['clone','--no-local','--depth','1','-b','main',f.bare,reader]);
 const current={...tour,project:{...f.project,title:'Confirmed version'}};
 const rejected=await f.controller.now(current,{destination:'github',setup});
 assert.equal(rejected.state,'updated-elsewhere',JSON.stringify(rejected));
 assert.equal(rejected.remoteHead,other);
 assert.equal(await f.remoteHead(),other);
 assert.equal((await f.raw(local,['rev-parse','main'])).output.trim(),localOnly);
 const stale=await f.controller.now(current,{destination:'github',setup,confirm:['replace-newer'],remoteHead:first.commit});
 assert.equal(stale.state,'updated-elsewhere');
 const done=await f.controller.now(current,{destination:'github',setup,confirm:['replace-newer'],remoteHead:other});
 assert.equal(done.state,'in-sync',JSON.stringify(done));
 const parents=(await f.raw(f.bare,['show','-s','--format=%P','main'])).output.trim().split(' ');
 assert.deepEqual(parents,[other,localOnly]);
 await f.raw(reader,['pull','--ff-only']);
 assert.equal((await f.raw(reader,['rev-parse','HEAD'])).output.trim(),done.commit);
});

test('publishing keeps confirmed managed hand edits as a recoverable website version',async t=>{
 const f=await fixture(t);
 const tour={root:f.root,project:f.project,hosting:f.hosting,sources:{}};
 const setup={name:'demo',webPage:false};
 const first=await f.controller.now(tour,{destination:'github',setup});
 assert.equal(first.state,'in-sync',JSON.stringify(first));
 const local=(await records.readRecord(f.root)).places.github.destination;
 const target=path.join(local,'index.html'),original=await fs.readFile(target,'utf8');
 await fs.writeFile(target,'Locally edited website');
 const rejected=await f.controller.now(tour,{destination:'github',setup});
 assert.equal(rejected.problems?.[0]?.code,'folder-changed',JSON.stringify(rejected));
 assert.match(rejected.problems[0].values.files,/index\.html/);
 assert.equal(await fs.readFile(target,'utf8'),'Locally edited website');
 assert.equal(await f.remoteHead(),first.commit);
 const done=await f.controller.now(tour,{destination:'github',setup,confirm:['keep-hand-edits']});
 assert.equal(done.state,'in-sync',JSON.stringify(done));
 assert.equal((await f.raw(f.bare,['show','-s','--format=%s','main^'])).output.trim(),'Changes made outside Studio');
 assert.equal((await f.raw(f.bare,['show','main^:index.html'])).output.trim(),'Locally edited website');
 assert.equal((await f.raw(f.bare,['rev-parse','main^^'])).output.trim(),first.commit);
 assert.equal(await fs.readFile(target,'utf8'),original);
 assert.equal((await f.raw(local,['status','--porcelain'])).output.trim(),'');
 // Through the run controller, in the one shape every destination answers ({kept, versions}).
 const {versions}=await f.controller.listPublishedVersions({destination:'github',root:f.root});
 assert.equal(versions[1].title,'Changes made outside Studio');
 assert.deepEqual(versions[1].source,{kind:'outside-studio'});
});
