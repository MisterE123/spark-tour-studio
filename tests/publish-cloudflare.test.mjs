// Plan CF7: the Cloudflare destination behind the publishing contract, against the stand-in.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { startStandIn, guardForeignWrites } from './stand-in/cloudflare.mjs';
import { makeTour, fakeConnection } from './cloudflare-tour-fixture.mjs';

const require = createRequire(import.meta.url);
const { createPublishRun } = require('../desktop/publish-run.cjs');
const { cloudflareMethod } = require('../desktop/publish-methods/cloudflare.cjs');
const { createHasher } = require('../desktop/cloudflare/hash-cache.cjs');
const { createClient } = require('../desktop/cloudflare/api.cjs');
const record = require('../desktop/publish-record.cjs');
const publishStatus = require('../desktop/publish-status.cjs');

const standIn = await startStandIn();
guardForeignWrites(standIn, test);
test.after(() => standIn.close());

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// One tour project, one Cloudflare account and token, and Studio's pieces wired as main.cjs does.
async function setup({ account = {}, chunks = 6, connected = true, cf = {} } = {}) {
  const t = await makeTour({ chunks });
  const acct = standIn.addAccount({ name: 'Private Account Name', subdomain: `sub${Math.random().toString(36).slice(2, 8)}`, ...account });
  const tok = standIn.addToken({ accounts: [acct.id] });
  const logs = [];
  const state = { connected };
  const connection = fakeConnection({ token: tok.value, accountId: acct.id, accountName: acct.name, tokenId: tok.id, network: standIn.network, connected: () => state.connected });
  const methodFor = (userData) => cloudflareMethod({
    userData,
    cloudflare: {
      connection, cache: path.join(userData, 'site-staging'), dist: t.dist,
      sleep: async () => {}, apiSleep: async () => {}, verifyTimeoutMs: 50, verifyEveryMs: 1,
      hasher: createHasher({ threads: 0 }), log: (l) => logs.push(l), ...cf,
    },
  });
  const method = methodFor(t.userData);
  const run = createPublishRun({ methods: new Map([['cloudflare', method]]) });
  const tour = () => ({ root: t.root, project: t.project, hosting: t.hosting, sources: t.sources });
  const events = [];
  const publish = (setupValues = { name: 'harbour-tour' }, extra = {}) => run.now(tour(), { destination: 'cloudflare', setup: setupValues, progress: (e) => events.push(e), ...extra });
  const statusOf = (online, m = method, userData = t.userData) => publishStatus.status({
    projectRoot: t.root, project: t.project, hosting: t.hosting, sources: t.sources, online, userData,
    localStatus: ({ place }) => m.localStatus({ place }), destinationStatus: ({ place }) => m.status({ place }),
  });
  const api = createClient({ token: tok.value, network: standIn.network });
  test.after(() => api.close());
  return { t, acct, tok, logs, state, method, methodFor, run, publish, statusOf, events, api, tour };
}

