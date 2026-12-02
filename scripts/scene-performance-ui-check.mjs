import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {chromium,expect} from '@playwright/test';
import {PerformanceSettingsSchema} from '../shared/performance.mjs';

// Isolated source components only: never opens Studio or a user's project,
// performs conversion, or touches dist/release while another app is running.
const output=path.resolve('test-output','scene performance UI '+Date.now());await fs.mkdir(output,{recursive:true});
await fs.writeFile(path.join(output,'index.html'),'<!doctype html><link rel="icon" href="data:,"><link rel="stylesheet" href="./harness.css"><div id="root"></div><script type="module" src="./harness.js"></script>');
await fs.writeFile(path.join(output,'harness.tsx'),String.raw`
import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {SceneRadixPerformanceControls,ViewpointRadixPerformanceControls} from '../../src/radix-performance-editor';
import {PerformanceEditor,ViewerPerformance} from '../../src/performance-editor';
import {blankProject,newScene,ProjectSchema} from '../../shared/project.mjs';
import {PerformanceSettingsSchema,viewpointPerformanceSettings} from '../../shared/performance.mjs';
const initial=PerformanceSettingsSchema.parse({pixelRatio:1,radix:{lodBaseDistance:5,lodMultiplier:3}}),listeners=new Set();
const runtime={basePerformanceSettings:initial,performanceSettings:initial,active:null,currentViewpoint:'',frameMs:16,getRenderStats:()=>({backend:'webgpu',visible:100,shown:100,selected:100,residentSplats:100,loading:0,failed:0}),subscribePerformance(listener){listeners.add(listener);return()=>listeners.delete(listener);},applyPerformance(value){this.basePerformanceSettings=PerformanceSettingsSchema.parse(value);this.refresh();},refresh(){this.performanceSettings=viewpointPerformanceSettings(this.basePerformanceSettings,this.active,this.active?.viewpoints.find(view=>view.id===this.currentViewpoint));for(const listener of listeners)listener(this.performanceSettings);}};
const seed={...blankProject(),startScene:'aerial',scenes:[newScene('aerial','Aerial','a.sog'),newScene('room','Room','b.sog')],performance:{defaultPresetId:'balanced',presets:[{id:'balanced',name:'Balanced',settings:initial},{id:'low',name:'Low device budget',settings:PerformanceSettingsSchema.parse({...initial,pixelRatio:.75,radix:{...initial.radix,selectedSplatBudget:1000000,residentSplatBudget:4000000,lodBaseDistance:2}})}]}};
let current=seed;
window.readState=()=>({project:current,base:runtime.basePerformanceSettings,effective:runtime.performanceSettings,scene:runtime.active?.id});
function App(){
 const [project,setProject]=useState(seed),[sceneId,setSceneId]=useState('aerial'),[viewId,setViewId]=useState(''),[session,setSession]=useState(null),scene=project.scenes.find(scene=>scene.id===sceneId);current=project;runtime.active=scene;runtime.currentViewpoint=viewId;
 useEffect(()=>{runtime.refresh();},[project,sceneId,viewId]);
 return <><nav><button onClick={()=>setViewId('start')}>Select starting viewpoint</button><button onClick={()=>{setSceneId('room');setViewId('');}}>Switch to room</button><button onClick={()=>{setSceneId('aerial');setViewId('');}}>Switch to aerial</button><button onClick={()=>{const settings=PerformanceSettingsSchema.parse({...initial,radix:{...initial.radix,lodBaseDistance:20,lodMultiplier:4}});runtime.applyPerformance(settings);setProject({...project,performance:{...project.performance,defaultSettings:settings}});}}>Change tour defaults</button><button onClick={()=>setProject(ProjectSchema.parse(JSON.parse(JSON.stringify(project))))}>Round trip project</button><button onClick={()=>setProject(previous=>({...previous,scenes:previous.scenes.map(item=>item.id!==sceneId?item:{...item,performance:{radix:{...item.performance?.radix,lodSelection:'distance',lodMultiplier:2}},viewpoints:item.viewpoints.map((view,index)=>index?view:{...view,performance:{radix:{...view.performance?.radix,lodSelection:'view'}}})})}))}>Store earlier overrides</button><button onClick={()=>setProject(previous=>({...previous,performance:{...previous.performance,defaultSettings:PerformanceSettingsSchema.parse({...initial,minAlpha:.01,radix:{...initial.radix,lodBaseDistance:20,lodMultiplier:2.5,sortMode:'cpu'}})}}))}>Store earlier tour settings</button></nav><section id="tour"><PerformanceEditor project={project} change={edit=>setProject(previous=>{const next=structuredClone(previous);edit(next);return next;})} runtime={runtime} session={session} setSession={setSession}/></section><section id="author"><SceneRadixPerformanceControls project={project} scene={scene} onChange={performance=>setProject(previous=>({...previous,scenes:previous.scenes.map(item=>{if(item.id!==sceneId)return item;const next={...item};if(performance)next.performance=performance;else delete next.performance;return next;})}))}/></section><section id="view-author"><ViewpointRadixPerformanceControls project={project} scene={scene} view={scene.viewpoints[0]} onChange={performance=>setProject(previous=>({...previous,scenes:previous.scenes.map(item=>item.id!==sceneId?item:{...item,viewpoints:item.viewpoints.map((view,index)=>{if(index)return view;const next={...view};if(performance)next.performance=performance;else delete next.performance;return next;})})}))}/></section><section id="visitor"><ViewerPerformance project={project} runtime={runtime}/></section></>;
}
createRoot(document.querySelector('#root')).render(<App/>);
`);
await build({entryPoints:[path.join(output,'harness.tsx')],outfile:path.join(output,'harness.js'),bundle:true,format:'esm',platform:'browser',target:'es2022',jsx:'automatic',logLevel:'silent'});
const {startServer}=createRequire(import.meta.url)('../desktop/server.cjs'),{server,url}=await startServer({root:output});let browser;
const result={output,cases:[],errors:[],externalRequests:[]};
try{
 browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL==='bundled'?undefined:process.env.SPARK_TEST_BROWSER_CHANNEL||'msedge',headless:true,timeout:30000});
 const page=await browser.newPage({viewport:{width:1100,height:900}});page.setDefaultTimeout(10000);page.on('pageerror',error=>result.errors.push(error.message));page.on('request',request=>{if(!request.url().startsWith(url)&&!request.url().startsWith('data:'))result.externalRequests.push(request.url());});
 await page.goto(url+'index.html');await page.locator('#author summary').getByText('Scene detail & distances',{exact:true}).click();
 const author=page.locator('#author'),visitor=page.locator('#visitor'),snapshot=()=>page.evaluate(()=>structuredClone(window.readState()));
 const distance=author.getByLabel('Scene Detail distance · meters',{exact:true}),override=author.getByLabel('Override Detail distance · meters for this scene',{exact:true});
 await expect(distance).toBeDisabled();await expect(distance).toHaveValue('5');await override.check();await distance.fill('150');
 assert.deepEqual((await snapshot()).project.scenes[0].performance,{radix:{lodBaseDistance:150}});result.cases.push('A scene override stores only its field, with inherited controls disabled until explicitly enabled.');
 await page.getByRole('button',{name:'Change tour defaults',exact:true}).click();await expect(distance).toHaveValue('150');
 await override.uncheck();await expect(distance).toHaveValue('20');assert.equal(Object.hasOwn((await snapshot()).project.scenes[0],'performance'),false);result.cases.push('Changed tour defaults flow into inherited controls; clearing the last override removes scene metadata.');
 await override.check();await distance.fill('200');
 await page.getByRole('button',{name:'Round trip project',exact:true}).click();assert.deepEqual((await snapshot()).project.scenes[0].performance,{radix:{lodBaseDistance:200}});result.cases.push('Sparse authoring survives real JSON validation.');
 await visitor.locator('summary').getByText('Advanced performance',{exact:true}).click();await expect(visitor.getByLabel('Detail distance · meters',{exact:true})).toBeDisabled();await expect(visitor.getByLabel('Detail distance · meters',{exact:true})).toHaveValue('200');
 assert.deepEqual(await visitor.locator('.performance-controls').locator('input,select').evaluateAll(controls=>controls.map(control=>control.getAttribute('aria-label')||control.parentElement.textContent)),['Automatically adjust detail for smoother movement','Target frame rate','Resolution cap','Color detail (SH degree)','Detail budget · splats per asset','Detail distance · meters','XR compositor foveation','XR resolution scale']);
 await visitor.getByLabel('Detail budget · splats per asset',{exact:true}).fill('2000000');assert.equal((await snapshot()).base.radix.lodBaseDistance,20);assert.equal((await snapshot()).effective.radix.lodBaseDistance,200);
 await visitor.getByLabel('Performance preset',{exact:true}).selectOption('low');await expect(visitor.getByLabel('Performance preset',{exact:true})).toHaveValue('low');assert.equal((await snapshot()).effective.radix.lodBaseDistance,200);assert.equal((await snapshot()).base.radix.lodBaseDistance,2);result.cases.push('Visitor controls show locked authored distances while budgets/presets remain adjustable without baking scene overrides into the baseline.');
 await page.getByRole('button',{name:'Switch to room',exact:true}).click();await expect(visitor.getByLabel('Detail distance · meters',{exact:true})).toBeEnabled();await expect(visitor.getByLabel('Detail distance · meters',{exact:true})).toHaveValue('2');await expect(visitor.getByLabel('Performance preset',{exact:true})).toHaveValue('low');
 await visitor.getByLabel('Detail distance · meters',{exact:true}).fill('3');assert.equal((await snapshot()).effective.radix.lodBaseDistance,3);
 await page.getByRole('button',{name:'Switch to aerial',exact:true}).click();await expect(visitor.getByLabel('Detail distance · meters',{exact:true})).toHaveValue('200');await author.getByRole('button',{name:'Use tour defaults for this scene',exact:true}).click();await expect(distance).toHaveValue('20');await expect(visitor.getByLabel('Detail distance · meters',{exact:true})).toHaveValue('3');await expect(visitor.getByLabel('Detail distance · meters',{exact:true})).toBeEnabled();result.cases.push('Scene switches retain visitor adjustments without override leakage; author reset restores inheritance independently of temporary visitor tuning.');
 const viewAuthor=page.locator('#view-author');await viewAuthor.locator('summary').getByText('Viewpoint detail & distances',{exact:true}).click();const viewDistance=viewAuthor.getByLabel('Viewpoint Detail distance · meters',{exact:true});await expect(viewDistance).toBeDisabled();await expect(viewDistance).toHaveValue('20');await override.check();await distance.fill('30');await expect(viewDistance).toHaveValue('30');await override.uncheck();await expect(viewDistance).toHaveValue('20');await viewAuthor.getByLabel('Override Detail distance · meters for this viewpoint',{exact:true}).check();await viewDistance.fill('25');assert.deepEqual((await snapshot()).project.scenes[0].viewpoints[0].performance,{radix:{lodBaseDistance:25}});assert.equal((await snapshot()).effective.radix.lodBaseDistance,3,'editing a view is not selecting it');
 await page.getByRole('button',{name:'Select starting viewpoint',exact:true}).click();await expect(visitor.getByLabel('Detail distance · meters',{exact:true})).toHaveValue('25');await expect(visitor.getByLabel('Detail distance · meters',{exact:true})).toBeDisabled();assert.equal((await snapshot()).base.radix.lodBaseDistance,3);
 await page.getByRole('button',{name:'Round trip project',exact:true}).click();assert.deepEqual((await snapshot()).project.scenes[0].viewpoints[0].performance,{radix:{lodBaseDistance:25}});result.cases.push('Viewpoint controls inherit effective scene defaults, store only chosen overrides, and affect rendering only when selected.');
 await page.getByRole('button',{name:'Switch to room',exact:true}).click();await expect(visitor.getByLabel('Detail distance · meters',{exact:true})).toHaveValue('3');await page.getByRole('button',{name:'Switch to aerial',exact:true}).click();await page.getByRole('button',{name:'Select starting viewpoint',exact:true}).click();await expect(visitor.getByLabel('Detail distance · meters',{exact:true})).toHaveValue('25');await viewAuthor.getByRole('button',{name:'Use scene defaults for this viewpoint',exact:true}).click();await expect(viewDistance).toHaveValue('20');await expect(visitor.getByLabel('Detail distance · meters',{exact:true})).toHaveValue('3');assert.equal(Object.hasOwn((await snapshot()).project.scenes[0].viewpoints[0],'performance'),false);result.cases.push('Viewpoint overrides do not leak into other scenes and resetting a view restores scene/visitor inheritance.');
 const hiddenScene=author.getByText('2 overrides of settings that are no longer shown still apply to this scene.',{exact:true});
 const hiddenView=viewAuthor.getByText('1 override of a setting that is no longer shown still applies to this viewpoint.',{exact:true});
 const effectiveSelection=async()=>(await snapshot()).effective.radix.lodSelection??'';
 await expect(page.getByText(/no longer shown/)).toHaveCount(1);
 await page.getByRole('button',{name:'Store earlier overrides',exact:true}).click();
 await expect(hiddenScene).toBeVisible();
 await expect(hiddenView).toBeVisible();
 await expect.poll(effectiveSelection).toBe('view');
 await override.check();
 await distance.fill('180');
 assert.deepEqual((await snapshot()).project.scenes[0].performance,{radix:{lodBaseDistance:180,lodSelection:'distance',lodMultiplier:2}});
 await expect(visitor.getByText(/no longer shown/)).toHaveCount(0);
 await visitor.getByLabel('Detail budget · splats per asset',{exact:true}).fill('750000');
 assert.equal(Object.hasOwn((await snapshot()).base.radix,'lodSelection'),false);
 assert.equal((await snapshot()).base.radix.lodMultiplier,3);
 assert.equal((await snapshot()).effective.radix.lodMultiplier,2);
 await page.getByRole('button',{name:'Round trip project',exact:true}).click();
 assert.deepEqual((await snapshot()).project.scenes[0].viewpoints[0].performance,{radix:{lodSelection:'view'}});
 await viewAuthor.getByRole('button',{name:'Clear hidden viewpoint overrides',exact:true}).click();
 await expect(viewAuthor.getByText(/no longer shown/)).toHaveCount(0);
 await expect.poll(effectiveSelection).toBe('distance');
 assert.equal(Object.hasOwn((await snapshot()).project.scenes[0].viewpoints[0],'performance'),false);
 await author.getByRole('button',{name:'Clear hidden scene overrides',exact:true}).click();
 await expect(author.getByText(/no longer shown/)).toHaveCount(0);
 await expect.poll(effectiveSelection).toBe('');
 await expect(distance).toHaveValue('180');
 assert.deepEqual((await snapshot()).project.scenes[0].performance,{radix:{lodBaseDistance:180}});
 result.cases.push('Overrides stored for settings that are no longer shown stay in effect through edits and project round trips, stay out of the visitor baseline, and are cleared only by their own button.');
 const tour=page.locator('#tour'),tourSettings=async()=>(await snapshot()).project.performance.defaultSettings;
 await expect(tour.getByText('1 setting that is no longer shown has a non-default value and still applies.',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Store earlier tour settings',exact:true}).click();
 await expect(tour.getByText('3 settings that are no longer shown have non-default values and still apply.',{exact:true})).toBeVisible();
 await tour.getByLabel('Detail distance · meters',{exact:true}).fill('12');
 const edited=await tourSettings();
 assert.deepEqual([edited.minAlpha,edited.radix.lodBaseDistance,edited.radix.lodMultiplier,edited.radix.sortMode],[.01,12,2.5,'cpu']);
 await tour.getByRole('button',{name:'Reset hidden settings',exact:true}).click();
 await expect(page.getByText(/no longer shown/)).toHaveCount(0);
 assert.deepEqual(await tourSettings(),PerformanceSettingsSchema.parse({pixelRatio:1,radix:{lodBaseDistance:12}}));
 result.cases.push('Tour settings stored for controls that are no longer shown are counted for the author only, survive edits to shown controls, and reset to defaults on request without changing shown values.');
 assert.deepEqual(result.errors,[]);assert.deepEqual(result.externalRequests,[]);result.pass=true;await fs.writeFile(path.join(output,'result.json'),JSON.stringify(result,null,2));console.log('PASS: '+result.cases.length+' scene-performance UI cases; '+output);
}catch(error){result.error=String(error);await fs.writeFile(path.join(output,'result.json'),JSON.stringify(result,null,2));throw error;}
finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
