import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
import {zipSync} from 'fflate';
import {addContentBubble,applyQueuedImport,copyBubbleContent,duplicateBubble,removeBubble,setBubbleType,usedContent} from '../shared/authoring.mjs';
import {bubbleType,bubbleTypeLabel} from '../shared/bubbles.mjs';
import {browserItems} from '../shared/editor-browser.mjs';
import {allReferences,assetUrl,blankProject,newScene,objectSogReference,ProjectSchema,validateProject} from '../shared/project.mjs';
import {plainTextDocument} from '../shared/rich-text.mjs';
import {MAX_SOG_FILE_BYTES} from '../shared/sog-metadata.mjs';
import {searchTour,tourDirectory} from '../shared/tour-directory.mjs';
import {sogLodFixture} from './sog-fixtures.mjs';

const require=createRequire(import.meta.url);
const {assetReference,localReference}=require('../desktop/asset-paths.cjs');
const {exportTour}=require('../desktop/export.cjs');
const {collectTourFiles}=require('../desktop/tour-files.cjs');
const {sogFiles}=require('../desktop/sogs.cjs');
const gitTools=require('../desktop/git.cjs');

const filename='Object #100%20 東.SOG';
const story='The object was found during the 1928 excavation.';
const localObject='imports/remote-1/asset.sog';
const remoteFirst='https://assets.example/one/object.sog?version=1#model';
const remoteSecond='https://assets.example/two/object.sog';

function standalone(level=0){
 const prefix=`${level}_0/`;
 return Buffer.from(zipSync(Object.fromEntries(Object.entries(sogLodFixture().files)
  .filter(([name])=>name.startsWith(prefix)).map(([name,bytes])=>[name.slice(prefix.length),bytes])),{mtime:new Date(2020,0,1)}));
}
function projectFixture(){
 const project=blankProject(),scene=newScene('gallery','Gallery','scenes/gallery.sog');
 project.scenes=[scene];project.startScene=scene.id;
 return {project,scene};
}
test('a queued PLY result attaches only to the inspector and source that requested it',()=>{
 const {project,scene}=projectFixture();
 const page=inspector(project,scene,'bust','first.sog');
 const bubble=scene.hotspots[0];
 const target={sceneId:scene.id,bubbleId:bubble.id,pageId:page.id,expectedSource:page.objectSog};
 const job={name:'Bust',state:'completed',objectTarget:target,result:{source:'assets/converted.sog'}};
 const oldStory=structuredClone(page.blocks);
 page.objectSog='chosen-after-queue.sog';
 assert.equal(applyQueuedImport(project,job).status,'discarded');
 assert.equal(page.objectSog,'chosen-after-queue.sog');
 page.objectSog=target.expectedSource;
 for(const field of ['sceneId','bubbleId','pageId']){
  assert.equal(applyQueuedImport(project,{...job,objectTarget:{...target,[field]:'gone'}}).status,'discarded');
 }
 setBubbleType(project,scene.id,bubble.id,'scene');
 assert.equal(applyQueuedImport(project,job).status,'discarded');
 setBubbleType(project,scene.id,bubble.id,'object');
 const restored=project.pages.find(entry=>entry.id===bubble.target);
 restored.objectSog=target.expectedSource;
 job.objectTarget={...target,pageId:restored.id};
 assert.equal(applyQueuedImport(project,job).status,'object');
 assert.equal(applyQueuedImport(project,job).status,'already');
 assert.equal(restored.objectSog,job.result.source);
 assert.deepEqual(restored.blocks,oldStory);
 assert.equal(project.scenes.length,1);
});
function inspector(project,scene,id,source){
 addContentBubble(project,scene.id,id,[0,1,0]);
 const bubble=scene.hotspots.at(-1),page=project.pages.find(page=>page.id===bubble.target);
 page.title=bubble.label=id;
 page.objectSog=source;
 page.blocks=[{type:'text',text:story,url:'',richText:plainTextDocument(story)}];
 return page;
}
async function fixture(t){
 const base=await fs.mkdtemp(path.join(os.tmpdir(),'studio-object-data-'));
 t.after(()=>fs.rm(base,{recursive:true,force:true}));
 const root=path.join(base,'project'),external=path.join(base,'original objects'),dist=path.join(base,'viewer');
 for(const dir of [path.join(root,'scenes'),external,path.join(dist,'assets'),path.join(dist,'licenses')])await fs.mkdir(dir,{recursive:true});
 await fs.writeFile(path.join(root,'scenes/gallery.sog'),standalone());
 await fs.writeFile(path.join(external,filename),standalone(1));
 await fs.writeFile(path.join(external,'unrelated.webp'),'Keep this out of the tour.');
 await fs.writeFile(path.join(dist,'index.html'),'<!doctype html><title>Tour</title>');
 return {base,root,external,dist,hosting:{assetBaseUrl:'./',sceneUrls:{}},...projectFixture()};
}
async function exported(output){
 return ProjectSchema.parse(JSON.parse(await fs.readFile(path.join(output,'config/tour.json'),'utf8')));
}

