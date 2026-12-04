import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import hostingChecks from '../desktop/publish-scene-host.cjs';
import {blankProject,newScene} from '../shared/project.mjs';
import {radFixture} from './fixtures.mjs';

test('scene host probe uses delivery paths and checks RAD companion assets, not site media',async()=>{
 const projectRoot=await fs.mkdtemp(path.join(os.tmpdir(),'scene-host-check-'));
 const project=blankProject();
 project.scenes=[newScene('front','Front','scans/front.rad')];
 project.cover='media/photo.jpg';
 const dir=path.join(projectRoot,'scans'),{rad,chunk}=radFixture('detailed.radc');
 await fs.mkdir(dir);
 await fs.writeFile(path.join(dir,'front.rad'),rad);
 await fs.writeFile(path.join(dir,'detailed.radc'),chunk);
 const requests=[];
 const base={projectRoot,project,hosting:{assetBaseUrl:'https://storage.example.test/site/',sceneUrls:{}},probe:async url=>{requests.push(url);return !url.endsWith('.radc');}};
 const result=await hostingChecks.checkSceneFiles(base);
 assert.deepEqual(requests,['https://storage.example.test/site/scans/front.rad','https://storage.example.test/site/scans/detailed.radc']);
 assert.deepEqual(result,{found:['front.rad'],missing:['detailed.radc'],bytesSaved:rad.length});
 assert.deepEqual(await hostingChecks.checkSceneFiles({...base,hosting:{assetBaseUrl:'./',sceneUrls:{front:'https://files.example.test/override/front.rad'}},probe:async url=>url.startsWith('https://files.example.test/override/')}),{found:['front.rad','detailed.radc'],missing:[],bytesSaved:rad.length+chunk.length});
});

test('scene host probe rejects HTTP and embedded sign-in details before sending any request',async()=>{
 const project=blankProject();project.scenes=[newScene('front','Front','scans/front.rad')];
 for(const assetBaseUrl of ['http://example.test/','https://me:secret@example.test/']){
  await assert.rejects(hostingChecks.checkSceneFiles({projectRoot:os.tmpdir(),project,hosting:{assetBaseUrl,sceneUrls:{}},probe:async()=>assert.fail('No request allowed')}),/https|sign-in/);
 }
});
