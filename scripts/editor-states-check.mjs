// Editor in a browser with a stand-in desktop bridge (no Electron): the states of specs/state-audit.md that need a tour
// open. The fixture's scene files are not there, so each scene fails to show; the import queue holds a waiting, a
// starting and a failed job before the desktop's first progress report.
//   SPARK_TEST_BROWSER_CHANNEL=chrome node scripts/editor-states-check.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {chromium,expect} from '@playwright/test';
import {createServer} from 'vite';
import {standIn,openTour} from './asset-check-fixture.mjs';

const out=path.resolve('test-output','editor-states-'+Date.now());
await fs.mkdir(out,{recursive:true});
const server=await createServer({server:{host:'127.0.0.1',port:0,watch:{ignored:['**/test-output/**','**/release*/**']}},logLevel:'error'});
let browser;
try{
 await server.listen();
 const origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL||undefined,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const page=await (await browser.newContext({viewport:{width:1280,height:800}})).newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('dialog',dialog=>void dialog.accept());
 await standIn(page);
 // The import queue reaches the editor through onImportQueue, as the desktop sends it.
 await page.addInitScript(()=>{const t=setInterval(()=>{if(window.studio){window.studio.onImportQueue=fn=>{window.__queue=fn;return()=>{};};clearInterval(t);}},0);});
 await page.goto(origin+'/editor.html?radixBackend=webgpu-gl');
 await openTour(page);
 const status=page.locator('.statusbar').getByRole('status');
 const menu=async(group,item)=>{await page.getByRole('navigation',{name:'Editor menu',exact:true}).getByRole('button',{name:group,exact:true}).click();return page.getByRole('menuitem',{name:item,exact:true});};

 // A scene whose address gives a web page: what to do, not the JSON parser's "Unexpected token '<'".
 const unavailable=page.locator('.scene-unavailable');
 await expect(unavailable).toContainText('The scene’s address gave a web page instead of scene data.');
 assert.doesNotMatch(await status.innerText(),/Unexpected token|not valid JSON/);
 // The tabs that place, draw and frame say once why those are off; the rest of the tab stays readable.
 for(const tab of ['Collision','View','Bubble']){
  await page.locator('.inspector-tabs').getByRole('button',{name:tab,exact:true}).click();
  await expect(page.locator('.inspector-body .inspector-wait')).toHaveText('The scene can’t be shown, so placing, drawing and framing are off. Retry it or replace its files from the viewport.');
 }
 await page.locator('aside.inspector').screenshot({path:path.join(out,'inspector-scene-unavailable.png')});
 await page.locator('.inspector-tabs').getByRole('button',{name:'Scene',exact:true}).click();
 await expect(page.locator('.inspector-body .inspector-wait')).toHaveCount(0);
 // Disabled entries say why: menu items and the mode buttons.
 const capture=await menu('Add','Capture viewpoint');
 await expect(capture).toBeDisabled();
 await expect(capture).toHaveAttribute('aria-description','Wait until the scene has loaded.');
 await page.keyboard.press('Escape');
 await expect(page.locator('.editor-modes button').first()).toHaveAttribute('title','Wait until the scene has loaded.');
 // The scene list counts with its noun; the performance line has no zeros from a scene that is not in view.
 await expect(page.locator('aside.scene-sidebar .browser-count')).toHaveText('3 of 3 scenes');
 await (await menu('Tools','Performance presets')).click();
 const stats=page.locator('[data-renderer-stats="radix"]');
 await expect(stats).toHaveText('Load a scene to measure performance.');
 await page.getByRole('button',{name:'Close settings',exact:true}).click();

 // The import queue before the first progress report: a state a person reads, and a line that is never empty.
 await page.evaluate(()=>window.__queue({revision:5,paused:false,activeId:'j2',jobs:[
  {id:'j1',name:'quay.ply',kind:'ply',state:'queued',progress:'',options:{format:'streamed',method:'adaptive',maxSh:3}},
  {id:'j2',name:'hall.sog',kind:'sog',state:'running',progress:'',options:{}},
  {id:'j3',name:'bad.sog',kind:'sog',state:'failed',progress:'',error:"Error invoking remote method 'imports:choose': Error: The file is not a SOG.",options:{}}]}));
 await (await menu('Tools','Import queue')).click();
 const job=name=>page.locator('.import-job').filter({has:page.locator('.import-job-heading strong').getByText(name,{exact:true})});
 await expect(job('quay.ply').locator('.import-job-heading span')).toHaveText('PLY · waiting');
 await expect(job('quay.ply').locator('.import-progress')).toHaveText('Waits for the imports before it.');
 await expect(job('hall.sog').locator('.import-job-heading span')).toHaveText('SINGLE-FILE SOG · importing');
 await expect(job('hall.sog').locator('.import-progress')).toHaveText('Starting the import…');
 await expect(job('hall.sog').locator('.import-progress .loading-ring')).toBeVisible();
 await expect(job('bad.sog').locator('.import-progress')).toHaveText('The file is not a SOG.');
 await expect(page.getByRole('button',{name:/^RAD/})).toHaveCount(0);
 await page.getByRole('dialog',{name:'Import queue',exact:true}).screenshot({path:path.join(out,'import-queue-before-progress.png')});
 // While the queue works, Publish says why it is off.
 await page.getByRole('button',{name:'Close settings',exact:true}).click();
 await expect(page.getByRole('button',{name:'Publish',exact:true})).toHaveAttribute('title','Wait until the import queue has finished.');
 assert.deepEqual(errors,[],'no page errors');
 console.log('editor states check ok; pictures in '+out);
}finally{await browser?.close();await server.close();}
