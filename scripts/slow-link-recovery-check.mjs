// A streamed scene on a slow, failing link (issue #26): the actual Radix
// backend in a browser, loading a small SOG LoD scene over HTTP/2 from a local
// server that
//   - throttles every scene file (sent in small slices with pauses),
//   - cuts some responses off part-way through the body (the stream is reset),
//   - answers 503 to some first attempts,
//   - and lets one response stall (headers and a first slice, then nothing).
// HTTP/2 matters: like nginx in production, it lets the browser open every
// request at once, where HTTP/1.1 would hold the page to six per host.
//
// It passes when the scene reaches full detail looking both ways, no error
// reaches the visitor, the server never has more than six scene-file
// requests open at once, and every failed file was fetched again.
//
//   SPARK_TEST_BROWSER_CHANNEL  msedge (default), chrome, or bundled.
//   SPARK_SLOW_LINK_STALL=0     leave out the stalled response (it costs the
//                               loader's 30 s stall timeout).
//   SPARK_SLOW_LINK_TIMEOUT_MS  how long to wait for each view (default 150000).
//   SPARK_SLOW_LINK_FAULTS=0    throttle only, no failures (the request cap
//                               alone; the retry assertion is then skipped).
import assert from 'node:assert/strict';
import http2 from 'node:http2';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
import {sogLodFixture} from '../tests/sog-fixtures.mjs';

const selfsigned=createRequire(import.meta.url)('selfsigned');
const out=path.resolve('test-output','slow link recovery '+Date.now());
await fs.mkdir(out,{recursive:true});
const STALL=process.env.SPARK_SLOW_LINK_STALL!=='0';
const TIMEOUT=Number(process.env.SPARK_SLOW_LINK_TIMEOUT_MS)||150000;
const SLICES=4,SLICE_MS=120,CAP=6;
const files=sogLodFixture().files;
const sourceMeta=JSON.parse(Buffer.from(files['0_0/meta.json']));
// One coarse file for all eight leaves; four detail files to the north (-z) and four to the south.
const bound={min:[-2,0,-11],max:[2,3,11]};
const names=['base',...Array.from({length:8},(_,i)=>(i<4?'north':'south')+i)];
const manifest={
 lodLevels:2,filenames:names.map(name=>name+'/meta.json'),
 tree:{bound,children:names.slice(1).map((name,i)=>{
  const x=(i%4-1.5)*.25,z=name.startsWith('north')?-10:10;
  return {bound:{min:[x-.15,1.5,z-.2],max:[x+.15,1.9,z+.2]},lods:{0:{file:i+1,offset:0,count:20},1:{file:0,offset:i,count:1}}};
 })}
};
// What goes wrong on a file's first attempt. Coarse and detail, metadata and images.
const FAULTS=process.env.SPARK_SLOW_LINK_FAULTS!=='0';
const faults=!FAULTS?{}:{
 'lod-meta.json':'503',
 'base/means_u.webp':'503','base/quats.webp':'cut',
 'north0/means_l.webp':'cut','north1/meta.json':'503','north2/quats.webp':'503','north3/sh0.webp':'cut',
 'south4/meta.json':'cut','south5/sh0.webp':'503','south6/scales.webp':'cut',
 ...(STALL?{'south7/means_u.webp':'stall'}:{}),
};

