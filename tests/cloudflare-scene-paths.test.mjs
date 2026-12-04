// Plan CF11: scene paths that never change, and the headers that let browsers keep scene files.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { startStandIn, guardForeignWrites } from './stand-in/cloudflare.mjs';
import { makeTour, fakeConnection } from './cloudflare-tour-fixture.mjs';
import { splatReference, collisionReference } from '../shared/project.mjs';
import { voxelBinReference } from '../shared/voxel-collision-files.mjs';

const require = createRequire(import.meta.url);
const { createPublishRun } = require('../desktop/publish-run.cjs');
const { cloudflareMethod } = require('../desktop/publish-methods/cloudflare.cjs');
const { createHasher } = require('../desktop/cloudflare/hash-cache.cjs');
const { createClient } = require('../desktop/cloudflare/api.cjs');
const { headersText } = require('../desktop/cloudflare/workers-host.cjs');
const { stablePaths, IMMUTABLE } = require('../desktop/cloudflare/scene-paths.cjs');

const standIn = await startStandIn();
guardForeignWrites(standIn, test);
test.after(() => standIn.close());

async function setup({ fileLimit, tour = {} } = {}) {
  const t = await makeTour({ chunks: 5, ...tour });
  const acct = standIn.addAccount({ subdomain: `sub${Math.random().toString(36).slice(2, 8)}` });
  const tok = standIn.addToken({ accounts: [acct.id] });
  const method = cloudflareMethod({
    userData: t.userData,
    cloudflare: {
      connection: fakeConnection({ token: tok.value, accountId: acct.id, accountName: 'A', network: standIn.network }),
      cache: path.join(t.userData, 'site-staging'), dist: t.dist, sleep: async () => {}, apiSleep: async () => {},
      verifyTimeoutMs: 50, verifyEveryMs: 1, hasher: createHasher({ threads: 0 }), fileLimit,
    },
  });
  const run = createPublishRun({ methods: new Map([['cloudflare', method]]) });
  const base = `https://${standIn.tourHost(acct.id, 'harbour-tour')}/`;
  const verifier = createClient({ token: tok.value, network: standIn.network, verifyOrigins: [base] });
  test.after(() => verifier.close());
  const get = (ref) => verifier.fetchAddress(new URL(ref, base).href);
  const publish = async () => {
    const result = await run.now({ root: t.root, project: t.project, hosting: t.hosting, sources: {} }, { destination: 'cloudflare', setup: { name: 'harbour-tour' } });
    assert.equal(result.state, 'in-sync', JSON.stringify(result.problems));
    const tourJson = JSON.parse((await get('config/tour.json')).body.toString());
    const hosting = JSON.parse((await get('config/hosting.json')).body.toString());
    return { result, tourJson, hosting };
  };
  return { t, acct, publish, get, base };
}

// Resolves the scene and its collider exactly as the viewer does, and fetches every file they need.
async function loadScene(s, tourJson, hosting) {
  const scene = tourJson.scenes[0];
  const sceneRef = splatReference(hosting.sceneUrls?.[scene.id] || scene.source, hosting, !!hosting.sceneUrls?.[scene.id]);
  const rad = await s.get(sceneRef);
  assert.equal(rad.status, 200, sceneRef);
  assert.deepEqual(rad.body, await fs.readFile(path.join(s.t.root, 'scene one/scene.rad')));
  const size = rad.body.readUInt32LE(4);
  const meta = JSON.parse(rad.body.toString('utf8', 8, 8 + size));
  for (const chunk of meta.chunks) {
    const url = new URL(chunk.filename, new URL(sceneRef, s.base)).href;
    const answer = await s.get(url);
    assert.equal(answer.status, 200, url);
    if (sceneRef.startsWith('_s/')) assert.equal(answer.headers['cache-control'], 'public, max-age=31536000, immutable');
  }
  const colliderRef = collisionReference(scene.collider, hosting);
  assert.equal((await s.get(colliderRef)).status, 200, colliderRef);
  assert.equal((await s.get(voxelBinReference(new URL(colliderRef, s.base).href))).status, 200);
  return { sceneRef, colliderRef };
}

test('scene and collision folders are published under _s/<fingerprint>/ and load through the published configuration; browsers may keep them', async () => {
  const s = await setup();
  const { tourJson, hosting } = await s.publish();
  const { sceneRef, colliderRef } = await loadScene(s, tourJson, hosting);
  assert.match(sceneRef, /^_s\/[0-9a-f]{16}\/scene%20one\/scene\.rad$/);
  assert.match(colliderRef, /^_s\/[0-9a-f]{16}\/collision\/tiny\.voxel\.json$/);
  assert.equal((await s.get('config/tour.json')).headers['cache-control'], 'public, max-age=0, must-revalidate');
  assert.equal((await s.get('index.html')).headers['cache-control'], 'public, max-age=0, must-revalidate');
  // The project itself is unchanged: only the published copy points elsewhere.
  assert.equal(s.t.project.scenes[0].source, 'scene one/scene.rad');
  assert.deepEqual(s.t.hosting.sceneUrls, {});
});

