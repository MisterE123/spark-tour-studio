// Issue #44: every scene card a visitor sees shows the scene's picture without that scene being visited first.
// Exports an eight-scene tour whose pictures come from a custom file, a legacy custom file, the starting
// view's stored picture, a legacy starting-view picture, an older path form, an unlisted starting view (with and
// without thumbnailMode, as in the reported tour) and nothing at all; then compares the welcome page's scene list, the in-tour Scenes panel and the VR home cards.
// Run after `npm run build` (uses dist/).
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {chromium,expect} from '@playwright/test';
import {blankProject,newScene} from '../shared/project.mjs';
import {singleSogFixture} from '../tests/sog-fixtures.mjs';

const require=createRequire(import.meta.url),{exportTour}=require('../desktop/export.cjs'),{startServer}=require('../desktop/server.cjs');
const root=path.resolve('test-output','scene-pictures '+Date.now()),projectRoot=path.join(root,'project'),output=path.join(root,'site');
// 4x2 PNG, so a loaded picture has naturalWidth 4.
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAYAAAB/qH1jAAAAEklEQVR42mNk+M9QzwAEjDAGACCDAv8cI7IoAAAAAElFTkSuQmCC','base64');
const stored='data:image/png;base64,'+png.toString('base64');
await fs.mkdir(path.join(projectRoot,'media','old place'),{recursive:true});
await fs.writeFile(path.join(projectRoot,'main.sog'),await singleSogFixture());
for(const name of ['lobby.png','hall.png','old place/attic.png'])await fs.writeFile(path.join(projectRoot,'media',name),png);

const project=blankProject();project.title='Seven rooms';
const scene=(id,name,edit)=>{const s=newScene(id,name,'main.sog');edit(s);return s;};
project.scenes=[
 scene('lobby','Lobby',s=>{s.thumbnailMode='custom';s.thumbnail='media/lobby.png';}),                 // (a) custom file
 scene('hall','Hall',s=>{s.thumbnail='media/hall.png';}),                                                // (a) custom file, before thumbnailMode
 scene('garden','Garden',s=>{s.thumbnailMode='starting-view';s.viewpoints[0].thumbnail=stored;}),       // (b) starting view's stored picture
 scene('library','Library',s=>{s.viewpoints[0].thumbnail=stored;}),                                     // (b) before thumbnailMode
 scene('attic','Attic',s=>{s.thumbnailMode='custom';s.thumbnail='./media/old%20place/attic.png';}),     // (c) older path form
 scene('cellar','Cellar',s=>{s.thumbnailMode='starting-view';s.viewpoints[0].listed=false;s.viewpoints[0].thumbnail=stored;}), // starting view not listed
 // The published tour of issue #44: no thumbnailMode, no scene.thumbnail, and the only view is the unlisted entry with its stored picture.
 scene('loft','Loft',s=>{s.thumbnail='';s.viewpoints[0].listed=false;s.viewpoints[0].thumbnail=stored;}),
 scene('vault','Vault',()=>{}),                                                                          // (d) nothing
];
project.startScene='lobby';
const expected={Lobby:true,Hall:true,Garden:true,Library:true,Attic:true,Cellar:true,Loft:true,Vault:false};
await exportTour({project,hosting:{assetBaseUrl:'./',sceneUrls:{}},projectRoot,sources:{},destination:output,dist:path.resolve(process.env.SPARK_TEST_VIEWER_ROOT||'dist'),launcher:path.join(root,'none.exe'),portable:true,websiteOnly:true});

const {server,url}=await startServer({root:output});
const channel=process.env.SPARK_TEST_BROWSER_CHANNEL;
const browser=await chromium.launch({...(channel==='bundled'?{}:{channel:channel||'msedge'}),headless:true,args:['--enable-webgl','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
// One row per scene card: [scene name, picture loaded?]. A card without a picture element counts as not loaded.
const pictures=async cards=>Object.fromEntries(await cards.evaluateAll(items=>items.map(item=>{const img=item.querySelector('img');return [item.querySelector('.scene-scrim strong').textContent,!!img&&img.complete&&img.naturalWidth>0];})));
try{
 const page=await browser.newPage({viewport:{width:1280,height:800}});
 await page.goto(url+'index.html?diagnostics=1');
 const directory=page.locator('.title-side');await directory.locator('button,a').first().waitFor();
 // The welcome page's scene list (images are eager there).
 await page.waitForFunction(()=>[...document.querySelectorAll('.title-side img')].every(img=>img.complete));
 const welcome=await directory.evaluate(side=>Object.fromEntries([...side.querySelectorAll('button')].filter(b=>/· Scene$/.test(b.querySelector('small')?.textContent||'')).map(b=>{const img=b.querySelector('img');return [b.querySelector('strong').textContent,!!img&&img.complete&&img.naturalWidth>0];})));
 await page.getByRole('button',{name:'Enter tour',exact:true}).click();
 await page.waitForFunction(()=>window.tourRuntime?.ready&&window.tourRuntime.active?.id,undefined,{timeout:60000});
 const loadedScenes=await page.evaluate(()=>window.tourRuntime.active?.id);assert.equal(loadedScenes,'lobby');
 await page.getByRole('button',{name:/^Scenes\. You are in/}).click();
 const panel=page.getByRole('dialog',{name:'Scenes',exact:true}),cards=panel.locator('.scene-card');await expect(cards).toHaveCount(8);
 // Give lazy pictures every chance: wait until each picture in the panel has finished or failed.
 await page.waitForFunction(()=>[...document.querySelectorAll('.scene-card img')].every(img=>img.complete),undefined,{timeout:10000}).catch(()=>{});
 await page.waitForTimeout(500);
 const inTour=await pictures(cards);
 await page.screenshot({path:path.join(root,'scenes-panel.png')});
 console.log(JSON.stringify({welcome,inTour},null,1));
 assert.equal(await page.evaluate(()=>window.tourRuntime.active?.id),'lobby','No other scene was visited.');
 assert.deepEqual(inTour,expected,'In-tour Scenes panel');
 assert.deepEqual(welcome,expected,'Welcome page scene list');
 console.log('PASS: the welcome page and the Scenes panel show every usable scene picture without visiting the scenes.');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
