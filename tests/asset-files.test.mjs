// The asset manager's desktop side (specs/assets/plan.md T2): sizes, missing, where, the not-used list, and the
// Recycle Bin rules, on temporary project folders with invented files. shell.trashItem is a stand-in that moves the
// file into a "bin" folder, or fails, so no test needs Electron. Runs on Windows too: temporary folders go through
// fs.realpath (a short 8.3 name such as RUNNER~1 in TEMP would otherwise differ from the real path), folder links
// are junctions, and a file link that Windows refuses to create skips only that part.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {blankProject,newScene} from '../shared/project.mjs';

const require=createRequire(import.meta.url);
const files=require('../desktop/asset-files.cjs');
const win=process.platform==='win32';

async function temp(name){return fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),name)));}
async function put(root,name,bytes){const file=path.join(root,...name.split('/'));await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,Buffer.alloc(bytes,1));return file;}
const exists=file=>fs.lstat(file).then(()=>true,()=>false);

// An invented harbour walk: one scene (a converted SOG folder), a cover, a linked sound, a linked object whose folder
// has gone, a sound on the web, and files Studio made that nothing uses any more.
async function fixture(){
 const root=await temp('studio-assets-'),outside=await temp('studio-linked-'),gone=path.join(outside,'moved-away');
 await put(root,'assets/converted/s1/meta.json',10);await put(root,'assets/converted/s1/means.webp',90);
 await put(root,'media/cover.png',5);await put(outside,'song.mp3',7);
 await put(root,'media/unused.png',11);await put(root,'assets/sogs/old1/lens.sog',13);
 await put(root,'colliders/c9/scene.voxel.json',3);await put(root,'colliders/c9/scene.voxel.bin',4);
 await put(root,'notes/readme.txt',2);await put(root,'conversion-logs/run.log',2);await put(root,'autosave.json',2);await put(root,'config/tour.json',2);
 await put(root,'imports/h1/old.mp3',6);
 const shelf=await temp('studio-shelf-');await put(shelf,'pic.png',8);
 const sources={'imports/a1':{dir:outside,kind:'audio'},'imports/o1':{dir:gone,kind:'sogs'},'imports/l2':{dir:shelf,kind:'image',file:'pic.png'}};
 const project=blankProject();const scene=newScene('gate','Harbour Gate','assets/converted/s1/meta.json');
 scene.audio={source:'imports/a1/song.mp3',loop:true,volume:1};scene.viewpoints[0].audio={source:'https://sounds.example/gulls.mp3',loop:true,volume:1};
 scene.hotspots=[{id:'b1',label:'The lens',position:[0,1,0],kind:'page',target:'lens'}];
 project.scenes=[scene];project.startScene='gate';project.cover='media/cover.png';
 project.pages=[{id:'lens',title:'Lens',html:'',objectSog:'imports/o1/lens.sog',blocks:[]}];
 return {root,outside,shelf,sources,project,hosting:{assetBaseUrl:'./',sceneUrls:{}}};
}
function bin(root){const moved=[];return {moved,trashItem:async file=>{const to=path.join(root,'..',path.basename(root)+'-bin-'+moved.length);await fs.rename(file,to);moved.push(file);}};}

test('facts: a streamed SOG folder (lod-meta.json) gives its detail levels and its largest file',async()=>{
 const root=await temp('studio-lod-'),project=blankProject();
 await fs.mkdir(path.join(root,'assets','sogs','x'),{recursive:true});
 await fs.writeFile(path.join(root,'assets','sogs','x','lod-meta.json'),JSON.stringify({lodLevels:5,filenames:['0_0/meta.json']}));
 await put(root,'assets/sogs/x/0_0/means.webp',400);await put(root,'assets/sogs/x/0_1/means.webp',150);
 project.scenes=[newScene('hall','Hall','assets/sogs/x/lod-meta.json')];project.startScene='hall';
 const fact=(await files.assetFacts({projectRoot:root,project,hosting:{assetBaseUrl:'./',sceneUrls:{}},sources:{},cache:files.createSizeCache()})).refs['assets/sogs/x/lod-meta.json'];
 assert.equal(fact.levels,5);assert.equal(fact.largest,400);assert.ok(fact.bytes>550);
});

