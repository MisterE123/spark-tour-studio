// Screenshots of the collision panel and its 3D area visuals as they are today,
// for specs/collision/panel/README.md. Not a check: it asserts nothing.
//
//   npx vite build
//   xvfb-run -a -s "-screen 0 1700x2400x24" node specs/collision/panel/current/capture.mjs [small|medium|large|panel ...]
//
// Writes a stand-in scene (flat ground 200 m across with light and dark patches,
// a few blocks near the middle) and three projects that author a 5 m, a 37 m
// and a 188 m area on it, opens each in the Studio on a software WebGPU
// adapter and saves PNGs beside this file.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {_electron as electron} from '@playwright/test';
import {Quaternion} from 'three';
import {Column,DataTable,MemoryFileSystem,Transform,dataTableToChunkSource,logger,writeLodSource} from '@playcanvas/splat-transform';
import {blankProject,newScene} from '../../../../shared/project.mjs';

const out=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve('test-output','panel-capture-'+Date.now());
const only=process.argv.slice(2);

// ---- stand-in scene -------------------------------------------------------
function standIn(){
 const g=[];
 const add=(x,y,z,size,thin,colour)=>{const scale=[size,size,size];if(thin>=0)scale[thin]=size*.2;g.push({x,y,z,scale,colour});};
 const hash=(a,b)=>{const s=Math.sin(a*127.1+b*311.7)*43758.5453;return s-Math.floor(s);};
 // ground: grass (dark), a bright gravel cross, and pale paving near the middle
 const ground=(x,z)=>{const path=Math.abs(x)<1.6||Math.abs(z+3)<1.6,paved=Math.abs(x)<9&&Math.abs(z)<9,n=hash(Math.round(x*2),Math.round(z*2))*.08;return path?[.86+n,.84+n,.78+n]:paved&&(Math.floor(x/3)+Math.floor(z/3))%2===0?[.72+n,.7+n,.66+n]:[.16+n,.3+n,.13+n];};
 for(let x=-100;x<100;x+=1.25)for(let z=-100;z<100;z+=1.25){if(Math.abs(x)<22&&Math.abs(z)<22)continue;add(x+.6,0,z+.6,.85,1,ground(x,z));}
 for(let x=-22;x<22;x+=.3)for(let z=-22;z<22;z+=.3)add(x+.15,0,z+.15,.2,1,ground(x,z));
 const block=(cx,cz,w,h,d,colour,step=.3)=>{
  for(let x=-w/2;x<=w/2;x+=step)for(let y=0;y<=h;y+=step){add(cx+x,y,cz-d/2,step*.65,2,colour);add(cx+x,y,cz+d/2,step*.65,2,colour);}
  for(let z=-d/2;z<=d/2;z+=step)for(let y=0;y<=h;y+=step){add(cx-w/2,y,cz+z,step*.65,0,colour);add(cx+w/2,y,cz+z,step*.65,0,colour);}
  for(let x=-w/2;x<=w/2;x+=step)for(let z=-d/2;z<=d/2;z+=step)add(cx+x,h,cz+z,step*.65,1,colour.map(v=>v*.8));
 };
 block(7,-9,6,5,9,[.8,.74,.62]);                                   // chapel, bright
 block(-8,6,3,2.4,3,[.25,.22,.2]);                                  // dark shed
 for(let i=0;i<14;i++)block(-10+(i%7)*2.2,-2+Math.floor(i/7)*3,.7,1.1,.2,[.62,.62,.6],.15);   // headstones
 for(const [x,z] of [[40,35],[-55,20],[-30,-60],[70,-40],[15,75]])block(x,z,10,7,10,[.55,.5,.45],.8);   // far buildings
 return g;
}
async function writeScene(folder){
 const gaussians=standIn(),count=gaussians.length,names=['x','y','z','rot_0','rot_1','rot_2','rot_3','scale_0','scale_1','scale_2','opacity','f_dc_0','f_dc_1','f_dc_2'],columns=Object.fromEntries(names.map(name=>[name,new Float32Array(count)])),upright=new Quaternion();
 gaussians.forEach(({x,y,z,scale,colour},index)=>{
  columns.x[index]=x;columns.y[index]=y;columns.z[index]=z;columns.rot_0[index]=upright.w;
  columns.scale_0[index]=Math.log(scale[0]);columns.scale_1[index]=Math.log(scale[1]);columns.scale_2[index]=Math.log(scale[2]);
  columns.opacity[index]=3;
  colour.forEach((value,channel)=>{columns['f_dc_'+channel][index]=(value-.5)/.2820948;});
 });
 logger.setRenderer({handle(){}});
 const files=new MemoryFileSystem();
 await writeLodSource({filename:'lod-meta.json',mainSource:dataTableToChunkSource(new DataTable(names.map(name=>new Column(name,columns[name])),Transform.PLY)),envSource:null,iterations:2,chunkCount:64,chunkExtent:16,chunkMin:8,sogVersion:2},files);
 for(const [file,bytes] of files.results){const relative=file==='lod-meta.json'?file:file.split(/[\\/]/).slice(-2).join('/'),target=path.join(folder,relative);await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,bytes);}
 return count;
}

