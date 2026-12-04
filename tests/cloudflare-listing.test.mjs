// Plan CF4: the built site as a listing, and the hash cache. No network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { blankProject, newScene } from '../shared/project.mjs';

const require = createRequire(import.meta.url);
const nodeFs = require('node:fs');
const { buildListing } = require('../desktop/publish-listing.cjs');
const { listing: runListing } = require('../desktop/publish-run.cjs');
const { exportTour } = require('../desktop/export.cjs');
const { assetHash, createHasher, createHashCache, cacheFile } = require('../desktop/cloudflare/hash-cache.cjs');

const here = path.dirname(new URL(import.meta.url).pathname);
const SITE_ID = 'site-test-0001';

// A RAD scene whose header names `count` chunk files, so the tour has about that many files.
function radWithChunks(count) {
  const chunks = [];
  for (let i = 0; i < count; i += 1) chunks.push({ offset: 0, bytes: 16, filename: `chunks/c${String(i).padStart(4, '0')}.radc` });
  const json = Buffer.from(JSON.stringify({ version: 1, type: 'gsplat', count: 1, maxSh: 0, lodTree: true, chunkSize: 65536, allChunkBytes: 16 * count, chunks }));
  const head = Buffer.alloc(8);
  head.write('RAD0');
  head.writeUInt32LE(json.length, 4);
  return { rad: Buffer.concat([head, json]), names: chunks.map((c) => c.filename) };
}

export async function makeTour({ chunks = 2000 } = {}) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'cf listing '));
  const root = path.join(base, 'project');
  const dist = path.join(base, 'runtime');
  const cache = path.join(base, 'site-staging');
  const userData = path.join(base, 'user data');
  await fs.mkdir(path.join(root, 'scene one', 'chunks'), { recursive: true });
  await fs.mkdir(path.join(root, 'collision'), { recursive: true });
  const { rad, names } = radWithChunks(chunks);
  await fs.writeFile(path.join(root, 'scene one', 'scene.rad'), rad);
  for (const [i, name] of names.entries()) await fs.writeFile(path.join(root, 'scene one', name), crypto.createHash('sha256').update(`chunk ${i}`).digest());
  await fs.copyFile(path.join(here, 'fixtures/voxel/tiny.voxel.json'), path.join(root, 'collision', 'tiny.voxel.json'));
  await fs.copyFile(path.join(here, 'fixtures/voxel/tiny.voxel.bin'), path.join(root, 'collision', 'tiny.voxel.bin'));
  await fs.writeFile(path.join(root, 'cover #1.webp'), crypto.randomBytes(3001));
  await fs.writeFile(path.join(root, '.spark-tour-publish.json'), '{"version":2}');
  for (const folder of ['assets', '.vite', 'licenses']) await fs.mkdir(path.join(dist, folder), { recursive: true });
  await fs.writeFile(path.join(dist, 'index.html'), '<!doctype html><html><head><title>x</title></head><body><script type="module" src="./assets/viewer.js"></script></body></html>');
  await fs.writeFile(path.join(dist, 'assets/viewer.js'), '// Disposable runtime fixture');
  await fs.writeFile(path.join(dist, 'assets/worker.mjs'), 'export {};');
  await fs.writeFile(path.join(dist, 'licenses/LICENSE.txt'), 'Fixture license notice');
  await fs.writeFile(path.join(dist, '.vite/manifest.json'), JSON.stringify({ 'index.html': { file: 'assets/viewer.js', assets: ['assets/worker.mjs'] } }));
  const project = blankProject();
  project.title = 'Listing tour';
  project.cover = 'cover%20%231.webp'; // a reference is a URL: the file is `cover #1.webp`
  const scene = newScene('scene', 'Scene', 'scene one/scene.rad');
  scene.collider = 'collision/tiny.voxel.json';
  project.scenes = [scene];
  project.startScene = 'scene';
  const hosting = { assetBaseUrl: './', sceneUrls: {} };
  return { base, root, dist, cache, userData, project, hosting, sources: {}, chunkNames: names };
}

const tourOf = (t) => ({ root: t.root, project: t.project, hosting: t.hosting, sources: t.sources });

// Records every file opened for reading through node:fs streams (the hasher reads only this way).
function spyReads() {
  const original = nodeFs.createReadStream;
  const opened = [];
  nodeFs.createReadStream = function (file, ...rest) {
    opened.push(String(file));
    return original.call(this, file, ...rest);
  };
  return { opened, restore: () => { nodeFs.createReadStream = original; } };
}

async function walk(folder, prefix = '') {
  const out = [];
  for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
    if (entry.isDirectory()) out.push(...await walk(path.join(folder, entry.name), `${prefix}${entry.name}/`));
    else out.push(prefix + entry.name);
  }
  return out;
}

