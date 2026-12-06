// Plan CF12: an own address on a domain that is on Cloudflare. Attach, pending, ready; the two refusals;
// a token Cloudflare refuses; change; remove; take down and put back online; delete. Stand-in only: no
// test contacts Cloudflare. Hostnames are example.com-style only.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { startStandIn, guardForeignWrites } from './stand-in/cloudflare.mjs';
import { makeTour, fakeConnection } from './cloudflare-tour-fixture.mjs';

const require = createRequire(import.meta.url);
const { createPublishRun } = require('../desktop/publish-run.cjs');
const { cloudflareMethod } = require('../desktop/publish-methods/cloudflare.cjs');
const { createHasher } = require('../desktop/cloudflare/hash-cache.cjs');
const { createClient } = require('../desktop/cloudflare/api.cjs');
const { createInventory } = require('../desktop/cloudflare/inventory.cjs');
const { createTakenDown } = require('../desktop/cloudflare/taken-down.cjs');
const { hostnameOf, domainOf } = require('../desktop/cloudflare/own-address.cjs');
const record = require('../desktop/publish-record.cjs');
const publishStatus = require('../desktop/publish-status.cjs');
const links = require('../desktop/cloudflare/links.cjs');

const standIn = await startStandIn();
guardForeignWrites(standIn, test);
test.after(() => standIn.close());
test.afterEach(() => { standIn.ownAddressesWait = false; });

const OLD_TOKEN = ['workers_scripts', 'workers_r2', 'account_settings']; // what a token made by Studio 1.27.0 has

async function setup({ permissions, zones = ['example.com'], dnsRecords = [] } = {}) {
  const acct = standIn.addAccount({ subdomain: `own${Math.random().toString(36).slice(2, 8)}`, zones, dnsRecords });
  const tok = standIn.addToken({ accounts: [acct.id], ...(permissions ? { permissions } : {}) });
  const connection = fakeConnection({ token: tok.value, accountId: acct.id, accountName: 'Test account', network: standIn.network });
  const api = createClient({ token: tok.value, network: standIn.network });
  test.after(() => api.close());
  const t = await makeTour({ chunks: 3 });
  const method = cloudflareMethod({
    userData: t.userData,
    cloudflare: { connection, cache: path.join(t.userData, 'site-staging'), dist: t.dist, sleep: async () => {}, apiSleep: async () => {}, verifyTimeoutMs: 50, verifyEveryMs: 1, hasher: createHasher({ threads: 0 }) },
  });
  const publish = async (name = 'harbour-tour') => {
    const run = createPublishRun({ methods: new Map([['cloudflare', method]]) });
    const result = await run.now({ root: t.root, project: t.project, hosting: t.hosting, sources: {} }, { destination: 'cloudflare', setup: { name } });
    assert.equal(result.state, 'in-sync', JSON.stringify(result.problems));
  };
  const place = async () => (await record.readRecord(t.root)).places.cloudflare;
  const domains = () => [...standIn.accounts.get(acct.id).domains.values()];
  const writes = () => standIn.requests.filter((r) => r.path.includes('/workers/domains') && r.method !== 'GET');
  return { acct, tok, api, t, method, publish, place, domains, writes, connection };
}

test('the typed address: a hostname, or nothing Studio can attach', () => {
  assert.equal(hostnameOf('Tour.Example.com'), 'tour.example.com');
  assert.equal(hostnameOf(' https://tour.example.com/ '), 'tour.example.com');
  assert.equal(hostnameOf('example.com'), 'example.com');
  for (const bad of ['', 'tour', 'https://tour.example.com/path', 'tour.example.com:8443', 'user@tour.example.com', '192.0.2.1', 'a.b.workers.dev', 'x.pages.dev', 'tour..example.com', '-x.example.com', 'tour example.com']) {
    assert.equal(hostnameOf(bad), '', bad);
  }
  assert.equal(domainOf('tour.example.com'), 'example.com');
  assert.equal(domainOf('example.com'), 'example.com');
});

test('the token link asks for the three account permissions and no zone permission', () => {
  const keys = JSON.parse(new URL(links.tokenCreationLink()).searchParams.get('permissionGroupKeys'));
  assert.deepEqual(keys.map((k) => k.key), ['workers', 'workers_r2', 'account_settings']);
  assert.ok(!links.PERMISSIONS.some((p) => p.id === 'workers_routes'));
});

