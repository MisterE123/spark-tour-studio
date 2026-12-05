// Where the time of Studio's 3D preview capture goes (issue #21 follow-up), on a large invented scene: the editor in a
// browser with a stand-in desktop bridge, as scripts/stereo-preview-check.mjs. Not a check: it prints, for a few
// captures on demand, the time of each step (rays, each eye's render and copy, the frame between the eyes, the JPEG),
// the longest gap between the page's animation frames while it runs and the long tasks the browser saw, and the
// same for the ordinary viewpoint picture (`thumbnail()`), then the automatic capture on arrival from the jump to the
// saved file. Software rendering (SwiftShader) makes every draw far slower than a real GPU: read the split, not the sum.
//   SPARK_TEST_BROWSER_CHANNEL=chrome node scripts/stereo-capture-timing.mjs [splats=600000]
import fs from 'node:fs/promises';
import path from 'node:path';
import {chromium,expect} from '@playwright/test';
import {createServer} from 'vite';
import {blankProject,newScene,ProjectSchema} from '../shared/project.mjs';

const count=Number(process.argv[2]||600000),stamp=Date.now(),out=path.resolve('test-output','stereo-capture-timing-'+stamp),projectRoot=path.join(out,'project');
await fs.mkdir(path.join(projectRoot,'media'),{recursive:true});

// A room of splats in front of the starting view at [0, 1.7, 3] (looking along −z): a cluster 2 to 4 m away and walls to 20 m.
async function room(){
 const {readFile,createChunkDataPool,writeSource,WorkerQueue,MemoryFileSystem,MemoryReadFileSystem,logger}=await import('@playcanvas/splat-transform');
 WorkerQueue.maxWorkers=0;logger.setRenderer({handle(){}});
 const fields=['x','y','z','f_dc_0','f_dc_1','f_dc_2','opacity','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3'];
 const data=Buffer.alloc(count*fields.length*4),C0=.28209479177387814;let seed=7;const random=()=>(seed=(seed*16807)%2147483647)/2147483647;
 for(let i=0;i<count;i++){
  // a thick slab 2.5 to 3 m from the view on its left half, and a wall 20 m away filling the rest
  const near=i%4===0,x=near?-2.5+2.5*random():-14+28*random(),y=near?.2+3*random():-6+16*random(),z=near?.2+.5*random():-17+random()*2;
  const row=[x,y,z,(random()-.5)/C0,(random()-.5)/C0,(random()-.5)/C0,4,Math.log(near?.03:.06),Math.log(near?.03:.06),Math.log(.01),1,0,0,0];
  row.forEach((v,k)=>data.writeFloatLE(v,(i*fields.length+k)*4));
 }
 const header=Buffer.from(`ply\nformat binary_little_endian 1.0\nelement vertex ${count}\n${fields.map(f=>'property float '+f).join('\n')}\nend_header\n`);
 const readFs=new MemoryReadFileSystem();readFs.set('room.ply',new Uint8Array(Buffer.concat([header,data])));
 const source=(await readFile({filename:'room.ply',inputFormat:'ply',fileSystem:readFs}))[0],bundle=new MemoryFileSystem();
 await writeSource({filename:'room.sog',source,pool:createChunkDataPool(),outputFormat:'sog-bundle',options:{iterations:1}},bundle);
 return [...bundle.results.values()][0];
}
let started=performance.now();
await fs.writeFile(path.join(projectRoot,'room.sog'),await room());
console.log(`${count} splats written in ${((performance.now()-started)/1000).toFixed(1)} s`);

const p=blankProject();p.title='Stereo timing';
const scene=newScene('room','Room','room.sog');scene.thumbnailMode='starting-view';scene.background={type:'solid',color:'#000000'};
p.scenes=[scene];p.startScene='room';
const project=ProjectSchema.parse(p);

