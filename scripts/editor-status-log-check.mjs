import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {chromium,expect} from '@playwright/test';
import {createServer} from 'vite';
import {blankProject} from '../shared/project.mjs';

const out=path.resolve('test-output','editor-status-log-'+Date.now());
await fs.mkdir(out,{recursive:true});
const server=await createServer({server:{host:'127.0.0.1',port:0,watch:{ignored:['**/test-output/**','**/release*/**']}}});
let browser;
try{
 await server.listen();
 const origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL||'msedge',
  args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const context=await browser.newContext({viewport:{width:1280,height:850},permissions:['clipboard-read','clipboard-write']});
 const page=await context.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(project=>{
  let receive,revision=0;
  const queue={revision:0,paused:false,activeId:null,jobs:[]};
  window.studio={onImportQueue(fn){receive=fn;return ()=>{};},getImportQueue:async()=>queue,onProgress:()=>()=>{},
   openProject:async()=>({project,hosting:{assetBaseUrl:'./',sceneUrls:{}},path:'fixture',base:location.href})};
  window.statusQueue=(message,{state='running',other=true,present=true}={})=>{
   const job={id:'one',name:'seascape.ply',state,kind:'ply',options:{format:'streamed',method:'uniform',maxSh:0},progress:message,acknowledged:true};
   receive({revision:++revision,paused:false,activeId:state==='running'?'one':null,
    jobs:[...(present?[job]:[]),...(other?[{...job,id:'two',name:'other.ply',state:'queued',progress:'Only other job'}]:[])]});
  };
 },blankProject());
 await page.goto(origin+'/editor.html?radixBackend=webgpu-gl');
 const showEditor=page.getByRole('button',{name:'Show status history',exact:true});
 await expect(showEditor).toBeVisible();
 await page.getByRole('button',{name:'Open project',exact:true}).click();
 await expect(page.locator('.statusbar').getByRole('status')).toContainText('Project ready.');
 const statusBox=await page.locator('.statusbar').getByRole('status').boundingBox();
 const historyBox=await showEditor.boundingBox();
 assert.ok(historyBox && statusBox && historyBox.x+historyBox.width<=statusBox.x+1,'editor history button comes before the status text');
 await showEditor.click();
 const editor=page.getByRole('dialog',{name:'Editor status log',exact:true}),editorRows=editor.getByLabel('Log entries');
 await expect(editorRows).toContainText('Create or open a project to begin.');
 await expect(editorRows).toContainText('Project ready.');
 await editor.getByRole('button',{name:'Copy log',exact:true}).click();
 await expect.poll(()=>page.evaluate(async()=>(await navigator.clipboard.readText()).replace(/\r\n/g,"\n"))).toBe(await editorRows.textContent());
 await expect(editorRows).toContainText(/\[\d{4}-\d\d-\d\dT/);
 await page.keyboard.press('Escape');
 await expect(editor).toHaveCount(0);
 await expect(showEditor).toBeFocused();

 await page.evaluate(()=>{for(const m of ['Waiting','Starting.','Compress · 1 / 400','Compress · 12 / 400','Compress · 400 / 400'])window.statusQueue(m);});
 const navigation=page.getByRole('navigation',{name:'Editor menu',exact:true});
 await navigation.getByRole('button',{name:'Tools',exact:true}).click();
 await page.getByRole('menuitem',{name:'Import queue',exact:true}).click();
 const queue=page.getByRole('dialog',{name:'Import queue',exact:true});
 const showImport=queue.getByRole('button',{name:'Show import history for seascape.ply',exact:true});
 await expect(showImport).toBeVisible();
 const importStatus=queue.locator('.import-job').first().getByRole('status');
 const importBox=await importStatus.boundingBox();
 const importHistory=await showImport.boundingBox();
 assert.ok(importHistory && importBox && importHistory.x+importHistory.width<=importBox.x+1,'import history button comes before the progress text');
 await showImport.click();
 const job=page.getByRole('dialog',{name:'seascape.ply log',exact:true}),rows=job.getByLabel('Log entries');
 for(const line of ['Waiting','Starting.','Compress · 1 / 400','Compress · 400 / 400'])await expect(rows).toContainText(line);
 await expect(rows).not.toContainText('12 / 400');
 await expect(rows).not.toContainText('Only other job');
 await page.evaluate(()=>{for(let i=0;i<70;i++)window.statusQueue('Completed chunk '+i);});
 await expect(rows).toContainText('Completed chunk 69');
 const bottom=()=>rows.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop);
 await expect.poll(bottom).toBeLessThan(4);
 await rows.evaluate(el=>{el.scrollTop=0;el.dispatchEvent(new Event('scroll'));});
 await page.evaluate(()=>window.statusQueue('Imported',{state:'completed'}));
 await expect(rows).toContainText('Imported');
 await expect.poll(()=>rows.evaluate(el=>el.scrollTop)).toBe(0);
 await job.getByRole('button',{name:'Copy log',exact:true}).click();
 await expect.poll(()=>page.evaluate(async()=>(await navigator.clipboard.readText()).replace(/\r\n/g,"\n"))).toBe(await rows.textContent());
 await page.screenshot({path:path.join(out,'import-history.png')});
 await page.keyboard.press('Escape');
 await expect(job).toHaveCount(0);
 await expect(showImport).toBeFocused();
 await showImport.click();
 await expect(job.getByLabel('Log entries')).toContainText('Waiting');
 await expect.poll(bottom).toBeLessThan(4);
 await job.getByRole('button',{name:'Close',exact:true}).click();
 await page.evaluate(()=>window.statusQueue('Removed',{state:'completed',present:false}));
 await expect(showImport).toHaveCount(0);
 assert.deepEqual(errors,[]);
 console.log('PASS editor and per-job history, progress reduction, live scroll, selectable text, full copy and focus return. '+out);
}finally{await browser?.close();await server.close();}