test('facts: sizes (a SOG folder summed), missing, linked and web, without reading any file',async()=>{
 const {root,outside,sources,project,hosting}=await fixture(),cache=files.createSizeCache();
 const facts=await files.assetFacts({projectRoot:root,project,hosting,sources,cache});
 assert.deepEqual(facts.refs['assets/converted/s1/meta.json'],{bytes:100,missing:false,where:'project',folder:path.join(root,'assets','converted','s1'),largest:90});
 assert.deepEqual(facts.refs['media/cover.png'],{bytes:5,missing:false,where:'project',folder:path.join(root,'media'),largest:5});
 assert.deepEqual(facts.refs['imports/a1/song.mp3'],{bytes:7,missing:false,where:'linked',folder:outside,largest:7});
 assert.equal(facts.refs['imports/o1/lens.sog'].missing,true);assert.equal(facts.refs['imports/o1/lens.sog'].where,'linked');
 assert.deepEqual(facts.refs['https://sounds.example/gulls.mp3'],{bytes:null,missing:false,where:'web'});
 // Asked-for references the tour does not use yet (just added) get facts too.
 const more=await files.assetFacts({projectRoot:root,project,hosting,sources,cache,refs:['media/unused.png']});
 assert.equal(more.refs['media/unused.png'].bytes,11);
 assert.ok(cache.dirs.has(path.join(root,'assets','converted','s1')),'the folder sum is cached');
});

test('the not-used list: what Studio made and nothing uses; never hand-made files or Studio\'s own',async()=>{
 const {root,shelf,sources,project,hosting}=await fixture();
 const {notUsed}=await files.assetFacts({projectRoot:root,project,hosting,sources,cache:files.createSizeCache()});
 const byUnit=Object.fromEntries(notUsed.map(item=>[item.unit,item]));
 assert.deepEqual(Object.keys(byUnit).sort(),['assets/sogs/old1','colliders/c9','imports/h1','imports/l2','media/unused.png']);
 assert.equal(byUnit['media/unused.png'].ref,'media/unused.png');assert.equal(byUnit['media/unused.png'].bytes,11);
 assert.equal(byUnit['assets/sogs/old1'].ref,'assets/sogs/old1/lens.sog');assert.equal(byUnit['assets/sogs/old1'].bytes,13);
 assert.equal(byUnit['colliders/c9'].ref,'colliders/c9/scene.voxel.json');assert.equal(byUnit['colliders/c9'].bytes,7);
 assert.deepEqual(byUnit['imports/l2'],{ref:'imports/l2/pic.png',unit:'imports/l2',bytes:8,missing:false,where:'linked',folder:shelf,kind:'image'});
 for(const item of notUsed)assert.ok(!/notes|conversion-logs|autosave|config|cover|converted/.test(item.unit),item.unit);
});

test('a reference anywhere in the tour keeps its file off the not-used list (a dormant page, rich text)',async()=>{
 const {root,sources,project,hosting}=await fixture();
 project.pages.push({id:'draft',title:'Draft',html:'',blocks:[{type:'text',text:'',url:'',richText:{version:1,doc:{type:'doc',content:[{type:'image',attrs:{src:'media/unused.png'}}]}}}]});
 const {notUsed}=await files.assetFacts({projectRoot:root,project,hosting,sources});
 assert.ok(!notUsed.some(item=>item.unit==='media/unused.png'));
});

