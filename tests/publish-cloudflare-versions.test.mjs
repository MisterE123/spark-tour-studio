// Plan CF8: earlier versions, put back, updated elsewhere, delete earlier versions. Stand-in only.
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
const { createWorkersHost } = require('../desktop/cloudflare/workers-host.cjs');
const record = require('../desktop/publish-record.cjs');
const publishStatus = require('../desktop/publish-status.cjs');

const standIn = await startStandIn();
guardForeignWrites(standIn, test);
test.after(() => standIn.close());
const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

async function setup() {
  const t = await makeTour({ chunks: 4 });
  const acct = standIn.addAccount({ subdomain: `sub${Math.random().toString(36).slice(2, 8)}` });
  const tok = standIn.addToken({ accounts: [acct.id] });
  const method = cloudflareMethod({
    userData: t.userData,
    cloudflare: {
      connection: fakeConnection({ token: tok.value, accountId: acct.id, accountName: 'A', network: standIn.network }),
      cache: path.join(t.userData, 'site-staging'), dist: t.dist, sleep: async () => {}, apiSleep: async () => {},
      verifyTimeoutMs: 50, verifyEveryMs: 1, hasher: createHasher({ threads: 0 }),
    },
  });
  const run = createPublishRun({ methods: new Map([['cloudflare', method]]) });
  const publish = async (title) => {
    t.project.title = title;
    const result = await run.now({ root: t.root, project: t.project, hosting: t.hosting, sources: {} }, { destination: 'cloudflare', setup: { name: 'harbour-tour' } });
    assert.equal(result.state, 'in-sync', JSON.stringify(result.problems));
    return (await record.readRecord(t.root)).places.cloudflare.last.versionId;
  };
  const status = (online = true) => publishStatus.status({
    projectRoot: t.root, project: t.project, hosting: t.hosting, sources: {}, online, userData: t.userData,
    localStatus: ({ place }) => method.localStatus({ place }), destinationStatus: ({ place }) => method.status({ place }),
  });
  const api = createClient({ token: tok.value, network: standIn.network });
  test.after(() => api.close());
  const live = () => standIn.liveVersion(acct.id, 'harbour-tour').id;
  const verifier = createClient({ token: tok.value, network: standIn.network, verifyOrigins: [`https://${standIn.tourHost(acct.id, 'harbour-tour')}/`] });
  test.after(() => verifier.close());
  const fetchLive = async (p) => verifier.fetchAddress(`https://${standIn.tourHost(acct.id, 'harbour-tour')}/${p}`);
  return { t, acct, tok, method, run, publish, status, api, live, fetchLive };
}

test('after three publishes, put back the first: it is live, nothing was uploaded, the state is earlier-published, the list still has three', async () => {
  const s = await setup();
  const v1 = await s.publish('Tour one');
  const v2 = await s.publish('Tour two');
  const v3 = await s.publish('Tour three');
  const listed = await s.method.versions({ place: (await record.readRecord(s.t.root)).places.cloudflare });
  assert.deepEqual(listed.versions.map((v) => v.id), [v3, v2, v1], 'newest first');
  assert.equal(listed.versions[0].newest, true);
  assert.equal(listed.versions[0].live, true);
  assert.ok(listed.versions.every((v) => v.publishedAt && v.revision));
  const before = standIn.requests.length;
  const uploads = standIn.uploads.length;
  const result = await s.method.rollback({ id: v1, tour: { root: s.t.root } });
  assert.equal(result.state, 'earlier-published');
  assert.equal(s.live(), v1);
  assert.equal(standIn.uploads.length, uploads, 'nothing uploaded');
  assert.ok(!standIn.requests.slice(before).some((r) => r.path.endsWith('/assets-upload-session') || r.path.endsWith('/versions') && r.method === 'POST'));
  assert.equal(JSON.parse((await s.fetchLive('config/tour.json')).body.toString()).title, 'Tour one');
  assert.equal((await s.status(true)).state, 'earlier-published');
  assert.equal((await s.status(false)).state, 'earlier-published', 'known offline too');
  const after = await s.method.versions({ place: (await record.readRecord(s.t.root)).places.cloudflare });
  assert.equal(after.versions.length, 3, 'a put back selects a version; it adds none');
  assert.equal(after.versions.find((v) => v.live).id, v1);
  // Publish my project: forward again.
  const v4 = await s.publish('Tour three');
  assert.equal(s.live(), v4);
  assert.equal((await s.status(true)).state, 'in-sync');
});

test('put back refuses a version that is not one of this tour\'s, and changes nothing', async () => {
  const s = await setup();
  await s.publish('Tour one');
  const before = standIn.requests.length;
  await assert.rejects(s.method.rollback({ id: '00000000-0000-4000-8000-000000000000', tour: { root: s.t.root } }), (e) => e.publishCode === 'place-gone');
  assert.ok(!standIn.requests.slice(before).some((r) => WRITES.has(r.method)));
});

