// Run after npm run build, or select a packaged build with SPARK_RADIX_EDITOR_EXE.
import {_electron as electron,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {blankProject,newScene,ProjectSchema} from '../shared/project.mjs';
import {singleSogFixture} from '../tests/sog-fixtures.mjs';
import {voxelScene} from '../tests/voxel-fixture.mjs';
import {writeCollider} from './voxel-runtime-harness.mjs';

const root=path.resolve('test-output','bubble-placement-'+Date.now()),folder=path.join(root,'tour');
const file=path.join(folder,'config/tour.json');
await fs.mkdir(path.dirname(file),{recursive:true});
// Look down world -X. Two walls cover only the left half of the scan.
// The first wall starts at x=5.5, the second at 4.5 and the scan at 2.6.
const walls=voxelScene({size:[10,6,6],origin:[0,0,-1],res:.1})
 .box(5.3,0,1.5,5.5,6,5).box(4.3,0,1.5,4.5,6,5);
const scene=newScene('scan','Scan','sample.sog');
scene.transform={scale:2.5,position:[2,-1,1.5],rotation:[0,Math.PI/2,0]};
scene.collider=await writeCollider(folder,'walls',walls,scene.transform);
scene.colliderTransform=structuredClone(scene.transform);
scene.viewpoints[0].thumbnail='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD7/bAAAAAElFTkSuQmCC';
const bare={...scene,id:'bare',name:'Splats only',collider:''};
const stale={...scene,id:'stale',name:'Stale walls',collider:await writeCollider(folder,'stale',walls,{...scene.transform,scale:1})};
await fs.writeFile(file,JSON.stringify(ProjectSchema.parse({...blankProject(),scenes:[scene,bare,stale],startScene:scene.id})));
await fs.writeFile(path.join(folder,'config/hosting.json'),JSON.stringify({assetBaseUrl:'./',sceneUrls:{}}));
await fs.writeFile(path.join(folder,'sample.sog'),singleSogFixture());
const exe=process.env.SPARK_RADIX_EDITOR_EXE,api=process.env.SPARK_RADIX_TEST_BACKEND||'webgpu';
const args=['--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-features=CalculateNativeWinOcclusion','--enable-webgl','--enable-unsafe-webgpu'];
if(api==='webgpu-gl')args.push('--use-angle=swiftshader','--enable-unsafe-swiftshader');
const app=await electron.launch({...exe?{executablePath:path.resolve(exe),args}:{args:['.',...args]},
 env:{...process.env,SPARK_TEST:'1',SPARK_TEST_PROFILE:path.join(root,'profile')},timeout:60000});
let page;
try{
 page=await app.firstWindow();page.setDefaultTimeout(12000);
 await app.evaluate(({BrowserWindow,dialog},folder)=>{
  const win=BrowserWindow.getAllWindows()[0];win.setSize(1500,920);win.showInactive();
  dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});
  dialog.showMessageBox=async()=>({response:1,checkboxChecked:false});
 },folder);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.waitForSelector('.studio');
 const url=new URL(page.url());url.searchParams.set('diagnostics','1');url.searchParams.set('radixBackend',api);
 await page.goto(url.href);
 const button=name=>page.getByRole('button',{name,exact:true});
 const place=page.locator('.canvas-tools').getByRole('button',{name:'Place bubble on scene',exact:true});
 await page.getByRole('navigation',{name:'Editor menu'}).getByRole('button',{name:'File',exact:true}).click();
 await page.getByRole('menuitem',{name:'Open project',exact:true}).click();
 const ready=(id,collision)=>page.waitForFunction(([id,collision])=>{
  const r=window.tourRuntime;
  return r?.active?.id===id&&r.ready&&!r.loading&&r.collisionState===collision&&r.getRenderStats().shown>0&&r.mesh.proxy.count>0;
 },[id,collision],{timeout:45000});
 await ready(scene.id,'ready');
 const count=()=>page.evaluate(()=>window.__studioCloseState().project.scenes.find(s=>s.id===window.tourRuntime.active.id).hotspots.length);
 const click=async x=>{
  await place.click();
  const pos=await page.evaluate(x=>{
   const r=window.tourRuntime,b=r.renderer.domElement.getBoundingClientRect();
   const p=r.content.localToWorld(r.camera.position.clone().set(x,1.76,.24)).project(r.camera);
   return [b.left+(p.x+1)*b.width/2,b.top+(1-p.y)*b.height/2];
  },x);
  await page.mouse.click(...pos);
  await expect.poll(count).toBe(1);
  await page.waitForFunction(()=>window.tourRuntime.selected?.userData.hotspot);
  const result=await page.evaluate(([x,y])=>{
   const r=window.tourRuntime,b=r.renderer.domElement.getBoundingClientRect();
   const world=r.selected.getWorldPosition(r.camera.position.clone()),p=world.clone().project(r.camera);
   return {local:r.selected.position.toArray(),world:world.toArray(),distance:world.distanceTo(r.camera.getWorldPosition(world.clone())),
    error:Math.hypot(x-b.left-(p.x+1)*b.width/2,y-b.top-(1-p.y)*b.height/2),gizmo:r.gizmo.enabled};
  },pos);
  console.log(api,x,result);
  assert.ok(result.error<2,'bubble center under the pointer');
  assert.ok(result.gizmo);
  return result;
 };
 const undo=async()=>{await button('Undo').click();await expect.poll(count).toBe(0);};
 const wall=await click(-.3);
 assert.ok(wall.world[0]>5.5&&wall.world[0]<5.62,'camera side of first wall');
 await undo();
 const splat=await click(.3);
 assert.ok(splat.world[0]>2.6&&splat.world[0]<(api==='webgpu'?2.72:3.8),'camera side of visible splats');
 await undo();
 const miss=await click(1.45);
 assert.ok(Math.abs(miss.distance-.5)<1e-6,'empty space uses half a world meter');
 await expect(page.getByText(/No surface found. Bubble placed 0.5 m away/)).toBeVisible();
 await undo();
 await place.click();
 await expect(page.locator('.stage canvas').first()).toHaveCSS('cursor','crosshair');
 await page.keyboard.press('Escape');
 await page.mouse.click(740,460);assert.equal(await count(),0);
 for(const [next,state] of [[bare,'none'],[stale,'stale']]){
  await page.getByRole('tab',{name:'Scenes',exact:true}).click();
  await page.locator('.object-row strong').getByText(next.name,{exact:true}).click();
  await ready(next.id,state);
  const hit=await click(-.3);
  assert.ok(Math.abs(hit.world[0]-splat.world[0])<.005,'missing or stale collision uses foreground splats');
  await button('Save').click();
  await expect.poll(async()=>JSON.parse(await fs.readFile(file,'utf8')).scenes.find(s=>s.id===next.id).hotspots[0]?.position).toEqual(hit.local);
 }
 assert.deepEqual(errors,[]);
 console.log('Bubble placement passed',root);
}catch(error){
 console.error(root);
 await page?.screenshot({path:path.join(root,'failure.png')}).catch(()=>{});
 throw error;
}finally{await app.close();}
