// The request limiter and retrying fetch shared by the streamed-scene loader
// and the collision download (issue #26).
import test from 'node:test';
import assert from 'node:assert/strict';
import {RequestLimiter,fetchWithRetry,isRetryable,retryDelay,HttpError,StallError,TruncatedError,MAX_IN_FLIGHT,ATTEMPTS} from '../shared/resilient-fetch.mjs';

const text=response=>response.text();
const quick={delay:()=>1};
const body=(value='ok',init)=>new Response(value,init);
/** A body that sends `first` and then nothing, until it is canceled. */
const stalling=first=>{const canceled=[];return {canceled,response:new Response(new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(first));},cancel(reason){canceled.push(reason);}}))};};

test('the defaults: six requests at once, six attempts, pauses of about 0.5, 1, 2, 4 and 8 s',()=>{
 assert.equal(MAX_IN_FLIGHT,6);assert.equal(ATTEMPTS,6);
 assert.deepEqual([1,2,3,4,5,6,9].map(n=>retryDelay(n,()=>.5)),[500,1000,2000,4000,8000,8000,8000]);
 assert.deepEqual([1,5].map(n=>[retryDelay(n,()=>0),retryDelay(n,()=>.999999)]),[[375,625],[6000,10000]]);
});

test('what is worth another attempt',()=>{
 for(const status of [408,429,500,502,503,504])assert.ok(isRetryable(new HttpError('u',status)),status);
 for(const status of [400,401,403,404,410,416])assert.ok(!isRetryable(new HttpError('u',status)),status);
 assert.ok(isRetryable(new TypeError('Failed to fetch')));
 assert.ok(isRetryable(new StallError('u',30000)));
 assert.ok(isRetryable(new TruncatedError('u',1,2)));
 assert.ok(!isRetryable(new DOMException('Aborted','AbortError')));
 assert.ok(!isRetryable(new SyntaxError('Unexpected token')));
 assert.ok(!isRetryable(new Error('SOG file exceeds the 2 GB file limit.')));
});

test('the limiter keeps to its cap, halves it once per round of failures and raises it a step at a time',async()=>{
 const limiter=new RequestLimiter({max:6,raiseAfter:3});
 const tickets=await Promise.all(Array.from({length:6},()=>limiter.acquire()));
 let seventh;const waiting=limiter.acquire().then(t=>{seventh=t;});
 await Promise.resolve();assert.equal(limiter.open,6);assert.equal(limiter.queued,1);assert.equal(seventh,undefined);
 // All six fail together: one halving, not three.
 for(const ticket of tickets){limiter.failed(ticket);limiter.release(ticket);}
 assert.equal(limiter.cap,3);assert.equal(limiter.counts.decreases,1);
 await waiting;assert.ok(seventh);
 // A failure in the new round halves again, to the floor of one.
 limiter.failed(seventh);assert.equal(limiter.cap,1);limiter.release(seventh);
 const next=await limiter.acquire();limiter.failed(next);limiter.release(next);assert.equal(limiter.cap,1);
 for(let i=0;i<3;i++)limiter.succeeded();assert.equal(limiter.cap,2);
 limiter.succeeded();limiter.succeeded();assert.equal(limiter.cap,2);limiter.succeeded();assert.equal(limiter.cap,3);
 for(let i=0;i<30;i++)limiter.succeeded();assert.equal(limiter.cap,6);
 assert.equal(limiter.peak,6);
});

test('a queued request leaves the queue when its signal aborts',async()=>{
 const limiter=new RequestLimiter({max:1}),held=await limiter.acquire(),controller=new AbortController();
 const pending=limiter.acquire(controller.signal);controller.abort();
 await assert.rejects(pending,{name:'AbortError'});
 assert.equal(limiter.queued,0);limiter.release(held);assert.equal(limiter.open,0);
});

test('a 503, a reset and a cut-off body are fetched again; the read sees only the good response',async()=>{
 const answers=[()=>body('busy',{status:503}),()=>{throw new TypeError('fetch failed');},()=>new Response(new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('par'));c.error(new TypeError('terminated'));}})),()=>body('whole')];
 const urls=[],retries=[];
 const result=await fetchWithRetry('https://x/a',text,{...quick,limiter:null,fetch:async url=>{urls.push(url);return answers[urls.length-1]();},onRetry:(error,attempt)=>retries.push(attempt)});
 assert.equal(result,'whole');assert.equal(urls.length,4);assert.deepEqual(retries,[1,2,3]);
});

test('a 404 is reported at once with the url and status',async()=>{
 let calls=0;
 await assert.rejects(fetchWithRetry('https://x/missing',text,{...quick,limiter:null,fetch:async()=>{calls++;return body('no',{status:404});}}),{name:'HttpError',status:404,message:'https://x/missing: HTTP 404'});
 assert.equal(calls,1);
});

test('after every attempt fails the last error is reported, and the cap has come down',async()=>{
 const limiter=new RequestLimiter();let calls=0;
 await assert.rejects(fetchWithRetry('https://x/b',text,{...quick,limiter,fetch:async()=>{calls++;return body('',{status:503});}}),/HTTP 503/);
 assert.equal(calls,ATTEMPTS);assert.equal(limiter.cap,1);assert.equal(limiter.open,0);
});

