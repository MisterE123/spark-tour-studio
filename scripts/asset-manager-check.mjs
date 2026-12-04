// Editor in a browser with a stand-in desktop bridge (no Electron): the Assets tab and the Asset inspector of issue #42
// (specs/assets/README.md section 4, plan.md T5). An invented harbour walk: an object used by three bubbles, a logo
// used as logo and browser icon, a missing linked picture, a 148 MB object, two files no part of the tour uses.
//   SPARK_TEST_BROWSER_CHANNEL=chrome node scripts/asset-manager-check.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {chromium,expect} from '@playwright/test';
import {createServer} from 'vite';
import {blankProject,newScene,ProjectSchema} from '../shared/project.mjs';
import {assetText} from '../src/asset-text.ts';

const MB=1e6;
const LENS='imports/a1/lighthouse-lens.sog',LENS_NEW='imports/b2/lighthouse-lens-cleaned.sog',TELESCOPE='imports/a2/brass-telescope.sog',TIDE='imports/a3/tide-table-1902.png';
const CREST='media/0b7c9a52-5f4e-4a43-9d7a-3c1f2b8e6d10.png',COVER='media/harbour-at-dawn.jpg',GULLS='imports/a4/gulls-and-rigging.mp3';
const SKETCH='media/old-quay-sketch.jpg',ANCHOR='imports/a5/anchor-old-scan.sog';

function tour(){
 const p=blankProject();
 p.title='Harbour Heritage Walk';
 const scenes=[['s1','Lighthouse Gallery'],['s2','Harbour Gate'],['s3','Harbour Master’s Office']];
 for(const [id,name] of scenes)p.scenes.push(newScene(id,name,`imports/scene-${id}/${id}.sog`));
 p.startScene='s1';
 const bubble=(scene,id,label,page)=>p.scenes.find(s=>s.id===scene).hotspots.push({id,label,position:[0,1,0],kind:'page',target:page,createdAt:1});
 const object=(id,title,ref)=>p.pages.push({id,title,html:'',blocks:[{type:'text',text:'The story.',url:''}],objectSog:ref});
 object('p1','The lens',LENS);object('p2','Light from the sea',LENS);object('p3','Lens on loan',LENS);object('p4','Brass telescope',TELESCOPE);
 p.pages.push({id:'p5',title:'Tide table',html:'',blocks:[{type:'image',text:'Tide table, 1902',url:TIDE}]});
 bubble('s1','b1','The lens','p1');bubble('s2','b2','Light from the sea','p2');bubble('s3','b3','Lens on loan','p3');bubble('s1','b4','Brass telescope','p4');bubble('s2','b5','Tide table','p5');
 p.scenes[2].audio={source:GULLS,loop:true,volume:.8};
 p.cover=COVER;p.branding={logo:CREST,favicon:CREST};
 p.assetNames={[CREST]:'Harbour crest',[TIDE]:'Tide table, 1902'};
 return ProjectSchema.parse(p);
}
// What the disk holds (the stand-in for asset:facts). Scene files are not assets; they are listed so nothing calls them missing.
const disk={
 [LENS]:{bytes:38.4*MB,where:'linked',folder:'D:\\Scans\\Objects'},[TELESCOPE]:{bytes:148*MB,where:'linked',folder:'D:\\Scans\\Objects'},
 [TIDE]:{bytes:3.8*MB,where:'linked',folder:'D:\\Archive\\Tide tables',missing:true},[CREST]:{bytes:41e3,where:'project'},[COVER]:{bytes:2.4*MB,where:'project'},
 [GULLS]:{bytes:5.2*MB,where:'linked',folder:'D:\\Sounds'},[SKETCH]:{bytes:922e3,where:'project'},[ANCHOR]:{bytes:22*MB,where:'linked',folder:'D:\\Scans\\Old'},
 [LENS_NEW]:{bytes:31.2*MB,where:'linked',folder:'D:\\Scans\\Objects'},
 ...Object.fromEntries(['s1','s2','s3'].map(id=>[`imports/scene-${id}/${id}.sog`,{bytes:900*MB,where:'linked',folder:'D:\\Scans',scene:true}])),
};

