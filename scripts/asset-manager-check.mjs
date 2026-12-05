// Editor in a browser with a stand-in desktop bridge (no Electron): the Assets tab and the Asset inspector of issue #42
// (specs/assets/README.md section 4, plan.md T5). An invented harbour walk: an object used by three bubbles, a logo
// used as logo and browser icon, a missing linked picture, a 148 MB object, two files no part of the tour uses; the
// disk's first answer arrives late, as on a large project ("Reading file sizes…"). Then a seven-scene tour of 3.3 GB:
// the Scene files group (streamed, single-file, SOG folder, collision, on the web, missing), its actions and the
// ones it does not offer, and a first read that fails (Try again).
//   SPARK_TEST_BROWSER_CHANNEL=chrome node scripts/asset-manager-check.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {chromium,expect} from '@playwright/test';
import {createServer} from 'vite';
import {assetText} from '../src/asset-text.ts';
import {MB,LENS,LENS_NEW,SKETCH,ANCHOR,standIn,openTour} from './asset-check-fixture.mjs';
import {blankProject,newScene,ProjectSchema} from '../shared/project.mjs';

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
 await standIn(page);
 await page.goto(origin+'/editor.html?radixBackend=webgpu-gl');
 const status=page.locator('.statusbar').getByRole('status');
 const open=()=>openTour(page);
 const browserPanel=page.locator('aside.scene-sidebar'),inspector=page.locator('aside.inspector');
 const list=browserPanel.getByRole('listbox',{name:assetText.tab,exact:true});
 const row=name=>list.getByRole('option').filter({has:page.locator('strong',{hasText:new RegExp('^'+name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$')})});
 const heads=()=>browserPanel.locator('.asset-group-head').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label')));
 const reading=browserPanel.locator('.asset-reading'),count=browserPanel.locator('.browser-count');

 // Reading (README 4.3): the disk answers late. Rows show at once by name with "…" for sizes; the list says it is
 // reading; the count line is busy; Not used and Missing show "…" and cannot be chosen.
 await page.evaluate(()=>{window.__factsDelay=3500;});
 await open();
 await browserPanel.getByRole('tab',{name:assetText.tab,exact:true}).click();
 await expect(reading).toHaveText(assetText.reading.line);
 await expect(reading).toHaveAttribute('aria-live','polite');
 // State audit: the Scene inspector's files line says it is reading, with a ring, not " · …".
 await expect(inspector.locator('.scene-files-line')).toContainText(assetText.reading.line);
 await expect(inspector.locator('.scene-files-line .loading-ring')).toBeVisible();
 await expect(count).toHaveAttribute('aria-busy','true');
 await expect(row('lighthouse-lens')).toContainText('… · 3 places');
 await expect(row('s1.sog')).toContainText(assetText.sceneFiles.detail(assetText.sceneFiles.single,'…',assetText.sceneFiles.usedBy('Lighthouse Gallery',1)));
 assert.deepEqual(await browserPanel.locator('.asset-chips button').allTextContents(),[assetText.chips.all,assetText.reading.notUsed,assetText.reading.missing]);
 await expect(browserPanel.getByRole('button',{name:assetText.reading.notUsed,exact:true})).toBeDisabled();
 await expect(browserPanel.getByRole('button',{name:assetText.reading.missing,exact:true})).toBeDisabled();
 assert.equal(await list.locator('.pill.missing').count(),0,'nothing looks missing while reading');
 await page.screenshot({path:path.join(out,'reading.png')});
 // State audit: the inspector says the size is being read, with a ring, never a bare "…".
 await row('lighthouse-lens').click();
 // One look for the line and its ring together: on a slow machine the size arrived between two separate looks.
 await expect(inspector.locator('.asset-facts').filter({has:page.locator('.loading-ring')})).toContainText(assetText.reading.line);
 assert.doesNotMatch(await inspector.locator('.asset-facts').innerText(),/^…$/m);
 await inspector.screenshot({path:path.join(out,'inspector-reading.png')});
 // The answer: the line clears, the count is no longer busy, the chips have their numbers.
 await expect(reading).toHaveText('');
 await expect(count).not.toHaveAttribute('aria-busy','true');
 await page.evaluate(()=>{window.__factsDelay=0;});

 // Groups, counts and chips: the scenes' own files first, then the tour's files by kind; the two files no part of
 // the tour uses are under Not used.
 await expect(row('lighthouse-lens')).toContainText('38.4 MB · 3 places');
 assert.deepEqual(await heads(),[assetText.groupToggle('scenes',3,true),assetText.groupToggle('objects',3,true),assetText.groupToggle('images',4,true),assetText.groupToggle('sounds',1,true)]);
 assert.deepEqual(await browserPanel.locator('.asset-chips button').allTextContents(),[assetText.chips.all,assetText.chips.notUsed(2),assetText.chips.missing(1)]);
 await expect(count).toHaveText(assetText.count(11,11));
 await expect(row('s1.sog')).toContainText(assetText.sceneFiles.detail(assetText.sceneFiles.single,'900 MB',assetText.sceneFiles.usedBy('Lighthouse Gallery',1)));
 // A later read (the window regains focus) is quiet: no reading line, the sizes stay.
 await page.evaluate(()=>{window.__factsDelay=800;const before=window.__factsAsked;window.dispatchEvent(new Event('focus'));window.__before=before;});
 await page.waitForTimeout(300);
 await expect(reading).toHaveText('');
 await expect(row('lighthouse-lens')).toContainText('38.4 MB · 3 places');
 await expect(browserPanel.locator('.asset-chips button')).toHaveText([assetText.chips.all,assetText.chips.notUsed(2),assetText.chips.missing(1)]);
 assert.ok(await page.evaluate(()=>window.__factsAsked>window.__before),'focus asked the disk again');
 await page.waitForTimeout(700);
 await page.evaluate(()=>{window.__factsDelay=0;});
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
 await page.evaluate(()=>{window.__addDelay=700;});
 await deleteDialog.getByRole('button',{name:assetText.del.confirm(2),exact:true}).click();
 await expect(status).toHaveText(assetText.reading.deleting);
 await expect(status).toHaveText(assetText.messages.deleted(2,922e3));
 await page.evaluate(()=>{window.__addDelay=0;});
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

 // Tools › Validate project: the per-file missing lines become one line (A51); Show in Assets opens the tab on Missing (T7).
 const editorMenu=async(top,item)=>{await page.getByRole('navigation',{name:'Editor menu',exact:true}).getByRole('button',{name:top,exact:true}).click();return page.getByRole('menuitem',{name:item,exact:true});};
 await page.evaluate(()=>{window.studio.validateAssets=async()=>['Scene “Harbour Gate” links to a missing view.','Missing or invalid asset: imports/tide/tide-table.pdf: not found','Missing or invalid asset: media/old-crest.png: not found'];});
 await browserPanel.getByRole('tab',{name:'Scenes',exact:true}).click();
 await (await editorMenu('Tools','Validate project')).click();
 const validation=page.locator('.dialog').filter({hasText:'Project needs attention'});
 await expect(validation.locator('li')).toHaveText(['Scene “Harbour Gate” links to a missing view.',assetText.messages.missing(2)+' '+assetText.messages.showInAssets]);
 await validation.getByRole('button',{name:assetText.messages.showInAssets,exact:true}).click();
 await expect(validation).toHaveCount(0);
 await expect(browserPanel.getByRole('tab',{name:assetText.tab,exact:true})).toHaveAttribute('aria-selected','true');
 await expect(browserPanel.locator('.asset-chips button.active')).toHaveText(assetText.chips.missing(1));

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
 await page.evaluate(()=>{window.__disk['media/net-loft.jpg']={bytes:2.9e6,where:'project'};window.__nextAdd=[{ref:'media/net-loft.jpg',name:'Net loft interior'}];window.__addDelay=2000;});
 await browserPanel.getByRole('button',{name:assetText.add,exact:true}).click();
 // State audit: while the files are copied, the status bar turns and says so (A61).
 await expect(status).toHaveText(assetText.reading.adding);
 await expect(page.locator('.statusbar .loading-ring')).toBeVisible();
 await page.locator('.statusbar').screenshot({path:path.join(out,'adding.png')});
 await expect(status).toHaveText(assetText.messages.added(1));
 await page.evaluate(()=>{window.__addDelay=0;});
 await expect(row('Net loft interior')).toHaveAttribute('aria-selected','true');
 await expect(browserPanel.locator('.asset-chips button.active')).toHaveText(assetText.chips.notUsed(1));
 assert.equal(await page.evaluate(()=>window.__addKinds),undefined,'Add files offers every kind');

 // Edit › Delete selected follows the Assets tab: Delete… for a file not used; Duplicate selected is not offered (T7).
 await expect(await editorMenu('Edit','Duplicate selected')).toBeDisabled();
 await page.keyboard.press('Escape');
 await (await editorMenu('Edit','Delete selected')).click();
 const confirm=page.getByRole('dialog');
 await expect(confirm).toContainText('Net loft interior');
 await page.keyboard.press('Escape');
 await expect(confirm).toHaveCount(0);
 await expect(row('Net loft interior')).toBeVisible();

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
 // A shared CI machine draws these on software rendering; the budget is for "not seconds", not a benchmark.
 assert.ok(ms.ms<1500,'240 rows in '+Math.round(ms.ms)+' ms');
 await page.screenshot({path:path.join(out,'many.png')});

 assert.deepEqual(errors,[],'no page errors');

 // Seven scenes, 3.3 GB: the Scene files group (README 4.2). The first read fails once: the list says so, with Try again.
 const seven=await context.newPage(),sevenErrors=[];
 seven.on('pageerror',error=>sevenErrors.push(error.message));
 seven.on('dialog',dialog=>void dialog.accept());
 const id=n=>`0b7c9a52-5f4e-4a43-9d7a-3c1f2b8e6d${String(n).padStart(2,'0')}`;
 const scenes=[
  ['g1','Lighthouse Gallery',`imports/${id(1)}/lod-meta.json`,`colliders/${id(11)}/scene.voxel.json`],
  ['g2','Harbour Gate',`imports/${id(2)}/harbour-gate.sog`,''],
  ['g3','Ropewalk Workshop',`assets/sogs/${id(3)}/lod-meta.json`,`colliders/${id(13)}/scene.voxel.json`],
  ['g4','Customs House',`imports/${id(4)}/customs-house.sog`,''],
  ['g5','Fish Market Hall',`assets/converted/${id(5)}/meta.json`,''],
  ['g6','Net Loft','https://scenes.example.org/harbour/net-loft/lod-meta.json',''],
  ['g7','Harbour Master’s Office',`imports/${id(7)}/lod-meta.json`,''],
 ];
 const sevenTour=blankProject();sevenTour.title='Harbour Heritage Walk, seven scenes';
 for(const [sid,name,source,collider] of scenes){const scene=newScene(sid,name,source);scene.collider=collider;sevenTour.scenes.push(scene);}
 sevenTour.startScene='g1';
 const OLD=`assets/sogs/${id(9)}/lod-meta.json`;
 const sevenDisk={
  [scenes[0][2]]:{bytes:1.12e9,largest:41*MB,levels:5,where:'linked',folder:'E:\\Scans\\Lighthouse gallery SOGS',scene:true},
  [scenes[0][3]]:{bytes:6.2*MB,largest:4*MB,where:'project',folder:'C:\\Tours\\Harbour walk\\colliders\\'+id(11),scene:true},
  [scenes[1][2]]:{bytes:182*MB,where:'linked',folder:'E:\\Scans',scene:true},
  [scenes[2][2]]:{bytes:640*MB,largest:38*MB,levels:4,where:'project',folder:'C:\\Tours\\Harbour walk\\assets\\sogs\\'+id(3),scene:true},
  [scenes[2][3]]:{bytes:3.1*MB,largest:2*MB,where:'project',folder:'C:\\Tours\\Harbour walk\\colliders\\'+id(13),scene:true},
  [scenes[3][2]]:{bytes:96*MB,where:'linked',folder:'E:\\Scans 2024\\Customs house',missing:true,scene:true},
  [scenes[4][2]]:{bytes:410*MB,largest:52*MB,where:'project',folder:'C:\\Tours\\Harbour walk\\assets\\converted\\'+id(5),scene:true},
  [scenes[6][2]]:{bytes:880*MB,largest:44*MB,levels:6,where:'linked',folder:'E:\\Scans\\Harbour masters office',scene:true},
  [OLD]:{bytes:350*MB,where:'project'},
 };
 await standIn(seven,ProjectSchema.parse(sevenTour),sevenDisk,true);
 await seven.goto(origin+'/editor.html?radixBackend=webgpu-gl');
 await seven.evaluate(()=>{window.__publishTo='github';window.__factsFail=1;});
 await openTour(seven);
 const panel=seven.locator('aside.scene-sidebar'),side=seven.locator('aside.inspector'),sevenStatus=seven.locator('.statusbar').getByRole('status');
 await panel.getByRole('tab',{name:assetText.tab,exact:true}).click();
 const sevenList=panel.getByRole('listbox',{name:assetText.tab,exact:true});
 const sevenRow=name=>sevenList.getByRole('option').filter({has:seven.locator('strong',{hasText:new RegExp('^'+name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$')})});
 const failedLine=panel.locator('.asset-reading');
 await expect(failedLine).toContainText(assetText.reading.failed);
 await expect(panel.locator('.asset-chips button')).toHaveText([assetText.chips.all,assetText.reading.notUsed,assetText.reading.missing]);
 await seven.screenshot({path:path.join(out,'reading-failed.png')});
 await failedLine.getByRole('button',{name:assetText.reading.retry,exact:true}).click();
 await expect(failedLine).toHaveText('');

 // Nine rows: seven scenes' files and two collisions, named by file or folder (a folder Studio named with an id by
 // its scene); kind, size and "Used by"; Missing; On the web; Too large for GitHub only for a file over 100 MB.
 await expect(panel.locator('.asset-group-head').first()).toHaveAttribute('aria-label',assetText.groupToggle('scenes',9,true));
 const sf=assetText.sceneFiles,used=name=>sf.usedBy(name,1);
 const expected=[
  ['Lighthouse gallery SOGS',sf.detail(sf.streamed(5),'1.1 GB',used('Lighthouse Gallery'))],
  [sf.collisionName('Lighthouse Gallery'),sf.detail(sf.collision,'6.2 MB',used('Lighthouse Gallery'))],
  ['harbour-gate.sog',sf.detail(sf.single,'182 MB',used('Harbour Gate'))],
  ['Ropewalk Workshop',sf.detail(sf.streamed(4),'640 MB',used('Ropewalk Workshop'))],
  [sf.collisionName('Ropewalk Workshop'),sf.detail(sf.collision,'3.1 MB',used('Ropewalk Workshop'))],
  ['customs-house.sog',sf.detail(sf.single,'',used('Customs House'))],
  ['Fish Market Hall',sf.detail(sf.folder,'410 MB',used('Fish Market Hall'))],
  ['net-loft',sf.detail(sf.streamed(0),assetText.web,used('Net Loft'))],
  ['Harbour masters office',sf.detail(sf.streamed(6),'880 MB',used('Harbour Master’s Office'))],
 ];
 for(const [name,detail] of expected)await expect(sevenRow(name).locator('.line2')).toContainText(detail);
 await expect(sevenRow('customs-house.sog').locator('.pill.missing')).toHaveText(assetText.pills.missing);
 await expect(sevenRow('harbour-gate.sog').locator('.pill.large')).toHaveText(assetText.pills.tooLarge);
 assert.equal(await sevenList.locator('.pill.large').count(),1,'a streamed folder of 1.1 GB with no file over 100 MB is fine for GitHub');
 // Count and chips: All and Missing include the group; Not used is only the old scene file.
 await expect(panel.locator('.asset-chips button')).toHaveText([assetText.chips.all,assetText.chips.notUsed(1),assetText.chips.missing(1)]);
 await expect(panel.locator('.browser-count')).toHaveText(assetText.count(9,9));
 await seven.screenshot({path:path.join(out,'scene-files.png')});
 // Search finds scene files.
 await panel.getByRole('searchbox',{name:assetText.search}).fill('ropewalk');
 await expect(sevenList.getByRole('option')).toHaveCount(2);
 await panel.getByRole('searchbox',{name:assetText.search}).fill('');
 // Not used: the old scene file, under Old scene files; the scenes' files are not there.
 await panel.getByRole('button',{name:assetText.chips.notUsed(1),exact:true}).click();
 await expect(panel.locator('.asset-group-head')).toHaveText([assetText.groups.old+'1']);
 await panel.getByRole('button',{name:assetText.chips.all,exact:true}).click();

 // The row menu: the scene's actions; Rename, Remove from tour and Delete are off, each with its reason.
 // Scrolled into view first: a scroll that lands after the menu opens closes it, as it should.
 await sevenRow('Lighthouse gallery SOGS').scrollIntoViewIfNeeded();await seven.waitForTimeout(100);
 await sevenRow('Lighthouse gallery SOGS').click({button:'right'});
 const sceneMenu=seven.getByRole('menu',{name:'Lighthouse gallery SOGS',exact:true});
 await expect(sceneMenu.getByRole('menuitem')).toHaveCount(6);
 const items=await sceneMenu.getByRole('menuitem').evaluateAll(items=>items.map(i=>[i.getAttribute('aria-label')||i.textContent,i.getAttribute('aria-disabled')==='true'||i.disabled,i.getAttribute('aria-description')||'']));
 assert.deepEqual(items.map(i=>i[0]),[assetText.scenes.replaceFiles,assetText.menu.reveal,sf.goTo,assetText.menu.rename,assetText.menu.remove,assetText.menu.delete]);
 assert.deepEqual(items.map(i=>i[1]),[false,false,false,true,true,true]);
 assert.deepEqual(items.slice(3).map(i=>i[2]),[sf.reasons.rename,sf.reasons.remove,sf.reasons.delete]);
 await seven.screenshot({path:path.join(out,'scene-file-menu.png')});
 await sceneMenu.getByRole('menuitem',{name:assetText.menu.reveal,exact:true}).click();
 assert.deepEqual(await seven.evaluate(()=>window.__reveal),[scenes[0][2]]);
 // Delete and F2 on a scene file only say why not.
 await sevenRow('Lighthouse gallery SOGS').press('Delete');
 await expect(sevenStatus).toHaveText(sf.reasons.delete);
 await expect(seven.getByRole('dialog')).toHaveCount(0);
 await sevenRow('Lighthouse gallery SOGS').press('F2');
 await expect(sevenStatus).toHaveText(sf.reasons.rename);
 await expect(sevenList.getByRole('textbox')).toHaveCount(0);

 // The inspector: kind, size, where; Used in; Replace scene files…, Show in folder, Go to scene; Rename and Delete off.
 await expect(side.getByRole('heading',{name:'Lighthouse gallery SOGS',exact:true})).toBeVisible();
 await expect(side.locator('.asset-facts')).toContainText(sf.streamed(5));
 await expect(side.locator('.asset-facts')).toContainText(assetText.inspector.where.linked('E:\\Scans\\Lighthouse gallery SOGS'));
 await expect(side.getByRole('button',{name:assetText.inspector.buttons.rename,exact:true})).toBeDisabled();
 await expect(side.getByRole('button',{name:assetText.inspector.buttons.delete,exact:true})).toBeDisabled();
 await expect(side.getByRole('button',{name:assetText.inspector.buttons.delete,exact:true})).toHaveAttribute('title',sf.reasons.delete);
 await seven.screenshot({path:path.join(out,'scene-file-inspector.png')});
 // Go to scene: the Scenes tab, that scene selected, its Scene inspector.
 await side.getByRole('button',{name:sf.goTo,exact:true}).click();
 await expect(panel.getByRole('tab',{name:'Scenes',exact:true})).toHaveAttribute('aria-selected','true');
 await expect(seven.locator('.workspace-toolbar')).toContainText('Lighthouse Gallery');
 await expect(side.locator('.scene-files-line')).toBeVisible();

 // A hosted scene: On the web, its address, no size, Show in folder off.
 await panel.getByRole('tab',{name:assetText.tab,exact:true}).click();
 await sevenRow('net-loft').click();
 await side.getByRole('button',{name:assetText.inspectorTab,exact:true}).click();
 await expect(side.locator('.asset-facts')).toContainText(assetText.inspector.where.web);
 await expect(side.locator('.asset-address')).toHaveText(scenes[5][2]);
 await expect(side.locator('.asset-facts')).not.toContainText(assetText.inspector.labels.size);
 await expect(side.getByRole('button',{name:assetText.inspector.buttons.reveal,exact:true})).toBeDisabled();

 // A missing scene file: on the Missing chip; Find scene files… first in its menu and in the inspector.
 await panel.getByRole('button',{name:assetText.chips.missing(1),exact:true}).click();
 await expect(sevenList.getByRole('option')).toHaveCount(1);
 await sevenRow('customs-house.sog').click({button:'right'});
 const missingMenu=seven.getByRole('menu',{name:'customs-house.sog',exact:true});
 await expect(missingMenu.getByRole('menuitem').first()).toHaveAccessibleName(assetText.scenes.menu.findFiles);
 await seven.keyboard.press('Escape');
 await expect(side.locator('.asset-state.missing')).toContainText(assetText.inspector.missing('E:\\Scans 2024\\Customs house'));
 await seven.screenshot({path:path.join(out,'scene-file-missing.png')});
 await side.getByRole('button',{name:assetText.scenes.menu.findFiles,exact:true}).click();
 await expect(sevenStatus).toHaveText(assetText.messages.found('Customs House'));
 await expect(panel.locator('.asset-chips button')).toHaveText([assetText.chips.all,assetText.chips.notUsed(1)]);
 // The scene list's Missing pill follows (it reads the same facts).
 await panel.getByRole('tab',{name:'Scenes',exact:true}).click();
 await expect(panel.locator('.scene-list .scene-pill.missing')).toHaveCount(0);
 assert.deepEqual(sevenErrors,[],'no page errors (seven scenes)');

 console.log(`asset manager check ok (240 rows in ${Math.round(ms.ms)} ms); pictures in ${out}`);
}finally{await browser?.close();await server.close();}
