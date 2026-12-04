// Plan CF5: the web address host (Workers static assets) against the stand-in. No real network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { startStandIn, guardForeignWrites } from './stand-in/cloudflare.mjs';

const require = createRequire(import.meta.url);
const { createClient } = require('../desktop/cloudflare/api.cjs');
const { createWorkersHost, headersText, MAX_FILE_BYTES } = require('../desktop/cloudflare/workers-host.cjs');
const { assetHash } = require('../desktop/cloudflare/hash-cache.cjs');
const { contentType } = require('../desktop/publish-listing.cjs');

const standIn = await startStandIn();
guardForeignWrites(standIn, test);
test.after(() => standIn.close());

const SITE = 'site-aaaa-0001';
const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function setup({ account = {}, client = {}, now } = {}) {
  const acct = standIn.addAccount({ subdomain: `sub${Math.random().toString(36).slice(2, 8)}`, ...account });
  const tok = standIn.addToken({ accounts: [acct.id] });
  const sleeps = [];
  const lines = [];
  const api = createClient({ token: tok.value, network: standIn.network, sleep: async (ms) => { sleeps.push(ms); }, log: (l) => lines.push(l), ...client });
  test.after(() => api.close());
  const host = createWorkersHost({ client: api, accountId: acct.id, ...(now ? { now } : {}) });
  return { acct, tok, api, host, sleeps, lines };
}

async function makeListing(files, dir) {
  dir = dir || await fs.mkdtemp(path.join(os.tmpdir(), 'cf host '));
  const out = [];
  for (const [name, content] of Object.entries(files)) {
    const source = path.join(dir, ...name.split('/'));
    await fs.mkdir(path.dirname(source), { recursive: true });
    await fs.writeFile(source, content);
    const bytes = Buffer.from(content);
    out.push({ path: name, source, size: bytes.length, hash: assetHash(bytes, path.posix.extname(name).slice(1)), contentType: contentType(name) });
  }
  return { files: out, headers: headersText(), revision: 'rev1', source: 'fp1', dir };
}

function tourFiles(count, extra = {}) {
  const files = { 'index.html': '<h1>tour</h1>', 'assets/viewer.js': 'console.log(1)', 'config/tour.json': '{"v":1}', 'config/site-publication.json': '{"r":1}', ...extra };
  for (let i = 0; i < count; i += 1) files[`scene one/chunks/c${i}.webp`] = `texture ${i}`;
  return files;
}

function verifier(tok, address) {
  const v = createClient({ token: tok.value, network: standIn.network, verifyOrigins: [address] });
  test.after(() => v.close());
  return v;
}

async function publish(host, listing, record, progress, signal) {
  const result = await host.upload(listing, record, progress, signal);
  await host.deploy(result, { name: record.name, siteId: record.siteId });
  return result;
}

const writesTo = (from, name) => standIn.requests.slice(from).filter((r) => WRITES.has(r.method) && r.path.includes(`/workers/scripts/${name}`));

