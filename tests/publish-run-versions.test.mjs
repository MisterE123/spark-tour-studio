// Earlier versions, put back and delete earlier versions through the run controller, for any destination (issue #31):
// one answer shape, the Cloudflare destination's positional calls, and refusal while a publish runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const {createPublishRun, versionList} = require('../desktop/publish-run.cjs');
const record = require('../desktop/publish-record.cjs');

async function project(t, current, place) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'run-versions-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  await record.writePlace(root, current, place);
  return root;
}
const cloudflarePlace = {siteId: 'site-abcdefgh', name: 'harbour-tour', includeHosted: false, last: {revision: 'r1', versionId: 'v2', publishedAt: '2026-12-03T10:00:00Z', status: 'published'}};

test('the one shape: arrays, {kept, versions} and {kept:false} all become {kept, versions}', () => {
  assert.deepEqual(versionList({kept: false}), {kept: false, versions: []});
  assert.deepEqual(versionList([{id: 'c1', publishedAt: 'd', source: 'fp', newest: true, title: 'T'}]), {kept: true, versions: [{id: 'c1', publishedAt: 'd', fingerprint: 'fp', newest: true, title: 'T'}]});
  assert.deepEqual(versionList({kept: true, live: 'v1', versions: [{id: 'v2', publishedAt: 'd2', source: '', newest: true, live: false, revision: 'r'}, {id: 'v1', publishedAt: 'd1', source: 'fp', newest: false, live: true}]}),
    {kept: true, versions: [{id: 'v2', publishedAt: 'd2', fingerprint: '', newest: true, live: false}, {id: 'v1', publishedAt: 'd1', fingerprint: 'fp', newest: false, live: true}]});
  assert.deepEqual(versionList(undefined), {kept: true, versions: []});
});

test('Cloudflare: versions, rollback and deleteVersions take the same object arguments as every destination (issue #31)', async t => {
  const root = await project(t, 'cloudflare', cloudflarePlace);
  const seen = [];
  const cloudflare = {
    async versions({place}) { seen.push(['versions', place.name]); return {kept: true, live: 'v2', versions: [{id: 'v2', publishedAt: 'd2', source: 'fp', newest: true, live: true}, {id: 'v1', publishedAt: 'd1', source: 'fp', newest: false, live: false}]}; },
    async rollback({place, id, tour}) { seen.push(['rollback', tour.root === root && place.name, id]); return {state: 'earlier-published', live: id}; },
    async deleteVersions({place, root: r, running}) { seen.push(['delete', r === root && place.name, running]); return {kept: 'v2', deleted: ['v1']}; },
  };
  const run = createPublishRun({methods: new Map([['cloudflare', cloudflare]])});
  const listed = await run.listPublishedVersions({destination: 'cloudflare', root});
  assert.deepEqual(listed.versions.map(v => [v.id, v.newest, v.live]), [['v2', true, true], ['v1', false, false]]);
  assert.deepEqual(await run.putBack('v1', {destination: 'cloudflare', root}), {state: 'earlier-published', live: 'v1'});
  assert.deepEqual(await run.deleteEarlierVersions({destination: 'cloudflare', root}), {state: 'done', kept: 'v2', deleted: ['v1']});
  assert.deepEqual(seen, [['versions', 'harbour-tour'], ['rollback', 'harbour-tour', 'v1'], ['delete', 'harbour-tour', false]]);
});

test('the contract destinations get {place, id, tour}; errors and missing support come back as problems', async t => {
  // An OS-native folder path: on Windows the record keeps it with back-slashes and a drive letter.
  const folder = path.join(os.tmpdir(), 'run-versions-site');
  const root = await project(t, 'local', {siteId: 'site-abcdefgh', folder, includeHosted: false, last: {status: 'exported'}});
  const local = {
    async versions({place}) { return [{id: 'a'.repeat(40), publishedAt: 'd', source: 'fp', newest: true, folder: place.folder}]; },
    async rollback({place, id, tour}) { if (id === 'bad') throw Object.assign(Error('Choose a saved version.'), {publishCode: 'service-says'}); return {state: 'earlier-published', folder: place.folder, root: tour.root}; },
  };
  const run = createPublishRun({methods: new Map([['local', local], ['github', {}]])});
  assert.equal((await run.listPublishedVersions({destination: 'local', root})).versions[0].fingerprint, 'fp');
  assert.deepEqual(await run.putBack('a'.repeat(40), {destination: 'local', root}), {state: 'earlier-published', folder, root});
  const bad = await run.putBack('bad', {destination: 'local', root});
  assert.equal(bad.state, 'failed');
  assert.equal(bad.problems[0].code, 'service-says');
  assert.deepEqual(await run.listPublishedVersions({destination: 'github', root}), {kept: false, versions: []});
  assert.equal((await run.deleteEarlierVersions({destination: 'local', root})).state, 'failed', 'a destination without delete says so');
  assert.equal((await run.putBack('x', {destination: 'github', root})).state, 'failed');
});

