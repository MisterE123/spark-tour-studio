// Plan CF10: Your tours on Cloudflare. The list shows only Workers carrying Studio's marks, and each
// action touches only the marked Worker it names, through the connection. Stand-in only.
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
const { cloudflareHandlers } = require('../desktop/cloudflare/bridge.cjs');

const standIn = await startStandIn();
guardForeignWrites(standIn, test);
test.after(() => standIn.close());
const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

async function setup() {
  const acct = standIn.addAccount({ subdomain: `inv${Math.random().toString(36).slice(2, 8)}` });
  const tok = standIn.addToken({ accounts: [acct.id] });
  const state = { connected: true };
  const connection = fakeConnection({ token: tok.value, accountId: acct.id, accountName: 'Test account', network: standIn.network, connected: () => state.connected });
  const api = createClient({ token: tok.value, network: standIn.network });
  test.after(() => api.close());
  // Publishes a real Studio tour under `name` from its own project.
  const publish = async (name, title) => {
    const t = await makeTour({ chunks: 3 });
    t.project.title = title;
    const method = cloudflareMethod({
      userData: t.userData,
      cloudflare: { connection, cache: path.join(t.userData, 'site-staging'), dist: t.dist, sleep: async () => {}, apiSleep: async () => {}, verifyTimeoutMs: 50, verifyEveryMs: 1, hasher: createHasher({ threads: 0 }) },
    });
    const run = createPublishRun({ methods: new Map([['cloudflare', method]]) });
    const result = await run.now({ root: t.root, project: t.project, hosting: t.hosting, sources: {} }, { destination: 'cloudflare', setup: { name } });
    assert.equal(result.state, 'in-sync', JSON.stringify(result.problems));
  };
  // A Worker of other software: a module, any tags.
  const foreign = async (name, tags = []) => {
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify({ main_module: 'w.js', tags })], { type: 'application/json' }));
    form.append('w.js', new Blob(['export default {}'], { type: 'application/javascript+module' }), 'w.js');
    await api.request('PUT', `/accounts/${acct.id}/workers/scripts/${name}`, { form });
    const script = standIn.accounts.get(acct.id).scripts.get(name);
    script.tags = [...tags];
  };
  const inventory = createInventory({ connection });
  return { acct, tok, state, connection, api, publish, foreign, inventory, script: (name) => standIn.accounts.get(acct.id).scripts.get(name) };
}

test('lists exactly the Studio tours: not other software, not a forged tag, not a half-marked Worker', async () => {
  const s = await setup();
  await s.publish('harbour-tour', 'Harbour tour');
  await s.publish('mill-yard', 'Mill yard');
  await s.publish('old-quay', 'Old quay');
  await s.foreign('shop-site');
  await s.foreign('blog', ['production']);
  await s.foreign('forged', ['3dgs-studio', 'site-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee']);
  await s.foreign('half', ['3dgs-studio']);
  const listed = await s.inventory.list();
  assert.equal(listed.state, 'tours');
  assert.deepEqual(listed.tours.map((t) => t.name).sort(), ['harbour-tour', 'mill-yard', 'old-quay']);
  assert.deepEqual(listed.workers, { count: 7, mine: 3, limit: 100 });
  const harbour = listed.tours.find((t) => t.name === 'harbour-tour');
  assert.equal(harbour.title, 'Harbour tour');
  assert.equal(harbour.online, true);
  assert.equal(harbour.address, `https://harbour-tour.${s.acct.subdomain}.workers.dev/`);
  assert.equal(harbour.earlierVersions, 0);
  assert.ok(harbour.files > 3 && harbour.publishedAt);
  assert.equal(listed.account.name, 'Test account');
  assert.ok(!JSON.stringify(listed).includes(s.tok.value), 'no token in the list');
});

test('a Worker whose version file names another tour is not listed', async () => {
  const s = await setup();
  await s.publish('harbour-tour', 'Harbour tour');
  await s.publish('copycat', 'Copycat');
  // Give copycat harbour-tour's site tag: its own messages and version file no longer agree with it.
  const harbourTags = s.script('harbour-tour').tags;
  s.script('copycat').tags = [...harbourTags];
  const listed = await s.inventory.list();
  assert.deepEqual(listed.tours.map((t) => t.name), ['harbour-tour']);
});

test('take down switches only the address off; put online switches it on; nothing else is written', async () => {
  const s = await setup();
  await s.publish('harbour-tour', 'Harbour tour');
  await s.foreign('shop-site');
  const versionsBefore = s.script('harbour-tour').versions.length;
  let from = standIn.requests.length;
  assert.deepEqual(await s.inventory.act('harbour-tour', 'take-down'), { done: true, how: 'take-down' });
  let writes = standIn.requests.slice(from).filter((r) => WRITES.has(r.method));
  assert.deepEqual(writes.map((r) => `${r.method} ${r.path}`), [`POST /client/v4/accounts/${s.acct.id}/workers/scripts/harbour-tour/subdomain`]);
  assert.equal(s.script('harbour-tour').subdomain.enabled, false);
  assert.equal(s.script('harbour-tour').versions.length, versionsBefore, 'versions stay');
  const listed = await s.inventory.list();
  assert.equal(listed.tours[0].online, false, 'listed as taken down');
  from = standIn.requests.length;
  assert.deepEqual(await s.inventory.act('harbour-tour', 'online'), { done: true, how: 'online' });
  writes = standIn.requests.slice(from).filter((r) => WRITES.has(r.method));
  assert.equal(writes.length, 1);
  assert.equal(s.script('harbour-tour').subdomain.enabled, true);
});

