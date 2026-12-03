// Issue #27 evidence: the Tour browser's foot and the way a new scene is started, before and after.
// Usage: node evidence-issue-27/shots.mjs <before|after>   (from the worktree root, after `npx vite build`)
import fs from 'node:fs/promises';
import path from 'node:path';
import {_electron as electron} from '@playwright/test';
import {Quaternion,Vector3} from 'three';
import {blankProject,newScene} from '../shared/project.mjs';
import {writeSogScene} from '../tests/voxel-fixtures.mjs';

const label=process.argv[2]||'run',out=path.resolve('evidence-issue-27',label),root=path.resolve('test-output','issue-27-shots-'+label+'-'+Date.now()),folder=path.join(root,'project');
await fs.mkdir(out,{recursive:true});await fs.mkdir(path.join(folder,'config'),{recursive:true});
const gaussians=[],up=new Quaternion();
for(let ix=0;ix<60;ix++)for(let iz=0;iz<60;iz++)gaussians.push({point:new Vector3(-3+ix*.1,0,-3+iz*.1),scale:[.05,.012,.05].map(Math.log),rotation:up});
await writeSogScene(path.join(folder,'hall'),gaussians);
const project=blankProject(),scene=newScene('hall','Hall','hall/lod-meta.json');project.scenes=[scene];project.startScene='hall';
await fs.writeFile(path.join(folder,'config/tour.json'),JSON.stringify(project));
await fs.writeFile(path.join(folder,'config/hosting.json'),JSON.stringify({assetBaseUrl:'./',sceneUrls:{}}));
const gpu=['--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--use-webgpu-adapter=swiftshader','--ignore-gpu-blocklist'];
const app=await electron.launch({args:['.','--disable-background-timer-throttling',...gpu],env:{...process.env,SPARK_TEST:'1',SPARK_TEST_PROFILE:path.join(root,'profile')},timeout:60000});
const notes={label,errors:[]};
try{
 const page=await app.firstWindow();page.setDefaultTimeout(30000);
 await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.setContentSize(1440,900);w.showInactive();});
 page.on('pageerror',error=>notes.errors.push(error.message));
 await page.waitForSelector('.studio');await page.goto(page.url()+'?diagnostics=1');
 await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({filePaths:[folder],canceled:false});},folder);
 const menu=async(group,item)=>{await page.getByRole('navigation',{name:'Editor menu',exact:true}).getByRole('button',{name:group,exact:true}).click();if(item)await page.getByRole('menuitem',{name:item,exact:true}).click();};
 await menu('File','Open project');await page.waitForFunction(()=>window.tourRuntime?.ready,undefined,{timeout:120000});
 await page.waitForTimeout(800);
 const sidebar=page.locator('.scene-sidebar');
 await sidebar.screenshot({path:path.join(out,'tour-browser.png')});
 notes.browserButtons=await page.locator('.browser-add button').evaluateAll(buttons=>buttons.map(b=>({name:b.getAttribute('aria-label'),text:b.textContent,disabled:b.disabled})));
 await menu('Add');await page.waitForTimeout(300);
 notes.addMenu=await page.getByRole('menuitem').evaluateAll(items=>items.map(i=>({name:i.textContent,disabled:i.getAttribute('aria-disabled')==='true'||i.disabled})));
 await page.screenshot({path:path.join(out,'add-menu.png')});
 await page.keyboard.press('Escape');
 const button=page.getByRole('button',{name:'New scene',exact:true});
 if(await button.count()){
  await button.click();const dialog=page.getByRole('dialog',{name:'New scene',exact:true});await dialog.waitFor();
  notes.focusedOnOpen=await page.evaluate(()=>document.activeElement?.querySelector('strong')?.textContent);
  await page.waitForTimeout(200);await dialog.screenshot({path:path.join(out,'chooser.png')});
  await page.keyboard.press('ArrowDown');notes.afterArrowDown=await page.evaluate(()=>document.activeElement?.querySelector('strong')?.textContent);
  await page.keyboard.press('End');notes.afterEnd=await page.evaluate(()=>document.activeElement?.querySelector('strong')?.textContent);
  await page.keyboard.press('Enter');await page.getByLabel('Scene address',{exact:true}).waitFor();
  await page.getByLabel('Scene address',{exact:true}).fill('http://scenes.example.com/hall/lod-meta.json');await page.getByRole('button',{name:'Check and add',exact:true}).click();
  await page.locator('.new-scene-status.problem').waitFor();notes.httpMessage=await page.locator('.new-scene-status').innerText();
  await dialog.screenshot({path:path.join(out,'chooser-web.png')});
  await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
  await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='New scene',undefined,{timeout:3000}).catch(()=>{});notes.focusAfterEscape=await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')||document.activeElement?.tagName);
 }else{
  // Before: Add > Hosted scene calls prompt(), which Electron does not implement.
  const before=await page.evaluate(()=>window.__studioCloseState().project.scenes.length);
  let promptError='';page.on('console',m=>{if(/prompt/i.test(m.text()))promptError=m.text();});
  await menu('Add','Hosted scene');await page.waitForTimeout(1000);
  notes.hostedScene={scenesBefore:before,scenesAfter:await page.evaluate(()=>window.__studioCloseState().project.scenes.length),dialogs:await page.getByRole('dialog').count(),promptError,pageErrors:[...notes.errors]};
  await page.screenshot({path:path.join(out,'after-hosted-scene-menu.png')});
 }
}finally{
 await fs.writeFile(path.join(out,'notes.json'),JSON.stringify(notes,null,2));console.log(JSON.stringify(notes,null,1));
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.destroy())).catch(()=>{});await app.close().catch(()=>{});
}