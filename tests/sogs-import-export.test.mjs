import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {execFileSync,spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {zipSync} from 'fflate';
import {blankProject,newScene,validateProject} from '../shared/project.mjs';
import {applySceneImport} from '../shared/authoring.mjs';
import {splatFormat} from '../shared/splat-format.mjs';
import {plyFixture} from './fixtures.mjs';
import {sogLodFixture} from './sog-fixtures.mjs';
const require=createRequire(import.meta.url),{sogFiles,textureNames}=require('../desktop/sogs.cjs'),{assetReference}=require('../desktop/asset-paths.cjs'),{exportTour}=require('../desktop/export.cjs'),{collectTourFiles}=require('../desktop/tour-files.cjs'),{convertPlyToSogs,conversionOptions}=require('../desktop/sogs-converter.cjs'),{ImportQueue}=require('../desktop/import-queue.cjs');

const textures=['means_l.webp','means_u.webp','scales.webp','quats.webp','sh0.webp'];
function single(count=8){return {version:2,count,means:{mins:[0,0,0],maxs:[1,1,1],files:textures.slice(0,2)},scales:{codebook:Array(256).fill(0),files:[textures[2]]},quats:{files:[textures[3]]},sh0:{codebook:Array(256).fill(0),files:[textures[4]]}};}
async function writeScene(root){const meta={version:1,lodLevels:2,counts:[8,4],count:12,filenames:['fine/meta.json','coarse/meta.json'],environment:'env/meta.json',tree:{bound:{min:[0,0,0],max:[1,1,1]},lods:{0:{file:0,offset:0,count:8},1:{file:1,offset:0,count:4}}}};await fs.mkdir(root,{recursive:true});await fs.writeFile(path.join(root,'lod-meta.json'),JSON.stringify(meta));for(const [folder,count] of [['fine',8],['coarse',4],['env',2]]){await fs.mkdir(path.join(root,folder));await fs.writeFile(path.join(root,folder,'meta.json'),JSON.stringify(single(count)));for(const file of textures)await fs.writeFile(path.join(root,folder,file),Buffer.from('RIFF\0\0\0\0WEBPtestfixture'));}return meta;}
async function viewer(root){await fs.mkdir(path.join(root,'assets'),{recursive:true});await fs.mkdir(path.join(root,'licenses'));await fs.writeFile(path.join(root,'assets/viewer.js'),'export {};');await fs.writeFile(path.join(root,'index.html'),'<!doctype html><title>Tour</title><script type="module" src="./assets/viewer.js"></script>');}
function project(source){const p=blankProject();p.scenes=[newScene('north','North Graveyard',source)];p.startScene='north';return p;}

async function loadRendererModule(filename){
 const {outputFiles:[runtime]}=await build({entryPoints:[fileURLToPath(new URL(`../src/rendering/radix/sog/${filename}`,import.meta.url))],bundle:true,write:false,format:'esm',platform:'node'});
 return import('data:text/javascript;base64,'+Buffer.from(runtime.contents).toString('base64'));
}

test('SOG codebooks must validate before replacing an existing source or exporting', async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sogs replacement '));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const files=Object.fromEntries(Object.entries(sogLodFixture().files).filter(([name])=>name.startsWith('0_0/')).map(([name,data])=>[name.slice(4),data]));
 const meta=JSON.parse(Buffer.from(files['meta.json']).toString('utf8'));
 const valid=zipSync(files),invalid=structuredClone(meta);
 invalid.scales.codebook.pop();
 const broken=zipSync({...files,'meta.json':Buffer.from(JSON.stringify(invalid))});
 const {openSogInput}=await loadRendererModule('sog.ts');
 assert.equal((await openSogInput(valid)).source.meta.count,meta.count);
 await assert.rejects(openSogInput(broken),/codebooks/);
 await fs.writeFile(path.join(root,'valid.sog'),valid);
 await fs.writeFile(path.join(root,'broken.sog'),broken);
 const p=project('valid.sog'),before=structuredClone(p);
 const job=await new Promise(resolve=>{
  const queue=new ImportQueue(input=>({cancel(){},promise:sogFiles(path.join(root,input.source)).then(()=>({source:input.source}))}),state=>{
   const [current]=state.jobs;
   if(current?.state==='failed'||current?.state==='completed')resolve(current);
  });
  queue.enqueue([{kind:'sogs',source:'broken.sog',name:'Replacement',replaceSceneId:'north',expectedSource:'valid.sog'}]);
 });
 assert.equal(job.state,'failed');
 assert.match(job.error,/codebooks/);
 assert.equal(applySceneImport(p,job).status,'ignored');
 assert.deepEqual(p,before);
 const working=path.join(root,'working'),dist=path.join(root,'viewer');
 await fs.mkdir(working);
 await viewer(dist);
 const config={projectRoot:working,dist,websiteOnly:true,portable:true,hosting:{assetBaseUrl:'./',sceneUrls:{}},sources:{'imports/scan':{dir:root,kind:'sogs'}}};
 const failure=path.join(root,'bad');
 await assert.rejects(exportTour({...config,project:project('imports/scan/broken.sog'),destination:failure}),/codebooks/);
 assert.ok(existsSync(path.join(failure,'EXPORT_INCOMPLETE.txt')));
 const control=path.join(root,'good');
 await exportTour({...config,project:project('imports/scan/valid.sog'),destination:control});
 assert.equal((await sogFiles(path.join(control,'imports/scan/valid.sog'))).count,meta.count);
 assert.deepEqual(await fs.readFile(path.join(root,'valid.sog')),Buffer.from(valid));
 assert.deepEqual(await fs.readFile(path.join(root,'broken.sog')),Buffer.from(broken));
});

