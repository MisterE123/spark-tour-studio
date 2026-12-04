// Your tours on Cloudflare and storage (README 5.6, K49, K51, K53, K54; plan CF10 with CF6): the list says what each
// tour keeps in storage and what only its earlier versions use; Delete earlier versions and Delete completely remove
// that tour's files in storage and its bucket through storage.cjs, under the same ownership rules: the marker proved
// before each batch, only objects Studio's index records, never a bucket or object Studio did not create. Stand-in only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { zipSync } from 'fflate';
import { startStandIn, guardForeignWrites } from './stand-in/cloudflare.mjs';
import { makeTour, fakeConnection } from './cloudflare-tour-fixture.mjs';
import { sogLodFixture } from './sog-fixtures.mjs';

const require = createRequire(import.meta.url);
const { MARKER_KEY, INDEX_KEY } = require('../desktop/cloudflare/storage.cjs');
const { createClient } = require('../desktop/cloudflare/api.cjs');
const { createS3, keysFromToken } = require('../desktop/cloudflare/s3.cjs');
const { cloudflareMethod } = require('../desktop/publish-methods/cloudflare.cjs');
const { createPublishRun } = require('../desktop/publish-run.cjs');
const { createHasher } = require('../desktop/cloudflare/hash-cache.cjs');
const { createInventory } = require('../desktop/cloudflare/inventory.cjs');

const standIn = await startStandIn({ minPartSize: 16 * 1024 });
guardForeignWrites(standIn, test);
test.after(() => standIn.close());

function sogArchive(bytes, seed) {
  const files = Object.fromEntries(Object.entries(sogLodFixture().files).filter(([n]) => n.startsWith('0_0/')).map(([n, d]) => [n.slice(4), d]));
  const pad = new Uint8Array(bytes);
  pad.fill(seed % 256);
  return Buffer.from(zipSync({ ...files, 'padding.bin': [pad, { level: 0 }] }));
}

async function account() {
  const acct = standIn.addAccount({ subdomain: `is${crypto.randomBytes(3).toString('hex')}` });
  const tok = standIn.addToken({ accounts: [acct.id] });
  const connection = fakeConnection({ token: tok.value, tokenId: tok.id, accountId: acct.id, accountName: 'A', network: standIn.network });
  const api = createClient({ token: tok.value, network: standIn.network });
  const s3 = createS3({ accountId: acct.id, ...keysFromToken(tok.value, tok.id), network: standIn.network, sleep: async () => {} });
  test.after(() => { api.close(); s3.close(); });
  // A tour from its own project; `big` large files (over the test limit) go to storage.
  const tour = async (name, { big = 1 } = {}) => {
    const t = await makeTour({ chunks: 3 });
    t.project.title = name;
    const { newScene } = await import('../shared/project.mjs');
    for (let i = 0; i < big; i += 1) {
      await fs.mkdir(path.join(t.root, `big ${i}`), { recursive: true });
      await fs.writeFile(path.join(t.root, `big ${i}`, 'scan.sog'), sogArchive(150_000 + i * 1000, i + 1));
      t.project.scenes.push(newScene(`big${i}`, `Big ${i}`, `big ${i}/scan.sog`));
    }
    const method = cloudflareMethod({
      userData: t.userData,
      cloudflare: { connection, cache: path.join(t.userData, 'site-staging'), dist: t.dist, sleep: async () => {}, apiSleep: async () => {}, verifyTimeoutMs: 50, verifyEveryMs: 1, hasher: createHasher({ threads: 0 }), bigFileBytes: 100_000, partBytes: 16 * 1024 },
    });
    const run = createPublishRun({ methods: new Map([['cloudflare', method]]) });
    const publish = async () => {
      const result = await run.now({ root: t.root, project: t.project, hosting: t.hosting, sources: {} }, { destination: 'cloudflare', setup: { name } });
      assert.equal(result.state, 'in-sync', JSON.stringify(result.problems));
    };
    const replaceBig = async (seed) => fs.writeFile(path.join(t.root, 'big 0', 'scan.sog'), sogArchive(160_000, seed));
    return { t, publish, replaceBig };
  };
  const bucket = (name) => acct.buckets.get(name);
  const sizeOf = (name, keys) => keys.reduce((total, key) => total + bucket(name).objects.get(key).body.length, 0);
  const bigKeys = (name) => [...bucket(name).objects.keys()].filter((k) => k.startsWith('big/')).sort();
  const foreignBucket = async (name, objects) => {
    await api.request('POST', `/accounts/${acct.id}/r2/buckets`, { body: { name } });
    for (const [key, body] of Object.entries(objects)) await s3.put(name, key, Buffer.from(body));
  };
  return { acct, tok, api, s3, tour, bucket, sizeOf, bigKeys, foreignBucket, inventory: createInventory({ connection }) };
}