const server=await createServer({server:{host:'127.0.0.1',port:0,watch:{ignored:['**/test-output/**','**/release*/**']}},logLevel:'error'});
let browser;
try{
 await server.listen();
 const origin='http://127.0.0.1:'+server.httpServer.address().port,base=origin+'/test-output/'+path.basename(out)+'/project/';
 browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL||undefined,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const page=await (await browser.newContext({viewport:{width:1280,height:800}})).newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>void dialog.accept());
 const saved=[];
 await page.exposeFunction('__savePreview',async(data,captured)=>{
  const match=/^data:image\/jpeg;base64,(.+)$/.exec(data);if(!match)throw Error('Studio could not save the 3D preview.');
  const ref=`media/stereo-${captured?'capture-eyes-':''}${String(saved.length).padStart(8,'0')}-0000-4000-8000-000000000000.jpg`;
  await fs.writeFile(path.join(projectRoot,ref),Buffer.from(match[1],'base64'));saved.push({ref,captured,at:Date.now()});return {ref};
 });
 await page.addInitScript(({project,base})=>{
  const hosting={assetBaseUrl:'./',sceneUrls:{}};
  // the page's frames and long tasks, from the start
  const log=window.__timing={gaps:[],long:[],saves:[],last:0};
  const frame=t=>{if(log.last)log.gaps.push([t,t-log.last]);log.last=t;requestAnimationFrame(frame);};requestAnimationFrame(frame);
  new PerformanceObserver(list=>{for(const entry of list.getEntries())log.long.push([entry.startTime,entry.duration]);}).observe({type:'longtask',buffered:true});
  const known={
   onImportQueue:()=>()=>{},getImportQueue:async()=>({revision:0,paused:false,activeId:null,jobs:[]}),onProgress:()=>()=>{},listRecentProjects:async()=>[],
   openProject:async()=>({project,hosting,path:'C:\\Tours\\Stereo timing',base}),
   getPublishStatus:async()=>({current:'local',state:'in-sync',links:[]}),
   assetFacts:async()=>({refs:{},notUsed:[]}),
   savePreview:async(data,captured)=>{const t0=performance.now();const result=await window.__savePreview(data,captured);log.saves.push([t0,performance.now()]);return result;},
  };
  window.studio=new Proxy(known,{get:(target,key)=>key in target?target[key]:typeof key==='string'&&/^on[A-Z]/.test(key)?()=>()=>{}:async()=>undefined});
 },{project,base});
 await page.goto(origin+'/editor.html?radixBackend=webgpu-gl&diagnostics=1');
 await page.getByRole('navigation',{name:'Editor menu',exact:true}).getByRole('button',{name:'File',exact:true}).click();
 const opened=Date.now();
 await page.getByRole('menuitem',{name:'Open project',exact:true}).click();
 // The automatic capture on arrival: from opening to the saved file.
 // The automatic capture on arrival: from the viewpoint picture to the end of the capture (and the saved file, if any).
 await page.waitForFunction(()=>performance.getEntriesByType('mark').some(m=>m.name==='stereo:start'),undefined,{timeout:900000,polling:500});
 await page.waitForTimeout(8000);
 const arrival=await page.evaluate(()=>{
  const marks=performance.getEntriesByType('mark').filter(m=>m.name.startsWith('stereo:')).map(m=>[m.name.slice(7),m.startTime]),t=window.__timing,start=marks.find(m=>m[0]==='thumb-start')?.[1]??0,end=Math.max(t.saves.at(-1)?.[1]??0,marks.at(-1)[1]);
  const gaps=t.gaps.filter(([at])=>at>=start-50&&at<=end+50).map(g=>g[1]),long=t.long.filter(([at])=>at>=start-50&&at<=end+50);
  const rt=window.tourRuntime;
  return {marks:marks.map(([n,at])=>[n,+(at-start).toFixed(0)]),saved:t.saves.map(([a,b])=>[+(a-start).toFixed(0),+(b-start).toFixed(0)]),longestGap:Math.max(0,...gaps),long:long.map(([at,d])=>[+(at-start).toFixed(0),+d.toFixed(0)]),stats:rt.backend.stats,proxy:rt.mesh?.proxy?.count,measure:rt.stereoMeasure};
 });
 console.log('arrival (ms from the viewpoint picture):',JSON.stringify(arrival.marks),'save',JSON.stringify(arrival.saved),'longest frame gap',arrival.longestGap.toFixed(0),'long tasks',JSON.stringify(arrival.long));
 console.log('scene: shown',arrival.stats.shown,'resident',arrival.stats.residentSplats,'backend',arrival.stats.backend,'proxy points',arrival.proxy,'measure',JSON.stringify(arrival.measure),'opened to now',((Date.now()-opened)/1000).toFixed(1),'s');
 // The splats' pick proxy samples a few small patches of a scene this size, so the depth rays are answered by a plane 3 m
 // ahead (the capture's other steps do not depend on what the rays hit).
 await page.evaluate(()=>{const rt=window.tourRuntime;rt.mesh.raycast=(raycaster,intersects)=>{intersects.push({distance:3,point:raycaster.ray.at(3,raycaster.ray.origin.clone()),object:rt.mesh});};});
 // Ordinary frames, then captures on demand.
 const run=what=>page.evaluate(async what=>{
  const rt=window.tourRuntime,t=window.__timing;await new Promise(r=>setTimeout(r,1500));
  performance.clearMarks();const from=performance.now();
  let made;if(what==='idle')await new Promise(r=>setTimeout(r,3000));else if(what==='thumbnail')rt.thumbnail();else made=await rt.stereoThumbnail();
  const to=performance.now();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const gaps=t.gaps.filter(([at])=>at>=from&&at<=to+40).map(g=>g[1]);
  return {made:typeof made==='string'?'picture':String(made),proxy:rt.mesh?.proxy?.count,total:+(to-from).toFixed(0),marks:performance.getEntriesByType('mark').map(m=>[m.name.slice(7),+(m.startTime-from).toFixed(0)]),longestGap:+Math.max(0,...gaps).toFixed(0),frames:gaps.length,long:t.long.filter(([at])=>at>=from-5&&at<=to).map(([at,d])=>[+(at-from).toFixed(0),+d.toFixed(0)])};
 },what);
 const idle=await run('idle');console.log('idle 3 s: frames',idle.frames,'longest gap',idle.longestGap,'ms');
 for(let i=0;i<3;i++){const r=await run('thumbnail');console.log('viewpoint picture:',r.total,'ms',JSON.stringify(r.marks),'longest gap',r.longestGap,'long',JSON.stringify(r.long));}
 for(let i=0;i<3;i++){const r=await run('stereo');console.log('3D preview:',r.made,'proxy',r.proxy,r.total,'ms',JSON.stringify(r.marks),'longest gap',r.longestGap,'long',JSON.stringify(r.long));}
 if(errors.length)console.log('page errors',errors);
}finally{await browser?.close();await server.close();}