test('trash: the Recycle Bin gets not-used files and folders, with their bytes',async()=>{
 const {root,sources,project,hosting}=await fixture(),{moved,trashItem}=bin(root);
 const result=await files.trashFiles({projectRoot:root,sources,refs:['media/unused.png','assets/sogs/old1/lens.sog','colliders/c9/scene.voxel.json','colliders/c9/scene.voxel.bin'],projects:[{project,hosting}],trashItem});
 assert.deepEqual(result.failed,[]);assert.equal(result.bytes,11+13+7);
 assert.deepEqual(moved.sort(),[path.join(root,'assets','sogs','old1'),path.join(root,'colliders','c9'),path.join(root,'media','unused.png')].sort());
 assert.equal(await exists(path.join(root,'media','unused.png')),false);assert.equal(await exists(path.join(root,'media','cover.png')),true);
});

test('trash: kept refs (Undo can bring them back) survive',async()=>{
 const {root,sources,project,hosting}=await fixture(),{moved,trashItem}=bin(root);
 const result=await files.trashFiles({projectRoot:root,sources,refs:['media/unused.png','assets/sogs/old1/lens.sog'],keep:['media/unused.png','assets/sogs/old1/lens.sog?v=2'],projects:[{project,hosting}],trashItem});
 assert.deepEqual(result.kept.sort(),['assets/sogs/old1/lens.sog','media/unused.png']);assert.deepEqual(result.deleted,[]);assert.deepEqual(moved,[]);
 assert.equal(await exists(path.join(root,'media','unused.png')),true);
});

test('trash: when the Recycle Bin fails, nothing is deleted and the sentence says so',async()=>{
 const {root,sources,project,hosting}=await fixture();
 const failing=async()=>{throw Error('The Recycle Bin is not available on this drive.');};
 const result=await files.trashFiles({projectRoot:root,sources,refs:['media/unused.png','assets/sogs/old1/lens.sog'],projects:[{project,hosting}],trashItem:failing});
 assert.deepEqual(result.deleted,[]);assert.equal(result.bytes,0);
 assert.deepEqual(result.failed.map(f=>f.error),[files.TRASH_FAILED,files.TRASH_FAILED]);
 assert.equal(files.TRASH_FAILED,"Studio couldn't move it to the Recycle Bin, so it was not deleted.");
 assert.equal(await exists(path.join(root,'media','unused.png')),true);assert.equal(await exists(path.join(root,'assets','sogs','old1','lens.sog')),true);
 // A Recycle Bin that answers but leaves the file has not deleted it either.
 const silent=await files.trashFiles({projectRoot:root,sources,refs:['media/unused.png'],projects:[{project,hosting}],trashItem:async()=>{}});
 assert.deepEqual(silent.failed,[{ref:'media/unused.png',error:files.TRASH_FAILED}]);assert.deepEqual(silent.deleted,[]);
});

test('trash: a linked prefix is only forgotten; its folder and file are untouched',async()=>{
 const {root,shelf,sources,project,hosting}=await fixture(),{moved,trashItem}=bin(root);let writes=0;
 const result=await files.trashFiles({projectRoot:root,sources,refs:['imports/l2/pic.png'],projects:[{project,hosting}],trashItem,persist:async()=>{writes++;}});
 assert.deepEqual(result.deleted,['imports/l2/pic.png']);assert.deepEqual(result.forgotten,['imports/l2/pic.png']);assert.equal(result.bytes,0);
 assert.equal(Object.hasOwn(sources,'imports/l2'),false);assert.equal(writes,1);assert.deepEqual(moved,[]);
 assert.equal(await exists(path.join(shelf,'pic.png')),true);
 // If .sources.json cannot be written, the prefix comes back and nothing is reported deleted.
 const again=await fixture(),before=structuredClone(again.sources);
 const failed=await files.trashFiles({projectRoot:again.root,sources:again.sources,refs:['imports/l2/pic.png'],projects:[{project:again.project,hosting}],trashItem,persist:async()=>{throw Error('disk full');}});
 assert.deepEqual(failed.deleted,[]);assert.equal(failed.failed.length,1);assert.deepEqual(again.sources,before);
});

