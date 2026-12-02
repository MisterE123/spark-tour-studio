// The voxel collision modules are third-party code in part. Their notices,
// their source revisions and what was changed have to stay on record.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';

const root=new URL('../',import.meta.url),read=async file=>(await fs.readFile(new URL(file,root),'utf8')).replaceAll('\r','');
const provenance=JSON.parse(await read('shared/voxel/PROVENANCE.json'));
/** Upstream's LICENSE file as it was fetched: the shipped notice without its two heading lines. */
const upstreamNotice=text=>text.slice(text.indexOf('\n\n')+2);

test('each upstream source has its full MIT notice, shipped with every build and named in THIRD_PARTY.md',async()=>{
 const third=await read('THIRD_PARTY.md'),build=await read('scripts/licenses.mjs');
 assert.deepEqual(provenance.sources.map(source=>source.name),['@playcanvas/supersplat-viewer','@playcanvas/splat-transform']);
 for(const source of provenance.sources){
  const notice=await read('licenses/'+source.notice);
  assert.ok(notice.startsWith(`${source.title}, ${source.repository}\n\n`),source.notice+' names the project');
  assert.equal(createHash('sha256').update(upstreamNotice(notice)).digest('hex'),source.licenseSha256,source.notice+' is upstream\'s LICENSE file, byte for byte');
  for(const phrase of [source.copyright,'Permission is hereby granted, free of charge','THE SOFTWARE IS PROVIDED "AS IS"'])assert.ok(notice.includes(phrase),`${source.notice}: ${phrase}`);
  assert.match(source.commit,/^[0-9a-f]{40}$/);assert.equal(source.license,'MIT');
  for(const item of [source.version,source.commit,'licenses/'+source.notice,source.repository])assert.ok(third.includes(item),`THIRD_PARTY.md names ${item}`);
 }
 // the build copies whatever the record lists, and the record itself
 assert.ok(build.includes("'shared/voxel/PROVENANCE.json'")&&build.includes("'licenses/'+source.notice,'dist/licenses/'+source.notice"),'scripts/licenses.mjs ships the notices');
 assert.ok(third.includes('shared/voxel/PROVENANCE.json'));
});

test('every voxel module says where it came from, and the record covers every module',async()=>{
 const modules=(await fs.readdir(new URL('shared/voxel/',root))).filter(name=>name.endsWith('.mjs')).sort();
 const recorded=[...provenance.sources.flatMap(source=>Object.keys(source.files)),...Object.keys(provenance.original)].sort();
 assert.deepEqual(recorded,modules,'PROVENANCE.json accounts for each module once');
 for(const source of provenance.sources)for(const [file,entry]of Object.entries(source.files)){
  const text=await read('shared/voxel/'+file);
  assert.ok(text.startsWith('// SPDX-License-Identifier: MIT\n// Copyright (c) 2011-2026 PlayCanvas Ltd.\n'),file+' opens with the licence and copyright');
  for(const from of entry.from){assert.ok(text.includes(`${source.repository}/blob/${source.commit}/${from}`),`${file} links ${from} at the pinned commit`);assert.match(source.originalSha256[from],/^[0-9a-f]{64}$/,from+' has its hash on record');}
  assert.ok(text.includes('v'+source.version),file+' names the version');assert.ok(text.includes('Local changes:'),file+' lists its local changes');assert.ok(entry.localChanges.length>0);
  assert.ok(text.includes('licenses/'+source.notice)||text.includes('Permission is hereby granted'),file+' carries the notice or says where it is');
 }
 // the straight port carries the whole notice in the file, as the shipped notice has it
 const port=await read('shared/voxel/collision.mjs'),block=port.match(/\/\*!\n([\s\S]*?)\n \*\/\n/)?.[1]??'';
 assert.equal(block.split('\n').map(line=>line.replace(/^ \* ?/,'')).join('\n')+'\n',await read('licenses/SuperSplat-Viewer-LICENSE.txt'));
 // code written here claims no upstream copyright
 for(const file of Object.keys(provenance.original))assert.ok(!(await read('shared/voxel/'+file)).includes('PlayCanvas Ltd.'),file);
});

test('the voxel modules depend on nothing but each other',async()=>{
 for(const name of (await fs.readdir(new URL('shared/voxel/',root))).filter(file=>file.endsWith('.mjs'))){
  const text=await read('shared/voxel/'+name),imports=[...text.matchAll(/^\s*import\s[^;]*?from\s+['"]([^'"]+)['"]/gm)].map(match=>match[1]);
  for(const specifier of imports)assert.match(specifier,/^\.\/[a-z-]+\.mjs$/,`${name} imports ${specifier}`);
  assert.ok(!/\b(document|window|navigator|THREE|requestAnimationFrame)\b/.test(text.replace(/\/\/.*|\/\*[\s\S]*?\*\//g,'')),name+' uses no browser or renderer globals');
 }
});
