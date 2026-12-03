import test from 'node:test';
import assert from 'node:assert/strict';
import {zipSync} from 'fflate';
import {checkHostedScene,parseHostedSceneAddress} from '../shared/hosted-scene.mjs';
import {sogLodFixture} from './sog-fixtures.mjs';

const {files}=sogLodFixture();
const archive=zipSync(Object.fromEntries(Object.entries(files).filter(([name])=>name.startsWith('0_0/')).map(([name,bytes])=>[name.slice(4),bytes])));
const site='https://cdn.example.test/hall/';
// A fake network: `cors` lists what a CORS request may read, `open` what
// answers at all (a no-cors request), `status` overrides the answer.
const network=({cors={},open=new Set(),status={}}={})=>async(href,init)=>{
 const name=href.startsWith(site)?decodeURIComponent(href.slice(site.length)):href;
 if(init.mode==='no-cors'){if(open.has(name)||name in cors)return new Response(null,{status:200});throw new TypeError('Failed to fetch');}
 if(!(name in cors))throw new TypeError('Failed to fetch');
 return new Response(cors[name],{status:status[name]||200});
};
const served=Object.fromEntries(Object.entries(files).map(([name,bytes])=>[name,bytes]));

test('the address must parse, be HTTPS (or this computer) and name a format the viewer renders',()=>{
 assert.equal(parseHostedSceneAddress('').step,'address');
 assert.equal(parseHostedSceneAddress('cdn.example.test/hall.sog').step,'address');
 assert.equal(parseHostedSceneAddress('http://cdn.example.test/hall.sog').step,'https');
 assert.match(parseHostedSceneAddress('http://cdn.example.test/hall.sog').message,/https:\/\//);
 assert.equal(parseHostedSceneAddress('ftp://cdn.example.test/hall.sog').step,'https');
 assert.equal(parseHostedSceneAddress('https://me:pw@cdn.example.test/hall.sog').step,'address');
 assert.equal(parseHostedSceneAddress('https://cdn.example.test/hall.rad').step,'format');
 assert.match(parseHostedSceneAddress('https://cdn.example.test/hall.rad').message,/RAD/);
 assert.equal(parseHostedSceneAddress('https://cdn.example.test/hall.ply').step,'format');
 assert.deepEqual(parseHostedSceneAddress('  https://cdn.example.test/hall/lod-meta.json '),{ok:true,url:'https://cdn.example.test/hall/lod-meta.json',format:'sog-lod'});
 for(const host of ['localhost','127.0.0.1','[::1]'])assert.equal(parseHostedSceneAddress(`http://${host}:8123/a.sog`).ok,true,host);
});

test('a streamed scene passes when its index and first chunk can be read',async()=>{
 const result=await checkHostedScene(site+'lod-meta.json',{fetch:network({cors:served})});
 assert.deepEqual(result,{ok:true,url:site+'lod-meta.json',format:'sog-lod'});
});

test('a .sog passes when it is a zip archive, and a loopback address carries a note',async()=>{
 assert.equal((await checkHostedScene(site+'hall.sog',{fetch:network({cors:{'hall.sog':archive}})})).ok,true);
 const local=await checkHostedScene('http://127.0.0.1:9/hall.sog',{fetch:async()=>new Response(archive)});
 assert.equal(local.ok,true);assert.match(local.note,/this computer only/);
});

test('each failure says which check failed',async()=>{
 const fail=async(address,net)=>checkHostedScene(address,{fetch:network(net)});
 let r=await fail(site+'hall.sog',{});
 assert.equal(r.step,'answer');assert.match(r.message,/does not answer/);
 r=await fail(site+'hall.sog',{open:new Set(['hall.sog'])});
 assert.equal(r.step,'cors');assert.match(r.message,/CORS|Access-Control-Allow-Origin/);
 r=await fail(site+'hall.sog',{cors:{'hall.sog':'gone'},status:{'hall.sog':404}});
 assert.equal(r.step,'answer');assert.match(r.message,/404.*no file at that address/);
 r=await fail(site+'hall.sog',{cors:{'hall.sog':'<html>not a scene</html>'}});
 assert.equal(r.step,'format');assert.match(r.message,/not a \.sog archive/);
 r=await fail(site+'lod-meta.json',{cors:{'lod-meta.json':'<html>'}});
 assert.equal(r.step,'format');assert.match(r.message,/not JSON/);
 r=await fail(site+'lod-meta.json',{cors:{'lod-meta.json':'{"hello":1}'}});
 assert.equal(r.step,'format');assert.match(r.message,/not a scene the viewer can show/);
 const {[JSON.parse(new TextDecoder().decode(files['lod-meta.json'])).filenames[0]]:_first,...missing}=served;
 r=await fail(site+'lod-meta.json',{cors:missing});
 assert.equal(r.step,'answer');assert.match(r.message,/index loads, but/);
 r=await fail(site+'lod-meta.json',{cors:missing,open:new Set(Object.keys(served))});
 assert.equal(r.step,'cors');assert.match(r.message,/index loads, but/);
});

test('a server that never answers times out with a plain message',async()=>{
 const hang=(href,init)=>new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(new DOMException('aborted','AbortError'))));
 const r=await checkHostedScene(site+'hall.sog',{fetch:hang,timeoutMs:30});
 assert.equal(r.step,'answer');assert.match(r.message,/did not answer within/);
});