const address = (acct, name) => `https://${standIn.tourHost(acct.id, name)}/`;
async function fetchLive(tok, url) {
  const v = createClient({ token: tok.value, network: standIn.network, verifyOrigins: [new URL(url).origin + '/'] });
  try {
    return await v.fetchAddress(url);
  } finally {
    v.close();
  }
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

test('first publish from a never-published project ends in-sync: record written, link to the address, version file shows the revision', async () => {
  const s = await setup();
  const result = await s.publish({ name: 'harbour-tour' });
  assert.equal(result.state, 'in-sync', JSON.stringify(result.problems));
  const link = address(s.acct, 'harbour-tour');
  assert.deepEqual(result.links, [{ kind: 'web', address: link, button: 'copy-link' }]);
  const saved = await record.readRecord(s.t.root);
  assert.equal(saved.current, 'cloudflare');
  const place = saved.places.cloudflare;
  assert.equal(place.name, 'harbour-tour');
  assert.equal(place.address, link);
  assert.equal(place.accountId, s.acct.id);
  assert.match(place.last.versionId, /^[0-9a-f-]{36}$/);
  assert.equal(place.live, place.last.versionId);
  assert.match(place.last.manifest, /^[0-9a-f]{64}$/);
  const live = JSON.parse((await fetchLive(s.tok, link + 'config/site-publication.json')).body.toString());
  assert.equal(live.siteId, place.siteId);
  assert.equal(live.revision, place.last.revision);
  assert.equal(live.format, 'spark-tour-site');
  const chunk = live.files.find((f) => /^_s\/[0-9a-f]{16}\/scene one\/chunks\/c0005\.radc$/.test(f));
  assert.ok(chunk, 'scene files are published under _s/<fingerprint>/ (CF11)');
  // The project's own scene and collision files are served.
  assert.equal((await fetchLive(s.tok, link + encodeURI(chunk))).status, 200);
  const bin = live.files.find((f) => f.endsWith('collision/tiny.voxel.bin'));
  assert.equal((await fetchLive(s.tok, link + encodeURI(bin))).status, 200);
  const status = await s.statusOf(true);
  assert.equal(status.state, 'in-sync');
  assert.deepEqual(status.links, [{ kind: 'web', address: link, button: 'copy-link' }]);
  // Staging is removed.
  assert.deepEqual(await allFiles(path.join(s.t.userData, 'site-staging')), []);
});

test('an update sends only the changed configuration; publishing again with no change sends nothing and makes no version', async () => {
  const s = await setup();
  await s.publish();
  s.t.project.scenes[0].viewpoints[0].name = 'Front door';
  const before = standIn.uploads.length;
  const second = await s.publish();
  assert.equal(second.state, 'in-sync');
  assert.equal(second.unchanged, false);
  const sent = standIn.uploads.slice(before).flatMap((u) => u.hashes);
  assert.equal(sent.length, 2, 'config/tour.json and config/site-publication.json');
  const live = JSON.parse((await fetchLive(s.tok, address(s.acct, 'harbour-tour') + 'config/tour.json')).body.toString());
  assert.equal(live.scenes[0].viewpoints[0].name, 'Front door');
  const versions = standIn.accounts.get(s.acct.id).scripts.get('harbour-tour').versions.length;
  const from = standIn.requests.length;
  const third = await s.publish();
  assert.equal(third.state, 'in-sync');
  assert.equal(third.unchanged, true);
  assert.equal(standIn.accounts.get(s.acct.id).scripts.get('harbour-tour').versions.length, versions);
  assert.ok(!standIn.requests.slice(from).some((r) => WRITES.has(r.method)), 'no write call at all');
});

test('failure rows: each cause gives its code, and nothing online changes', async (t) => {
  const cases = [
    ['token revoked', async (s) => { s.tok.status = 'revoked'; }, 'sign-in-needed'],
    ['no permission', async () => standIn.switches.forbidden({ path: /\/workers\/subdomain$/ }), 'no-permission'],
    ['not connected', async (s) => { s.state.connected = false; }, 'sign-in-needed'],
    ['files missing', async (s) => fs.rm(path.join(s.t.root, 'scene one/chunks/c0001.radc')), 'files-missing'],
    ['looks private', async (s) => { s.t.project.description = `cfut_${'Q'.repeat(40)}`; }, 'looks-private'],
    ['name holds something else', async (s) => {
      const form = new FormData();
      form.append('metadata', new Blob([JSON.stringify({ main_module: 'w.js' })], { type: 'application/json' }));
      form.append('w.js', new Blob(['export default {}'], { type: 'application/javascript+module' }), 'w.js');
      await s.api.request('PUT', `/accounts/${s.acct.id}/workers/scripts/harbour-tour`, { form });
    }, 'holds-something-else'],
    ['name not allowed', async (s) => { s.name = 'Harbour Tour!'; }, 'not-allowed'],
    ['account has no address name', async (s) => { standIn.accounts.get(s.acct.id).subdomain = null; }, 'account-address-needed'],
    ['Cloudflare refuses the manifest', async (s) => { standIn.accounts.get(s.acct.id).fileLimit = 5; }, 'too-many-files'],
    ['no room for another Worker', async (s) => { standIn.accounts.get(s.acct.id).workerLimit = 0; }, 'too-many-workers'],
    ['rate limited for too long', async () => standIn.switches.rateLimit(400, { path: /\/assets-upload-session$/ }), 'rate-limited'],
    ['upload interrupted', async () => standIn.switches.serverError({ path: /\/workers\/assets\/upload$/ }, 20, 502), 'upload-interrupted'],
  ];
  for (const [label, provoke, code] of cases) {
    await t.test(label, async () => {
      const s = await setup();
      s.name = 'harbour-tour';
      await provoke(s);
      try {
        const result = await s.publish({ name: s.name });
        assert.equal(result.state, 'failed', label);
        assert.equal(result.problems[0].code, code, `${label}: ${JSON.stringify(result.problems)}`);
        assert.ok(!JSON.stringify(result).includes(s.tok.value));
        const script = standIn.accounts.get(s.acct.id).scripts.get('harbour-tour');
        assert.ok(!script || !script.tags.includes('3dgs-studio'), `${label}: no tour was created`);
        // No publish is recorded. A failure after the upload started leaves only the intent written
        // before the first remote create (issue #32), which is not a publish.
        const saved = await record.readRecord(s.t.root);
        const left = saved.places.cloudflare;
        assert.ok(!left || (!left.siteId && !left.last.versionId && !left.address && left.pending?.name === 'harbour-tour'), `${label}: ${JSON.stringify(left)}`);
        assert.notEqual(saved.current, 'cloudflare');
      } finally {
        standIn.switches.clear();
      }
    });
  }
});

test('the tour deleted in Cloudflare gives place-gone; publishing it again as new is a named choice', async () => {
  const s = await setup();
  await s.publish();
  await s.api.request('DELETE', `/accounts/${s.acct.id}/workers/scripts/harbour-tour?force=true`);
  assert.equal((await s.statusOf(true)).problem?.code, 'place-gone');
  const refused = await s.publish();
  assert.equal(refused.problems[0].code, 'place-gone');
  const again = await s.publish({ name: 'harbour-tour' }, { confirm: ['publish-as-new'] });
  assert.equal(again.state, 'in-sync');
});

test('Stop during the upload: state stopped, the tour online unchanged, the next publish sends only the rest', async () => {
  const s = await setup({ chunks: 60 });
  await s.publish();
  const firstLive = standIn.liveVersion(s.acct.id, 'harbour-tour').id;
  for (let i = 0; i < 60; i += 1) await fs.writeFile(path.join(s.t.root, 'scene one/chunks', `c${String(i).padStart(4, '0')}.radc`), `changed ${i}`);
  const before = standIn.uploads.length;
  let stopped = false;
  const result = await s.run.now(s.tour(), { destination: 'cloudflare', setup: { name: 'harbour-tour' }, progress: (e) => {
    if (!stopped && e.stage === 'site' && e.sent > 0) { stopped = true; s.run.stop(); }
  } });
  assert.equal(result.state, 'stopped');
  assert.equal(result.problems[0].code, 'upload-stopped');
  assert.equal(standIn.liveVersion(s.acct.id, 'harbour-tour').id, firstLive);
  const partly = standIn.uploads.slice(before).flatMap((u) => u.hashes);
  const resume = standIn.uploads.length;
  const done = await s.publish();
  assert.equal(done.state, 'in-sync');
  const rest = standIn.uploads.slice(resume).flatMap((u) => u.hashes);
  assert.ok(partly.length > 0 && rest.length > 0);
  // Every changed chunk was sent exactly once. The version file is new on each attempt (a new revision).
  const all = [...partly, ...rest];
  assert.equal(new Set(all).size, all.length, 'nothing sent twice');
  assert.ok(all.length === 61 || all.length === 62, `${all.length}: 60 chunks and one or two version files`);
});

test('verify: keeps checking while Cloudflare is still switching; done when the address shows the revision, not-showing after the whole wait', async () => {
  const s = await setup();
  await s.publish();
  s.t.project.title = 'Renamed tour';
  standIn.inject({ host: standIn.tourHost(s.acct.id, 'harbour-tour'), path: '/config/site-publication.json' }, { status: 404, body: 'Not found' }, { times: 1000 });
  const pending = await s.publish();
  assert.equal(pending.state, 'problem');
  assert.equal(pending.problems[0].code, 'not-showing', 'K37 after the wait');
  const place = (await record.readRecord(s.t.root)).places.cloudflare;
  assert.equal(place.live, standIn.liveVersion(s.acct.id, 'harbour-tour').id, 'the record follows what was deployed');
  standIn.switches.clear();
  // The method's own check, against the same site, now sees the new version.
  const late = await setup();
  standIn.inject({ host: standIn.tourHost(late.acct.id, 'harbour-tour'), path: '/config/site-publication.json' }, { status: 404, body: 'Not found' }, { times: 2 });
  const slowFirst = await late.publish();
  assert.equal(slowFirst.state, 'in-sync');
  assert.equal(slowFirst.problems, undefined, 'the third look found it');
  standIn.switches.clear();
});

test('two computers: not set up here until connected; then in-sync with nothing downloaded', async () => {
  const s = await setup();
  await s.publish();
  const otherUserData = await fs.mkdtemp(path.join(os.tmpdir(), 'second computer '));
  s.state.connected = false;
  const other = s.methodFor(otherUserData);
  const before = standIn.requests.length;
  assert.equal((await s.statusOf(false, other, otherUserData)).state, 'not-set-up-here');
  assert.equal((await s.statusOf(true, other, otherUserData)).state, 'not-set-up-here');
  assert.equal(standIn.requests.length, before, 'no request without a connection');
  // This computer, disconnected, published the tour: sign-in needed (K24).
  assert.equal((await s.statusOf(false)).state, 'sign-in-needed');
  s.state.connected = true;
  assert.equal((await s.statusOf(true, other, otherUserData)).state, 'in-sync');
  assert.deepEqual(await allFiles(path.join(otherUserData, 'site-staging')), [], 'nothing was downloaded');
});

test('offline status returns the last known state without a request and without throwing', async () => {
  const s = await setup();
  await s.publish();
  const before = standIn.requests.length;
  const status = await s.statusOf(false);
  assert.equal(status.state, 'in-sync');
  assert.equal(standIn.requests.length, before);
  const broken = cloudflareMethod({ userData: s.t.userData, cloudflare: { connection: { status: () => { throw new Error('keychain locked'); }, use: async () => { throw new Error('keychain locked'); } } } });
  const quiet = await publishStatus.status({ projectRoot: s.t.root, project: s.t.project, hosting: s.t.hosting, sources: {}, online: false, userData: s.t.userData, localStatus: ({ place }) => broken.localStatus({ place }) });
  assert.equal(quiet.state, 'sign-in-needed');
});

test('attach from the tour\'s link: found; another account\'s tour or a Worker not made by Studio is place-gone', async () => {
  const s = await setup();
  await s.publish();
  const link = address(s.acct, 'harbour-tour');
  const { found } = await s.method.attach({ address: link });
  assert.equal(found.name, 'harbour-tour');
  assert.equal(found.siteId, (await record.readRecord(s.t.root)).places.cloudflare.siteId);
  // A second project connects to it without uploading.
  const copy = await makeTour({ chunks: 1 });
  const from = standIn.requests.length;
  await s.method.connectFound(copy.root, found);
  assert.equal((await record.readRecord(copy.root)).places.cloudflare.name, 'harbour-tour');
  assert.ok(!standIn.requests.slice(from).some((r) => WRITES.has(r.method)));
  // Another account's tour: never fetched, refused.
  const other = await setup();
  await other.publish({ name: 'their-tour' });
  const before = standIn.requests.length;
  await assert.rejects(s.method.attach({ address: address(other.acct, 'their-tour') }), (e) => e.publishCode === 'place-gone');
  assert.ok(!standIn.requests.slice(before).some((r) => r.host.startsWith('their-tour.')), 'the other account\'s address was not contacted');
  // A Worker of this account that Studio did not make, showing a forged version file.
  const fake = { 'config/site-publication.json': JSON.stringify({ format: 'spark-tour-site', version: 1, files: [], siteId: found.siteId, revision: 'r' }) };
  const crypto = await import('node:crypto');
  const manifest = Object.fromEntries(Object.entries(fake).map(([p, c]) => [`/${p}`, { hash: crypto.createHash('sha256').update(Buffer.from(c).toString('base64') + 'json').digest('hex').slice(0, 32), size: Buffer.byteLength(c) }]));
  const session = await s.api.request('POST', `/accounts/${s.acct.id}/workers/scripts/forged/assets-upload-session`, { body: { manifest } });
  const form = new FormData();
  for (const [p, c] of Object.entries(fake)) form.append(manifest[`/${p}`].hash, new Blob([Buffer.from(c).toString('base64')], { type: 'application/json' }), 'x');
  const done = await s.api.request('POST', `/accounts/${s.acct.id}/workers/assets/upload?base64=true`, { bearer: session.jwt, form });
  const meta = new FormData();
  meta.append('metadata', new Blob([JSON.stringify({ assets: { jwt: done.jwt } })], { type: 'application/json' }));
  await s.api.request('PUT', `/accounts/${s.acct.id}/workers/scripts/forged`, { form: meta });
  // Its address is switched on in the stand-in's state: a write by the test would count as a write to a Worker without Studio's tags.
  standIn.accounts.get(s.acct.id).scripts.get('forged').subdomain = { enabled: true, previews_enabled: false };
  await assert.rejects(s.method.attach({ address: address(s.acct, 'forged') }), (e) => e.publishCode === 'place-gone');
  await assert.rejects(s.method.attach({ address: 'https://elsewhere.example/' }), (e) => e.publishCode === 'place-gone');
});

test('record privacy: no token anywhere Studio wrote; no account name, account ID or path in the published site', async () => {
  const s = await setup();
  standIn.switches.echo(400, { path: /\/workers\/assets\/upload$/ }, 1);
  const failed = await s.publish();
  standIn.switches.clear();
  assert.equal(failed.state, 'failed');
  const ok = await s.publish();
  assert.equal(ok.state, 'in-sync');
  const written = [];
  for (const file of [...await allFiles(s.t.root), ...await allFiles(s.t.userData)]) written.push(await fs.readFile(file, 'latin1'));
  const haystack = JSON.stringify([written, failed, ok, s.logs, s.events]);
  assert.ok(!haystack.includes(s.tok.value), 'the token');
  assert.ok(!/eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]+/.test(haystack), 'no session or completion token');
  const store = standIn.accounts.get(s.acct.id).assetStores.get('harbour-tour');
  const site = [...store.values()].map((a) => a.body.toString('latin1')).join('\n');
  for (const secret of [s.tok.value, s.acct.name, s.acct.id, s.t.root, s.t.userData, os.homedir()]) assert.ok(!site.includes(secret), `published site holds ${secret === s.tok.value ? 'the token' : secret}`);
  const saved = await fs.readFile(path.join(s.t.root, '.spark-tour-publish.json'), 'utf8');
  // The only path in the record is the project's own folder (publishedFrom, as for every destination).
  const paths = [...saved.matchAll(/"(\/[^"]*)"/g)].map((m) => m[1]).filter((p) => !p.startsWith('/') || path.isAbsolute(p));
  assert.ok(paths.every((p) => p === s.t.root), `paths in the record: ${paths}`);
  assert.ok(!saved.includes(s.t.userData) && !saved.includes(s.t.dist));
});

