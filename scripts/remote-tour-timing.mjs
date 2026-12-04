// Cold-browser comparison of two remote tour exports. Supply only public URLs.
// node scripts/remote-tour-timing.mjs https://host-a/ https://host-b/
// Requires Playwright and installed Edge (or SPARK_TEST_BROWSER_CHANNEL=chrome).
// SPARK_TIMING_SKIP skips completed positions in the fixed alternating sequence.
import {createRequire} from 'node:module';
const require=createRequire(process.env.SPARK_TIMING_DEP_ROOT
  ? new URL('file:///'+process.env.SPARK_TIMING_DEP_ROOT.replaceAll('\\','/').replace(/^\//,'')+'/package.json')
  : import.meta.url);
const {chromium}=require('@playwright/test');
const urls=process.argv.slice(2).map(s=>new URL(s));
if(urls.length!==2||urls.some(u=>u.protocol!=='https:'||u.username||u.password))
  throw new Error('Supply two HTTPS URLs with no credentials');
for(const u of urls)u.searchParams.set('diagnostics','1');
const sequence=[0,0,0,2000,500].flatMap(kbps=>[0,1].map(index=>[kbps,index]));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const summarize=(requests,failed,bytes)=>({requests,failed,bytes});
async function measure(index,kbps) {
 const browser=await chromium.launch({channel:process.env.SPARK_TEST_BROWSER_CHANNEL||'msedge',headless:true,
   args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist']});
 let page, enteredAt, stage="browser";
 const result={host:'AB'[index],kbps};
 try {
  const context=await browser.newContext({viewport:{width:1280,height:800}});
  page=await context.newPage();
  const session=await context.newCDPSession(page);
  const sys=await browser.newBrowserCDPSession();
  const gpu=await sys.send('SystemInfo.getInfo');
  result.gpu=gpu.gpu.devices.map(x=>x.deviceString);result.gpuStatus=gpu.gpu.featureStatus;
  await session.send('Network.enable');
  if(kbps) await session.send('Network.emulateNetworkConditions',{offline:false,latency:40,downloadThroughput:kbps*1000,uploadThroughput:kbps*1000});
  let bytes=0,requests=0,failed=0;
  const assets=new Map(),finished=[];
  session.on('Network.requestWillBeSent',e=>{requests++;assets.set(e.requestId,{url:new URL(e.request.url).pathname});});
  session.on('Network.responseReceived',e=>{const a=assets.get(e.requestId);if(a)Object.assign(a,{protocol:e.response.protocol,status:e.response.status});});
  session.on('Network.dataReceived',e=>{const a=assets.get(e.requestId);if(a)a.bytes=(a.bytes??0)+e.encodedDataLength;bytes+=e.encodedDataLength;});
  session.on('Network.loadingFinished',e=>{const a=assets.get(e.requestId);if(a){finished.push({...a,bytes:e.encodedDataLength});bytes+=Math.max(0,e.encodedDataLength-(a.bytes??0));}});
  session.on('Network.loadingFailed',e=>{if(!e.canceled)failed++;});
  let errors=0;page.on('pageerror',()=>errors++);
  stage="welcome";
  const start=performance.now();
  await page.goto(urls[index].href,{waitUntil:'commit',timeout:40000});
  const enter=page.getByRole('button',{name:'Enter tour',exact:true});
  await enter.click({trial:true,timeout:40000});
  result.welcomeMs=Math.round(performance.now()-start);
  stage="first view";
  const clicked=enteredAt=performance.now();
  await enter.click({timeout:5000});
  await page.waitForFunction(()=>window.tourRuntime?.ready,null,{timeout:Math.max(1,120000-Math.round(performance.now()-clicked)),polling:50});
  result.firstViewMs=Math.round(performance.now()-clicked);
  result.atFirst=summarize(requests,failed,bytes);
  const state=()=>page.evaluate(()=>{const r=window.tourRuntime,s=r?.backend?.stats;return {
   shown:s?.shown,selected:s?.selected,loading:s?.loading,held:!!r?.mesh?.stream?.loadsHeld,
   scene:r?.active?.id,backend:r?.backend?.constructor?.name,mode:r?.mode,collision:r?.collisionState,
  };});
  result.first=await state();
  let flyClick=null,idle=null;
  if(kbps===500) {
   result.freeFly={before:result.first.collision};
   try{
    const fly=page.locator('.mode-tabs').getByRole('button',{name:'Free fly',exact:true});
    flyClick=performance.now();
    await fly.click({timeout:3000});
   }catch{flyClick=null;result.freeFly.unavailable=true;}
  }
  stage="detail";
  const cap=clicked+120000;
  let s;
  while(true) {
   s=await state();const now=performance.now();
   if(flyClick!==null&&s.mode==='fly'&&result.freeFly.waitMs==null)result.freeFly.waitMs=Math.round(now-flyClick);
   if(s.loading===0&&!s.held&&(flyClick===null||s.mode==='fly'))idle??=now;
   else idle=null;
   if(idle!==null&&now-idle>=3000&&now<=cap){result.idleStartMs=Math.round(idle-clicked);result.detailsMs=Math.round(now-clicked);break;}
   if(now>=cap){result.capped=true;break;}
   await sleep(Math.min(150,cap-now));
  }
  result.final=s;result.atEnd=summarize(requests,failed,bytes);result.pageErrors=errors;
  const scene=finished.filter(x=>/\.(webp|rad|sog|spz|ply|splat|ksplat)$|lod-meta\.json$|\.voxel\.(bin|json)$/i.test(x.url));
  result.sceneFiles=scene.map(x=>({path:x.url,bytes:x.bytes,protocol:x.protocol,status:x.status}));
 }catch(e){
  result.error=String(e?.name??'Error');result.stage=stage;
  if(enteredAt!=null)result.elapsedMs=Math.round(performance.now()-enteredAt);
  if(page)result.diagnostics=await page.evaluate(()=>({hook:!!window.tourRuntime,ready:!!window.tourRuntime?.ready,loading:window.tourRuntime?.backend?.stats?.loading,shown:window.tourRuntime?.backend?.stats?.shown})).catch(()=>null);
 }
 finally{await browser.close();}
 return result;
}
for(const [kbps,index] of sequence.slice(Number(process.env.SPARK_TIMING_SKIP)||0)){
 const result=await measure(index,kbps);
 console.log(JSON.stringify(result));
}