test('first publish of a 2,000-file tour creates one tagged Worker and serves it; hashes are right; names with spaces and # work', async () => {
  const { acct, tok, api, host } = setup();
  const listing = await makeListing(tourFiles(1996, { 'pages/a b #1.html': '<p>space and hash</p>' }));
  assert.equal(listing.files.length, 2001);
  const before = standIn.uploads.length;
  const result = await publish(host, listing, { name: 'harbour-tour', siteId: SITE });
  assert.equal(result.created, true);
  assert.equal(result.sent.files, 2001);
  const settings = await api.request('GET', `/accounts/${acct.id}/workers/scripts/harbour-tour/settings`);
  assert.deepEqual(settings.tags, ['3dgs-studio', `site-${SITE}`]);
  assert.deepEqual(await api.request('GET', `/accounts/${acct.id}/workers/scripts/harbour-tour/subdomain`), { enabled: true, previews_enabled: false });
  assert.equal(standIn.accounts.get(acct.id).scripts.size, 1);
  // Cloudflare does not check hashes (trial): check them here, from the bytes the stand-in stored.
  const store = standIn.accounts.get(acct.id).assetStores.get('harbour-tour');
  const manifest = standIn.liveVersion(acct.id, 'harbour-tour').assets.manifest;
  for (const [p, entry] of Object.entries(manifest)) assert.equal(assetHash(store.get(entry.hash).body, path.posix.extname(p).slice(1)), entry.hash, p);
  assert.ok(standIn.uploads.slice(before).every((u) => u.hashes.length <= 10));
  const address = `https://${standIn.tourHost(acct.id, 'harbour-tour')}/`;
  const v = verifier(tok, address);
  const page = await v.fetchAddress(`${address}pages/a%20b%20%231.html`);
  assert.equal(page.status, 200);
  assert.equal(page.body.toString(), '<p>space and hash</p>');
  assert.equal(page.headers['content-type'], 'text/html; charset=utf-8');
  assert.equal((await v.fetchAddress(`${address}scene%20one/chunks/c1995.webp`)).body.toString(), 'texture 1995');
  // README 9.2: the viewer's files are immutable; everything else revalidates; a Range is ignored (trial).
  const js = await v.fetchAddress(`${address}assets/viewer.js`, { headers: { range: 'bytes=0-0' } });
  assert.equal(js.status, 200);
  assert.equal(js.body.toString(), 'console.log(1)');
  assert.equal(js.headers['cache-control'], 'public, max-age=31536000, immutable');
  assert.equal(js.headers['x-content-type-options'], 'nosniff');
  assert.equal((await v.fetchAddress(`${address}config/tour.json`)).headers['cache-control'], 'public, max-age=0, must-revalidate');
  assert.equal((await v.fetchAddress(`${address}nothing-here.json`)).status, 404);
});

test('republish after a one-line change sends one bucket with two files; with no change it sends nothing and makes no version', async () => {
  const { acct, tok, host } = setup();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cf host '));
  const first = await makeListing(tourFiles(40), dir);
  const one = await publish(host, first, { name: 'small-tour', siteId: SITE });
  const changed = await makeListing({ ...tourFiles(40), 'config/tour.json': '{"v":2}', 'config/site-publication.json': '{"r":2}' }, dir);
  const before = standIn.uploads.length;
  const two = await publish(host, changed, { name: 'small-tour', siteId: SITE, last: { versionId: one.versionId, manifest: one.manifest } });
  const sent = standIn.uploads.slice(before);
  assert.equal(sent.length, 1, 'one bucket');
  assert.deepEqual(sent[0].hashes.sort(), [assetHash(Buffer.from('{"v":2}'), 'json'), assetHash(Buffer.from('{"r":2}'), 'json')].sort());
  assert.equal(two.sent.files, 2);
  assert.notEqual(two.versionId, one.versionId);
  assert.equal(standIn.liveVersion(acct.id, 'small-tour').id, two.versionId);
  const address = `https://${standIn.tourHost(acct.id, 'small-tour')}/`;
  assert.equal((await verifier(tok, address).fetchAddress(`${address}config/tour.json`)).body.toString(), '{"v":2}');

  const versionsBefore = standIn.accounts.get(acct.id).scripts.get('small-tour').versions.length;
  const requestsBefore = standIn.requests.length;
  const three = await publish(host, changed, { name: 'small-tour', siteId: SITE, last: { versionId: two.versionId, manifest: two.manifest } });
  assert.equal(three.unchanged, true);
  assert.equal(three.versionId, two.versionId);
  assert.equal(standIn.accounts.get(acct.id).scripts.get('small-tour').versions.length, versionsBefore, 'no new version');
  const calls = standIn.requests.slice(requestsBefore);
  assert.ok(!calls.some((r) => r.path.endsWith('/assets-upload-session') || r.path.endsWith('/assets/upload') || WRITES.has(r.method)), calls.map((r) => `${r.method} ${r.path}`).join('\n'));
});