test('the list says what each tour keeps in storage, what only its earlier versions use, and the account total', async () => {
  const a = await account();
  const harbour = await a.tour('harbour-tour', { big: 2 });
  await harbour.publish();
  const first = a.bigKeys('harbour-tour-files');
  assert.equal(first.length, 2);
  let listed = await a.inventory.list();
  let tour = listed.tours.find((t) => t.name === 'harbour-tour');
  assert.equal(tour.storageBytes, a.sizeOf('harbour-tour-files', first));
  assert.equal(tour.earlierStorageBytes, 0, 'one version: nothing only earlier versions use');
  // A second version with one large file changed: the old file is used only by the earlier version.
  await harbour.replaceBig(9);
  await harbour.publish();
  const now = a.bigKeys('harbour-tour-files');
  const liveKeys = JSON.parse(a.bucket('harbour-tour-files').objects.get(INDEX_KEY).body).versions[0].keys;
  const old = first.filter((k) => !liveKeys.includes(k));
  assert.equal(old.length, 1);
  assert.equal(now.length, 3, 'the earlier version\'s file is still kept');
  listed = await a.inventory.list();
  tour = listed.tours.find((t) => t.name === 'harbour-tour');
  assert.equal(tour.storageBytes, a.sizeOf('harbour-tour-files', now));
  assert.equal(tour.earlierStorageBytes, a.sizeOf('harbour-tour-files', old));
  // A tour with no large files has no storage figures; the account figure is Cloudflare's.
  const plain = await a.tour('plain-tour', { big: 0 });
  await plain.publish();
  listed = await a.inventory.list();
  // No bucket of its own, storage readable: it keeps nothing there (known: K53 says so, never leaves it out).
  assert.equal(listed.tours.find((t) => t.name === 'plain-tour').storageBytes, 0);
  assert.equal(listed.tours.find((t) => t.name === 'plain-tour').earlierStorageBytes, 0);
  const everything = [...a.acct.buckets.values()].reduce((total, b) => total + [...b.objects.values()].reduce((t, o) => t + o.body.length, 0), 0);
  assert.equal(listed.storage.bytes, everything);
});

test('a bucket under the tour\'s name that Studio did not make is not counted and not touched', async () => {
  const a = await account();
  await a.foreignBucket('quay-tour-files', { 'big/0123456789abcdef0123456789abcdef/theirs.sog': 'theirs', 'notes.txt': 'keep me' });
  const quay = await a.tour('quay-tour', { big: 0 });
  await quay.publish();
  const listed = await a.inventory.list();
  assert.equal(listed.tours.find((t) => t.name === 'quay-tour').storageBytes, 0, 'a foreign bucket is not this tour\'s storage');
  const before = standIn.requests.length;
  assert.deepEqual(await a.inventory.act('quay-tour', 'delete', { confirmName: 'quay-tour' }), { done: true, how: 'delete' });
  assert.ok(a.bucket('quay-tour-files'), 'the foreign bucket stays');
  assert.deepEqual([...a.bucket('quay-tour-files').objects.keys()].sort(), ['big/0123456789abcdef0123456789abcdef/theirs.sog', 'notes.txt']);
  const writes = standIn.requests.slice(before).filter((r) => r.method !== 'GET' && r.method !== 'HEAD' && /quay-tour-files/.test(r.host + r.path));
  assert.deepEqual(writes, [], 'no write reached the foreign bucket');
});

