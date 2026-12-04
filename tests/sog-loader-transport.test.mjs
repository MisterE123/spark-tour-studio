import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';
import {build} from 'esbuild';
import {zipSync} from 'fflate';
import {MAX_SOG_FILE_BYTES} from '../shared/sog-metadata.mjs';
import {sogLodFixture} from './sog-fixtures.mjs';

const {outputFiles:[runtime]}=await build({entryPoints:[fileURLToPath(new URL('../src/rendering/radix/sog/sog.ts',import.meta.url))],bundle:true,write:false,format:'esm',platform:'node'});
const {fetchBytes,openSogInput}=await import('data:text/javascript;base64,'+Buffer.from(runtime.contents).toString('base64'));
const url='https://fixture.invalid/model.sog';
const standalone=()=>Object.fromEntries(Object.entries(sogLodFixture().files).filter(([name])=>name.startsWith('0_0/')).map(([name,data])=>[name.slice(4),data]));
const readResponse=(parts,headers={})=>new Response(new ReadableStream({start(controller){for(const part of parts)controller.enqueue(Uint8Array.from(part));controller.close();}}),{headers});

test('SOG fetch preserves bytes with a known, absent, mismatched or zero body length',async t=>{
 const expected=Uint8Array.of(1,2,3,4,5,6),parts=[[1,2],[3,4],[5,6]];
 const fetcher=t.mock.method(globalThis,'fetch',async()=>readResponse(parts,{'content-length':'6'}));
 const progress=[];
 assert.deepEqual(await fetchBytes(url,(value,stage)=>progress.push([value,stage])),expected);
 assert.deepEqual(progress,[[1/3,'downloading'],[2/3,'downloading'],[1,'downloading']]);
 for(const length of [undefined,'3','4','5','0']){
  fetcher.mock.mockImplementation(async()=>readResponse(parts,length===undefined?{}:{'content-length':length}));
  assert.deepEqual(await fetchBytes(url),expected,length);
 }
 // A length above the body is a cut-off where every header is visible (retried:
 // tests/resilient-fetch.test.mjs). Cross-origin, Content-Encoding is hidden and
 // the length may count encoded bytes: the body delivered is taken as it is.
 for(const length of ['7','12','4096']){
  fetcher.mock.mockImplementation(async()=>Object.defineProperty(readResponse(parts,{'content-length':length}),'type',{value:'cors'}));
  assert.deepEqual(await fetchBytes(url),expected,length);
 }
 fetcher.mock.mockImplementation(async()=>readResponse([],{'content-length':'0'}));
 assert.deepEqual(await fetchBytes(url),new Uint8Array());
});

test('SOG fetch handles actual gzip and chunked responses and rejects truncation',async t=>{
 const payload=Buffer.alloc(8192,42),encoded=gzipSync(payload);
 const server=http.createServer((req,res)=>{
  if(req.url==='/gzip.sog'){res.writeHead(200,{'Content-Encoding':'gzip','Content-Length':encoded.length});res.end(encoded);return;}
  if(req.url==='/chunked.sog'){res.write(payload.subarray(0,4096));res.end(payload.subarray(4096));return;}
  res.writeHead(200,{'Content-Length':payload.length+12,Connection:'close'});res.end(payload);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});
 const base=`http://127.0.0.1:${server.address().port}/`;
 for(const path of ['gzip.sog','chunked.sog'])assert.deepEqual(Buffer.from(await fetchBytes(base+path)),payload);
 await assert.rejects(fetchBytes(base+'truncated.sog'),/terminated|other side closed|fetch failed/);
});

test('SOG fetch cancels unread oversize bodies and a pending read on abort',async t=>{
 const canceled=[];
 const body=()=>new ReadableStream({cancel(reason){canceled.push(reason);}});
 const fetcher=t.mock.method(globalThis,'fetch',async()=>new Response(body(),{headers:{'content-length':String(MAX_SOG_FILE_BYTES+1)}}));
 await assert.rejects(fetchBytes(url),/2 GB file limit/);
 assert.equal(canceled.length,1);
 const controller=new AbortController();
 fetcher.mock.mockImplementation(async()=>new Response(body()));
 const pending=fetchBytes(url,undefined,'downloading',controller.signal);
 await new Promise(resolve=>setImmediate(resolve));
 controller.abort();
 await assert.rejects(pending,{name:'AbortError'});
 assert.equal(canceled.length,2);
 assert.equal(canceled[1].name,'AbortError');
});

