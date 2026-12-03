// Screenshots of today's publishing surfaces, taken from the real Studio, for
// specs/publishing/README.md. GitHub is replaced by a local bare repository and a
// stand-in account, the same substitution scripts/github-editor-check.mjs makes.
//
//   xvfb-run -a node specs/publishing/current/capture.mjs
//
// Needs `npx vite build && node scripts/licenses.mjs` first, and any file at
// `launcher/Launch Tour.exe` (the untracked export copies it).
// Writes PNG files and controls.json beside this script. Changes no application source.
import {_electron as electron} from '@playwright/test';import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import {fileURLToPath} from 'node:url';import {createRequire} from 'node:module';
import {blankProject,newScene} from '../../../shared/project.mjs';import {courtyardGaussians,writeSogScene} from '../../../tests/voxel-fixtures.mjs';
const here=path.dirname(fileURLToPath(import.meta.url)),repo=path.resolve(here,'../../..'),require=createRequire(import.meta.url),gitTools=require('../../../desktop/git.cjs'),git=await gitTools.findGit();
const root=await fs.mkdtemp(path.join(os.tmpdir(),'publishing-capture-')),folder=path.join(root,'Harbour tour'),bare=path.join(root,'github.git'),website=path.join(root,'Harbour tour website'),exported=path.join(root,'export');
await fs.mkdir(path.join(folder,'config'),{recursive:true});await fs.mkdir(website);await fs.mkdir(exported);
const transform={position:[0,0,0],rotation:[Math.PI,0,0],scale:1};await writeSogScene(path.join(folder,'scene'),courtyardGaussians([0,0,0],transform));
const project=blankProject();project.title='Harbour tour';const scene=newScene('scene','Courtyard','scene/lod-meta.json');scene.transform=transform;scene.modes=['fly','jumps'];project.scenes=[scene];project.startScene='scene';
await fs.writeFile(path.join(folder,'config/tour.json'),JSON.stringify(project));await fs.writeFile(path.join(folder,'config/hosting.json'),JSON.stringify({assetBaseUrl:'./',sceneUrls:{}}));await gitTools.runGit(git.executable,null,['init','--bare','-b','main',bare]);
const gpu=['--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--use-webgpu-adapter=swiftshader','--ignore-gpu-blocklist'];
const app=await electron.launch({cwd:repo,args:['.','--disable-background-timer-throttling',...gpu],env:{...process.env,SPARK_TEST:'1',SPARK_TEST_PROFILE:path.join(root,'profile')},timeout:60000});
const controls={};
try{
 let page=await app.firstWindow();await page.waitForSelector('.studio');
 await app.evaluate(({shell,clipboard,app},bare)=>{
  const load=name=>process.mainModule.require(app.getAppPath()+'/desktop/'+name),gh=load('github.cjs'),git=load('git.cjs'),network=load('git-network.cjs'),site=load('site-publish.cjs');let signedIn=false,pages=null;
  shell.openExternal=async()=>{};clipboard.writeText=()=>{};gh.findGh=async()=>({executable:'gh',version:'capture'});
  const state=()=>({available:true,authenticated:signedIn,login:signedIn?'tour-author':'',version:'capture'}),info={name:'tour-author/harbour-tour',url:'https://github.com/tour-author/harbour-tour',cloneUrl:'https://github.com/tour-author/harbour-tour.git',private:false,canPush:true,canManagePages:true,defaultBranch:'main'};
  const client={authState:async()=>state(),repository:async()=>info,pages:async()=>pages,createRepository:async()=>info,enablePages:async(_repo,branch)=>{pages={source:{branch,path:'/'},html_url:'https://tour-author.github.io/harbour-tour/',build_type:'legacy'};return pages;},publicationStatus:async()=>({status:'built',url:'https://tour-author.github.io/harbour-tour/',commit:(await git.runGit((await git.findGit()).executable,bare,['rev-parse','gh-pages'])).output.trim()})};gh.client=()=>client;
  gh.login=(_gh,options)=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});options.onDevice({code:'7C2A-91FD',url:'https://github.com/login/device'});globalThis.__finishLogin=()=>{signedIn=true;resolve(state());};return {promise,cancel:()=>reject(Error('GitHub sign-in cancelled.'))};};
  const originalRun=git.runGit,run=async(exe,root,args,options)=>{const command=args.find(value=>['remote','push','fetch','ls-remote'].includes(value));if(command==='remote'&&args[1]==='add')args=[...args.slice(0,3),bare];else if(['push','fetch','ls-remote'].includes(command))args=args.map(value=>value==='origin'?bare:value);return originalRun(exe,root,args,options);};
  const push=network.pushVersions;network.pushVersions=options=>push({...options,run});const publisher=site.publisher;site.publisher=options=>publisher({...options,run,client});
 },bare);
 page=await app.firstWindow();page.setDefaultTimeout(30000);await page.waitForSelector('.studio');await page.goto(page.url()+'?diagnostics=1');
 const choose=target=>app.evaluate(({dialog},target)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[target]});},target);
 const menu=async(group,item)=>{await page.getByRole('button',{name:group,exact:true}).click();await page.getByRole('menuitem',{name:item,exact:true}).click();};
 const button=name=>page.getByRole('button',{name,exact:true});
 // Counts what a person can act on in the open dialog (or a given region): the decisions on screen.
 const count=async(name,selector='.dialog')=>{controls[name]=await page.evaluate(selector=>{const scope=[...document.querySelectorAll(selector)].at(-1);if(!scope)return null;const seen=element=>{const box=element.getBoundingClientRect();return box.width>0&&box.height>0&&!element.closest('details:not([open])>:not(summary)');};const list=query=>[...scope.querySelectorAll(query)].filter(seen);const labels=elements=>elements.map(element=>(element.getAttribute('aria-label')||element.textContent||element.getAttribute('placeholder')||'').trim().replace(/\s+/g,' ').slice(0,60));return {buttons:labels(list('button:not([role=tab]):not([role=radio])')),tabs:labels(list('[role=tab]')),choices:labels(list('[role=radio]')),fields:labels(list('input:not([type=checkbox]),select,textarea')),checkboxes:list('input[type=checkbox]').length,links:labels(list('a')),disclosures:labels(list('summary')),words:scope.innerText.trim().split(/\s+/).length,scrolls:(()=>{const body=scope.querySelector('.git-dialog-body')||scope;return Math.round(body.scrollHeight/body.clientHeight*100)/100;})()};},selector);};
 const shot=async(name,{dialog=true,full=false}={})=>{const file=path.join(here,name+'.png');if(!dialog)return page.screenshot({path:file});const target=page.locator('.dialog').last();if(full){// Grow the window so a scrolling dialog is captured whole.
   const size=await app.evaluate(({BrowserWindow},height)=>{const win=BrowserWindow.getAllWindows()[0],old=win.getSize();win.setMinimumSize(800,600);win.setSize(old[0],height);return old;},2600);await page.waitForTimeout(400);await target.screenshot({path:file});await app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setSize(size[0],size[1]),size);await page.waitForTimeout(300);}else await target.screenshot({path:file});};

 await choose(folder);await menu('File','Open project');await page.waitForFunction(()=>window.tourRuntime?.ready,undefined,{timeout:120000}).catch(()=>console.log('scene did not report ready; continuing'));await page.waitForTimeout(1500);
 await page.getByRole('button',{name:'Tools',exact:true}).click();await page.waitForTimeout(300);await shot('01-editor-tools-menu',{dialog:false});await page.keyboard.press('Escape');await page.mouse.click(700,500);

 // Export dialog: the top bar's primary button.
 await page.getByRole('button',{name:'Export tour'}).last().click();await page.waitForSelector('.dialog');await page.waitForTimeout(1200);await count('export dialog');await shot('02-export-dialog');
 await button('Publishing options').click();await page.waitForSelector('.git-online');await page.waitForTimeout(1500);
 await count('publish: untracked folder (default)');await shot('03-publish-default-untracked-folder',{dialog:false});
 await page.getByRole('radio',{name:/Publish to a local Git folder/}).click();await page.waitForTimeout(600);await count('publish: local Git folder');await shot('04-publish-local-git-folder',{full:true});
 await page.getByRole('radio',{name:/Publish locally and push to GitHub Pages/}).click();await page.waitForTimeout(1200);await page.getByText('New repository',{exact:true}).click();await count('publish: GitHub Pages, signed out, new repository open');await shot('05-publish-github-signed-out',{full:true});await shot('05b-publish-github-as-seen',{dialog:false});
 await button('Sign in to GitHub').click();await page.getByText('7C2A-91FD',{exact:true}).waitFor();await shot('06-github-sign-in-code',{full:true});await app.evaluate(()=>{globalThis.__finishLogin();});await page.getByText('Signed in as tour-author',{exact:true}).first().waitFor();
 await page.getByLabel('Repository owner',{exact:true}).fill('tour-author');await page.getByLabel('New repository name',{exact:true}).fill('harbour-tour');await button('Create public repository').click();await page.getByText(/Created tour-author\/harbour-tour/).waitFor();
 await choose(website);await button('Choose website folder…').click();await page.waitForTimeout(1200);await count('publish: GitHub Pages, ready to prepare');await shot('07-publish-github-ready-to-prepare',{full:true});
 await button('Prepare website').click();await page.getByLabel('Website publication review',{exact:true}).waitFor({timeout:180000});await page.waitForTimeout(500);await count('publish: review');await shot('08-publish-review',{full:true});await shot('08b-publish-review-as-seen',{dialog:false});
 await button('Publish locally & push to GitHub').click();await page.getByText('Website uploaded. GitHub Pages is preparing it.',{exact:true}).waitFor({timeout:180000});await shot('09-published-queued',{full:true});
 await button('Check publication').click();await page.getByText('Website published',{exact:true}).waitFor();await count('publish: published');await shot('10-published-built',{full:true});
 await page.getByText('Project backup · push saved authoring versions',{exact:true}).click();await page.waitForTimeout(300);await shot('11-published-project-backup-open',{full:true});

 // History tab, before and after enabling.
 await page.getByRole('tab',{name:'History',exact:true}).click();await page.waitForTimeout(800);await count('history: not enabled');await shot('12-history-not-enabled');
 await page.getByLabel('Version author name',{exact:true}).fill('Tour Author');await page.getByLabel('Version author email',{exact:true}).fill('author@example.test');await button('Enable tour history').click();await page.getByLabel('Version name',{exact:true}).waitFor();
 await page.getByLabel('Version name',{exact:true}).fill('Opening day');await button('Save version').click();await page.getByText('Version saved.',{exact:true}).waitFor({timeout:60000});await page.getByText('Repository & remote setup',{exact:true}).click();await page.waitForTimeout(300);await count('history: enabled, repository setup open');await shot('13-history-enabled-remote-setup-open',{full:true});
 await button('Close tour history').click();

 // Delivery tab: where splat hosting addresses live today.
 await menu('Tools','Hosting & delivery');await page.waitForTimeout(1200);await count('delivery tab');await shot('14-delivery-tab');await button('Close settings').click();

 // The website folder disappears (moved, deleted, or the project was copied to another computer).
 const away=website+' (moved)';await fs.rename(website,away);await menu('Tools','Publish tour');await page.waitForSelector('.git-online');await page.waitForTimeout(1500);await shot('15-folder-missing-on-open',{full:true});
 await button('Prepare website').click();await page.locator('.git-notice').filter({hasText:/ENOENT|Error/}).waitFor({timeout:60000});controls['folder missing: message after Prepare website']=(await page.locator('.git-notice').innerText()).replaceAll(root,'<tmp>');await shot('16-folder-missing-after-prepare',{dialog:false});

 // The online copy moved ahead of this folder (someone published from another computer).
 await fs.rename(away,website);const other=path.join(root,'other computer');await gitTools.runGit(git.executable,null,['clone','--branch','gh-pages',bare,other]);await gitTools.runGit(git.executable,other,['-c','user.name=Other','-c','user.email=other@example.test','commit','--allow-empty','-m','Publish from another computer']);await gitTools.runGit(git.executable,other,['push','origin','gh-pages']);
 await button('Prepare website').click();await page.locator('.git-notice').filter({hasText:/newer remote/}).waitFor({timeout:120000});controls['remote ahead: message after Prepare website']=await page.locator('.git-notice').innerText();await shot('17-remote-ahead-after-prepare',{dialog:false});
 await button('Close sharing').click();
 await fs.writeFile(path.join(here,'controls.json'),JSON.stringify(controls,null,1)+'\n');console.log('Captured to '+here);
}catch(error){await (await app.firstWindow()).screenshot({path:path.join(root,'failure.png')}).catch(()=>{});console.error('Failure screenshot: '+path.join(root,'failure.png'));throw error;}
finally{await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(window=>window.destroy())).catch(()=>{});await app.close().catch(()=>{});}
