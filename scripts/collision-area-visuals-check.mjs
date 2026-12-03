// Studio regression for the batched collision area overlay. Build Vite first.
// SPARK_AREA_BACKEND=webgpu-gl exercises the same Three renderer's fallback.
// SPARK_AREA_EXE optionally points to a freshly packaged Windows Studio.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {_electron as electron} from '@playwright/test';
import {blankProject,newScene} from '../shared/project.mjs';
import {floorOutline} from '../shared/collision-outline.mjs';
import {courtyardGaussians,writeSogScene} from '../tests/voxel-fixtures.mjs';

const backend=process.env.SPARK_AREA_BACKEND||'webgpu';
assert.ok(['webgpu','webgpu-gl'].includes(backend));
const root=path.resolve('test-output','collision-area-'+Date.now()),folder=path.join(root,'project');
await fs.mkdir(path.join(folder,'config'),{recursive:true});
const transform={position:[0,0,0],rotation:[0,0,0],scale:1};
await writeSogScene(path.join(folder,'scene'),courtyardGaussians([0,0,0],transform));
const box=(id,position,size,operation='add',rotation=[0,0,0])=>({id,type:'box',position,size,operation,rotation});
const tilted=box('tilted',[0,3,-2],[37,8,25],'add',[.42,.3,.24]);
const hole=box('hole',[3,2,2],[5,6,4],'remove');
const hidden=box('overlap',[-5,3,3],[3,8,3]);
const outer=box('outer',[-20,3,3],[8,8,8]);
const shapes=[tilted,hole,hidden,outer];
const project=blankProject(),scene=newScene('scene','Collision area, 37 m','scene/lod-meta.json');
project.scenes=[scene];project.startScene=scene.id;scene.transform=transform;
scene.viewpoints[0].position=[0,1.7,4];scene.walkStart=scene.viewpoints[0].id;
scene.collisionAuthoring={scope:'selected',volumes:shapes,options:{}};
await fs.writeFile(path.join(folder,'config/tour.json'),JSON.stringify(project));
await fs.writeFile(path.join(folder,'config/hosting.json'),JSON.stringify({assetBaseUrl:'./',sceneUrls:{}}));

const software=process.env.SPARK_AREA_SOFTWARE==='1'?
 ['--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--use-webgpu-adapter=swiftshader','--ignore-gpu-blocklist']:[];