test('Delete earlier versions removes the files only they used; foreign objects in the bucket and a foreign bucket survive', async () => {
  const a = await account();
  const harbour = await a.tour('harbour-tour', { big: 1 });
  await harbour.publish();
  const first = a.bigKeys('harbour-tour-files');
  await harbour.replaceBig(7);
  await harbour.publish();
  const live = JSON.parse(a.bucket('harbour-tour-files').objects.get(INDEX_KEY).body).versions[0].keys;
  const onlyEarlier = first.filter((k) => !live.includes(k));
  // Something else put files into the tour's bucket, one of them shaped like Studio's own; and another bucket exists.
  const theirs = 'big/fedcba9876543210fedcba9876543210/theirs.sog';
  await a.s3.put('harbour-tour-files', theirs, Buffer.from('not studio'));
  await a.s3.put('harbour-tour-files', 'notes/readme.txt', Buffer.from('not studio'));
  await a.foreignBucket('elsewhere-files', { [theirs]: 'other', 'a.txt': 'other' });
  const freed = (await a.inventory.list()).tours.find((t) => t.name === 'harbour-tour').earlierStorageBytes;
  const result = await a.inventory.act('harbour-tour', 'delete-versions');
  assert.equal(result.done, true);
  assert.equal(result.storage.bytes, freed, 'what the list said would be freed was freed');
  assert.equal(result.storage.deleted, onlyEarlier.length);
  const left = [...a.bucket('harbour-tour-files').objects.keys()].sort();
  for (const key of onlyEarlier) assert.ok(!left.includes(key), 'the earlier version\'s file is gone');
  for (const key of [...live, theirs, 'notes/readme.txt', MARKER_KEY, INDEX_KEY]) assert.ok(left.includes(key), key + ' stays');
  assert.deepEqual([...a.bucket('elsewhere-files').objects.keys()].sort(), ['a.txt', theirs]);
  assert.equal(standIn.accounts.get(a.acct.id).scripts.get('harbour-tour').versions.length, 1);
});

test('Delete completely removes the Worker, Studio\'s files and the bucket; with foreign objects in it the bucket and they stay', async () => {
  const a = await account();
  const clean = await a.tour('clean-tour', { big: 1 });
  await clean.publish();
  const withOthers = await a.tour('mixed-tour', { big: 2 });
  await withOthers.publish();
  const mixedStudio = a.bigKeys('mixed-tour-files');
  const theirs = 'big/00112233445566778899aabbccddeeff/theirs.sog';
  await a.s3.put('mixed-tour-files', theirs, Buffer.from('not studio'));
  await a.foreignBucket('bystander-files', { 'x.bin': 'x' });

  const gone = await a.inventory.act('clean-tour', 'delete', { confirmName: 'clean-tour' });
  assert.equal(gone.done, true);
  assert.equal(gone.storage.bucketDeleted, true);
  assert.ok(!a.acct.buckets.has('clean-tour-files'), 'the bucket is deleted');
  assert.ok(!standIn.accounts.get(a.acct.id).scripts.has('clean-tour'), 'the Worker is deleted');

  const kept = await a.inventory.act('mixed-tour', 'delete', { confirmName: 'mixed-tour' });
  assert.equal(kept.storage.bucketDeleted, false);
  assert.equal(kept.storage.kept, 'other-files');
  assert.equal(kept.storage.deleted, mixedStudio.length);
  assert.deepEqual([...a.bucket('mixed-tour-files').objects.keys()].sort(), [MARKER_KEY, INDEX_KEY, theirs].sort(), 'only what Studio did not record stays, with the marker');
  assert.equal(JSON.parse(a.bucket('mixed-tour-files').objects.get(INDEX_KEY).body).deleting.length, 0);
  assert.deepEqual([...a.bucket('bystander-files').objects.keys()], ['x.bin']);
  // The confirmation name is still checked first.
  assert.deepEqual(await a.inventory.act('harbour', 'delete', { confirmName: 'nope' }), { done: false, reason: 'confirm' });
});

test('a bucket whose marker names another tour is not touched when its tour is deleted', async () => {
  const a = await account();
  const many = await a.tour('many-tour', { big: 1 });
  await many.publish();
  // The marker is replaced by another tour's after the Worker is deleted: storage refuses to go on.
  const original = standIn.accounts.get(a.acct.id).scripts.get('many-tour');
  assert.ok(original);
  const marker = a.bucket('many-tour-files').objects.get(MARKER_KEY);
  const before = a.bigKeys('many-tour-files');
  marker.body = Buffer.from(JSON.stringify({ format: 'spark-tour-storage', version: 1, siteId: 'someone-else-0000', worker: 'many-tour' }));
  const result = await a.inventory.act('many-tour', 'delete', { confirmName: 'many-tour' });
  assert.equal(result.done, true, 'the Worker, which carries Studio\'s marks, is deleted');
  assert.equal(result.storage, undefined, 'the bucket is not this tour\'s any more: nothing in it is touched');
  assert.deepEqual(a.bigKeys('many-tour-files'), before);
});