test('required archive mode rejects plain SOG or LoD metadata before loading companion assets',async t=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'location');
 Object.defineProperty(globalThis,'location',{value:{href:'https://fixture.invalid/tour/'},configurable:true});
 t.after(()=>{if(previous)Object.defineProperty(globalThis,'location',previous);else delete globalThis.location;});
 const plain=standalone()['meta.json'],lod=sogLodFixture().files['lod-meta.json'];
 const fetcher=t.mock.method(globalThis,'fetch',async()=>new Response(plain));
 await assert.rejects(openSogInput(url,{requireArchive:true}),/single \.sog archive/);
 assert.equal(fetcher.mock.callCount(),1);
 assert.equal((await openSogInput(url)).kind,'sog');
 fetcher.mock.mockImplementation(async()=>new Response(lod));
 await assert.rejects(openSogInput(url,{requireArchive:true}),/single \.sog archive/);
 assert.equal((await openSogInput(url)).kind,'lod');
 assert.equal(fetcher.mock.callCount(),4);
 assert.deepEqual(fetcher.mock.calls.map(call=>call.arguments[0]),[url,url,url,url]);
 fetcher.mock.mockImplementation(async()=>new Response(zipSync(standalone())));
 assert.equal((await openSogInput(url,{requireArchive:true})).kind,'sog');
});

function centralEntry(archive,name){
 const view=new DataView(archive.buffer,archive.byteOffset,archive.byteLength),end=archive.length-22;
 let offset=view.getUint32(end+16,true);
 while(offset<end&&view.getUint32(offset,true)===0x02014b50){
  const size=view.getUint16(offset+28,true);
  if(new TextDecoder().decode(archive.subarray(offset+46,offset+46+size))===name)return {view,offset};
  offset+=46+size+view.getUint16(offset+30,true)+view.getUint16(offset+32,true);
 }
 throw Error(`Missing test ZIP entry ${name}`);
}

test('stored and deflated SOG entries retain bytes and obey their ZIP bounds',async()=>{
 const fixture=standalone(),stored='means_l.webp',deflated='means_u.webp';
 const archive=zipSync({...fixture,[stored]:[fixture[stored],{level:0}],[deflated]:[fixture[deflated],{level:6}]});
 const {source}=await openSogInput(archive,{requireArchive:true});
 const storedBytes=await source.getFile(stored),deflatedBytes=await source.getFile(deflated);
 assert.deepEqual(storedBytes,fixture[stored]);
 assert.equal(storedBytes.buffer,archive.buffer);
 assert.deepEqual(deflatedBytes,fixture[deflated]);
 for(const [name,field,size,pattern] of [
  [stored,24,fixture[stored].length-1,/incomplete stored entry/],
  [deflated,20,archive.length,/incomplete entry/],
  [deflated,24,fixture[deflated].length-1,/exceeds the allowed bound/],
  [deflated,24,fixture[deflated].length+1,/incomplete deflated entry/],
  [deflated,24,MAX_SOG_FILE_BYTES+1,/exceeds the allowed bound/],
 ]){
  const changed=archive.slice(),{view,offset}=centralEntry(changed,name);
  view.setUint32(offset+field,size,true);
  const {source}=await openSogInput(changed);
  await assert.rejects(source.getFile(name),pattern);
 }
});

test('archive entry reads respect owner cancellation and cancellation of one channel',async()=>{
 const fixture=standalone(),name='means_l.webp',large=new Uint8Array(16*1024*1024);
 const archive=zipSync({...fixture,[name]:[large,{level:6}]});
 for(const cancelOwner of [false,true]){
  const owner=new AbortController(),channel=new AbortController();
  const {source}=await openSogInput(archive,{signal:owner.signal});
  const pending=source.getFile(name,channel.signal);
  (cancelOwner?owner:channel).abort();
  await assert.rejects(pending,{name:'AbortError'});
  if(!cancelOwner)assert.deepEqual(await source.getFile('quats.webp'),fixture['quats.webp']);
 }
 const canceled=AbortSignal.abort();
 await assert.rejects(openSogInput(archive,{signal:canceled}),{name:'AbortError'});
});

test('browser File archives and loose dropped files retain their original channels',async()=>{
 const fixture=standalone(),archive=new File([zipSync(fixture)],'object.sog');
 for(const input of [archive,[archive],Object.entries(fixture).map(([name,bytes])=>new File([bytes],name))]){
  const {source}=await openSogInput(input,{requireArchive:input.length===1||input===archive});
  assert.deepEqual(await source.getFile('quats.webp'),fixture['quats.webp']);
 }
 const cancel=AbortSignal.abort();
 await assert.rejects(openSogInput(archive,{signal:cancel}),{name:'AbortError'});
});