test('both export modes recognize percent-encoded hosted SOG entry names', async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sogs encoded '));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const scene=path.join(root,'source'),working=path.join(root,'working'),dist=path.join(root,'viewer');
 await writeScene(scene);
 await fs.mkdir(working);
 await viewer(dist);
 const archive=Object.fromEntries(await Promise.all(['meta.json',...textures].map(async name=>[name,await fs.readFile(path.join(scene,'fine',name))])));
 await fs.writeFile(path.join(scene,'scan.sog'),zipSync(archive));
 const server=http.createServer(async(req,res)=>{
  try{res.end(await fs.readFile(path.join(scene,decodeURIComponent(new URL(req.url,'http://local').pathname).slice(1))));}
  catch{res.writeHead(404).end();}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const config={projectRoot:working,dist,websiteOnly:true,hosting:{assetBaseUrl:'./',sceneUrls:{}},sources:{}};
 for(const [index,reference,expected] of [[1,'scan%2Esog','asset.sog'],[2,'fine/%6deta.json','meta.json'],[3,'%6cod-meta.json','lod-meta.json']]){
  const url=`http://127.0.0.1:${server.address().port}/${reference}?version=2#scan`;
  const portable=path.join(root,'portable-'+index),referenced=path.join(root,'referenced-'+index);
  await exportTour({...config,project:project(url),destination:portable,portable:true});
  const name='imports/remote-1/'+expected;
  assert.equal(JSON.parse(await fs.readFile(path.join(portable,'config/tour.json'),'utf8')).scenes[0].source,name+'?version=2#scan');
  assert.equal((await sogFiles(path.join(portable,name))).count,8);
  await exportTour({...config,project:project(url),destination:referenced,portable:false});
  assert.equal(JSON.parse(await fs.readFile(path.join(referenced,'config/tour.json'),'utf8')).scenes[0].source,url);
  assert.equal(existsSync(path.join(referenced,'imports')),false);
 }
});

test('streamed SOG ranges enforce chunk dependencies and one detail level per file', async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sogs lod ranges '));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const meta=await writeScene(root),file=path.join(root,'lod-meta.json');
 assert.equal((await sogFiles(file)).files.length,19);
 meta.tree.lods[1].file=0;
 await fs.writeFile(file,JSON.stringify(meta));
 await assert.rejects(sogFiles(file),/assigned to several levels/);
 meta.tree.lods[1].file=1;
 meta.tree.lods[1].offset=1;
 await fs.writeFile(file,JSON.stringify(meta));
 await assert.rejects(sogFiles(file),/range exceeds its chunk/);
});

