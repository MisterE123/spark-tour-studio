import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {RECENT_PROJECT_LIMIT,STUDIO_NAME,checkRecentProjects,findRecentProject,folderKey,forgetProject,parseRecentProjects,rememberProject,renameRecentProject,serializeRecentProjects,windowTitle} from '../shared/recent-projects.mjs';

const require=createRequire(import.meta.url);
const {recentProjects}=require('../desktop/recent-projects.cjs');
const entry=(p,name=p,openedAt=0)=>({path:p,name,openedAt});

test('the window title names the tour and its folder, or only Studio with no project open',()=>{
 assert.equal(windowTitle({}),STUDIO_NAME);
 assert.equal(windowTitle({name:'Harbour walk',path:''}),STUDIO_NAME);
 assert.equal(windowTitle({name:'Harbour walk',path:'C:\\Tours\\Harbour'}),`Harbour walk — C:\\Tours\\Harbour — ${STUDIO_NAME}`);
 assert.equal(windowTitle({name:'  Two\nlines ',path:'/t'}),`Two lines — /t — ${STUDIO_NAME}`);
 assert.equal(windowTitle({name:'   ',path:'/t'}),`Untitled tour — /t — ${STUDIO_NAME}`);
});

test('remembering puts the project first, replaces its old entry and keeps a fixed length',()=>{
 let list=[];
 for(let i=0;i<RECENT_PROJECT_LIMIT+3;i++)list=rememberProject(list,entry('/p'+i,'Tour '+i,i));
 assert.equal(list.length,RECENT_PROJECT_LIMIT);
 assert.equal(list[0].path,'/p'+(RECENT_PROJECT_LIMIT+2));
 assert.equal(list.at(-1).path,'/p3','the oldest fall off the end');
 list=rememberProject(list,entry('/p5','Renamed',99));
 assert.equal(list.length,RECENT_PROJECT_LIMIT);
 assert.deepEqual(list[0],entry('/p5','Renamed',99));
 assert.equal(list.filter(item=>item.path==='/p5').length,1);
 assert.equal(rememberProject([],entry('/a'),{limit:2}).length,1);
 assert.deepEqual(rememberProject([entry('/a')],{path:''}),[entry('/a')],'an entry without a folder is ignored');
});

test('Windows folders compare without case, slash direction or a trailing separator; others compare exactly',()=>{
 assert.equal(folderKey('C:\\Tours\\Harbour\\','win32'),folderKey('c:/tours/HARBOUR','win32'));
 assert.equal(folderKey('C:\\','win32'),'c:\\');
 assert.notEqual(folderKey('/home/a/Tour','linux'),folderKey('/home/a/tour','linux'));
 assert.equal(folderKey('/home/a/tour/','linux'),'/home/a/tour');
 assert.equal(folderKey('/','linux'),'/');
 const list=rememberProject([entry('C:\\Tours\\Harbour','Old')],entry('c:\\tours\\harbour','New'),{platform:'win32'});
 assert.deepEqual(list.map(item=>item.name),['New']);
 assert.equal(rememberProject([entry('/Tour')],entry('/tour')).length,2);
 assert.equal(findRecentProject(list,'C:/TOURS/HARBOUR',{platform:'win32'})?.name,'New');
 assert.equal(findRecentProject(list,'C:/elsewhere',{platform:'win32'}),null);
 assert.deepEqual(forgetProject(list,'C:\\TOURS\\harbour\\',{platform:'win32'}),[]);
});

