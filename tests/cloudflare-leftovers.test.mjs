// What an unfinished first publish left in Cloudflare (the owner's first real attempt left an empty bucket, then a
// publish under another name succeeded). Studio removes a leftover only when the project's record names it,
// Cloudflare dates it after the record's note, and it is empty (bucket) or Studio's for this site with nothing
// else deployed (Worker). Everything else is left, with its name, for the dashboard. Never from the name alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { startStandIn, guardForeignWrites } from './stand-in/cloudflare.mjs';
import { makeTour, fakeConnection } from './cloudflare-tour-fixture.mjs';

const require = createRequire(import.meta.url);
const { createPublishRun } = require('../desktop/publish-run.cjs');
const { cloudflareMethod } = require('../desktop/publish-methods/cloudflare.cjs');
const { createHasher } = require('../desktop/cloudflare/hash-cache.cjs');
const record = require('../desktop/publish-record.cjs');
const { status: publishStatus } = require('../desktop/publish-status.cjs');
const { TAG } = require('../desktop/cloudflare/workers-host.cjs');

const standIn = await startStandIn({ minPartSize: 16 * 1024 });
guardForeignWrites(standIn, test);
test.after(() => standIn.close());

const SITE = 'site0123456789ab';
const iso = (ms) => new Date(ms).toISOString();

async function setup({ chunks = 3, accountName = 'Ada Example (ada@example.com)' } = {}) {
  const t = await makeTour({ chunks });
  const acct = standIn.addAccount({ subdomain: `lo${Math.random().toString(36).slice(2, 8)}`, name: accountName });
  const tok = standIn.addToken({ accounts: [acct.id] });
  const method = cloudflareMethod({
    userData: t.userData,
    cloudflare: {
      connection: fakeConnection({ token: tok.value, tokenId: tok.id, accountId: acct.id, accountName, network: standIn.network }),
      cache: path.join(t.userData, 'site-staging'), dist: t.dist, sleep: async () => {}, apiSleep: async () => {},
      verifyTimeoutMs: 50, verifyEveryMs: 1, hasher: createHasher({ threads: 0 }), storageReadyMs: 0,
      bigFileBytes: 100_000, partBytes: 16 * 1024,
    },
  });
  const run = createPublishRun({ methods: new Map([['cloudflare', method]]) });
  const publish = (name) => run.now({ root: t.root, project: t.project, hosting: t.hosting, sources: {} }, { destination: 'cloudflare', setup: { name } });
  // Notes in the record as an unfinished attempt would leave them (what recordIntent writes).
  const note = async (entries, place = {}) => record.writePlace(t.root, 'cloudflare', { siteId: SITE, includeHosted: false, ...place, unfinished: entries }, { current: false });
  const bucket = (name, { createdOn = Date.now(), objects = {} } = {}) => {
    const b = { name, createdOn, objects: new Map(Object.entries(objects).map(([k, v]) => [k, { body: Buffer.from(v), contentType: 'application/octet-stream', etag: crypto.randomUUID(), lastModified: createdOn }])), uploads: new Map() };
    acct.buckets.set(name, b);
    return b;
  };
  return { t, acct, tok, method, publish, note, bucket };
}

const entry = (name, at, extra = {}) => ({ siteId: SITE, name, at: iso(at), ...extra });
const states = (items) => Object.fromEntries(items.map((i) => [`${i.kind}:${i.name}`, i.reason ? `${i.state}/${i.reason}` : i.state]));

