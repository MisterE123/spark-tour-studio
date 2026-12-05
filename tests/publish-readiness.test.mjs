// Issue #44: warnings before publishing (scene pictures and collision), and that they never stop a publish.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {blankProject,newScene} from '../shared/project.mjs';
import {sceneReadiness,publishedWithout,dataImageReadable,imageKind} from '../shared/publish-readiness.mjs';
import {scenePicture} from '../shared/viewpoints.mjs';
import {voxelScene} from './voxel-fixture.mjs';
import {radFixture} from './fixtures.mjs';

const require=createRequire(import.meta.url);
const {tourReadiness,publishedTour}=require('../desktop/publish-readiness.cjs');
const {collectTourFiles}=require('../desktop/tour-files.cjs');
const {exportTour}=require('../desktop/export.cjs');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAYAAAB/qH1jAAAAEklEQVR42mNk+M9QzwAEjDAGACCDAv8cI7IoAAAAAElFTkSuQmCC','base64');
const pngData='data:image/png;base64,'+png.toString('base64');
// What the editor stores after Refresh starting screenshot: a JPEG data address.
const jpegData='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
const scene=(id,edit=()=>{})=>{const s=newScene(id,id[0].toUpperCase()+id.slice(1),'main.rad');edit(s);return s;};
const tour=scenes=>{const p=blankProject();p.scenes=scenes;p.startScene=scenes[0].id;return p;};
const lines=(project,files={})=>sceneReadiness(project,{assetBaseUrl:'./',sceneUrls:{}},files).map(({sceneId,topic,reason,fallback})=>[sceneId,topic,reason,fallback].filter(Boolean).join(' '));

