// The scene list (issue #42, specs/assets/plan.md T4) in the editor in a browser, with a stand-in desktop bridge
// and seven invented scenes (the mockup's harbour walk): the card number and START pill, drag with the mouse and
// Alt+Up, the row menu's items, rename in place with a name that clashes, Set as start scene, Duplicate, Delete on
// the start scene and Undo, a filtered list that does not drag, and that the controls it replaces are gone.
//   SPARK_TEST_BROWSER_CHANNEL=chrome node scripts/scene-list-check.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import {chromium,expect} from '@playwright/test';
import {createServer} from 'vite';
import {blankProject,newScene} from '../shared/project.mjs';
import {assetText} from '../src/asset-text.ts';

const t=assetText.scenes,d=assetText.deleteScene;
const out=path.resolve('test-output','scene-list-'+Date.now());
await fs.mkdir(out,{recursive:true});

// Small drawn pictures for the rows (a sky, the sea and a quay), as the starting views' screenshots.
const crcTable=Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
const crc=bytes=>{let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;};
const chunk=(type,data)=>{const head=Buffer.alloc(8);head.writeUInt32BE(data.length);head.write(type,4,'latin1');const sum=Buffer.alloc(4);sum.writeUInt32BE(crc(Buffer.concat([head.subarray(4),data])));return Buffer.concat([head,data,sum]);};
function picture([sky,sea,quay]){
 const w=96,h=66,raw=Buffer.alloc((w*3+1)*h);
 for(let y=0;y<h;y++){raw[y*(w*3+1)]=0;for(let x=0;x<w;x++){const c=y<h*.55?sky.map((v,i)=>v+(sea[i]-v)*y/h*.6):y<h*.7?quay.map(v=>v*(.7+.3*((x>>3)&1))):sea.map(v=>v*(1-.3*(y/h)));c.forEach((v,i)=>{raw[y*(w*3+1)+1+x*3+i]=Math.max(0,Math.min(255,Math.round(v)));});}}
 const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(w);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=2;
 return 'data:image/png;base64,'+Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
const palettes=[[[240,170,120],[40,70,100],[90,70,60]],[[150,170,200],[30,60,80],[120,110,100]],[[30,40,80],[10,30,50],[60,80,110]],[[200,140,90],[60,50,40],[110,80,60]],[[120,150,170],[40,70,80],[90,100,110]],[[230,190,140],[50,90,110],[70,60,60]],[[110,120,160],[30,50,70],[90,80,100]]];
const names=['Harbour Gate','Fish Market Hall','Lighthouse Gallery','Ropewalk Workshop','Customs House Steps','Dry Dock at Low Tide',"Harbour Master’s Office"];
const project=blankProject();
project.title='Harbour Heritage Walk';
project.scenes=names.map((name,i)=>{
 const id='s'+(i+1),scene=newScene(id,name,`scenes/${id}.sog`);
 scene.viewpoints[0].thumbnail=picture(palettes[i]);
 for(let v=1;v<[9,7,5,6,4,8,3][i];v++)scene.viewpoints.push({id:'v'+v,name:'View '+v,position:[v,1.7,0],rotation:[0,0,0]});
 return scene;
});
project.startScene='s1';
// Two bubbles in other scenes lead to the Harbour Gate (D6).
project.scenes[3].hotspots.push({id:'to-gate',kind:'scene',target:'s1',label:'To the gate',position:[0,1,0]});
project.scenes[5].hotspots.push({id:'back',kind:'scene',target:'s1',label:'Back to the gate',position:[0,1,0]});
project.scenes[0].hotspots.push({id:'to-market',kind:'scene',target:'s2',label:'To the fish market',position:[0,1,0]});

const server=await createServer({server:{host:'127.0.0.1',port:0,watch:{ignored:['**/test-output/**','**/release*/**']}},logLevel:'error'});
let browser;
try{
 await server.listen();
 const origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL||undefined,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const page=await (await browser.newContext({viewport:{width:1280,height:800}})).newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(project=>{
  const hosting={assetBaseUrl:'./',sceneUrls:{}};
  window.__calls={reveal:[],find:[],queue:[]};
  // The seventh scene's files are being replaced (62%; sent once the project is open, which a running import
  // would refuse); the fifth scene's files are missing.
  const queue={revision:1,paused:false,activeId:'job-7',jobs:[{id:'job-7',name:'harbour-master.ply',kind:'ply',replaceSceneId:'s7',expectedSource:'scenes/s7.sog',options:{},state:'running',progress:'Converting splats… 62%',acknowledged:false}]};
  const known={
   onImportQueue:receive=>{window.__queue=()=>receive(queue);return ()=>{};},getImportQueue:async()=>({revision:0,paused:false,activeId:null,jobs:[]}),onProgress:()=>()=>{},
   importQueueAction:async(action,id)=>{window.__calls.queue.push([action,id]);return queue;},
   openProject:async()=>({project,hosting,path:'C:\\Tours\\Harbour walk',base:location.href}),
   assetFacts:async(p,h,refs=[])=>({refs:Object.fromEntries(refs.map((ref,i)=>[ref,/s5\.sog$/.test(ref)?{bytes:null,missing:true,where:'linked',folder:'E:\\Scans 2024\\Customs house'}:{bytes:286e6+i*31e6,missing:false,where:'project',folder:'C:\\Tours\\Harbour walk\\scenes'}])),notUsed:[]}),
   revealAsset:async ref=>{window.__calls.reveal.push(ref);},
   findAsset:async ref=>{window.__calls.find.push(ref);return null;},
   listRecentProjects:async()=>[],
   getGithubState:async()=>({available:false,authenticated:false,login:''}),getPublishStatus:async()=>({current:null,state:'never',links:[]}),
  };
  window.studio=new Proxy(known,{get:(target,key)=>key in target?target[key]:typeof key==='string'&&/^on[A-Z]/.test(key)?()=>()=>{}:async()=>undefined});
 },project);
 await page.goto(origin+'/editor.html?radixBackend=webgpu-gl&diagnostics=1');
 await page.getByRole('navigation',{name:'Editor menu',exact:true}).getByRole('button',{name:'File',exact:true}).click();
 await page.getByRole('menuitem',{name:'Open project',exact:true}).click();

 const list=page.getByRole('listbox',{name:'Scenes',exact:true});
 // Every row: an option, or a group while it is being renamed (its field is then not inside an option).
 const rows=list.locator('.scene-row');
 await expect(rows).toHaveCount(7);
 const tour=()=>page.evaluate(()=>window.tourRuntime.project);
 const order=async()=>(await rows.locator('strong').allTextContents());
 const status=page.locator('.statusbar').getByRole('status');
 const announcer=list.locator('.scene-list-announcer');
 const row=name=>list.getByRole('option',{name:new RegExp('^\\d+\\. '+name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(,|$)')});
 await expect(rows).toHaveCount(7);
 await page.evaluate(()=>window.__queue());
 // The stand-in serves no scene files, so a selected scene's load ends in an error that replaces the status bar's
 // sentence: wait for it before acting, and read what the editor said from its status history.
 const select=async name=>{const loads=await row(name).getAttribute('aria-selected')!=='true';await row(name).click();if(loads)await expect(status).toContainText(name+':');};
 const said=async message=>{
  await page.getByRole('button',{name:'Show status history',exact:true}).click();
  const log=page.getByRole('dialog',{name:/status/i});
  await expect(log).toContainText(message);
  await page.keyboard.press('Escape');await expect(log).toHaveCount(0);
 };
 const undo=()=>page.locator('.workspace-toolbar').getByRole('button',{name:'Undo',exact:true}).click();

 // Rows: the visitor's number, START on the start scene, Missing and Replacing as states; accessible names S4.
 assert.deepEqual(await order(),names);
 assert.deepEqual(await rows.locator('.num').allTextContents(),['1','2','3','4','5','6','7']);
 await expect(rows.nth(0)).toHaveAttribute('aria-label',t.rowName(1,'Harbour Gate',{start:true}));
 await expect(rows.nth(0).locator('.line2')).toHaveText(t.start+t.detail(9,1));
 await expect(rows.nth(4)).toHaveAttribute('aria-label',t.rowName(5,'Customs House Steps',{missing:true}));
 await expect(rows.nth(4).locator('.line2')).toHaveText(assetText.pills.missing+t.missing);
 await expect(rows.nth(6).locator('.line2')).toHaveText(t.replacing(62));
 await expect(rows.nth(0)).toHaveAttribute('title',t.tip);
 // What the list replaces is gone: the sort drop-down, the order arrows, the inspector's buttons, the source box.
 for(const name of ['Sort scenes','Move scene up','Move scene down'])assert.equal(await page.getByLabel(name,{exact:true}).count(),0,name+' is gone');
 await select('Lighthouse Gallery');
 const inspector=page.locator('.inspector');
 await expect(inspector.getByRole('textbox',{name:'Name',exact:true})).toHaveValue('Lighthouse Gallery');
 for(const name of ['Move up','Move down','Delete scene','Relink SOGS','Replace splat…'])assert.equal(await inspector.getByRole('button',{name,exact:true}).count(),0,name+' is gone from the inspector');
 assert.equal(await page.getByLabel('Splat source / URL',{exact:true}).count(),0);
 await expect(inspector.locator('.scene-files-line')).toHaveText('s3.sog · Single-file SOG · 348 MB'+assetText.inspector.where.project);
 await expect(inspector.getByRole('button',{name:t.replaceFiles,exact:true})).toBeVisible();
 await inspector.getByRole('button',{name:'Scene properties help',exact:true}).hover();
 await expect(page.getByRole('tooltip')).toHaveText(t.inspectorNote);
 await page.mouse.move(1,1);
 await page.screenshot({path:path.join(out,'scenes.png')});

 // The menu: right-click lists exactly S7's items with their shortcuts; Show in folder reveals the scene's file.
 const box=await row('Lighthouse Gallery').boundingBox();
 await page.mouse.click(box.x+60,box.y+box.height/2,{button:'right'});
 const menu=page.getByRole('menu',{name:'Lighthouse Gallery',exact:true});
 await menu.waitFor();
 assert.deepEqual(await menu.getByRole('menuitem').evaluateAll(items=>items.map(item=>item.textContent)),[
  t.menu.rename+'F2',t.menu.setStart,t.menu.duplicate+'Ctrl+D',t.menu.moveUp+'Alt+↑',t.menu.moveDown+'Alt+↓',t.menu.replace,t.menu.reveal,t.menu.delete+'Delete']);
 await page.screenshot({path:path.join(out,'scene-menu.png')});
 await menu.getByRole('menuitem',{name:t.menu.reveal,exact:true}).click();
 assert.deepEqual(await page.evaluate(()=>window.__calls.reveal),['scenes/s3.sog']);
 // The missing scene's menu starts with Find scene files…; the replacing scene cannot be replaced again.
 // (An option's children are presentational to the accessibility tree, so the "…" button is found by its class.)
 await row('Customs House Steps').hover();
 await row('Customs House Steps').locator('.row-more').click();
 await expect(row('Customs House Steps').locator('.row-more')).toHaveAttribute('aria-label',assetText.more('Customs House Steps'));
 const missingMenu=page.getByRole('menu',{name:'Customs House Steps',exact:true});
 assert.equal(await missingMenu.getByRole('menuitem').first().textContent(),t.menu.findFiles);
 await missingMenu.getByRole('menuitem',{name:t.menu.findFiles,exact:true}).click();
 assert.deepEqual(await page.evaluate(()=>window.__calls.find),['scenes/s5.sog']);
 // Scrolled into view first: Playwright scrolls just before it clicks, and a scroll closes an open menu.
 await row("Harbour Master’s Office").scrollIntoViewIfNeeded();await page.waitForTimeout(100);
 await row("Harbour Master’s Office").click({button:'right'});
 const busyMenu=page.getByRole('menu',{name:"Harbour Master’s Office",exact:true});
 await expect(busyMenu.getByRole('menuitem',{name:t.menu.replace,exact:true})).toBeDisabled();
 await expect(busyMenu.getByRole('menuitem',{name:t.menu.replace,exact:true})).toHaveAttribute('title',t.reasons.replacing);
 await page.keyboard.press('Escape');
 await expect(busyMenu).toHaveCount(0);
 await expect(status).toContainText("Harbour Master’s Office:");

 // Drag the sixth scene to second place with the mouse: one step, the status says where; Undo puts it back.
 await list.evaluate(el=>{el.scrollTop=0;});await page.waitForTimeout(100);
 const from=await row('Dry Dock at Low Tide').boundingBox(),to=await row('Fish Market Hall').boundingBox();
 await page.mouse.move(from.x+90,from.y+from.height/2);
 await page.mouse.down();
 await page.mouse.move(from.x+90,from.y+from.height/2-10,{steps:3});
 await page.mouse.move(to.x+90,to.y+8,{steps:12});
 await expect(page.locator('.scene-drop-line')).toBeVisible();
 await expect(page.locator('.scene-drag-ghost')).toBeVisible();
 await page.screenshot({path:path.join(out,'scene-drag.png')});
 await page.mouse.up();
 await expect(page.locator('.scene-drop-line')).toHaveCount(0);
 assert.deepEqual(await order(),['Harbour Gate','Dry Dock at Low Tide','Fish Market Hall','Lighthouse Gallery','Ropewalk Workshop','Customs House Steps',"Harbour Master’s Office"]);
 assert.deepEqual((await tour()).scenes.map(s=>s.id),['s1','s6','s2','s3','s4','s5','s7']);
 await expect(status).toHaveText(t.moved('Dry Dock at Low Tide',2,7));
 await expect(announcer).toHaveText(t.drag.dropped('Dry Dock at Low Tide',2,7));
 await undo();
 assert.deepEqual(await order(),names);
 // Esc during a drag cancels it.
 const gallery=await row('Lighthouse Gallery').boundingBox();
 await page.mouse.move(gallery.x+90,gallery.y+gallery.height/2);await page.mouse.down();
 await page.mouse.move(gallery.x+90,gallery.y+gallery.height*2,{steps:8});
 await page.keyboard.press('Escape');await page.mouse.up();
 assert.deepEqual(await order(),names,'Esc cancels the drag');
 await expect(announcer).toHaveText(t.drag.cancelled('Lighthouse Gallery',3));

 // Alt+Up moves the focused scene and keeps focus on it; the move is announced (S17).
 await select('Ropewalk Workshop');
 await row('Ropewalk Workshop').focus();
 await page.keyboard.press('Alt+ArrowUp');
 assert.deepEqual((await order()).slice(2,4),['Ropewalk Workshop','Lighthouse Gallery']);
 assert.equal(await page.evaluate(()=>document.activeElement?.dataset.sceneId),'s4','focus stays on the moved row');
 await expect(announcer).toHaveText(t.announceMove('Ropewalk Workshop',3,7));
 await expect(status).toHaveText(t.moved('Ropewalk Workshop',3,7));
 await page.keyboard.press('Alt+ArrowDown');
 assert.deepEqual(await order(),names);
 // Arrows move the selection with focus.
 await page.keyboard.press('ArrowDown');
 assert.equal(await page.evaluate(()=>document.activeElement?.dataset.sceneId),'s5');
 await expect(row('Customs House Steps')).toHaveAttribute('aria-selected','true');

 // F2: a name another scene has shows S12 and keeps the field; Enter with a new name renames.
 await select('Fish Market Hall');
 await page.keyboard.press('F2');
 const field=list.getByRole('textbox',{name:t.menu.rename,exact:true});
 await expect(field).toBeFocused();
 await expect(list.getByRole('group',{name:t.rowName(2,'Fish Market Hall'),exact:true}).getByRole('textbox')).toBeFocused();
 await expect(list.getByRole('option')).toHaveCount(6);
 await field.fill('lighthouse gallery');
 await page.keyboard.press('Enter');
 await expect(list.getByRole('alert')).toHaveText(t.clash('Lighthouse Gallery'));
 await expect(field).toBeVisible();
 await page.screenshot({path:path.join(out,'scene-rename.png')});
 await field.fill('  ');
 await page.keyboard.press('Enter');
 await expect(list.getByRole('alert')).toHaveText(t.emptyName);
 await field.fill('Fish Market');
 await page.keyboard.press('Enter');
 await expect(field).toHaveCount(0);
 await expect(rows.nth(1).locator('strong')).toHaveText('Fish Market');
 await expect(status).toHaveText(assetText.messages.renamed('Fish Market'));
 assert.equal(await page.evaluate(()=>document.activeElement?.dataset.sceneId),'s2');
 await page.keyboard.press('F2');await page.keyboard.press('Escape');
 await expect(rows.nth(1).locator('strong')).toHaveText('Fish Market');
 await undo();
 await expect(rows.nth(1).locator('strong')).toHaveText('Fish Market Hall');

 // Set as start scene moves the START pill; Tour settings has no Starting scene field, only S19.
 await select('Fish Market Hall');
 await row('Fish Market Hall').click({button:'right'});
 await page.getByRole('menuitem',{name:t.menu.setStart,exact:true}).click();
 await expect(rows.nth(1)).toHaveAttribute('aria-label',t.rowName(2,'Fish Market Hall',{start:true}));
 await expect(rows.nth(0).locator('.scene-pill')).toHaveCount(0);
 await expect(status).toHaveText(t.started('Fish Market Hall'));
 assert.equal((await tour()).startScene,'s2');
 await row('Fish Market Hall').click({button:'right'});
 await expect(page.getByRole('menuitem',{name:t.menu.setStart,exact:true})).toBeDisabled();
 await expect(page.getByRole('menuitem',{name:t.menu.setStart,exact:true})).toHaveAttribute('title',t.reasons.isStart);
 await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Tour settings',exact:true}).first().click();
 assert.equal(await page.getByLabel('Starting scene',{exact:true}).count(),0,'no Starting scene field');
 await page.getByRole('button',{name:'Tour settings help',exact:true}).click();
 await expect(page.getByRole('tooltip')).toContainText(t.startNote);
 await page.screenshot({path:path.join(out,'tour-settings.png')});
 await page.getByRole('button',{name:'Close settings',exact:true}).click();
 await expect(page.locator('.modal-shade')).toHaveCount(0);
 await undo();
 await expect(rows.nth(0)).toHaveAttribute('aria-label',t.rowName(1,'Harbour Gate',{start:true}));

 // Duplicate (Ctrl+D) puts "{name} copy" right after the original, in rename mode, sharing its scene files.
 await select('Lighthouse Gallery');
 await page.keyboard.press('Control+d');
 await expect(rows).toHaveCount(8);
 await expect(field).toHaveValue(t.copyName('Lighthouse Gallery'));
 await expect(field).toBeFocused();
 let scenes=(await tour()).scenes;
 assert.equal(scenes[3].name,'Lighthouse Gallery copy');
 assert.equal(scenes[3].source,scenes[2].source,'the copy uses the same scene files');
 await page.keyboard.press('Enter');
 await expect(rows.nth(3)).toHaveAttribute('aria-label',t.rowName(4,'Lighthouse Gallery copy'));
 await said(t.duplicated('Lighthouse Gallery'));
 await undo();
 await expect(rows).toHaveCount(7);

 // Delete on the start scene: D4 names the next scene, D6 the bubbles that lead here; it becomes the start; Undo.
 await select('Harbour Gate');
 await page.keyboard.press('Delete');
 const dialog=page.getByRole('dialog',{name:d.headline('Harbour Gate'),exact:true});
 await expect(dialog).toBeVisible();
 await expect(dialog.getByRole('button',{name:d.keep,exact:true})).toBeFocused();
 await expect(dialog).toContainText(d.sentence(9,1));
 await expect(dialog).toContainText(d.start('Fish Market Hall').replace(': ',': '));
 await expect(dialog.locator('li')).toHaveText(['Ropewalk Workshop › “Go to Scene: Harbour Gate”','Dry Dock at Low Tide › “Go to Scene: Harbour Gate”'],'the bubbles as the Bubbles tab names them');
 await expect(dialog).toContainText(d.files);
 await page.screenshot({path:path.join(out,'scene-delete.png')});
 await page.keyboard.press('Escape');
 await expect(dialog).toHaveCount(0);
 await expect(rows).toHaveCount(7);
 await expect.poll(()=>page.evaluate(()=>document.activeElement?.dataset.sceneId),{message:'Keep returns focus to the row'}).toBe('s1');
 await page.keyboard.press('Delete');
 await dialog.getByRole('button',{name:d.confirm,exact:true}).click();
 await expect(rows).toHaveCount(6);
 await expect(rows.nth(0)).toHaveAttribute('aria-label',t.rowName(1,'Fish Market Hall',{start:true}));
 await said(d.deleted('Harbour Gate'));
 assert.equal((await tour()).startScene,'s2');
 assert.equal((await tour()).scenes.find(s=>s.id==='s4').hotspots.length,0,'the bubble that led there goes');
 await undo();
 await expect(rows).toHaveCount(7);
 await expect(rows.nth(0)).toHaveAttribute('aria-label',t.rowName(1,'Harbour Gate',{start:true}));
 scenes=(await tour()).scenes;
 assert.equal((await tour()).startScene,'s1');
 assert.equal(scenes.find(s=>s.id==='s4').hotspots.length,1);
 // Deleting a scene being replaced stops the replacement (D7).
 await select("Harbour Master’s Office");
 await page.keyboard.press('Delete');
 await expect(page.getByRole('dialog')).toContainText(d.replacing);
 await page.getByRole('dialog').getByRole('button',{name:d.confirm,exact:true}).click();
 assert.deepEqual(await page.evaluate(()=>window.__calls.queue),[['cancel','job-7']]);
 await undo();
 await expect(rows).toHaveCount(7);

 // A filtered list keeps the tour's numbers and cannot be dragged.
 await page.getByLabel('Search scenes',{exact:true}).fill('ha');
 await expect(rows).toHaveCount(3);
 assert.deepEqual(await rows.locator('.num').allTextContents(),['1','2','7']);
 await expect(rows.nth(0)).toHaveAttribute('title',t.tipFiltered);
 const first=await rows.nth(0).boundingBox(),last=await rows.nth(2).boundingBox();
 await page.mouse.move(first.x+90,first.y+first.height/2);await page.mouse.down();
 await page.mouse.move(last.x+90,last.y+last.height-2,{steps:10});
 assert.equal(await page.locator('.scene-drop-line').count(),0,'no drop line while filtered');
 await page.mouse.up();
 assert.deepEqual(await page.evaluate(()=>window.tourRuntime.project.scenes.map(s=>s.id)),['s1','s2','s3','s4','s5','s6','s7']);
 await page.getByLabel('Search scenes',{exact:true}).fill('');

 assert.deepEqual(errors,[],'no page errors');
 console.log('scene list check ok; pictures in '+out);
}finally{await browser?.close();await server.close();}
