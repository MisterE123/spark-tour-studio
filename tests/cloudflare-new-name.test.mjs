// Issue #51, "Change the name…": the same tour published again under a new name as a new site, its own addresses
// moved, then the old site removed or kept. Stand-in only; example.com-style hostnames only.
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
const { createPublishRun } = require('../desktop/publish-run.cjs');
const { cloudflareMethod } = require('../desktop/publish-methods/cloudflare.cjs');
const { createHasher } = require('../desktop/cloudflare/hash-cache.cjs');
const { createInventory } = require('../desktop/cloudflare/inventory.cjs');
const record = require('../desktop/publish-record.cjs');
const publishStatus = require('../desktop/publish-status.cjs');

const standIn = await startStandIn({ minPartSize: 16 * 1024 });
guardForeignWrites(standIn, test);
test.after(() => standIn.close());

function sogArchive(bytes, seed) {
  const files = Object.fromEntries(Object.entries(sogLodFixture().files).filter(([n]) => n.startsWith('0_0/')).map(([n, d]) => [n.slice(4), d]));
  const pad = new Uint8Array(bytes);
  pad.fill(seed % 256);
  return Buffer.from(zipSync({ ...files, 'padding.bin': [pad, { level: 0 }] }));
}

async function setup({ big = 0 } = {}) {
  const acct = standIn.addAccount({ subdomain: `nn${crypto.randomBytes(3).toString('hex')}`, zones: ['example.com'] });
  const tok = standIn.addToken({ accounts: [acct.id] });
  const connection = fakeConnection({ token: tok.value, tokenId: tok.id, accountId: acct.id, accountName: 'A', network: standIn.network });
  const t = await makeTour({ chunks: 3 });
  const { newScene } = await import('../shared/project.mjs');
  for (let i = 0; i < big; i += 1) {
    await fs.mkdir(path.join(t.root, `big ${i}`), { recursive: true });
    await fs.writeFile(path.join(t.root, `big ${i}`, 'scan.sog'), sogArchive(150_000 + i * 1000, i + 1));
    t.project.scenes.push(newScene(`big${i}`, `Big ${i}`, `big ${i}/scan.sog`));
  }
  const method = cloudflareMethod({
    userData: t.userData,
    cloudflare: { connection, cache: path.join(t.userData, 'site-staging'), dist: t.dist, sleep: async () => {}, apiSleep: async () => {}, verifyTimeoutMs: 50, verifyEveryMs: 1, hasher: createHasher({ threads: 0 }), bigFileBytes: 100_000, partBytes: 16 * 1024, storageReadyMs: 0 },
  });
  const run = createPublishRun({ methods: new Map([['cloudflare', method]]) });
  const publish = (name, confirm = []) => run.now({ root: t.root, project: t.project, hosting: t.hosting, sources: {} }, { destination: 'cloudflare', setup: { name }, confirm });
  const place = async () => (await record.readRecord(t.root)).places.cloudflare;
  const a = standIn.accounts.get(acct.id);
  const worker = (name) => a.scripts.get(name);
  const domains = () => [...a.domains.values()].map((d) => `${d.hostname}->${d.service}`).sort();
  return { acct: a, tok, connection, t, method, run, publish, place, worker, domains };
}

const tagsOf = (s) => [...s.tags].sort();