test('images are told apart from other bytes',()=>{
 assert.equal(imageKind(png),'png');assert.equal(imageKind(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')),'svg');
 assert.equal(imageKind(Buffer.from('not a picture')),'');assert.equal(imageKind(new Uint8Array()),'');
 assert.equal(dataImageReadable(pngData),true);assert.equal(dataImageReadable(jpegData),true);
 assert.equal(dataImageReadable('data:image/png;base64,bm90IGEgcGljdHVyZQ=='),false);assert.equal(dataImageReadable('data:text/plain,hello'),false);
});

test('scene pictures: valid, regenerated, old moved path, missing, unreadable and none at all',()=>{
 const project=tour([
  scene('valid',s=>{s.thumbnailMode='custom';s.thumbnail='media/valid.png';}),
  scene('regenerated',s=>{s.thumbnailMode='starting-view';s.viewpoints[0].thumbnail=jpegData;}),
  scene('moved',s=>{s.thumbnail='old/place/moved.png';s.viewpoints[0].thumbnail=pngData;}),
  scene('missing',s=>{s.thumbnailMode='custom';s.thumbnail='media/missing.png';}),
  scene('broken',s=>{s.thumbnailMode='starting-view';s.viewpoints[0].thumbnail='data:image/jpeg;base64,AAAA';}),
  scene('never',s=>{s.thumbnailMode='starting-view';}),
 ]);
 const files={'old/place/moved.png':'moved','media/missing.png':'missing'};
 assert.deepEqual(lines(project,files),['moved picture moved other','missing picture missing none','broken picture unreadable none','never picture none none']);
 // Published anyway: the cards get what can be shown, and the project is not changed.
 const published=publishedWithout(project,{},files);
 assert.deepEqual(published.scenes.map(scenePicture),['media/valid.png',jpegData,pngData,'','','']);
 assert.equal(project.scenes[2].thumbnail,'old/place/moved.png');
});

test('collision: valid, missing, unreadable and intentionally absent; Walk only matters where it is offered',()=>{
 const walk=s=>{s.modes=['jumps','explore'];};
 const project=tour([
  scene('valid',s=>{walk(s);s.collider='colliders/valid/scene.voxel.json';s.thumbnail=pngData;}),
  scene('missing',s=>{walk(s);s.collider='colliders/gone/scene.voxel.json';s.thumbnail=pngData;}),
  scene('unreadable',s=>{walk(s);s.collider='colliders/bad/scene.voxel.json';s.thumbnail=pngData;}),
  scene('none',s=>{walk(s);s.thumbnail=pngData;}),
  scene('aerial',s=>{s.modes=['jumps','fly'];s.thumbnail=pngData;}),
  scene('older',s=>{walk(s);s.collider='floor.glb';s.thumbnail=pngData;}),
 ]);
 const files={'colliders/gone/scene.voxel.json':'missing','colliders/bad/scene.voxel.json':'unreadable'};
 assert.deepEqual(lines(project,files),['missing collision missing','unreadable collision unreadable','none collision none','older collision old-kind']);
 const published=publishedWithout(project,{},files);
 assert.deepEqual(published.scenes.map(s=>s.collider),['colliders/valid/scene.voxel.json','','','','','']);
 assert.deepEqual(published.scenes.map(s=>s.modes.join('+')),['jumps+explore','jumps','jumps','jumps','jumps+fly','jumps']);
 assert.deepEqual(project.scenes[1].modes,['jumps','explore']);
});

test('the desktop reads the files Validate project reads, and a tour with warnings still exports',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'spark-readiness-')),projectRoot=path.join(root,'project');
 try{
  await fs.mkdir(path.join(projectRoot,'media'),{recursive:true});await fs.mkdir(path.join(projectRoot,'colliders','valid'),{recursive:true});await fs.mkdir(path.join(projectRoot,'colliders','bad'),{recursive:true});
  await fs.writeFile(path.join(projectRoot,'main.rad'),radFixture().rad);
  await fs.writeFile(path.join(projectRoot,'media','valid.png'),png);await fs.writeFile(path.join(projectRoot,'media','notes.png'),'not a picture');
  const {metadata,buffer}=voxelScene({size:[2,2,2]}).box(0,0,0,2,.2,2).octree();
  await fs.writeFile(path.join(projectRoot,'colliders','valid','scene.voxel.json'),JSON.stringify(metadata));await fs.writeFile(path.join(projectRoot,'colliders','valid','scene.voxel.bin'),Buffer.from(buffer));
  await fs.writeFile(path.join(projectRoot,'colliders','bad','scene.voxel.json'),'{"not":"collision"}');await fs.writeFile(path.join(projectRoot,'colliders','bad','scene.voxel.bin'),Buffer.alloc(16));
  const walk=s=>{s.modes=['jumps','explore'];};
  const project=tour([
   scene('valid',s=>{walk(s);s.thumbnailMode='custom';s.thumbnail='media/valid.png';s.collider='colliders/valid/scene.voxel.json';}),
   scene('moved',s=>{s.thumbnail='old place/moved.png';s.viewpoints[0].thumbnail=jpegData;}),
   scene('missing',s=>{walk(s);s.thumbnailMode='custom';s.thumbnail='media/missing.png';s.collider='colliders/gone/scene.voxel.json';}),
   scene('unreadable',s=>{walk(s);s.thumbnailMode='custom';s.thumbnail='media/notes.png';s.collider='colliders/bad/scene.voxel.json';}),
   scene('aerial',s=>{s.thumbnailMode='starting-view';s.viewpoints[0].thumbnail=jpegData;}),
  ]);
  const hosting={assetBaseUrl:'./',sceneUrls:{}},options={projectRoot,project,hosting,sources:{}};
  const {lines:found}=await tourReadiness(options);
  assert.deepEqual(found.map(({sceneId,topic,reason})=>[sceneId,topic,reason].join(' ')),['moved picture moved','missing picture missing','missing collision missing','unreadable picture unreadable','unreadable collision unreadable']);
  // Validate project's list names the same missing files; the published tour no longer needs them.
  const before=await collectTourFiles({...options,resolveHosting:true});
  assert.ok(before.missing.some(line=>line.startsWith('media/missing.png'))&&before.missing.some(line=>line.startsWith('colliders/gone/scene.voxel.json')));
  const {project:published}=await publishedTour(options);
  assert.deepEqual((await collectTourFiles({...options,project:published,resolveHosting:true})).missing,[]);
  const dist=path.join(root,'dist');await fs.mkdir(path.join(dist,'assets'),{recursive:true});await fs.mkdir(path.join(dist,'licenses'),{recursive:true});
  await fs.writeFile(path.join(dist,'index.html'),'<!doctype html><html><head><title>Tour</title></head><body></body></html>');
  const site=await exportTour({project:published,hosting,projectRoot,sources:{},destination:path.join(root,'site'),dist,launcher:path.join(root,'none.exe'),portable:true,websiteOnly:true});
  const config=JSON.parse(await fs.readFile(path.join(site,'config','tour.json'),'utf8'));
  assert.deepEqual(config.scenes.map(scenePicture),['media/valid.png',jpegData,'','',jpegData]);
  assert.deepEqual(config.scenes.map(s=>s.collider),['colliders/valid/scene.voxel.json','','','','']);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

// Issue #21: a scene's stereo preview for VR cards. A missing or unreadable one is warned about and left out;
// a scene without one is not a warning (its VR card shows the flat picture).
test('stereo previews: valid, missing, unreadable and none; warned about, never blocking, carried by the export',async()=>{
 const pure=tour([
  scene('valid',s=>{s.thumbnailMode='starting-view';s.viewpoints[0].thumbnail=pngData;s.stereoThumbnail='media/valid-pair.jpg';}),
  scene('missing',s=>{s.thumbnailMode='starting-view';s.viewpoints[0].thumbnail=pngData;s.stereoThumbnail='media/gone-pair.jpg';}),
  scene('unreadable',s=>{s.thumbnailMode='starting-view';s.viewpoints[0].thumbnail=pngData;s.stereoThumbnail='media/notes-pair.jpg';}),
  scene('none',s=>{s.thumbnailMode='starting-view';s.viewpoints[0].thumbnail=pngData;}),
 ]);
 const files={'media/gone-pair.jpg':'missing','media/notes-pair.jpg':'unreadable'};
 assert.deepEqual(lines(pure,files),['missing stereo missing','unreadable stereo unreadable']);
 assert.deepEqual(sceneReadiness(pure,{},files).map(line=>line.reference),['media/gone-pair.jpg','media/notes-pair.jpg']);
 const published=publishedWithout(pure,{},files);
 assert.deepEqual(published.scenes.map(s=>s.stereoThumbnail),['media/valid-pair.jpg',undefined,undefined,undefined]);
 assert.deepEqual(published.scenes.map(scenePicture),[pngData,pngData,pngData,pngData],'the flat pictures are untouched');
 assert.equal(pure.scenes[1].stereoThumbnail,'media/gone-pair.jpg','the project is not changed');

 const root=await fs.mkdtemp(path.join(os.tmpdir(),'spark-stereo-readiness-')),projectRoot=path.join(root,'project');
 try{
  await fs.mkdir(path.join(projectRoot,'media'),{recursive:true});
  await fs.writeFile(path.join(projectRoot,'main.rad'),radFixture().rad);
  await fs.writeFile(path.join(projectRoot,'media','valid-pair.jpg'),Buffer.from(jpegData.split(',')[1],'base64'));
  await fs.writeFile(path.join(projectRoot,'media','notes-pair.jpg'),'not a picture');
  const hosting={assetBaseUrl:'./',sceneUrls:{}},options={projectRoot,project:pure,hosting,sources:{}};
  const {lines:found}=await tourReadiness(options);
  assert.deepEqual(found.map(({sceneId,topic,reason})=>[sceneId,topic,reason].join(' ')),['missing stereo missing','unreadable stereo unreadable']);
  const {project:out}=await publishedTour(options);
  assert.deepEqual((await collectTourFiles({...options,project:out,resolveHosting:true})).missing,[]);
  const dist=path.join(root,'dist');await fs.mkdir(path.join(dist,'assets'),{recursive:true});await fs.mkdir(path.join(dist,'licenses'),{recursive:true});
  await fs.writeFile(path.join(dist,'index.html'),'<!doctype html><html><head><title>Tour</title></head><body></body></html>');
  for(const portable of [true,false]){
   const site=await exportTour({project:out,hosting,projectRoot,sources:{},destination:path.join(root,'site-'+portable),dist,launcher:path.join(root,'none.exe'),portable,websiteOnly:true});
   const config=JSON.parse(await fs.readFile(path.join(site,'config','tour.json'),'utf8'));
   const pair=config.scenes[0].stereoThumbnail;
   assert.ok(pair,'tour.json names the preview');
   assert.ok((await fs.stat(path.join(site,pair))).size>0,'the preview file travels with the export');
   assert.deepEqual(config.scenes.slice(1).map(s=>'stereoThumbnail' in s),[false,false,false]);
  }
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