test('forget: Stop publishing forgets the link and changes nothing on Cloudflare', async () => {
  const s = await setup();
  await s.publish();
  const before = standIn.requests.length;
  await s.method.forget(s.t.root);
  assert.equal((await record.readRecord(s.t.root)).places.cloudflare, undefined);
  assert.equal(standIn.requests.length, before);
  assert.ok(standIn.accounts.get(s.acct.id).scripts.get('harbour-tour'));
});

test('verify: the first wait is at most 20 s, then not-showing; Check again looks once more and sends nothing', async () => {
  const time = { now: 1_000_000, slept: 0 };
  const cf = { clock: () => time.now, sleep: async (ms) => { time.slept += ms; time.now += ms; }, verifyTimeoutMs: 120_000, verifyEveryMs: 5_000 };
  const s = await setup({ cf });
  assert.equal((await s.publish()).state, 'in-sync');
  s.t.project.title = 'Renamed tour';
  const host = standIn.tourHost(s.acct.id, 'harbour-tour');
  standIn.inject({ host, path: '/config/site-publication.json' }, { status: 404, body: 'Not found' }, { times: 1000 });
  try {
    time.slept = 0;
    const pending = await s.publish();
    assert.equal(pending.state, 'problem');
    assert.equal(pending.problems[0].code, 'not-showing');
    assert.equal(pending.problems[0].values.address, address(s.acct, 'harbour-tour'));
    assert.equal(time.slept, 20_000, 'asked for 120 s, waited 20 s');
    time.slept = 0;
    const still = await s.method.checkLive(s.t.root);
    assert.equal(still.state, 'problem');
    assert.equal(still.problems[0].code, 'not-showing');
    assert.ok(time.slept <= 20_000);
  } finally {
    standIn.switches.clear();
  }
  const before = standIn.requests.length;
  const again = await s.method.checkLive(s.t.root);
  assert.equal(again.state, 'in-sync');
  assert.deepEqual(again.links, [{ kind: 'web', address: address(s.acct, 'harbour-tour'), button: 'copy-link' }]);
  assert.ok(!standIn.requests.slice(before).some((r) => WRITES.has(r.method)), 'Check again sends nothing');
  // Signed out: Check again says so instead of failing.
  s.state.connected = false;
  assert.equal((await s.method.checkLive(s.t.root)).state, 'sign-in-needed');
});

