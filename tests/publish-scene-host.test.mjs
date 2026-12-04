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
 // A scene is found only with all of its files; a scene that is not found saves nothing.
 assert.deepEqual(result,{found:['front.rad'],missing:['detailed.radc'],bytesSaved:0,scenes:{found:0,total:1},groups:[{key:'scene:front',address:'https://storage.example.test/site/scans/front.rad',found:false}]});
 assert.deepEqual(await hostingChecks.checkSceneFiles({...base,hosting:{assetBaseUrl:'./',sceneUrls:{front:'https://files.example.test/override/front.rad'}},probe:async url=>url.startsWith('https://files.example.test/override/')}),{found:['front.rad','detailed.radc'],missing:[],bytesSaved:rad.length+chunk.length,scenes:{found:1,total:1},groups:[{key:'scene:front',address:'https://files.example.test/override/front.rad',found:true}]});
});

test('scene host probe rejects HTTP and embedded sign-in details before sending any request',async()=>{
 const project=blankProject();project.scenes=[newScene('front','Front','scans/front.rad')];
 for(const assetBaseUrl of ['http://example.test/','https://me:secret@example.test/']){
  await assert.rejects(hostingChecks.checkSceneFiles({projectRoot:os.tmpdir(),project,hosting:{assetBaseUrl,sceneUrls:{}},probe:async()=>assert.fail('No request allowed')}),/https|sign-in/);
 }
});

test('published hosting: a scene found where it is hosted keeps the address; one not found, or never checked, goes back to its own files',async()=>{
 const project=blankProject();
 project.scenes=[newScene('a','A','imports/a/a.sog'),newScene('b','B','imports/b/b.sog'),newScene('c','C','imports/c/c.sog'),newScene('web','Web','https://elsewhere.example.test/w.sog')];
 const base='https://files.example.test/tour/';
 const all=new Set(['scene:a '+base+'imports/a/a.sog','scene:b '+base+'imports/b/b.sog','scene:c '+base+'imports/c/c.sog']);
 // Everything found: the hosting is used as it is.
 const hosting={assetBaseUrl:base,sceneUrls:{}};
 let out=await hostingChecks.publishedHosting({project,hosting,found:(key,address)=>all.has(key+' '+address)});
 assert.equal(out.hosting,hosting);
 assert.deepEqual(out.sceneFiles,{total:3,fromAddress:3,notFound:0,hostedFiles:4});
 // B not found: the tour's own files for the one address, A and C keep it one by one.
 out=await hostingChecks.publishedHosting({project,hosting,found:(key,address)=>all.has(key+' '+address)&&key!=='scene:b'});
 assert.deepEqual(out.hosting,{assetBaseUrl:'./',sceneUrls:{a:base+'imports/a/a.sog',c:base+'imports/c/c.sog'}});
 assert.deepEqual(out.sceneFiles,{total:3,fromAddress:2,notFound:1,hostedFiles:3});
 // Never checked: every local scene is published with the tour; a scene added by its address stays at its address.
 out=await hostingChecks.publishedHosting({project,hosting});
 assert.deepEqual(out.hosting,{assetBaseUrl:'./',sceneUrls:{}});
 assert.deepEqual(out.sceneFiles,{total:3,fromAddress:0,notFound:3,hostedFiles:1});
 // A scene with its own address that was not found gets its own path; one that was found keeps its address.
 const own={assetBaseUrl:'./',sceneUrls:{a:'https://one.example.test/a.sog',b:'https://one.example.test/b.sog'}};
 out=await hostingChecks.publishedHosting({project,hosting:own,found:key=>key==='scene:a'});
 assert.deepEqual(out.hosting,{assetBaseUrl:'./',sceneUrls:{a:'https://one.example.test/a.sog',b:'imports/b/b.sog'}});
 assert.deepEqual(out.sceneFiles,{total:2,fromAddress:1,notFound:1,hostedFiles:2});
 // A background follows the one address and has none of its own; collision files go together.
 project.scenes[0].background={type:'splat',source:'imports/a/sky.sog'};project.scenes[0].collider='imports/a/a.voxel.json';
 const both={assetBaseUrl:base,collisionBaseUrl:'https://physics.example.test/',sceneUrls:{}};
 out=await hostingChecks.publishedHosting({project,hosting:both,found:key=>key.startsWith('scene:')});
 assert.deepEqual(out.hosting,{assetBaseUrl:'./',sceneUrls:{a:base+'imports/a/a.sog',b:base+'imports/b/b.sog',c:base+'imports/c/c.sog'}});
 out=await hostingChecks.publishedHosting({project,hosting:both,found:()=>true});
 assert.equal(out.hosting,both);
});

test('a check is remembered in the private record by scene and address, and forgotten when that address no longer has it',async()=>{
 const projectRoot=await fs.mkdtemp(path.join(os.tmpdir(),'scene-host-record-'));
 const project=blankProject();project.scenes=[newScene('a','A','imports/a/a.sog'),newScene('b','B','imports/b/b.sog')];
 const hosting={assetBaseUrl:'https://files.example.test/tour/',sceneUrls:{}};
 await hostingChecks.rememberChecks(projectRoot,project,[{key:'scene:a',address:'https://files.example.test/tour/imports/a/a.sog',found:true},{key:'scene:b',address:'https://files.example.test/tour/imports/b/b.sog',found:false}]);
 let out=await hostingChecks.forPublishing({root:projectRoot,project,hosting});
 assert.deepEqual(out.sceneFiles,{total:2,fromAddress:1,notFound:1,hostedFiles:1});
 // Another address is unchecked until it is checked; the first address's result is kept.
 out=await hostingChecks.forPublishing({root:projectRoot,project,hosting:{assetBaseUrl:'https://other.example.test/',sceneUrls:{}}});
 assert.equal(out.sceneFiles.fromAddress,0);
 await hostingChecks.rememberChecks(projectRoot,project,[{key:'scene:a',address:'https://files.example.test/tour/imports/a/a.sog',found:false}]);
 out=await hostingChecks.forPublishing({root:projectRoot,project,hosting});
 assert.equal(out.sceneFiles.fromAddress,0);
 await fs.rm(projectRoot,{recursive:true,force:true});
});
