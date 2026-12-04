// Plan CF6 (storage for files over 25 MiB) and CF8's storage parts. Against the stand-in only: the
// R2 bucket API, the S3 interface with Signature Version 4 checked on every request, multipart
// uploads, and the tour address running the uploaded Worker module with its bucket binding.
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
import { handle, parseRange } from '../desktop/cloudflare/big-file-worker.js';

const require = createRequire(import.meta.url);
const storageModule = require('../desktop/cloudflare/storage.cjs');
const { createStorage, planCleanup, bucketName, objectKey, publicReference, workerModule, MARKER_KEY, INDEX_KEY } = storageModule;
const { createClient } = require('../desktop/cloudflare/api.cjs');
const { createS3, keysFromToken } = require('../desktop/cloudflare/s3.cjs');
const { cloudflareMethod, pointAtStorage } = require('../desktop/publish-methods/cloudflare.cjs');
const { createPublishRun } = require('../desktop/publish-run.cjs');
const { createHasher } = require('../desktop/cloudflare/hash-cache.cjs');
const { createConnection } = require('../desktop/cloudflare/connect.cjs');
const { createCredentialStore } = require('../desktop/cloudflare/credentials.cjs');
const { dashboardLink } = require('../desktop/cloudflare/links.cjs');
const record = require('../desktop/publish-record.cjs');
const publishStatus = require('../desktop/publish-status.cjs');

const PART = 16 * 1024;
const standIn = await startStandIn({ minPartSize: PART });
guardForeignWrites(standIn, test);
test.after(() => standIn.close());

const DAY = 24 * 60 * 60 * 1000;
const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const R2 = /\.r2\.cloudflarestorage\.com$/;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const fakeToken = () => 'cfat_' + [...crypto.randomBytes(48)].map((b) => ALPHABET[b % ALPHABET.length]).join('');

// A valid single-file .sog archive, padded to `bytes` with a stored entry (different `seed`, different bytes).
function sogArchive(bytes = 200_000, seed = 0) {
  const files = Object.fromEntries(Object.entries(sogLodFixture().files).filter(([n]) => n.startsWith('0_0/')).map(([n, d]) => [n.slice(4), d]));
  const pad = new Uint8Array(bytes);
  pad.fill(seed % 256);
  return Buffer.from(zipSync({ ...files, 'padding.bin': [pad, { level: 0 }] }));
}

// ---------------------------------------------------------------------------
// The Worker module, under a minimal fetch-handler harness (an R2 binding over a Map).

function fakeBucket(objects) {
  const reads = [];
  const view = (key, o) => ({ key, size: o.body.length, etag: o.etag, httpEtag: `"${o.etag}"`, httpMetadata: { contentType: o.contentType } });
  return {
    reads,
    async head(key) {
      reads.push(['head', key]);
      const o = objects.get(key);
      return o ? view(key, o) : null;
    },
    async get(key, { range } = {}) {
      reads.push(['get', key, range]);
      const o = objects.get(key);
      if (!o) return null;
      const start = range?.offset ?? 0;
      const end = range?.length !== undefined ? start + range.length : o.body.length;
      if (start > o.body.length || end > o.body.length) throw new Error('range not satisfiable');
      return { ...view(key, o), body: new Blob([o.body.subarray(start, end)]).stream() };
    },
  };
}

const H = 'ab'.repeat(16);
const BODY = Buffer.from('0123456789');
function harness() {
  const objects = new Map([[`big/${H}/scan.sog`, { body: BODY, etag: 'e1', contentType: 'application/octet-stream' }], ['studio/index.json', { body: Buffer.from('{}'), etag: 'e2' }]]);
  const env = { BIG: fakeBucket(objects) };
  const paths = { 'media/long film.mp4': `big/${H}/scan.sog`, 'studio/index.json': 'studio/index.json' };
  const call = async (pathname, { method = 'GET', headers = {} } = {}) => {
    const response = await handle(new Request(`https://tour.example.workers.dev${pathname}`, { method, headers }), env, paths);
    return { status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) };
  };
  return { call, env };
}

test('Worker module: range forms a-b, a-, -n answer 206 with Content-Range; whole file 200; HEAD has no body', async () => {
  const { call } = harness();
  const url = `/_big/${H}/scan.sog`;
  const whole = await call(url);
  assert.equal(whole.status, 200);
  assert.deepEqual(whole.body, BODY);
  assert.equal(whole.headers['content-length'], '10');
  assert.equal(whole.headers['accept-ranges'], 'bytes');
  assert.equal(whole.headers['cache-control'], 'public, max-age=31536000, immutable');
  assert.equal(whole.headers['content-type'], 'application/octet-stream');
  assert.equal(whole.headers.etag, '"e1"');
  for (const [range, from, to, text] of [['bytes=2-4', 2, 4, '234'], ['bytes=7-', 7, 9, '789'], ['bytes=-3', 7, 9, '789'], ['bytes=0-0', 0, 0, '0'], ['bytes=8-99', 8, 9, '89'], ['bytes=-50', 0, 9, '0123456789']]) {
    const part = await call(url, { headers: { range } });
    assert.equal(part.status, 206, range);
    assert.equal(part.headers['content-range'], `bytes ${from}-${to}/10`, range);
    assert.equal(part.headers['content-length'], String(to - from + 1), range);
    assert.equal(part.body.toString(), text, range);
  }
  for (const range of ['bytes=10-', 'bytes=-0', 'bytes=99-100']) {
    const refused = await call(url, { headers: { range } });
    assert.equal(refused.status, 416, range);
    assert.equal(refused.headers['content-range'], 'bytes */10', range);
  }
  for (const range of ['bytes=0-1,4-5', 'items=0-1', 'bytes=5-2', 'bytes=']) {
    const ignored = await call(url, { headers: { range } });
    assert.equal(ignored.status, 200, range);
    assert.equal(ignored.body.length, 10, range);
  }
  const head = await call(url, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers['content-length'], '10');
  assert.equal(head.body.length, 0);
  const headRange = await call(url, { method: 'HEAD', headers: { range: 'bytes=0-0' } });
  assert.equal(headRange.status, 206);
  assert.equal(headRange.headers['content-range'], 'bytes 0-0/10');
  assert.equal(headRange.body.length, 0);
  assert.equal((await call(url, { headers: { 'if-none-match': '"e1"' } })).status, 304);
  assert.deepEqual(parseRange('bytes=3-', 10), { start: 3, end: 9 });
});