test("the owner's case: a first attempt that left an empty bucket, then a publish under another name; Studio offers and removes it", async () => {
  const s = await setup();
  await fs.writeFile(path.join(s.t.root, 'cover #1.webp'), crypto.randomBytes(150_000));
  // Storage refuses every write into the new bucket: the first attempt fails after making it, leaving it empty.
  standIn.switches.answer(403, { method: 'PUT', host: /r2\.cloudflarestorage\.com$/, path: /studio\/marker\.json$/ }, 50, '<Error><Code>AccessDenied</Code><Message>Access Denied</Message></Error>');
  const first = await s.publish('first-try');
  standIn.switches.clear();
  assert.equal(first.state, 'failed', JSON.stringify(first));
  assert.ok(s.acct.buckets.has('first-try-files'), 'the first attempt made its bucket');
  assert.equal(s.acct.buckets.get('first-try-files').objects.size, 0);
  // The author tries again under another name; that publish finishes.
  const second = await s.publish('harbour-tour');
  assert.equal(second.state, 'in-sync', JSON.stringify(second.problems));
  const place = (await record.readRecord(s.t.root)).places.cloudflare;
  assert.equal(place.name, 'harbour-tour');
  assert.deepEqual(place.unfinished.map((u) => [u.name, u.bucket]), [['first-try', 'first-try-files']], 'the note survives the name change');
  // Your tours / status: the leftover is listed from the record alone.
  const shown = await publishStatus({ projectRoot: s.t.root, project: s.t.project, hosting: s.t.hosting, destination: 'cloudflare', localStatus: (o) => s.method.localStatus(o) });
  assert.deepEqual(shown.unfinished, [{ name: 'first-try', bucket: 'first-try-files' }], JSON.stringify(shown));
  // Checked against Cloudflare: the bucket is removable; there is no Worker of that name.
  const found = await s.method.leftovers(s.t.root);
  assert.deepEqual(states(found.items), { 'worker:first-try': 'gone', 'bucket:first-try-files': 'removable' });
  // Not the published tour, not its bucket.
  assert.ok(!found.items.some((i) => i.name === 'harbour-tour' || i.name === 'harbour-tour-files'));
  const removed = await s.method.removeLeftovers(s.t.root);
  assert.deepEqual(states(removed.items), { 'worker:first-try': 'gone', 'bucket:first-try-files': 'removed' });
  assert.ok(!s.acct.buckets.has('first-try-files'));
  assert.ok(s.acct.buckets.has('harbour-tour-files') && s.acct.scripts.has('harbour-tour'), 'the tour is untouched');
  assert.equal((await record.readRecord(s.t.root)).places.cloudflare.unfinished, undefined, 'the note is done with');
  assert.deepEqual((await s.method.leftovers(s.t.root)).items, []);
});

test('a bucket Cloudflare dates before the note is kept and named', async () => {
  const s = await setup();
  const at = Date.now();
  s.bucket('old-tour-files', { createdOn: at - 3 * 3600_000 });
  await s.note([entry('old-tour', at, { bucket: 'old-tour-files', bucketAt: iso(at) })]);
  const found = await s.method.removeLeftovers(s.t.root);
  assert.equal(states(found.items)['bucket:old-tour-files'], 'kept/older');
  assert.ok(s.acct.buckets.has('old-tour-files'));
  assert.equal((await record.readRecord(s.t.root)).places.cloudflare.unfinished.length, 1, 'still noted until removed, gone or dismissed');
});

test('a bucket holding files is kept; one with another site\'s marker is kept; one with this attempt\'s marker only is removed', async () => {
  const s = await setup();
  const at = Date.now();
  s.bucket('full-files', { createdOn: at + 1000, objects: { 'big/a.bin': 'x' } });
  s.bucket('foreign-files', { createdOn: at + 1000, objects: { 'studio/marker.json': JSON.stringify({ format: 'spark-tour-storage', version: 1, siteId: 'someoneelse01', worker: 'foreign' }) } });
  s.bucket('marked-files', { createdOn: at + 1000, objects: { 'studio/marker.json': JSON.stringify({ format: 'spark-tour-storage', version: 1, siteId: SITE, worker: 'marked' }) } });
  await s.note([
    entry('full', at, { bucket: 'full-files', bucketAt: iso(at) }),
    entry('foreign', at, { bucket: 'foreign-files', bucketAt: iso(at) }),
    entry('marked', at, { bucket: 'marked-files', bucketAt: iso(at) }),
  ]);
  const result = states((await s.method.removeLeftovers(s.t.root)).items);
  assert.equal(result['bucket:full-files'], 'kept/holds-files');
  assert.equal(result['bucket:foreign-files'], 'kept/not-ours');
  assert.equal(result['bucket:marked-files'], 'removed');
  assert.ok(s.acct.buckets.has('full-files') && s.acct.buckets.has('foreign-files') && !s.acct.buckets.has('marked-files'));
  const left = (await record.readRecord(s.t.root)).places.cloudflare.unfinished.map((u) => u.name).sort();
  assert.deepEqual(left, ['foreign', 'full']);
});

test("a Worker of this attempt is removed; one with another version, another site's tag, or no Studio tag is kept", async () => {
  const s = await setup();
  const at = Date.now() - 60_000;
  const studioVersion = (w) => { w.versions[0].annotations = { 'workers/message': `3dgs-studio site=${SITE} revision=r1` }; return w; };
  studioVersion(standIn.addWorker(s.acct.id, 'ours', { tags: [TAG, `site-${SITE}`] }));
  const mixed = studioVersion(standIn.addWorker(s.acct.id, 'mixed', { tags: [TAG, `site-${SITE}`] }));
  mixed.versions.push({ ...mixed.versions[0], id: crypto.randomUUID(), number: 2, annotations: {} });
  studioVersion(standIn.addWorker(s.acct.id, 'theirs', { tags: [TAG, 'site-someoneelse01'] }));
  standIn.addWorker(s.acct.id, 'plain');
  await s.note(['ours', 'mixed', 'theirs', 'plain', 'never-made'].map((n) => entry(n, at)));
  const checked = states((await s.method.leftovers(s.t.root)).items);
  assert.deepEqual(checked, { 'worker:ours': 'removable', 'worker:mixed': 'kept/other-versions', 'worker:theirs': 'kept/not-ours', 'worker:plain': 'kept/not-ours', 'worker:never-made': 'gone' });
  const removed = states((await s.method.removeLeftovers(s.t.root)).items);
  assert.equal(removed['worker:ours'], 'removed');
  assert.ok(!s.acct.scripts.has('ours'));
  for (const n of ['mixed', 'theirs', 'plain']) assert.ok(s.acct.scripts.has(n), n + ' is left');
  assert.deepEqual((await record.readRecord(s.t.root)).places.cloudflare.unfinished.map((u) => u.name).sort(), ['mixed', 'plain', 'theirs']);
});

