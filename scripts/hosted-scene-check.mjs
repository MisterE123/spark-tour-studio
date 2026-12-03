// Issue #27: a scene with no local copy, end to end, through the New scene chooser.
// A static server on another port (a different origin, with CORS headers) serves a streamed SOGS
// scene and a .sog; Studio adds them by address, renders them, captures a view, generates and saves
// collision from the network, exports, estimates the website size, opens the export in a viewer
// window, replaces a source, and finally sees the address stop answering.
//
//   node scripts/hosted-scene-check.mjs     (dev Electron from this folder after `npx vite build`;
//                                            SPARK_RADIX_EDITOR_EXE=<exe> for a packaged Studio)
//
// Each point is recorded in test-output/hosted-scene-*/result.json as a finding (ok + detail), so
// one failing point does not hide the others. The run fails if any finding is not ok.
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {_electron as electron,expect} from '@playwright/test';
import {Quaternion,Vector3} from 'three';
import {zipSync} from 'fflate';
import {writeSogScene} from '../tests/voxel-fixtures.mjs';
import {sogLodFixture} from '../tests/sog-fixtures.mjs';

const executable=process.env.SPARK_RADIX_EDITOR_EXE?path.resolve(process.env.SPARK_RADIX_EDITOR_EXE):undefined;
const root=path.resolve('test-output','hosted-scene-'+Date.now()),site=path.join(root,'site'),projectRoot=path.join(root,'project'),exportRoot=path.join(root,'export');
const result={root,editor:executable||'development',findings:[],messages:{},pageErrors:[]};
const finding=(point,ok,detail)=>{result.findings.push({point,ok:!!ok,detail});console.log(`${ok?'OK  ':'FAIL'} ${point}: ${typeof detail==='string'?detail:JSON.stringify(detail)}`);};
const stage=text=>console.log('--',text);

// The hosted scenes: a 6 m floor with a wall (streamed SOGS) and the 256-splat archive (.sog).
const up=new Quaternion(),gaussians=[],S=.075;
const flat=(x,y,z,thin)=>{const scale=[.05,.05,.05];scale[thin]=.012;gaussians.push({point:new Vector3(x,y,z),scale:scale.map(Math.log),rotation:up});};
for(let ix=0;ix<80;ix++)for(let iz=0;iz<80;iz++)flat(-3+(ix+.5)*S,0,-3+(iz+.5)*S,1);
for(let ix=0;ix<80;ix++)for(let iy=0;iy<30;iy++)flat(-3+(ix+.5)*S,(iy+.5)*S,-3,2);
await writeSogScene(path.join(site,'hall'),gaussians);
const {files}=sogLodFixture();
await fs.writeFile(path.join(site,'gallery.sog'),zipSync(Object.fromEntries(Object.entries(files).filter(([n])=>n.startsWith('0_0/')).map(([n,b])=>[n.slice(4),b]))));
await fs.mkdir(path.join(site,'broken'),{recursive:true});await fs.writeFile(path.join(site,'broken','lod-meta.json'),'{"not":"a scene"}');
await fs.mkdir(projectRoot,{recursive:true});await fs.mkdir(exportRoot,{recursive:true});

// /cors/... sends Access-Control-Allow-Origin, /plain/... does not; /export/... serves the export.
const types={'.json':'application/json','.webp':'image/webp','.sog':'application/octet-stream','.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.png':'image/png','.bin':'application/octet-stream','.wasm':'application/wasm','.svg':'image/svg+xml'};
const requests=[];
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://x'),[,zone,...rest]=decodeURIComponent(url.pathname).split('/');
 requests.push(`${req.method} ${url.pathname}`);
 const base=zone==='export'?exportRoot:zone==='export-portable'?path.join(root,'export-portable'):site,file=path.join(base,...rest);
 const headers={'Cache-Control':'no-store'};if(zone==='cors'||zone.startsWith('export'))Object.assign(headers,{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Expose-Headers':'Content-Length, Content-Range'});
 if(req.method==='OPTIONS'){res.writeHead(204,headers).end();return;}
 if(!['cors','plain','export','export-portable'].includes(zone)||!file.startsWith(base)){res.writeHead(404,headers).end();return;}
 try{let target=file;if((await fs.stat(target)).isDirectory())target=path.join(target,'index.html');const body=await fs.readFile(target);res.writeHead(200,{...headers,'Content-Type':types[path.extname(target).toLowerCase()]||'application/octet-stream','Content-Length':body.length}).end(req.method==='HEAD'?undefined:body);}
 catch{res.writeHead(404,headers).end('not found');}
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const port=server.address().port,origin=`http://127.0.0.1:${port}`;
const closedPort=await new Promise(ok=>{const s=http.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>ok(p));});});
result.server={origin,closedPort};
stage(`static server ${origin} (free port chosen by the OS); closed port for "no answer": ${closedPort}`);