test('a version deployed from somewhere else gives updated-elsewhere', async () => {
  const s = await setup();
  const v1 = await s.publish('Tour one');
  await s.publish('Tour two');
  await s.api.request('POST', `/accounts/${s.acct.id}/workers/scripts/harbour-tour/deployments`, { body: { strategy: 'percentage', versions: [{ version_id: v1, percentage: 100 }] } });
  assert.equal((await s.status(true)).state, 'updated-elsewhere');
});

test('delete earlier versions leaves the live version and its files byte for byte; refused while a publish runs', async () => {
  const s = await setup();
  await s.publish('Tour one');
  await s.publish('Tour two');
  const v3 = await s.publish('Tour three');
  const published = JSON.parse((await s.fetchLive('config/site-publication.json')).body.toString()).files;
  const files = ['index.html', 'config/tour.json', 'config/site-publication.json', 'cover%20%231.webp', ...published.filter((f) => f.startsWith('_s/')).slice(0, 4).map(encodeURI)];
  assert.ok(files.length > 6);
  const before = await Promise.all(files.map(async (f) => (await s.fetchLive(f)).body.toString('base64')));
  await assert.rejects(s.method.deleteVersions({ root: s.t.root, running: true }), /publishing has finished/);
  const result = await s.method.deleteVersions({ root: s.t.root });
  assert.equal(result.deleted.length, 2);
  assert.equal(result.kept, v3);
  assert.deepEqual(standIn.accounts.get(s.acct.id).scripts.get('harbour-tour').versions.map((v) => v.id), [v3]);
  const after = await Promise.all(files.map(async (f) => (await s.fetchLive(f)).body.toString('base64')));
  assert.deepEqual(after, before);
  assert.equal((await s.status(true)).state, 'in-sync');
});

test('delete earlier versions on a Worker without this tour\'s tags makes no call that changes anything', async () => {
  const s = await setup();
  await s.publish('Tour one');
  await s.publish('Tour two');
  await s.api.request('PATCH', `/accounts/${s.acct.id}/workers/scripts/harbour-tour/settings`, { body: { tags: ['something-else'] } });
  const before = standIn.requests.length;
  await assert.rejects(s.method.deleteVersions({ root: s.t.root }), (e) => e.publishCode === 'holds-something-else');
  await assert.rejects(s.method.rollback({ id: standIn.accounts.get(s.acct.id).scripts.get('harbour-tour').versions[0].id, tour: { root: s.t.root } }), (e) => e.publishCode === 'holds-something-else');
  assert.deepEqual(standIn.requests.slice(before).filter((r) => WRITES.has(r.method)), []);
  assert.equal(standIn.accounts.get(s.acct.id).scripts.get('harbour-tour').versions.length, 2);
});