test('Stop during upload leaves the live version unchanged; the next publish sends only what is missing', async () => {
  const { acct, tok, host } = setup();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cf host '));
  const one = await publish(host, await makeListing(tourFiles(5), dir), { name: 'stop-tour', siteId: SITE });
  const files = tourFiles(60);
  files['config/tour.json'] = '{"v":2}';
  const listing = await makeListing(files, dir);
  const controller = new AbortController();
  const before = standIn.uploads.length;
  let events = 0;
  await assert.rejects(host.upload(listing, { name: 'stop-tour', siteId: SITE, last: { versionId: one.versionId, manifest: one.manifest } }, (p) => {
    if (p.sentFiles > 0 && ++events === 1) controller.abort();
  }, controller.signal), (e) => e.name === 'AbortError' || e.code === 'stopped');
  const partly = standIn.uploads.slice(before).reduce((t, u) => t + u.hashes.length, 0);
  assert.ok(partly > 0 && partly < 56, `sent ${partly} before stopping`);
  assert.equal(standIn.liveVersion(acct.id, 'stop-tour').id, one.versionId, 'the live version did not change');
  const address = `https://${standIn.tourHost(acct.id, 'stop-tour')}/`;
  assert.equal((await verifier(tok, address).fetchAddress(`${address}config/tour.json`)).body.toString(), '{"v":1}');
  const resumeFrom = standIn.uploads.length;
  const two = await publish(host, listing, { name: 'stop-tour', siteId: SITE, last: { versionId: one.versionId, manifest: one.manifest } });
  const rest = standIn.uploads.slice(resumeFrom).reduce((t, u) => t + u.hashes.length, 0);
  assert.equal(partly + rest, 56, 'together, each missing file was sent once');
  assert.equal(standIn.liveVersion(acct.id, 'stop-tour').id, two.versionId);
});

test('Stop before the upload and between upload and deploy changes nothing online', async () => {
  const { acct, host } = setup();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cf host '));
  const one = await publish(host, await makeListing(tourFiles(3), dir), { name: 'stop-two', siteId: SITE });
  const listing = await makeListing({ ...tourFiles(3), 'config/tour.json': '{"v":9}' }, dir);
  const stopped = new AbortController();
  stopped.abort();
  await assert.rejects(host.upload(listing, { name: 'stop-two', siteId: SITE }, () => {}, stopped.signal));
  // Uploaded and versioned, but not deployed: the version exists and is not live.
  const result = await host.upload(listing, { name: 'stop-two', siteId: SITE });
  assert.equal(standIn.liveVersion(acct.id, 'stop-two').id, one.versionId);
  await host.deploy(result, { name: 'stop-two', siteId: SITE });
  assert.equal(standIn.liveVersion(acct.id, 'stop-two').id, result.versionId);
});

test('an upload session older than 55 minutes is replaced silently; the new one asks only for what is missing', async () => {
  let clock = 1_000_000;
  const { acct, host } = setup({ now: () => clock });
  const listing = await makeListing(tourFiles(56));
  const before = standIn.requests.length;
  let advanced = false;
  const result = await publish(host, listing, { name: 'slow-link', siteId: SITE }, (p) => {
    if (!advanced && p.sentFiles > 0) {
      advanced = true;
      clock += 56 * 60 * 1000;
    }
  });
  const sessions = standIn.requests.slice(before).filter((r) => r.path.endsWith('/assets-upload-session'));
  assert.equal(sessions.length, 2);
  const uploaded = standIn.uploads.filter((u) => u.script === 'slow-link').reduce((t, u) => t + u.hashes.length, 0);
  assert.equal(uploaded, 60, 'no file was sent twice');
  assert.equal(standIn.liveVersion(acct.id, 'slow-link').id, result.versionId);
});