test('an unchanged scene keeps its path; a changed one gets a new path and the previous one stays for visitors mid-visit', async () => {
  const s = await setup();
  const first = await s.publish();
  const firstScene = first.hosting.sceneUrls.scene;
  s.t.project.scenes[0].viewpoints[0].name = 'Front door';
  const second = await s.publish();
  assert.equal(second.hosting.sceneUrls.scene, firstScene, 'path stability');
  assert.equal(second.tourJson.scenes[0].collider, first.tourJson.scenes[0].collider);
  // A scene file changes.
  await fs.writeFile(path.join(s.t.root, 'scene one/chunks/c0002.radc'), 'new chunk bytes');
  const uploads = standIn.uploads.length;
  const third = await s.publish();
  const thirdScene = third.hosting.sceneUrls.scene;
  assert.notEqual(thirdScene, firstScene);
  assert.equal(third.tourJson.scenes[0].collider, first.tourJson.scenes[0].collider, 'the collision folder did not change');
  await loadScene(s, third.tourJson, third.hosting);
  const old = await s.get(firstScene);
  assert.equal(old.status, 200, 'the previous scene path still answers');
  assert.equal((await s.get(firstScene.replace('scene.rad', 'chunks/c0002.radc'))).body.length, 32, 'with its old bytes');
  const sent = standIn.uploads.slice(uploads).flatMap((u) => u.hashes);
  assert.equal(sent.length, 3, 'the changed chunk, tour configuration and version file; the moved scene costs no upload');
  // Publishing again with nothing changed: same list, nothing sent, no version.
  const versions = standIn.accounts.get(s.acct.id).scripts.get('harbour-tour').versions.length;
  const fourth = await s.publish();
  assert.equal(fourth.result.unchanged, true);
  assert.equal(standIn.accounts.get(s.acct.id).scripts.get('harbour-tour').versions.length, versions);
  assert.equal((await s.get(firstScene)).status, 200);
});

test('near the file limit the previous version\'s scene files are dropped first', async () => {
  const probe = await setup();
  const { result } = await probe.publish();
  void result;
  const count = JSON.parse((await probe.get('config/site-publication.json')).body.toString()).files.length;
  const s = await setup({ fileLimit: count + 2 }); // room for the tour, not for the 7 files of an old scene
  const first = await s.publish();
  await fs.writeFile(path.join(s.t.root, 'scene one/chunks/c0002.radc'), 'new chunk bytes');
  const second = await s.publish();
  assert.notEqual(second.hosting.sceneUrls.scene, first.hosting.sceneUrls.scene);
  await loadScene(s, second.tourJson, second.hosting);
  assert.equal((await s.get(first.hosting.sceneUrls.scene)).status, 404, 'the old scene was left out');
});

test('a folder that holds anything else the tour refers to keeps its paths', async () => {
  const s = await setup();
  // A scene picture is opened before publishing (issue #44), so it starts as a WebP does.
  await fs.writeFile(path.join(s.t.root, 'scene one', 'thumb.webp'), Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(64)]));
  s.t.project.scenes[0].thumbnail = 'scene%20one/thumb.webp';
  const { tourJson, hosting } = await s.publish();
  assert.equal(hosting.sceneUrls.scene, undefined, 'the scene folder was not moved');
  assert.match(tourJson.scenes[0].collider, /^_s\//, 'the collision folder was');
  await loadScene(s, tourJson, hosting);
  assert.equal((await s.get('scene%20one/thumb.webp')).status, 200);
});

test('the headers text and the trimming order, as pure functions', () => {
  assert.equal(headersText(IMMUTABLE), [
    '/_s/*', '  Cache-Control: public, max-age=31536000, immutable',
    '/assets/*', '  Cache-Control: public, max-age=31536000, immutable',
    '/*', '  X-Content-Type-Options: nosniff', '',
  ].join('\n'));
  const h = (n) => n.toString(16).padStart(32, '0');
  const entries = [
    { path: 'config/tour.json', hash: h(1), size: 1, generated: true },
    { path: 'a/a.rad', hash: h(2), size: 1 }, { path: 'a/c1.radc', hash: h(3), size: 1 },
  ];
  const project = { scenes: [{ id: 's', source: 'a/a.rad', collider: '' }] };
  const one = stablePaths({ entries, project, hosting: {}, references: ['a/a.rad'], fileLimit: 100 });
  const previous = {
    own: { '_s/0000000000000001/a/a.rad': { hash: h(9), size: 1 }, '_s/0000000000000001/a/c1.radc': { hash: h(8), size: 1 }, '_s/0000000000000002/b/b.rad': { hash: h(7), size: 1 } },
    carried: {},
  };
  const roomy = stablePaths({ entries, project, hosting: {}, references: ['a/a.rad'], previous, fileLimit: 100 });
  assert.deepEqual(roomy.carried.map((e) => e.path).sort(), Object.keys(previous.own).sort());
  // Room for one more file only: whole old folders are dropped, never part of one, never the tour's own files.
  const tight = stablePaths({ entries, project, hosting: {}, references: ['a/a.rad'], previous, fileLimit: 4 });
  assert.deepEqual(tight.carried.map((e) => e.path), ['_s/0000000000000002/b/b.rad']);
  assert.equal(tight.entries.filter((e) => !e.carried).length, 3);
  const none = stablePaths({ entries, project, hosting: {}, references: ['a/a.rad'], previous, fileLimit: 3 });
  assert.deepEqual(none.carried, []);
  assert.deepEqual(none.entries.map((e) => e.path), one.entries.map((e) => e.path));
});
