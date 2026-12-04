// Windows path handling, checked on any operating system (path.win32 where the code takes a path module): the names
// sent to Cloudflare are '/'-separated whatever the OS, a Windows-style name never reaches the manifest, and test
// fixtures turn file URLs into paths with fileURLToPath (a URL's pathname is wrong on Windows: "/C:/…", "%20").
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { makeTour } from './cloudflare-tour-fixture.mjs';

const require = createRequire(import.meta.url);
const { toName, validSitePath } = require('../desktop/site-paths.cjs');
const { manifestOf } = require('../desktop/cloudflare/workers-host.cjs');
const { buildListing } = require('../desktop/publish-listing.cjs');
const { objectKey } = require('../desktop/cloudflare/storage.cjs');
const HASH = '0123456789abcdef0123456789abcdef';

test('a staged Windows file becomes a forward-slash published path, and the manifest key is "/" + that path', () => {
  const site = 'C:\\Users\\Tour Author\\AppData\\Roaming\\Studio\\site-staging\\publish-ab12\\site';
  const files = [
    'scene one\\chunks\\c0001.radc', 'cover #1.webp', 'config\\tour.json', 'index.html', 'assets\\viewer.js', 'Scènes\\Église\\nef.sog',
  ].map((relative) => ({ path: toName(site, path.win32.join(site, relative), path.win32), hash: HASH, size: 1 }));
  assert.deepEqual(files.map((f) => f.path), ['scene one/chunks/c0001.radc', 'cover #1.webp', 'config/tour.json', 'index.html', 'assets/viewer.js', 'Scènes/Église/nef.sog']);
  for (const f of files) assert.ok(validSitePath(f.path), f.path);
  assert.deepEqual(Object.keys(manifestOf(files)), ['/scene one/chunks/c0001.radc', '/cover #1.webp', '/config/tour.json', '/index.html', '/assets/viewer.js', '/Scènes/Église/nef.sog']);
  // A different drive letter case, as Windows may report it, gives the same name.
  assert.equal(toName('c:\\stage\\site', 'C:\\stage\\site\\a\\b.webp', path.win32), 'a/b.webp');
  // Storage keys take the last segment of the published path.
  assert.equal(objectKey(HASH, 'big scene/scan.sog'), `big/${HASH}/scan.sog`);
});

test('a Windows-style or escaping name never reaches Cloudflare', () => {
  for (const bad of ['scene one\\c.radc', 'C:/x.webp', 'c:x', '/abs.webp', '../up.webp', 'a/../b', 'a//b', './a', 'a/', '', 'tab\there']) {
    assert.equal(validSitePath(bad), false, JSON.stringify(bad));
    assert.throws(() => manifestOf([{ path: bad, hash: HASH, size: 1 }]), (e) => e.publishCode === 'unexpected' || e.code === 'unexpected', JSON.stringify(bad));
  }
  assert.throws(() => objectKey(HASH, 'scene\\big.sog'));
});

test('file URLs become paths with fileURLToPath, never with .pathname', () => {
  const url = new URL('file:///C:/Users/Tour%20Author/project/LICENSE');
  assert.equal(url.pathname, '/C:/Users/Tour%20Author/project/LICENSE', 'what .pathname gives on Windows: unusable');
  assert.equal(fileURLToPath(url, { windows: true }), 'C:\\Users\\Tour Author\\project\\LICENSE');
});

test('the listing built on this computer has only clean published paths, and they are the manifest keys', async () => {
  const t = await makeTour({ chunks: 5 });
  const listing = await buildListing({ tour: { root: t.root, project: t.project, hosting: t.hosting, sources: {} }, cache: t.cache, dist: t.dist });
  try {
    assert.ok(listing.files.length > 5);
    for (const f of listing.files) assert.ok(validSitePath(f.path), f.path);
    const keys = Object.keys(manifestOf(listing.files.map((f) => ({ ...f, hash: HASH }))));
    assert.deepEqual(keys, listing.files.map((f) => '/' + f.path));
    assert.ok(keys.includes('/cover #1.webp'), 'a name with a space and # stays as it is');
    assert.ok(keys.some((k) => k.startsWith('/scene one/')), 'folders are joined with /');
    for (const f of listing.files) await fs.access(f.source);
  } finally {
    await listing.discard();
    await fs.rm(t.base, { recursive: true, force: true });
  }
});
