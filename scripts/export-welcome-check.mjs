// Issue #28: an exported tour paints its own welcome before scripts run.
// Loads the site with scripts blocked, and with scripts delayed on a slow network.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {createRequire} from 'node:module';
import {chromium,expect} from '@playwright/test';
import {launchWithRenderer,checkRenderer} from './test-renderer.mjs';
import {blankProject,newScene} from '../shared/project.mjs';
import {radFixture} from '../tests/fixtures.mjs';

const require=createRequire(import.meta.url),{exportTour}=require('../desktop/export.cjs');
const root=path.resolve('test-output','export-welcome '+Date.now());
const projectRoot=path.join(root,'project'),dist=path.join(root,'dist'),output=path.join(root,'site');
await fs.mkdir(path.join(projectRoot,'media'),{recursive:true});
await fs.mkdir(path.join(dist,'assets'),{recursive:true});
await fs.mkdir(path.join(dist,'licenses'),{recursive:true});
await fs.writeFile(path.join(projectRoot,'main.rad'),radFixture().rad);
await fs.writeFile(path.join(projectRoot,'media','cover.jpg'),'cover');
await fs.writeFile(path.join(dist,'index.html'),'<!doctype html><html><head><meta charset="utf-8"><title>Virtual tour</title><script type="module" src="./assets/viewer.js"></script></head><body><div id="root"></div></body></html>');
await fs.writeFile(path.join(dist,'assets/viewer.js'),'document.documentElement.dataset.viewerReady="1";');
const project=blankProject();project.title='Harbor Lights';project.description='Walk the quay at dusk.';project.cover='media/cover.jpg';project.scenes=[newScene('one','One','main.rad')];project.startScene='one';
await exportTour({project,hosting:{assetBaseUrl:'./',sceneUrls:{}},projectRoot,sources:{},destination:output,dist,launcher:path.join(root,'launcher.exe'),portable:true,websiteOnly:true});
await fs.writeFile(path.join(root,'launcher.exe'),'launcher').catch(()=>{});

const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.json':'application/json','.jpg':'image/jpeg','.css':'text/css','.svg':'image/svg+xml','.txt':'text/plain'};
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url||'/', 'http://127.0.0.1');
 const relative=decodeURIComponent(url.pathname==='/'?'index.html':url.pathname.replace(/^\//,'') );
 const file=path.resolve(output,relative);
 if(!file.startsWith(output)){res.writeHead(403).end();return;}
 try{const data=await fs.readFile(file);res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});res.end(data);}
 catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url=`http://127.0.0.1:${server.address().port}/`;
const browser=await launchWithRenderer(chromium,{...(process.env.SPARK_TEST_BROWSER_CHANNEL==='bundled'?{}:{channel:process.env.SPARK_TEST_BROWSER_CHANNEL||'msedge'}),headless:true,args:['--enable-webgl','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
const placeholder=/A new perspective\.|Explore places as if you were there\./;
try{
 const blocked=await browser.newContext({javaScriptEnabled:false,viewport:{width:1200,height:850}});
 const page=await blocked.newPage();
 await page.goto(url+'index.html',{waitUntil:'domcontentloaded'});
 await expect(page.locator('#tour-welcome h1')).toHaveText('Harbor Lights');
 await expect(page.locator('#tour-welcome .lead')).toHaveText('Walk the quay at dusk.');
 assert.equal(await page.title(),'Harbor Lights');
 const tags=await page.evaluate(()=>{const content=(name,property=false)=>document.head.querySelector(`meta[${property?'property':'name'}="${name}"]`)?.content||'';return {description:content('description'),ogTitle:content('og:title',true),ogDescription:content('og:description',true)};});
 assert.equal(tags.description,'Walk the quay at dusk.');
 assert.equal(tags.ogTitle,'Harbor Lights');
 assert.equal(tags.ogDescription,'Walk the quay at dusk.');
 assert.equal(placeholder.test(await page.locator('body').innerText()),false);
 await page.screenshot({path:path.join(root,'scripts-blocked.png')});
 await blocked.close();

 const slow=await browser.newContext({viewport:{width:1200,height:850}});
 const delayed=await slow.newPage();
 let configLoaded=false;
 await delayed.route(/\/(assets\/|config\/)/,async route=>{await new Promise(resolve=>setTimeout(resolve,2500));if(/\/config\//.test(route.request().url()))configLoaded=true;return route.continue();});
 await delayed.goto(url+'index.html',{waitUntil:'domcontentloaded'});
 await expect(delayed.locator('#tour-welcome h1')).toHaveText('Harbor Lights');
 await expect(delayed.locator('#tour-welcome .lead')).toHaveText('Walk the quay at dusk.');
 assert.equal(configLoaded,false,'welcome is visible before delayed scripts and configuration arrive');
 assert.equal(placeholder.test(await delayed.locator('body').innerText()),false);
 assert.equal(await delayed.locator('#root').innerText(),'');
 await delayed.screenshot({path:path.join(root,'slow-network.png')});
 await slow.close();

 const viewerDist=path.resolve(process.env.RADIX_VIEWER_DIST||'dist');
 try{await fs.access(path.join(viewerDist,'index.html'));}catch{throw Error('Build the viewer (npm run build) before the welcome takeover check.');}
 const takeoverOut=path.join(root,'takeover');
 await exportTour({project,hosting:{assetBaseUrl:'./',sceneUrls:{}},projectRoot,sources:{},destination:takeoverOut,dist:viewerDist,portable:true,websiteOnly:true});
 const {startServer}=require('../desktop/server.cjs');
 const live=await startServer({root:takeoverOut});
 try{
  const page=await browser.newPage({viewport:{width:1200,height:850}});
  await page.goto(live.url,{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('button',{name:'Enter tour',exact:true})).toBeEnabled({timeout:30000});
  const hit=()=>page.evaluate(()=>{const node=document.elementFromPoint(innerWidth/2,innerHeight/2),shell=document.getElementById('tour-welcome');return {overShell:!!node?.closest('#tour-welcome'),present:!!shell,hidden:shell?.hidden??null,pointerEvents:shell?getComputedStyle(shell).pointerEvents:null};});
  const ready=await hit();
  assert.equal(ready.present,false,'static #tour-welcome is removed when the viewer welcome takes over');
  assert.equal(ready.overShell,false,'static welcome is not hit-testable at the canvas centre after takeover');
  await page.getByRole('button',{name:'Enter tour',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.title-screen')===null);
  await page.waitForFunction(()=>document.querySelector('canvas'));await checkRenderer(page,'viewer after the welcome');
  const entered=await hit();
  assert.equal(entered.present,false,'static #tour-welcome stays gone after Enter tour');
  assert.equal(entered.overShell,false);
  await page.close();
 }finally{live.server.closeAllConnections();await new Promise(resolve=>live.server.close(resolve));}

 console.log('PASS exported welcome is visible with scripts blocked and on a slow network, without the product placeholder, and the static shell is gone after the viewer takes over. '+root);
}finally{await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
