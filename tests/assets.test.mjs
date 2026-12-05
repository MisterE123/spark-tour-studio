import test from 'node:test';
import assert from 'node:assert/strict';
import {blankProject,newScene,allReferences,ProjectSchema,validateProject} from '../shared/project.mjs';
import {assetGroup,assetName,assetPlaces,defaultAssetName,listedNames,nameClash,removeReference,replaceReference,sceneFiles,setAssetName,PLAIN_BACKGROUND} from '../shared/assets.mjs';

// An invented harbour heritage walk (as the mockup's): one object in three bubbles, a logo that is also the
// browser icon, a sound in a scene and a view, pictures in every kind of picture field, rich text, blocks and a
// custom page. No real tour data.
const LENS='imports/3f2c/lighthouse-lens.sog';
const LOGO='media/0b6f7d1e-2c4a-4f7e-9d61-5a0c2e8b9f11.png';
const GULLS='imports/a1/gulls.mp3';
const para=content=>({type:'paragraph',content});
const image=src=>({type:'image',attrs:{src,alt:'',title:''}});
const text=(...blocks)=>({version:1,doc:{type:'doc',content:blocks}});
const words=(t,marks)=>({type:'text',text:t,...(marks?{marks}:{})});
const bubble=(id,label,target)=>({id,label,position:[0,1,0],kind:'page',target});

function harbour(){
 const p=blankProject();
 p.title='Harbour walk';
 p.branding={name:'Harbour Trust',logo:LOGO,favicon:LOGO,socialImage:'media/share.jpg'};
 p.cover='media/cover.jpg';
 p.scenes=[
  newScene('gate','Harbour Gate','imports/s1/harbour-gate.sog'),
  newScene('gallery','Lighthouse Gallery','assets/sogs/9a/lighthouse/meta.json'),
  newScene('ropewalk','Ropewalk Workshop','imports/s3/ropewalk.sog'),
 ];
 p.startScene='gate';
 const [gate,gallery,ropewalk]=p.scenes;
 gate.collider='colliders/c1/gate.voxel.json';
 gate.background={type:'panorama',source:'media/harbour-dawn.jpg',yawDegrees:0};
 gate.thumbnail='media/gate-picture.webp';gate.thumbnailMode='custom';
 gate.audio={source:GULLS,loop:true,volume:.5};
 gallery.background={type:'splat',source:'imports/b2/sky.sog',transform:{position:[0,0,0],rotation:[0,0,0],scale:1}};
 gallery.thumbnail='media/ignored.jpg';gallery.thumbnailMode='starting-view';
 ropewalk.viewpoints.push({id:'long',name:'The long walk',position:[0,1.7,0],rotation:[0,0,0],audio:{source:GULLS,loop:false,volume:1},
  extendedDescription:{enabled:true,links:[],richText:text(para([words('Rope is laid here.')]),image('media/hands.png'),para([words('Read the '),words('annual report',[{type:'link',attrs:{href:'imports/d1/annual-report.pdf'}}]),words(' or '),words('the gate story',[{type:'link',attrs:{href:'pages/gate-story.html'}}]),words(' or '),words('the trust',[{type:'link',attrs:{href:'https://example.org/trust'}}])]))}});
 p.pages=[
  {id:'lens-a',title:'The lens',html:'',blocks:[{type:'text',text:'Light from the sea.',url:''}],objectSog:LENS},
  {id:'lens-b',title:'Light from the sea',html:'',blocks:[],objectSog:LENS},
  {id:'lens-c',title:'The lens again',html:'',blocks:[],objectSog:LENS},
  {id:'menders',title:'The menders',html:'',blocks:[
   {type:'image',text:'Net menders at work',url:'media/menders.jpg'},
   {type:'link',text:'Prices in 1890',url:'imports/d1/prices.pdf'},
   {type:'embed',text:'Launch day',url:'imports/v1/launch-day.mp4'},
   {type:'image',text:'From the archive',url:'https://example.org/archive/harbour.jpg'},
   {type:'text',text:'',url:'',richText:text(para([words('Tide tables')]),image('media/tide.png'))},
  ]},
  {id:'customs',title:'Customs house',html:'imports/h1/customs/index.html',blocks:[{type:'image',text:'unused while the page is custom',url:'media/hidden.jpg'}]},
  {id:'gate-story',title:'Gate story',html:'',blocks:[{type:'text',text:'The gate.',url:''}]},
 ];
 gate.hotspots=[bubble('b-lens-a','The lens','lens-a'),bubble('b-menders','The menders','menders')];
 gallery.hotspots=[bubble('b-lens-b','Light from the sea','lens-b'),bubble('b-customs','Customs house','customs')];
 ropewalk.hotspots=[bubble('b-lens-c','The lens again','lens-c')];
 return ProjectSchema.parse(p);
}