test('happy path: a new site under the new name with this tour\'s marks, the record moves, the old site removed', async () => {
  const s = await setup();
  assert.equal((await s.publish('harbour-tour')).state, 'in-sync');
  const before = await s.place();
  const out = await s.publish('harbour-walk', ['new-name']);
  assert.equal(out.state, 'in-sync', JSON.stringify(out.problems));
  const after = await s.place();
  assert.equal(after.name, 'harbour-walk');
  assert.equal(after.siteId, before.siteId, 'the same tour: its publishing ID stays');
  assert.equal(after.address, `https://harbour-walk.${s.acct.subdomain}.workers.dev/`);
  assert.deepEqual(after.previous, { name: 'harbour-tour', address: before.address, siteId: before.siteId, accountId: s.acct.id, ownAddresses: [], recorded: '' });
  assert.deepEqual(tagsOf(s.worker('harbour-walk')), tagsOf(s.worker('harbour-tour')), 'the new Worker carries this tour\'s marks');
  assert.equal(after.pending, undefined);
  assert.deepEqual(after.versionIds, [after.last.versionId], 'only the new site\'s versions are the record\'s');
  // The panel learns of the old site from the record.
  const status = await publishStatus.status({ projectRoot: s.t.root, project: s.t.project, hosting: s.t.hosting, destination: 'cloudflare' });
  assert.deepEqual(status.previousSite, { name: 'harbour-tour', address: before.address, ownAddresses: [] });
  // Both sites are listed as this tour's.
  assert.deepEqual((await createInventory({ connection: s.connection }).list()).tours.map((t) => t.name).sort(), ['harbour-tour', 'harbour-walk']);
  // Remove the old site.
  assert.deepEqual(await s.method.oldSite({ root: s.t.root, how: 'remove' }), { state: 'removed', name: 'harbour-tour' });
  assert.equal(s.worker('harbour-tour'), undefined);
  assert.ok(s.worker('harbour-walk'));
  assert.equal((await s.place()).previous, undefined);
});

test('with large files: new storage for the new name; removing the old site removes only the old storage', async () => {
  const s = await setup({ big: 1 });
  assert.equal((await s.publish('mill-yard')).state, 'in-sync');
  assert.ok(s.acct.buckets.has('mill-yard-files'));
  const out = await s.publish('mill-walk', ['new-name']);
  assert.equal(out.state, 'in-sync', JSON.stringify(out.problems));
  assert.ok(s.acct.buckets.has('mill-walk-files'), 'a new bucket, marked for the new site');
  assert.equal((await s.place()).storage, 'mill-walk-files');
  const newKeys = [...s.acct.buckets.get('mill-walk-files').objects.keys()].sort();
  assert.equal(newKeys.filter((k) => k.startsWith('big/')).length, 1, 'the large file was sent again');
  assert.equal((await s.method.oldSite({ root: s.t.root, how: 'remove' })).state, 'removed');
  assert.ok(!s.acct.buckets.has('mill-yard-files'), 'the old site\'s storage went with it');
  assert.deepEqual([...s.acct.buckets.get('mill-walk-files').objects.keys()].sort(), newKeys, 'the new site\'s storage is untouched');
});

test('an own address moves to the new site and stays the link; Keep both leaves the old site online', async () => {
  const s = await setup();
  await s.publish('harbour-tour');
  assert.equal((await s.method.setOwnAddress({ root: s.t.root, address: 'tour.example.com' })).state, 'attached');
  const out = await s.publish('harbour-walk', ['new-name']);
  assert.equal(out.state, 'in-sync');
  assert.deepEqual(out.links, [{ kind: 'web', address: 'https://tour.example.com/', button: 'copy-link' }]);
  assert.deepEqual(s.domains(), ['tour.example.com->harbour-walk']);
  assert.equal((await s.place()).ownAddress, 'https://tour.example.com/');
  assert.deepEqual((await s.place()).previous.ownAddresses, []);
  assert.deepEqual(await s.method.oldSite({ root: s.t.root, how: 'keep' }), { state: 'kept' });
  assert.ok(s.worker('harbour-tour').subdomain.enabled, 'the old link keeps working');
  assert.equal((await s.place()).previous, undefined);
});

test('an own address that cannot move is named, the old site is not removed until it has moved', async () => {
  const s = await setup();
  await s.publish('harbour-tour');
  await s.method.setOwnAddress({ root: s.t.root, address: 'pier.example.com' });
  standIn.switches.serverError({ method: 'PUT', path: /\/workers\/domains$/ }, 200);
  const out = await s.publish('harbour-walk', ['new-name']);
  assert.equal(out.state, 'in-sync');
  assert.deepEqual((await s.place()).previous.ownAddresses, ['pier.example.com']);
  assert.deepEqual(s.domains(), ['pier.example.com->harbour-tour'], 'put back on the old site, never lost');
  assert.equal((await s.place()).ownAddress, '');
  const refused = await s.method.oldSite({ root: s.t.root, how: 'remove' });
  assert.equal(refused.state, 'addresses-left');
  assert.ok(s.worker('harbour-tour'), 'nothing deleted');
  standIn.switches.clear();
  assert.equal((await s.method.oldSite({ root: s.t.root, how: 'move' })).state, 'moved');
  assert.deepEqual(s.domains(), ['pier.example.com->harbour-walk']);
  assert.equal((await s.place()).ownAddress, 'https://pier.example.com/');
  assert.equal((await s.method.oldSite({ root: s.t.root, how: 'remove' })).state, 'removed');
});

