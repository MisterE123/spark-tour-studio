// Renders the two mockups in headless Chrome and saves pictures to specs/collision/panel/shots/.
//   node specs/collision/panel/src/shots.mjs [visuals|panel|backdrops]
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from '@playwright/test';
const here=path.dirname(fileURLToPath(import.meta.url)),root=path.join(here,'..'),out=path.join(root,'shots'),which=process.argv[2];
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const errors=[];
if(!which||which==='visuals'){
 const page=await browser.newPage({viewport:{width:1500,height:900}});page.on('pageerror',error=>errors.push('visuals: '+error.message));page.on('console',message=>{if(message.type()==='error')errors.push('visuals console: '+message.text());});
 for(const area of ['small','medium','large'])for(const view of ['outside','inside','above'])for(const mode of ['current','proposed']){
  await page.goto(pathToFileURL(path.join(root,'visuals.html')).href+`#mode=${mode}&area=${area}&view=${view}&sel=a1`);await page.reload();
  await page.waitForFunction(()=>window.mock);await page.waitForTimeout(700);
  await page.screenshot({path:path.join(out,`visuals-${area}-${view}-${mode}.jpg`),type:'jpeg',quality:82});
 }
 // a left-out shape selected, a wall under the pointer, and the lighter-green alternative
 await page.goto(pathToFileURL(path.join(root,'visuals.html')).href+'#mode=proposed&area=medium&view=outside&sel=r1');await page.reload();await page.waitForFunction(()=>window.mock);await page.waitForTimeout(700);
 await page.screenshot({path:path.join(out,'visuals-medium-outside-proposed-leftout-selected.jpg'),type:'jpeg',quality:82});
 await page.goto(pathToFileURL(path.join(root,'visuals.html')).href+'#mode=proposed&area=medium&view=inside&sel=a1&look=green');await page.reload();await page.waitForFunction(()=>window.mock);await page.waitForTimeout(700);
 await page.screenshot({path:path.join(out,'visuals-medium-inside-proposed-green-alternative.jpg'),type:'jpeg',quality:82});
 // a tilted box: Rotate turns a box in any direction, and its ground line is where it really meets the ground
 for(const [name,hash] of [['medium-tilted-box-rotate','mode=proposed&area=medium&sel=r2&tool=rotate&cam=-1,5.5,15,-9,1,6'],['medium-tilted-box-current','mode=current&area=medium&sel=r2&tool=rotate&cam=-1,5.5,15,-9,1,6'],['large-tilted-box-move','mode=proposed&area=large&sel=a2&cam=-10,70,60,-62,0,-62']]){
  await page.goto(pathToFileURL(path.join(root,'visuals.html')).href+'#'+hash);await page.reload();await page.waitForFunction(()=>window.mock);await page.waitForTimeout(700);
  await page.screenshot({path:path.join(out,`visuals-${name}.jpg`),type:'jpeg',quality:82});
 }
 await page.close();
}
// The pictures behind the panel mockup: visuals.html without its own controls. Run `build.mjs` again afterwards.
if(which==='backdrops'){
 const page=await browser.newPage({viewport:{width:1180,height:860}});page.on('pageerror',error=>errors.push('backdrops: '+error.message));
 for(const [name,hash] of [['empty','mode=proposed&area=medium&view=outside&shapes=0'],['area','mode=proposed&area=medium&view=outside&sel=a1'],['leftout','mode=proposed&area=medium&view=outside&sel=r1'],['rotate','mode=proposed&area=medium&sel=r2&tool=rotate&cam=-3,5,14,-9,1.5,6']]){
  await page.goto(pathToFileURL(path.join(root,'visuals.html')).href+'#bare=1&'+hash);await page.reload();await page.waitForFunction(()=>window.mock);await page.waitForTimeout(700);
  await page.screenshot({path:path.join(here,`backdrop-${name}.jpg`),type:'jpeg',quality:58});
 }
 await page.close();
}
if(!which||which==='panel'){
 const page=await browser.newPage({viewport:{width:1280,height:1000}});page.on('pageerror',error=>errors.push('panel: '+error.message));
 await page.goto(pathToFileURL(path.join(root,'mockup.html')).href);
 const states=await page.locator('[data-state]').evaluateAll(nodes=>nodes.map(node=>node.dataset.state));
 for(const state of states){await page.locator(`[data-state="${state}"]`).click();await page.waitForTimeout(150);await page.screenshot({path:path.join(out,`panel-${state}.jpg`),type:'jpeg',quality:84,fullPage:true});}
 await page.close();
}
await browser.close();
if(errors.length){console.error(errors.join('\n'));process.exitCode=1;}else console.log('rendered without page errors');