test('trash: a used ref is refused, also when only the saved tour or the recovery copy uses it',async()=>{
 const {root,sources,project,hosting}=await fixture(),{moved,trashItem}=bin(root);
 const recovery={format:'spark-tour-recovery',version:1,project:{...structuredClone(project),cover:'media/unused.png'},hosting};
 const result=await files.trashFiles({projectRoot:root,sources,refs:['media/cover.png','assets/converted/s1/means.webp','media/unused.png','imports/a1/song.mp3'],projects:[{project,hosting},null,recovery],trashItem});
 assert.deepEqual(result.deleted,[]);assert.equal(result.failed.length,4);assert.deepEqual(moved,[]);
 assert.ok(result.failed.every(f=>/used by the tour/.test(f.error)));assert.ok(Object.hasOwn(sources,'imports/a1'));
});

test('trash: paths outside media, assets, colliders and imports are refused, and nothing is moved',async()=>{
 const {root,sources,project,hosting}=await fixture(),{moved,trashItem}=bin(root);
 const refs=['notes/readme.txt','config/tour.json','autosave.json','conversion-logs/run.log','../outside.txt','media/..%2F..%2Fx','/etc/passwd','C:/Windows/x.png','media','assets/sogs','assets','imports','https://sounds.example/gulls.mp3','.sources.json','media/.hidden'];
 const result=await files.trashFiles({projectRoot:root,sources,refs,projects:[{project,hosting}],trashItem});
 assert.deepEqual(result.deleted,[]);assert.deepEqual(moved,[]);assert.equal(result.failed.length,refs.length);assert.ok(result.failed.every(f=>!/used by the tour/.test(f.error)),JSON.stringify(result.failed));
 for(const name of ['notes/readme.txt','config/tour.json','autosave.json','conversion-logs/run.log','media/unused.png'])assert.equal(await exists(path.join(root,...name.split('/'))),true,name);
});

test('trash: links and junctions are never followed out of the project',async t=>{
 const {root,sources,project,hosting}=await fixture(),{moved,trashItem}=bin(root),away=await temp('studio-away-');
 await put(away,'precious.png',9);await put(away,'folder/keep.bin',9);
 // A folder link (a junction on Windows, no administrator needed) named like a conversion folder, and inside one.
 await fs.symlink(path.join(away,'folder'),path.join(root,'assets','sogs','linked'),'junction');
 await put(root,'assets/sogs/holder/scene.sog',1);await fs.symlink(path.join(away,'folder'),path.join(root,'assets','sogs','holder','inner'),'junction');
 // The whole media folder reached through a link.
 await fs.mkdir(path.join(root,'imports','x1'),{recursive:true});await fs.symlink(path.join(away),path.join(root,'imports','x1','media'),'junction');
 const result=await files.trashFiles({projectRoot:root,sources,refs:['assets/sogs/linked/keep.bin','assets/sogs/holder/scene.sog','imports/x1/media/precious.png'],projects:[{project,hosting}],trashItem});
 assert.deepEqual(result.deleted,[]);assert.deepEqual(moved,[]);assert.equal(result.failed.length,3);assert.ok(result.failed.every(f=>/link/.test(f.error)),JSON.stringify(result.failed));
 assert.equal(await exists(path.join(away,'folder','keep.bin')),true);
 let fileLink=true;try{await fs.symlink(path.join(away,'precious.png'),path.join(root,'media','pointer.png'),'file');}catch(error){if(['EPERM','EACCES'].includes(error.code))fileLink=false;else throw error;}
 if(fileLink){const linked=await files.trashFiles({projectRoot:root,sources,refs:['media/pointer.png'],projects:[{project,hosting}],trashItem});assert.deepEqual(linked.deleted,[]);assert.deepEqual(moved,[]);assert.equal(await exists(path.join(away,'precious.png')),true);}
 else t.diagnostic('file links need Developer Mode on Windows: that part was skipped');
 // A project opened through a linked path is the same project: its files can still go to the Recycle Bin.
 const alias=path.join(await temp('studio-alias-'),'project');await fs.symlink(root,alias,'junction');
 const through=await files.trashFiles({projectRoot:alias,sources,refs:['media/unused.png'],projects:[{project,hosting}],trashItem});
 assert.deepEqual(through.deleted,['media/unused.png']);assert.equal(await exists(path.join(root,'media','unused.png')),false);
});