test('a Worker made before the note is kept even with the right tags', async () => {
  const s = await setup();
  const w = standIn.addWorker(s.acct.id, 'earlier', { tags: [TAG, `site-${SITE}`] });
  w.versions[0].annotations = { 'workers/message': `3dgs-studio site=${SITE} revision=r1` };
  await s.note([entry('earlier', Date.now() + 3600_000)]);
  assert.equal(states((await s.method.removeLeftovers(s.t.root)).items)['worker:earlier'], 'kept/older');
  assert.ok(s.acct.scripts.has('earlier'));
});

test('a name with no note is never touched, even one that looks like a leftover', async () => {
  const s = await setup();
  s.bucket('looks-like-files', { createdOn: Date.now() });
  await s.note([]);
  assert.deepEqual((await s.method.leftovers(s.t.root)).items, []);
  await s.method.removeLeftovers(s.t.root);
  assert.ok(s.acct.buckets.has('looks-like-files'));
});

test('a note made under another Cloudflare account is not checked with this one', async () => {
  const s = await setup();
  s.bucket('elsewhere-files', { createdOn: Date.now() + 1000 });
  await s.note([entry('elsewhere', Date.now(), { accountId: 'abcdef0123456789abcdef0123456789', bucket: 'elsewhere-files', bucketAt: iso(Date.now()) })]);
  assert.deepEqual((await s.method.removeLeftovers(s.t.root)).items, []);
  assert.ok(s.acct.buckets.has('elsewhere-files'));
});

test('dismissing a leftover forgets the note and touches nothing in Cloudflare', async () => {
  const s = await setup();
  s.bucket('kept-files', { createdOn: Date.now() + 1000, objects: { 'x.bin': 'x' } });
  await s.note([entry('kept', Date.now(), { bucket: 'kept-files', bucketAt: iso(Date.now()) }), entry('other', Date.now())]);
  assert.deepEqual(await s.method.dismissLeftover(s.t.root, 'kept-files'), { dismissed: 1 });
  assert.deepEqual((await record.readRecord(s.t.root)).places.cloudflare.unfinished.map((u) => u.name), ['other']);
  assert.ok(s.acct.buckets.has('kept-files'));
});

test('privacy: the record holds no account name and nothing that looks like an e-mail address; an old record loses the name on the next write', async () => {
  const s = await setup({ accountName: "Ada Example's Account (ada@example.com)" });
  // An old record that still carries the account name.
  await record.writeRecord(s.t.root, { version: 2, current: '', places: { cloudflare: { siteId: SITE, name: 'harbour-tour', accountName: "Ada Example's Account (ada@example.com)" } } });
  const result = await s.publish('harbour-tour');
  assert.equal(result.state, 'in-sync', JSON.stringify(result.problems));
  const files = (await fs.readdir(s.t.root)).filter((f) => f.startsWith('.spark-tour'));
  const email = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
  for (const f of files) {
    const text = await fs.readFile(path.join(s.t.root, f), 'utf8');
    assert.ok(!text.includes('Ada Example'), `${f} holds no account name`);
    assert.ok(!email.test(text), `${f} holds nothing like an e-mail address`);
    assert.ok(!/accountName/.test(text), f);
  }
  // What went to Cloudflare: the Worker's tags and every version's annotations; the site files sent.
  const w = s.acct.scripts.get('harbour-tour');
  const sent = JSON.stringify({ tags: w.tags, versions: w.versions.map((v) => ({ annotations: v.annotations, bindings: v.bindings })) });
  assert.ok(!sent.includes('Ada') && !email.test(sent), sent);
  for (const [, body] of s.acct.assetStores.get('harbour-tour') || []) {
    const text = body.body.toString('latin1');
    assert.ok(!text.includes('Ada Example') && !text.includes('ada@example.com'));
  }
  // The account is still shown, from the live connection.
  const local = await s.method.localStatus({ place: (await record.readRecord(s.t.root)).places.cloudflare });
  assert.equal(local.accountName, "Ada Example's Account (ada@example.com)");
});