test('a 2,000-file tour is listed; scene chunks, collision pair and viewer point at their own files, with no copy in staging', async () => {
  const t = await makeTour();
  const listing = await runListing({ tour: tourOf(t), cache: t.cache, dist: t.dist });
  try {
    const byPath = new Map(listing.files.map((f) => [f.path, f]));
    assert.ok(listing.files.length > 2000, `${listing.files.length} files`);
    for (const name of t.chunkNames) {
      const entry = byPath.get(`scene one/${name}`);
      assert.ok(entry, name);
      assert.equal(entry.source, path.join(t.root, 'scene one', name));
      assert.equal(entry.generated, false);
      assert.equal(entry.size, 32);
    }
    for (const name of ['scene one/scene.rad', 'collision/tiny.voxel.json', 'collision/tiny.voxel.bin', 'cover #1.webp']) {
      assert.equal(byPath.get(name)?.source, path.join(t.root, ...name.split('/')), name);
    }
    assert.equal(byPath.get('assets/viewer.js').source, path.join(t.dist, 'assets/viewer.js'));
    assert.equal(byPath.get('assets/viewer.js').contentType, 'text/javascript');
    assert.equal(byPath.get('assets/worker.mjs').contentType, 'text/javascript');
    assert.equal(byPath.get('config/tour.json').contentType, 'application/json');
    assert.equal(byPath.get('cover #1.webp').contentType, 'image/webp');
    assert.equal(byPath.get('collision/tiny.voxel.bin').contentType, 'application/octet-stream');
    assert.equal(byPath.get('config/tour.json').generated, true);
    // Only what the export generates is in staging.
    const staged = await walk(listing.site);
    assert.ok(!staged.some((name) => name.startsWith('scene one/') || name.startsWith('collision/') || name.startsWith('assets/') || name.endsWith('.webp')), staged.join(', '));
    assert.deepEqual(staged.sort(), listing.files.filter((f) => f.generated).map((f) => f.path).sort());
    // The project's files are unchanged by linking and unlinking.
    assert.equal((await fs.readFile(path.join(t.root, 'collision/tiny.voxel.bin'))).length, (await fs.readFile(path.join(here, 'fixtures/voxel/tiny.voxel.bin'))).length);
    // Never listed.
    assert.ok(!byPath.has('Launch Tour.exe'));
    assert.ok(!byPath.has('.spark-tour-publish.json'));
  } finally {
    await listing.discard();
  }
  assert.deepEqual(await fs.readdir(t.cache), [], 'discard removes the staging folder');
});

test('the launcher, the publishing record and files the upload audit refuses are absent from the listing', async () => {
  const t = await makeTour({ chunks: 3 });
  const exporter = async (options) => {
    await exportTour(options);
    const site = options.destination;
    await fs.writeFile(path.join(site, 'Launch Tour.exe'), 'MZ');
    await fs.writeFile(path.join(site, '.spark-tour-publish.json'), '{}');
    await fs.mkdir(path.join(site, 'pages/p'), { recursive: true });
    await fs.writeFile(path.join(site, 'pages/p/server.pem'), 'key');
    await fs.writeFile(path.join(site, 'pages/p/.env'), 'A=1');
    await fs.writeFile(path.join(site, 'pages/p/page.html'), '<p>fine</p>');
  };
  const listing = await buildListing({ tour: tourOf(t), cache: t.cache, dist: t.dist, exporter });
  try {
    const names = listing.files.map((f) => f.path);
    for (const name of ['Launch Tour.exe', '.spark-tour-publish.json', 'pages/p/server.pem', 'pages/p/.env']) assert.ok(!names.includes(name), name);
    assert.ok(names.includes('pages/p/page.html'));
    assert.deepEqual(listing.flagged.map((f) => f.path).sort(), ['.spark-tour-publish.json', 'pages/p/.env', 'pages/p/server.pem']);
  } finally {
    await listing.discard();
  }
});

test('hashes are Cloudflare\'s: SHA-256 of base64 text and extension, 32 characters, in a worker thread and in a stream', async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'cf hash '));
  // Sizes around the stream's chunk size and not multiples of three.
  for (const size of [0, 1, 2, 3, 1024 * 1024 - 1, 1024 * 1024 + 1, 3 * 1024 * 1024 + 2]) {
    const bytes = crypto.randomBytes(size);
    const file = path.join(base, `f${size}.webp`);
    await fs.writeFile(file, bytes);
    const expected = crypto.createHash('sha256').update(bytes.toString('base64') + 'webp').digest('hex').slice(0, 32);
    assert.equal(assetHash(bytes, 'webp'), expected);
    const threaded = createHasher({ threads: 2 });
    try {
      const result = await threaded.hash(file, 'webp');
      assert.equal(result.hash, expected, `size ${size}`);
      assert.equal(result.size, size);
    } finally {
      await threaded.close();
    }
    assert.equal((await createHasher({ threads: 0 }).hash(file, 'webp')).hash, expected);
  }
  // The extension is part of the hash: same bytes, different name, different hash.
  assert.notEqual(assetHash(Buffer.from('x'), 'json'), assetHash(Buffer.from('x'), 'txt'));
});

