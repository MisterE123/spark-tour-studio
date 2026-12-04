// K53, Delete earlier versions: the storage line is always there (its size, none, or that Studio cannot tell), and
// after a put back (the version online is not the newest) the newer versions are named as deleted too, and the
// version online stays. The desktop side: the version online is never deleted, newer ones are. Stand-in for that.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire, registerHooks } from 'node:module';
import { startStandIn, guardForeignWrites } from './stand-in/cloudflare.mjs';
import { makeTour, fakeConnection } from './cloudflare-tour-fixture.mjs';

registerHooks({ resolve(specifier, context, next) {
  if (/^\.\/[\w-]+$/.test(specifier) && context.parentURL?.includes('/src/')) return next(specifier + '.ts', context);
  return next(specifier, context);
} });
const cf = await import('../src/cloudflare-panel-text.ts');
const require = createRequire(import.meta.url);
const { createPublishRun } = require('../desktop/publish-run.cjs');
const { cloudflareMethod } = require('../desktop/publish-methods/cloudflare.cjs');
const { createHasher } = require('../desktop/cloudflare/hash-cache.cjs');
const { createInventory } = require('../desktop/cloudflare/inventory.cjs');
const record = require('../desktop/publish-record.cjs');

test('the storage line: its size, none, or not known; never left out', () => {
  const sized = cf.deleteVersions(2, 'Harbour tour', 98.2e6);
  assert.match(sized.body, /98\.2 MB of files in storage that only they used are deleted\./);
  const none = cf.deleteVersions(2, 'Harbour tour', 0);
  assert.match(none.body, /They keep no files in storage of their own\./);
  const unknown = cf.deleteVersions(2, 'Harbour tour', undefined);
  assert.match(unknown.body, /Studio cannot tell their size now\./);
  for (const c of [sized, none, unknown]) {
    assert.equal(c.title, 'Delete the 2 earlier versions of "Harbour tour"?');
    assert.match(c.body, /^The tour online stays as it is\. You will no longer be able to put those versions back\. .+ This can't be undone\.$/);
    assert.ok(!/\{[a-z ]+\}/.test(c.title + c.body), c.body);
  }
});

test('after a put back: "other" versions, the newer ones named, the version online stays', () => {
  const one = cf.deleteVersions(2, 'Harbour tour', 5e6, 1);
  assert.equal(one.title, 'Delete the 2 other versions of "Harbour tour"?');
  assert.match(one.body, /^The version online, which was put back, stays as it is\. The 1 newer version is deleted with the older ones\./);
  assert.match(one.body, /5 MB of files in storage/);
  const two = cf.deleteVersions(3, 'Harbour tour', undefined, 2);
  assert.match(two.body, /The 2 newer versions are deleted with the older ones\./);
  assert.match(two.body, /Studio cannot tell their size now\./);
  assert.doesNotMatch(two.body, /The tour online stays/);
});

const standIn = await startStandIn();
guardForeignWrites(standIn, test);
test.after(() => standIn.close());

test('put back the first of three, then delete: the version online stays, both newer ones go; the list says so first', async () => {
  const t = await makeTour({ chunks: 4 });
  const acct = standIn.addAccount({ subdomain: `dv${Math.random().toString(36).slice(2, 8)}` });
  const tok = standIn.addToken({ accounts: [acct.id] });
  const connection = fakeConnection({ token: tok.value, accountId: acct.id, accountName: 'A', network: standIn.network });
  const method = cloudflareMethod({ userData: t.userData, cloudflare: {
    connection, cache: path.join(t.userData, 'site-staging'), dist: t.dist, sleep: async () => {}, apiSleep: async () => {},
    verifyTimeoutMs: 50, verifyEveryMs: 1, hasher: createHasher({ threads: 0 }) } });
  const run = createPublishRun({ methods: new Map([['cloudflare', method]]) });
  const ids = [];
  for (const title of ['One', 'Two', 'Three']) {
    t.project.title = title;
    const r = await run.now({ root: t.root, project: t.project, hosting: t.hosting, sources: {} }, { destination: 'cloudflare', setup: { name: 'back-tour' } });
    assert.equal(r.state, 'in-sync', JSON.stringify(r.problems));
    ids.push((await record.readRecord(t.root)).places.cloudflare.last.versionId);
  }
  assert.equal((await run.putBack(ids[0], { destination: 'cloudflare', root: t.root })).state, 'earlier-published');
  // The panel's list marks the version online; the list of tours counts the newer ones and knows the storage.
  const listed = await run.listPublishedVersions({ destination: 'cloudflare', root: t.root });
  assert.deepEqual(listed.versions.map((v) => v.live), [false, false, true]);
  const inventory = createInventory({ connection });
  const tours = await inventory.list();
  const tour = (tours.value?.tours || tours.tours).find((x) => x.name === 'back-tour');
  assert.equal(tour.earlierVersions, 2);
  assert.equal(tour.newerVersions, 2);
  const words = cf.deleteVersions(tour.earlierVersions, 'Three', tour.earlierStorageBytes, tour.newerVersions);
  assert.match(words.body, /The 2 newer versions are deleted/);
  assert.ok(/of files in storage|no files in storage|cannot tell/.test(words.body), words.body);
  const out = await method.deleteVersions({ root: t.root });
  assert.equal(out.kept, ids[0]);
  assert.deepEqual(out.deleted.sort(), [ids[1], ids[2]].sort());
  assert.equal(standIn.liveVersion(acct.id, 'back-tour').id, ids[0], 'the version online was never deleted');
});
