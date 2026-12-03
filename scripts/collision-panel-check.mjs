// Walks the whole collision workflow through the Studio's Collision panel on a stand-in scene:
// empty scene -> Use the whole scene -> Generate -> ready -> Show collision -> Walk from the walking
// start -> a Left-out box through the ground -> "changed" -> Generate again -> that place is solid
// -> rotate that box -> "changed" -> Walk on with the walking start outside the area -> the warning
// names the view -> save, reopen -> status and warnings as before.
// Throughout, scene.walkStart (the starting view) and scene.modes change only through the Scene tab.
//
//   xvfb-run -a node scripts/collision-panel-check.mjs        (software WebGPU unless SPARK_VOXEL_HARDWARE=1)
//   SPARK_PANEL_PICTURES=1 ...   also writes the pictures to specs/collision/panel/after/
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {_electron as electron} from '@playwright/test';
import {Quaternion,Vector3} from 'three';
import {blankProject,newScene} from '../shared/project.mjs';
import {writeSogScene} from '../tests/voxel-fixtures.mjs';

const root=path.resolve('test-output','collision-panel-'+Date.now()),folder=path.join(root,'project'),pictures=process.env.SPARK_PANEL_PICTURES==='1'?path.resolve('specs/collision/panel/after'):'';
await fs.mkdir(path.join(folder,'config'),{recursive:true});
if(pictures)await fs.mkdir(pictures,{recursive:true});
const stage=text=>console.log(text),started=Date.now();

// A stand-in scene: a 12 m square floor at y = 0 and a 2.5 m wall along its north edge, as flat splats.
const upright=new Quaternion(),gaussians=[],SPACING=.075;
const flat=(x,y,z,thin)=>{const scale=[.05,.05,.05];scale[thin]=.012;gaussians.push({point:new Vector3(x,y,z),scale:scale.map(Math.log),rotation:upright});};
for(let ix=0;ix<160;ix++)for(let iz=0;iz<160;iz++)flat(-6+(ix+.5)*SPACING,0,-6+(iz+.5)*SPACING,1);
for(let ix=0;ix<160;ix++)for(let iy=0;iy<34;iy++)flat(-6+(ix+.5)*SPACING,(iy+.5)*SPACING,-6,2);
await writeSogScene(path.join(folder,'scene'),gaussians);
const project=blankProject(),scene=newScene('scene','Stand-in','scene/lod-meta.json');
project.scenes=[scene];project.startScene=scene.id;scene.modes=['fly','jumps'];scene.viewpoints[0].position=[-3,1.7,3];
await fs.writeFile(path.join(folder,'config/tour.json'),JSON.stringify(project));
await fs.writeFile(path.join(folder,'config/hosting.json'),JSON.stringify({assetBaseUrl:'./',sceneUrls:{}}));