const gpu=['--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--use-webgpu-adapter=swiftshader','--ignore-gpu-blocklist'];
const args=['--disable-background-timer-throttling','--disable-renderer-backgrounding',...gpu];
let app,page,serving=true;
const stopServer=()=>new Promise(ok=>{if(!serving)return ok();serving=false;server.closeAllConnections?.();server.close(()=>ok());});
try{
 app=await electron.launch({...executable?{executablePath:executable,args}:{args:['.',...args]},env:{...process.env,SPARK_TEST:'1',SPARK_TEST_PROFILE:path.join(root,'profile')},timeout:60000});
 page=await app.firstWindow();page.setDefaultTimeout(60000);
 await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.setContentSize(1440,900);w.showInactive();});
 page.on('pageerror',error=>result.pageErrors.push(error.message));
 await page.waitForSelector('.studio');await page.goto(page.url()+'?diagnostics=1');
 result.studioOrigin=new URL(page.url()).origin;
 await app.evaluate(({dialog})=>{globalThis.__hostedNext=null;dialog.showOpenDialog=async()=>{const files=globalThis.__hostedNext||[];globalThis.__hostedNext=null;return {filePaths:files,canceled:!files.length};};});
 const choose=files=>app.evaluate(({},files)=>{globalThis.__hostedNext=files;},files);
 const menu=async(group,item)=>{await page.getByRole('navigation',{name:'Editor menu',exact:true}).getByRole('button',{name:group,exact:true}).click();await page.getByRole('menuitem',{name:item,exact:true}).click();};
 const state=()=>page.evaluate(()=>structuredClone(window.__studioCloseState()));
 const json=async file=>JSON.parse(await fs.readFile(file,'utf8'));
 const waitScene=id=>page.waitForFunction(id=>{const r=window.tourRuntime;return r?.active?.id===id&&r.ready&&!r.loading&&r.getRenderStats().shown>0;},id,{timeout:180000});
 const save=async()=>{await page.getByRole('button',{name:'Save',exact:true}).click();await expect.poll(async()=>(await state()).dirty,{timeout:60000}).toBe(false);};
 const dialog=page.getByRole('dialog',{name:'New scene',exact:true}),address=page.getByLabel('Scene address',{exact:true}),status=page.locator('.new-scene-status');
 const tryAddress=async(key,value)=>{await address.fill(value);await page.getByRole('button',{name:'Check and add',exact:true}).click();await expect.poll(async()=>{if(!await dialog.count())return true;const t=await status.innerText().catch(()=>'');return !!t&&t!=='Checking the address…';},{timeout:60000}).toBe(true);const text=await dialog.count()?await status.innerText():'(added)';result.messages[key]={address:value,said:text};return text;};
 const openWeb=async(viaMenu=false)=>{if(viaMenu)await menu('Add','New scene…');else await page.getByRole('button',{name:'New scene',exact:true}).click();await dialog.waitFor();await dialog.getByRole('button',{name:/A scene on the web/}).click();await address.waitFor();};

 stage('New project');
 await choose([projectRoot]);await menu('File','New project');
 await expect(page.getByRole('button',{name:'Save',exact:true})).toBeEnabled();

 stage('Address checks, each failure said plainly');
 await openWeb();
 const said={
  address:await tryAddress('address','hall/lod-meta.json'),
  https:await tryAddress('https','http://scenes.example.com/hall/lod-meta.json'),
  format:await tryAddress('format',`${origin}/cors/hall/scene.ply`),
  noAnswer:await tryAddress('noAnswer',`http://127.0.0.1:${closedPort}/hall/lod-meta.json`),
  notFound:await tryAddress('notFound',`${origin}/cors/missing/lod-meta.json`),
  cors:await tryAddress('cors',`${origin}/plain/hall/lod-meta.json`),
  notScene:await tryAddress('notScene',`${origin}/cors/broken/lod-meta.json`),
 };
 const expected={address:/not a complete web address/,https:/must start with https:\/\//,format:/must end in \.sog, meta\.json or lod-meta\.json/,noAnswer:/does not answer/,notFound:/404.*no file at that address/,cors:/does not let Studio read.*CORS/,notScene:/not a scene the viewer can show/};
 finding('Address checks name the failed step',Object.entries(expected).every(([k,re])=>re.test(said[k])),said);
 assert0((await state()).project.scenes.length,'no scene is added by a failed check');

 stage('Add the streamed scene by its address');
 const hallUrl=`${origin}/cors/hall/lod-meta.json`;
 await tryAddress('added',hallUrl);await dialog.waitFor({state:'detached'});
 let snap=await state();const hall=snap.project.scenes.at(-1);
 finding('Scene on the web is added with its address as the source',hall?.source===hallUrl,{source:hall?.source,status:await page.locator('.statusbar, [role=status]').first().innerText().catch(()=>'')});
 try{await waitScene(hall.id);finding('Renders in Studio (streamed SOGS over the network)',true,await page.evaluate(()=>window.tourRuntime.getRenderStats()));}
 catch(error){finding('Renders in Studio (streamed SOGS over the network)',false,String(error).slice(0,300));}
 await page.screenshot({path:path.join(root,'01-hall-in-studio.png')});

 stage('Capture a view and its thumbnail');
 const viewsBefore=hall.viewpoints.length;
 await menu('Add','Capture viewpoint');await page.waitForTimeout(500);
 snap=await state();const views=snap.project.scenes.find(s=>s.id===hall.id).viewpoints,captured=views.at(-1);
 finding('A view can be captured, with a thumbnail',views.length===viewsBefore+1&&!!captured?.thumbnail,{views:views.length,thumbnail:captured?.thumbnail?String(captured.thumbnail).slice(0,40)+'…':null});

 stage('Generate collision from the network and save it');
 await menu('Tools','Set up collision');
 const panel=page.locator('.collision-editor');
 await page.getByRole('button',{name:'Use the whole scene',exact:true}).click();
 await page.getByText('A box now surrounds the scene. Check it, then generate.',{exact:true}).first().waitFor({timeout:180000});
 if(!await page.getByLabel('Collision detail',{exact:true}).isVisible())await panel.locator('details > summary').filter({hasText:'Options'}).click();
 await page.getByLabel('Collision detail',{exact:true}).selectOption('0.2');
 const before=requests.length,started=Date.now();
 await page.getByRole('button',{name:'Generate collision',exact:true}).click();
 let collisionOk=true,collisionText='';
 try{await panel.locator('.c-status strong',{hasText:'Collision is ready'}).waitFor({timeout:600000});}catch(error){collisionOk=false;collisionText=await panel.innerText().catch(()=>String(error));}
 const fetchedDuring=requests.slice(before).filter(r=>r.includes('/cors/hall/'));
 await save();
 const saved=(await json(path.join(projectRoot,'config','tour.json'))).scenes.find(s=>s.id===hall.id);
 const colliderFile=saved?.collider?path.join(projectRoot,...decodeURIComponent(saved.collider).split('/')):'';
 const colliderExists=colliderFile?await fs.stat(colliderFile).then(()=>true,()=>false):false;
 finding('Collision is generated from the hosted scene and saved with the project',collisionOk&&colliderExists,{seconds:Math.round((Date.now()-started)/1000),requestsToHostedSceneDuringGenerate:fetchedDuring.length,collider:saved?.collider,colliderExists,panel:collisionText.slice(0,400)});
 await page.getByRole('button',{name:'Close settings',exact:true}).click().catch(()=>{});
 await page.screenshot({path:path.join(root,'02-hall-collision.png')});

 stage('Add the .sog by its address');
 const sogUrl=`${origin}/cors/gallery.sog`;
 await openWeb(true);await tryAddress('addedSog',sogUrl);await dialog.waitFor({state:'detached'});
 snap=await state();const gallery=snap.project.scenes.at(-1);
 try{await waitScene(gallery.id);finding('Renders in Studio (.sog over the network)',gallery.source===sogUrl,{source:gallery.source});}
 catch(error){finding('Renders in Studio (.sog over the network)',false,String(error).slice(0,300));}
 await save();

 stage('Export and the size estimate treat it as hosted');
 const estimate=await page.evaluate(async()=>{const s=window.__studioCloseState();return window.studio.estimateWebsite(s.project,s.hosting,false);});
 finding('Size estimate counts the hosted scenes as remote and copies nothing',estimate.remoteCount>=2&&estimate.missing.length===0,{bytes:estimate.bytes,remoteCount:estimate.remoteCount,missing:estimate.missing});
 const exportAs=async(mode,folder)=>{
  await fs.mkdir(folder,{recursive:true});await choose([folder]);await page.getByRole('button',{name:'Export tour',exact:true}).click();
  await page.getByLabel('Asset delivery',{exact:true}).selectOption(mode);
  await page.getByRole('button',{name:'Choose folder & export',exact:true}).click();
  let ok=true,said='';try{await expect.poll(async()=>{try{return !(await fs.readdir(folder)).includes('EXPORT_INCOMPLETE.txt')&&JSON.parse(await fs.readFile(path.join(folder,'config','tour.json'),'utf8')).scenes.length===2&&(await page.locator('.statusbar, [role=status]').allInnerTexts()).some(t=>t.includes('Export complete:'));}catch{return false;}},{timeout:300000}).toBe(true);}catch{ok=false;said=(await page.locator('body').innerText().catch(()=>'')).split('\n').filter(l=>/error|fail|could not/i.test(l)).join(' | ').slice(0,600);await page.getByRole('button',{name:'Cancel',exact:true}).click().catch(()=>{});}
  const listing=[];const walk=async dir=>{for(const e of await fs.readdir(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory())await walk(p);else listing.push(path.relative(folder,p).replaceAll('\\','/'));}};if(ok)await walk(folder);
  const config=ok?await json(path.join(folder,'config','tour.json')):null;
  return {ok,said,listing,config,splatFiles:listing.filter(f=>/(^|\/)(lod-meta|meta)\.json$|\.sog$|\.webp$/i.test(f))};
 };
 const referenced=await exportAs('referenced',exportRoot);
 const rs=referenced.config?.scenes||[];
 finding('Export (Referenced · keep remote URLs) keeps the addresses and copies no splat files',referenced.ok&&rs.find(s=>s.id===hall.id)?.source===hallUrl&&rs.find(s=>s.id===gallery.id)?.source===sogUrl&&!referenced.splatFiles.length,{ok:referenced.ok,said:referenced.said,sources:rs.map(s=>s.source),splatFiles:referenced.splatFiles,collider:rs.find(s=>s.id===hall.id)?.collider});
 const portableRoot=path.join(root,'export-portable'),portable=await exportAs('portable',portableRoot);
 const ps=portable.config?.scenes||[],siteFiles=[];const walkSite=async dir=>{for(const e of await fs.readdir(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory())await walkSite(p);else siteFiles.push(path.relative(path.join(site,'hall'),p));}};await walkSite(path.join(site,'hall'));
 result.portable={ok:portable.ok,said:portable.said,sources:ps.map(s=>s.source),splatFiles:portable.splatFiles,hallFilesOnSite:siteFiles.length};
 finding('Export (Portable · include all assets, the default) downloads the hosted scenes completely',portable.ok&&portable.splatFiles.length>=siteFiles.length,result.portable);

 stage('The exported tours render the hosted scenes');
 const viewIn=async(name,zoneUrl)=>{
  const [viewer]=await Promise.all([app.waitForEvent('window'),app.evaluate(({BrowserWindow},url)=>{const w=new BrowserWindow({width:1200,height:800,show:false});w.showInactive();w.loadURL(url);},zoneUrl)]);
  const errors=[];viewer.on('pageerror',e=>errors.push(e.message));
  try{
   await viewer.getByRole('button',{name:'Enter tour',exact:true}).click({timeout:60000});
   await viewer.waitForFunction(()=>{const r=window.tourRuntime;return !!(r?.ready&&r.active);},undefined,{timeout:180000});await viewer.waitForFunction(()=>window.tourRuntime.getRenderStats?.().shown>0,undefined,{timeout:120000}).catch(()=>{});
   const loaded=await viewer.evaluate(()=>{const r=window.tourRuntime;return {scene:r.active?.id,source:r.active?.source,stats:r.getRenderStats?.()??null,renderIssue:r.getRenderIssueSnapshot?.()??null,collision:r.collisionState??null};});
   await viewer.screenshot({path:path.join(root,`03-${name}-viewer.png`)});
   finding(`Renders in the exported tour (${name}, viewer on another origin)`,!loaded.renderIssue&&(!loaded.stats||loaded.stats.shown>0),{...loaded,errors});
  }catch(error){await viewer.screenshot({path:path.join(root,`03-${name}-viewer-failed.png`)}).catch(()=>{});finding(`Renders in the exported tour (${name}, viewer on another origin)`,false,{error:String(error).slice(0,300),errors,text:(await viewer.locator('body').innerText().catch(()=>'')).slice(0,400)});}
  await viewer.close().catch(()=>{});
 };
 if(referenced.ok)await viewIn('referenced',`${origin}/export/index.html?diagnostics=1`);
 if(portable.ok)await viewIn('portable',`${origin}/export-portable/index.html?diagnostics=1`);
 stage('Replace the source of a hosted scene');
 await page.getByRole('tab',{name:'Scenes',exact:true}).click().catch(()=>{});
 await page.locator('.scene-sidebar').getByRole('tab',{name:'Scenes',exact:true}).click().catch(()=>{});await page.locator('.scene-sidebar strong').getByText(hall.name,{exact:true}).first().click();await waitScene(hall.id);
 // Replace scene splat now offers "Use a scene on the web" with the same checks as the chooser.
 await menu('Tools','Replace scene splat');
 const replaceDialog=page.getByRole('dialog',{name:'Replace scene splat',exact:true});await replaceDialog.waitFor();
 await replaceDialog.locator('details').filter({hasText:'Use a scene on the web'}).locator('summary').click();
 await replaceDialog.getByLabel('Scene address',{exact:true}).fill(`${origin}/plain/gallery.sog`);
 await replaceDialog.getByRole('button',{name:'Check & replace',exact:true}).click();
 await expect(replaceDialog.locator('.new-scene-status.problem')).toContainText('CORS');
 result.messages.replaceCors={said:await replaceDialog.locator('.new-scene-status').innerText()};
 await replaceDialog.getByLabel('Scene address',{exact:true}).fill(sogUrl);
 await replaceDialog.getByRole('button',{name:'Check & replace',exact:true}).click();
 await replaceDialog.waitFor({state:'detached',timeout:60000});
 let replaced=true;try{await waitScene(hall.id);}catch{replaced=false;}
 snap=await state();const after=snap.project.scenes.find(s=>s.id===hall.id);
 finding('Replacing its source by address (Replace scene splat → Use a scene on the web) keeps the scene, views and collision',replaced&&after.source===sogUrl&&after.viewpoints.length===views.length&&after.collider===saved.collider,{source:after.source,views:after.viewpoints.length,collider:after.collider,refusedFirst:result.messages.replaceCors.said});
 await page.locator('.inspector-tabs').getByRole('button',{name:'Scene',exact:true}).click();
 const sourceField=page.getByLabel('Splat source / URL',{exact:true});
 const details=page.locator('details.inspector-section').filter({hasText:'Source asset'});if(!await sourceField.isVisible())await details.locator('summary').click(); // Unchecked: the field accepts a plain http:// or a dead address with no check.
 await sourceField.fill(`${origin}/cors/missing/lod-meta.json`);await page.waitForTimeout(3000);
 const issue=await page.locator('.scene-unavailable').innerText().catch(()=>'');
 result.messages.sourceFieldDeadAddress={said:issue};
 await sourceField.fill(hallUrl);await waitScene(hall.id).catch(()=>{});
 await save();

 stage('The address stops answering');
 await stopServer();
 await page.reload();await page.waitForSelector('.studio');
 await choose([projectRoot]);await menu('File','Open project');
 let dead='';
 try{await page.locator('.scene-unavailable').waitFor({timeout:120000});dead=await page.locator('.scene-unavailable').innerText();}catch{dead=await page.locator('body').innerText();}
 await page.screenshot({path:path.join(root,'04-address-dead.png')});
 const editable=await page.getByRole('button',{name:'Save',exact:true}).isEnabled().catch(()=>false);
 finding('When the address stops answering, Studio says so plainly and keeps the scene editable',/Rendering unavailable/.test(dead)&&/does not answer/.test(dead)&&editable,{said:dead.slice(0,500),editable});
 result.messages.dead={said:dead.slice(0,500)};
}catch(error){
 result.error=error?.stack||String(error);console.error(error);
 if(page){await page.screenshot({path:path.join(root,'failure.png'),timeout:3000}).catch(()=>{});result.visibleText=(await page.locator('body').innerText().catch(()=>'')).slice(0,2000);}
}finally{
 await stopServer();
 result.pass=!result.error&&result.findings.length>0&&result.findings.every(f=>f.ok);
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify(result,null,2));
 if(app){await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.destroy())).catch(()=>{});await app.close().catch(()=>{});}
 console.log(`${result.pass?'PASS':'FAIL'}: hosted scene check ${path.join(root,'result.json')}`);
 process.exitCode=result.pass?0:1;
}
function assert0(n,what){finding(what,n===0,{scenes:n});}