test('renaming after a plain save keeps the order; parsing drops broken entries and duplicates',()=>{
 const list=[entry('/a','A'),entry('/b','B')];
 assert.deepEqual(renameRecentProject(list,'/b','New B'),[entry('/a','A'),entry('/b','New B')]);
 assert.deepEqual(renameRecentProject(list,'/c','C'),list);
 assert.deepEqual(parseRecentProjects(undefined),[]);
 assert.deepEqual(parseRecentProjects({projects:'nope'}),[]);
 assert.deepEqual(parseRecentProjects({projects:[null,{path:3},{path:'/a',name:7,openedAt:'x'},{path:'/a',name:'dup'},{path:'/b',name:'B',openedAt:5}]}),[entry('/a','7',0),entry('/b','B',5)]);
 assert.deepEqual(parseRecentProjects(serializeRecentProjects(list)),list);
 assert.equal(parseRecentProjects({projects:Array.from({length:40},(_,i)=>entry('/x'+i))}).length,RECENT_PROJECT_LIMIT);
});

test('an entry is missing when its folder or its tour file is gone, asked only through the given exists',async()=>{
 const present=new Set(['/a','/a/config/tour.json','/b']),asked=[];
 const exists=file=>{asked.push(file);if(file==='/boom')throw Error('denied');return present.has(file);};
 const checked=await checkRecentProjects([entry('/a'),entry('/b'),entry('/c'),entry('/boom')],exists,path.posix.join);
 assert.deepEqual(checked.map(item=>[item.path,item.missing]),[['/a',false],['/b',true],['/c',true],['/boom',true]]);
 assert.ok(asked.every(file=>file.startsWith('/')),'only paths are asked about');
});

test('the desktop list lives in the given user data folder, one entry per real folder, and never touches projects',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'recent-projects-')),userData=path.join(root,'profile');
 try{
  const project=async name=>{const dir=path.join(root,name);await fs.mkdir(path.join(dir,'config'),{recursive:true});await fs.writeFile(path.join(dir,'config','tour.json'),'{}');return dir;};
  const a=await project('a'),b=await project('b'),link=path.join(root,'link-to-a');
  // Windows directory junctions resolve through realpath without Developer Mode.
  await fs.symlink(a,link,process.platform==='win32'?'junction':'dir');
  let time=0;const atomicJson=async(file,data)=>{await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,JSON.stringify(data));};
  const recent=recentProjects({userData,atomicJson,platform:process.platform,now:()=>++time});
  assert.equal(recent.file,path.join(userData,'recent-projects.json'));
  assert.deepEqual(await recent.list(),[],'no file yet: an empty list');
  assert.equal(await recent.startFolder(),undefined);
  await recent.remember(a,'Tour A');await recent.remember(b,'Tour B');await recent.remember(link,'Tour A again');
  const real=await fs.realpath(a);
  assert.deepEqual((await recent.list()).map(item=>[item.path,item.name,item.missing]),[[real,'Tour A again',false],[await fs.realpath(b),'Tour B',false]],'the link and the folder are one entry');
  assert.equal(await recent.startFolder(),path.dirname(real));
  await recent.rename(b,'Renamed B');
  assert.deepEqual((await recent.list()).map(item=>item.name),['Tour A again','Renamed B']);
  await fs.rm(path.join(a,'config','tour.json'));
  const listed=await recent.list();
  assert.deepEqual(listed.map(item=>item.missing),[true,false]);
  assert.equal(await recent.find(path.join(root,'elsewhere')),null,'a path not on the list is not found');
  assert.equal((await recent.find(real))?.missing,true);
  assert.equal(await recent.startFolder(),path.dirname(await fs.realpath(b)),'the dialog starts beside the latest project still there');
  await recent.forget(real);
  assert.deepEqual((await recent.list()).map(item=>item.name),['Renamed B']);
  assert.ok((await fs.stat(a)).isDirectory(),'forgetting deletes nothing on disk');
  assert.deepEqual(await fs.readdir(a),['config']);
  assert.deepEqual(await fs.readdir(path.join(b,'config')),['tour.json'],'nothing is written into a project');
  await fs.writeFile(recent.file,'not json');
  assert.deepEqual(await recent.list(),[],'a broken list file reads as empty');
  await recent.remember(b,'B');assert.equal((await recent.list()).length,1);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