test('delete needs the typed name, is refused for anything without Studio marks, and leaves every other Worker', async () => {
  const s = await setup();
  await s.publish('harbour-tour', 'Harbour tour');
  await s.publish('mill-yard', 'Mill yard');
  await s.foreign('shop-site');
  await s.foreign('forged', ['3dgs-studio', 'site-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee']);
  let from = standIn.requests.length;
  assert.deepEqual(await s.inventory.act('harbour-tour', 'delete'), { done: false, reason: 'confirm' });
  assert.deepEqual(await s.inventory.act('harbour-tour', 'delete', { confirmName: 'harbour' }), { done: false, reason: 'confirm' });
  for (const name of ['shop-site', 'forged']) {
    for (const how of ['take-down', 'online', 'delete-versions']) assert.deepEqual(await s.inventory.act(name, how), { done: false, reason: 'not-studio' }, `${name} ${how}`);
    assert.deepEqual(await s.inventory.act(name, 'delete', { confirmName: name }), { done: false, reason: 'not-studio' });
  }
  assert.deepEqual(await s.inventory.act('../x', 'delete', { confirmName: '../x' }), { done: false, reason: 'not-found' });
  assert.deepEqual(await s.inventory.act('harbour-tour', 'rename'), { done: false, reason: 'not-found' });
  assert.equal(standIn.requests.slice(from).filter((r) => WRITES.has(r.method)).length, 0, 'no write before a confirmed, marked delete');
  from = standIn.requests.length;
  assert.deepEqual(await s.inventory.act('harbour-tour', 'delete', { confirmName: 'harbour-tour' }), { done: true, how: 'delete' });
  const writes = standIn.requests.slice(from).filter((r) => WRITES.has(r.method));
  assert.deepEqual(writes.map((r) => r.method + ' ' + r.path), [`DELETE /client/v4/accounts/${s.acct.id}/workers/scripts/harbour-tour`]);
  assert.equal(s.script('harbour-tour'), undefined);
  for (const name of ['mill-yard', 'shop-site', 'forged']) assert.ok(s.script(name), `${name} untouched`);
  assert.ok(!standIn.requests.some((r) => /billing|subscriptions/.test(r.path)), 'no billing endpoint');
});

test('delete earlier versions keeps the live version only', async () => {
  const s = await setup();
  await s.publish('harbour-tour', 'One');
  // Two more publishes of the same tour make earlier versions.
  const live = () => standIn.liveVersion(s.acct.id, 'harbour-tour').id;
  const script = s.script('harbour-tour');
  const form = () => { const f = new FormData(); f.append('metadata', new Blob([JSON.stringify({ keep_assets: true, annotations: script.versions[0].annotations })], { type: 'application/json' })); return f; };
  for (let i = 0; i < 2; i += 1) {
    const v = await s.api.request('POST', `/accounts/${s.acct.id}/workers/scripts/harbour-tour/versions`, { form: form() });
    await s.api.request('POST', `/accounts/${s.acct.id}/workers/scripts/harbour-tour/deployments`, { body: { strategy: 'percentage', versions: [{ version_id: v.id, percentage: 100 }] } });
  }
  assert.equal((await s.inventory.list()).tours[0].earlierVersions, 2);
  const kept = live();
  assert.deepEqual(await s.inventory.act('harbour-tour', 'delete-versions'), { done: true, how: 'delete-versions' });
  assert.deepEqual(script.versions.map((v) => v.id), [kept]);
  assert.equal((await s.inventory.list()).tours[0].earlierVersions, 0);
});

test('not connected: the connection state comes back and nothing is asked of Cloudflare', async () => {
  const s = await setup();
  s.state.connected = false;
  const from = standIn.requests.length;
  assert.equal((await s.inventory.list()).state, 'connect');
  assert.equal((await s.inventory.act('harbour-tour', 'take-down')).state, 'connect');
  assert.equal(standIn.requests.length, from);
});

test('the bridge handlers carry the list and actions, check the typed name, and return no token', async () => {
  const s = await setup();
  await s.publish('harbour-tour', 'Harbour tour');
  const handlers = cloudflareHandlers({ connection: s.connection });
  const listed = await handlers['cloudflare:tours']();
  assert.equal(listed.tours.length, 1);
  assert.deepEqual(await handlers['cloudflare:tour-action']('harbour-tour', 'delete', {}), { done: false, reason: 'confirm' });
  assert.deepEqual(await handlers['cloudflare:tour-action']('harbour-tour', 'delete', { confirmName: 42 }), { done: false, reason: 'confirm' });
  assert.deepEqual(await handlers['cloudflare:tour-action']({ name: 'x' }, 'delete'), { done: false, reason: 'not-found' });
  assert.deepEqual(await handlers['cloudflare:tour-action']('harbour-tour', 'take-down'), { done: true, how: 'take-down' });
  assert.ok(!JSON.stringify(listed).includes(s.tok.value));
});