test('trash: a name that reaches the file differently from its reference is refused (case on Linux, 8.3 names on Windows)',async()=>{
 assert.equal(files.sameUnit(path.win32.join('assets','converted','x1'),'assets/CONVER~1/x1','win32'),false);
 assert.equal(files.sameUnit(path.win32.join('Media','a.png'),'media/a.png','win32'),true);
 assert.equal(files.sameUnit('Media/a.png','media/a.png','linux'),false);
 assert.equal(files.sameUnit('media/a.png/b','media/a.png','linux'),false);
 const {root,sources,project,hosting}=await fixture(),{moved,trashItem}=bin(root);
 const result=await files.trashFiles({projectRoot:root,sources,refs:['MEDIA/unused.png'],projects:[{project,hosting}],trashItem});
 if(!win){assert.deepEqual(result.deleted,[]);assert.deepEqual(moved,[]);}
 assert.equal(await exists(path.join(root,'media','cover.png')),true);
 // The used check ignores case: "MEDIA/cover.png" is still the cover on Windows, so it is refused everywhere.
 const cover=await files.trashFiles({projectRoot:root,sources,refs:['MEDIA/Cover.png'],projects:[{project,hosting}],trashItem});
 assert.deepEqual(cover.deleted,[]);assert.equal(await exists(path.join(root,'media','cover.png')),true);
});