test('a body that stops arriving is dropped and fetched again',async()=>{
 const first=stalling('half');let calls=0;
 const result=await fetchWithRetry('https://x/c',text,{...quick,limiter:null,stallMs:60,fetch:async()=>++calls===1?first.response:body('all')});
 assert.equal(result,'all');assert.equal(calls,2);
 assert.equal(first.canceled.length,1);assert.equal(first.canceled[0].name,'StallError');
});

test('a response whose headers never come is dropped and fetched again',async()=>{
 let calls=0;
 const fetch=async(url,{signal})=>++calls===1?new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason))):body('late');
 assert.equal(await fetchWithRetry('https://x/d',text,{...quick,limiter:null,stallMs:60,fetch}),'late');assert.equal(calls,2);
});

test('a cancelled download is not retried, in flight or while waiting to retry',async()=>{
 const controller=new AbortController(),first=stalling('x');let calls=0;
 const pending=fetchWithRetry('https://x/e',text,{...quick,limiter:null,signal:controller.signal,fetch:async()=>{calls++;return first.response;}});
 await new Promise(r=>setTimeout(r,20));controller.abort();
 await assert.rejects(pending,{name:'AbortError'});assert.equal(calls,1);
 const later=new AbortController();calls=0;
 const waiting=fetchWithRetry('https://x/f',text,{delay:()=>10000,limiter:null,signal:later.signal,fetch:async()=>{calls++;return body('',{status:503});}});
 await new Promise(r=>setTimeout(r,20));later.abort();
 await assert.rejects(waiting,{name:'AbortError'});assert.equal(calls,1);
});

test('many downloads through one limiter never have more than its cap open',async()=>{
 const limiter=new RequestLimiter();let open=0,peak=0,calls=0;
 const fetch=async()=>{open++;peak=Math.max(peak,open);calls++;await new Promise(r=>setTimeout(r,5));open--;return calls%5===0?body('',{status:503}):body('y');};
 const results=await Promise.all(Array.from({length:40},(_,i)=>fetchWithRetry('https://x/'+i,text,{...quick,limiter,fetch})));
 assert.ok(results.every(r=>r==='y'));assert.ok(peak<=6,'peak '+peak);assert.ok(limiter.counts.failed>0);
});

test('the collision download retries a passing failure and keeps its own messages',async()=>{
 const {loadVoxelCollision}=await import('../shared/voxel-collision-load.mjs');
 const urls={json:'https://x/s.voxel.json',bin:'https://x/s.voxel.bin'};
 for(const [status,attempts] of [[503,ATTEMPTS],[404,1]]){
  let calls=0;
  await assert.rejects(loadVoxelCollision(urls,{retry:quick,fetch:async()=>{calls++;return body('',{status});}}),new RegExp(`Collision request failed \\(${status}\\)`));
  assert.equal(calls,attempts,String(status));
 }
 // A reset, then the description: the download goes on to the data file.
 const seen=[];
 await assert.rejects(loadVoxelCollision(urls,{retry:quick,fetch:async url=>{seen.push(url);if(seen.length===1)throw new TypeError('fetch failed');return url===urls.json?body('{}'):body('');}}),/no voxel data/);
 assert.deepEqual(seen,[urls.json,urls.json]);
});

const shortBody=(text,length)=>new Response(new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(text));c.close();}}),{headers:{'content-length':String(length)}});

test('a body that ends short of its length is fetched again, unless it is encoded',async()=>{
 let calls=0;
 assert.equal(await fetchWithRetry('https://x/g',text,{...quick,limiter:null,fetch:async()=>++calls===1?shortBody('ab',4):body('abcd',{headers:{'content-length':'4'}})}),'abcd');
 assert.equal(calls,2);
 const gzip=new Response('decoded',{headers:{'content-length':'100','content-encoding':'gzip'}});
 assert.equal(await fetchWithRetry('https://x/i',text,{...quick,limiter:null,fetch:async()=>gzip}),'decoded');
});

test('a body that ends at the same byte twice is taken as the whole body, and is no failure for the limiter',async()=>{
 const limiter=new RequestLimiter();let calls=0;const retries=[];
 assert.equal(await fetchWithRetry('https://x/j',text,{...quick,limiter,onRetry:e=>retries.push(e.name),fetch:async()=>{calls++;return shortBody('abcdef',12);}}),'abcdef');
 assert.equal(calls,2,'accepted after one retry');assert.deepEqual(retries,['TruncatedError']);
 assert.equal(limiter.cap,6);assert.equal(limiter.counts.failed,0);assert.equal(limiter.counts.succeeded,1);
});

test('a short body whose length differs between attempts stays a truncation and is retried',async()=>{
 const limiter=new RequestLimiter();let calls=0;
 const lengths=['a','abc','ab','abcdef'];
 assert.equal(await fetchWithRetry('https://x/k',text,{...quick,limiter,fetch:async()=>shortBody(lengths[calls++],6)}),'abcdef');
 assert.equal(calls,4);assert.equal(limiter.counts.failed,3,'each cut counts once the next attempt shows it');
 calls=0;
 await assert.rejects(fetchWithRetry('https://x/l',text,{...quick,limiter:null,fetch:async()=>shortBody('x'.repeat(++calls),10)}),{name:'TruncatedError'});
 assert.equal(calls,ATTEMPTS);
});
