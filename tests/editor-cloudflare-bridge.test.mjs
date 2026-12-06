import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// The publish panel only offers an action when the bridge it is given has the call. The editor builds that bridge
// call by call, so a call added to the panel and to the app but not forwarded here is silently never offered:
// 1.28.0-test.2 shipped without "Use your own address…" for exactly this reason.
test('the editor forwards every Cloudflare call the publish panel can use, and the app exposes each one',()=>{
 const model=readFileSync(new URL('../src/publish-model.ts',import.meta.url),'utf8');
 const editor=readFileSync(new URL('../src/editor-publishing.tsx',import.meta.url),'utf8');
 const preload=readFileSync(new URL('../desktop/preload.cjs',import.meta.url),'utf8');
 const start=model.indexOf('export interface CloudflareBridge'),end=model.indexOf('\n}',start);
 assert.ok(start>=0&&end>start);
 const names=[...model.slice(start,end).matchAll(/^\s+([a-zA-Z]+)\??\(/gm)].map(match=>match[1]);
 assert.ok(names.length>=20,'the Cloudflare calls were read from the model');
 for(const name of names){
  assert.match(editor,new RegExp('\\b'+name+'\\s*:'),name+' is forwarded by the editor');
  assert.match(preload,new RegExp('\\b'+name+'\\s*:'),name+' is exposed by the app');
 }
});
