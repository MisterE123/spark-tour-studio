// Studio regression for the batched collision area overlay. Build Vite first.
// SPARK_AREA_BACKEND=webgpu-gl exercises the same Three renderer's fallback.
// SPARK_AREA_EXE optionally points to a freshly packaged Windows Studio.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {_electron as electron} from '@playwright/test';
import {blankProject,newScene} from '../shared/project.mjs';
import {Euler,Quaternion,Vector3} from 'three';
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
const sphere={id:'ball',type:'ball',operation:'add',position:[-4,0,2],rotation:[0,0,0],size:[5,5,5]};
const shapes=[tilted,hole,hidden,outer,sphere];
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
 page.setDefaultTimeout(20000);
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
 await menu('Tools','Set up collision');
 if(!await page.getByLabel('Collision detail',{exact:true}).isVisible())await page.locator('.collision-editor details > summary').filter({hasText:'Options'}).click();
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

 if(process.env.SPARK_AREA_INTERACTION==='1'){
  const selectedShape=()=>page.evaluate(()=>structuredClone(window.tourRuntime.getSelectedCollisionVolume()));
  const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
  const clickAt=async ([x,y])=>{await page.mouse.move(x,y);await page.mouse.click(x,y);await settle();};
  const resize=async({axis=0,sign=1,ball=false,delta=1.2}={})=>{
   const data=await page.evaluate(({axis,sign,ball,delta})=>{
    const r=window.tourRuntime,l=r.collisionSelection;
    r.scene.updateMatrixWorld(true);l.syncHandles();
    const h=l.wallHandles().find(o=>{const f=o.userData.collisionFace;return f.axis===axis&&f.sign===sign&&f.ball===ball&&o.visible;});
    if(!h)throw Error('No visible handle '+JSON.stringify({axis,sign,ball}));
    const start=h.getWorldPosition(r.rig.position.clone()),a=r.rig.position.clone().set(0,0,0).setComponent(axis,1).applyQuaternion(h.getWorldQuaternion(r.rig.quaternion.clone()));
    const rect=r.renderer.domElement.getBoundingClientRect(),screen=p=>{p.project(r.camera);return [rect.left+(p.x+1)*rect.width/2,rect.top+(1-p.y)*rect.height/2];};
    const from=screen(start.clone()),to=screen(start.addScaledVector(a,delta));
    return {from,to,onCanvas:document.elementFromPoint(...from)===r.renderer.domElement};
   },{axis,sign,ball,delta});
   assert.ok(data.onCanvas,'handle is on the uncovered canvas: '+JSON.stringify(data));
   await page.mouse.move(...data.from);
   await page.mouse.down();
   assert.equal(await page.evaluate(()=>window.tourRuntime.gizmo.dragging),true,'pressing the disc starts a real resize drag');
   await page.mouse.move(...data.to,{steps:10});await page.mouse.up();await settle();
  };
  console.log('Checking direct tilted-wall drag and history');
  // Use the actual editor callback so project history is exercised by Undo.
  await page.locator('.collision-editor .shape-row .row-main').filter({hasText:'37 × 25'}).click();
  await page.getByRole('button',{name:'Rotate',exact:true}).click();
  const xWall=new Vector3(tilted.size[0]/2,0,0).applyEuler(new Euler(...tilted.rotation,'YXZ')).add(new Vector3(...tilted.position));
  await place(xWall.clone().add(new Vector3(14,8,10)).toArray(),xWall.toArray());
  const before=await selectedShape();
  await resize();
  const changed=await selectedShape();
  assert.ok(changed.size[0]>before.size[0]+.2,'X wall moved out');
  assert.ok(distance(changed.rotation,before.rotation)<1e-6,'tilted box keeps its rotation when resizing');
  const fixed=v=>new Quaternion().setFromEuler(new Euler(...v.rotation,'YXZ'));
  const wall=v=>new Vector3(-v.size[0]/2,0,0).applyQuaternion(fixed(v)).add(new Vector3(...v.position)).toArray();
  assert.ok(distance(wall(before),wall(changed))<1e-6,'opposite tilted wall stayed fixed');
  assert.equal(await page.evaluate(()=>window.tourRuntime.gizmo.getMode()),'rotate','resize restores Rotate');
  await menu('Edit','Undo');await settle();assert.deepEqual((await selectedShape()).size,before.size,'one undo reverses the whole drag');

  console.log('Checking nested outline picking');
  // Click the visible inner hole without touching the selected box gizmo or a disc.
  await place([13,13,17],[2,0,0]);
  const rim=await page.evaluate(()=>{
   const r=window.tourRuntime,points=r.collisionSelection.area.outlines.get('hole'),rect=r.renderer.domElement.getBoundingClientRect();
   const p=points[0].clone().lerp(points[1],.5).project(r.camera);
   return [rect.left+(p.x+1)*rect.width/2,rect.top+(1-p.y)*rect.height/2];
  });
  await clickAt(rim);assert.equal((await selectedShape()).id,'hole');


  await page.locator('.collision-editor .shape-row .row-main').filter({hasText:'37 × 25'}).click();
  await page.getByRole('button',{name:'Rotate',exact:true}).click();
  await place([25,14,22],[0,3,-2]);
  for(const axis of ['X','Y','Z']){
   console.log('Checking Rotate '+axis);
   const candidates=await page.evaluate(axis=>{
    const r=window.tourRuntime;r.scene.updateMatrixWorld(true);
    const group=r.gizmo.getHelper().children.find(c=>c.gizmo).gizmo.rotate;group.updateMatrixWorld(true);
    const ring=group.children.find(o=>o.isMesh&&o.name===axis&&o.visible&&o.geometry.attributes.position.count>30);
    if(!ring)throw Error('No ring '+axis);
    const centre=r.selected.getWorldPosition(r.rig.position.clone()),unit=r.rig.position.clone().set(axis==='X'?1:0,axis==='Y'?1:0,axis==='Z'?1:0).applyQuaternion(r.selected.getWorldQuaternion(r.rig.quaternion.clone()));
    const rect=r.renderer.domElement.getBoundingClientRect(),position=ring.geometry.attributes.position;
    const screen=p=>{p.project(r.camera);return [rect.left+(p.x+1)*rect.width/2,rect.top+(1-p.y)*rect.height/2];};
    const n=Math.min(100,position.count);
    return Array.from({length:n},(_,i)=>{
     const p=r.rig.position.clone().fromBufferAttribute(position,Math.floor(i*position.count/n)).applyMatrix4(ring.matrixWorld);
     const from=screen(p.clone()),to=screen(p.sub(centre).applyAxisAngle(unit,.35).add(centre));
     const q=r.collisionPointer({clientX:from[0],clientY:from[1]});
     return {from,to,valid:document.elementFromPoint(...from)===r.renderer.domElement&&!r.collisionSelection.pickHandle(r.camera,q.pointer,q.width,q.height)};
    }).filter(c=>c.valid&&Math.hypot(c.to[0]-c.from[0],c.to[1]-c.from[1])>=6);
   },axis);
   let point;
   for(const candidate of candidates){
    await page.mouse.move(...candidate.from);
    if(await page.evaluate(()=>window.tourRuntime.gizmo.axis)===axis){point=candidate;break;}
   }
   assert.ok(point,'Rotate ring is reachable: '+axis);
   const before=await selectedShape();
   await page.mouse.down();assert.equal(await page.evaluate(()=>window.tourRuntime.gizmo.dragging),true);
   await page.mouse.move(...point.to,{steps:12});await page.mouse.up();await settle();
   const after=await selectedShape();
   assert.ok(distance(after.rotation,before.rotation)>.015,'Rotate '+axis+' changes rotation');
   assert.ok(distance(after.position,before.position)<1e-6&&distance(after.size,before.size)<1e-6);
  }
  await place([220,150,240],[0,3,-2]);
  assert.equal(await page.evaluate(()=>window.tourRuntime.collisionSelection.wallHandles().filter(h=>h.visible).length),0,'small projected shape hides resize discs');
  assert.equal(await page.evaluate(()=>window.tourRuntime.gizmo.getMode()),'rotate');

  console.log('Checking radial resize');
  await page.locator('.collision-editor .shape-row .row-main').filter({hasText:'Ball'}).first().click();
  await place([2,3,13],[-4,1,2]);
  assert.equal(await page.evaluate(()=>window.tourRuntime.gizmo.getMode()),'translate');
  const small=await selectedShape();await resize({ball:true});const larger=await selectedShape();
  assert.ok(larger.size[0]>small.size[0]+.2,'ball resize increases radius');
  assert.ok(distance(larger.position,small.position)<1e-6&&distance(larger.rotation,small.rotation)<1e-6);
  await menu('Edit','Undo');await settle();assert.deepEqual((await selectedShape()).size,small.size);
  await page.getByRole('button',{name:'Add a box to the walkable area',exact:true}).click();
  await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>!!window.tourRuntime.collisionPick),false);
  await page.locator('canvas').first().screenshot({path:path.join(root,'interaction.png')});

 }

 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({backend,draws,metrics,screenshots:root},null,2));
}finally{
 await app.evaluate(({app})=>app.exit(0)).catch(()=>{});
 await app.close().catch(()=>{});
}