test('a name that holds something else, or another tour, is refused; nothing is written there', async () => {
  const s = await setup();
  await s.publish('harbour-tour');
  standIn.addWorker(s.acct.id, 'shop', {});
  const out = await s.publish('shop', ['new-name']);
  assert.equal(out.state, 'failed');
  assert.ok(out.problems.some((p) => p.code === 'holds-something-else'), JSON.stringify(out.problems));
  assert.equal((await s.place()).name, 'harbour-tour');
  const check = await s.method.checkSetup({ setup: { name: 'shop' }, place: await s.place() });
  assert.equal(check.state, 'holds-something-else');
});

test('stopped after the new Worker is made: the record still points at the old site, the attempt is noted, trying again finishes it', async () => {
  const s = await setup();
  await s.publish('harbour-tour');
  const before = await s.place();
  // Stop as soon as the new Worker exists (its first deployment).
  let stopped = false;
  standIn.switches.after(() => { stopped = true; s.run.stop?.(); }, { method: 'PUT', path: /\/workers\/scripts\/harbour-walk$/ });
  const out = await s.publish('harbour-walk', ['new-name']);
  assert.ok(stopped);
  assert.notEqual(out.state, 'in-sync');
  const mid = await s.place();
  assert.equal(mid.name, 'harbour-tour', 'the project does not point at a half-made site');
  assert.equal(mid.address, before.address);
  assert.equal(mid.pending.name, 'harbour-walk');
  assert.equal(mid.pending.siteId, before.siteId);
  assert.ok(s.worker('harbour-walk'));
  assert.ok(s.worker('harbour-walk').tags.includes(`site-${before.siteId}`), 'no unmarked Worker left behind');
  // The name now holds this tour: trying again continues it.
  assert.equal((await s.method.checkSetup({ setup: { name: 'harbour-walk' }, place: mid })).state, 'holds-this-tour');
  const again = await s.publish('harbour-walk', ['new-name']);
  assert.equal(again.state, 'in-sync', JSON.stringify(again.problems));
  assert.equal((await s.place()).name, 'harbour-walk');
  assert.equal((await s.place()).previous.name, 'harbour-tour');
});

test('stopped before the new Worker exists: nothing changes but the note; the old site stays the tour', async () => {
  const s = await setup();
  await s.publish('harbour-tour');
  standIn.switches.after(() => s.run.stop?.(), { method: 'POST', path: /\/workers\/scripts\/harbour-walk\/assets-upload-session$/ });
  const out = await s.publish('harbour-walk', ['new-name']);
  assert.notEqual(out.state, 'in-sync');
  assert.equal((await s.place()).name, 'harbour-tour');
  assert.equal(s.worker('harbour-walk'), undefined);
});

test('the old site lost this tour\'s marks before the delete: refused, nothing deleted', async () => {
  const s = await setup();
  await s.publish('harbour-tour');
  await s.publish('harbour-walk', ['new-name']);
  const old = s.worker('harbour-tour');
  old.tags = ['production'];
  const before = standIn.requests.length;
  const out = await s.method.oldSite({ root: s.t.root, how: 'remove' });
  assert.equal(out.state, 'refused');
  assert.ok(s.worker('harbour-tour'), 'not deleted');
  assert.ok(!standIn.requests.slice(before).some((r) => r.method === 'DELETE'), 'no delete was sent');
  assert.equal((await s.place()).previous, undefined, 'Studio forgets it: it is no longer this tour');
  // Another tour's marks (a different siteId) are refused the same way.
  const s2 = await setup();
  await s2.publish('quay-tour');
  await s2.publish('quay-walk', ['new-name']);
  s2.worker('quay-tour').tags = ['3dgs-studio', 'site-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'];
  assert.equal((await s2.method.oldSite({ root: s2.t.root, how: 'remove' })).state, 'refused');
  assert.ok(s2.worker('quay-tour'));
  standIn.foreignWrites.splice(0);
});