test('desktop and renderer retain sparse LoD levels in indexed objects and legacy arrays', async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sogs sparse levels '));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const meta=await writeScene(root),file=path.join(root,'lod-meta.json');
 const {parseLod,availableLevel}=await loadRendererModule('lod.ts');
 const fine=meta.tree.lods[0],coarse=meta.tree.lods[1];
 meta.lodLevels=3;
 meta.counts=[8,0,4];
 for(const lods of [{0:fine,2:coarse},[fine,,coarse],[fine,null,coarse]]){
  meta.tree.lods=lods;
  const json=JSON.stringify(meta);
  await fs.writeFile(file,json);
  const parsed=parseLod(JSON.parse(json),'https://fixture.invalid/lod-meta.json');
  assert.deepEqual([...parsed.file],[0,-1,1]);
  assert.equal(availableLevel(parsed,0,1),2);
  assert.equal((await sogFiles(file)).files.length,19);
 }
});

test('format detection retains RAD while accepting exactly the supported SOG entry names',()=>{assert.equal(splatFormat('https://cdn.example/scans/lod-meta.json?v=2#x'),'sog-lod');assert.equal(splatFormat('imports/%23100%25/meta.json'),'sog');assert.equal(splatFormat('Scene%20%23100%25.sog'),'sog');assert.equal(splatFormat('old.rad'),'rad');assert.equal(splatFormat('config/tour.json'),undefined);assert.equal(splatFormat('scene.sogs'),undefined);assert.equal(splatFormat('scene.zip'),undefined);for(const source of ['scene.sog','scene/meta.json','scene/lod-meta.json','retained.rad'])assert.deepEqual(validateProject(project(source)),[]);});
test('all SOG LOD chunks, nested textures and the environment enter history and portable export',async()=>{const root=await fs.mkdtemp(path.join(os.tmpdir(),'sogs graph '));try{const original=path.join(root,'source #100%20 東'),working=path.join(root,'project'),dist=path.join(root,'viewer'),output=path.join(root,'portable');await writeScene(original);await fs.mkdir(working);await viewer(dist);const p=project('imports/scan/lod-meta.json'),sources={'imports/scan':{dir:original,kind:'sogs'}},hosting={assetBaseUrl:'./',sceneUrls:{}};const graph=await sogFiles(path.join(original,'lod-meta.json'));assert.equal(graph.files.length,19);assert.equal(graph.lodLevels,2);const inventory=await collectTourFiles({projectRoot:working,project:p,hosting,sources});assert.deepEqual(inventory.missing,[]);assert.equal(inventory.files.length,19);await exportTour({project:p,hosting,projectRoot:working,sources,destination:output,dist,portable:true,websiteOnly:true});const exported=JSON.parse(await fs.readFile(path.join(output,'config/tour.json'),'utf8'));assert.equal(exported.scenes[0].source,p.scenes[0].source);await fs.rename(original,original+' moved');assert.equal((await sogFiles(path.join(output,exported.scenes[0].source))).files.length,19);assert.equal(existsSync(path.join(output,'EXPORT_INCOMPLETE.txt')),false);assert.match(await fs.readFile(path.join(output,'README.txt'),'utf8'),/SOGS root \(lod-meta\.json or meta\.json\).*WebP textures/);assert.deepEqual(await fs.readFile(path.join(output,'imports/scan/env/sh0.webp')),Buffer.from('RIFF\0\0\0\0WEBPtestfixture'));}finally{await fs.rm(root,{recursive:true,force:true});}});
test('remote SOG portable export retains required entry filenames; referenced export retains the CDN',async()=>{const root=await fs.mkdtemp(path.join(os.tmpdir(),'sogs remote '));let server;try{const scene=path.join(root,'scene'),working=path.join(root,'project'),dist=path.join(root,'viewer');await writeScene(scene);await fs.mkdir(working);await viewer(dist);server=http.createServer(async(req,res)=>{try{const rel=decodeURIComponent(new URL(req.url,'http://local/').pathname).slice(1);res.end(await fs.readFile(path.join(scene,rel)));}catch{res.writeHead(404).end();}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const url=`http://127.0.0.1:${server.address().port}/lod-meta.json`,p=project(url),hosting={assetBaseUrl:'./',sceneUrls:{}};const output=path.join(root,'portable');await exportTour({project:p,hosting,projectRoot:working,sources:{},destination:output,dist,portable:true,websiteOnly:true});const exported=JSON.parse(await fs.readFile(path.join(output,'config/tour.json'),'utf8'));assert.equal(exported.scenes[0].source,'imports/remote-1/lod-meta.json');assert.equal((await sogFiles(path.join(output,exported.scenes[0].source))).files.length,19);const referenced=path.join(root,'referenced');await exportTour({project:p,hosting,projectRoot:working,sources:{},destination:referenced,dist,portable:false,websiteOnly:true});assert.equal(JSON.parse(await fs.readFile(path.join(referenced,'config/tour.json'),'utf8')).scenes[0].source,url);assert.equal(existsSync(path.join(referenced,'imports')),false);await new Promise(resolve=>server.close(resolve));server=undefined;assert.equal((await sogFiles(path.join(output,exported.scenes[0].source))).files.length,19);}finally{server?.close();await fs.rm(root,{recursive:true,force:true});}});
test('missing, escaped, private and malformed SOG graph resources fail validation',async()=>{const root=await fs.mkdtemp(path.join(os.tmpdir(),'sogs invalid '));try{const meta=await writeScene(root),file=path.join(root,'lod-meta.json');await fs.unlink(path.join(root,'coarse/sh0.webp'));await assert.rejects(sogFiles(file),/ENOENT/);await fs.writeFile(path.join(root,'coarse/sh0.webp'),'restored');meta.filenames[0]='../outside/meta.json';await fs.writeFile(file,JSON.stringify(meta));await assert.rejects(sogFiles(file),/escapes/);meta.filenames[0]='.sources.json';await fs.writeFile(file,JSON.stringify(meta));await assert.rejects(sogFiles(file),/private/);meta.filenames[0]='fine/meta.json';meta.tree.lods[0].count=100;await fs.writeFile(file,JSON.stringify(meta));await assert.rejects(sogFiles(file),/range exceeds/);meta.tree.lods[0].count=8;meta.version=2;await fs.writeFile(file,JSON.stringify(meta));await assert.rejects(sogFiles(file),/manifest/);}finally{await fs.rm(root,{recursive:true,force:true});}});
test('SOG archive import checks metadata and each embedded texture without extracting the archive',async()=>{const root=await fs.mkdtemp(path.join(os.tmpdir(),'sog archive '));try{const archive={'meta.json':Buffer.from(JSON.stringify(single())),...Object.fromEntries(textures.map(name=>[name,Buffer.from('RIFF\0\0\0\0WEBPtestfixture')]))},source=path.join(root,'Photo #100%20 東.sog');await fs.writeFile(source,zipSync(archive));assert.equal((await sogFiles(source)).count,8);delete archive['sh0.webp'];await fs.writeFile(source,zipSync(archive));await assert.rejects(sogFiles(source),/Missing SOG texture/);}finally{await fs.rm(root,{recursive:true,force:true});}});
test('PLY options map legacy labels but validate all explicit SOG conversion tuning',()=>{assert.equal(conversionOptions({method:'quality'}).method,'adaptive');assert.equal(conversionOptions({method:'quick'}).method,'uniform');for(const value of [{method:'other'},{levels:1},{chunkCount:0},{chunkExtent:0},{maxSh:4},{iterations:0}])assert.throws(()=>conversionOptions(value),/Invalid/);});
test('older SOG v2 without explicit harmonic bands keeps the supported centroid-width inference path',()=>{const meta={...single(),shN:{count:64,codebook:Array(256).fill(0),files:['shN_centroids.webp','shN_labels.webp']}};assert.equal(textureNames(meta).files.length,7);for(const bands of [0,4,-1,1.5])assert.throws(()=>textureNames({...meta,shN:{...meta.shN,bands}}),/harmonic degree/);for(const bands of [1,2,3])assert.equal(textureNames({...meta,shN:{...meta.shN,bands}}).files.length,7);});
test('actual CPU PLY conversion commits only a complete SOG source and preserves original authoring through cancellation',{skip:process.platform!=='win32'||!existsSync(path.resolve('sogs-tools/convert.mjs'))},async()=>{const root=await fs.mkdtemp(path.join(os.tmpdir(),'sogs conversion '));try{const input=path.join(root,'source #100%20 東.ply'),bytes=plyFixture(128),p=project('old.rad');p.scenes[0].hotspots=[{id:'info',label:'History',position:[1,2,3],kind:'page',target:'history'}];p.pages=[{id:'history',title:'History',html:'',blocks:[]}];const original=structuredClone(p);await fs.writeFile(input,bytes);const reference=await convertPlyToSogs({source:input,projectRoot:root,tools:path.resolve('sogs-tools'),compute:'cpu',method:'adaptive',maxSh:0,levels:3,iterations:1}).promise;assert.match(reference,/^assets\/sogs\/[^/]+\/lod-meta\.json$/);assert.equal((await sogFiles(path.join(root,reference))).lodLevels,3);assert.deepEqual(await fs.readFile(input),bytes);assert.deepEqual(p,original);
 const extracted=path.join(root,'finest.ply'),config=path.join(root,'extract.json'),guard=path.join(root,'offline.cjs');
 await fs.writeFile(config,JSON.stringify({mode:'extract',source:path.join(root,reference),output:extracted}));
 await fs.writeFile(guard,"const fail=()=>{throw Error('Unexpected external networking')};global.fetch=fail;for(const name of ['http','https']){const module=require(name);module.request=fail;module.get=fail;}require('net').Socket.prototype.connect=fail;");
 const child=spawn(path.resolve('sogs-tools/node.exe'),['--require',guard,path.resolve('sogs-tools/convert.mjs'),config],{windowsHide:true,env:{...process.env,PATH:path.join(process.env.SystemRoot||'C:/Windows','System32')}});let log='';for(const stream of [child.stdout,child.stderr])stream.on('data',data=>log+=data);assert.equal(await new Promise((resolve,reject)=>{child.once('close',resolve);child.once('error',reject);}),0,log);
 const readPoints=buffer=>{const end=buffer.indexOf(Buffer.from('end_header\n'))+11,header=buffer.subarray(0,end).toString(),fields=[...header.matchAll(/^property (?:float|uint) (\S+)$/gm)].map(m=>m[1]),count=Number(header.match(/element vertex (\d+)/)[1]);return Array.from({length:count},(_,i)=>['x','y','z'].map(name=>buffer.readFloatLE(end+(i*fields.length+fields.indexOf(name))*4)));};
 const originalPoints=readPoints(bytes),decodedPoints=readPoints(await fs.readFile(extracted));assert.equal(decodedPoints.length,originalPoints.length);for(const point of originalPoints)assert.ok(Math.min(...decodedPoints.map(other=>Math.hypot(...point.map((n,i)=>n-other[i]))))<.0001,'SOG conversion changed the signed coordinate frame');
 const job={state:'completed',replaceSceneId:'north',expectedSource:'old.rad',result:{source:reference}};assert.equal(applySceneImport(p,job).status,'replaced');original.scenes[0].source=reference;assert.deepEqual(p,original);const cancelled=convertPlyToSogs({source:input,projectRoot:root,tools:path.resolve('sogs-tools')});cancelled.cancel();await assert.rejects(cancelled.promise,/cancelled/);assert.deepEqual(await fs.readFile(input),bytes);assert.ok(!(await fs.readdir(root)).some(name=>name.startsWith('.sogs-conversion-')));}finally{await fs.rm(root,{recursive:true,force:true});}});
async function stagingAlias(root) {
 if (process.platform!=='win32')return root;
 const canonical=await fs.realpath(root);
 // Ask Windows for the short spelling if enabled on this volume. Otherwise
 // use a junction so an aliased stage is still covered on every Windows run.
 const short=execFileSync('cmd.exe',['/d','/c','for %I in ("%STUDIO_TEST_ROOT%") do @echo %~sI'],{
  windowsVerbatimArguments:true,encoding:'utf8',env:{...process.env,STUDIO_TEST_ROOT:root}
 }).trim();
 if(short.toLowerCase()!==canonical.toLowerCase()){
  assert.equal(await fs.realpath(short),canonical);
  return short;
 }
 const target=path.join(canonical,'actual');
 await fs.mkdir(target);
 const alias=path.join(canonical,'alias');
 await fs.symlink(target,alias,'junction');
 return alias;
}
test('private publishing export may retain one verified SOG texture through an aliased stage without writing it', async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sogs retained '));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const working=path.join(root,'working'),scan=path.join(working,'scan'),dist=path.join(root,'viewer'),destination=path.join(await stagingAlias(root),'stage');
 await writeScene(scan);
 await viewer(dist);
 const retained=new Map(),selected='scan/fine/means_l.webp',seen=[];
 const opts={projectRoot:working,project:project('scan/lod-meta.json'),dist,websiteOnly:true,portable:false,hosting:{assetBaseUrl:'./',sceneUrls:{}},sources:{}};
 await exportTour({...opts,destination,publishTextures:{retained,async retain(from,to){
  const name=path.relative(await fs.realpath(destination),to).replaceAll('\\','/');seen.push(name);
  if(name===selected)return (await fs.stat(from)).size;
 }}});
 const target=await fs.realpath(destination),file=path.join(target,...selected.split('/'));
 assert.equal(seen.length,15);
 assert.equal(retained.size,1);
 assert.equal(existsSync(file),false);
 const result=await collectTourFiles({...opts,projectRoot:target,resolveHosting:true,virtualTextures:retained});
 assert.deepEqual(result.missing,[]);
 assert.equal(result.files.find(entry=>entry.path===selected).bytes,retained.get(file));
 assert.ok((await collectTourFiles({...opts,projectRoot:target})).missing.length);
 const normal=path.join(root,'normal');
 await exportTour({...opts,destination:normal});
 assert.deepEqual(await fs.readFile(path.join(normal,...selected.split('/'))),await fs.readFile(path.join(working,...selected.split('/'))));
});
test('incremental local publishing retains textures across repeats, then publishes a same-length replacement',async t=>{
 const {publisher}=require('../desktop/site-publish.cjs');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sogs incremental '));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const working=path.join(root,'working'),scan=path.join(working,'scan'),dist=path.join(root,'viewer'),destination=path.join(root,'site'),cache=path.join(await stagingAlias(root),'cache');
 await writeScene(scan);
 await viewer(dist);
 await fs.mkdir(destination);
 const p=project('scan/lod-meta.json'),sizes=[];
 const pub=publisher({git:{executable:'git'},cache,dist,client:{},estimate:async()=>({missing:[]}),exporter:async options=>{
  await exportTour(options);
  sizes.push(options.publishTextures.retained.size);
 }});
 const perform=async()=>{
  const review=await pub.prepare({root:working,project:p,hosting:{assetBaseUrl:'./',sceneUrls:{}},sources:{},destination,mode:'local',incremental:true});
  return pub.publish(review.id);
 };
 const first=await perform(),repeat=await perform();
 assert.equal(first.commit,repeat.commit);
 p.title='Text only change';
 const text=await perform();
 assert.notEqual(text.commit,repeat.commit);
 const marker=()=>fs.readFile(path.join(destination,'config/site-publication.json'));
 const previousMarker=await marker();
 const original=path.join(scan,'fine','means_l.webp'),file=path.join(destination,'scan','fine','means_l.webp');
 const before=await fs.stat(original),bytes=await fs.readFile(original);
 bytes[bytes.length-1]^=1;
 await fs.writeFile(original,bytes);
 await fs.utimes(original,before.atime,before.mtime);
 const replaced=await perform();
 assert.notEqual(replaced.commit,text.commit);
 assert.deepEqual(await fs.readFile(file),bytes);
 const updatedMarker=await marker(),previous=JSON.parse(previousMarker),updated=JSON.parse(updatedMarker);
 assert.equal(updated.source.fingerprint,previous.source.fingerprint,'the size-based source fingerprint stays unchanged');
 assert.notEqual(updated.revision,previous.revision,'different published bytes require a different revision');
 assert.equal(updated.siteId,previous.siteId);
 const record=await require('../desktop/publish-record.cjs').readRecord(working);
 assert.equal(record.places.local.last.revision,updated.revision);
 const {readSiteVersion}=require('../desktop/site-version.cjs');
 const hosted=body=>readSiteVersion('https://tour-author.github.io/test/',updated,{
  account:'tour-author',transport:async()=>({status:200,body:[body]}),
 });
 assert.equal((await hosted(previousMarker)).reason,'other-version');
 assert.equal((await hosted(updatedMarker)).shows,true);
 assert.deepEqual(sizes,[0,15,15,14]);
 const unchanged=await perform();
 assert.equal(unchanged.commit,replaced.commit);
 assert.deepEqual(await marker(),updatedMarker);
 assert.deepEqual(sizes,[0,15,15,14,15]);
});