test('a 429 in the middle of the upload is waited out and the upload completes', async () => {
  const { acct, host, sleeps } = setup();
  standIn.switches.rateLimit(3, { path: /\/workers\/assets\/upload$/ }, 1);
  const result = await publish(host, await makeListing(tourFiles(30)), { name: 'busy-tour', siteId: SITE });
  assert.ok(sleeps.includes(3000), `waited ${sleeps}`);
  assert.equal(standIn.liveVersion(acct.id, 'busy-tour').id, result.versionId);
});

test('a Worker without Studio\'s tags is never changed: upload, deploy, put back, delete versions and remove make no write call to it', async () => {
  const { acct, api, host } = setup();
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify({ main_module: 'w.js', compatibility_date: '2026-12-01' })], { type: 'application/json' }));
  form.append('w.js', new Blob(['export default {}'], { type: 'application/javascript+module' }), 'w.js');
  await api.request('PUT', `/accounts/${acct.id}/workers/scripts/someone-else`, { form });
  const before = standIn.requests.length;
  const listing = await makeListing(tourFiles(3));
  await assert.rejects(host.upload(listing, { name: 'someone-else', siteId: SITE }), (e) => e.publishCode === 'holds-something-else');
  await assert.rejects(host.deploy({ versionId: 'x', created: false }, { name: 'someone-else', siteId: SITE }), (e) => e.publishCode === 'holds-something-else');
  await assert.rejects(host.rollback('someone-else', SITE, 'x'), (e) => e.publishCode === 'holds-something-else');
  await assert.rejects(host.deleteVersions('someone-else', SITE), (e) => e.publishCode === 'holds-something-else');
  for (const how of ['take-down', 'delete']) await assert.rejects(host.remove('someone-else', SITE, { how }), (e) => e.publishCode === 'holds-something-else');
  assert.deepEqual(writesTo(before, 'someone-else'), []);
  assert.ok(!standIn.requests.slice(before).some((r) => r.path.endsWith('/assets-upload-session')), 'not even an upload session');
  const { problems } = await host.preflight({ files: listing.files, name: 'someone-else', siteId: SITE });
  assert.deepEqual(problems.map((p) => p.code), ['holds-something-else']);
});

test('a Studio tour with a different publishing ID is refused without the named confirmation, and taken over with it', async () => {
  const { api, acct, host } = setup();
  await publish(host, await makeListing(tourFiles(2)), { name: 'shared-name', siteId: 'site-bbbb-0002' });
  const before = standIn.requests.length;
  const listing = await makeListing(tourFiles(3));
  await assert.rejects(host.upload(listing, { name: 'shared-name', siteId: SITE }), (e) => e.publishCode === 'different-tour');
  assert.deepEqual(writesTo(before, 'shared-name'), []);
  assert.deepEqual((await host.preflight({ files: listing.files, name: 'shared-name', siteId: SITE })).problems.map((p) => p.code), ['different-tour']);
  await publish(host, listing, { name: 'shared-name', siteId: SITE, confirm: ['different-tour'] });
  assert.deepEqual((await api.request('GET', `/accounts/${acct.id}/workers/scripts/shared-name/settings`)).tags, ['3dgs-studio', `site-${SITE}`]);
});

test('preflight: 20,001 files on the free plan and a file over 25 MiB are refused, named, before any upload', async () => {
  const { host } = setup();
  const files = Array.from({ length: 20_001 }, (_, i) => ({ path: `f${i}.json`, size: 2, hash: '0'.repeat(32), source: '/nonexistent' }));
  files.push({ path: 'scene one/big archive.sog', size: MAX_FILE_BYTES + 1, hash: '1'.repeat(32), source: '/nonexistent' });
  const before = standIn.requests.length;
  const { problems } = await host.preflight({ files, name: 'huge-tour', siteId: SITE });
  assert.deepEqual(problems.map((p) => p.code).sort(), ['file-too-large', 'too-many-files']);
  assert.deepEqual(problems.find((p) => p.code === 'file-too-large').values.files.map((f) => f.path), ['scene one/big archive.sog']);
  assert.deepEqual(problems.find((p) => p.code === 'too-many-files').values, { count: 20_002, limit: 20_000, plan: 'free' });
  assert.ok(!standIn.requests.slice(before).some((r) => WRITES.has(r.method)), 'nothing was written');
  // Exactly the limit is accepted.
  assert.deepEqual((await host.preflight({ files: files.slice(0, 20_000), name: 'huge-tour', siteId: SITE })).problems, []);
});