test('the new site does not show this version yet: the record stays on the old site; trying again finishes', async () => {
  const s = await setup();
  await s.publish('harbour-tour');
  standIn.switches.answer(404, { host: /^harbour-walk\./, path: '/config/site-publication.json' }, 1000, 'Not found');
  const out = await s.publish('harbour-walk', ['new-name']);
  standIn.switches.clear();
  assert.equal(out.state, 'problem');
  assert.equal(out.problems[0].code, 'not-showing');
  assert.equal((await s.place()).name, 'harbour-tour', 'not pointed at a site that does not show the tour');
  assert.equal((await s.place()).pending.name, 'harbour-walk');
  const again = await s.publish('harbour-walk', ['new-name']);
  assert.equal(again.state, 'in-sync', JSON.stringify(again.problems));
  assert.equal((await s.place()).name, 'harbour-walk');
});

test('stopped after the new Worker is made, then left: it is offered as a leftover and removed only on its evidence', async () => {
  const s = await setup();
  await s.publish('harbour-tour');
  standIn.switches.after(() => s.run.stop?.(), { method: 'PUT', path: /\/workers\/scripts\/harbour-walk$/ });
  await s.publish('harbour-walk', ['new-name']);
  assert.equal((await publishStatus.status({ projectRoot: s.t.root, project: s.t.project, hosting: s.t.hosting, destination: 'cloudflare' })).renaming.name, 'harbour-walk');
  const found = await s.method.leftovers(s.t.root, { name: 'harbour-tour' });
  assert.deepEqual(found.items.map((i) => [i.kind, i.name, i.state]), [['worker', 'harbour-walk', 'removable']]);
  await s.method.removeLeftovers(s.t.root, { name: 'harbour-tour' });
  assert.equal(s.worker('harbour-walk'), undefined);
  assert.ok(s.worker('harbour-tour'), 'the tour itself is untouched');
  assert.equal((await s.place()).name, 'harbour-tour');
  assert.equal((await publishStatus.status({ projectRoot: s.t.root, project: s.t.project, hosting: s.t.hosting, destination: 'cloudflare' })).renaming, undefined, 'dropped: nothing pending any more');
});

test('a noted new name that does not show yet: status says so; Check again looks at the new address and switches without sending', async () => {
  const s = await setup();
  await s.publish('harbour-tour');
  const before = await s.place();
  standIn.switches.answer(404, { host: /^harbour-walk\./, path: '/config/site-publication.json' }, 1000, 'Not found');
  await s.publish('harbour-walk', ['new-name']);
  const newAddress = `https://harbour-walk.${s.acct.subdomain}.workers.dev/`;
  const status = () => publishStatus.status({ projectRoot: s.t.root, project: s.t.project, hosting: s.t.hosting, destination: 'cloudflare' });
  assert.deepEqual((await status()).renaming, { name: 'harbour-walk', address: newAddress });
  assert.equal((await s.place()).pending.staged.address, newAddress);
  // Still not showing: nothing changes.
  const still = await s.method.checkLive(s.t.root);
  assert.equal(still.state, 'problem');
  assert.equal(still.problems[0].values.address, newAddress);
  assert.equal((await s.place()).name, 'harbour-tour');
  // Now it shows: the record switches, the old site is noted, nothing is sent again.
  standIn.switches.clear();
  const writes = standIn.requests.filter((r) => r.method !== 'GET' && r.host === 'api.cloudflare.com').length;
  const done = await s.method.checkLive(s.t.root);
  assert.equal(done.state, 'in-sync');
  assert.equal(standIn.requests.filter((r) => r.method !== 'GET' && r.host === 'api.cloudflare.com').length, writes, 'no upload, no deployment');
  const after = await s.place();
  assert.equal(after.name, 'harbour-walk');
  assert.equal(after.address, newAddress);
  assert.equal(after.pending, undefined);
  assert.equal(after.previous.address, before.address);
  assert.equal(after.last.versionId, s.worker('harbour-walk').deployments.at(-1).versions[0].version_id);
  assert.equal((await status()).renaming, undefined);
  assert.equal((await status()).previousSite.address, before.address);
});