test('Worker module: only /_big/<hash>/<name> and the listed paths; never studio/; GET and HEAD only; no CORS', async () => {
  const { call, env } = harness();
  for (const p of ['/studio/index.json', '/_big/../studio/index.json', '/_big/%2e%2e/studio/index.json', `/_big/${H}/..%2Fstudio%2Findex.json`, '/_big/short/scan.sog', `/_big/${H}/`, `/_big/${H}/a/b.sog`, '/', '/index.html', '/_big/']) {
    assert.equal((await call(p)).status, 404, p);
  }
  assert.ok(!env.BIG.reads.some(([, key]) => key.startsWith('studio/')), 'studio/ was never read');
  assert.equal((await call(`/_big/${H}/scan.sog`, { method: 'POST' })).status, 405);
  assert.equal((await call(`/_big/${H}/missing.sog`)).status, 404);
  // A file under its own published path (a reference Studio does not rewrite) is served, revalidated.
  const alias = await call('/media/long%20film.mp4', { headers: { range: 'bytes=0-1', origin: 'https://elsewhere.example' } });
  assert.equal(alias.status, 206);
  assert.equal(alias.headers['cache-control'], 'public, max-age=0, must-revalidate');
  for (const response of [alias, await call(`/_big/${H}/scan.sog`, { headers: { origin: 'https://elsewhere.example' } })]) {
    assert.ok(!Object.keys(response.headers).some((h) => h.startsWith('access-control-')), 'same origin only: no CORS headers');
  }
  // The uploaded module text: the placeholder filled with the paths; nothing but big/ keys.
  const text = workerModule({ 'a b.sog': `big/${H}/a b.sog`, sneaky: 'studio/index.json' });
  assert.match(text, new RegExp(`const PATHS = \\{"a b.sog":"big/${H}/a b.sog"\\};`));
  assert.doesNotMatch(text, /sneaky/);
});

// ---------------------------------------------------------------------------
// Names and the clean-up plan (pure)

test('bucket name, object keys and the published reference', () => {
  assert.equal(bucketName('harbour-tour'), 'harbour-tour-files');
  const long = bucketName('a'.repeat(63));
  assert.ok(long.length <= 63 && /^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(long) && long.endsWith('-files'), long);
  assert.notEqual(bucketName('a'.repeat(63)), bucketName('a'.repeat(62)));
  assert.equal(objectKey(H, 'scene one/big #1.sog'), `big/${H}/big #1.sog`);
  assert.equal(publicReference(`big/${H}/big #1.sog`), `./_big/${H}/big%20%231.sog`);
  assert.throws(() => objectKey('nothex', 'x.sog'));
});

function indexOf(versions, objects, extra = {}) {
  return { format: 'spark-tour-storage', version: 1, siteId: 's', worker: 'w', live: versions[0]?.id || '', versions, objects, deleting: [], ...extra };
}
const k = (n) => `big/${String(n).padStart(32, '0')}/f${n}.sog`;

test('clean-up rules, each with its counter-example', () => {
  const now = 100 * DAY;
  // Versions 1 (newest) to 11; version n uses k(n); k(10) is used by the tenth newest.
  const versions = Array.from({ length: 11 }, (_, i) => ({ id: `v${i + 1}`, at: 0, keys: [k(i + 1)] }));
  const objects = Object.fromEntries(versions.map((v, i) => [k(i + 1), { size: 1, created: 0, lastUsed: now - 8 * DAY }]));
  objects[k(50)] = { size: 1, created: 0, lastUsed: now - 6 * DAY }; // unused for six days
  objects[k(51)] = { size: 1, created: 0, lastUsed: now - 8 * DAY }; // unused for eight days
  objects['other/notes.txt'] = { size: 1, created: 0, lastUsed: 0 }; // outside big/
  objects['studio/index.json'] = { size: 1, created: 0, lastUsed: 0 };
  const plan = planCleanup(indexOf(versions, objects), { now });
  assert.ok(!plan.remove.includes(k(10)), 'used by version 10: kept');
  assert.ok(plan.remove.includes(k(11)), 'used only by version 11 and unused eight days: deleted');
  assert.ok(!plan.remove.includes(k(50)), 'unused six days: kept');
  assert.ok(plan.remove.includes(k(51)), 'unused eight days: deleted');
  assert.ok(!plan.remove.some((key) => !key.startsWith('big/')), 'nothing outside big/');
  assert.deepEqual(plan.index.deleting, plan.remove, 'the deletion is written before it starts');
  assert.ok(!(k(11) in plan.index.objects));
  // The live version is kept even when it is older than the newest ten (put back).
  assert.ok(!planCleanup(indexOf(versions, objects, { live: 'v11' }), { now }).remove.includes(k(11)));
  // A deletion that did not finish is finished, minus a key in use again.
  const carry = planCleanup(indexOf(versions.slice(0, 2), {}, { deleting: [k(70), k(1)] }), { now });
  assert.deepEqual(carry.remove, [k(70)]);
  // Delete earlier versions: only the named versions are kept, no waiting.
  const now0 = planCleanup(indexOf(versions, { ...objects, [k(2)]: { size: 1, created: 0, lastUsed: now } }), { now, keep: ['v1'], minUnusedMs: 0 });
  assert.ok(now0.remove.includes(k(2)) && !now0.remove.includes(k(1)));
});

// ---------------------------------------------------------------------------
// Storage against the stand-in, directly

function storageSetup({ r2Enabled = true, partsAtOnce = 1 } = {}) {
  const acct = standIn.addAccount({ subdomain: `st${crypto.randomBytes(3).toString('hex')}`, r2Enabled });
  const tok = standIn.addToken({ accounts: [acct.id] });
  const client = createClient({ token: tok.value, network: standIn.network, sleep: async () => {} });
  const s3c = createS3({ accountId: acct.id, ...keysFromToken(tok.value, tok.id), network: standIn.network, sleep: async () => {} });
  test.after(() => { client.close(); s3c.close(); });
  return { acct, tok, client, s3c, make: (extra = {}) => createStorage({ client, s3: () => s3c, accountId: acct.id, partBytes: PART, partsAtOnce, ...extra }) };
}

async function bigFile(dir, name, bytes, seed = 1) {
  const file = path.join(dir, name);
  const data = crypto.createHash('sha256').update(String(seed)).digest();
  const body = Buffer.alloc(bytes);
  for (let i = 0; i < bytes; i += data.length) data.copy(body, i);
  body.writeUInt32LE(seed, 0);
  await fs.writeFile(file, body);
  const hash = crypto.createHash('sha256').update(body.toString('base64') + 'sog').digest('hex').slice(0, 32);
  return { path: `scene/${name}`, key: objectKey(hash, name), source: file, size: bytes, contentType: 'application/octet-stream', body };
}

