// Editor in a browser with a stand-in desktop bridge (no Electron): the asset field of issue #42 (specs/assets/README.md
// 6.1, plan.md T6), which replaced every file picker. Choosing another object changes only that bubble; ✕ clears only
// that place; a dropped picture is added and chosen with its own name in one Undo step; "Use a web address…" takes
// an https address and refuses javascript:; the old pickers' texts are gone.
//   SPARK_TEST_BROWSER_CHANNEL=chrome node scripts/asset-field-check.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {chromium,expect} from '@playwright/test';
import {createServer} from 'vite';
import {assetText} from '../src/asset-text.ts';
import {LENS,LENS_NEW,TELESCOPE,TIDE,standIn,openTour} from './asset-check-fixture.mjs';

const out=path.resolve('test-output','asset-field-'+Date.now());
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
 await page.goto(origin+'/editor.html?radixBackend=webgpu-gl');
 await openTour(page);
 const project=()=>page.evaluate(()=>structuredClone(window.__studioCloseState().project));
 const objects=async()=>(await project()).pages.map(p=>p.objectSog);
 const browserPanel=page.locator('aside.scene-sidebar'),inspector=page.locator('aside.inspector');
 const field=label=>page.locator('.asset-field').filter({has:page.locator('.asset-field-head > span').getByText(label,{exact:true})});
 const chooser=page.locator('.asset-chooser');
 const undo=()=>page.getByRole('button',{name:'Undo',exact:true}).click();

 // The object of one bubble: the field shows its name and size; Choose… lists the tour's objects with the current one ticked.
 await browserPanel.getByRole('tab',{name:'Bubbles',exact:true}).click();
 await browserPanel.getByRole('button',{name:/^Brass telescope/}).click();
 const object=field(assetText.field.labels.object);
 await expect(object.locator('.asset-field-name')).toHaveText('brass-telescope');
 await expect(object.locator('.asset-field-box small')).toHaveText('148 MB');
 await object.getByRole('button',{name:assetText.field.choose,exact:true}).click();
 const options=chooser.getByRole('option');
 await expect(options).toHaveCount(3);
 assert.deepEqual(await options.locator('strong').allTextContents(),['anchor-old-scan','brass-telescope','lighthouse-lens']);
 await expect(chooser.getByRole('option',{selected:true})).toContainText('brass-telescope');
 await expect(chooser.getByRole('option').filter({hasText:'anchor-old-scan'})).toContainText(assetText.field.row('',22e6,0));
 assert.deepEqual(await chooser.locator('.asset-chooser-action').allTextContents(),[assetText.field.addNew(assetText.kinds.object),assetText.field.convert]);
 await page.screenshot({path:path.join(out,'choose.png')});
 // Choosing another object changes only this bubble, in one Undo step.
 const before=await objects();
 await chooser.getByRole('option').filter({hasText:'lighthouse-lens'}).click();
 await expect(chooser).toHaveCount(0);
 assert.deepEqual(await objects(),before.map((ref,i)=>i===3?LENS:ref));
 await expect(object.locator('.asset-field-box small')).toHaveText(assetText.field.detail(38.4e6,3));
 await undo();
 assert.deepEqual(await objects(),before);
 // Esc closes the list and returns focus to Choose….
 await object.getByRole('button',{name:assetText.field.choose,exact:true}).click();
 await page.keyboard.press('Escape');
 await expect(chooser).toHaveCount(0);
 await expect(object.getByRole('button',{name:assetText.field.choose,exact:true})).toBeFocused();
 // Add a new object file…: the file dialog for objects; the new file is chosen and keeps the name it was added with.
 await page.evaluate(ref=>{window.__nextAdd=[{ref,name:'Lighthouse lens (cleaned)'}];},LENS_NEW);
 await object.getByRole('button',{name:assetText.field.choose,exact:true}).click();
 await chooser.getByRole('button',{name:assetText.field.addNew(assetText.kinds.object),exact:true}).click();
 await expect.poll(async()=>(await objects())[3]).toBe(LENS_NEW);
 assert.deepEqual(await page.evaluate(()=>window.__addKinds),['object']);
 assert.equal((await project()).assetNames[LENS_NEW],'Lighthouse lens (cleaned)','the added file keeps its name in the same step');
 await undo();
 assert.deepEqual(await objects(),before);
 assert.equal((await project()).assetNames?.[LENS_NEW],undefined);

 // Used in → the missing picture's bubble: its field flashes, shows Missing and Find file….
 await browserPanel.getByRole('tab',{name:assetText.tab,exact:true}).click();
 await browserPanel.getByRole('option',{name:/^Tide table, 1902,/}).click();
 await inspector.getByRole('button',{name:assetText.inspector.goTo(assetText.places.bubble('Harbour Gate','Tide table')),exact:true}).click();
 const image=field(assetText.field.labels.image);
 await expect(image).toHaveClass(/asset-flash/);
 await expect(image.locator('.pill.missing')).toHaveText(assetText.pills.missing);
 await expect(image.getByRole('button',{name:assetText.inspector.findFile,exact:true})).toBeVisible();
 await page.screenshot({path:path.join(out,'jump-to-field.png')});
 // ✕ empties this place only: the block stays, with its caption.
 await image.getByRole('button',{name:assetText.field.clear,exact:true}).click();
 let tide=(await project()).pages.find(p=>p.id==='p5');
 assert.deepEqual(tide.blocks,[{type:'image',text:'Tide table, 1902',url:''}]);
 await expect(image.locator('.asset-field-name')).toHaveText(assetText.field.empty(assetText.kinds.image));
 await expect(image.locator('.asset-field-box small')).toHaveText(assetText.field.drop);
 // A dropped picture is added and chosen, with its own name, in one Undo step.
 await image.locator('.asset-field-box').evaluate(box=>{const data=new DataTransfer();data.items.add(new File([new Uint8Array(1200)],'Net loft.png',{type:'image/png'}));box.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:data}));});
 await expect.poll(async()=>(await project()).pages.find(p=>p.id==='p5').blocks[0].url).toBe('media/net-loft.png');
 assert.equal((await project()).assetNames['media/net-loft.png'],'Net loft');
 await expect(image.locator('.asset-field-name')).toHaveText('Net loft');
 await undo();
 tide=(await project()).pages.find(p=>p.id==='p5');
 assert.equal(tide.blocks[0].url,'');assert.equal((await project()).assetNames?.['media/net-loft.png'],undefined);
 // Use a web address…: javascript: is refused; an https picture is taken.
 await image.getByRole('button',{name:assetText.field.choose,exact:true}).click();
 await chooser.getByRole('button',{name:assetText.field.webAddress,exact:true}).click();
 const address=chooser.getByRole('textbox',{name:assetText.field.webAddress,exact:true});
 await address.fill('javascript:alert(1)');
 await expect(chooser.getByRole('button',{name:assetText.field.webAddress,exact:true})).toBeDisabled();
 await address.press('Enter');
 assert.equal((await project()).pages.find(p=>p.id==='p5').blocks[0].url,'');
 await address.fill('https://pictures.example/harbour/x.jpg');
 await address.press('Enter');
 await expect.poll(async()=>(await project()).pages.find(p=>p.id==='p5').blocks[0].url).toBe('https://pictures.example/harbour/x.jpg');
 await expect(image.locator('.asset-field-box small')).toHaveText(assetText.web);
 await undo();await undo();
 assert.equal((await project()).pages.find(p=>p.id==='p5').blocks[0].url,TIDE);

 // The name links to the Assets tab (back at the telescope's bubble through Used in).
 await browserPanel.getByRole('tab',{name:assetText.tab,exact:true}).click();
 await browserPanel.getByRole('option',{name:/^brass-telescope,/}).click();
 await inspector.getByRole('button',{name:assetText.inspector.goTo(assetText.places.bubble('Lighthouse Gallery','Brass telescope')),exact:true}).click();
 await object.getByRole('button',{name:'brass-telescope',exact:true}).click();
 await expect(browserPanel.getByRole('tab',{name:assetText.tab,exact:true})).toHaveAttribute('aria-selected','true');
 await expect(browserPanel.getByRole('option',{name:/^brass-telescope,/})).toHaveAttribute('aria-selected','true');
 await expect(inspector.getByRole('heading',{name:'brass-telescope',exact:true})).toBeVisible();
 assert.equal((await objects())[3],TELESCOPE);

 // Scene sound and Tour settings: every file choice is an asset field; the old pickers' texts are gone.
 await inspector.getByRole('button',{name:'Scene',exact:true}).click();
 await page.getByText('Scene audio',{exact:true}).click();
 await expect(field(assetText.field.labels.sound).locator('.asset-field-box')).toHaveClass(/empty/);
 await page.getByText('Background',{exact:true}).click();
 await page.getByLabel('Background type',{exact:true}).selectOption('splat');
 await expect(field(assetText.field.labels.backgroundSplat)).toBeVisible();
 await field(assetText.field.labels.backgroundSplat).getByRole('button',{name:assetText.field.choose,exact:true}).click();
 assert.deepEqual(await chooser.locator('.asset-chooser-action').allTextContents(),[assetText.field.addNew(assetText.kinds.backgroundSplat)],'no web address for a background splat');
 await page.keyboard.press('Escape');
 const gone=['URL or project path','Choose image file…','Object SOG','Reuse this SOG','Copy project path','Choose audio file…','Remove audio','Background SOGS / URL','Choose background SOGS…','URL or asset path'];
 const text=async()=>page.evaluate(()=>document.body.innerHTML);
 for(const old of gone)assert.ok(!(await text()).includes(old),old+' is gone from the Scene inspector');
 await page.getByRole('button',{name:'Tools',exact:true}).click();
 await page.getByRole('menuitem',{name:'Tour settings',exact:true}).click();
 for(const label of [assetText.field.labels.cover,assetText.field.labels.logo,assetText.field.labels.favicon])await expect(field(label)).toBeVisible();
 await page.getByText('Browser & link previews',{exact:true}).click();
 await expect(field(assetText.field.labels.socialImage)).toBeVisible();
 await expect(field(assetText.field.labels.logo).locator('.asset-field-name')).toHaveText('Harbour crest');
 await expect(field(assetText.field.labels.logo).locator('.asset-field-box small')).toHaveText(assetText.field.detail(41e3,1));
 for(const old of gone)assert.ok(!(await text()).includes(old),old+' is gone from Tour settings');
 await page.screenshot({path:path.join(out,'tour-settings.png')});

 assert.deepEqual(errors,[],'no page errors');
 console.log('asset field check ok; pictures in '+out);
}finally{await browser?.close();await server.close();}
