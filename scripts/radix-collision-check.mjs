import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {sogLodFixture,sogV3LodFixture} from '../tests/sog-fixtures.mjs';
const {startServer}=createRequire(import.meta.url)('../desktop/server.cjs');
import {chromium} from '@playwright/test';
import {radPointsFixture} from '../tests/fixtures.mjs';
const repo=process.cwd(),folder=path.join(repo,'test-output','splat-leaves-worker-'+Date.now());await fs.mkdir(folder,{recursive:true});
const fixture=sogLodFixture(),expected=fixture.points;for(const[name,bytes]of Object.entries(fixture.files)){const file=path.join(folder,'scan',name);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,bytes);}
await fs.writeFile(path.join(folder,'scan.rad'),radPointsFixture([[30,40,50,1],...expected.map(point=>[...point,.98])],{parent:true}).rad);
const meta=JSON.parse(await fs.readFile(path.join(folder,'scan/lod-meta.json'),'utf8')),fine=meta.filenames[0],coarse=meta.filenames.find(value=>value.startsWith('1_'));
const bound=meta.tree.bound,multi={version:1,lodLevels:3,filenames:[fine,coarse,fine+'#alias'],tree:{bound,children:[{bound,lods:{0:{file:0,offset:0,count:100},1:{file:1,offset:0,count:20}}},{bound,lods:{0:{file:2,offset:90,count:100}}},{bound,lods:{1:{file:1,offset:10,count:15}}}]}};
await fs.writeFile(path.join(folder,'scan/multi.json'),JSON.stringify(multi));await fs.writeFile(path.join(folder,'scan/environment.json'),JSON.stringify({...multi,environment:fine+'#sky'}));
await fs.writeFile(path.join(folder,'scan/invalid-range.json'),JSON.stringify({...multi,tree:{bound,lods:{0:{file:0,offset:250,count:30}}}}));
const sourceMeta=JSON.parse(await fs.readFile(path.join(folder,'scan/0_0/meta.json'),'utf8'));await fs.mkdir(path.join(folder,'short'));await fs.writeFile(path.join(folder,'short/meta.json'),JSON.stringify({...sourceMeta,count:100000000,means:{...sourceMeta.means,files:sourceMeta.means.files.map(file=>'../scan/0_0/'+file)},sh0:{...sourceMeta.sh0,files:['../scan/0_0/sh0.webp']}}));
// SOG version 3, as splat-transform 3.13 writes a streamed scene
const v3=await sogV3LodFixture();for(const[name,bytes]of Object.entries(v3.files)){const file=path.join(folder,'scan-v3',name);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,bytes);}
await fs.writeFile(path.join(folder,'index.html'),'<!doctype html><title>Collision worker fixture</title>');
await fs.writeFile(path.join(folder,'leaves.ts'),`import{scanSplatLeaves}from'../../src/splat-leaves';let controller;self.onmessage=async({data})=>{if(data.cancel){controller?.abort();return;}controller=new AbortController();const points=[],progress=[];try{const stats=await scanSplatLeaves(data.url,async(x,y,z,a)=>{points.push([x,y,z,a]);if(data.yieldVisits&&points.length===1){postMessage({type:'scanning'});await new Promise(r=>setTimeout(r,100));}},{signal:controller.signal,progress:(phase,completed,total)=>progress.push({phase,completed,total})});postMessage({type:'complete',stats,points,progress});}catch(error){postMessage({type:'error',message:error.message,name:error.name,points:points.length});}};`);
const progress=async stage=>{await fs.writeFile(path.join(folder,'progress.json'),JSON.stringify({stage,time:new Date().toISOString()}));console.log(stage);};
await progress('Bundling dedicated workers');
await build({entryPoints:{leaves:path.join(folder,'leaves.ts')},outdir:folder,bundle:true,format:'esm',platform:'browser',target:'es2022',logLevel:'silent'});
const running=await startServer({root:folder}),server=running.server,url=running.url,errors=[],requests=[];
let browser;try{
 await progress('Launching browser');browser=await chromium.launch({...(process.env.SPARK_TEST_BROWSER_CHANNEL==='bundled'?{}:{channel:process.env.SPARK_TEST_BROWSER_CHANNEL||'msedge'}),timeout:30000,headless:true,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});const page=await browser.newPage();page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>requests.push(request.url()));await page.goto(url+'index.html');
 async function scan(source,{cancel=false}={}){return page.evaluate(async({workerUrl,source,cancel})=>new Promise((resolve,reject)=>{const worker=new Worker(workerUrl,{type:'module'}),timer=setTimeout(()=>{worker.terminate();reject(Error('Worker timeout'));},60000);worker.onerror=event=>{clearTimeout(timer);worker.terminate();reject(Error(event.message));};worker.onmessage=({data})=>{if(data.type==='scanning'){if(cancel)worker.postMessage({cancel:true});return;}clearTimeout(timer);worker.terminate();resolve(data);};worker.postMessage({url:source,yieldVisits:cancel});}),{workerUrl:url+'leaves.js',source,cancel});}
 await progress('Checking finest SOG leaves');const source=url+'scan/lod-meta.json',initial=requests.length,finest=await scan(source);assert.equal(finest.type,'complete');assert.deepEqual(finest.stats,{scanned:256,leaves:256});assert.equal(finest.points.length,256);
 const firstRequests=requests.slice(initial);assert.ok(!firstRequests.some(value=>/\/(1|2)_0\//.test(value)));assert.ok(!firstRequests.some(value=>/quats|scales|shN|spark|\.wasm/.test(new URL(value).pathname)),'SOG jobs never fetch irrelevant attributes or Spark WASM');
 let maximum=0;for(const point of finest.points){const distance=Math.min(...expected.map(value=>Math.hypot(...value.map((number,index)=>number-point[index]))));maximum=Math.max(maximum,distance);assert.ok(Math.abs(point[3]-250/255)<1e-6);}assert.ok(maximum<.00003);
 await progress('Checking single, partial-range and environment scans');const single=await scan(url+'scan/0_0/meta.json');assert.equal(single.type,'complete');assert.deepEqual(single.points,finest.points);
 const multiResult=await scan(url+'scan/multi.json');assert.equal(multiResult.type,'complete');assert.equal(multiResult.stats.leaves,205);assert.equal(multiResult.stats.scanned,384);
 const env=await scan(url+'scan/environment.json');assert.equal(env.type,'complete');assert.equal(env.stats.leaves,271);assert.equal(env.stats.scanned,384);
 const invalid=await scan(url+'scan/invalid-range.json');assert.equal(invalid.type,'error');assert.match(invalid.message,/range exceeds/);const short=await scan(url+'short/meta.json');assert.equal(short.type,'error');assert.match(short.message,/incompatible dimensions|too few/);
 const cancelled=await scan(source,{cancel:true});assert.equal(cancelled.type,'error');assert.equal(cancelled.name,'AbortError');assert.ok(cancelled.points<256);
 await progress('Checking SOG version 3 leaves');const version3=await scan(url+'scan-v3/lod-meta.json');assert.equal(version3.type,'complete',version3.message);assert.deepEqual(version3.stats,{scanned:256,leaves:256});
 // The finest level's positions, and its opacity byte read as (b / 204)², the opacity the source PLY gave
 for(const point of version3.points){const distance=Math.min(...v3.points.map(value=>Math.hypot(...value.map((number,index)=>number-point[index]))));assert.ok(distance<.0001,'v3 position '+distance);assert.ok(Math.abs(point[3]-v3.alpha)<.01,'v3 opacity '+point[3]);}
 await progress('Checking retained RAD decoding');const rad=await scan(url+'scan.rad');assert.equal(rad.type,'complete');assert.deepEqual(rad.stats,{scanned:257,leaves:256});assert.ok(!rad.points.some(point=>point[0]===30));
 const request={url:source,transform:{position:[5,2,-3],rotation:[0,.4,0],scale:1.5},authoring:{scope:'selected',format:'glb',volumes:[{id:'region',type:'box',operation:'add',position:[0,1.7,.12],rotation:[0,0,0],size:[2,2,2]}],options:{detail:.5,pageSize:2,surface:'blocky',smoothing:0,wallHeight:1,ignoreTransparent:true,opacityCutoff:.15}},engineUrl:url};
 console.log('PASS finest SOGS selection and retained RAD decoding.');
}catch(error){await fs.writeFile(path.join(folder,'failure.json'),JSON.stringify({error:String(error),stack:error.stack,errors,requests},null,2));throw error;}finally{await browser?.close();server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));}