test('object inspector drafts and rich story survive schema round trips and duplication',()=>{
 const {project,scene}=projectFixture();
 addContentBubble(project,scene.id,'informational',[0,1,0]);
 const draft=inspector(project,scene,'untitled-object','');
 const reopened=ProjectSchema.parse(JSON.parse(JSON.stringify(project)));
 assert.equal(reopened.pages[0].objectSog,undefined);
 assert.equal(reopened.pages[1].objectSog,'');
 assert.deepEqual(reopened.pages[1].blocks,draft.blocks);
 assert.match(validateProject(project).join('\n'),/untitled-object.*standalone \.sog/);
 assert.deepEqual(browserItems(scene.hotspots,{type:'object',kind:bubble=>bubbleType(bubble,project)}).map(row=>row.item.id),['untitled-object']);
 assert.equal(bubbleTypeLabel(scene.hotspots[1],project),'Object inspector');
 assert.equal(bubbleTypeLabel(scene.hotspots[0],project),'Information');
 assert.equal(searchTour(tourDirectory(project),'1928 excavation','bubble')[0].bubbleKind,'object');

 for(const source of ['http://assets.example/object.sog','//assets.example/object.sog','https://user:pass@assets.example/object.sog','./object/meta.json','object/lod-meta.json','object.rad','./%2e%2e/outside.sog','%43%3A/object.sog','folder/%5Cobject.sog','https://assets.example/file%ZZ.sog']){
  draft.objectSog=source;
  assert.equal(objectSogReference(source),'',source);
  assert.match(validateProject(project).join('\n'),/standalone \.sog/,source);
 }
 draft.objectSog=remoteFirst;
 assert.deepEqual(validateProject(project),[]);
 const copy=duplicateBubble(project,scene.id,'untitled-object','copy');
 const copiedPage=project.pages.find(page=>page.id===copy.target);
 assert.notEqual(copiedPage.id,draft.id);
 assert.equal(copiedPage.objectSog,remoteFirst);
 assert.deepEqual(copiedPage.blocks,draft.blocks);
 copiedPage.objectSog=remoteSecond;
 assert.equal(draft.objectSog,remoteFirst);
 const hosted={assetBaseUrl:'https://cdn.example/scenes/',sceneUrls:{}};
 assert.deepEqual(allReferences(project,hosted),['https://cdn.example/scenes/scenes/gallery.sog',remoteFirst,remoteSecond]);
 assert.equal(assetUrl(objectSogReference('./objects/artifact.SOG?revision=2'),'https://tour.example/museum/'),'https://tour.example/museum/objects/artifact.SOG?revision=2');
});