// ---- the three authored areas ----------------------------------------------
const box=(id,operation,position,size,turn=0)=>({id,type:'box',operation,position,rotation:[0,turn,0],size});
const ball=(id,operation,position,radius)=>({id,type:'ball',operation,position,rotation:[0,0,0],size:[radius,radius,radius]});
const setups={
 small:{name:'Room, 5 m',start:[0,1.7,1],volumes:[box('a1','add',[0,1.5,0],[5,3,5]),ball('r1','remove',[1.2,.8,-1],1),ball('a2','add',[2.6,1.2,1.8],1.6)],
  views:[['outside',[7,5,9],[0,1,0]],['inside',[-1.6,1.7,1.9],[1.4,.9,-1.2]],['low',[9,1.7,2],[0,1.2,0]]]},
 medium:{name:'Graveyard, 37 m',start:[0,1.7,4],volumes:[box('a1','add',[0,4,-2],[37,8,25],.5),box('r1','remove',[7,3,-9],[8,7,11],0),ball('a2','add',[-16,2,10],7),box('r2','remove',[-9,1.5,6],[4,3.2,4],.3)],
  views:[['outside',[38,26,42],[0,1,-2]],['inside',[-3,1.7,6],[8,2,-8]],['low',[36,1.7,30],[0,2,-2]]]},
 large:{name:'Aerial, 188 m',start:[0,1.7,4],volumes:[ball('a1','add',[0,0,0],93),box('r1','remove',[40,10,35],[24,30,24],.2),box('a2','add',[-70,10,-70],[60,24,40],.7),ball('r2','remove',[-30,0,-60],14)],
  views:[['outside',[190,150,210],[0,0,0]],['inside',[-3,1.7,6],[40,6,35]],['above',[10,40,30],[-30,0,-60]]]}
};

const gpu=['--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--use-webgpu-adapter=swiftshader','--ignore-gpu-blocklist'];
const sceneFolder=path.join(root,'scene');
console.log('stand-in scene:',await writeScene(sceneFolder),'Gaussians');