test('attach, pending, ready: the own address becomes the link, read from what Cloudflare lists', async () => {
  const s = await setup();
  await s.publish();
  standIn.ownAddressesWait = true;
  const attached = await s.method.setOwnAddress({ root: s.t.root, address: 'https://Tour.Example.com/' });
  assert.deepEqual(attached, { state: 'attached', hostname: 'tour.example.com', address: 'https://tour.example.com/', ready: false });
  const [domain] = s.domains();
  assert.equal(domain.hostname, 'tour.example.com');
  assert.equal(domain.service, 'harbour-tour');
  assert.equal(domain.previews_enabled, false, 'previews stay off on the own address too (README 8)');
  assert.equal((await s.place()).ownAddress, 'https://tour.example.com/');
  // Pending (K25): the link row is the own address, and the tour still works at workers.dev.
  let remote = await s.method.status({ place: await s.place() });
  assert.deepEqual(remote.ownAddresses, [{ hostname: 'tour.example.com', ready: false }]);
  const workersDev = (await s.place()).address;
  const live = createClient({ token: s.tok.value, network: standIn.network, verifyOrigins: [workersDev] });
  test.after(() => live.close());
  assert.equal((await live.fetchAddress(`${workersDev}config/site-publication.json`)).status, 200);
  // Cloudflare has set it up: ready.
  standIn.readyDomain('tour.example.com');
  remote = await s.method.status({ place: await s.place() });
  assert.deepEqual(remote.ownAddresses, [{ hostname: 'tour.example.com', ready: true }]);
  // Another computer: its record knows nothing of the own address; Cloudflare's list decides.
  const elsewhere = { ...(await s.place()), ownAddress: '' };
  const out = await publishStatus.status({ projectRoot: s.t.root, project: s.t.project, hosting: s.t.hosting, online: true, destination: 'cloudflare',
    localStatus: async () => ({ connected: true, publishedHere: true }), destinationStatus: async () => s.method.status({ place: elsewhere }) });
  assert.deepEqual(out.links, [{ kind: 'web', address: 'https://tour.example.com/', button: 'copy-link' }]);
  assert.deepEqual(out.ownAddresses, [{ hostname: 'tour.example.com', ready: true }]);
  assert.equal(out.workersAddress, workersDev);
  // Attaching the same address again changes nothing.
  const before = s.writes().length;
  assert.equal((await s.method.setOwnAddress({ root: s.t.root, address: 'tour.example.com' })).state, 'attached');
  assert.equal(s.writes().length, before);
});

test('refusals: a domain not in the account (K26), an address already used (K27), nothing written for either', async () => {
  const s = await setup({ dnsRecords: ['www.example.com'] });
  await s.publish();
  const notMine = await s.method.setOwnAddress({ root: s.t.root, address: 'tour.example.org' });
  assert.equal(notMine.state, 'not-in-account');
  assert.equal(notMine.domain, 'example.org');
  // Already attached to another Worker of the account: refused before any write (Attach is a PUT).
  await standIn.addWorker(s.acct.id, 'shop', {});
  const acct = standIn.accounts.get(s.acct.id);
  acct.domains.set('d-shop', { id: 'd-shop', hostname: 'shop.example.com', service: 'shop', environment: 'production', zone_id: acct.zones[0].id, zone_name: 'example.com' });
  const before = s.writes().length;
  const used = await s.method.setOwnAddress({ root: s.t.root, address: 'shop.example.com' });
  assert.deepEqual([used.state, used.hostname], ['in-use', 'shop.example.com']);
  assert.equal(s.writes().length, before, 'no PUT reached Cloudflare');
  assert.equal(acct.domains.get('d-shop').service, 'shop', 'the other Worker keeps its address');
  // A hostname with a DNS record of the owner's: Cloudflare refuses the attach.
  const record = await s.method.setOwnAddress({ root: s.t.root, address: 'www.example.com' });
  assert.equal(record.state, 'in-use');
  assert.equal(s.domains().filter((d) => d.service === 'harbour-tour').length, 0);
  assert.equal((await s.place()).ownAddress, '');
  // Not an address at all.
  assert.equal((await s.method.setOwnAddress({ root: s.t.root, address: 'https://tour.example.com/x' })).state, 'not-valid');
});