const partPuts = (from, key) => standIn.requests.slice(from).filter((r) => r.method === 'PUT' && R2.test(r.host) && /partNumber=/.test(r.query) && (!key || r.path.endsWith(encodeURIComponent(key.split('/').pop()))));
const partNumbers = (list) => list.filter((r) => r.status === 200).map((r) => Number(/partNumber=(\d+)/.exec(r.query)[1])).sort((x, y) => x - y);

test('a bucket is created and marked only when needed; a foreign bucket, or another tour\'s, is refused before any write', async () => {
  const s = storageSetup();
  const storage = s.make();
  const who = { siteId: 'site-0000-aaaa', name: 'harbour-tour' };
  assert.equal((await storage.inspect('harbour-tour-files', who)).state, 'absent');
  assert.deepEqual((await storage.preflight('harbour-tour-files', who)).problems, []);
  assert.equal(s.acct.buckets.size, 0, 'preflight creates nothing');
  assert.deepEqual(await storage.ensure('harbour-tour-files', who), { created: true });
  const marker = JSON.parse(s.acct.buckets.get('harbour-tour-files').objects.get(MARKER_KEY).body);
  assert.deepEqual([marker.format, marker.siteId, marker.worker], ['spark-tour-storage', who.siteId, who.name]);
  assert.equal((await storage.inspect('harbour-tour-files', who)).state, 'ours');

  // Someone else's bucket of the same name: no marker. And one marked for another Worker.
  await s.client.request('POST', `/accounts/${s.acct.id}/r2/buckets`, { body: { name: 'other-tour-files' } });
  await s.s3c.put('other-tour-files', 'big/' + H + '/theirs.sog', Buffer.from('theirs'));
  await s.client.request('POST', `/accounts/${s.acct.id}/r2/buckets`, { body: { name: 'third-files' } });
  await s.s3c.put('third-files', MARKER_KEY, Buffer.from(JSON.stringify({ format: 'spark-tour-storage', siteId: who.siteId, worker: 'someone-else' })));
  const t = await fs.mkdtemp(path.join((await makeTour({ chunks: 1 })).base, 'big '));
  const file = await bigFile(t, 'a.sog', 3 * PART);
  const before = standIn.requests.length;
  for (const [bucket, name] of [['other-tour-files', 'other-tour'], ['third-files', 'third']]) {
    const w = { siteId: who.siteId, name };
    assert.deepEqual((await storage.preflight(bucket, w)).problems.map((p) => p.code), ['storage-holds-something-else']);
    await assert.rejects(storage.ensure(bucket, w), (e) => e.publishCode === 'storage-holds-something-else');
    await assert.rejects(storage.upload(bucket, { ...w, files: [file] }), (e) => e.publishCode === 'storage-holds-something-else');
    await assert.rejects(storage.recordVersion(bucket, { ...w, versionId: 'v', keys: [] }), (e) => e.publishCode === 'storage-holds-something-else');
    await assert.rejects(storage.putBack(bucket, { ...w, versionId: 'v' }), (e) => e.publishCode === 'storage-holds-something-else');
    assert.deepEqual(await storage.cleanup(bucket, { ...w }), { deleted: [], skipped: 'foreign' });
    assert.deepEqual(await storage.afterDeleteVersions(bucket, { ...w, remaining: ['v'] }), { deleted: [], bytes: 0, skipped: 'foreign' });
  }
  assert.deepEqual(standIn.requests.slice(before).filter((r) => WRITES.has(r.method)), [], 'not one write');
  assert.equal(s.acct.buckets.get('other-tour-files').objects.size, 1);

  // Another Studio tour of the same name: refused with the named confirmation's question, and taken
  // over only once the author confirmed replacing it.
  const other = { siteId: 'site-1111-bbbb', name: 'harbour-tour' };
  assert.deepEqual((await storage.preflight('harbour-tour-files', other)).problems.map((p) => p.code), ['different-tour']);
  await assert.rejects(storage.ensure('harbour-tour-files', other), (e) => e.publishCode === 'different-tour');
  assert.deepEqual((await storage.preflight('harbour-tour-files', { ...other, confirm: ['different-tour'] })).problems, []);
  assert.deepEqual(await storage.ensure('harbour-tour-files', { ...other, confirm: ['different-tour'] }), { created: false, adopted: true });
  assert.equal((await storage.inspect('harbour-tour-files', other)).state, 'ours');
});

test('storage not switched on: preflight says storage-off and nothing is created', async () => {
  const s = storageSetup({ r2Enabled: false });
  const before = standIn.requests.length;
  const checked = await s.make().preflight('harbour-tour-files', { siteId: 'site-0000-aaaa', name: 'harbour-tour' });
  assert.deepEqual(checked.problems.map((p) => p.code), ['storage-off']);
  assert.deepEqual(standIn.requests.slice(before).filter((r) => WRITES.has(r.method)), []);
});