for(const [key,setup] of Object.entries(setups)){
 if(only.length&&!only.includes(key))continue;
 const folder=path.join(root,key);await fs.mkdir(path.join(folder,'config'),{recursive:true});await fs.cp(sceneFolder,path.join(folder,'scene'),{recursive:true});
 const project=blankProject(),scene=newScene('scene',setup.name,'scene/lod-meta.json');
 project.scenes=[scene];project.startScene=scene.id;scene.viewpoints[0].position=setup.start;
 scene.collisionAuthoring={scope:'selected',volumes:setup.volumes,options:key==='small'?{detail:.2}:{}};
 await fs.writeFile(path.join(folder,'config/tour.json'),JSON.stringify(project));
 await fs.writeFile(path.join(folder,'config/hosting.json'),JSON.stringify({assetBaseUrl:'./',sceneUrls:{}}));
 const app=await electron.launch({args:['.','--disable-background-timer-throttling',...gpu],env:{...process.env,SPARK_TEST:'1',SPARK_TEST_PROFILE:path.join(root,'profile-'+key)},timeout:60000});
 try{
  const page=await app.firstWindow();page.setDefaultTimeout(60000);
  await app.evaluate(({BrowserWindow})=>{const win=BrowserWindow.getAllWindows()[0];win.setContentSize(1600,960);});
  await page.waitForSelector('.studio');await page.goto(page.url()+'?diagnostics=1');
  const menu=async(group,label)=>{await page.getByRole('button',{name:group,exact:true}).click();await page.getByRole('menuitem',{name:label,exact:true}).click();};
  await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({filePaths:[folder],canceled:false});},folder);
  await menu('File','Open project');await page.waitForFunction(()=>window.tourRuntime?.ready,undefined,{timeout:120000});
  await menu('Tools','Generate collider');await page.locator('.collision-volume').first().waitFor();
  const look=async(position,target)=>{
   await page.evaluate(([p,t])=>{const r=window.tourRuntime,d=[t[0]-p[0],t[1]-p[1],t[2]-p[2]],length=Math.hypot(...d),yaw=Math.atan2(-d[0],-d[2]),pitch=Math.asin(d[1]/length);
    r.stopFlight?.();r.navigator=undefined;r.thumbnailPending=undefined;r.rig.position.set(...p);r.rig.rotation.set(0,yaw,0);r.camera.position.set(0,0,0);r.camera.rotation.set(pitch,0,0,'YXZ');r.currentViewpoint='';},[position,target]);
   await page.waitForTimeout(2500);
  };
  const shot=async name=>{await page.screenshot({path:path.join(out,`${key}-${name}.jpg`),type:'jpeg',quality:82});console.log('  '+key+'-'+name);};
  const viewport=page.locator('canvas').first();
  const rows=page.locator('.collision-volume>button:first-child');
  for(const [name,position,target] of setup.views){
   await look(position,target);await rows.nth(0).click();await page.waitForTimeout(600);await shot(name+'-first-selected');
  }
  // a remove shape selected, then the other two handle modes
  await look(...setup.views[0].slice(1));
  await rows.nth(1).click();await page.waitForTimeout(600);await shot('outside-remove-selected');
  await rows.nth(0).click();
  await page.getByRole('button',{name:'Scale',exact:true}).click();await page.waitForTimeout(600);await shot('outside-scale');
  await page.getByRole('button',{name:'Rotate',exact:true}).click();await page.waitForTimeout(600);await shot('outside-rotate');
  await page.getByRole('button',{name:'Move',exact:true}).click();
  if(key==='small'){
   const inspector=page.locator('.inspector');
   await page.getByRole('button',{name:'Place box',exact:true}).click();await page.waitForTimeout(300);
   await inspector.screenshot({path:path.join(out,'panel-placing.png')});
   await page.getByRole('button',{name:'Cancel placement',exact:true}).click();
   await page.getByLabel('Collision coverage',{exact:true}).selectOption('entire');await page.waitForTimeout(300);
   await inspector.screenshot({path:path.join(out,'panel-entire-before-estimate.png')});
   await page.getByRole('button',{name:'Estimate scene bounds',exact:true}).click();
   await page.getByText('Scene bounds estimated. Review the box before generating collision.',{exact:true}).first().waitFor({timeout:180000});
   await look([150,120,170],[0,0,0]);await shot('entire-estimated');
   await inspector.screenshot({path:path.join(out,'panel-entire-estimated.png')});
   await page.getByLabel('Collision coverage',{exact:true}).selectOption('selected');
   // generate, then the result and the collision display
   await look(...setup.views[0].slice(1));
   await page.getByRole('button',{name:'Generate collision',exact:true}).click();
   await page.locator('.collision-progress').waitFor();await page.locator('.inspector-body').evaluate(node=>{node.scrollTop=node.scrollHeight;});
   await inspector.screenshot({path:path.join(out,'panel-generating.png')});await shot('generating');
   await page.locator('.collision-result').filter({hasText:/voxels/}).waitFor({timeout:420000});
   await page.waitForFunction(()=>window.tourRuntime.collisionState==='ready',undefined,{timeout:30000});
   await page.waitForTimeout(3000);await page.locator('.inspector-body').evaluate(node=>{node.scrollTop=node.scrollHeight;});
   await inspector.screenshot({path:path.join(out,'panel-generated.png')});await shot('generated-show-collision');
   await look([-1.6,1.7,1.9],[1.4,.9,-1.2]);await page.waitForTimeout(3000);await shot('generated-show-collision-inside');
  }
  void viewport;
 }catch(error){console.error(key,'failed:',error);const page=await app.firstWindow().catch(()=>null);if(page)await page.screenshot({path:path.join(out,key+'-failure.png')}).catch(()=>{});}
 finally{await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(win=>win.destroy())).catch(()=>{});await app.close().catch(()=>{});}
}
// The whole panel in one picture: a window tall enough that nothing scrolls.
if(!only.length||only.includes('panel')){
 const folder=path.join(root,'panel');await fs.mkdir(path.join(folder,'config'),{recursive:true});await fs.cp(sceneFolder,path.join(folder,'scene'),{recursive:true});
 const project=blankProject(),scene=newScene('scene',setups.small.name,'scene/lod-meta.json');
 project.scenes=[scene];project.startScene=scene.id;scene.viewpoints[0].position=setups.small.start;scene.collisionAuthoring={scope:'selected',volumes:setups.small.volumes,options:{}};
 await fs.writeFile(path.join(folder,'config/tour.json'),JSON.stringify(project));await fs.writeFile(path.join(folder,'config/hosting.json'),JSON.stringify({assetBaseUrl:'./',sceneUrls:{}}));
 const app=await electron.launch({args:['.','--disable-background-timer-throttling',...gpu],env:{...process.env,SPARK_TEST:'1',SPARK_TEST_PROFILE:path.join(root,'profile-panel')},timeout:60000});
 try{
  const page=await app.firstWindow();page.setDefaultTimeout(60000);
  await app.evaluate(({BrowserWindow})=>{BrowserWindow.getAllWindows()[0].setContentSize(1600,2300);});
  await page.waitForSelector('.studio');await page.goto(page.url()+'?diagnostics=1');
  const menu=async(group,label)=>{await page.getByRole('button',{name:group,exact:true}).click();await page.getByRole('menuitem',{name:label,exact:true}).click();};
  await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({filePaths:[folder],canceled:false});},folder);
  await menu('File','Open project');await page.waitForFunction(()=>window.tourRuntime?.ready,undefined,{timeout:120000});
  await menu('Tools','Generate collider');await page.locator('.collision-volume').first().waitFor();
  const inspector=page.locator('.inspector'),settle=async()=>{await page.mouse.move(700,500);await page.waitForTimeout(500);};
  await settle();await inspector.screenshot({path:path.join(out,'panel-full-box-selected.png')});
  await page.locator('.collision-volume>button:first-child').nth(1).click();await settle();await inspector.screenshot({path:path.join(out,'panel-full-ball-selected.png')});
  await page.getByLabel('Collision coverage',{exact:true}).selectOption('entire');await settle();await inspector.screenshot({path:path.join(out,'panel-full-entire.png')});
  console.log('  panel-full-*');
 }catch(error){console.error('panel failed:',error);}
 finally{await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(win=>win.destroy())).catch(()=>{});await app.close().catch(()=>{});}
}
console.log('done',out);