// ----- Issue #32: a first publish that stopped part-way resumes as the same tour ---------------

test('a first publish stopped after the Worker was created continues as the same tour, with no confirmation; its siteId was recorded before the create', async () => {
  const s = await setup();
  let pendingAtCreate;
  standIn.switches.before(async () => { pendingAtCreate = (await record.readRecord(s.t.root)).places.cloudflare?.pending; }, { method: 'PUT', path: /\/workers\/scripts\/harbour-tour$/ });
  standIn.switches.serverError({ method: 'POST', path: /\/workers\/scripts\/harbour-tour\/subdomain$/ }, 20, 502);
  try {
    const first = await s.publish();
    assert.equal(first.state, 'failed');
  } finally {
    standIn.switches.clear();
  }
  const script = standIn.accounts.get(s.acct.id).scripts.get('harbour-tour');
  assert.ok(script, 'the Worker was created');
  const siteId = script.tags.find((t) => t.startsWith('site-')).slice(5);
  assert.equal(pendingAtCreate?.siteId, siteId, 'the siteId was in the record before the create');
  const saved = await record.readRecord(s.t.root);
  assert.notEqual(saved.current, 'cloudflare', 'not recorded as published');
  assert.equal((await s.statusOf(false)).state, 'never');
  const again = await s.publish();
  assert.equal(again.state, 'in-sync', JSON.stringify(again.problems));
  const place = (await record.readRecord(s.t.root)).places.cloudflare;
  assert.equal(place.siteId, siteId);
  assert.equal(place.pending, undefined, 'the intent is gone once published');
  assert.deepEqual(script.tags, ['3dgs-studio', `site-${siteId}`]);
  assert.equal(standIn.accounts.get(s.acct.id).scripts.size, 1);
});