test('preflight counts Workers against the plan\'s limit on a first publish', async () => {
  const { api, acct } = setup();
  const listing = await makeListing(tourFiles(1));
  // An account already holding 100 Workers (the free plan's limit), three of them Studio tours.
  // The plain list carries no tags; Studio's own are asked for with the tags filter.
  const crowded = { request: async (method, route, options) => (method === 'GET' && /\/workers\/scripts$/.test(route)
    ? Array.from({ length: 100 }, (_, i) => ({ id: `w${i}` }))
    : method === 'GET' && /\/workers\/scripts\?tags=3dgs-studio%3Ayes$/.test(route)
      ? Array.from({ length: 3 }, (_, i) => ({ id: `w${i}` }))
      : api.request(method, route, options)) };
  const host = createWorkersHost({ client: crowded, accountId: acct.id });
  const { problems } = await host.preflight({ files: listing.files, name: 'one-more', siteId: SITE });
  assert.deepEqual(problems, [{ code: 'too-many-workers', values: { count: 100, limit: 100, mine: 3, plan: 'free' } }]);
});

test('no token, session token or completion token reaches an error, a log line or a progress event', async () => {
  const { tok, host, lines } = setup();
  const seen = [];
  const listing = await makeListing(tourFiles(12));
  standIn.switches.echo(400, { path: /\/workers\/assets\/upload$/ }, 1);
  const error = await host.upload(listing, { name: 'leaky-tour', siteId: SITE }, (p) => seen.push(p)).catch((e) => e);
  assert.ok(error instanceof Error);
  const sessionTokens = standIn.requests.filter((r) => r.path.endsWith('/assets/upload')).map((r) => r.authorization?.replace(/^Bearer /, '')).filter(Boolean);
  assert.ok(sessionTokens.length > 0);
  const everything = JSON.stringify([error.message, error.technical, error.serviceSays, { ...error }, lines, seen]);
  assert.ok(!everything.includes(tok.value), 'the API token');
  for (const jwt of sessionTokens) assert.ok(!everything.includes(jwt), 'an upload session token');
  assert.ok(!/eyJ[A-Za-z0-9_-]{4,}\./.test(everything), 'no JWT of any kind');
});

test('a file that changes after it was hashed is not sent under the old hash', async () => {
  const { host } = setup();
  const listing = await makeListing(tourFiles(2));
  await fs.writeFile(listing.files.find((f) => f.path === 'config/tour.json').source, '{"v":7}');
  await assert.rejects(host.upload(listing, { name: 'changing-tour', siteId: SITE }), (e) => e.reason === 'changed-while-sending');
});

// ----- Review findings: proof of ownership immediately before each write -----------------------

const settingsOf = (name) => ({ method: 'GET', path: new RegExp(`/workers/scripts/${name}/settings$`) });
const foreignSource = 'export default { fetch() { return new Response("their shop"); } };';
const untouched = (acct, name) => {
  const s = standIn.accounts.get(acct.id).scripts.get(name);
  assert.deepEqual(s.tags, ['production']);
  assert.equal(s.versions.length, 1, 'no version was added to their Worker');
  assert.equal(standIn.liveVersion(acct.id, name).modules[0].body.toString(), foreignSource);
  assert.ok(!standIn.accounts.get(acct.id).assetStores.get(name)?.size, 'no file went into their Worker');
};

