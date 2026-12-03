import {PagedSplats} from '@sparkjsdev/spark';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import {createRequire} from 'node:module';import {radFixture} from './fixtures.mjs';import {blankProject,newScene} from '../shared/project.mjs';
const require=createRequire(import.meta.url);const {radMeta,exportTour}=require('../desktop/export.cjs');const {startServer}=require('../desktop/server.cjs');
test('Spark WASM reads RAD metadata; portable export collects remote companion chunks',async()=>{const root=await fs.mkdtemp(path.join(os.tmpdir(),'spark-rad-'));let server;try{const fixture=radFixture('part-0.radc');await fs.writeFile(path.join(root,'scene.rad'),fixture.rad);await fs.writeFile(path.join(root,'part-0.radc'),fixture.chunk);const parsed=await radMeta(path.join(root,'scene.rad'));const spark=new PagedSplats({fileBytes:new Uint8Array(fixture.rad)});try{const expected=(await spark.getRadMeta()).meta;assert.equal(parsed.count,expected.count);assert.equal(parsed.lodTree,expected.lodTree);assert.deepEqual(parsed.chunks,expected.chunks);}finally{spark.dispose();}assert.equal(parsed.count,1);assert.equal(parsed.chunks[0].filename,'part-0.radc');const running=await startServer({root});server=running.server;const p=blankProject();p.scenes=[newScene('one','One',running.url+'scene.rad')];p.startScene='one';const dist=path.join(root,'dist');await fs.mkdir(path.join(dist,'assets'),{recursive:true});await fs.mkdir(path.join(dist,'licenses'));await fs.writeFile(path.join(dist,'index.html'),'fixture');const launcher=path.join(root,'launcher.exe');await fs.writeFile(launcher,'fixture');const projectRoot=path.join(root,'project');await fs.mkdir(projectRoot);const out=path.join(root,'out');await exportTour({project:p,hosting:{assetBaseUrl:'./',sceneUrls:{}},projectRoot,sources:{},destination:out,dist,launcher,portable:true,omitSplats:false});const saved=JSON.parse(await fs.readFile(path.join(out,'config','tour.json'),'utf8'));assert.ok(!saved.scenes[0].source.startsWith('http'));const local=path.join(out,saved.scenes[0].source);assert.deepEqual(await fs.readFile(local),fixture.rad);assert.deepEqual(await fs.readFile(path.join(path.dirname(local),'part-0.radc')),fixture.chunk);}finally{if(server)await new Promise(r=>server.close(r));await fs.rm(root,{recursive:true,force:true});}});
test('repeat RAD publishing retains companion blobs and copies only the changed chunk',async t=>{
 const {publisher}=require('../desktop/site-publish.cjs');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'spark-rad-publish-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const projectRoot=path.join(root,'project'),dist=path.join(root,'dist'),destination=path.join(root,'site');
 await Promise.all([fs.mkdir(projectRoot),fs.mkdir(path.join(dist,'assets'),{recursive:true}),fs.mkdir(path.join(dist,'licenses'),{recursive:true}),fs.mkdir(destination)]);
 const fixture=radFixture('part-0.radc'),original=path.join(projectRoot,'part-0.radc');
 await Promise.all([fs.writeFile(path.join(projectRoot,'scene.rad'),fixture.rad),fs.writeFile(original,fixture.chunk),fs.writeFile(path.join(dist,'index.html'),'fixture')]);
 const project=blankProject();project.scenes=[newScene('one','One','scene.rad')];project.startScene='one';
 const results=[];
 const service=publisher({git:{executable:'git'},cache:path.join(root,'cache'),dist,client:{},estimate:async()=>({missing:[]}),exporter:async options=>{
  await exportTour(options);
  results.push([...options.publishTextures.retained.keys()].map(file=>path.basename(file)));
 }});
 const publish=async()=>{
  const prepared=await service.prepare({root:projectRoot,project,hosting:{assetBaseUrl:'./',sceneUrls:{}},sources:{},destination,mode:'local',incremental:true});
  return service.publish(prepared.id);
 };
 const first=await publish();
 assert.equal((await publish()).commit,first.commit);
 project.title='Text edit';
 const text=await publish();
 assert.notEqual(text.commit,first.commit);
 const before=await fs.stat(original);
 const replacement=Buffer.from(fixture.chunk);
 replacement[replacement.length-1]^=1;
 await fs.writeFile(original,replacement);await fs.utimes(original,before.atime,before.mtime);
 const changed=await publish();
 assert.notEqual(changed.commit,text.commit);
 assert.deepEqual(await fs.readFile(path.join(destination,'part-0.radc')),replacement);
 assert.deepEqual(results,[[],['part-0.radc'],['part-0.radc'],[]]);
});
