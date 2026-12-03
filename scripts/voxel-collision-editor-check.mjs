// Checks collision generation through the Studio itself: a project saved
// with the retired paged options opens with the voxel defaults, the panel
// estimates bounds, cancels, generates, and the files land in the project.
//
//   node scripts/voxel-collision-editor-check.mjs      (Linux: under xvfb-run -a)
//
// Uses a software WebGPU adapter unless SPARK_VOXEL_HARDWARE=1, so the scene
// is tiny and the voxels are 20 cm.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {_electron as electron} from '@playwright/test';
import {Vector3} from 'three';
import {blankProject,newScene,ProjectSchema,HostingSchema} from '../shared/project.mjs';
import {parseRecovery} from '../shared/recovery.mjs';
import {sceneMatrix} from '../shared/collision-selection.mjs';
import {parseVoxelMetadata,voxelBinReference} from '../shared/voxel-collision-files.mjs';
import {courtyardGaussians,voxelSolidTest,worldAlignedBox,writeSogScene} from '../tests/voxel-fixtures.mjs';

const root=path.resolve('test-output','voxel-collision-editor-'+Date.now()),folder=path.join(root,'project');
await fs.mkdir(path.join(folder,'config'),{recursive:true});
const stage=text=>console.log(text);
const diagnoseRecovery=async()=>{
 const read=async relative=>{
  const file=path.join(folder,relative),[data,stat]=await Promise.all([fs.readFile(file,'utf8'),fs.stat(file)]);
  return {data:JSON.parse(data),modifiedMs:stat.mtimeMs};
 };
 const autosave=await read('autosave.json').catch(error=>error.code==='ENOENT'?null:Promise.reject(error));
 if(!autosave)return {filePresent:false};
 const p=await read('config/tour.json'),h=await read('config/hosting.json');
 const project=ProjectSchema.parse(p.data),hosting=HostingSchema.parse(h.data),recovery=parseRecovery(autosave.data,hosting);
 const previous=project.scenes[0],restored=recovery?.project.scenes[0];
 return {
  filePresent:true,saveProjectMs:p.modifiedMs,saveHostingMs:h.modifiedMs,autosaveMs:autosave.modifiedMs,
  projectMatches:isDeepStrictEqual(project,recovery?.project),hostingMatches:isDeepStrictEqual(hosting,recovery?.hosting),
  colliderMatches:previous?.collider===restored?.collider,
  authoringMatches:isDeepStrictEqual(previous?.collisionAuthoring,restored?.collisionAuthoring),
  thumbnailMatches:isDeepStrictEqual(previous?.viewpoints.map(v=>v.thumbnail),restored?.viewpoints.map(v=>v.thumbnail))
 };
};

// The courtyard of the browser check, in a scene that is flipped, turned, scaled and moved.
const CENTRE=[20,5,-10],transform={position:[12,-3,7],rotation:[Math.PI,.6,0],scale:2},toLocal=sceneMatrix(transform).invert();
await writeSogScene(path.join(folder,'scene'),courtyardGaussians(CENTRE,transform));
const project=blankProject(),scene=newScene('scene','Courtyard','scene/lod-meta.json');
project.scenes=[scene];project.startScene=scene.id;scene.modes=['fly','jumps'];scene.transform=transform;
// The walking start stands on the floor one metre west of the centre, stored in scene coordinates.
scene.viewpoints[0].position=new Vector3(CENTRE[0]-1,CENTRE[1]+1.7,CENTRE[2]).applyMatrix4(toLocal).toArray();
const area=worldAlignedBox('area',[CENTRE[0],CENTRE[1]+1,CENTRE[2]],[3,4,3],transform);
// Authoring exactly as a version with paged collision saved it.
scene.collisionAuthoring={scope:'selected',format:'paged',volumes:[area],options:{detail:.5,pageSize:8,surface:'smooth',smoothing:.35,wallHeight:3,extrudeUp:false,ignoreTransparent:true,opacityCutoff:.15}};
await fs.writeFile(path.join(folder,'config/tour.json'),JSON.stringify(project));
await fs.writeFile(path.join(folder,'config/hosting.json'),JSON.stringify({assetBaseUrl:'./',sceneUrls:{}}));