test('changing or copying an inspector preserves rich content and linked legacy pages',()=>{
 const {project,scene}=projectFixture();
 const original=inspector(project,scene,'original',remoteFirst);
 delete original.objectSog;
 const legacy={id:'legacy',label:'Legacy bubble',position:[0,0,0],kind:'page',target:original.id};
 scene.hotspots.push(legacy);
 scene.viewpoints[0].extendedDescription={enabled:true,links:[],richText:{version:1,doc:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Read the original story',marks:[{type:'link',attrs:{href:`pages/${original.id}.html`}}]}]}]}}};
 const selected=setBubbleType(project,scene.id,'original','object');
 assert.equal(selected.id,'content-original-2');
 assert.equal(legacy.target,original.id);
 assert.equal(original.objectSog,undefined);
 assert.equal(selected.objectSog,'');
 assert.deepEqual(selected.blocks,original.blocks);
 selected.objectSog=remoteSecond;
 const alternate=inspector(project,scene,'alternate',remoteFirst);
 alternate.html='imports/story/custom.html';
 alternate.blocks[0].richText=plainTextDocument('A different story');
 const copied=copyBubbleContent(project,scene.id,'original',alternate.id);
 assert.equal(copied.id,selected.id);
 assert.equal(copied.objectSog,remoteSecond);
 assert.equal(copied.html,alternate.html);
 assert.deepEqual(copied.blocks,alternate.blocks);
 assert.notEqual(copied.blocks,alternate.blocks);
 assert.equal(setBubbleType(project,scene.id,'original','page').objectSog,undefined);
 assert.deepEqual(copied.blocks,alternate.blocks);
 assert.equal(copied.html,alternate.html);
 removeBubble(project,scene.id,'original');removeBubble(project,scene.id,'legacy');removeBubble(project,scene.id,'alternate');
 assert.deepEqual(usedContent(project).map(page=>page.id),[original.id]);
 assert.equal(project.pages.find(page=>page.id===original.id),original);
 assert.deepEqual(validateProject(project),[]);
});

test('scene and viewpoint bubble conversion keeps the canonical story for return to an inspector',()=>{
 const {project,scene}=projectFixture(),page=inspector(project,scene,'artifact',remoteFirst);
 const bubble=scene.hotspots[0];
 for(const type of ['scene','viewpoint']){
  setBubbleType(project,scene.id,bubble.id,type);
  assert.equal(bubble.kind,type);
  assert.equal(bubble.target,'');
  assert.deepEqual(usedContent(project),[]);
  const restored=setBubbleType(project,scene.id,bubble.id,'object');
  assert.equal(restored.id,page.id);
  assert.equal(restored.objectSog,remoteFirst);
  assert.deepEqual(restored.blocks,page.blocks);
 }
});

test('opaque HTML retains inactive bubble stories without publishing their object drafts',async t=>{
 const f=await fixture(t),{base,root,external,dist,project,scene,hosting}=f;
 const htmlPath='story/index.html',sourcePrefix='imports/dormant',dormantSource=`${sourcePrefix}/${assetReference(filename)}`;
 await fs.mkdir(path.join(root,'story'));
 await fs.writeFile(path.join(root,htmlPath),'<link rel="stylesheet" href="main.css"><a href="../pages/content-unfinished.html">Story</a>');
 await fs.writeFile(path.join(root,'story/main.css'),'body { color: navy }');
 addContentBubble(project,scene.id,'custom-html',[0,1,0]);
 project.pages[0].html=htmlPath;
 const unfinished=inspector(project,scene,'unfinished','');
 const missing=inspector(project,scene,'missing','objects/missing.sog');
 const dormant=inspector(project,scene,'saved-object',dormantSource);
 for(const id of ['unfinished','missing','saved-object']){
  setBubbleType(project,scene.id,id,'viewpoint');
  scene.hotspots.find(bubble=>bubble.id===id).target=scene.entry;
 }
 const live=inspector(project,scene,'live','scenes/gallery.sog');
 const original=structuredClone(project),sources={[sourcePrefix]:{dir:external,kind:'sogs'}};
 const options={project,projectRoot:root,hosting,sources,dist,websiteOnly:true};
 assert.deepEqual(validateProject(project),[]);
 assert.deepEqual(usedContent(project).map(page=>page.id),project.pages.map(page=>page.id));
 assert.deepEqual(allReferences(project,hosting),['scenes/gallery.sog',htmlPath,'scenes/gallery.sog']);
 const published=await collectTourFiles({...options,resolveHosting:true});
 assert.deepEqual(published.missing,[]);
 assert.deepEqual(published.files.map(file=>file.path).sort(),['scenes/gallery.sog',htmlPath,'story/main.css'].sort());
 const history=await collectTourFiles({...options,includeDormantObjects:true});
 assert.deepEqual(history.missing,[]);
 assert.ok(history.files.some(file=>file.path===`${sourcePrefix}/${filename}`));

 for(const portable of [false,true]){
  const destination=path.join(base,portable?'portable':'referenced');
  await exportTour({...options,portable,destination});
  const saved=await exported(destination);
  assert.equal(saved.pages.find(page=>page.id===live.id).objectSog,live.objectSog);
  for(const page of [unfinished,missing,dormant]){
   const storyPage=saved.pages.find(candidate=>candidate.id===page.id);
   assert.equal(storyPage.objectSog,undefined);
   assert.deepEqual(storyPage.blocks,page.blocks);
  }
  const opaque=await fs.readFile(path.join(destination,htmlPath),'utf8');
  assert.match(opaque,/pages\/content-unfinished\.html/);
  assert.match(await fs.readFile(path.join(destination,'pages',`${unfinished.id}.html`),'utf8'),/1928 excavation/);
  assert.equal(await fs.readFile(path.join(destination,'story/main.css'),'utf8'),'body { color: navy }');
 }
 assert.deepEqual(project,original);
 const reopened=ProjectSchema.parse(JSON.parse(JSON.stringify(project)));
 assert.equal(setBubbleType(reopened,scene.id,'saved-object','object').objectSog,dormantSource);
 assert.equal(setBubbleType(reopened,scene.id,'unfinished','object').objectSog,'');
 assert.match(validateProject(reopened).join('\n'),/unfinished.*standalone \.sog/);
 await assert.rejects(exportTour({...options,project:reopened,portable:true,destination:path.join(base,'bad-draft')}),/unfinished.*standalone \.sog/);
 setBubbleType(project,scene.id,'missing','object');
 assert.match((await collectTourFiles({...options,resolveHosting:true})).missing.join('\n'),/objects\/missing\.sog.*ENOENT/);
 await assert.rejects(exportTour({...options,portable:false,destination:path.join(base,'missing-live')}),/missing.*ENOENT/);
});

test('portable inspector objects remain usable offline and same-name local and remote files stay separate',async t=>{
 const f=await fixture(t),{base,root,dist,project,scene}=f;
 const localArchive=standalone(),remoteArchive=standalone(1),anotherArchive=standalone(2);
 const paths=new Map([[remoteFirst,remoteArchive],[remoteSecond,anotherArchive]]);
 const downloads=t.mock.method(globalThis,'fetch',async url=>{
  assert.ok(paths.has(url),`Unexpected download ${url}`);
  return new Response(paths.get(url));
 });
 inspector(project,scene,'first',remoteFirst);
 inspector(project,scene,'second',remoteSecond);
 inspector(project,scene,'local',localObject);
 await fs.mkdir(path.join(root,path.dirname(localObject)),{recursive:true});
 await fs.writeFile(path.join(root,localObject),localArchive);
 const original=structuredClone(project),portable=path.join(base,'portable');
 const options={project,projectRoot:root,hosting:f.hosting,sources:{},dist,websiteOnly:true};
 await exportTour({...options,portable:true,destination:portable});
 assert.equal(downloads.mock.callCount(),2);
 paths.clear();
 const saved=await exported(portable),savedPaths=saved.pages.map(page=>page.objectSog);
 assert.deepEqual(savedPaths,['imports/remote-2/asset.sog?version=1#model','imports/remote-3/asset.sog',localObject]);
 await fs.rename(root,path.join(base,'moved-original'));
 for(const [index,bytes] of [remoteArchive,anotherArchive,localArchive].entries()){
  const output=path.join(portable,localReference(savedPaths[index]).path);
  assert.deepEqual(await fs.readFile(output),bytes);
  assert.ok((await sogFiles(output,{archiveOnly:true})).count>0);
 }
 assert.deepEqual(saved.pages.map(page=>page.blocks),project.pages.map(page=>page.blocks));
 assert.match(await fs.readFile(path.join(portable,'pages/content-first.html'),'utf8'),/1928 excavation/);
 assert.deepEqual(project,original);
 await assert.rejects(fs.stat(path.join(portable,'EXPORT_INCOMPLETE.txt')),error=>error.code==='ENOENT');
});

test('referenced delivery bundles local inspector assets independently of the scene CDN',async t=>{
 const f=await fixture(t),{base,root,external,dist,project,scene}=f;
 const sourcePrefix='imports/selected-object',encoded=`${sourcePrefix}/${assetReference(filename)}`;
 const sources={[sourcePrefix]:{dir:external,kind:'sogs'}},hosting={assetBaseUrl:'https://scenes.example/cdn/',sceneUrls:{}};
 inspector(project,scene,'local',encoded).objectSog=' '+encoded+' ';
 inspector(project,scene,'online',remoteFirst);
 const downloads=t.mock.method(globalThis,'fetch',async()=>{throw Error('Unexpected download');});
 const destination=path.join(base,'referenced');
 await exportTour({project,projectRoot:root,hosting,sources,dist,websiteOnly:true,portable:false,omitSplats:true,destination});
 const saved=await exported(destination);
 assert.deepEqual(saved.pages.map(page=>page.objectSog),[encoded,remoteFirst]);
 assert.equal(downloads.mock.callCount(),0);
 const inventory=await collectTourFiles({projectRoot:destination,project:saved,hosting,resolveHosting:true,omitSplats:true});
 assert.deepEqual(inventory.missing,[]);
 assert.equal(inventory.remoteCount,2);
 assert.deepEqual(inventory.files.map(file=>file.path),[`${sourcePrefix}/${filename}`]);
 assert.deepEqual(await fs.readFile(path.join(destination,sourcePrefix,filename)),await fs.readFile(path.join(external,filename)));
});

test('invalid or missing inspector files fail inventory and portable export',async t=>{
 const f=await fixture(t),{base,root,dist,project,scene}=f;
 const source='objects/broken.sog',page=inspector(project,scene,'broken-object',source);
 await fs.mkdir(path.join(root,'objects'));
 const options={project,projectRoot:root,hosting:f.hosting,sources:{},dist,websiteOnly:true,portable:true};
 const missing=await collectTourFiles(options);
 assert.match(missing.missing.join('\n'),/objects\/broken\.sog.*ENOENT/);
 await fs.writeFile(path.join(root,source),'This is not a SOG archive.');
 const malformed=await collectTourFiles(options);
 assert.match(malformed.missing.join('\n'),/objects\/broken\.sog.*Invalid SOG archive/);
 assert.ok(!malformed.files.some(file=>file.path===source));
 await assert.rejects(exportTour({...options,destination:path.join(base,'bad-local')}),/Invalid SOG archive/);
 const badHeader=standalone(),textureHeader=badHeader.indexOf('means_l.webp')-30;
 assert.equal(badHeader.readUInt32LE(textureHeader),0x04034b50);
 badHeader.writeUInt32LE(0,textureHeader);
 await fs.writeFile(path.join(root,source),badHeader);
 await assert.rejects(sogFiles(path.join(root,source),{archiveOnly:true}),/Invalid SOG archive entry: means_l\.webp/);
 page.objectSog=remoteFirst;
 const fetcher=t.mock.method(globalThis,'fetch',async()=>new Response('<html>Wrong resource</html>'));
 await assert.rejects(exportTour({...options,destination:path.join(base,'bad-remote')}),/Invalid SOG archive/);
 assert.match(await fs.readFile(path.join(base,'bad-remote/EXPORT_INCOMPLETE.txt'),'utf8'),/Invalid SOG archive/);
 fetcher.mock.mockImplementation(async()=>new Response(null,{status:404}));
 await assert.rejects(exportTour({...options,destination:path.join(base,'missing-remote')}),/Download failed: 404/);
 let canceled=false;
 fetcher.mock.mockImplementation(async()=>new Response(new ReadableStream({cancel(){canceled=true;}}),{headers:{'content-length':String(MAX_SOG_FILE_BYTES+1)}}));
 const oversized=path.join(base,'oversized-remote');
 await assert.rejects(exportTour({...options,destination:oversized}),/2 GB file limit/);
 assert.equal(canceled,true);
 await assert.rejects(fs.stat(path.join(oversized,'imports')),error=>error.code==='ENOENT');
});

test('local inspector archives and story are included in a self-contained Git history clone',async t=>{
 const f=await fixture(t),{base,root,external,project,scene,hosting}=f;
 const sourcePrefix='imports/object',source=`${sourcePrefix}/${assetReference(filename)}`;
 const dormantPrefix='imports/other-object',dormantSource=`${dormantPrefix}/${assetReference(filename)}`;
 const sources={[sourcePrefix]:{dir:external,kind:'sogs'},[dormantPrefix]:{dir:external,kind:'sogs'}};
 inspector(project,scene,'Artifact',source);
 inspector(project,scene,'dormant',dormantSource);
 setBubbleType(project,scene.id,'dormant','viewpoint');
 scene.hotspots.at(-1).target=scene.entry;
 const git=await gitTools.findGit();assert.ok(git);
 const options={root,project,hosting,sources,git,author:{name:'Inspector fixture',email:'inspector@example.test'}};
 await gitTools.enableHistory(options);
 const saved=await gitTools.saveVersion({...options,message:'Object inspector fixture'});
 assert.ok(saved.id);
 assert.deepEqual(saved.sources,{});
 const clone=path.join(base,'clone');
 await gitTools.runGit(git.executable,null,['clone','--no-hardlinks',root,clone]);
 await fs.rename(external,path.join(base,'moved-originals'));
 const cloned=await exported(clone);
 assert.equal(cloned.pages[0].objectSog,source);
 assert.deepEqual(cloned.pages[0].blocks,project.pages[0].blocks);
 const inventory=await collectTourFiles({projectRoot:clone,project:cloned,hosting,sources:{}});
 assert.deepEqual(inventory.missing,[]);
 assert.deepEqual(inventory.files.map(file=>file.path).sort(),[`${sourcePrefix}/${filename}`,'scenes/gallery.sog']);
 assert.equal(setBubbleType(cloned,scene.id,'dormant','object').objectSog,dormantSource);
 assert.deepEqual(await fs.readFile(path.join(clone,dormantPrefix,filename)),await fs.readFile(path.join(clone,sourcePrefix,filename)));
});