test('checkSetup names an unfinished first publish of this project as this tour, not as something else', async () => {
  const s = await setup();
  standIn.switches.serverError({ method: 'POST', path: /\/workers\/scripts\/harbour-tour\/subdomain$/ }, 20, 502);
  try {
    assert.equal((await s.publish()).state, 'failed');
  } finally {
    standIn.switches.clear();
  }
  const saved = await record.readRecord(s.t.root);
  const checked = await s.method.checkSetup({ setup: { name: 'harbour-tour' }, place: saved.places.cloudflare });
  assert.equal(checked.state, 'holds-this-tour');
});

// Issue #38: through the run controller the name check gets the project's recorded publishing ID: free, this
// tour, and, without that ID, another Studio tour (the refusal, marked as a Studio tour).
test('the name check through the run controller: free, this tour, then another tour without the ID', async () => {
  const s = await setup();
  const check = () => s.run.checkSetup(s.t.root, { destination: 'cloudflare', setup: { name: 'harbour-tour' } });
  assert.equal((await check()).state, 'free');
  assert.equal((await s.publish()).state, 'in-sync');
  assert.equal((await check()).state, 'holds-this-tour');
  await fs.rm(path.join(s.t.root, '.spark-tour-publish.json'));
  const other = await check();
  assert.equal(other.state, 'holds-something-else');
  assert.equal(other.studioTour, true);
});