test('Show in folder: the resolved file; refuses the web and missing files',async()=>{
 const {root,outside,shelf,sources}=await fixture();
 assert.equal(await files.revealPath({projectRoot:root,sources,ref:'media/cover.png'}),path.join(root,'media','cover.png'));
 assert.equal(await files.revealPath({projectRoot:root,sources,ref:'imports/a1/song.mp3'}),path.join(outside,'song.mp3'));
 assert.equal(await files.revealPath({projectRoot:root,sources,ref:'imports/l2'}),shelf);
 await assert.rejects(files.revealPath({projectRoot:root,sources,ref:'https://sounds.example/gulls.mp3'}),/on the web/);
 await assert.rejects(files.revealPath({projectRoot:root,sources,ref:'imports/o1/lens.sog'}),/can't find/);
 await assert.rejects(files.revealPath({projectRoot:root,sources,ref:'../outside.png'}));
});

test('Find file: a linked file gets its folder record changed; a project file is copied back; no tour change',async()=>{
 const {root,outside,sources}=await fixture(),found=await temp('studio-found-');
 await put(found,'lens.sog',21);await put(found,'other.sog',1);await put(found,'lens.png',1);
 const dialog=files.findDialog({projectRoot:root,sources,ref:'imports/o1/lens.sog'});
 assert.equal(dialog.defaultPath,path.join(outside,'moved-away'));assert.deepEqual(dialog.filters,[{name:'lens.sog',extensions:['sog']}]);
 const updates=[];const update=async(prefix,info)=>{updates.push(prefix);sources[prefix]=info;};
 await assert.rejects(files.findFile({projectRoot:root,sources,ref:'imports/o1/lens.sog',file:path.join(found,'lens.png'),update}),/not the same kind/);
 await assert.rejects(files.findFile({projectRoot:root,sources,ref:'imports/o1/lens.sog',file:path.join(found,'other.sog'),update}),/lens\.sog/);
 const result=await files.findFile({projectRoot:root,sources,ref:'imports/o1/lens.sog',file:path.join(found,'lens.sog'),update});
 assert.deepEqual(updates,['imports/o1']);assert.equal(sources['imports/o1'].dir,found);assert.equal(sources['imports/o1'].kind,'sogs');
 assert.deepEqual(result,{ref:'imports/o1/lens.sog',same:false,fact:{bytes:21,missing:false,where:'linked',folder:found,largest:21}});
 const same=await files.findFile({projectRoot:root,sources,ref:'imports/o1/lens.sog',file:path.join(found,'lens.sog'),update});
 assert.equal(same.same,true);assert.equal(updates.length,1);
 // In the project: the chosen picture is copied to the missing path.
 const picture=await put(found,'harbour.png',17);
 const copied=await files.findFile({projectRoot:root,sources,ref:'media/gone.png',file:picture,update});
 assert.equal(copied.fact.bytes,17);assert.equal((await fs.stat(path.join(root,'media','gone.png'))).size,17);
 await assert.rejects(files.findFile({projectRoot:root,sources,ref:'media/cover.png',file:picture,update}),/not missing/);
});

test('Add files: pictures copied into media with their original name, other files linked, unknown kinds refused',async()=>{
 const {root}=await fixture(),chosen=await temp('studio-add-');
 const picture=await put(chosen,'Harbour at dawn.JPG',4),sound=await put(chosen,'gulls.mp3',3),object=await put(chosen,'lens.sog',3),odd=await put(chosen,'notes.docx',1);
 const links=[],validated=[];
 const out=await files.addFiles({projectRoot:root,files:[picture,sound,object,odd],link:async(info,filename)=>{links.push({info,filename});return 'imports/new'+links.length+'/'+info.file;},validateSog:async(file,options)=>{validated.push([path.basename(file),options]);},extractZip:async()=>{throw Error('no zip here');}});
 assert.match(out[0].ref,/^media\/[0-9a-f-]{36}\.jpg$/);assert.equal(out[0].name,'Harbour at dawn');
 assert.equal((await fs.stat(path.join(root,...out[0].ref.split('/')))).size,4);
 assert.deepEqual(out[1],{ref:'imports/new1/gulls.mp3',name:'gulls'});assert.deepEqual(links[0].info,{dir:chosen,kind:'audio',file:'gulls.mp3'});
 assert.deepEqual(out[2],{ref:'imports/new2/lens.sog',name:'lens'});assert.deepEqual(validated,[['lens.sog',{archiveOnly:true}]]);
 assert.equal(out[3].name,'notes');assert.ok(out[3].error);
 assert.equal(files.originalName(path.join(chosen,'Ropewalk','meta.json')),'Ropewalk');
 assert.equal(files.addFilters(['image'])[0].extensions.includes('png'),true);assert.throws(()=>files.addFilters(['nonsense']));
});

// asset:preview-save (issue #21, plan T12): only a JPEG data address of at most 2 MB, written into media/.
test('a stereo preview is saved into media/ as a new JPEG, named for how it was made; nothing else is accepted',async()=>{
 const root=await temp('spark-preview-');
 try{
  const jpeg=Buffer.from([0xff,0xd8,0xff,0xe0,0,16,1,2,3,0xff,0xd9]),data='data:image/jpeg;base64,'+jpeg.toString('base64');
  const captured=await files.savePreview(root,data,true),chosen=await files.savePreview(root,data,false);
  assert.match(captured.ref,/^media\/stereo-capture-eyes-[0-9a-f-]{36}\.jpg$/);
  assert.match(chosen.ref,/^media\/stereo-[0-9a-f-]{36}\.jpg$/);
  assert.notEqual((await files.savePreview(root,data,true)).ref,captured.ref,'every save is a new file');
  assert.deepEqual(await fs.readFile(path.join(root,...captured.ref.split('/'))),jpeg);
  const refused=[
   'data:image/png;base64,'+jpeg.toString('base64'),
   'data:image/jpeg;base64,'+Buffer.from('not a picture').toString('base64'),
   'data:image/jpeg;base64,'+Buffer.concat([jpeg,Buffer.alloc(2*1024*1024)]).toString('base64'),
   'media/elsewhere.jpg',42,null,
  ];
  for(const value of refused)await assert.rejects(files.savePreview(root,value,true),/could not save the 3D preview/);
  assert.equal((await fs.readdir(path.join(root,'media'))).length,3);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
