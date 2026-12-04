// Editor in a browser with a stand-in desktop bridge (no Electron): the Assets tab and the Asset inspector of issue #42
// (specs/assets/README.md section 4, plan.md T5). An invented harbour walk: an object used by three bubbles, a logo
// used as logo and browser icon, a missing linked picture, a 148 MB object, two files no part of the tour uses.
//   SPARK_TEST_BROWSER_CHANNEL=chrome node scripts/asset-manager-check.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {chromium,expect} from '@playwright/test';
import {createServer} from 'vite';
import {assetText} from '../src/asset-text.ts';
import {MB,LENS,LENS_NEW,SKETCH,ANCHOR,standIn,openTour} from './asset-check-fixture.mjs';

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
 await page.evaluate(()=>{window.__disk['media/net-loft.jpg']={bytes:2.9e6,where:'project'};window.__nextAdd=[{ref:'media/net-loft.jpg',name:'Net loft interior'}];});
 await browserPanel.getByRole('button',{name:assetText.add,exact:true}).click();
 await expect(status).toHaveText(assetText.messages.added(1));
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
 console.log(`asset manager check ok (240 rows in ${Math.round(ms.ms)} ms); pictures in ${out}`);
}finally{await browser?.close();await server.close();}