test('an interrupted deletion leaves the tour consistent and the next run completes it', async () => {
  const s = await setup();
  for (const title of ['a', 'b', 'c', 'd', 'e']) await s.publish(title);
  const liveId = s.live();
  const host = createWorkersHost({ client: s.api, accountId: s.acct.id });
  const siteId = (await record.readRecord(s.t.root)).places.cloudflare.siteId;
  let deletedOnce = 0;
  await assert.rejects(host.deleteVersions('harbour-tour', siteId, {
    onDeleted: () => {
      deletedOnce += 1;
      if (deletedOnce === 2) standIn.switches.answer(403, { method: 'DELETE', path: /\/versions\// }, 1, { code: 10000, message: 'Authentication error' });
    },
  }), (e) => e.code === 'no-permission');
  standIn.switches.clear();
  assert.equal(deletedOnce, 2);
  const left = standIn.accounts.get(s.acct.id).scripts.get('harbour-tour').versions.map((v) => v.id);
  assert.equal(left.length, 3);
  assert.ok(left.includes(liveId));
  assert.equal(s.live(), liveId, 'the live version never changed');
  const second = await s.method.deleteVersions({ root: s.t.root });
  assert.equal(second.deleted.length, 2);
  assert.deepEqual(standIn.accounts.get(s.acct.id).scripts.get('harbour-tour').versions.map((v) => v.id), [liveId]);
});

// R1 from the owner's real account: Studio's own versions were listed as "made outside Studio" and Delete earlier
// versions did nothing. Cloudflare's API reference gives no annotations in List Versions; the stand-in now answers
// as documented, and Studio recognises its versions by the newer list's annotation or by its own record.
test('real API shape: the older list has no annotations; Studio still lists its versions as its own and deletes the earlier ones', async () => {
  const s = await setup();
  const v1 = await s.publish('Tour one');
  const v2 = await s.publish('Tour two');
  const v3 = await s.publish('Tour three');
  const listed = (await s.run.listPublishedVersions({ destination: 'cloudflare', root: s.t.root })).versions;
  assert.deepEqual(listed.map((v) => v.id), [v3, v2, v1]);
  assert.ok(listed.every((v) => v.fingerprint), 'every version is Studio\'s: ' + JSON.stringify(listed));
  const result = await s.run.deleteEarlierVersions({ destination: 'cloudflare', root: s.t.root });
  assert.equal(result.state, 'done', JSON.stringify(result));
  assert.deepEqual([...result.deleted].sort(), [v1, v2].sort());
  assert.deepEqual(result.skipped, []);
  assert.equal(s.acct.scripts.get('harbour-tour').versions.length, 1);
});

test('without any annotation anywhere, the project record\'s version IDs are the evidence; a version from elsewhere is left', async () => {
  const s = await setup();
  const v1 = await s.publish('Tour one');
  const v2 = await s.publish('Tour two');
  // Cloudflare shows no message at all: not in either list, not in the detail.
  const w = s.acct.scripts.get('harbour-tour');
  for (const v of w.versions) v.annotations = {};
  // A version uploaded by another tool, not deployed.
  w.versions.push({ ...w.versions[0], id: '00000000-0000-4000-8000-00000000abcd', number: 3, annotations: {} });
  const v3 = await s.publish('Tour three');
  for (const v of w.versions) v.annotations = {};
  const listed = (await s.run.listPublishedVersions({ destination: 'cloudflare', root: s.t.root })).versions;
  assert.deepEqual(listed.map((v) => v.id), [v3, v2, v1], 'the foreign version is not listed as Studio\'s');
  assert.ok(listed.every((v) => v.fingerprint));
  const result = await s.run.deleteEarlierVersions({ destination: 'cloudflare', root: s.t.root });
  assert.deepEqual([...result.deleted].sort(), [v1, v2].sort());
  assert.deepEqual(result.skipped, ['00000000-0000-4000-8000-00000000abcd']);
});

test('the newer list not answering: the record still recognises the versions', async () => {
  const s = await setup();
  const v1 = await s.publish('Tour one');
  const v2 = await s.publish('Tour two');
  standIn.switches.answer(404, { method: 'GET', path: /\/workers\/workers\/harbour-tour\/versions$/ }, 50);
  const listed = (await s.run.listPublishedVersions({ destination: 'cloudflare', root: s.t.root })).versions;
  standIn.switches.clear();
  assert.deepEqual(listed.map((v) => v.id), [v2, v1]);
});

test('R3: after a put back, the state names the time of the version that is online, not the newest one', async () => {
  const s = await setup();
  const v1 = await s.publish('Tour one');
  const madeAt = s.acct.scripts.get('harbour-tour').versions.find((v) => v.id === v1).createdOn;
  standIn.advanceClock(2 * 60_000);
  await s.publish('Tour two');
  const back = await s.run.putBack(v1, { destination: 'cloudflare', root: s.t.root });
  assert.equal(back.state, 'earlier-published', JSON.stringify(back));
  const shown = await s.status(true);
  standIn.advanceClock(-2 * 60_000);
  assert.equal(shown.state, 'earlier-published');
  assert.equal(shown.last.publishedAt, new Date(madeAt).toISOString());
});

test('the version shape for Technical details: keys and types, Studio\'s message, no e-mail address or account', async () => {
  const s = await setup();
  await s.publish('Tour one');
  const text = await s.method.versionShape({ root: s.t.root });
  JSON.parse(text);
  assert.match(text, /"author_email":"string"/);
  assert.ok(!text.includes('example.invalid') && !text.includes(s.acct.id), text);
  assert.match(text, /3dgs-studio site=/);
});

test('R12: the tour was deleted and another tour now uses its name: the original project is not shown as online', async () => {
  const s = await setup();
  await s.publish('Tour one');
  s.acct.scripts.delete('harbour-tour');
  const { TAG } = require('../desktop/cloudflare/workers-host.cjs');
  standIn.addWorker(s.acct.id, 'harbour-tour', { tags: [TAG, 'site-anothertour0001'] });
  const shown = await s.status(true);
  assert.equal(shown.state, 'problem');
  assert.deepEqual(shown.problem, { code: 'place-gone', values: { name: 'harbour-tour', taken: 'yes' } });
  // Simply deleted: the plain place-gone, without "taken".
  s.acct.scripts.delete('harbour-tour');
  const gone = await s.status(true);
  assert.deepEqual(gone.problem, { code: 'place-gone', values: { name: 'harbour-tour' } });
});
