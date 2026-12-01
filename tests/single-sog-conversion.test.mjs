import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {unzipSync} from 'fflate';
import {applySceneImport} from '../shared/authoring.mjs';
import {blankProject,newScene} from '../shared/project.mjs';
import {plyFixture} from './fixtures.mjs';

const require=createRequire(import.meta.url);
const {convertPlyToSogs,conversionOptions}=require('../desktop/sogs-converter.cjs');
const {ImportQueue}=require('../desktop/import-queue.cjs');
const {sogFiles}=require('../desktop/sogs.cjs');
const tools=path.resolve(process.env.SPARK_SOGS_TOOLS||'sogs-tools');

test('streamed is the default PLY output and single-file options omit streaming controls',()=>{
 assert.equal(conversionOptions().format,'streamed');
 assert.deepEqual(conversionOptions({format:'single',compute:'cpu',maxSh:0,levels:5,chunkCount:128,chunkExtent:8}),{
  format:'single',compute:'cpu',maxSh:0,iterations:10
 });
 assert.throws(()=>conversionOptions({format:'unbundled'}),/Invalid SOG conversion settings/);
});

test('the bundled CPU converter queues standalone and streamed outputs and replaces the same scene in either direction',{
 skip:process.platform!=='win32'||!existsSync(path.join(tools,'convert.mjs')),timeout:120000
},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'queued single SOG '));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const source=path.join(root,'Original #100%20 東.ply'),bytes=plyFixture(256);
 await fs.writeFile(source,bytes);
 let complete;
 const finished=new Promise(resolve=>{complete=resolve;});
 const queue=new ImportQueue((input,progress,id)=>{
  const task=convertPlyToSogs({source,projectRoot:root,tools,...input.options,progress});
  return {cancel:task.cancel,promise:task.promise.then(reference=>newScene(id,input.name,reference))};
 },state=>{
  if(!state.activeId&&state.jobs.every(job=>['completed','failed'].includes(job.state)))complete(state);
 });
 const options={compute:'cpu',maxSh:0,iterations:1};
 queue.enqueue([
  {name:'Standalone',kind:'ply',options:{...options,format:'single'}},
  {name:'Streamed',kind:'ply',options:{...options,format:'streamed',method:'uniform',levels:3}}
 ]);
 const {jobs:[single,streamed]}=await finished;
 for(const job of [single,streamed])assert.equal(job.state,'completed',job.error);

 const standalone=path.join(root,single.result.source),streamedSource=path.join(root,streamed.result.source);
 assert.match(single.result.source,/^assets\/sogs\/[^/]+\/scene\.sog$/);
 assert.match(single.detail,/single-file SOG scene ready · CPU/);
 assert.match(streamed.detail,/streamable SOG scene ready · CPU uniform/);
 assert.deepEqual((await fs.readdir(path.dirname(standalone))).sort(),['conversion-report.json','conversion.log','scene.sog']);
 const report=JSON.parse(await fs.readFile(path.join(path.dirname(standalone),'conversion-report.json'),'utf8'));
 assert.equal(report.format,'single');
 assert.equal(report.effective.compute,'cpu');
 assert.deepEqual(report.levels,[{level:0,count:256,method:'original'}]);

 const copyRoot=path.join(root,'standalone');await fs.mkdir(copyRoot);
 const copy=path.join(copyRoot,'Scene #100%20 東.SOG');await fs.copyFile(standalone,copy);
 const archive=await sogFiles(copy,{archiveOnly:true});
 assert.equal(archive.count,256);
 assert.equal(archive.bytes,(await fs.stat(copy)).size);
 assert.equal(archive.files.length,1);
 const contents=unzipSync(await fs.readFile(copy));
 const metadata=JSON.parse(Buffer.from(contents['meta.json']).toString('utf8'));
 assert.equal(metadata.version,2);
 for(const key of ['means','scales','quats','sh0'])for(const file of metadata[key].files){
  const texture=Buffer.from(contents[file]);
  assert.equal(texture.toString('ascii',0,4),'RIFF');
  assert.equal(texture.toString('ascii',8,12),'WEBP');
 }
 await assert.rejects(sogFiles(streamedSource,{archiveOnly:true}),/single-file \.sog archive/);
 assert.equal((await sogFiles(streamedSource)).lodLevels,3);
 assert.deepEqual(await fs.readFile(source),bytes);
 assert.ok(!(await fs.readdir(root)).some(name=>name.startsWith('.sogs-conversion-')));

 const project=blankProject(),scene=newScene('stable','North',streamed.result.source);
 scene.hotspots=[{id:'story-link',kind:'page',target:'story',label:'Story',position:[1,2,3]}];
 project.scenes=[scene];project.startScene=scene.id;
 const before=structuredClone(project);
 assert.equal(applySceneImport(project,{...single,replaceSceneId:scene.id,expectedSource:scene.source}).status,'replaced');
 assert.deepEqual(project,{...before,scenes:[{...before.scenes[0],source:single.result.source}]});
 assert.equal(applySceneImport(project,{...streamed,replaceSceneId:scene.id,expectedSource:scene.source}).status,'replaced');
 assert.deepEqual(project,before);
});