const withoutSceneFiles=p=>{const copy=structuredClone(p);for(const s of copy.scenes){s.source='';s.collider='';}return copy;};
const counts=refs=>refs.reduce((m,ref)=>m.set(ref,(m.get(ref)||0)+1),new Map());
const placeCounts=entries=>new Map(entries.map(entry=>[entry.ref,entry.places.length]));

test('the fixture is a valid tour',()=>{
 assert.deepEqual(validateProject(harbour()),[]);
});

test('assetPlaces finds every place allReferences finds, and no more, without the scenes\' own files',()=>{
 const p=harbour(),hosting={};
 const entries=assetPlaces(p,hosting);
 assert.deepEqual(placeCounts(entries),counts(allReferences(withoutSceneFiles(p),hosting)));
 const scene=new Set(sceneFiles(p,hosting).map(f=>f.ref));
 assert.deepEqual(new Set(entries.map(e=>e.ref)),new Set(allReferences(p,hosting).filter(ref=>!scene.has(ref))));
 for(const ref of ['media/ignored.jpg','media/hidden.jpg','pages/gate-story.html','https://example.org/trust','imports/s1/harbour-gate.sog','colliders/c1/gate.voxel.json'])
  assert.ok(!entries.some(e=>e.ref===ref),ref);
 const keys=entries.flatMap(e=>e.places.map(place=>place.key));
 assert.equal(new Set(keys).size,keys.length,'place keys are unique');
});

test('places say where: an object in three bubbles, a logo used twice, groups by field and extension',()=>{
 const entries=assetPlaces(harbour());
 const at=ref=>entries.find(e=>e.ref===ref);
 const lens=at(LENS);
 assert.equal(lens.group,'objects');
 assert.deepEqual(lens.places.map(({key,sceneId,bubbleId,pageId,kind,field})=>({key,sceneId,bubbleId,pageId,kind,field})),[
  {key:'page:lens-a:object',sceneId:'gate',bubbleId:'b-lens-a',pageId:'lens-a',kind:'object',field:'objectSog'},
  {key:'page:lens-b:object',sceneId:'gallery',bubbleId:'b-lens-b',pageId:'lens-b',kind:'object',field:'objectSog'},
  {key:'page:lens-c:object',sceneId:'ropewalk',bubbleId:'b-lens-c',pageId:'lens-c',kind:'object',field:'objectSog'},
 ]);
 assert.deepEqual(at(LOGO).places.map(place=>place.key),['branding:logo','branding:favicon']);
 assert.equal(at(LOGO).group,'images');
 assert.deepEqual(at(GULLS).places.map(place=>place.key),['scene:gate:sound','view:ropewalk:long:sound']);
 assert.equal(at(GULLS).group,'sounds');
 const groups=Object.fromEntries(entries.map(e=>[e.ref,e.group]));
 assert.deepEqual(groups,{
  [LOGO]:'images','media/share.jpg':'images','media/cover.jpg':'images','media/harbour-dawn.jpg':'images','media/gate-picture.webp':'images',
  [GULLS]:'sounds','imports/b2/sky.sog':'bgsplats','media/hands.png':'images','imports/d1/annual-report.pdf':'docs',
  [LENS]:'objects','media/menders.jpg':'images','imports/d1/prices.pdf':'docs','imports/v1/launch-day.mp4':'videos',
  'https://example.org/archive/harbour.jpg':'images','media/tide.png':'images','imports/h1/customs/index.html':'docs',
 });
 assert.equal(at('https://example.org/archive/harbour.jpg').web,true);
 assert.equal(at(LENS).web,false);
 const hands=at('media/hands.png').places[0];
 assert.deepEqual({key:hands.key,kind:hands.kind,node:hands.node,viewpointId:hands.viewpointId},{key:'view:ropewalk:long:text:0',kind:'view-text',node:'image',viewpointId:'long'});
 assert.equal(at('imports/d1/annual-report.pdf').places[0].key,'view:ropewalk:long:text:1');
 assert.equal(at('media/tide.png').places[0].key,'page:menders:block:4:text:0');
 assert.equal(at('imports/v1/launch-day.mp4').places[0].blockType,'embed');
 assert.equal(assetGroup('x/clip.webm'),'videos');
 assert.equal(assetGroup('x/notes.txt'),'docs');
});