const hardware=process.env.SPARK_VOXEL_HARDWARE==='1',gpu=hardware?[]:['--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--use-webgpu-adapter=swiftshader','--ignore-gpu-blocklist'];
const app=await electron.launch({...process.env.SPARK_PACKAGED?{executablePath:path.resolve('release/win-unpacked/3DGS Perspectives Studio.exe'),args:['--disable-background-timer-throttling',...gpu]}:{args:['.','--disable-background-timer-throttling',...gpu]},env:{...process.env,SPARK_TEST:'1',SPARK_TEST_PROFILE:path.join(root,'profile')},timeout:60000});
try{
 const page=await app.firstWindow();page.setDefaultTimeout(60000);
 await app.evaluate(({BrowserWindow})=>{BrowserWindow.getAllWindows()[0].setContentSize(1600,960);});
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.waitForSelector('.studio');await page.goto(page.url()+'?diagnostics=1');
 const menu=async(group,label)=>{await page.getByRole('button',{name:group,exact:true}).click();await page.getByRole('menuitem',{name:label,exact:true}).click();};
 const tab=label=>page.locator('.inspector-tabs').getByRole('button',{name:label,exact:true}).click();
 const panel=page.locator('.collision-editor'),title=()=>panel.locator('.c-status strong').innerText();
 const shot=async name=>{if(pictures)await page.screenshot({path:path.join(pictures,name+'.png')});};
 const live=()=>page.evaluate(()=>{const s=window.tourRuntime.active;return {modes:[...s.modes],start:JSON.stringify(s.viewpoints[0].position),entry:s.entry,volumes:s.collisionAuthoring?.volumes?.length??0};});
 const initial={modes:['fly','jumps'],start:JSON.stringify([-3,1.7,3])};
 const sceneTabOnly=async when=>{const now=await live();assert.deepEqual(now.modes,initial.modes,when+': the modes are as the Scene tab left them');assert.equal(now.start,initial.start,when+': the walking start is where the Scene tab left it');};
 await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({filePaths:[folder],canceled:false});},folder);
 await menu('File','Open project');await page.waitForFunction(()=>window.tourRuntime?.ready,undefined,{timeout:120000});
 await menu('Tools','Set up collision');

 stage('Empty scene');
 assert.equal(await title(),'No collision yet');assert.equal(await panel.locator('.shape-row').count(),0);
 await shot('01-empty');

 stage('Use the whole scene');
 await page.getByRole('button',{name:'Use the whole scene',exact:true}).click();
 await page.getByText('A box now surrounds the scene. Check it, then generate.',{exact:true}).first().waitFor({timeout:120000});
 assert.equal(await panel.locator('.shape-row').count(),1);
 assert.equal(await panel.locator('.shape-row .row-main').first().getAttribute('aria-pressed'),'true','the box is selected');
 const first=await page.evaluate(()=>window.tourRuntime.active.collisionAuthoring.volumes[0]);assert.equal(first.type,'box');assert.equal(first.operation,'add');
 assert.ok(await panel.locator('.collision-plan svg').count()>0,'the plan from above shows the area');
 await shot('02-whole-scene');

 stage('Generate ('+(hardware?'hardware':'software')+' WebGPU)');
 if(!await page.getByLabel('Collision detail',{exact:true}).isVisible())await panel.locator('details > summary').filter({hasText:'Options'}).click();
 await page.getByLabel('Collision detail',{exact:true}).selectOption('0.2');
 await page.getByRole('button',{name:'Generate collision',exact:true}).click();
 await panel.locator('.c-status strong',{hasText:'Collision is ready'}).waitFor({timeout:420000});
 assert.equal(await page.getByLabel('Show collision',{exact:true}).isChecked(),true,'Show collision is on after generating');
 await shot('03-ready');

 stage('Walk from the walking start');
 await page.getByRole('button',{name:'Walk from the walking start',exact:true}).click();
 await page.getByRole('button',{name:'Stop walking',exact:true}).waitFor();
 await page.waitForFunction(()=>window.tourRuntime.mode==='explore');
 const stood=await page.evaluate(()=>{const r=window.tourRuntime,p=r.walker.position;return {mode:r.mode,feet:[p.x,p.y,p.z]};});
 assert.equal(stood.mode,'explore');assert.ok(Math.abs(stood.feet[1])<=.3,'standing on the floor: '+stood.feet);
 await sceneTabOnly('while walking');
 await page.getByRole('button',{name:'Stop walking',exact:true}).click();
 await page.getByRole('button',{name:'Walk from the walking start',exact:true}).waitFor();

 stage('A left-out box through the ground');
 await page.getByRole('button',{name:'Add a box to leave out',exact:true}).click();
 await page.locator('.stage canvas').click();
 await panel.locator('.shape-row').nth(1).waitFor();
 if(!await page.getByLabel('Position X',{exact:true}).isVisible())await panel.locator('details > summary').filter({hasText:'Exact numbers'}).click();
 const setNumbers=async(label,values)=>{for(const [axis,value] of values.entries())await page.getByLabel(`${label} ${'XYZ'[axis]}`,{exact:true}).fill(String(value));};
 await setNumbers('Position',[2.5,0,-2.5]);await setNumbers('Size · meters',[5,3,5]);
 const left=await page.evaluate(()=>window.tourRuntime.active.collisionAuthoring.volumes.at(-1));
 assert.equal(left.operation,'remove');assert.deepEqual(left.size.map(x=>Math.round(x*1e3)/1e3),[5,3,5]);
 await panel.locator('.c-status strong',{hasText:'The area changed since collision was generated'}).waitFor();
 await shot('04-changed');

 stage('Generate again');
 await page.getByRole('button',{name:'Generate again',exact:true}).click();
 await panel.locator('.c-status strong',{hasText:'Collision is ready'}).waitFor({timeout:420000});
 const column=await page.evaluate(()=>{const r=window.tourRuntime,down=(x,z)=>r.voxels?.queryRay(x,3.5,z,0,-1,0,8)?.y??null;return {hole:down(2.5,-2.5),floor:down(-3,2)};});
 assert.ok(column.floor!=null&&Math.abs(column.floor)<=.3,'the floor outside is still the floor: '+column.floor);
 assert.ok(column.hole!=null&&column.hole>=column.floor+1,'a ray down over the left-out place hits the top of the grid, so the place is solid: '+JSON.stringify(column));

 stage('Rotate that box');
 await setNumbers('Rotation · degrees',[0,30,0]);
 await panel.locator('.c-status strong',{hasText:'The area changed since collision was generated'}).waitFor();
 const turned=await page.evaluate(()=>window.tourRuntime.active.collisionAuthoring.volumes.at(-1).rotation);
 assert.ok(Math.abs(turned[1]-Math.PI/6)<1e-3,'turned by 30 degrees');
 await sceneTabOnly('after rotating');
 await shot('05-rotated');

 stage('Walk on, walking start outside the area');
 await page.evaluate(()=>{const r=window.tourRuntime;r.rig.position.set(30,r.rig.position.y,3);});
 await tab('View');await page.getByRole('button',{name:/Update from camera/}).first().click();
 await tab('Scene');await page.locator('label.check').filter({hasText:/^Walk$/}).locator('input').check();
 const after=await live();assert.deepEqual(after.modes.slice().sort(),['explore','fly','jumps'],'Walk was ticked in the Scene tab');assert.ok(JSON.parse(after.start)[0]>20,'the start was moved with the View tab: '+after.start);
 await tab('Collision');
 const warning=panel.locator('[role=alert]').filter({hasText:'walking start'});await warning.first().waitFor();
 const view=await page.evaluate(()=>window.tourRuntime.active.viewpoints[0].name),warned=await warning.first().innerText();
 assert.ok(warned.includes(view)&&/outside the walkable area/.test(warned),'the warning names the view: '+warned);
 const statusBefore=await title();
 await shot('06-warning');

 stage('Save and reopen');
 await page.getByRole('button',{name:'Save',exact:true}).click();await page.getByText('Project saved.',{exact:true}).waitFor();
 const saved=JSON.parse(await fs.readFile(path.join(folder,'config/tour.json'),'utf8')).scenes[0];
 assert.equal(saved.collisionAuthoring.volumes.length,2);assert.ok(saved.collider,'the collision files are saved');assert.equal('bounds' in saved.collisionAuthoring,false);
 await page.reload();await menu('File','Open project');await page.waitForFunction(()=>window.tourRuntime?.ready,undefined,{timeout:120000});
 await menu('Tools','Set up collision');
 await panel.locator('[role=alert]').filter({hasText:'walking start'}).first().waitFor();
 assert.equal(await title(),statusBefore,'the status is as it was before saving');
 assert.equal((await panel.locator('[role=alert]').filter({hasText:'walking start'}).first().innerText()),warned,'the warning is as it was');
 assert.equal(await panel.locator('.shape-row').count(),2);
 assert.deepEqual(errors,[]);
 const seconds=Math.round((Date.now()-started)/1000);
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify({seconds,hardware,column,stood},null,2));
 console.log(`PASS: collision panel workflow in ${seconds} s (${hardware?'hardware':'software'} WebGPU) ${root}`);
}catch(error){
 const page=await app.firstWindow().catch(()=>null);
 if(page){await page.screenshot({path:path.join(root,'failure.png')}).catch(()=>{});await fs.writeFile(path.join(root,'failure.txt'),await page.locator('body').innerText()).catch(()=>{});}
 throw error;
}finally{await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(win=>win.destroy())).catch(()=>{});await app.close();}