test('first publish: a Worker that appears under the name right after the first look gets no upload session, no file and no create', async () => {
  const { acct, host } = setup();
  standIn.switches.after(() => standIn.addWorker(acct.id, 'gap-one', { tags: ['production'], source: foreignSource }), settingsOf('gap-one'));
  await assert.rejects(host.upload(await makeListing(tourFiles(30)), { name: 'gap-one', siteId: SITE }), (e) => e.publishCode === 'holds-something-else');
  untouched(acct, 'gap-one');
});

test('first publish: a Worker that appears while files are being sent gets no further file and is never overwritten', async () => {
  const { acct, host } = setup();
  let made = false;
  const progress = (p) => {
    if (!made && p.step === 'uploading') {
      made = true;
      standIn.addWorker(acct.id, 'gap-two', { tags: ['production'], source: foreignSource });
    }
  };
  await assert.rejects(host.upload(await makeListing(tourFiles(30)), { name: 'gap-two', siteId: SITE }, progress), (e) => e.publishCode === 'holds-something-else');
  assert.ok(made);
  untouched(acct, 'gap-two');
});

test('first publish: a Worker that appears in the last instant before the create is detected and reported, and the address is not switched on', async () => {
  // The residual race: Cloudflare's upload of a Worker overwrites what holds the name, and no
  // create-only form of it is documented. Studio checks right before, and proves right after.
  const { acct, host } = setup();
  standIn.switches.before(() => { standIn.addWorker(acct.id, 'gap-three', { tags: ['production'], source: foreignSource }); }, { method: 'PUT', path: /\/workers\/scripts\/gap-three$/ });
  const error = await host.upload(await makeListing(tourFiles(5)), { name: 'gap-three', siteId: SITE }).catch((e) => e);
  assert.equal(error.publishCode, 'holds-something-else');
  assert.equal(error.replaced, true);
  assert.match(error.message, /may have replaced/);
  assert.equal(standIn.accounts.get(acct.id).scripts.get('gap-three').subdomain.enabled, false, 'its address was not switched on');
  // The overwrite itself is the one write this test provokes on purpose.
  assert.deepEqual(standIn.foreignWrites.splice(0).map((w) => `${w.method} ${w.name}`), ['PUT gap-three']);
});

test('update: a Worker that loses this tour\'s tags right after the first look gets no upload session, no file, no version', async () => {
  const { acct, host } = setup();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cf host '));
  const one = await publish(host, await makeListing(tourFiles(3), dir), { name: 'retagged', siteId: SITE });
  const before = standIn.requests.length;
  standIn.switches.after(() => { standIn.accounts.get(acct.id).scripts.get('retagged').tags = ['production']; }, settingsOf('retagged'));
  await assert.rejects(host.upload(await makeListing({ ...tourFiles(3), 'config/tour.json': '{"v":5}' }, dir), { name: 'retagged', siteId: SITE, last: { versionId: one.versionId } }), (e) => e.publishCode === 'holds-something-else');
  assert.ok(!standIn.requests.slice(before).some((r) => r.path.endsWith('/assets-upload-session') || r.path.endsWith('/assets/upload')), 'no session, no file');
  assert.deepEqual(writesTo(before, 'retagged'), []);
});

