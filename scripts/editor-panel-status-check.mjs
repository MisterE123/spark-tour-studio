// Editor in a browser with a stand-in desktop bridge (no Electron): what the status bar and the publish panel say when
// Tour history has nothing to save (issue #36) and when the build has no GitHub sign-in tool (issue #36, second part).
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
  window.__calls={login:0};
  const known={
   onImportQueue:()=>()=>{},getImportQueue:async()=>({revision:0,paused:false,activeId:null,jobs:[]}),onProgress:()=>()=>{},
   openProject:async()=>({project,hosting,path:'fixture',base:location.href}),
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
 await page.getByRole('button',{name:'Open project',exact:true}).click();
 const status=page.locator('.statusbar').getByRole('status');
 await expect(status).toContainText('Project ready.');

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
 assert.deepEqual(errors,[],'no page errors');
 console.log('editor panel status check ok; pictures in '+out);
}finally{await browser?.close();await server.close();}