test('a hosting base moves a background splat the way allReferences does',()=>{
 const p=harbour(),hosting={assetBaseUrl:'https://cdn.example.org/tour/'};
 assert.deepEqual(placeCounts(assetPlaces(p,hosting)),counts(allReferences(withoutSceneFiles(p),hosting)));
 assert.ok(assetPlaces(p,hosting).some(e=>e.ref==='https://cdn.example.org/tour/imports/b2/sky.sog'&&e.group==='bgsplats'));
});

test('sceneFiles lists each scene\'s splat and collision, with the hosting override',()=>{
 const p=harbour();
 assert.deepEqual(sceneFiles(p,{sceneUrls:{ropewalk:'https://scenes.example.org/ropewalk.sog'}}),[
  {sceneId:'gate',ref:'imports/s1/harbour-gate.sog',field:'source',web:false},
  {sceneId:'gate',ref:'colliders/c1/gate.voxel.json',field:'collider',web:false},
  {sceneId:'gallery',ref:'assets/sogs/9a/lighthouse/meta.json',field:'source',web:false},
  {sceneId:'ropewalk',ref:'https://scenes.example.org/ropewalk.sog',field:'source',web:true},
 ]);
});

test('replaceReference points every place at the new file in one pass and moves the name',()=>{
 const p=harbour();
 setAssetName(p,LENS,'Lighthouse lens');
 assert.equal(replaceReference(p,{},LENS,'imports/77/lens-cleaned.sog'),3);
 const refs=allReferences(p,{});
 assert.ok(refs.includes('imports/77/lens-cleaned.sog'));
 assert.ok(!refs.includes(LENS));
 assert.deepEqual(p.pages.filter(page=>page.id.startsWith('lens')).map(page=>page.objectSog),Array(3).fill('imports/77/lens-cleaned.sog'));
 assert.deepEqual(p.assetNames,{'imports/77/lens-cleaned.sog':'Lighthouse lens'});
 assert.equal(assetName(p,LENS),'lighthouse-lens');

 assert.equal(replaceReference(p,{},LOGO,'media/new-logo.svg'),2);
 assert.deepEqual([p.branding.logo,p.branding.favicon],['media/new-logo.svg','media/new-logo.svg']);
 assert.equal(replaceReference(p,{},'media/hands.png','media/hands-2.png'),1);
 assert.equal(p.scenes[2].viewpoints[1].extendedDescription.richText.doc.content[1].attrs.src,'media/hands-2.png');
 assert.equal(replaceReference(p,{},'imports/d1/annual-report.pdf','imports/d2/report.pdf'),1);
 assert.equal(replaceReference(p,{},GULLS,'imports/a2/waves.ogg'),2);
 assert.deepEqual([p.scenes[0].audio,p.scenes[2].viewpoints[1].audio],[{source:'imports/a2/waves.ogg',loop:true,volume:.5},{source:'imports/a2/waves.ogg',loop:false,volume:1}]);
 assert.equal(replaceReference(p,{},'imports/b2/sky.sog','imports/b3/dusk.sog'),1);
 assert.equal(p.scenes[1].background.source,'imports/b3/dusk.sog');
 assert.equal(replaceReference(p,{},'media/menders.jpg','media/menders.jpg'),0,'the same file changes nothing');
 assert.equal(replaceReference(p,{},'media/nothing.png','media/other.png'),0);
 assert.deepEqual(validateProject(ProjectSchema.parse(p)),[]);
});