const executablePath=process.env.SPARK_AREA_EXE;
const app=await electron.launch({
 ...(executablePath?{executablePath,args:software}:{args:['.',...software]}),
 env:{...process.env,SPARK_TEST:'1',SPARK_TEST_PROFILE:path.join(root,'profile')},timeout:60000
});
try{
 const page=await app.firstWindow(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
 await page.waitForSelector('.studio');await page.goto(page.url()+'?diagnostics=1&radixBackend='+backend);
 await app.evaluate(({BrowserWindow,dialog},folder)=>{
  BrowserWindow.getAllWindows()[0].setContentSize(1440,920);
  dialog.showOpenDialog=async()=>({filePaths:[folder],canceled:false});
 },folder);
 const menu=async(group,label)=>{
  await page.getByRole('navigation',{name:'Editor menu'}).getByRole('button',{name:group,exact:true}).click();
  await page.getByRole('menuitem',{name:label,exact:true}).click();
 };
 await menu('File','Open project');
 await page.waitForFunction(()=>window.tourRuntime?.ready,undefined,{timeout:120000});
 await menu('Tools','Generate collider');
 await page.getByLabel('Collision detail',{exact:true}).waitFor();
 const actualBackend=await page.evaluate(()=>window.tourRuntime.backend.stats.backend);
 assert.equal(actualBackend,backend,'test runs on the requested renderer');
 const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 const place=async(position,target)=>{
  await page.evaluate(([p,t])=>{
   const r=window.tourRuntime,d=t.map((v,i)=>v-p[i]);
   r.stopFlight();r.navigator=undefined;r.thumbnailPending=undefined;r.currentViewpoint='';
   r.rig.position.set(...p);r.rig.rotation.set(0,Math.atan2(-d[0],-d[2]),0);
   r.camera.position.set(0,0,0);r.camera.rotation.set(Math.asin(d[1]/Math.hypot(...d)),0,0,'YXZ');
  },[position,target]);
  await settle();
 };
 const show=async(volumes,selected=tilted.id)=>{
  await page.evaluate(([volumes,selected])=>{
   const r=window.tourRuntime;r.setCollisionSelection(r.active.id,volumes,selected);
  },[volumes,selected]);
  await settle();
 };
 await show(shapes);
 await place([38,26,42],[0,1,-2]);
 await page.locator('canvas').first().screenshot({path:path.join(root,'outside.png')});
 await place([-3,1.7,6],[8,2,-8]);
 await page.locator('canvas').first().screenshot({path:path.join(root,'inside.png')});
 const geometry=await page.evaluate(()=>{
  const r=window.tourRuntime,g=r.overlay.getObjectByName('collision-area-visuals');
  const read=(name,key)=>{const a=g.getObjectByName(name)?.geometry.getAttribute(key);return a?Array.from({length:a.count},(_,i)=>[a.getX(i),a.getY(i),a.getZ(i)]):[];};
  return {ground:r.active.viewpoints[0].position[1]-r.walkCapsule(false).height,
   edge:read('selectedCore','instanceStart'),frameEnds:[...read('selectedFrame','instanceStart'),...read('selectedFrame','instanceEnd')],
   fence:read('selectedFence','position'),marker:read('start','instanceStart'),names:g.children.map(c=>c.name)};
 });
 const outline=floorOutline(tilted,transform,geometry.ground);
 assert.equal(outline.points.length,5,'the tilted fixture crosses five faces');
 assert.ok(geometry.edge.length>0&&geometry.edge.every(p=>Math.abs(p[1]-outline.points[0].y)<.00001),'outline lies on the actual tilted section');
 assert.ok(geometry.frameEnds.length>0&&geometry.frameEnds.every(p=>p[1]>=geometry.ground-.000001),'frame clips at ground');
 assert.ok(Math.abs(Math.max(...geometry.fence.map(p=>p[1]))-Math.min(...geometry.fence.map(p=>p[1]))-1.2)<.00001,'fence rises 1.2 m');
 assert.ok(geometry.names.includes('dashes')&&geometry.marker.length===49,'inner dashes and walking start marker');
 const many=count=>[...shapes,...Array.from({length:count-shapes.length},(_,i)=>
  box('load'+i,[(i%12)*5-25,2,Math.floor(i/12)*5-15],[3,5,3],i%3===0?'remove':'add'))];
 await show(many(30));
 const draws=await page.evaluate(()=>{
  const r=window.tourRuntime,g=r.overlay.getObjectByName('collision-area-visuals');
  // Compare the same frame with and without this layer, keeping every other Studio draw.
  const draw=()=>{const before=r.renderer.info.render.drawCalls;r.withOverlay(r.scene,r.overlay,()=>r.renderer.render(r.scene,r.camera));return r.renderer.info.render.drawCalls-before;};
  const on=draw();g.visible=false;const off=draw();g.visible=true;
  return on-off;
 });
 assert.ok(draws>0&&draws<=14,'area draw calls: '+draws);
 const metrics=await page.evaluate(([shapes,many])=>{
  const r=window.tourRuntime,selection=r.collisionSelection;
  const open=(volumes)=>{r.setCollisionSelection(r.active.id,volumes,volumes[0].id);selection.syncArea(r.active,r.walkCapsule(false),false,true);};
  const measure=[];for(let i=0;i<7;i++){open(shapes);const start=performance.now();open(many);measure.push(performance.now()-start);}
  r.clearCollisionSelection();
  const baseline=r.renderer.info.memory.geometries,draw=()=>r.withOverlay(r.scene,r.overlay,()=>r.renderer.render(r.scene,r.camera));
  for(let i=0;i<20;i++){open(shapes);draw();r.clearCollisionSelection();draw();}
  return {measure,baseline,final:r.renderer.info.memory.geometries};
 },[shapes,many(128)]);
 const sorted=metrics.measure.slice(2).sort((a,b)=>a-b);
 assert.ok(sorted[2]<50,'128-shape median rebuild: '+JSON.stringify(metrics.measure));
 assert.equal(metrics.final,metrics.baseline,'area geometries released after twenty open/close cycles');
 await show(shapes);
 const conditions=await page.evaluate(()=>{
  const r=window.tourRuntime,g=r.overlay.getObjectByName('collision-area-visuals'),s=r.collisionSelection,c=r.walkCapsule(false);
  s.syncArea(r.active,c,true,true);
  const collisionNames=g.children.map(c=>c.name);
  s.syncArea(r.active,c,true,false);
  return {collisionNames,hidden:!g.visible};
 });
 assert.ok(conditions.hidden&&!conditions.collisionNames.includes('frame')&&!conditions.collisionNames.includes('fence'));
 assert.ok(conditions.collisionNames.includes('selectedFrame'));
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({backend,draws,metrics,screenshots:root},null,2));
}finally{
 await app.evaluate(({app})=>app.exit(0)).catch(()=>{});
 await app.close().catch(()=>{});
}