const harness=`
import * as THREE from 'three';
import {createRadixBackend} from './src/rendering/radix/index';
const backend=await createRadixBackend({backend:'webgpu-gl',xr:false,settings:{pixelRatio:1,sortMode:'cpu',selectedSplatBudget:87,lodBudgetMode:'limit',lodBaseDistance:24,lodBehindPenalty:8,lodUnderfill:0,coverage:{mode:'whole-scene'},viewPriority:true}});
backend.renderer.setSize(192,192);document.body.append(backend.renderer.domElement);
const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(45,1,.01,100);scene.add(backend.node);camera.position.y=1.7;
const t=window.t={backend,camera,frames:0,errors:[],frameErrors:[],asset:null,outcome:{state:'none'},
 load(url){
  const asset=t.asset=backend.createAsset(url,{onError:e=>t.errors.push(e.message)});scene.add(asset);
  t.outcome={state:'pending'};
  asset.initialized.then(()=>{t.outcome={state:'ready'};},e=>{t.outcome={state:'error',message:e.message};});
 },
 state(){
  const a=t.asset,s=a?.stream;
  const look=s?.inspect();
  return {frames:t.frames,outcome:t.outcome,errors:t.errors,phase:a?.stats.phase,error:a?.stats.error,failed:a?.stats.failed,
   base:!!s?.baseReady,presented:!!a&&backend.hasPresented(a),levels:look?Array.from(look.shown):[],wanted:look?Array.from(look.desired):[]};
 },
 // Every leaf is shown at the level the selection wants, and four leaves (the
 // budget's worth), none of them in 'seen', are at full detail (level 0).
 full(seen=[]){const s=t.state(),fine=s.levels.flatMap((v,i)=>v===0?[i]:[]);
  return s.presented&&s.wanted.every((w,i)=>w<0||s.levels[i]===w)&&fine.filter(i=>!seen.includes(i)).length>=4;},
 fine(){return t.state().levels.flatMap((v,i)=>v===0?[i]:[]);}
};
backend.renderer.setAnimationLoop(now=>{
 try{backend.update(camera,now);backend.renderer.render(scene,camera);backend.markRendered();t.frames++;}catch(e){t.frameErrors.push(e.message);}
});
`;
const app=(await build({stdin:{contents:harness,resolveDir:process.cwd()},write:false,bundle:true,format:'esm',platform:'browser',target:'es2022'})).outputFiles[0].contents;

// --- The server -------------------------------------------------------------
const server={attempts:new Map(),log:[],open:0,peak:0,openAtPeak:[],openKeys:new Set()};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function content(key){
 if(key==='lod-meta.json')return ['application/json',Buffer.from(JSON.stringify(manifest))];
 const [name,file]=key.split('/');
 if(file==='meta.json'){
  const meta=structuredClone(sourceMeta),sign=name.startsWith('south')?1:-1;
  if(name!=='base'){meta.means.mins[2]=sign*Math.log1p(10)-.002;meta.means.maxs[2]=sign*Math.log1p(10)+.002;}
  return ['application/json',Buffer.from(JSON.stringify(meta))];
 }
 return files['0_0/'+file]&&['image/webp',Buffer.from(files['0_0/'+file])];
}
const tls=await selfsigned.generate([{name:'commonName',value:'127.0.0.1'}],{keySize:2048,algorithm:'sha256',extensions:[{name:'subjectAltName',altNames:[{type:7,ip:'127.0.0.1'}]}]});
const h2=http2.createSecureServer({key:tls.private,cert:tls.cert,allowHTTP1:false});
const sessions=new Set();h2.on('session',s=>{sessions.add(s);s.on('close',()=>sessions.delete(s));});
h2.on('stream',async(stream,headers)=>{
 stream.on('error',()=>{});
 const url=headers[':path'];
 if(url==='/'){stream.respond({':status':200,'content-type':'text/html'});stream.end('<link rel="icon" href="data:,"><script type="module" src="/app.js"></script>');return;}
 if(url==='/app.js'){stream.respond({':status':200,'content-type':'text/javascript'});stream.end(app);return;}
 const match=url.match(/^\/scene\/(lod-meta\.json|(?:base|north[0-3]|south[4-7])\/[a-z_0-9]+\.(?:json|webp))$/);
 const body=match&&content(match[1]);
 if(!body){stream.respond({':status':404});stream.end();return;}
 const key=match[1],attempt=(server.attempts.get(key)??0)+1;server.attempts.set(key,attempt);
 const act=attempt===1&&faults[key]||'ok';
 const entry={key,attempt,act,start:Date.now()};server.log.push(entry);
 server.open++;server.openKeys.add(entry);
 if(server.open>server.peak){server.peak=server.open;server.openAtPeak=[...server.openKeys].map(e=>e.key+'#'+e.attempt);}
 stream.on('close',()=>{server.open--;server.openKeys.delete(entry);entry.end=Date.now();});
 await sleep(SLICE_MS);
 if(stream.destroyed)return;
 if(act==='503'){stream.respond({':status':503,'cache-control':'no-store'});stream.end('busy');return;}
 const [type,bytes]=body;
 stream.respond({':status':200,'content-type':type,'content-length':String(bytes.length),'cache-control':'no-store'});
 const size=Math.ceil(bytes.length/SLICES);
 for(let at=0,slice=0;at<bytes.length;at+=size,slice++){
  if(stream.destroyed)return;
  if(slice>0&&act==='cut'){stream.close(http2.constants.NGHTTP2_INTERNAL_ERROR);return;}
  if(slice>0&&act==='stall')return; // left open, silent, until the client gives up on it
  stream.write(bytes.subarray(at,at+size));
  await sleep(SLICE_MS);
 }
 if(!stream.destroyed)stream.end();
});
await new Promise(r=>h2.listen(0,'127.0.0.1',r));
const origin='https://127.0.0.1:'+h2.address().port;