const hardware=process.env.SPARK_VOXEL_HARDWARE==='1',gpu=hardware?[]:['--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--use-webgpu-adapter=swiftshader','--ignore-gpu-blocklist'];
const app=await electron.launch({...process.env.SPARK_PACKAGED?{executablePath:path.resolve('release/win-unpacked/3DGS Perspectives Studio.exe'),args:['--disable-background-timer-throttling',...gpu]}:{args:['.','--disable-background-timer-throttling',...gpu]},env:{...process.env,SPARK_TEST:'1',SPARK_TEST_PROFILE:path.join(root,'profile')},timeout:60000});
try{
 const page=await app.firstWindow();page.setDefaultTimeout(60000);
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 // The diagnostics flag exposes window.tourRuntime to this check.
 await page.waitForSelector('.studio');await page.goto(page.url()+'?diagnostics=1');
 const menu=async(group,label)=>{await page.getByRole('button',{name:group,exact:true}).click();await page.getByRole('menuitem',{name:label,exact:true}).click();};
 await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({filePaths:[folder],canceled:false});},folder);
 await menu('File','Open project');await page.waitForFunction(()=>window.tourRuntime?.ready,undefined,{timeout:120000});
 await menu('Tools','Set up collision');

 stage('Options of an older project');
 const optionsOpen=async()=>{if(!await page.getByLabel('Collision detail',{exact:true}).isVisible())await page.locator('.collision-editor details > summary').filter({hasText:'Options'}).click();};await optionsOpen();
 const detail=page.getByLabel('Collision detail',{exact:true}),sceneType=page.getByLabel('Scene type',{exact:true}),generate=page.getByRole('button',{name:'Generate collision',exact:true});
 assert.equal(await detail.inputValue(),'auto','the retired detail does not carry over');
 // The area is 3 m across, so Automatic resolves to 5 cm and says so.
 assert.deepEqual(await detail.locator('option').allInnerTexts(),['Automatic · 5 cm','5 cm','10 cm','20 cm','50 cm']);
 assert.equal(await sceneType.inputValue(),'open');assert.deepEqual(await sceneType.locator('option').allInnerTexts(),['Open (outdoor)','Room (enclosed)']);
 assert.equal(await page.getByLabel('Collision opacity threshold',{exact:true}).inputValue(),'0.1');
 for(const retired of ['Collision format','Page edge length · meters','Mesh smoothing','Additional headroom','Collision opacity cutoff'])assert.equal(await page.getByLabel(retired,{exact:true}).count(),0,retired+' is gone');
 assert.equal(await page.locator('.collision-editor .shape-row').count(),1);await generate.waitFor();assert.equal(await generate.isEnabled(),true);

 stage('Estimating scene bounds');
 // The area is emptied, then 'Use the whole scene' measures the scene and adds an ordinary box; undoing both restores the area.
 const areaBefore=await page.evaluate(()=>window.tourRuntime.active.collisionAuthoring.volumes);
 await page.locator('.collision-editor').getByRole('button',{name:'Delete',exact:true}).click();assert.equal(await generate.isEnabled(),false,'with no area there is nothing to generate');
 await page.getByRole('button',{name:'Use the whole scene',exact:true}).click();
 await page.getByText('A box now surrounds the scene. Check it, then generate.',{exact:true}).first().waitFor({timeout:120000});
 const bounds=await page.evaluate(()=>window.tourRuntime.active.collisionAuthoring);
 assert.equal(bounds.volumes.length,1);assert.equal(bounds.volumes[0].type,'box');assert.equal(bounds.volumes[0].operation,'add');assert.equal(bounds.scope,'selected');assert.equal('bounds' in bounds,false,'no bounds key is written');
 assert.ok(new Vector3(...bounds.volumes[0].position).distanceTo(new Vector3(CENTRE[0],CENTRE[1]+.8,CENTRE[2]).applyMatrix4(toLocal))<.5,'the estimated box is centred on the scene');
 assert.equal(await generate.isEnabled(),true,'the measured box is a walkable area');
 for(let step=0;step<2;step++)await menu('Edit','Undo');
 assert.deepEqual(await page.evaluate(()=>window.tourRuntime.active.collisionAuthoring.volumes),areaBefore,'undo restores the area');
 await optionsOpen();
 await detail.selectOption('0.2');

 stage('Cancelling');
 await generate.click();
 // Cancel is one element from the first progress message to the click: hold its handle, let progress run, then click it.
 const cancel=await page.locator('.collision-progress .cancel').elementHandle();assert.ok(cancel,'the progress block is there');
 await page.waitForFunction(()=>/\S/.test(document.querySelector('.collision-progress .phase')?.textContent||''),undefined,{timeout:60000});
 assert.equal(await cancel.evaluate(element=>element.isConnected),true,'Cancel is still the same element after progress messages');await cancel.click({force:true});
 await page.getByText(/^Collision generation cancelled\./).first().waitFor();
 assert.equal(await fs.stat(path.join(folder,'colliders')).then(()=>true,()=>false),false,'a cancelled job writes nothing');
 assert.equal(await page.evaluate(()=>window.tourRuntime.active.collider),'');

 stage('Generating ('+(hardware?'hardware':'software')+' WebGPU)');
 await generate.click();
 const result=page.locator('.c-status span').filter({hasText:/voxels/});await result.waitFor({timeout:300000});
 const summary=await result.innerText();
 assert.match(summary,/^20 cm voxels · \d+ kB · \d+ s$/,'the summary names voxel size, file size and time');
 assert.equal(await page.locator('.collision-editor [role=alert]').count(),0,'no warnings for a small file');
 const ref=await page.evaluate(()=>window.tourRuntime.active.collider);
 assert.match(ref,/^colliders\/[0-9a-f-]{36}\/scene\.voxel\.json$/);
 assert.deepEqual(await page.evaluate(()=>window.tourRuntime.active.colliderTransform),{position:[0,0,0],rotation:[0,0,0],scale:1});
 assert.deepEqual((await fs.readdir(path.join(folder,path.dirname(ref)))).sort(),['scene.voxel.bin','scene.voxel.json']);
 assert.deepEqual(await fs.readdir(path.join(folder,'colliders')),[path.basename(path.dirname(ref))],'no staging folder is left');
 const json=await fs.readFile(path.join(folder,ref)),bin=await fs.readFile(path.join(folder,voxelBinReference(ref))),metadata=parseVoxelMetadata(new Uint8Array(json),bin.byteLength);
 // The record of what the voxels were made from: the scene transform, the authored box, and the walking start as the starting point.
 assert.deepEqual(metadata.studio.sourceTransform,transform);assert.deepEqual(metadata.studio.volumes,[area]);assert.equal(metadata.studio.scope,'selected');
 assert.deepEqual(metadata.studio.options,{detail:.2,sceneType:'open',opacityCutoff:.1});assert.deepEqual(metadata.studio.capsule,{height:1.7,radius:.2});
 [CENTRE[0]-1,CENTRE[1]+1.7-.425,CENTRE[2]].forEach((value,axis)=>assert.ok(Math.abs(metadata.studio.seed[axis]-value)<1e-6,'the starting point is the walking start in the world, a quarter capsule lower'));
 const solid=voxelSolidTest(metadata,new Uint32Array(bin.buffer,bin.byteOffset,bin.byteLength>>2)),[cx,cy,cz]=CENTRE;
 assert.ok(!solid(cx-1,cy+1.2,cz)&&!solid(cx+1.1,cy+1,cz),'open above the floor on both sides of the wall');
 assert.ok(solid(cx,cy-.4,cz)&&solid(cx+.6,cy+.8,cz)&&solid(cx+2.2,cy+1,cz),'solid below the floor, in the wall and outside the area');

 stage('Saving and reopening');
 await page.getByRole('button',{name:'Save',exact:true}).click();await page.getByText('Project saved.',{exact:true}).waitFor();
 const saved=JSON.parse(await fs.readFile(path.join(folder,'config/tour.json'),'utf8')).scenes[0];
 assert.equal(saved.collider,ref);assert.deepEqual(saved.collisionAuthoring.options,{detail:.2,sceneType:'open',opacityCutoff:.1});assert.equal('format' in saved.collisionAuthoring,false);
 assert.equal('bounds' in saved.collisionAuthoring,false,'the panel writes no bounds key');assert.deepEqual(saved.collisionAuthoring.volumes,[area],'the area is what it was before the measured box was undone');assert.deepEqual(saved.modes,['fly','jumps'],'the panel does not write the modes');
 // The editor activates the collision when the job completes, so the runtime has it in use: in the
 // world frame of this flipped, turned, scaled and moved scene, where the floor is at CENTRE's
 // height and the walking start has room to stand.
 const live=()=>page.evaluate(([cx,cy,cz])=>{
  const r=window.tourRuntime,down=(x,z)=>r.voxels?.queryRay(x,cy+2.5,z,0,-1,0,6)?.y??null,place=r.standingPlace({x:cx-1,y:cy+1.7,z:cz},.5);
  return {state:r.collisionState,message:r.collisionMessage,voxel:r.voxels?.voxelResolution,floor:down(cx-1,cz),wallTop:down(cx+.6,cz),place:place&&place.toArray(),walker:!!r.walker.collision,info:r.collisionInfo&&{voxelSize:r.collisionInfo.voxelSize,json:r.collisionInfo.bytes.json,bin:r.collisionInfo.bytes.bin,studio:!!r.collisionInfo.studio}};
 },CENTRE);
 const inUse=(runtime,when)=>{
  assert.equal(runtime.state,'ready',when+': '+runtime.message);assert.equal(runtime.voxel,.2);assert.equal(runtime.walker,true,when+': the walker has it');assert.deepEqual(runtime.info,{voxelSize:.2,json:json.byteLength,bin:bin.byteLength,studio:true},when+': the runtime knows the voxel size, both file sizes and the Studio record');
  assert.ok(Math.abs(runtime.floor-CENTRE[1])<=.2+1e-6,`${when}: the floor is where the scene's floor is in the world: ${runtime.floor}`);
  assert.ok(Math.abs(runtime.wallTop-(CENTRE[1]+1.6))<=.2+1e-6,`${when}: and the wall where the wall is: ${runtime.wallTop}`);
  assert.ok(runtime.place&&Math.abs(runtime.place[1]-runtime.floor)<1e-6&&Math.hypot(runtime.place[0]-(CENTRE[0]-1),runtime.place[2]-CENTRE[2])<=.5,`${when}: a visitor can stand at the walking start: ${runtime.place}`);
 };
 await page.waitForFunction(()=>window.tourRuntime.collisionState==='ready',undefined,{timeout:30000});
 const activated=await live();inUse(activated,'after generating');
 await page.screenshot({path:path.join(root,'generated.png')});
 const afterSaveRecovery=await diagnoseRecovery();
 await page.reload();await menu('File','Open project');
 await page.waitForFunction(()=>window.tourRuntime?.ready||[...document.querySelectorAll('.modal-shade h2')].some(heading=>heading.textContent==='Recover unsaved changes?'),undefined,{timeout:120000});
 const recoveryPrompt=await page.getByRole('heading',{name:'Recover unsaved changes?',exact:true}).isVisible();
 if(recoveryPrompt){
  const evidence={afterSaveRecovery,afterReopeningRecovery:await diagnoseRecovery()};
  await fs.writeFile(path.join(root,'unexpected-recovery.json'),JSON.stringify(evidence,null,2));
  assert.fail('Reopening prompted for recovery: '+JSON.stringify(evidence));
 }
 // Reopened, the scene loads the saved pair again.
 await page.waitForFunction(()=>window.tourRuntime.collisionState==='ready',undefined,{timeout:30000});
 const reopened=await live();inUse(reopened,'after reopening');