test('removeReference leaves each place in its documented state and the file listed as not used',()=>{
 const p=harbour();
 setAssetName(p,LENS,'Lighthouse lens');
 const removed=removeReference(p,LENS);
 assert.deepEqual(removed.map(place=>place.key),['page:lens-a:object','page:lens-b:object','page:lens-c:object']);
 assert.deepEqual(p.pages.slice(0,3).map(page=>[page.objectSog,page.blocks.length]),[['',1],['',0],['',0]],'bubbles keep their story, with no object');
 assert.equal(p.scenes.flatMap(s=>s.hotspots).length,5,'no bubble goes');
 assert.equal(p.assetNames[LENS],'Lighthouse lens','the name stays with the file');

 removeReference(p,LOGO);
 assert.deepEqual([p.branding.logo,p.branding.favicon,p.branding.socialImage],['','','media/share.jpg']);
 removeReference(p,'media/cover.jpg');assert.equal(p.cover,'');
 removeReference(p,'media/harbour-dawn.jpg');assert.deepEqual(p.scenes[0].background,PLAIN_BACKGROUND);
 removeReference(p,'imports/b2/sky.sog');assert.deepEqual(p.scenes[1].background,PLAIN_BACKGROUND);
 removeReference(p,'media/gate-picture.webp');assert.deepEqual([p.scenes[0].thumbnail,p.scenes[0].thumbnailMode],['','starting-view']);
 assert.deepEqual(removeReference(p,GULLS).map(place=>place.kind),['scene-sound','view-sound']);
 assert.equal(p.scenes[0].audio,undefined);assert.equal(p.scenes[2].viewpoints[1].audio,undefined);
 removeReference(p,'media/hands.png');removeReference(p,'imports/d1/annual-report.pdf');
 const doc=p.scenes[2].viewpoints[1].extendedDescription.richText.doc.content;
 assert.deepEqual(doc.map(node=>node.type),['paragraph','paragraph'],'the image leaves the text');
 const paragraph=doc[1].content;
 assert.deepEqual(doc.map(node=>node.content.map(n=>n.text).join('')),['Rope is laid here.','Read the annual report or the gate story or the trust'],'the text stays');
 assert.equal(paragraph.find(node=>node.text==='annual report').marks,undefined,'the link goes, its text stays');
 assert.equal(paragraph.find(node=>node.text==='the gate story').marks[0].attrs.href,'pages/gate-story.html','other links stay');
 removeReference(p,'media/menders.jpg');removeReference(p,'imports/d1/prices.pdf');removeReference(p,'imports/v1/launch-day.mp4');removeReference(p,'media/tide.png');
 const menders=p.pages.find(page=>page.id==='menders').blocks;
 assert.deepEqual(menders.slice(0,3).map(block=>[block.type,block.text,block.url]),[['image','Net menders at work',''],['link','Prices in 1890',''],['embed','Launch day','']]);
 assert.deepEqual(menders[4].richText.doc.content.map(node=>node.type),['paragraph']);
 removeReference(p,'imports/h1/customs/index.html');
 const customs=p.pages.find(page=>page.id==='customs');
 assert.deepEqual([customs.html,customs.blocks.length],['',1],'the bubble goes back to its blocks');
 const left=assetPlaces(p).map(e=>e.ref);
 for(const ref of [LENS,LOGO,GULLS,'media/hands.png','imports/h1/customs/index.html','imports/b2/sky.sog'])assert.ok(!left.includes(ref),ref);
 assert.ok(left.includes('media/hidden.jpg'),'blocks of a page that was custom are back in use');
 assert.deepEqual(removeReference(p,'media/nothing.png'),[]);
 assert.deepEqual(ProjectSchema.safeParse(p).success,true);
});

test('undo is a snapshot: removing and restoring a structured clone gives the same places back',()=>{
 const p=harbour(),before=structuredClone(p);
 removeReference(p,LENS);
 assert.deepEqual(assetPlaces(before),assetPlaces(harbour()));
});