const out=path.resolve('test-output','asset-manager-'+Date.now());
await fs.mkdir(out,{recursive:true});
const server=await createServer({server:{host:'127.0.0.1',port:0,watch:{ignored:['**/test-output/**','**/release*/**']}},logLevel:'error'});
let browser;
try{
 await server.listen();
 const origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL||undefined,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const context=await browser.newContext({viewport:{width:1280,height:800}});
 const page=await context.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('dialog',dialog=>void dialog.accept());
 await page.addInitScript(({project,disk,later})=>{
  const hosting={assetBaseUrl:'./',sceneUrls:{}};
  window.__disk=disk;window.__publishTo='cloudflare';window.__trash=[];window.__reveal=[];window.__nextAdd=[];window.__many=0;window.__project=project;
  // As the desktop: every string of the tour (not the keys of assetNames) protects the file it names.
  const used=p=>JSON.stringify({...p,assetNames:undefined});
  const notUsed=p=>{
   const text=used(p),out=[];
   for(const [ref,file] of Object.entries(window.__disk))if(!file.scene&&!file.gone&&!later.includes(ref)&&!text.includes(ref))out.push({ref,unit:ref,bytes:file.bytes,missing:!!file.missing,where:file.where,folder:file.folder});
   for(let i=0;i<window.__many;i++)out.push({ref:`media/generated-${String(i).padStart(3,'0')}.png`,unit:`media/generated-${i}.png`,bytes:1e5+i,missing:false,where:'project'});
   return out;
  };
  const known={
   onImportQueue:()=>()=>{},getImportQueue:async()=>({revision:0,paused:false,activeId:null,jobs:[]}),onProgress:()=>()=>{},
   listRecentProjects:async()=>[],
   openProject:async()=>({project:window.__project,hosting,path:'C:\\Tours\\Harbour walk '+(++window.__opened),base:location.href}),
   getPublishStatus:async()=>({current:window.__publishTo,state:'in-sync',links:[]}),
   assetFacts:async p=>{
    const text=used(p),refs={};
    for(const [ref,file] of Object.entries(window.__disk))if(text.includes(ref)&&!file.gone)refs[ref]={bytes:file.missing?null:file.bytes,missing:!!file.missing,where:file.where,folder:file.folder};
    return {refs,notUsed:notUsed(p)};
   },
   revealAsset:async ref=>{window.__reveal.push(ref);},
   trashAssets:async(p,h,refs,keep)=>{window.__trash.push({refs,keep});const deleted=refs.filter(ref=>!keep.includes(ref));for(const ref of deleted)window.__disk[ref].gone=true;return {deleted,forgotten:deleted.filter(r=>r.startsWith('imports/')),kept:refs.filter(ref=>keep.includes(ref)),failed:[],bytes:deleted.filter(r=>r.startsWith('media/')).reduce((s,r)=>s+window.__disk[r].bytes,0)};},
   addAssets:async kinds=>{window.__addKinds=kinds;const next=window.__nextAdd;window.__nextAdd=[];return next;},
   findAsset:async ref=>{window.__disk[ref].missing=false;window.__disk[ref].folder+=' (moved)';return {ref,same:false,fact:{bytes:window.__disk[ref].bytes,missing:false,where:'linked',folder:window.__disk[ref].folder}};},
  };
  window.__opened=0;
  window.studio=new Proxy(known,{get:(target,key)=>key in target?target[key]:typeof key==='string'&&/^on[A-Z]/.test(key)?()=>()=>{}:async()=>undefined});
 },{project:tour(),disk,later:[LENS_NEW]});
 await page.goto(origin+'/editor.html?radixBackend=webgpu-gl');
 const status=page.locator('.statusbar').getByRole('status');
 const open=async()=>{
  await page.getByRole('navigation',{name:'Editor menu',exact:true}).getByRole('button',{name:'File',exact:true}).click();
  await page.getByRole('menuitem',{name:'Open project',exact:true}).click();
  await expect(page.locator('.project-name')).toContainText('Saved project');
 };
 await open();
 const browserPanel=page.locator('aside.scene-sidebar'),inspector=page.locator('aside.inspector');
 await browserPanel.getByRole('tab',{name:assetText.tab,exact:true}).click();
 const list=browserPanel.getByRole('listbox',{name:assetText.tab,exact:true});
 const row=name=>list.getByRole('option').filter({has:page.locator('strong',{hasText:new RegExp('^'+name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$')})});
 const heads=()=>browserPanel.locator('.asset-group-head').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label')));

 // Groups, counts and chips: the tour's files by kind; the two files no part of the tour uses are under Not used.
 await expect(row('lighthouse-lens')).toContainText('38.4 MB · 3 places');
 assert.deepEqual(await heads(),[assetText.groupToggle('objects',3,true),assetText.groupToggle('images',4,true),assetText.groupToggle('sounds',1,true)]);
 assert.deepEqual(await browserPanel.locator('.asset-chips button').allTextContents(),[assetText.chips.all,assetText.chips.notUsed(2),assetText.chips.missing(1)]);
 await expect(browserPanel.locator('.browser-count')).toHaveText(assetText.count(8,8));
 await expect(row('Harbour crest')).toContainText('41 KB · 2 places');
 await expect(row('Tide table, 1902').locator('.pill.missing')).toHaveText(assetText.pills.missing);
 // Cloudflare: no size warning in the list.
 assert.equal(await list.locator('.pill.large').count(),0,'no GitHub warning when the tour publishes to Cloudflare');
 await expect(row('anchor-old-scan')).toContainText('22 MB · Not used');

 // The Asset inspector: facts, state, Used in.
 await row('lighthouse-lens').click();
 await expect(inspector.getByRole('heading',{name:'lighthouse-lens',exact:true})).toBeVisible();
 await expect(inspector.locator('.asset-facts')).toContainText('Object (.sog)');
 await expect(inspector.locator('.asset-facts')).toContainText(assetText.inspector.where.linked('D:\\Scans\\Objects'));
 await expect(inspector).toContainText(assetText.inspector.used(3));
 await expect(inspector).toContainText(assetText.inspector.object);
 const usedIn=inspector.locator('.asset-used-in button');
 assert.deepEqual(await usedIn.evaluateAll(b=>b.map(x=>x.getAttribute('aria-label'))),[
  assetText.inspector.goTo(assetText.places.bubble('Lighthouse Gallery','The lens')),
  assetText.inspector.goTo(assetText.places.bubble('Harbour Gate','Light from the sea')),
  assetText.inspector.goTo(assetText.places.bubble('Harbour Master’s Office','Lens on loan'))]);
 await page.screenshot({path:path.join(out,'assets.png')});

 // The row menu: right-click lists A34-A38 for an asset in use.
 await row('lighthouse-lens').click({button:'right'});
 const menu=page.getByRole('menu',{name:'lighthouse-lens',exact:true});
 assert.deepEqual(await menu.getByRole('menuitem').evaluateAll(items=>items.map(i=>i.getAttribute('aria-label'))),[assetText.menu.rename,assetText.menu.replace,assetText.menu.showUses,assetText.menu.reveal,assetText.menu.remove]);
 await page.screenshot({path:path.join(out,'asset-menu.png')});
 await menu.getByRole('menuitem',{name:assetText.menu.reveal,exact:true}).click();
 assert.deepEqual(await page.evaluate(()=>window.__reveal),[LENS]);

 // Used in → the second bubble: the Bubbles tab with that bubble, the Bubble inspector.
 await inspector.getByRole('button',{name:assetText.inspector.goTo(assetText.places.bubble('Harbour Gate','Light from the sea')),exact:true}).click();
 await expect(browserPanel.getByRole('tab',{name:'Bubbles',exact:true})).toHaveAttribute('aria-selected','true');
 await expect(inspector.locator('.inspector-tabs .active')).toHaveText('Bubble');
 await expect(inspector.getByRole('heading',{name:'Light from the sea',exact:true})).toBeVisible();
 await expect(page.locator('.workspace-toolbar')).toContainText('Harbour Gate');
 // Back to Assets: the tab kept its selection.
 await browserPanel.getByRole('tab',{name:assetText.tab,exact:true}).click();
 await expect(row('lighthouse-lens')).toHaveAttribute('aria-selected','true');
 await inspector.getByRole('button',{name:assetText.inspectorTab,exact:true}).click();

 // Remove from tour: the confirmation names the three places; the object is then Not used; Undo puts it back in all three.
 await inspector.getByRole('button',{name:assetText.inspector.buttons.remove,exact:true}).click();
 const removeDialog=page.getByRole('dialog',{name:assetText.remove.headline('lighthouse-lens'),exact:true});
 await expect(removeDialog).toContainText(assetText.remove.sentence(3));
 assert.deepEqual(await removeDialog.locator('.asset-place-list li').allInnerTexts(),[
  assetText.remove.line('object',assetText.places.bubble('Lighthouse Gallery','The lens')),
  assetText.remove.line('object',assetText.places.bubble('Harbour Gate','Light from the sea')),
  assetText.remove.line('object',assetText.places.bubble('Harbour Master’s Office','Lens on loan'))]);
 await expect(removeDialog.getByRole('button',{name:assetText.remove.keep,exact:true})).toBeFocused();
 await page.screenshot({path:path.join(out,'asset-remove.png')});
 await removeDialog.getByRole('button',{name:assetText.remove.confirm,exact:true}).click();
 await expect(status).toHaveText(assetText.messages.removed('lighthouse-lens',3));
 await expect(row('lighthouse-lens')).toContainText('38.4 MB · Not used');
 await expect(inspector).toContainText(assetText.inspector.undoKeeps);
 await expect(inspector.getByRole('button',{name:assetText.inspector.buttons.delete,exact:true})).toBeDisabled();
 await expect(browserPanel.locator('.asset-chips button')).toHaveText([assetText.chips.all,assetText.chips.notUsed(3),assetText.chips.missing(1)]);

 // Delete all not used: the object Undo can still bring back is kept (sent in `keep`); the two others are deleted.
 await browserPanel.getByRole('button',{name:assetText.chips.notUsed(3),exact:true}).click();
 await browserPanel.getByRole('button',{name:assetText.deleteAllUnused,exact:true}).click();
 const deleteDialog=page.getByRole('dialog',{name:assetText.del.headlineMany(2),exact:true});
 await expect(deleteDialog).toContainText(assetText.del.kept(1));
 await expect(deleteDialog).toContainText(assetText.del.linked(1));
 await expect(deleteDialog).toContainText(assetText.del.sentence(922e3));
 await expect(deleteDialog.getByRole('button',{name:assetText.del.keep(3),exact:true})).toBeFocused();
 await page.screenshot({path:path.join(out,'delete-all.png')});
 await deleteDialog.getByRole('button',{name:assetText.del.confirm(2),exact:true}).click();
 await expect(status).toHaveText(assetText.messages.deleted(2,922e3));
 const trash=await page.evaluate(()=>window.__trash);
 assert.equal(trash.length,1);
 assert.deepEqual([...trash[0].refs].sort(),[ANCHOR,SKETCH].sort(),'only files no Undo step uses are sent');
 assert.ok(trash[0].keep.includes(LENS),'the object Undo can bring back is in keep');
 await expect(row('anchor-old-scan')).toHaveCount(0);

 // Undo: the object is back in all three bubbles.
 await page.getByRole('button',{name:'Undo',exact:true}).click();
 await browserPanel.getByRole('button',{name:assetText.chips.all,exact:true}).click();
 await expect(row('lighthouse-lens')).toContainText('38.4 MB · 3 places');
 await expect(browserPanel.locator('.asset-chips button')).toHaveText([assetText.chips.all,assetText.chips.missing(1)]);

 // Rename in place: F2; a name another object has is refused (A42) and the field stays; a new name is one Undo step.
 await row('lighthouse-lens').click();
 await row('lighthouse-lens').press('F2');
 const field=list.getByRole('textbox',{name:assetText.menu.rename,exact:true});
 await expect(field).toBeFocused();
 await field.fill('Brass-Telescope');
 await field.press('Enter');
 await expect(list.getByRole('alert')).toHaveText(assetText.messages.clash(assetText.kinds.object,'Brass-Telescope'));
 await expect(field).toBeVisible();
 await page.screenshot({path:path.join(out,'rename-collide.png')});
 await field.fill('Lighthouse lens');
 await field.press('Enter');
 await expect(status).toHaveText(assetText.messages.renamed('Lighthouse lens'));
 await expect(row('Lighthouse lens')).toBeFocused();

 // Replace: every place points at the new file; the old file is listed Not used as "(old file)"; Undo puts it back.
 await page.evaluate(ref=>{window.__nextAdd=[{ref,name:'lighthouse-lens-cleaned'}];},LENS_NEW);
 await inspector.getByRole('button',{name:assetText.inspector.buttons.replace,exact:true}).click();
 await expect(status).toHaveText(assetText.messages.replaced('Lighthouse lens',3));
 assert.deepEqual(await page.evaluate(()=>window.__addKinds),['object']);
 await expect(row('Lighthouse lens')).toContainText('31.2 MB · 3 places');
 await expect(row(assetText.messages.oldFile('lighthouse-lens'))).toContainText('38.4 MB · Not used');
 await expect(inspector.getByRole('heading',{name:'Lighthouse lens',exact:true})).toBeVisible();
 await page.screenshot({path:path.join(out,'replaced.png')});
 await page.getByRole('button',{name:'Undo',exact:true}).click();
 await expect(row('Lighthouse lens')).toContainText('38.4 MB · 3 places');

 // A missing file: the Missing chip shows it; the inspector says where it was and offers Find file….
 await browserPanel.getByRole('button',{name:assetText.chips.missing(1),exact:true}).click();
 await row('Tide table, 1902').click();
 await expect(inspector.locator('.asset-state.missing')).toContainText(assetText.inspector.missing('D:\\Archive\\Tide tables'));
 await expect(inspector.getByRole('button',{name:assetText.inspector.buttons.reveal,exact:true})).toBeDisabled();
 await page.screenshot({path:path.join(out,'missing.png')});
 await inspector.getByRole('button',{name:assetText.inspector.findFile,exact:true}).click();
 await expect(status).toHaveText(assetText.messages.found('Tide table, 1902'));
 await expect(browserPanel.locator('.asset-chips button')).toHaveText([assetText.chips.all]);

 // Too large for GitHub: only when the tour publishes to GitHub.
 await page.evaluate(()=>{window.__publishTo='github';});
 await open();
 await browserPanel.getByRole('tab',{name:assetText.tab,exact:true}).click();
 await expect(row('brass-telescope').locator('.pill.large')).toHaveText(assetText.pills.tooLarge);
 await row('brass-telescope').click();
 await expect(inspector.locator('.asset-state.large')).toHaveText(assetText.inspector.tooLarge(148*MB));
 await page.screenshot({path:path.join(out,'large.png')});

 // Add files: they arrive under Not used, selected.
 await page.evaluate(()=>{window.__disk['media/net-loft.jpg']={bytes:2.9e6,where:'project'};window.__nextAdd=[{ref:'media/net-loft.jpg',name:'Net loft interior'}];});
 await browserPanel.getByRole('button',{name:assetText.add,exact:true}).click();
 await expect(status).toHaveText(assetText.messages.added(1));
 await expect(row('Net loft interior')).toHaveAttribute('aria-selected','true');
 await expect(browserPanel.locator('.asset-chips button.active')).toHaveText(assetText.chips.notUsed(1));
 assert.equal(await page.evaluate(()=>window.__addKinds),undefined,'Add files offers every kind');

 // Keyboard: one tab stop; arrows move the selection; Home/End.
 await browserPanel.getByRole('button',{name:assetText.chips.all,exact:true}).click();
 await row('brass-telescope').focus();
 await page.keyboard.press('Home');
 await expect(list.getByRole('option').first()).toBeFocused();
 await page.keyboard.press('ArrowDown');
 await expect(list.getByRole('option').nth(1)).toHaveAttribute('aria-selected','true');
 assert.equal(await list.locator('[role=option][tabindex="0"]').count(),1,'one tab stop in the list');

 // 240 assets: the tab renders them in under 300 ms.
 await page.evaluate(()=>{window.__many=240;});
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await browserPanel.getByRole('tab',{name:'Scenes',exact:true}).click();
 await browserPanel.getByRole('tab',{name:assetText.tab,exact:true}).click();
 await browserPanel.getByRole('button',{name:assetText.chips.notUsed(241),exact:true}).click();
 await browserPanel.getByRole('tab',{name:'Scenes',exact:true}).click();
 const ms=await page.evaluate(async label=>{
  const tab=[...document.querySelectorAll('.browser-tabs [role=tab]')].find(t=>t.textContent===label);
  const start=performance.now();tab.click();
  await new Promise(r=>requestAnimationFrame(()=>r()));
  const rows=document.querySelectorAll('.asset-list [role=option]').length;
  return {ms:performance.now()-start,rows};
 },assetText.tab);
 assert.ok(ms.rows>=240,'240 rows: '+ms.rows);
 assert.ok(ms.ms<300,'240 rows in '+Math.round(ms.ms)+' ms');
 await page.screenshot({path:path.join(out,'many.png')});

 assert.deepEqual(errors,[],'no page errors');
 console.log(`asset manager check ok (240 rows in ${Math.round(ms.ms)} ms); pictures in ${out}`);
}finally{await browser?.close();await server.close();}