// Walk can be tested here although the scene offers only Free fly and Viewpoints; the scene's modes stay as they are.
const tested=await page.evaluate(async()=>{const r=window.tourRuntime,modes=[...r.active.modes],before=r.mode,entered=await r.walkTest(),walk={mode:r.mode,feet:r.walker.feet?.toArray?.()};r.stopWalkTest();return {modes,after:[...r.active.modes],before,entered,walk,restored:r.mode,stand:r.canStandAtWalkingStart()};});
assert.equal(tested.entered,true);assert.equal(tested.walk.mode,'explore');assert.equal(tested.restored,tested.before,'stopping the test returns to the earlier mode');assert.deepEqual(tested.after,tested.modes,'the scene modes are unchanged');assert.deepEqual(tested.modes,['fly','jumps']);assert.equal(tested.stand,true);
 await menu('Tools','Set up collision');await optionsOpen();
 assert.equal(await page.getByLabel('Collision detail',{exact:true}).inputValue(),'0.2');assert.equal(await page.evaluate(()=>window.tourRuntime.active.collider),ref);
 assert.deepEqual(errors,[]);
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify({summary,ref,hardware,grid:metadata.gridBounds,bytes:{json:json.byteLength,bin:bin.byteLength},runtime:{activated,reopened}},null,2));
 console.log('PASS: retired options migrate, bounds estimate, cancel, voxel generation, saved file pair, the collision in use by the runtime after generating and after reopening, and reopened authoring. '+summary+' '+root);
}catch(error){
 const page=await app.firstWindow().catch(()=>null);
 if(page){await page.screenshot({path:path.join(root,'failure.png')}).catch(()=>{});await fs.writeFile(path.join(root,'failure.txt'),await page.locator('body').innerText()).catch(()=>{});await fs.writeFile(path.join(root,'failure.json'),JSON.stringify({error:String(error),runtime:await page.evaluate(()=>{const r=window.tourRuntime;return {ready:r?.ready,status:r?.status,collider:r?.active?.collider};}).catch(()=>null)},null,2)).catch(()=>{});}
 throw error;
}finally{await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(win=>win.destroy())).catch(()=>{});await app.close();}