test('a token made by Studio 1.27.0 attaches an own address (as on the owner\'s account, 5 December 2026)', async () => {
  const s = await setup({ permissions: OLD_TOKEN });
  await s.publish();
  assert.equal((await s.method.setOwnAddress({ root: s.t.root, address: 'old-token.example.com' })).state, 'attached');
  assert.equal((await s.method.removeOwnAddress({ root: s.t.root, address: 'old-token.example.com' })).state, 'removed');
});

test('Cloudflare refusing the token (403): said plainly, no permission named, Cloudflare\'s answer kept; the tour is unchanged', async () => {
  const s = await setup();
  await s.publish();
  standIn.tokens.get(s.tok.value).refuseDomains = true;
  const out = await s.method.setOwnAddress({ root: s.t.root, address: 'tour.example.com' });
  assert.equal(out.state, 'not-allowed');
  assert.equal(out.lacks, undefined, 'no permission is named');
  assert.match(out.technical, /403/);
  assert.ok(!JSON.stringify(out).includes(s.tok.value));
  assert.equal(s.domains().length, 0);
  assert.equal((await s.place()).ownAddress, '');
  // Status still works and simply lists no own address.
  assert.deepEqual((await s.method.status({ place: await s.place() })).ownAddresses, []);
});

test('change: attach the new address, then detach the old one; if that fails, the new one stands and the old is named', async () => {
  const s = await setup();
  await s.publish();
  await s.method.setOwnAddress({ root: s.t.root, address: 'tour.example.com' });
  const changed = await s.method.setOwnAddress({ root: s.t.root, address: 'harbour.example.com', replace: 'tour.example.com' });
  assert.equal(changed.state, 'attached');
  assert.equal(changed.notRemoved, undefined);
  assert.deepEqual(s.domains().map((d) => d.hostname), ['harbour.example.com']);
  // The order: the PUT for the new one before the DELETE of the old one.
  const order = s.writes().slice(-2).map((r) => r.method);
  assert.deepEqual(order, ['PUT', 'DELETE']);
  // The detach fails: the new address stands, the old one is reported.
  standIn.switches.serverError({ method: 'DELETE', path: /\/workers\/domains\// }, 20);
  const half = await s.method.setOwnAddress({ root: s.t.root, address: 'quay.example.com', replace: 'harbour.example.com' });
  standIn.switches.clear();
  assert.equal(half.state, 'attached');
  assert.equal(half.notRemoved, 'harbour.example.com');
  assert.deepEqual(s.domains().map((d) => d.hostname).sort(), ['harbour.example.com', 'quay.example.com']);
  assert.equal((await s.place()).ownAddress, 'https://quay.example.com/');
  // A refused attach detaches nothing.
  const refused = await s.method.setOwnAddress({ root: s.t.root, address: 'tour.example.org', replace: 'quay.example.com' });
  assert.equal(refused.state, 'not-in-account');
  assert.ok(s.domains().some((d) => d.hostname === 'quay.example.com'));
});

test('remove: the workers.dev address is the link again', async () => {
  const s = await setup();
  await s.publish();
  await s.method.setOwnAddress({ root: s.t.root, address: 'tour.example.com' });
  const removed = await s.method.removeOwnAddress({ root: s.t.root, address: 'tour.example.com' });
  assert.equal(removed.state, 'removed');
  assert.equal(removed.address, (await s.place()).address);
  assert.equal(s.domains().length, 0);
  assert.equal((await s.place()).ownAddress, '');
  const out = await publishStatus.status({ projectRoot: s.t.root, project: s.t.project, hosting: s.t.hosting, online: true, destination: 'cloudflare',
    localStatus: async () => ({ connected: true, publishedHere: true }), destinationStatus: async () => s.method.status({ place: await s.place() }) });
  assert.deepEqual(out.links, [{ kind: 'web', address: (await s.place()).address, button: 'copy-link' }]);
  assert.deepEqual(out.ownAddresses, []);
});

test('never detaches or changes a domain of a Worker without this tour\'s marks', async () => {
  const s = await setup();
  await s.publish();
  await standIn.addWorker(s.acct.id, 'shop', {});
  const acct = standIn.accounts.get(s.acct.id);
  acct.domains.set('d-shop', { id: 'd-shop', hostname: 'shop.example.com', service: 'shop', environment: 'production', zone_id: acct.zones[0].id, zone_name: 'example.com' });
  // Remove with the other Worker's hostname: it is not listed for this tour's Worker, so nothing is deleted.
  const out = await s.method.removeOwnAddress({ root: s.t.root, address: 'shop.example.com' });
  assert.equal(out.state, 'removed');
  assert.ok(acct.domains.has('d-shop'));
  // The tour's Worker lost its marks (someone changed its tags): no attach, no detach.
  await s.method.setOwnAddress({ root: s.t.root, address: 'tour.example.com' });
  const worker = acct.scripts.get('harbour-tour');
  const tags = worker.tags;
  worker.tags = ['production'];
  const before = s.writes().length;
  assert.equal((await s.method.setOwnAddress({ root: s.t.root, address: 'other.example.com' })).state, 'unexpected');
  assert.equal((await s.method.removeOwnAddress({ root: s.t.root, address: 'tour.example.com' })).state, 'unexpected');
  assert.equal(s.writes().length, before);
  worker.tags = tags;
  // Ownership is proved again before every write: one settings read right before each PUT and DELETE.
  await s.method.removeOwnAddress({ root: s.t.root, address: 'tour.example.com' });
  const requests = standIn.requests;
  for (let i = 0; i < requests.length; i++) {
    const r = requests[i];
    if (r.path.includes('/workers/domains') && (r.method === 'PUT' || r.method === 'DELETE') && r.status === 200) {
      assert.match(requests[i - 1].path, /\/workers\/scripts\/harbour-tour\/settings$/, `${r.method} right after the ownership check`);
    }
  }
  // Only the domain routes and nothing of zones or DNS.
  assert.ok(!requests.some((r) => /\/zones\b|dns_records/.test(r.path)));
});

test('take down detaches the own address and put back online attaches it again; delete detaches it', async () => {
  const s = await setup();
  await s.publish();
  await s.method.setOwnAddress({ root: s.t.root, address: 'pier.example.com' });
  const inventory = createInventory({ connection: s.connection, takenDown: createTakenDown() });
  const listed = await inventory.list();
  assert.deepEqual(listed.tours[0].ownAddresses, ['pier.example.com']);
  const down = await inventory.act('harbour-tour', 'take-down');
  assert.deepEqual(down, { done: true, how: 'take-down', ownAddresses: ['pier.example.com'] });
  assert.equal(s.domains().length, 0);
  const verifier = createClient({ token: s.tok.value, network: standIn.network, verifyOrigins: ['https://pier.example.com'] });
  test.after(() => verifier.close());
  assert.equal((await verifier.fetchAddress('https://pier.example.com/')).status, 404, 'off the internet at the own address too');
  const back = await inventory.act('harbour-tour', 'online');
  assert.deepEqual(back, { done: true, how: 'online', ownAddresses: ['pier.example.com'] });
  assert.deepEqual(s.domains().map((d) => d.hostname), ['pier.example.com']);
  // Taken down again; meanwhile another Worker took the hostname: it is not taken back.
  await inventory.act('harbour-tour', 'take-down');
  await standIn.addWorker(s.acct.id, 'shop', {});
  const acct = standIn.accounts.get(s.acct.id);
  acct.domains.set('d-shop', { id: 'd-shop', hostname: 'pier.example.com', service: 'shop', environment: 'production', zone_id: acct.zones[0].id, zone_name: 'example.com' });
  const again = await inventory.act('harbour-tour', 'online');
  assert.deepEqual(again, { done: true, how: 'online', notAttached: ['pier.example.com'] });
  assert.equal(acct.domains.get('d-shop').service, 'shop');
  acct.domains.delete('d-shop');
  // Delete completely: the own address is detached first.
  await s.method.setOwnAddress({ root: s.t.root, address: 'quay.example.com' });
  const gone = await inventory.act('harbour-tour', 'delete', { confirmName: 'harbour-tour' });
  assert.equal(gone.done, true);
  assert.deepEqual(gone.ownAddresses, ['quay.example.com']);
  assert.equal(s.domains().length, 0);
});

test('take down with a token that cannot detach changes nothing', async () => {
  const s = await setup();
  await s.publish();
  await s.method.setOwnAddress({ root: s.t.root, address: 'tour.example.com' });
  standIn.tokens.get(s.tok.value).refuseDomains = true;
  const inventory = createInventory({ connection: s.connection });
  await assert.rejects(inventory.act('harbour-tour', 'take-down'));
  assert.equal(standIn.accounts.get(s.acct.id).scripts.get('harbour-tour').subdomain.enabled, true, 'workers.dev still on');
  assert.equal(s.domains().length, 1);
});
