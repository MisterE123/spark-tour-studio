// Drives actual authoring Electron IPC and the publishing backend, with a disposable GitHub stand-in.
import {_electron as electron,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
import {blankProject,newScene} from '../shared/project.mjs';
import {radFixture} from '../tests/fixtures.mjs';

const require=createRequire(import.meta.url),gitTools=require('../desktop/git.cjs'),git=await gitTools.findGit();
assert.ok(git);
const root=await fs.mkdtemp(path.join(os.tmpdir(),'studio-publish-editor-')),folder=path.join(root,'Tour'),bare=path.join(root,'github.git'),output=path.join(root,'Local website'),launcher=path.join(root,'fixture-launcher.exe');
await fs.mkdir(output);
await fs.writeFile(launcher,'Disposable launcher fixture');
await fs.mkdir(path.join(folder,'config'),{recursive:true});
const project=blankProject();project.title='Publishing test';project.scenes=[newScene('scene','Scene','scene.rad')];project.startScene='scene';
const {rad,chunk}=radFixture('scene.radc');
await fs.writeFile(path.join(folder,'scene.rad'),rad);
await fs.writeFile(path.join(folder,'scene.radc'),chunk);
await fs.writeFile(path.join(folder,'config/tour.json'),JSON.stringify(project));
await fs.writeFile(path.join(folder,'config/hosting.json'),JSON.stringify({assetBaseUrl:'./',sceneUrls:{}}));
await gitTools.runGit(git.executable,null,['init','--bare','-b','main',bare]);
const app=await electron.launch({
 args:['.','--disable-background-timer-throttling','--enable-unsafe-swiftshader','--use-webgpu-adapter=swiftshader'],
 env:{...process.env,SPARK_TEST:'1',SPARK_TEST_PROFILE:path.join(root,'profile')},timeout:60000,
});
try{
 await app.evaluate(({app,dialog,shell},{root,folder,bare,launcher})=>{
  const get=name=>process.mainModule.require(app.getAppPath()+'/desktop/'+name);
  const git=get('git.cjs'),gh=get('github.cjs'),site=get('site-publish.cjs'),publish=get('publish-run.cjs');
  const repo='tour-author/publishing-test',url='https://github.com/'+repo,documents=app.getPath.bind(app);
  app.getPath=key=>key==='documents'?root:documents(key);
  dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});
  shell.openExternal=async()=>{throw Error('Unexpected external link in fixture');};
  let exists=false,privateRepo=true,pagesBranch='',visibilityChanges=0;
  const pagesUrl='https://tour-author.github.io/publishing-test/';
  globalThis.fixturePages=()=>({pagesBranch,privateRepo,visibilityChanges});
  const account={available:true,authenticated:true,login:'tour-author',version:'fixture'};
  const info=()=>({name:repo,url,private:privateRepo,canPush:true,canManagePages:true,defaultBranch:'main'});
  const realRun=git.runGit;
  const run=async(exe,where,args,opts)=>{
    if(args[0]==='remote'&&args[1]==='get-url')return {code:0,output:url+'.git\n',error:''};
    const network=args.some(arg=>['fetch','push','ls-remote'].includes(arg));
    // Reconnect restores a canonical URL in the disposable checkout. Keep
    // every subsequent network operation on the fixture's bare repository.
    return realRun(exe,where,args.map(arg=>arg===url+'.git'||network&&arg==='origin'?bare:arg),opts);
  };
  const client={
   authState:async()=>account,
   repository:async name=>{if(name!==repo||!exists)throw Object.assign(Error('Not found'),{status:404});return info();},
   createRepository:async args=>{if(args.owner!=='tour-author'||args.name!=='publishing-test')throw Error('Unexpected repository');exists=true;privateRepo=args.visibility==='private';return info();},
   api:async endpoint=>{
    const exe=(await git.findGit()).executable;
    if(endpoint.endsWith('/branches/main'))return {commit:{sha:(await realRun(exe,bare,['rev-parse','main'])).output.trim()}};
    if(endpoint.includes('/contents/config/site-publication.json?ref=')){const head=endpoint.split('=').at(-1),result=await realRun(exe,bare,['show',head+':config/site-publication.json']);return {encoding:'base64',content:Buffer.from(result.output).toString('base64')};}
    if(endpoint.includes('/contents/config/tour.json?ref=')){const head=endpoint.split('=').at(-1),result=await realRun(exe,bare,['show',head+':config/tour.json']);return {encoding:'base64',content:Buffer.from(result.output).toString('base64')};}
    if(endpoint.includes('/commits/'))return {commit:{committer:{date:'2026-12-04T00:00:00Z'}}};
    if(endpoint==='repos/'+repo)return {size:400};
    throw Error('Unexpected API call: '+endpoint);
   },
   pages:async()=>pagesBranch?{html_url:pagesUrl,source:{branch:pagesBranch,path:'/'}}:null,
   enablePages:async(name,branch)=>{if(name!==repo)throw Error('Unexpected Pages repository');if(privateRepo)throw Object.assign(Error('Plan does not allow private Pages'),{publishCode:'web-page-refused'});pagesBranch=branch;return {html_url:pagesUrl};},
   disablePages:async name=>{if(name!==repo)throw Error('Unexpected Pages repository');pagesBranch='';},
   setVisibility:async(name,value)=>{if(name!==repo||value!=='public')throw Error('Unexpected visibility');privateRepo=false;visibilityChanges++;return info();},
  };
  gh.findGh=async()=>({executable:process.execPath,version:'fixture'});
  gh.client=()=>client;
  const adapter=get('publish-methods/github.cjs'),actualMethod=adapter.githubMethod;
  adapter.githubMethod=options=>actualMethod({...options,run,readVersion:async()=>({shows:!!pagesBranch}),network:options.git?async(where,args,opts)=>{
   if(args[2]==='clone'){const target=args.at(-1);const cloned=await realRun(options.git.executable,where,['clone','--no-local',...args.slice(3,-2),bare,target],opts);await realRun(options.git.executable,target,['remote','set-url','origin',url+'.git']);return cloned;}
   return run(options.git.executable,where,args,opts);
  }:undefined});
  const sceneHost=get('publish-scene-host.cjs'),realCheck=sceneHost.checkSceneFiles;
  sceneHost.checkSceneFiles=options=>realCheck({...options,probe:async url=>url.startsWith('https://fixture.example.test/')});
  const createPublisher=site.publisher;
  site.publisher=options=>createPublisher({...options,gh:undefined,launcher:undefined,client,run});
  const createPublishRun=publish.createPublishRun;
  publish.createPublishRun=options=>createPublishRun({...options,gh:undefined,client,run,launcher,readVersion:async()=>({shows:!!pagesBranch})});
 },{root,folder,bare,launcher});
 const page=await app.firstWindow();page.setDefaultTimeout(15000);
 const button=name=>page.getByRole('button',{name,exact:true});
 const enter=async()=>{await page.locator('.publish-tile').filter({hasText:/^GitHub/}).click();await expect(page.getByText(/Signed in to GitHub as tour-author/)).toBeVisible();};
 await expect(button('Publish')).toBeDisabled();
 await button('File').click();await page.getByRole('menuitem',{name:'Open project',exact:true}).click();
 await expect(button('Publish')).toBeEnabled();await button('Publish').click();
 await expect(page.locator('.publish-panel')).toBeVisible();
 await expect(page.locator('.publish-tile:disabled')).toHaveCount(1);
 await enter();
 const start=page.locator('.publish-panel').getByRole('button',{name:'Publish',exact:true});
 const webSwitch=page.locator('.publish-panel').getByRole('checkbox',{name:/web page/i});
 await expect(webSwitch).toBeEnabled();
 await webSwitch.check();
 await expect(page.getByRole('radio',{name:/Anyone/})).toBeChecked();
 await page.getByRole('radio',{name:/Only you/}).check();
 await expect(webSwitch).toBeChecked();
 await expect(start).toBeEnabled();await start.click();
 await expect(page.getByText('https://github.com/tour-author/publishing-test',{exact:true})).toBeVisible({timeout:120000});
 const marker=async()=>JSON.parse((await gitTools.runGit(git.executable,bare,['show','main:config/site-publication.json'])).output);
 assert.equal((await marker()).title,project.title);
 assert.match((await marker()).revision,/^[0-9a-f-]{36}$/);
 const getPages=()=>app.evaluate(()=>globalThis.fixturePages());
 const publishCount=async()=>(await gitTools.runGit(git.executable,bare,['rev-list','--count','main'])).output.trim();
 assert.deepEqual(await getPages(),{pagesBranch:'',privateRepo:true,visibilityChanges:0});
 assert.equal(await publishCount(),'1');
 await page.getByRole('button',{name:/make.*public/i}).click();
 await page.getByRole('button',{name:/^keep private|cancel|back$/i}).first().click();
 assert.deepEqual(await getPages(),{pagesBranch:'',privateRepo:true,visibilityChanges:0});
 await page.getByRole('button',{name:/make.*public/i}).click();
 await page.locator('.publish-confirm').getByRole('button',{name:/make.*public/i}).click();
 await expect(page.getByText('https://tour-author.github.io/publishing-test/',{exact:true})).toBeVisible();
 assert.deepEqual(await getPages(),{pagesBranch:'main',privateRepo:false,visibilityChanges:1});
 assert.equal(await publishCount(),'1','turning Pages on must not republish');
 await page.locator('.publish-panel details').filter({has:page.locator('summary',{hasText:'Details'})}).locator('summary').click();
 await page.getByRole('button',{name:/turn.*off/i}).click();
 await page.locator('.publish-confirm').getByRole('button',{name:/turn.*off/i}).click();
 await expect(page.getByText('https://tour-author.github.io/publishing-test/',{exact:true})).toHaveCount(0);
 assert.deepEqual(await getPages(),{pagesBranch:'',privateRepo:false,visibilityChanges:1});
 assert.equal(await publishCount(),'1','turning Pages off must not republish');
 await page.keyboard.press('Escape');await expect(page.locator('.publish-panel')).toHaveCount(0);
 await expect(button('Publish')).toBeFocused();
 await expect(button('Export tour')).toBeVisible();
 await button('File').click();await page.getByRole('menuitem',{name:'Publish tour…',exact:true}).click();
 await expect(page.locator('.publish-panel')).toBeVisible();
 const first=await marker();
 await page.keyboard.press('Escape');
 await button('Tools').click();
 await page.getByRole('menuitem',{name:'Tour settings',exact:true}).click();
 await page.getByLabel('Title',{exact:true}).fill('Renamed after the first publish');
 await button('Close settings').click();
 await button('Save').click();
 await expect(page.getByText('Project saved.',{exact:true})).toBeVisible();
 await button('Publish').click();
 await page.locator('.publish-panel').getByRole('button',{name:'Publish changes',exact:true}).click();
 await expect(page.getByRole('heading',{name:'On GitHub and up to date',exact:true})).toBeVisible({timeout:120000});
 const second=await marker();
 assert.equal(second.siteId,first.siteId);
 assert.notEqual(second.revision,first.revision);
 assert.equal(second.title,'Renamed after the first publish');
 assert.equal((await gitTools.runGit(git.executable,bare,['rev-list','--count','main'])).output.trim(),'2');
 const setPick=value=>app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},value);
 const website=path.join(root,'Tour website'),renamedWebsite=path.join(root,'Manually relocated website'),movedWebsite=path.join(root,'New website location'),parkedWebsite=path.join(root,'Parked move destination');
 assert.equal((await fs.stat(website)).isDirectory(),true);
 await fs.rename(website,renamedWebsite);
 await page.keyboard.press('Escape');await button('Publish').click();
 await setPick(renamedWebsite);await page.getByRole('button',{name:/I moved it|Find it/}).first().click();
 await expect(page.getByText(renamedWebsite,{exact:false})).toBeVisible();
 await page.getByRole('button',{name:/Use this folder/}).click();
 await expect(button('Move website folder')).toBeVisible();
 await fs.mkdir(movedWebsite);await setPick(movedWebsite);await button('Move website folder').click();
 await expect(page.getByText(/Space needed:/)).toBeVisible();
 await button('Move').click();
 await expect(page.getByText(/The original is still at/)).toBeVisible({timeout:60000});
 const movedMarker=async dir=>JSON.parse(await fs.readFile(path.join(dir,'config/site-publication.json'),'utf8'));
 assert.deepEqual(await movedMarker(renamedWebsite),second);assert.deepEqual(await movedMarker(movedWebsite),second);
 await fs.rename(movedWebsite,parkedWebsite);
 await page.keyboard.press('Escape');await button('Publish').click();
 await page.getByRole('button',{name:/Download it again|Set up this computer/}).click();
 await page.getByRole('button',{name:/Find the tour|Find/}).first().click();
 await expect(page.getByText(/Download estimate:/)).toBeVisible();
 await button('Connect').click();
 await expect(button('Move website folder')).toBeVisible({timeout:60000});
 assert.deepEqual(await movedMarker(website),second);
 assert.equal((await gitTools.runGit(git.executable,bare,['rev-list','--count','main'])).output.trim(),'2','reconnect did not write to GitHub');
 const pane=page.locator('.publish-panel');
 await pane.getByRole('button',{name:'Change',exact:true}).click();
 await pane.locator('.publish-tile').filter({hasText:/^A folder on this computer/}).click();
 await app.evaluate(({dialog},output)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[output]});},output);
 await pane.locator('.publish-folder-row button').click();
 await expect(pane.getByRole('textbox',{name:'Folder',exact:true})).toHaveValue(output);
 await pane.getByRole('button',{name:'Publish',exact:true}).click();
 await expect(pane.getByRole('heading',{name:'The folder is up to date',exact:true})).toBeVisible({timeout:120000});
 assert.equal(await fs.readFile(path.join(output,'Launch Tour.exe'),'utf8'),'Disposable launcher fixture');
 const localMarker=JSON.parse(await fs.readFile(path.join(output,'config/site-publication.json'),'utf8'));
 assert.equal(localMarker.title,second.title);
 await fs.writeFile(path.join(output,'notes.txt'),'Author notes');
 await page.keyboard.press('Escape');
 await button('Publish').click();
 await expect(pane.getByRole('heading',{name:'The folder is up to date',exact:true})).toBeVisible();
 assert.equal(await fs.readFile(path.join(output,'notes.txt'),'utf8'),'Author notes');
 await page.keyboard.press('Escape');
 await button('Tools').click();
 await page.getByRole('menuitem',{name:'Tour settings',exact:true}).click();
 await page.getByLabel('Title',{exact:true}).fill('Changed local only');
 await button('Close settings').click();
 await button('Save').click();
 await expect(page.getByText('Project saved.',{exact:true})).toBeVisible();
 await button('Publish').click();
 await pane.getByRole('button',{name:'Publish',exact:true}).click();
 await expect(pane.getByRole('heading',{name:'The folder is up to date',exact:true})).toBeVisible({timeout:120000});
 assert.equal(JSON.parse(await fs.readFile(path.join(output,'config/site-publication.json'),'utf8')).title,'Changed local only');
 assert.equal(await fs.readFile(path.join(output,'notes.txt'),'utf8'),'Author notes');
 assert.deepEqual(await marker(),second,'GitHub was not touched by local publish');
 await pane.getByRole('button',{name:'Change',exact:true}).click();
 await expect(pane.locator('.publish-tile').filter({hasText:/^A folder on this computer/})).toContainText('Up to date');
 await expect(pane.locator('.publish-tile').filter({hasText:/^GitHub/})).toContainText('Changes not sent');
 await pane.locator('.publish-tile').filter({hasText:/^A folder on this computer/}).click();
 await expect(pane.getByRole('heading',{name:'The folder is up to date',exact:true})).toBeVisible();
 await pane.getByRole('button',{name:'Scene files',exact:true}).click();
 const host=page.getByRole('dialog',{name:'Host the scene files somewhere else',exact:true});
 const address=host.getByRole('textbox',{name:'Web address of the folder that holds the scene files',exact:true});
 await address.fill('http://fixture.example.test/files/');
 await expect(host.getByRole('alert')).toContainText('https://');
 await address.fill('https://fixture.example.test/files/');
 await host.getByRole('button',{name:'Check scene files',exact:true}).click();
 await expect(host.getByRole('status')).toContainText('found all 2 scene files');
 await host.getByRole('button',{name:'Done',exact:true}).click();
 await expect(pane).toBeVisible();
 await page.keyboard.press('Escape');
 await button('Save').click();
 await expect(page.getByText('Project saved.',{exact:true})).toBeVisible();
 const getHosting=async()=>JSON.parse(await fs.readFile(path.join(folder,'config/hosting.json'),'utf8'));
 assert.equal((await getHosting()).assetBaseUrl,'https://fixture.example.test/files/');
 await page.keyboard.press('Control+z');
 await button('Save').click();
 await expect.poll(async()=>(await getHosting()).assetBaseUrl).toBe('./');
 const originalRecord=await fs.readFile(path.join(folder,'.spark-tour-publish.json'),'utf8');
 const copy=path.join(root,'Copied tour');await fs.mkdir(copy);
 await app.evaluate(({dialog},copy)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[copy]});},copy);
 await button('File').click();await page.getByRole('menuitem',{name:'Save as',exact:true}).click();
 await expect.poll(async()=>{try{await fs.stat(path.join(copy,'.spark-tour-publish.json'));return true;}catch{return false;}}).toBe(true);
 await button('Publish').click();
 await expect(pane.getByText(/Publishing from here would replace that tour/)).toBeVisible();
 await expect(pane.getByRole('button',{name:'Publish',exact:true})).toHaveCount(0);
 await pane.getByRole('button',{name:'Keep publishing there',exact:true}).click();
 await expect(pane.getByRole('heading',{name:'The folder is up to date',exact:true})).toBeVisible();
 await page.keyboard.press('Escape');await button('Publish').click();
 await pane.getByRole('button',{name:'Publish somewhere new',exact:true}).click();
 await expect(pane.getByRole('heading',{name:'Publish this tour',exact:true})).toBeVisible();
 assert.equal(await fs.readFile(path.join(folder,'.spark-tour-publish.json'),'utf8'),originalRecord);
 assert.equal(JSON.parse(await fs.readFile(path.join(copy,'.spark-tour-publish.json'),'utf8')).current,'');
 assert.deepEqual(await marker(),second,'copy choices alone do not publish');
 await page.keyboard.press('Escape');
 await setPick(folder);
 await button('File').click();await page.getByRole('menuitem',{name:'Open project',exact:true}).click();
 await expect(button('Publish')).toBeEnabled();
 const other=path.join(root,'Other computer');
 await gitTools.runGit(git.executable,null,['clone','-b','main',bare,other]);
 await fs.writeFile(path.join(other,'config/site-publication.json'),JSON.stringify({...second,revision:'cf457182-ed7c-43bb-abce-aab2ae592ff7',publishedAt:'2026-12-04T06:00:00Z',title:'Other computer version'}));
 await gitTools.runGit(git.executable,other,['add','config/site-publication.json']);
 await gitTools.runGit(git.executable,other,['-c','user.name=Fixture','-c','user.email=test@local.invalid','commit','-m','Other computer version']);
 await gitTools.runGit(git.executable,other,['push','origin','main']);
 const remoteTip=(await gitTools.runGit(git.executable,bare,['rev-parse','main'])).output.trim();
 await button('Publish').click();
 await pane.getByRole('button',{name:'Change',exact:true}).click();
 await pane.locator('.publish-tile').filter({hasText:/^GitHub/}).click();
 await expect(pane.getByRole('heading',{name:/updated from somewhere else/i})).toBeVisible();
 await pane.getByRole('button',{name:/Publish my version/i}).click();
 await page.locator('.publish-confirm').getByRole('button',{name:'Cancel',exact:true}).click();
 assert.equal((await gitTools.runGit(git.executable,bare,['rev-parse','main'])).output.trim(),remoteTip);
 await pane.getByRole('button',{name:/Publish my version/i}).click();
 await page.locator('.publish-confirm').getByRole('button',{name:/Publish my version/i}).click();
 await expect(pane.getByRole('heading',{name:'On GitHub and up to date',exact:true})).toBeVisible({timeout:120000});
 assert.equal((await gitTools.runGit(git.executable,bare,['rev-parse','main^'])).output.trim(),remoteTip);
 await fs.writeFile(path.join(website,'index.html'),'Hand edit kept from desktop');
 await page.keyboard.press('Escape');
 await button('Tools').click();await page.getByRole('menuitem',{name:'Tour settings',exact:true}).click();
 await page.getByLabel('Title',{exact:true}).fill('Publish after hand edit');
 await button('Close settings').click();await button('Save').click();
 await expect(page.getByText('Project saved.',{exact:true})).toBeVisible();
 await button('Publish').click();
 await pane.getByRole('button',{name:'Publish changes',exact:true}).click();
 await expect(pane.getByRole('heading',{name:/was changed outside Studio/i})).toBeVisible();
 await expect(pane.getByText('index.html',{exact:true})).toBeVisible();
 await pane.getByRole('button',{name:'Keep a copy and publish',exact:true}).click();
 await expect(pane.getByRole('heading',{name:'On GitHub and up to date',exact:true})).toBeVisible({timeout:120000});
 assert.equal((await gitTools.runGit(git.executable,bare,['show','main^:index.html'])).output.trim(),'Hand edit kept from desktop');
 console.log('PASS editor publishing, page switches, folder recovery, scene hosting/Undo, Save As, and publication confirmation safeguards');
} finally {
 // The app and its authoring project are disposable. Never leave a hidden close prompt in a CI failure.
 await app.evaluate(({app})=>{setImmediate(()=>app.exit(0));}).catch(()=>{});
 await app.close().catch(()=>{});
}