test('a text file that looks like it holds a credential is flagged while it is hashed', async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'cf audit '));
  const fake = 'cfut_' + 'F'.repeat(36);
  await fs.writeFile(path.join(base, 'notes.json'), JSON.stringify({ note: fake }));
  await fs.writeFile(path.join(base, 'fine.json'), '{"ok":true}');
  await fs.writeFile(path.join(base, 'image.webp'), fake); // binary types are not scanned
  const cache = createHashCache({ userData: base, siteId: SITE_ID, hasher: createHasher({ threads: 0 }) });
  const entries = ['notes.json', 'fine.json', 'image.webp'].map((name) => ({ path: name, source: path.join(base, name) }));
  await cache.hashAll(entries);
  assert.deepEqual(entries.map((e) => e.flag), ['looks-private', '', '']);
});

test('the hash cache: a second listing reads no project file; one bubble change re-hashes only the generated files and changes two; a deleted cache costs one full read', async () => {
  const t = await makeTour({ chunks: 50 });
  const list = async () => {
    const listing = await buildListing({ tour: tourOf(t), cache: t.cache, dist: t.dist });
    await listing.add('config/site-publication.json', JSON.stringify({ format: 'spark-tour-site', version: 1, title: t.project.title, scene: t.project.scenes[0].viewpoints[0].name }));
    return listing;
  };
  const hashOnce = async (listing) => {
    const spy = spyReads();
    try {
      const cache = createHashCache({ userData: t.userData, siteId: SITE_ID, hasher: createHasher({ threads: 0 }) });
      const entries = listing.files.map((f) => ({ path: f.path, source: f.source }));
      const { hashed } = await cache.hashAll(entries);
      await cache.save();
      return { hashed, opened: spy.opened, hashes: new Map(entries.map((e) => [e.path, e.hash])) };
    } finally {
      spy.restore();
    }
  };
  const isProjectOrViewer = (file) => file.startsWith(t.root + path.sep) || file.startsWith(t.dist + path.sep);

  const first = await list();
  const one = await hashOnce(first);
  assert.equal(one.hashed.length, first.files.length, 'first time: every file is read');
  for (const f of first.files) assert.equal(one.hashes.get(f.path), assetHash(await fs.readFile(f.source), path.posix.extname(f.path).slice(1)), f.path);
  await first.discard();

  // Files written moments ago are not trusted yet (same clock tick); age them as a real tour's files are.
  const old = new Date(Date.now() - 60_000);
  for (const file of [...await walk(t.root), ...await walk(t.dist)]) {
    const full = nodeFs.existsSync(path.join(t.root, file)) ? path.join(t.root, file) : path.join(t.dist, file);
    await fs.utimes(full, old, old);
  }
  const fresh = await hashOnce(await list()); // re-hash after ageing: the cache now records settled times
  assert.ok(fresh.hashed.length > 0);

  const second = await list();
  const two = await hashOnce(second);
  assert.deepEqual(two.opened.filter(isProjectOrViewer), [], 'no project or viewer file is read');
  assert.deepEqual(new Set(two.hashed), new Set(second.files.filter((f) => f.generated).map((f) => f.path)), 'only generated files are read');
  assert.ok(two.hashed.length < 20, `${two.hashed.length} generated files`);
  await second.discard();

  // One bubble's text changes.
  t.project.scenes[0].viewpoints[0].name = 'Front door';
  const third = await list();
  const three = await hashOnce(third);
  assert.deepEqual(three.opened.filter(isProjectOrViewer), []);
  const changed = [...three.hashes].filter(([name, hash]) => two.hashes.get(name) !== hash).map(([name]) => name).sort();
  assert.deepEqual(changed, ['config/site-publication.json', 'config/tour.json']);
  await third.discard();

  // The cache deleted: one full read, and the same hashes.
  await fs.rm(cacheFile(t.userData, SITE_ID));
  const fourth = await list();
  const four = await hashOnce(fourth);
  assert.equal(four.hashed.length, fourth.files.length);
  assert.deepEqual([...four.hashes].sort(), [...three.hashes].sort());
  await fourth.discard();
});

test('a cached file whose size, time or inode changed is read again; a file written in the same second as its hash is not trusted', async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'cf cache '));
  const file = path.join(base, 'a.json');
  await fs.writeFile(file, '{"a":1}');
  const opened = [];
  const inner = createHasher({ threads: 0 });
  const hasher = { hash: (f, e, o) => { opened.push(f); return inner.hash(f, e, o); }, close: async () => {} };
  const run = async () => {
    const cache = createHashCache({ userData: base, siteId: SITE_ID, hasher });
    const entries = [{ path: 'a.json', source: file }];
    await cache.hashAll(entries);
    await cache.save();
    return entries[0].hash;
  };
  await run();
  await run();
  assert.equal(opened.length, 2, 'just written: not trusted, read again');
  const old = new Date(Date.now() - 60_000);
  await fs.utimes(file, old, old);
  await run();
  await run();
  assert.equal(opened.length, 3, 'settled: read once more, then trusted');
  // Same size, new content, time put back: the inode differs after an atomic replace.
  await fs.writeFile(`${file}.tmp`, '{"a":2}');
  await fs.rename(`${file}.tmp`, file);
  await fs.utimes(file, old, old);
  const changed = await run();
  assert.equal(opened.length, 4);
  assert.equal(changed, assetHash(Buffer.from('{"a":2}'), 'json'));
});
