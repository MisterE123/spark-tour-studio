import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';

const root=new URL('../src/rendering/radix/',import.meta.url);
test('the pinned and locally patched Radix modules and upstream MIT notice match their recorded bytes',async()=>{
 const provenance=JSON.parse(await fs.readFile(new URL('vendor/PROVENANCE.json',root),'utf8'));
 assert.equal(provenance.name,'@sparkjsdev/radix');assert.equal(provenance.version,'0.0.1');assert.equal(provenance.license,'MIT');
 for(const [file,expected]of [['radix.module.js',provenance.patchedModuleSha256],['radix-core.module.js',provenance.coreModuleSha256],['THIRD_PARTY_NOTICES.txt',provenance.thirdPartyNoticesSha256],['LICENSE','a43f71c4260b96d6ae73e29285fb8896cbe5c7e85996f7b5aa7cbb2a6dceaea2']])assert.equal(createHash('sha256').update(await fs.readFile(new URL('vendor/'+file,root))).digest('hex'),expected,file+' differs from its recorded bytes');
 const notice=(await fs.readFile(new URL('vendor/LICENSE',root),'utf8')).replaceAll('\r','').trim(),third=(await fs.readFile(new URL('../THIRD_PARTY.md',import.meta.url),'utf8')).replaceAll('\r','');
 assert.ok(third.includes(notice),'full upstream permission notice accompanies the distinct adapter attribution');
 assert.match(third,/adapted \*\*SOGS \/ streamed LoD adapter\*\*/);assert.match(third,/PlayCanvas splat-transform/);
 assert.ok(third.includes(provenance.packageCommit)&&third.includes('Radix-THIRD-PARTY-NOTICES.txt'),'the notice names the pinned source revision and the bundled third-party notices');
 // The distribution is a source build of an unpublished commit; the last npm release stays on record.
 assert.match(provenance.packageCommit,/^[0-9a-f]{40}$/);assert.ok(provenance.build.includes('build-lib.mjs'));
 assert.equal(provenance.published.version,'0.0.1');assert.match(provenance.published.tarballSha256,/^[0-9a-f]{64}$/);assert.notEqual(provenance.published.commit,provenance.packageCommit);
});

test('every adapted SOGS example identifies its upstream owner, license and exact source revision',async()=>{
 const provenance=JSON.parse(await fs.readFile(new URL('vendor/PROVENANCE.json',root),'utf8'));
 const shipped=(await fs.readFile(new URL('../licenses/PlayCanvas-engine-LICENSE.txt',import.meta.url),'utf8')).replaceAll('\r','');
 assert.ok((await fs.readFile(new URL('../scripts/licenses.mjs',import.meta.url),'utf8')).includes("'dist/licenses/PlayCanvas-engine-LICENSE.txt'"));
 for(const file of Object.keys(provenance.originalExampleSha256)){
  const source=(await fs.readFile(new URL('sog/'+file,root),'utf8')).replaceAll('\r','');
  assert.ok(source.includes('SPDX-License-Identifier: MIT'),file);assert.ok(source.includes('WORLD LABS TECHNOLOGIES, INC.'),file);
  assert.ok(source.includes(provenance.exampleCommit+'/examples/sogs/'+file),file);assert.ok(source.includes('Local changes:'),file);
  // Upstream marks these five as derived from the PlayCanvas engine.
  const derived=['gpuDecode.ts','lod.ts','lodStream.ts','sh.ts','sog.ts'].includes(file);
  assert.equal(source.includes('Copyright (c) 2011-2026 PlayCanvas Ltd.'),derived,file);
  // Built bundles drop comments, so the same notice ships as a license file.
  if(derived)assert.equal((source.match(/\/\*!\n([\s\S]*?)\n \*\/\n/)?.[1]??'').split('\n').map(line=>line.replace(/^ \* ?/,'')).join('\n')+'\n',shipped,file);
 }
});