test('names default to the file name, can be set, and clash only within a group',()=>{
 assert.equal(defaultAssetName(LENS),'lighthouse-lens');
 assert.equal(defaultAssetName(LOGO),'Picture');
 assert.equal(defaultAssetName('assets/sogs/9a/lighthouse/meta.json'),'lighthouse');
 assert.equal(defaultAssetName('imports/h1/customs/index.html'),'customs');
 assert.equal(defaultAssetName('https://example.org/archive/harbour%20at%20dawn.jpg?v=2'),'harbour at dawn');
 assert.equal(defaultAssetName('imports/d1/annual.report.pdf'),'annual.report');
 const p=harbour();
 assert.equal(assetName(p,LENS),'lighthouse-lens');
 assert.equal(setAssetName(p,LENS,'  Lighthouse lens  '),'Lighthouse lens');
 assert.deepEqual(p.assetNames,{[LENS]:'Lighthouse lens'});
 assert.equal(setAssetName(p,LOGO,'Trust logo'),'Trust logo');
 assert.equal(nameClash(p,'media/cover.jpg','trust LOGO'),LOGO,'case does not make a name different');
 assert.equal(nameClash(p,LOGO,'Trust logo'),'','its own name is not a clash');
 assert.equal(nameClash(p,'imports/d1/prices.pdf','Trust logo'),'','another group may use the name');
 assert.equal(nameClash(p,'media/cover.jpg','menders'),'media/menders.jpg','default names count');
 assert.equal(nameClash(p,'media/cover.jpg','Harbour at dawn'),'');
 assert.equal(setAssetName(p,LENS,''),'lighthouse-lens','an empty name goes back to the file name');
 assert.equal(setAssetName(p,LOGO,'Picture'),'Picture');
 assert.equal(p.assetNames,undefined,'the map goes when empty');
 assert.equal(setAssetName(p,LENS,'x'.repeat(300)).length,200);
 const items=[{ref:'media/a/gulls.mp3',group:'sounds'},{ref:'media/b/gulls.mp3',group:'sounds'},{ref:'media/c/gulls.wav',group:'sounds'},{ref:'media/gulls.png',group:'images'}];
 assert.deepEqual(items.map(item=>listedNames({},items).get(item.ref)),['gulls','gulls (2)','gulls (3)','gulls']);
 assert.deepEqual(items.map(item=>listedNames({assetNames:{'media/c/gulls.wav':'gulls'}},items).get(item.ref)),['gulls (2)','gulls (3)','gulls','gulls'],'a given name keeps its name');
 assert.equal(nameClash({},'media/gulls.png','gulls (2)',[...items,{ref:'media/x.png',group:'images'}]),'');
 assert.equal(nameClash({},'media/a/gulls.mp3','Gulls (2)',items),'media/b/gulls.mp3');
});

test('assetNames is optional in the tour file: old tours parse unchanged, empty maps go, names round-trip',()=>{
 const old=harbour();
 assert.equal('assetNames' in old,false);
 const again=ProjectSchema.parse(JSON.parse(JSON.stringify(old)));
 assert.deepEqual(again,old);
 assert.equal('assetNames' in ProjectSchema.parse({...structuredClone(old),assetNames:{}}),false);
 const named=ProjectSchema.parse({...structuredClone(old),assetNames:{[LENS]:'Lighthouse lens'}});
 assert.deepEqual(named.assetNames,{[LENS]:'Lighthouse lens'});
 assert.deepEqual(ProjectSchema.parse(JSON.parse(JSON.stringify(named))),named);
 assert.deepEqual(validateProject(named),[]);
 assert.equal(ProjectSchema.safeParse({...structuredClone(old),assetNames:{[LENS]:'x'.repeat(201)}}).success,false);
});

// Issue #21: a scene's stereo preview for VR cards is a picture place of its own, used, replaceable and removable.
test('a stereo preview is an image place: listed, counted as used, replaced and removed like the scene picture',()=>{
 const p=harbour();
 p.scenes[0].stereoThumbnail='media/gate-pair.jpg';
 p.scenes[1].stereoThumbnail='media/gate-pair.jpg';
 const entries=assetPlaces(p);
 assert.deepEqual(placeCounts(entries),counts(allReferences(withoutSceneFiles(p),{})));
 const pair=entries.find(e=>e.ref==='media/gate-pair.jpg');
 assert.equal(pair.group,'images');
 assert.deepEqual(pair.places.map(place=>[place.key,place.kind,place.field]),[['scene:gate:stereo','scene-stereo','stereoThumbnail'],['scene:gallery:stereo','scene-stereo','stereoThumbnail']]);
 const gate=entries.find(e=>e.ref==='media/gate-picture.webp');
 assert.deepEqual(gate.places.map(place=>place.key),['scene:gate:picture'],'the flat picture keeps its own place');
 assert.equal(replaceReference(p,{},'media/gate-pair.jpg','media/new-pair.jpg'),2);
 assert.deepEqual(p.scenes.map(s=>s.stereoThumbnail),['media/new-pair.jpg','media/new-pair.jpg',undefined]);
 assert.deepEqual(removeReference(p,'media/new-pair.jpg').map(place=>place.key),['scene:gate:stereo','scene:gallery:stereo']);
 assert.deepEqual(p.scenes.map(s=>'stereoThumbnail' in s),[false,false,false]);
 assert.equal(p.scenes[0].thumbnail,'media/gate-picture.webp','the flat picture stays');
 assert.equal(ProjectSchema.safeParse(p).success,true);
});