// --- The check --------------------------------------------------------------
let browser,page;const report={faults,stall:STALL},pageErrors=[];
const failures=[];
const check=(ok,message)=>{if(!ok)failures.push(message);};
async function waitFor(label,fn,arg){
 const started=Date.now();
 try{await page.waitForFunction(fn,arg,{timeout:TIMEOUT,polling:100});return Date.now()-started;}
 catch{
  const state=await page.evaluate(()=>t.state());
  failures.push(label+' (not within '+TIMEOUT+' ms): '+JSON.stringify(state));
  // A failed scene will not recover: no point waiting for the next view.
  return state.outcome.state==='error'?Infinity:-1;
 }
}
try{
 browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL==='bundled'?undefined:process.env.SPARK_TEST_BROWSER_CHANNEL||'msedge',headless:true,args:['--enable-webgl','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 const context=await browser.newContext({ignoreHTTPSErrors:true});page=await context.newPage();
 page.on('pageerror',e=>pageErrors.push(e.message));
 await page.goto(origin);
 await page.waitForFunction(()=>window.t);
 assert.equal(await page.evaluate(()=>performance.getEntriesByType('navigation')[0]?.nextHopProtocol),'h2','the page is served over HTTP/2');
 const started=Date.now();
 await page.evaluate(()=>t.load('/scene/lod-meta.json'));
 // The camera's first view shows one end of the scene at full detail; turned round, the other.
 const first=report.firstMs=await waitFor('full detail in the first view',()=>t.full());
 if(first!==Infinity){
  const seen=report.firstFine=await page.evaluate(()=>t.fine());
  await page.evaluate(()=>{t.camera.rotation.y=Math.PI;});
  report.turnedMs=await waitFor('full detail turned round',seen=>t.full(seen),seen);
  report.turnedFine=await page.evaluate(()=>t.fine());
 }
 report.totalMs=Date.now()-started;
 const s=report.state=await page.evaluate(()=>t.state());
 report.frameErrors=await page.evaluate(()=>t.frameErrors);
 report.pageErrors=pageErrors;
 check(s.outcome.state==='ready','the scene loads: '+JSON.stringify(s.outcome));
 check(s.errors.length===0,'no error reaches the visitor: '+JSON.stringify(s.errors));
 check(!s.error&&s.phase!=='error','the scene is not in error: '+JSON.stringify({phase:s.phase,error:s.error}));
 check(report.frameErrors.length===0&&pageErrors.length===0,'no page or frame errors: '+JSON.stringify([report.frameErrors,pageErrors]));
 check(server.peak<=CAP,`at most ${CAP} scene-file requests open at the server at once: peak ${server.peak} (${server.openAtPeak.join(', ')})`);
 const retried=Object.keys(faults).map(key=>[key,server.attempts.get(key)??0]);
 report.attempts=Object.fromEntries(retried);
 check(!FAULTS||!retried.length||retried.every(([,n])=>n>=2),'every file that failed was fetched again: '+JSON.stringify(report.attempts));
}catch(error){failures.push(String(error.stack||error));}
finally{
 report.peak=server.peak;report.openAtPeak=server.openAtPeak;report.requests=server.log.length;report.log=server.log;report.failures=failures;
 await fs.writeFile(path.join(out,'result.json'),JSON.stringify(report,null,2));
 await browser?.close();for(const s of sessions)s.destroy();await new Promise(r=>h2.close(r));
}
console.log(`requests ${server.log.length}, peak open ${server.peak}, first view ${report.firstMs} ms, turned ${report.turnedMs} ms, attempts ${JSON.stringify(report.attempts)}`);
if(failures.length){
 for(const f of failures)console.log('FAIL '+f.slice(0,1500));
 console.log('FAIL slow-link recovery: '+out);
 process.exit(1);
}
console.log('PASS slow-link recovery: full detail both ways ('+(FAULTS?'with':'without')+' faults), no visitor error, peak '+server.peak+' open requests'+(FAULTS?', every failed file fetched again':'')+': '+out);
