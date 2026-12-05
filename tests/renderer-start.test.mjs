// The renderer start's time limits (src/rendering/radix/renderer-start.ts): every awaited browser call settles.
import test from 'node:test';
import assert from 'node:assert/strict';
import {within,StartTimeout,immersiveVRSupported,webgpuAdapterAvailable} from '../src/rendering/radix/renderer-start.ts';

const never=()=>new Promise(()=>{});

test('within passes a prompt answer through and turns no answer into a StartTimeout', async()=>{
 assert.equal(await within(Promise.resolve(3),50,'step'),3);
 await assert.rejects(within(Promise.reject(new Error('boom')),50,'step'),/boom/);
 await assert.rejects(within(never(),20,'The WebGPU adapter request'),error=>error instanceof StartTimeout&&/did not answer/.test(error.message));
});

test('a result that arrives after the limit is handed over for disposal', async()=>{
 let resolveLate,late;const work=new Promise(r=>{resolveLate=r;});
 await assert.rejects(within(work,10,'step',value=>{late=value;}),StartTimeout);
 resolveLate('renderer');await work;await new Promise(r=>setTimeout(r,0));
 assert.equal(late,'renderer');
});

test('no adapter, a failed request or no answer all mean no WebGPU, and the adapter is asked for once', async()=>{
 let calls=0;const gpu=answer=>({requestAdapter:()=>{calls++;return answer();}});
 assert.equal(await webgpuAdapterAvailable(undefined,true),false);
 assert.equal(await webgpuAdapterAvailable(gpu(()=>Promise.resolve(null)),true),false);
 assert.equal(await webgpuAdapterAvailable(gpu(()=>Promise.reject(new Error('lost'))),true),false);
 assert.equal(await webgpuAdapterAvailable(gpu(()=>{throw new Error('sync');}),true),false);
 assert.equal(await webgpuAdapterAvailable(gpu(never),true,20),false);
 assert.equal(await webgpuAdapterAvailable(gpu(()=>Promise.resolve({})),true),true);
 assert.equal(calls,5);
});

test('an XR capability query that fails or never answers means no immersive VR', async()=>{
 assert.equal(await immersiveVRSupported(undefined),false);
 assert.equal(await immersiveVRSupported({isSessionSupported:never},20),false);
 assert.equal(await immersiveVRSupported({isSessionSupported:()=>Promise.reject(new Error('denied'))}),false);
 assert.equal(await immersiveVRSupported({isSessionSupported:()=>Promise.resolve(true)}),true);
});

test('the start notes only record: steps with their page time, newest last, at most 64', async()=>{
 const {noteStart}=await import('../src/rendering/radix/renderer-start.ts');
 delete globalThis.__viewerStart;
 noteStart('viewer start');noteStart('XR query answered','true');
 assert.deepEqual(globalThis.__viewerStart.map(({step,detail})=>[step,detail]),[['viewer start',undefined],['XR query answered','true']]);
 assert.ok(globalThis.__viewerStart.every(note=>Number.isInteger(note.ms)));
 for(let i=0;i<100;i++)noteStart('step '+i);
 assert.equal(globalThis.__viewerStart.length,64);assert.equal(globalThis.__viewerStart.at(-1).step,'step 99');
 delete globalThis.__viewerStart;
});

test('the whole viewer start has a limit longer than its steps together', async()=>{
 const {START_LIMITS}=await import('../src/rendering/radix/renderer-start.ts');
 assert.ok(START_LIMITS.viewer>START_LIMITS.xrQuery+START_LIMITS.adapter+START_LIMITS.webgpuRenderer);
});
