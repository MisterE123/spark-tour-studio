import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {build} from 'esbuild';import {chromium} from '@playwright/test';
const {startServer}=createRequire(import.meta.url)('../desktop/server.cjs');
const {convertPlyToSogs}=createRequire(import.meta.url)('../desktop/sogs-converter.cjs');
const workspace=process.cwd(),out=path.resolve('test-output','radix backend '+Date.now());await fs.mkdir(out,{recursive:true});
const event=(name,data='')=>{console.log(name,data);void fs.appendFile(path.join(out,'events.log'),new Date().toISOString()+' '+name+' '+data+'\n');};event('starting');
// This is a real Gaussian PLY -> three SOG detail levels, not fabricated JSON
// presented as a renderer test. Conversion runs through the bundled CPU tool.
const count=2048,properties=['x','y','z','nx','ny','nz','f_dc_0','f_dc_1','f_dc_2',...Array.from({length:9},(_,i)=>'f_rest_'+i),'opacity','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3'];
const header=Buffer.from('ply\nformat binary_little_endian 1.0\nelement vertex '+count+'\n'+properties.map(name=>'property float '+name+'\n').join('')+'end_header\n'),body=Buffer.alloc(count*properties.length*4);
for(let i=0;i<count;i++){const values=[(i%16)*.08,(Math.floor(i/256)%8)*.1,Math.floor(i/16)%16*.08,0,0,1,.05*Math.sin(i),.05*Math.cos(i),.03,...Array.from({length:9},(_,j)=>.03*Math.sin(i*.1+j)),2,-3,-3,-3,1,0,0,0];values.forEach((value,j)=>body.writeFloatLE(value,(i*properties.length+j)*4));}
const source=path.join(out,'source.ply');await fs.writeFile(source,Buffer.concat([header,body]));
const converted=await convertPlyToSogs({source,projectRoot:out,tools:path.resolve(process.env.RADIX_SOGS_TOOLS||'sogs-tools'),method:'uniform',maxSh:1,levels:3,chunkCount:16,chunkExtent:8,iterations:1,progress:stage=>event('conversion',stage)}).promise;
await fs.cp(path.dirname(path.join(out,converted)),path.join(out,'fixtures'),{recursive:true});
const sh0=await convertPlyToSogs({source,projectRoot:out,tools:path.resolve(process.env.RADIX_SOGS_TOOLS||'sogs-tools'),method:'uniform',maxSh:0,levels:3,chunkCount:16,chunkExtent:8,iterations:1,progress:stage=>event('conversion-sh0',stage)}).promise;
await fs.cp(path.dirname(path.join(out,sh0)),path.join(out,'fixtures-sh0'),{recursive:true});
await fs.writeFile(path.join(out,'index.html'),'<link rel="icon" href="data:,"><style>body{margin:0;background:#000}canvas{display:block}</style><script type="module" src="./harness-bundle.js"></script>');
await fs.writeFile(path.join(out,'harness.ts'),`
import * as THREE from 'three';
import {createRadixBackend} from '/src/rendering/radix/index.ts';
import {SplatProjector} from '/src/rendering/radix/vendor/radix.module.js';
console.info('harness imports ready');window.THREE=THREE;const params=new URLSearchParams(location.search),test=window.test={errors:[],loads:{},frames:0,programs:()=>SplatProjector.programs};
const backend=test.backend=await createRadixBackend({backend:params.get('backend'),multiview:false,settings:{pixelRatio:1,selectedSplatBudget:4000000,residentSplatBudget:16000000}});
console.info('renderer initialized');const renderer=backend.renderer;renderer.setSize(512,512);renderer.setClearColor('#060b10');document.body.append(renderer.domElement);
const scene=test.scene=new THREE.Scene();scene.add(backend.node);const camera=test.camera=new THREE.PerspectiveCamera(55,1,.01,1000);camera.position.set(2.5,1.7,3.5);camera.lookAt(.6,.35,.6);
test.load=async(id,folder='normal',transform)=>{const state=test.loads[id]={progress:[],errors:[],state:'pending'},asset=state.asset=backend.createAsset('/assets-fixture/'+folder+'/lod-meta.json',{onProgress:(n,stage)=>state.progress.push([n,stage]),onError:e=>state.errors.push(e.message)});if(transform){asset.position.fromArray(transform.position);asset.rotation.set(...transform.rotation);asset.scale.setScalar(transform.scale);}scene.add(asset);try{const meta=await asset.initialized;state.meta={...meta,bounds:{min:meta.bounds.min.toArray(),max:meta.bounds.max.toArray()}};state.state='ready';return state.meta;}catch(e){state.error=e.message;state.state='error';return null;}};
test.retry=async id=>{const state=test.loads[id];state.state='pending';state.asset.retry();try{await state.asset.initialized;state.state='ready';}catch(e){state.state='error';state.error=e.message;}};
test.remove=id=>test.loads[id]?.asset.dispose();
test.pick=id=>{const asset=test.loads[id].asset,center=asset.bounds.getCenter(new THREE.Vector3()).applyMatrix4(asset.matrixWorld),ray=new THREE.Raycaster(camera.position,center.clone().sub(camera.position).normalize());return ray.intersectObject(asset,false).map(hit=>({point:hit.point.toArray(),distance:hit.distance}));};
test.focus=id=>{const asset=test.loads[id].asset,center=asset.bounds.getCenter(new THREE.Vector3()).applyMatrix4(asset.matrixWorld);camera.position.copy(center).add(new THREE.Vector3(3,2,6));camera.lookAt(center);};
test.identities={renderer,canvas:renderer.domElement,node:backend.node,view:backend.node.view};
test.snapshot=()=>({backend:backend.stats.backend,stats:{...backend.stats},programs:SplatProjector.programs,frames:test.frames,errors:test.errors,loads:Object.fromEntries(Object.entries(test.loads).map(([id,s])=>[id,{state:s.state,error:s.error,errors:s.errors,stats:{...s.asset.stats},presented:backend.hasPresented(s.asset),bounds:{min:s.asset.bounds.min.toArray(),max:s.asset.bounds.max.toArray()},position:s.asset.position.toArray(),scale:s.asset.scale.toArray(),metadata:s.meta,proxy:s.asset.proxy?.count}]))});
renderer.setAnimationLoop(t=>{try{backend.update(camera,t);renderer.render(scene,camera);backend.markRendered();test.frames++;}catch(e){test.errors.push(e.stack||e.message);}});
test.stop=()=>backend.dispose();test.ready=true;
`);
await build({entryPoints:[path.join(out,'harness.ts')],bundle:true,format:'esm',platform:'browser',target:'es2022',outfile:path.join(out,'harness-bundle.js'),plugins:[{name:'source-root',setup(build){build.onResolve({filter:/^\/src\//},args=>({path:path.join(workspace,args.path.slice(1))}));}}]});event('source-bundled');
const {server,url:base}=await startServer({root:out,resolve:name=>name.startsWith('assets-fixture/')?{root:path.join(out,name.split('/')[1]==='sh0'?'fixtures-sh0':'fixtures'),relative:name.split('/').slice(2).join('/')}:undefined});event('server',base);
const hardware=process.env.RADIX_BACKEND_HARDWARE==='1';
const channel=process.env.SPARK_TEST_BROWSER_CHANNEL||'chromium';
const args=['--enable-automation','--enable-webgl','--enable-unsafe-webgpu',...(hardware?[]:['--enable-unsafe-swiftshader','--use-webgpu-adapter=swiftshader',...(process.platform==='win32'?['--use-angle=d3d11-warp']:[])])];
const launchOptions={...(process.env.SPARK_BROWSER_EXECUTABLE?{executablePath:process.env.SPARK_BROWSER_EXECUTABLE}:{channel:channel==='bundled'?undefined:channel}),headless:true,timeout:30000,args};
await fs.writeFile(path.join(out,'launch.json'),JSON.stringify({launchOptions,hardware},null,2));
const browserServer=await chromium.launchServer(launchOptions);const browser=await chromium.connect(browserServer.wsEndpoint());const results=[];let page;event('browser',hardware?'hardware allowed':'software WebGPU via SwiftShader');
const watchdog=setTimeout(()=>{event('watchdog');void browserServer.kill();setTimeout(()=>process.exit(2),5000).unref();},150000);
try{
for(const backend of ['webgpu-gl','webgpu']){
 page=await browser.newPage({viewport:{width:512,height:512}});const errors=[],logs=[];page.on('pageerror',e=>{errors.push(e.message);event('pageerror',e.message);});page.on('console',message=>{event(message.type(),message.text());if(message.type()==='error'||message.type()==='warn')logs.push(message.text());});
 await page.addInitScript(()=>{const deleted=new WeakMap(),created=new WeakMap();window.glAudit=[];const p=WebGL2RenderingContext.prototype,create=p.createTexture,remove=p.deleteTexture,bind=p.bindTexture;p.createTexture=function(){const texture=create.call(this);if(texture)created.set(texture,new Error('texture allocated').stack);return texture;};p.deleteTexture=function(texture){if(texture)deleted.set(texture,new Error('texture deleted').stack);return remove.call(this,texture);};p.bindTexture=function(target,texture){if(texture&&deleted.has(texture)){const error={created:created.get(texture),deleted:deleted.get(texture),bound:new Error('deleted texture bound').stack};window.glAudit.push(error);console.error('DELETED_TEXTURE_BIND '+JSON.stringify(error));}return bind.call(this,target,texture);};});
 event('navigate',backend);await page.goto(base+'index.html?backend='+backend,{waitUntil:'domcontentloaded'});event('loaded',backend);await page.waitForFunction(()=>window.test?.ready,null,{timeout:30000});event('renderer-ready',backend);
 const actualBackend=await page.evaluate(()=>test.backend.stats.backend);
 assert.equal(actualBackend,backend,`This fixture requires the actual ${backend} renderer; received ${actualBackend}.`);
 await page.evaluate(()=>{test.load('main');});
 await page.waitForFunction(()=>test.loads.main.state!=='pending',null,{timeout:30000});
 const first=await page.evaluate(()=>test.snapshot());await fs.writeFile(path.join(out,backend+'-first.json'),JSON.stringify({first,errors,logs},null,2));
 assert.equal(first.loads.main.state,'ready',first.loads.main.error);await page.waitForFunction(()=>test.backend.hasPresented(test.loads.main.asset),null,{timeout:30000});
 await page.waitForFunction(()=>test.loads.main.asset.stats.shown===2048&&test.loads.main.asset.proxy.count>0,null,{timeout:30000});
 await page.screenshot({path:path.join(out,backend+'-before.png')});
 const programs=await page.evaluate(()=>test.programs());
 // The collision area: splats inside it keep their colours, and those outside are dimmed.
 // First a box around the whole scene, dragged; then one that holds none of it.
 await page.evaluate(()=>{for(let i=0;i<50;i++)test.loads.main.asset.setSelection([{id:'all',type:'box',operation:'add',position:[.6,.35,.6],rotation:[0,0,0],size:[4+i*.001,4,4]}]);});
 await page.waitForTimeout(300);await page.screenshot({path:path.join(out,backend+'-inside.png')});
 await page.evaluate(()=>test.loads.main.asset.setSelection([{id:'away',type:'box',operation:'add',position:[100,100,100],rotation:[0,0,0],size:[1,1,1]}]));
 await page.waitForTimeout(300);await page.screenshot({path:path.join(out,backend+'-outside.png')});
 const dimmed=await page.evaluate(()=>test.snapshot());assert.equal(dimmed.programs,programs,'selection drags reuse compiled programs');
 const {PNG}=createRequire(import.meta.url)('pngjs'),image=async name=>PNG.sync.read(await fs.readFile(path.join(out,backend+'-'+name+'.png'))),before=await image('before'),inside=await image('inside'),outside=await image('outside');
 const compare=after=>{let changed=0,light=0;for(let i=0;i<before.data.length;i+=4){const delta=[0,1,2].map(c=>after.data[i+c]-before.data[i+c]);if(delta.some(value=>Math.abs(value)>5))changed++;light+=.2126*delta[0]+.7152*delta[1]+.0722*delta[2];}return {changed,light};};
 const kept=compare(inside),left=compare(outside);
 assert.ok(left.changed>1000,'splats outside the collision area visibly change: '+JSON.stringify({kept,left}));assert.ok(left.light<-10000,'and are dimmed, not tinted: '+JSON.stringify(left));
 assert.ok(kept.changed*10<left.changed,'splats inside the collision area keep their colours: '+JSON.stringify({kept,left}));
 // the rest of the check runs with the whole scene inside the area, as it looks with no area at all
 await page.evaluate(()=>test.loads.main.asset.setSelection([{id:'all',type:'box',operation:'add',position:[.6,.35,.6],rotation:[0,0,0],size:[4.05,4,4]}]));await page.waitForTimeout(200);
 const picked=await page.evaluate(()=>test.pick('main'));assert.ok(picked.length&&picked[0].distance>0,'coarse resident splats provide a bounded real surface pick');
 const transformed=await page.evaluate(()=>{const a=test.loads.main.asset;a.position.set(3,2,-1);a.rotation.set(.2,.6,0);a.scale.setScalar(2);a.invalidateTransform();a.updateMatrixWorld(true);test.focus('main');return {lodBase:a.lod.baseDistance,worldBase:test.backend.settings.lodBaseDistance};});await page.waitForTimeout(200);const transformProof=await page.evaluate(()=>({pick:test.pick('main'),base:test.loads.main.asset.lod.baseDistance}));assert.ok(transformProof.pick.length,'picking follows authored rotation/scale');assert.equal(transformProof.base,transformed.worldBase/2,'LoD distance remains in normalized world meters');
 await page.evaluate(()=>{test.remove('main');test.camera.position.set(2.5,1.7,3.5);test.camera.lookAt(.6,.35,.6);test.load('next','sh0');});await page.waitForFunction(()=>test.loads.next?.state==='ready'&&test.backend.hasPresented(test.loads.next.asset));
 const continuity=await page.evaluate(()=>({renderer:test.backend.renderer===test.identities.renderer,canvas:test.backend.renderer.domElement===test.identities.canvas,node:test.backend.node===test.identities.node,view:test.backend.node.view===test.identities.view,views:test.backend.node.views.size,old:test.loads.main.asset.stats.phase}));assert.ok(continuity.renderer&&continuity.canvas&&continuity.node&&continuity.view);assert.equal(continuity.views,1);assert.equal(continuity.old,'disposed');
 // Fail the actual coarsest metadata request, then recover that same asset.
 let fail=true;await page.route('**/assets-fixture/retry/2_0/meta.json',route=>fail?route.fulfill({status:404,body:'deliberately missing fixture chunk'}):route.continue());await page.evaluate(()=>{test.remove('next');test.load('retry','retry');});await page.waitForFunction(()=>test.loads.retry?.state==='error');const failed=await page.evaluate(()=>test.snapshot());assert.match(failed.loads.retry.error,/404/);fail=false;await page.evaluate(()=>{test.retry('retry');});await page.waitForFunction(()=>test.loads.retry?.state==='ready'&&test.backend.hasPresented(test.loads.retry.asset));
 // A canceled image decode/download cannot return to the replacement scene.
 const held=[];await page.route('**/assets-fixture/cancel/2_0/*.webp',route=>new Promise(resolve=>held.push(async()=>{await route.continue().catch(()=>{});resolve();})));await page.evaluate(()=>{test.remove('retry');test.load('cancel','cancel');});await new Promise((resolve,reject)=>{const start=Date.now(),interval=setInterval(()=>{if(held.length){clearInterval(interval);resolve();}else if(Date.now()-start>5000){clearInterval(interval);reject(Error('canceled fixture never requested images'));}},20);});
 await page.evaluate(()=>{test.remove('cancel');test.load('replacement');});await Promise.all(held.map(release=>release()));await page.waitForFunction(()=>test.loads.replacement?.state==='ready'&&test.backend.hasPresented(test.loads.replacement.asset));const recovered=await page.evaluate(()=>test.snapshot());assert.equal(recovered.loads.cancel.stats.phase,'disposed');assert.ok(!recovered.loads.cancel.presented);
 // One shared view survives desktop and synthetic stereo cameras. This proves
 // renderer stereo code, not a physical WebXR session or headset performance.
 const stereo=await page.evaluate(()=>{const eyes=[0,1].map(i=>{const e=new THREE.PerspectiveCamera(55,.5,.01,1000);e.position.x=i?.032:-.032;e.viewport=new THREE.Vector4(i*256,0,256,512);return e;}),array=new THREE.ArrayCamera(eyes);array.position.copy(test.camera.position);array.quaternion.copy(test.camera.quaternion);array.add(...eyes);array.updateMatrixWorld(true);test.backend.update(array,performance.now());test.backend.renderer.render(test.scene,array);test.backend.markRendered();return {views:test.backend.node.views.size,head:test.backend.head.matrixWorld.elements,eyes:eyes.map(e=>e.matrixWorld.elements)};});assert.equal(stereo.views,1);
 assert.equal(recovered.backend,backend,'The requested graphics backend survives scene replacement and cancellation');
 const gpuInfo=await page.evaluate(()=>{const info=test.backend.renderer.backend.device?.adapterInfo;return info?{vendor:info.vendor,architecture:info.architecture,device:info.device,description:info.description}:null;});
 const glAudit=await page.evaluate(()=>window.glAudit);await fs.writeFile(path.join(out,backend+'-gl-audit.json'),JSON.stringify(glAudit,null,2));
 results.push({requested:backend,actual:recovered.backend,hardwareAllowed:hardware,gpuInfo,first,dimmed,kept,left,picked,transformProof,continuity,failed,recovered,stereo,errors,logs,glAudit});assert.deepEqual(errors,[]);assert.deepEqual(recovered.errors,[]);assert.deepEqual(glAudit,[],'no disposed GPU textures are rebound');assert.ok(!logs.some(line=>/INVALID_OPERATION|INVALID_VALUE|WebGL:|validation error|DELETED_TEXTURE/.test(line)),'graphics validation stays clean');
 await page.evaluate(()=>test.stop());await page.close();page=undefined;
}
await fs.writeFile(path.join(out,'result.json'),JSON.stringify({results},null,2));console.log('PASS Radix actual SOG LoD, collision area dimming, surface picking, transforms, first draw, scene continuity, failed/canceled requests and retry. Actual backends: '+results.map(r=>r.requested+'→'+r.actual).join(', ')+' '+out);
}catch(error){event('failure',String(error));if(page){await page.screenshot({path:path.join(out,'failure.png'),timeout:3000}).catch(()=>{});await fs.writeFile(path.join(out,'failure.json'),JSON.stringify({error:String(error),state:await Promise.race([page.evaluate(()=>test?.snapshot()).catch(()=>null),new Promise(resolve=>setTimeout(()=>resolve(null),1500))])},null,2));}throw error;}finally{clearTimeout(watchdog);await browserServer.kill().catch(()=>{});server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