// README 5.16 through Cloudflare: a scene found where it is hosted is not sent (nor put in storage); the next
// version no longer lists the files that are now hosted; the storage summary counts only what would be stored.
const sceneHost = require('../desktop/publish-scene-host.cjs');
const HOSTED = 'https://files.example.test/tour/scene%20one/scene.rad';

test('scene files: found where hosted means not sent; the next version drops them; unchecked means sent', async () => {
  const s = await setup();
  s.t.hosting = { assetBaseUrl: './', sceneUrls: { scene: HOSTED } };
  const link = address(s.acct, 'harbour-tour');
  const liveFiles = async () => JSON.parse((await fetchLive(s.tok, link + 'config/site-publication.json')).body.toString()).files;
  // Unchecked: sent as before.
  let result = await s.publish();
  assert.equal(result.state, 'in-sync', JSON.stringify(result.problems));
  let files = await liveFiles();
  const chunk = files.find((f) => f.endsWith('scene one/chunks/c0003.radc'));
  assert.ok(chunk, 'scene files are sent while unchecked');
  assert.ok(files.some((f) => f.endsWith('scene one/scene.rad')));
  // Found there: not sent, and the new version no longer has them.
  await sceneHost.rememberChecks(s.t.root, s.t.project, [{ key: 'scene:scene', address: HOSTED, found: true }]);
  assert.equal((await s.statusOf(false)).state, 'changes');
  result = await s.publish();
  assert.equal(result.state, 'in-sync', JSON.stringify(result.problems));
  files = await liveFiles();
  assert.equal(files.some((f) => f.includes('scene one/')), false, files.join('\n'));
  assert.ok(files.some((f) => f.endsWith('collision/tiny.voxel.bin')), 'collision files are not hosted, so they are still sent');
  // Cloudflare's existing rule (CF11, desktop/cloudflare/scene-paths.cjs): the folder the version before used is carried,
  // unlisted, so a visitor already in the tour can finish loading it. It is no longer part of the tour's files.
  assert.equal((await fetchLive(s.tok, link + encodeURI(chunk))).status, 200);
  const hosting = JSON.parse((await fetchLive(s.tok, link + 'config/hosting.json')).body.toString());
  assert.equal(hosting.sceneUrls.scene, HOSTED);
  const status = await s.statusOf(false);
  assert.equal(status.state, 'in-sync');
  assert.deepEqual(status.sceneFiles, { total: 1, fromAddress: 1, notFound: 0, hostedFiles: 1 });
});

test('scene files: the storage summary counts only files that would really be stored', async () => {
  const s = await setup({ account: { r2Enabled: false }, cf: { bigFileBytes: 20 } });
  const sent = async () => {
    const result = await s.publish();
    assert.equal(result.state, 'failed');
    assert.ok(result.problems.some((p) => p.code === 'storage-off'), JSON.stringify(result.problems));
    return result.storage;
  };
  s.t.hosting = { assetBaseUrl: './', sceneUrls: { scene: HOSTED } };
  const all = await sent();
  assert.ok(all.files.some((f) => f.path.endsWith('scene one/scene.rad')));
  await sceneHost.rememberChecks(s.t.root, s.t.project, [{ key: 'scene:scene', address: HOSTED, found: true }]);
  const hosted = await sent();
  assert.equal(hosted.files.some((f) => f.path.includes('scene one/')), false);
  assert.equal(all.count - hosted.count, 7, 'the scene file and its six chunks');
  const scene = all.files.filter((f) => f.path.includes('scene one/')).reduce((total, f) => total + f.bytes, 0);
  assert.equal(all.bytes - hosted.bytes, scene);
});
