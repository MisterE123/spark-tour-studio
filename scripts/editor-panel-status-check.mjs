// Editor in a browser with a stand-in desktop bridge (no Electron): what the status bar and the publish panel say when
// Tour history has nothing to save (issue #36) and when the build has no GitHub sign-in tool (issue #36, second part);
// the welcome screen's recent projects, File > Open recent and Open project folder, and the window title (issue #40).
//   SPARK_TEST_BROWSER_CHANNEL=chrome node scripts/editor-panel-status-check.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {chromium,expect} from '@playwright/test';
import {createServer} from 'vite';
import {blankProject} from '../shared/project.mjs';

const out=path.resolve('test-output','editor-panel-status-'+Date.now());
await fs.mkdir(out,{recursive:true});
const server=await createServer({server:{host:'127.0.0.1',port:0,watch:{ignored:['**/test-output/**','**/release*/**']}},logLevel:'error'});
let browser;
try{
 await server.listen();
 const origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL||undefined,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const page=await (await browser.newContext({viewport:{width:1280,height:850}})).newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(project=>{
  const hosting={assetBaseUrl:'./',sceneUrls:{}};
  const git={available:true,enabled:true,repository:true,version:'git version 2.47',branch:'main',author:{name:'Author',email:'a@example.invalid'},
   versions:[{id:'0123456789abcdef',author:'Author',date:'2026-12-03T10:00:00Z',message:'First'}],changes:[],remotes:[]};
  window.__calls={login:0,openRecent:[],forget:[],reveal:0};
  // Recent projects as the desktop reports them: most recent first, one whose folder is gone.
  let recent=[{path:'C:\\Tours\\Harbour walk',name:'Harbour walk',openedAt:3,missing:false},{path:'D:\\Old\\Gone tour',name:'Gone tour',openedAt:2,missing:true},{path:'C:\\Tours\\Museum',name:'',openedAt:1,missing:false}];
  const known={
   onImportQueue:()=>()=>{},getImportQueue:async()=>({revision:0,paused:false,activeId:null,jobs:[]}),onProgress:()=>()=>{},
   openProject:async()=>({project,hosting,path:'fixture',base:location.href}),
   listRecentProjects:async()=>recent,forgetRecentProject:async folder=>{window.__calls.forget.push(folder);recent=recent.filter(item=>item.path!==folder);return recent;},
   openRecentProject:async folder=>{window.__calls.openRecent.push(folder);return {project:{...project,title:'Harbour walk'},hosting,path:folder,base:location.href};},
   revealProjectFolder:async()=>{window.__calls.reveal++;},
   getGitState:async()=>git,saveVersion:async(p,h)=>({snapshot:{project:p,hosting:h},state:git,created:false}),
   // A build without github-tools/gh.exe: the desktop answers available:false and login throws.
   getGithubState:async()=>({available:false,authenticated:false,login:''}),loginGithub:async()=>{window.__calls.login++;throw Error('GitHub support is missing from this build.');},
   onGithubDevice:()=>()=>{},onPublishProgress:()=>()=>{},
   getPublishStatus:async()=>({current:null,state:'never',links:[]}),
   estimateWebsite:async()=>({bytes:4e8,limit:1e9,overPagesLimit:false,files:10,remoteCount:0,missing:[],oversizedFiles:[]}),
  };
  window.studio=new Proxy(known,{get:(target,key)=>key in target?target[key]:typeof key==='string'&&/^on[A-Z]/.test(key)?()=>()=>{}:async()=>undefined});
 },blankProject());
 await page.goto(origin+'/editor.html?radixBackend=webgpu-gl');

 // Issue #40: the welcome screen lists recent projects, most recent first, with name and folder; a missing one is marked.
 const calls=()=>page.evaluate(()=>window.__calls);
 assert.equal(await page.title(),'3DGS Perspectives Studio','no project: the title is Studio alone');
 const recentList=page.getByRole('region',{name:'Recent projects',exact:true});
 const rows=recentList.locator('li');
 await expect(rows).toHaveCount(3);
 assert.deepEqual(await rows.locator('.recent-project-name').allTextContents(),['Harbour walk','Gone tourMissing','Untitled tour']);
 assert.deepEqual(await rows.locator('.recent-project-path').allInnerTexts(),['C:\\Tours\\Harbour walk','D:\\Old\\Gone tour','C:\\Tours\\Museum']);
 await expect(recentList.getByRole('button',{name:'Gone tour, D:\\Old\\Gone tour, Missing',exact:true})).toBeDisabled();
 await expect(recentList.getByRole('button',{name:'Harbour walk, C:\\Tours\\Harbour walk',exact:true})).toBeEnabled();
 // File menu with no project: Open recent lists the same entries; Open project folder is off.
 const fileMenu=async()=>{await page.getByRole('navigation',{name:'Editor menu',exact:true}).getByRole('button',{name:'File',exact:true}).click();};
 await fileMenu();
 await expect(page.getByRole('menuitem',{name:'Open project folder',exact:true})).toBeDisabled();
 await page.getByRole('menuitem',{name:'Open recent',exact:true}).click();
 const recentMenu=page.getByRole('menu',{name:'Open recent',exact:true});
 await expect(recentMenu.getByRole('menuitem')).toHaveCount(4);
 assert.deepEqual(await recentMenu.getByRole('menuitem').evaluateAll(items=>items.map(item=>[item.getAttribute('aria-label'),item.disabled])),[
  ['Harbour walk, C:\\Tours\\Harbour walk',false],['Gone tour, Missing · D:\\Old\\Gone tour',true],['Untitled tour, C:\\Tours\\Museum',false],['Remove missing projects from this list',false]]);
 await page.screenshot({path:path.join(out,'file-open-recent.png')});
 await page.keyboard.press('Escape');
 await page.screenshot({path:path.join(out,'welcome-recent-projects.png')});
 // Removing a missing entry takes it off the list only.
 await recentList.getByRole('button',{name:'Remove Gone tour from this list (nothing is deleted from your computer)',exact:true}).click();
 await expect(rows).toHaveCount(2);
 assert.deepEqual((await calls()).forget,['D:\\Old\\Gone tour']);
 // Choosing an entry opens that folder through the desktop's open.
 await recentList.getByRole('button',{name:'Harbour walk, C:\\Tours\\Harbour walk',exact:true}).click();
 const status=page.locator('.statusbar').getByRole('status');
 await expect(status).toContainText('Project ready.');
 assert.deepEqual((await calls()).openRecent,['C:\\Tours\\Harbour walk']);
 await expect(page).toHaveTitle('Harbour walk — C:\\Tours\\Harbour walk — 3DGS Perspectives Studio');
 await fileMenu();
 assert.deepEqual(await page.getByRole('menu',{name:'File',exact:true}).locator(':scope > button, :scope > .editor-submenu > button').evaluateAll(items=>items.map(item=>item.getAttribute('aria-label'))).then(labels=>labels.slice(0,5)),['New project','Open project','Open recent','Open project folder','Save']);
 await page.getByRole('menuitem',{name:'Open project folder',exact:true}).click();
 assert.equal((await calls()).reveal,1);
 // Tour history: nothing changed since the last version, so nothing is saved, and the status bar says so.
 await page.getByRole('button',{name:'Tools',exact:true}).click();
 await page.getByRole('menuitem',{name:'Tour history',exact:true}).click();
 const history=page.getByRole('dialog',{name:'Tour history',exact:true});
 await history.getByLabel('Name for this version',{exact:true}).fill('Nothing new');
 await history.getByRole('button',{name:'Save version',exact:true}).click();
 await expect(history.getByRole('status')).toHaveText('No tour changes to save.');
 await expect(status).toHaveText('No tour changes to save.');
 assert.doesNotMatch(await status.innerText(),/Tour version saved/,'the status bar does not claim a saved version');
 await history.screenshot({path:path.join(out,'history-nothing-to-save.png')});
 await history.getByRole('button',{name:'Close tour history',exact:true}).click();

 // Publish panel, GitHub, no sign-in tool: the designed no-github-support words, and no sign-in to offer.
 // J2 removed Tools > Publish tour: the header's Publish button opens the panel.
 await page.getByRole('button',{name:'Publish',exact:true}).click();
 const panel=page.locator('.publish-panel');
 await panel.locator('.publish-tile').filter({hasText:/^GitHub/}).click();
 await expect(panel.getByRole('heading',{name:"This copy of Studio can't sign in to GitHub",exact:true})).toBeVisible();
 await expect(panel.getByText('It was built without the GitHub sign-in tool. Install Studio from its release page.',{exact:true})).toBeVisible();
 assert.equal(await panel.getByRole('button',{name:'Sign in to GitHub',exact:true}).count(),0,'no sign-in is offered');
 await expect(page.getByRole('alertdialog',{name:'GitHub sign-in did not complete'})).toHaveCount(0);
 assert.equal(await page.evaluate(()=>window.__calls.login),0,'no sign-in was attempted');
 await panel.screenshot({path:path.join(out,'publish-github-no-sign-in-tool.png')});
 await page.keyboard.press('Escape');
 // The Tour tab: the folder line, selectable, with Open folder beside it; renaming the tour renames the window.
 await page.getByRole('button',{name:'Tools',exact:true}).click();
 await page.getByRole('menuitem',{name:'Tour settings',exact:true}).click();
 const folderLine=page.locator('.project-folder-line');
 await expect(folderLine).toContainText('Project folder: C:\\Tours\\Harbour walk');
 assert.equal(await folderLine.locator('.project-folder-path').evaluate(node=>getComputedStyle(node).userSelect),'text');
 await folderLine.getByRole('button',{name:'Open folder',exact:true}).click();
 assert.equal((await calls()).reveal,2);
 await folderLine.screenshot({path:path.join(out,'tour-project-folder.png')});
 const tourTitle=page.getByRole('textbox',{name:'Title',exact:true}).first();
 await tourTitle.fill('Harbour at night');
 await expect(page).toHaveTitle('Harbour at night — C:\\Tours\\Harbour walk — 3DGS Perspectives Studio');
 assert.deepEqual(errors,[],'no page errors');
 console.log('editor panel status check ok; pictures in '+out);
}finally{await browser?.close();await server.close();}