test('put back and delete wait while a publish runs', async t => {
  const root = await project(t, 'cloudflare', cloudflarePlace);
  let called = 0;
  const cloudflare = {async rollback() { called++; return {state: 'in-sync'}; }, async deleteVersions() { called++; return {}; }};
  const run = createPublishRun({methods: new Map([['cloudflare', cloudflare]])});
  const put = await run.putBack('v1', {destination: 'cloudflare', root, running: true});
  const del = await run.deleteEarlierVersions({destination: 'cloudflare', root, running: true});
  assert.equal(put.state, 'failed');
  assert.equal(del.state, 'failed');
  assert.match(put.problems[0].technical ?? put.problems[0].values?.message ?? JSON.stringify(put.problems[0]), /Wait until publishing has finished/);
  assert.equal(called, 0);
});

test('GitHub (github-history.cjs shape): versions and put back go through the same calls and the same answer', async t => {
  const {versionsFrom} = await import('../src/editor-publish-map.ts');
  const root = await project(t, 'github', {siteId: 'site-abcdefgh', repository: 'tour-author/harbour', includeHosted: false, last: {status: 'published'}});
  const seen = [];
  const commit = n => String(n).repeat(40);
  const github = {
    async versions({place}) {
      seen.push(['versions', place.repository]);
      return [
        {id: commit(2), publishedAt: '2026-12-03T10:00:00Z', source: 'fp-2', newest: true, title: 'Harbour tour'},
        {id: commit(1), publishedAt: '2026-12-02T10:00:00Z', source: 'fp-1', newest: false, title: 'Harbour tour'},
      ];
    },
    async rollback({place, id, tour, progress}) {
      seen.push(['rollback', place.repository, id, tour.root === root, typeof progress]);
      return {state: 'earlier-published', commit: commit(3), folder: path.join(os.tmpdir(), 'site'), unchanged: false, warning: 'The web page may take a minute.'};
    },
  };
  const run = createPublishRun({methods: new Map([['github', github]])});
  const listed = await run.listPublishedVersions({destination: 'github', root});
  assert.deepEqual(listed, {kept: true, versions: [
    {id: commit(2), publishedAt: '2026-12-03T10:00:00Z', fingerprint: 'fp-2', newest: true, title: 'Harbour tour'},
    {id: commit(1), publishedAt: '2026-12-02T10:00:00Z', fingerprint: 'fp-1', newest: false, title: 'Harbour tour'},
  ]});
  const put = await run.putBack(commit(1), {destination: 'github', root});
  assert.deepEqual(put, {state: 'earlier-published', commit: commit(3), folder: path.join(os.tmpdir(), 'site'), unchanged: false, warning: 'The web page may take a minute.'});
  assert.deepEqual(seen, [['versions', 'tour-author/harbour'], ['rollback', 'tour-author/harbour', commit(1), true, 'undefined']]);
  // GitHub marks a version made from hand edits with source 'outside-studio': it arrives as that kind, not as a fingerprint.
  const edited = createPublishRun({methods: new Map([['github', {versions: async () => [{id: commit(4), publishedAt: 'd', source: 'outside-studio', newest: true, title: 'Changes made outside Studio'}]}]])});
  const editedList = await edited.listPublishedVersions({destination: 'github', root});
  assert.deepEqual(editedList.versions[0], {id: commit(4), publishedAt: 'd', fingerprint: '', source: {kind: 'outside-studio'}, newest: true, title: 'Changes made outside Studio'});
  assert.deepEqual(versionsFrom(editedList)[0].source, {kind: 'outside-studio'});
  // A repository with no versions kept answers {kept:false} as every destination does.
  const none = createPublishRun({methods: new Map([['github', {versions: async () => ({kept: false})}]])});
  assert.deepEqual(await none.listPublishedVersions({destination: 'github', root}), {kept: false, versions: []});
  // GitHub has no "delete earlier versions": it says so instead of failing silently.
  assert.equal((await run.deleteEarlierVersions({destination: 'github', root})).state, 'failed');
  // The editor adapter turns the one answer into the panel's list for all three destinations alike.
  assert.deepEqual(versionsFrom(listed).map(v => [v.id, v.newest, v.source.kind]), [[commit(2), true, 'studio'], [commit(1), false, 'studio']]);
  assert.deepEqual(versionsFrom({kept: false, versions: []}), {kept: false});
});