test('deploy and put back check the tags immediately before each write', async () => {
  const { acct, host } = setup();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cf host '));
  const one = await publish(host, await makeListing(tourFiles(2), dir), { name: 'late-change', siteId: SITE });
  const two = await host.upload(await makeListing({ ...tourFiles(2), 'config/tour.json': '{"v":3}' }, dir), { name: 'late-change', siteId: SITE });
  // The tags go after the deployment is made and before the address is switched on.
  standIn.accounts.get(acct.id).scripts.get('late-change').subdomain.enabled = false;
  standIn.switches.after(() => { standIn.accounts.get(acct.id).scripts.get('late-change').tags = ['production']; }, { method: 'POST', path: /\/late-change\/deployments$/ });
  await assert.rejects(host.deploy(two, { name: 'late-change', siteId: SITE }), (e) => e.publishCode === 'holds-something-else');
  assert.equal(standIn.accounts.get(acct.id).scripts.get('late-change').subdomain.enabled, false, 'the address was not switched on');
  // Put back: the tags go after the version list was read.
  standIn.accounts.get(acct.id).scripts.get('late-change').tags = ['3dgs-studio', `site-${SITE}`];
  standIn.switches.after(() => { standIn.accounts.get(acct.id).scripts.get('late-change').tags = ['production']; }, { method: 'GET', path: /\/late-change\/versions$/ });
  const before = standIn.requests.length;
  await assert.rejects(host.rollback('late-change', SITE, one.versionId), (e) => e.publishCode === 'holds-something-else');
  assert.deepEqual(writesTo(before, 'late-change'), []);
});

test('delete earlier versions deletes only versions Studio made for this tour, and checks the tags before each deletion', async () => {
  const { api, acct, host } = setup();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cf host '));
  await publish(host, await makeListing(tourFiles(2), dir), { name: 'mixed', siteId: SITE });
  // A version someone made with another tool: no Studio message.
  const meta = new FormData();
  meta.append('metadata', new Blob([JSON.stringify({ main_module: 'w.js', compatibility_date: '2026-12-01' })], { type: 'application/json' }));
  meta.append('w.js', new Blob(['export default {}'], { type: 'application/javascript+module' }), 'w.js');
  const theirs = await api.request('POST', `/accounts/${acct.id}/workers/scripts/mixed/versions`, { form: meta });
  await publish(host, await makeListing({ ...tourFiles(2), 'config/tour.json': '{"v":2}' }, dir), { name: 'mixed', siteId: SITE });
  await publish(host, await makeListing({ ...tourFiles(2), 'config/tour.json': '{"v":3}' }, dir), { name: 'mixed', siteId: SITE });
  const out = await host.deleteVersions('mixed', SITE);
  assert.equal(out.deleted.length, 2);
  assert.deepEqual(out.skipped, [theirs.id]);
  assert.ok(standIn.accounts.get(acct.id).scripts.get('mixed').versions.some((v) => v.id === theirs.id), 'their version stays');
  // With the tags gone after the first deletion, nothing more is deleted.
  await publish(host, await makeListing({ ...tourFiles(2), 'config/tour.json': '{"v":4}' }, dir), { name: 'mixed', siteId: SITE });
  await publish(host, await makeListing({ ...tourFiles(2), 'config/tour.json': '{"v":5}' }, dir), { name: 'mixed', siteId: SITE });
  standIn.switches.after(() => { standIn.accounts.get(acct.id).scripts.get('mixed').tags = ['production']; }, { method: 'DELETE', path: /\/mixed\/versions\/[^/]+$/ });
  await assert.rejects(host.deleteVersions('mixed', SITE), (e) => e.publishCode === 'holds-something-else');
  const deletes = standIn.requests.filter((r) => r.method === 'DELETE' && /\/mixed\/versions\//.test(r.path));
  assert.equal(deletes.length, 3, 'two earlier, then one before the tags went');
});

test('preflight counts Studio\'s own Workers with the tags filter: the plain list carries no tags', async () => {
  const { acct, host } = setup();
  for (let i = 0; i < 97; i += 1) standIn.addWorker(acct.id, `other-${i}`);
  for (let i = 0; i < 3; i += 1) standIn.addWorker(acct.id, `studio-${i}`, { tags: ['3dgs-studio', `site-studio-000${i}`] });
  const listing = await makeListing(tourFiles(1));
  const { problems } = await host.preflight({ files: listing.files, name: 'one-more', siteId: SITE });
  assert.deepEqual(problems, [{ code: 'too-many-workers', values: { count: 100, limit: 100, mine: 3, plan: 'free' } }]);
});