test('multipart upload: parts with Content-MD5, completion that never overwrites; again: nothing sent', async () => {
  const s = storageSetup({ partsAtOnce: 4 });
  const stateFile = path.join((await makeTour({ chunks: 1 })).userData, 'site-staging', 'r2-uploads.json');
  const storage = s.make({ stateFile });
  const who = { siteId: 'site-0000-aaaa', name: 'harbour-tour' };
  const bucket = 'harbour-tour-files';
  await storage.ensure(bucket, who);
  const dir = path.dirname(stateFile);
  await fs.mkdir(dir, { recursive: true });
  const file = await bigFile(dir, 'scan.sog', 5 * PART + 123);
  const before = standIn.requests.length;
  const progress = [];
  const out = await storage.upload(bucket, { ...who, files: [file], progress: (p) => progress.push(p) });
  assert.deepEqual(out, { sent: { files: 1, bytes: file.size }, present: 0 });
  const stored = s.acct.buckets.get(bucket).objects.get(file.key);
  assert.deepEqual(stored.body, file.body);
  assert.equal(stored.cacheControl, 'public, max-age=31536000, immutable');
  assert.equal(stored.contentType, 'application/octet-stream');
  assert.match(stored.etag, /-6"$/, 'six parts');
  assert.deepEqual(partNumbers(partPuts(before)), [1, 2, 3, 4, 5, 6]);
  assert.ok(standIn.signaturesChecked > 0);
  assert.deepEqual(progress.at(-1), { sentFiles: 1, totalFiles: 1, sentBytes: file.size, totalBytes: file.size, presentFiles: 0, presentBytes: 0 });
  const index = await storage.readIndex(bucket, who);
  assert.ok(index.objects[file.key].lastUsed > 0, 'marked as in use before sending');
  assert.deepEqual(JSON.parse(await fs.readFile(stateFile, 'utf8')).uploads, {}, 'nothing left unfinished');

  const again = standIn.requests.length;
  const progressAgain = [];
  assert.deepEqual(await storage.upload(bucket, { ...who, files: [file], progress: (p) => progressAgain.push(p) }), { sent: { files: 0, bytes: 0 }, present: 1 });
  // R4: what storage already has is not counted as to be sent; it is said separately.
  assert.deepEqual(progressAgain.at(-1), { sentFiles: 0, totalFiles: 0, sentBytes: 0, totalBytes: 0, presentFiles: 1, presentBytes: file.size });
  const r2Writes = standIn.requests.slice(again).filter((r) => R2.test(r.host) && WRITES.has(r.method));
  assert.deepEqual(r2Writes.map((r) => r.path), [`/${bucket}/studio/index.json`], 'HEAD found it: only the index is written');

  // Completion is conditional: if the object appears meanwhile, the existing one stays.
  const other = await bigFile(dir, 'other.sog', 2 * PART, 7);
  await s.s3c.put(bucket, other.key, Buffer.from('already here, not overwritten'));
  standIn.switches.answer(404, { method: 'HEAD', host: R2, path: new RegExp(`other\\.sog$`) }, 1, '');
  await storage.upload(bucket, { ...who, files: [other] });
  assert.equal(s.acct.buckets.get(bucket).objects.get(other.key).body.toString(), 'already here, not overwritten');
  assert.equal(s.acct.buckets.get(bucket).uploads.size, 0, 'the refused upload was given up');
  const completes = standIn.requests.filter((r) => r.method === 'POST' && r.path.endsWith('other.sog') && /uploadId=/.test(r.query));
  assert.equal(completes.at(-1).status, 412);
});

for (const [label, inject] of [
  ['at a part boundary (the part arrived, its answer was lost)', (key) => standIn.switches.dropAnswer({ method: 'PUT', host: R2, query: /partNumber=3&/ }, 20)],
  ['mid-part (the connection was cut while the part was sent)', (key) => standIn.switches.cut({ method: 'PUT', host: R2, query: /partNumber=3&/ }, 20, 0)],
]) {
  test(`an interrupted multipart upload resumes from the parts already in storage: cut ${label}`, async () => {
    const s = storageSetup({ partsAtOnce: 1 });
    const tour = await makeTour({ chunks: 1 });
    const stateFile = path.join(tour.userData, 'site-staging', 'r2-uploads.json');
    const storage = s.make({ stateFile });
    const who = { siteId: 'site-0000-aaaa', name: 'harbour-tour' };
    const bucket = 'harbour-tour-files';
    await storage.ensure(bucket, who);
    const file = await bigFile(tour.base, 'scan.sog', 5 * PART + 7);
    inject(file.key);
    const first = standIn.requests.length;
    await assert.rejects(storage.upload(bucket, { ...who, files: [file] }), (e) => e.code === 'no-answer');
    standIn.switches.clear();
    const state = JSON.parse(await fs.readFile(stateFile, 'utf8'));
    const saved = state.uploads[`${bucket}/${file.key}`];
    assert.ok(saved?.uploadId, 'the unfinished upload is remembered');
    assert.doesNotMatch(JSON.stringify(state), new RegExp(s.tok.value.slice(5, 15)));
    assert.ok(!s.acct.buckets.get(bucket).objects.has(file.key));
    const listedParts = [...s.acct.buckets.get(bucket).uploads.get(saved.uploadId).parts.keys()].sort();
    // Tamper with part 1 in storage: a part that is not these bytes is sent again.
    s.acct.buckets.get(bucket).uploads.get(saved.uploadId).parts.get(1).etag = '"0000"';
    const second = standIn.requests.length;
    await storage.upload(bucket, { ...who, files: [file] });
    const resent = partNumbers(partPuts(second));
    const expected = [1, ...[1, 2, 3, 4, 5, 6].filter((n) => !listedParts.includes(n))];
    assert.deepEqual(resent, [...new Set(expected)].sort((x, y) => x - y), `listed before: ${listedParts}`);
    assert.ok(!resent.includes(2), 'part 2 was not sent again');
    assert.ok(standIn.requests.slice(second).some((r) => r.method === 'GET' && /uploadId=/.test(r.query)), 'ListParts');
    assert.ok(!standIn.requests.slice(second).some((r) => r.method === 'POST' && /uploads/.test(r.query) && !/uploadId/.test(r.query)), 'no new multipart upload');
    assert.deepEqual(s.acct.buckets.get(bucket).objects.get(file.key).body, file.body);
    assert.ok(partPuts(first).length > 0);
  });
}

// ---------------------------------------------------------------------------
// The destination: publish, put back, clean-up, delete earlier versions

async function tourWithBig({ sogBytes = 200_000 } = {}) {
  const t = await makeTour({ chunks: 3 });
  await fs.mkdir(path.join(t.root, 'big scene'), { recursive: true });
  await fs.writeFile(path.join(t.root, 'big scene', 'scan.sog'), sogArchive(sogBytes, 1));
  await fs.writeFile(path.join(t.root, 'cover #1.webp'), crypto.randomBytes(150_000)); // over the test limit: served under its own path
  const { newScene } = await import('../shared/project.mjs');
  const second = newScene('archive', 'Archive', 'big scene/scan.sog');
  t.project.scenes.push(second);
  return t;
}

async function destination({ t, r2Enabled = true, connection, clockOffset = { ms: 0 } } = {}) {
  t ??= await tourWithBig();
  const acct = standIn.addAccount({ subdomain: `ds${crypto.randomBytes(3).toString('hex')}`, r2Enabled });
  const tok = standIn.addToken({ accounts: [acct.id] });
  const logs = [];
  const method = cloudflareMethod({
    userData: t.userData,
    cloudflare: {
      connection: connection?.(acct, tok) || fakeConnection({ token: tok.value, tokenId: tok.id, accountId: acct.id, accountName: 'A', network: standIn.network }),
      cache: path.join(t.userData, 'site-staging'), dist: t.dist, sleep: async () => {}, apiSleep: async () => {},
      verifyTimeoutMs: 50, verifyEveryMs: 1, hasher: createHasher({ threads: 0 }), log: (line) => logs.push(line),
      bigFileBytes: 100_000, partBytes: PART, clock: () => Date.now() + clockOffset.ms,
      storageReadyMs: 0, // these tests make a write fail for good; tests/cloudflare-real-upload.test.mjs covers the patience
    },
  });
  const run = createPublishRun({ methods: new Map([['cloudflare', method]]) });
  const results = [];
  const publish = async (title, confirm = []) => {
    if (title) t.project.title = title;
    const result = await run.now({ root: t.root, project: t.project, hosting: t.hosting, sources: {} }, { destination: 'cloudflare', setup: { name: 'harbour-tour' }, confirm });
    results.push(result);
    return result;
  };
  const host = () => standIn.tourHost(acct.id, 'harbour-tour');
  const verifier = () => {
    const c = createClient({ token: tok.value, network: standIn.network, verifyOrigins: [`https://${host()}/`] });
    test.after(() => c.close());
    return c;
  };
  let v;
  const fetchLive = async (p, options) => (v ??= verifier()).fetchAddress(`https://${host()}/${p}`, options);
  const bucket = () => acct.buckets.get('harbour-tour-files');
  const index = () => JSON.parse(bucket().objects.get(INDEX_KEY).body);
  return { t, acct, tok, method, run, publish, fetchLive, bucket, index, logs, results, clockOffset };
}

const bigKeys = (b) => [...b.objects.keys()].filter((key) => key.startsWith('big/')).sort();

test('publish with large files: bucket made and marked, files in parts, configuration points at /_big/, the address answers ranges', async () => {
  const d = await destination();
  const pre = await d.method.preflight({ root: d.t.root, project: d.t.project, hosting: d.t.hosting, sources: {} }, { setup: { name: 'harbour-tour' } });
  assert.deepEqual(pre.problems, []);
  assert.equal(pre.storage.count, 2, 'what would go to storage is in the preflight result');
  assert.deepEqual(pre.storage.files.map((f) => f.path).sort(), ['big scene/scan.sog', 'cover #1.webp']);
  assert.equal(pre.storage.bytes, pre.storage.files.reduce((t, f) => t + f.bytes, 0));
  assert.ok(pre.storage.bytes > 300_000);
  await d.method.discardConfig(pre.config);
  assert.equal(d.acct.buckets.size, 0, 'preflight made nothing');

  const result = await d.publish('With storage');
  assert.equal(result.state, 'in-sync', JSON.stringify(result.problems));
  const place = (await record.readRecord(d.t.root)).places.cloudflare;
  assert.equal(place.usesStorage, true);
  assert.equal(place.storage, 'harbour-tour-files');
  // The size at the web address and the size in storage are recorded apart (Details K6).
  assert.equal(place.last.storageBytes, pre.storage.bytes, 'storage size recorded on its own');
  const status = await publishStatus.status({ projectRoot: d.t.root, project: d.t.project, hosting: d.t.hosting, online: false });
  assert.equal(status.size?.storageBytes, pre.storage.bytes, JSON.stringify(status));
  assert.equal(status.size.bytes, place.last.bytes);
  assert.ok(place.last.bytes > 0 && place.last.bytes < 300_000, 'the web-address size leaves the large files out: ' + place.last.bytes);
  const marker = JSON.parse(d.bucket().objects.get(MARKER_KEY).body);
  assert.equal(marker.siteId, place.siteId);
  const keys = bigKeys(d.bucket());
  assert.equal(keys.length, 2);
  assert.ok(standIn.requests.filter((r) => r.method === 'PUT' && /partNumber=/.test(r.query)).length > 10, 'sent in parts');
  // The version: the module and its binding; the large files are not website files.
  const live = standIn.liveVersion(d.acct.id, 'harbour-tour');
  assert.equal(live.mainModule, 'big-files.js');
  assert.deepEqual(live.bindings, [{ type: 'r2_bucket', name: 'BIG', bucket_name: 'harbour-tour-files' }]);
  assert.ok(!Object.keys(live.assets.manifest).some((p) => /scan\.sog|cover/.test(p)));
  assert.deepEqual(d.index().versions.map((v) => v.id), [live.id]);
  assert.deepEqual(d.index().versions[0].keys, keys);

  const hosting = JSON.parse((await d.fetchLive('config/hosting.json')).body);
  const sog = keys.find((key) => key.endsWith('scan.sog'));
  assert.equal(hosting.sceneUrls.archive, publicReference(sog));
  const sogBytes = d.bucket().objects.get(sog).body;
  const whole = await d.fetchLive(hosting.sceneUrls.archive.slice(2));
  assert.equal(whole.status, 200);
  assert.deepEqual(whole.body, sogBytes);
  assert.equal(whole.headers['cache-control'], 'public, max-age=31536000, immutable');
  const first = await d.fetchLive(hosting.sceneUrls.archive.slice(2), { headers: { range: 'bytes=0-0' } });
  assert.equal(first.status, 206);
  assert.equal(first.headers['content-range'], `bytes 0-0/${sogBytes.length}`);
  const head = await d.fetchLive(hosting.sceneUrls.archive.slice(2), { method: 'HEAD' });
  assert.equal(head.headers['content-length'], String(sogBytes.length));
  // The cover keeps its reference and is answered under its own path, revalidated.
  const cover = await d.fetchLive('cover%20%231.webp', { headers: { origin: 'https://elsewhere.example' } });
  assert.equal(cover.status, 200);
  assert.equal(cover.headers['content-type'], 'image/webp');
  assert.equal(cover.headers['cache-control'], 'public, max-age=0, must-revalidate');
  assert.ok(!Object.keys(cover.headers).some((h) => h.startsWith('access-control-')));
  // Website files are still served without the Worker; studio/ never.
  assert.equal((await d.fetchLive('index.html')).status, 200);
  assert.equal((await d.fetchLive('studio/index.json')).status, 404);
  assert.equal((await d.fetchLive(`_big/${'0'.repeat(32)}/nothing.sog`)).status, 404);

  // Publishing again with no change: no part, no new upload, no new version.
  const before = standIn.requests.length;
  const again = await d.publish();
  assert.equal(again.unchanged, true, JSON.stringify(again));
  assert.ok(!standIn.requests.slice(before).some((r) => R2.test(r.host) && (/partNumber=|uploads/.test(r.query))), 'nothing sent to storage');
});

test('pointAtStorage rewrites scene and object-inspector references only', () => {
  const key = `big/${H}/obj.sog`;
  const project = { scenes: [{ id: 's', source: 'big scene/scan.sog' }, { id: 'r', source: 'https://cdn.example/x.sog' }], pages: [{ id: 'p', objectSog: './objects/obj.sog' }, { id: 'q' }] };
  const hosting = { assetBaseUrl: './', sceneUrls: {} };
  const changed = pointAtStorage(project, hosting, [{ path: 'big scene/scan.sog', key: `big/${H}/scan.sog` }, { path: 'objects/obj.sog', key }]);
  assert.equal(changed, true);
  assert.deepEqual(hosting.sceneUrls, { s: `./_big/${H}/scan.sog` });
  assert.equal(project.pages[0].objectSog, `./_big/${H}/obj.sog`);
  assert.equal(project.pages[1].objectSog, undefined);
  assert.equal(pointAtStorage(project, hosting, []), false);
});

test('storage off: storage-off (K31) with what would be stored and the dashboard link, before anything is sent; switched on, it publishes', async () => {
  const d = await destination({ r2Enabled: false });
  const before = standIn.requests.length;
  const result = await d.publish('Off');
  assert.equal(result.state, 'failed');
  const p = result.problems.find((x) => x.code === 'storage-off');
  assert.ok(p, JSON.stringify(result.problems));
  assert.equal(p.values.n, 2);
  assert.ok(p.values.bytes > 300_000);
  assert.equal(p.values.link, dashboardLink('r2'));
  assert.equal(result.storage.count, 2, 'what would be stored travels with the failure');
  assert.deepEqual(standIn.requests.slice(before).filter((r) => WRITES.has(r.method)), [], 'nothing was sent or created');
  d.acct.r2Enabled = true;
  assert.equal((await d.publish('On')).state, 'in-sync');
});

test('a tour without large files never touches storage', async () => {
  const t = await makeTour({ chunks: 3 });
  const d = await destination({ t, r2Enabled: false });
  const before = standIn.requests.length;
  assert.equal((await d.publish('Small')).state, 'in-sync');
  assert.ok(!standIn.requests.slice(before).some((r) => R2.test(r.host) || r.path.includes('/r2/')));
});

test('a bucket of that name that Studio did not make for this tour is refused, and nothing in it changes', async () => {
  const d = await destination();
  const api = createClient({ token: d.tok.value, network: standIn.network });
  test.after(() => api.close());
  await api.request('POST', `/accounts/${d.acct.id}/r2/buckets`, { body: { name: 'harbour-tour-files' } });
  const before = standIn.requests.length;
  const result = await d.publish('Foreign');
  assert.equal(result.state, 'failed');
  assert.deepEqual(result.problems.map((p) => p.code), ['storage-holds-something-else']);
  assert.deepEqual(standIn.requests.slice(before).filter((r) => WRITES.has(r.method)), []);
  assert.equal(d.bucket().objects.size, 0);
  assert.equal(d.acct.scripts.size, 0, 'no Worker either');
});

// ----- Issue #32 and the review: a first publish stopped part-way; a bucket left unmarked -------

const scriptCreate = { method: 'PUT', path: /\/workers\/scripts\/harbour-tour$/ };
const markerPut = { method: 'PUT', host: R2, path: /\/harbour-tour-files\/studio\/marker\.json$/ };
async function failing(d, match, title) {
  standIn.switches.serverError(match, 20, 500);
  try {
    const result = await d.publish(title);
    assert.equal(result.state, 'failed', JSON.stringify(result));
    return result;
  } finally {
    standIn.switches.clear();
  }
}

test('a first publish stopped after the bucket was created continues as the same tour, with no confirmation', async () => {
  const d = await destination();
  await failing(d, scriptCreate, 'Stopped');
  assert.ok(d.bucket(), 'the bucket was made');
  assert.equal(d.acct.scripts.size, 0, 'no Worker');
  const marked = JSON.parse(d.bucket().objects.get(MARKER_KEY).body).siteId;
  assert.equal((await record.readRecord(d.t.root)).places.cloudflare.pending.siteId, marked);
  const again = await d.publish('Continued');
  assert.equal(again.state, 'in-sync', JSON.stringify(again.problems));
  const place = (await record.readRecord(d.t.root)).places.cloudflare;
  assert.equal(place.siteId, marked);
  assert.equal(JSON.parse(d.bucket().objects.get(MARKER_KEY).body).siteId, marked);
});

test('a leftover bucket of another Studio tour, with the Worker name free, asks for the named confirmation and is never taken over silently', async () => {
  const d = await destination();
  const api = createClient({ token: d.tok.value, network: standIn.network });
  const s3c = createS3({ accountId: d.acct.id, ...keysFromToken(d.tok.value, d.tok.id), network: standIn.network });
  test.after(() => { api.close(); s3c.close(); });
  await api.request('POST', `/accounts/${d.acct.id}/r2/buckets`, { body: { name: 'harbour-tour-files' } });
  const theirs = JSON.stringify({ format: 'spark-tour-storage', version: 1, siteId: 'site-other-tour-0001', worker: 'harbour-tour' });
  await s3c.put('harbour-tour-files', MARKER_KEY, Buffer.from(theirs));
  const before = standIn.requests.length;
  const asked = await d.publish('Mine');
  assert.equal(asked.state, 'failed');
  assert.deepEqual(asked.problems.map((p) => p.code), ['different-tour']);
  assert.deepEqual(standIn.requests.slice(before).filter((r) => WRITES.has(r.method)), [], 'nothing written');
  assert.equal(d.bucket().objects.get(MARKER_KEY).body.toString(), theirs);
  assert.equal(d.acct.scripts.size, 0);
  // With the author's confirmation, it is replaced for this tour.
  const confirmed = await d.publish('Mine', ['different-tour']);
  assert.equal(confirmed.state, 'in-sync', JSON.stringify(confirmed.problems));
  assert.equal(JSON.parse(d.bucket().objects.get(MARKER_KEY).body).siteId, (await record.readRecord(d.t.root)).places.cloudflare.siteId);
});

test('a bucket Studio created but could not mark is marked by the next publish', async () => {
  const d = await destination();
  await failing(d, markerPut, 'Unmarked');
  assert.ok(d.bucket(), 'the bucket was made');
  assert.equal(d.bucket().objects.size, 0, 'and left unmarked');
  const pending = (await record.readRecord(d.t.root)).places.cloudflare.pending;
  assert.equal(pending.bucket, 'harbour-tour-files', 'the intent to create it was recorded');
  const again = await d.publish('Marked');
  assert.equal(again.state, 'in-sync', JSON.stringify(again.problems));
  assert.equal(JSON.parse(d.bucket().objects.get(MARKER_KEY).body).siteId, pending.siteId);
});

test('an unmarked bucket Studio meant to create is not taken once it holds anything', async () => {
  const d = await destination();
  await failing(d, markerPut, 'Unmarked');
  const s3c = createS3({ accountId: d.acct.id, ...keysFromToken(d.tok.value, d.tok.id), network: standIn.network });
  test.after(() => s3c.close());
  await s3c.put('harbour-tour-files', 'their/file.txt', Buffer.from('theirs'));
  const before = standIn.requests.length;
  const refused = await d.publish('Refused');
  assert.deepEqual(refused.problems.map((p) => p.code), ['storage-holds-something-else']);
  assert.deepEqual(standIn.requests.slice(before).filter((r) => WRITES.has(r.method)), [], 'nothing written');
  assert.deepEqual([...d.bucket().objects.keys()], ['their/file.txt']);
});

test('clean-up after publishing: kept while among the newest ten or unused under seven days; foreign objects never touched; put back still finds its files', async () => {
  const d = await destination();
  assert.equal((await d.publish('v1')).state, 'in-sync');
  const firstKeys = bigKeys(d.bucket());
  const oldSog = firstKeys.find((key) => key.endsWith('scan.sog'));
  // Someone else's objects in the bucket: outside big/, and under big/ but not Studio's.
  const api = createS3({ accountId: d.acct.id, ...keysFromToken(d.tok.value, d.tok.id), network: standIn.network });
  test.after(() => api.close());
  const foreignBig = `big/${'f'.repeat(32)}/theirs.sog`;
  await api.put('harbour-tour-files', 'notes/readme.txt', Buffer.from('mine'));
  await api.put('harbour-tour-files', foreignBig, Buffer.from('theirs'));
  // A new archive: the old one is no longer used by the newest version.
  await fs.writeFile(path.join(d.t.root, 'big scene', 'scan.sog'), sogArchive(200_000, 2));
  assert.equal((await d.publish('v2')).state, 'in-sync');
  for (let i = 3; i <= 11; i += 1) assert.equal((await d.publish(`v${i}`)).state, 'in-sync');
  // v1 is now the eleventh: out of the ten, but in use until a moment ago.
  assert.ok(d.bucket().objects.has(oldSog), 'unused for less than seven days: kept');
  d.clockOffset.ms = 6 * DAY;
  assert.equal((await d.publish('v12')).state, 'in-sync');
  assert.ok(d.bucket().objects.has(oldSog), 'six days: kept');
  d.clockOffset.ms = 6 * DAY + 8 * DAY;
  assert.equal((await d.publish('v13')).state, 'in-sync');
  assert.ok(!d.bucket().objects.has(oldSog), 'out of the ten and unused for eight days: deleted');
  assert.ok(d.bucket().objects.has('notes/readme.txt') && d.bucket().objects.has(foreignBig), 'foreign objects untouched');
  assert.ok(d.bucket().objects.has(MARKER_KEY) && d.bucket().objects.has(INDEX_KEY));
  assert.deepEqual(d.index().deleting, []);
  assert.ok(!standIn.requests.some((r) => R2.test(r.host) && r.host.startsWith(`${d.acct.id}.`) && /list-type=2/.test(r.query)), 'Studio never lists the bucket');

  // Put back the oldest version Studio offers: its large files are all there.
  const listed = await d.method.versions({ place: (await record.readRecord(d.t.root)).places.cloudflare });
  const oldest = listed.versions.at(-1);
  assert.equal((await d.method.rollback({ id: oldest.id, tour: { root: d.t.root } })).state, 'earlier-published');
  const hosting = JSON.parse((await d.fetchLive('config/hosting.json')).body);
  assert.equal((await d.fetchLive(hosting.sceneUrls.archive.slice(2))).status, 200);
  assert.equal((await d.fetchLive(hosting.sceneUrls.archive.slice(2), { headers: { range: 'bytes=0-9' } })).status, 206);
  assert.equal(d.index().live, oldest.id);
});

test('a version Cloudflare offers that the storage record does not know stops the clean-up', async () => {
  const d = await destination();
  assert.equal((await d.publish('v1')).state, 'in-sync');
  const oldSog = bigKeys(d.bucket()).find((key) => key.endsWith('scan.sog'));
  // The record loses v1 (as if the publish had stopped right after putting it online).
  const idx = d.index();
  idx.versions = [];
  d.bucket().objects.get(INDEX_KEY).body = Buffer.from(JSON.stringify(idx));
  await fs.writeFile(path.join(d.t.root, 'big scene', 'scan.sog'), sogArchive(200_000, 3));
  d.clockOffset.ms = 30 * DAY;
  assert.equal((await d.publish('v2')).state, 'in-sync');
  assert.ok(d.bucket().objects.has(oldSog), 'v1 is bound to the bucket and unknown to the record: nothing is deleted');
});

test('delete earlier versions: the live version and its files stay byte for byte; only files no remaining version uses go; an interruption is finished by the next run', async () => {
  const d = await destination();
  assert.equal((await d.publish('v1')).state, 'in-sync');
  const v1Sog = bigKeys(d.bucket()).find((key) => key.endsWith('scan.sog'));
  await fs.writeFile(path.join(d.t.root, 'big scene', 'scan.sog'), sogArchive(200_000, 4));
  assert.equal((await d.publish('v2')).state, 'in-sync');
  const v2Sog = bigKeys(d.bucket()).find((key) => key.endsWith('scan.sog') && key !== v1Sog);
  await fs.writeFile(path.join(d.t.root, 'big scene', 'scan.sog'), sogArchive(200_000, 5));
  assert.equal((await d.publish('v3')).state, 'in-sync');
  const liveKeys = d.index().versions[0].keys;
  const liveBytes = new Map(liveKeys.map((key) => [key, Buffer.from(d.bucket().objects.get(key).body)]));
  const foreignBig = `big/${'e'.repeat(32)}/theirs.sog`;
  d.bucket().objects.set(foreignBig, { body: Buffer.from('theirs'), etag: '"x"', lastModified: Date.now() });

  // Interrupted twice: once while deleting versions, once while deleting files.
  standIn.switches.forbidden({ method: 'DELETE', path: /\/versions\// }, 1);
  await assert.rejects(d.method.deleteVersions({ root: d.t.root }));
  assert.ok(d.bucket().objects.has(v1Sog), 'no file is deleted while versions remain');
  standIn.switches.answer(500, { method: 'POST', host: R2, query: /delete/ }, 20, '<Error><Code>InternalError</Code><Message>boom</Message></Error>');
  await assert.rejects(d.method.deleteVersions({ root: d.t.root }));
  standIn.switches.clear();
  assert.ok(d.index().deleting.length >= 2, 'the deletion was written down before it started');
  const done = await d.method.deleteVersions({ root: d.t.root });
  assert.deepEqual(done.deleted, [], 'versions were already gone');
  assert.ok(!d.bucket().objects.has(v1Sog) && !d.bucket().objects.has(v2Sog), 'files only earlier versions used are gone');
  assert.deepEqual(d.index().deleting, []);
  for (const [key, bytes] of liveBytes) assert.deepEqual(d.bucket().objects.get(key).body, bytes, key);
  assert.ok(d.bucket().objects.has(foreignBig), 'a file Studio did not put there stays');
  const hosting = JSON.parse((await d.fetchLive('config/hosting.json')).body);
  assert.equal((await d.fetchLive(hosting.sceneUrls.archive.slice(2))).status, 200);
  assert.deepEqual(d.index().versions.map((v) => v.id), [standIn.liveVersion(d.acct.id, 'harbour-tour').id]);
});

// ---------------------------------------------------------------------------
// The derived S3 secret, with the real connection

async function realConnection(t) {
  const { fakeSafeStorage } = await import('./stand-in/safe-storage.mjs');
  const logs = [];
  const store = createCredentialStore({ userData: t.userData, safeStorage: fakeSafeStorage() });
  const connection = createConnection({ store, network: standIn.network, log: (line) => logs.push(line), clientDefaults: { sleep: async () => {} } });
  return { store, connection, logs };
}

async function allFiles(folder) {
  const out = [];
  for (const entry of await fs.readdir(folder, { withFileTypes: true }).catch(() => [])) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) out.push(...await allFiles(file));
    else out.push(file);
  }
  return out;
}

test('the S3 secret derived from the token is never logged, returned, stored, staged or published (planted secret, echoing storage)', async () => {
  const t = await tourWithBig();
  const token = fakeToken();
  let real;
  const d = await destination({ t, connection: (acct) => {
    standIn.addToken({ value: token, accounts: [acct.id] });
    return { status: (...a) => real.connection.status(...a), use: (...a) => real.connection.use(...a) };
  } });
  real = await realConnection(t);
  const tok = standIn.tokens.get(token);
  assert.equal((await real.connection.connect(token)).state, 'connected');
  const derived = keysFromToken(token, tok.id).secretAccessKey;
  // Storage answers a part upload with an error that repeats the request's Authorization header
  // and body; then everything works.
  standIn.switches.echo(403, { method: 'PUT', host: R2, query: /partNumber=2&/ }, 1);
  const failed = await d.publish('Echo');
  assert.equal(failed.state, 'failed', JSON.stringify(failed));
  const ok = await d.publish('Fine');
  assert.equal(ok.state, 'in-sync', JSON.stringify(ok.problems));
  assert.equal(real.store.load()?.token, token, 'the token is kept');
  const marker = JSON.parse(d.bucket().objects.get(MARKER_KEY).body);
  assert.equal((await record.readRecord(t.root)).places.cloudflare.siteId, marker.siteId, 'the second publish continued as the tour the first one began');
  assert.match(JSON.stringify(d.results[0].problems), /secret \[redacted\]/, 'the planted secret reached Studio and was removed');

  const files = [];
  for (const file of [...await allFiles(t.root), ...await allFiles(t.userData)]) files.push([path.relative(t.base, file), await fs.readFile(file, 'latin1')]);
  const published = [...standIn.accounts.get(d.acct.id).assetStores.get('harbour-tour').values()].map((a) => a.body.toString('latin1'));
  const storageObjects = [...d.bucket().objects.entries()].filter(([key]) => key.startsWith('studio/')).map(([, o]) => o.body.toString('latin1'));
  const sources = [
    ['results', JSON.stringify(d.results)], ['logs', [...d.logs, ...real.logs].join('\n')], ['published files', published.join('\n')],
    ['storage records', storageObjects.join('\n')], ...files,
  ];
  assert.ok(d.results[0].problems[0].technical, 'the failure carried technical text');
  for (const [label, text] of sources) {
    assert.equal(text.includes(derived), false, `${label}: the derived secret`);
    for (let i = 0; i + 16 <= derived.length; i += 4) assert.equal(text.includes(derived.slice(i, i + 16)), false, `${label}: part of the derived secret`);
    for (let i = 5; i + 6 <= token.length; i += 1) assert.equal(text.includes(token.slice(i, i + 6)), false, `${label}: part of the token`);
    if (!label.endsWith('cloudflare-credentials.bin')) assert.equal(text.includes(tok.id), false, `${label}: the token ID (the access key)`);
  }
});

test('storage refusing the derived keys while the token still works is storage-keys-refused, and the token stays', async () => {
  const t = await tourWithBig();
  const token = fakeToken();
  let real;
  const d = await destination({ t, connection: (acct) => {
    standIn.addToken({ value: token, accounts: [acct.id] });
    return { status: (...a) => real.connection.status(...a), use: (...a) => real.connection.use(...a) };
  } });
  real = await realConnection(t);
  assert.equal((await real.connection.connect(token)).state, 'connected');
  standIn.tokens.get(token).id = crypto.randomBytes(16).toString('hex'); // the stored token ID no longer names R2 keys
  const result = await d.publish('Keys');
  assert.equal(result.state, 'failed');
  assert.deepEqual(result.problems.map((p) => p.code), ['storage-keys-refused']);
  assert.equal(real.store.load()?.token, token, 'not signed out');
});

test('a token stored without its ID gives no storage keys: storage-keys-refused, nothing sent to storage', async () => {
  const t = await makeTour({ chunks: 1 });
  const acct = standIn.addAccount({ subdomain: `nk${crypto.randomBytes(3).toString('hex')}` });
  const token = fakeToken();
  standIn.addToken({ value: token, accounts: [acct.id] });
  const { fakeSafeStorage } = await import('./stand-in/safe-storage.mjs');
  const store = createCredentialStore({ userData: t.userData, safeStorage: fakeSafeStorage() });
  store.save({ token, accountId: acct.id, accountName: 'A', tokenId: null, kind: 'account', expiresOn: null });
  const connection = createConnection({ store, network: standIn.network });
  const before = standIn.requests.length;
  await assert.rejects(connection.use(async (_client, who) => who.s3().head('harbour-tour-files', 'x')), (e) => e.code === 'storage-keys-refused');
  assert.ok(!standIn.requests.slice(before).some((r) => R2.test(r.host)));
  assert.equal(store.load()?.token, token);
});
