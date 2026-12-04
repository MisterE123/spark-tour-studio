// CF2 wired to CF7: the token half and the destination half meet, against the stand-in only.
// connect with a fake token -> publish -> republish one changed file -> versions -> put back ->
// the token expires at the stand-in -> sign-in state, stored token gone -> connect again -> publish.
// Then a planted-token sweep over everything Studio returned, logged, stored, staged and published.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { startStandIn, guardForeignWrites } from './stand-in/cloudflare.mjs';
import { fakeSafeStorage } from './stand-in/safe-storage.mjs';
import { makeTour } from './cloudflare-tour-fixture.mjs';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { createConnection } = require('../desktop/cloudflare/connect.cjs');
const { createCredentialStore } = require('../desktop/cloudflare/credentials.cjs');
const { cloudflareHandlers } = require('../desktop/cloudflare/bridge.cjs');
const { cloudflareMethod } = require('../desktop/publish-methods/cloudflare.cjs');
const { createPublishRun } = require('../desktop/publish-run.cjs');
const { createHasher } = require('../desktop/cloudflare/hash-cache.cjs');
const record = require('../desktop/publish-record.cjs');

const standIn = await startStandIn();
guardForeignWrites(standIn, test);
test.after(() => standIn.close());

// An obvious fake of the trial's shape (cfat_ + 48), random so no six of its characters occur by chance.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const fakeToken = () => 'cfat_' + [...crypto.randomBytes(48)].map((b) => ALPHABET[b % ALPHABET.length]).join('');

async function allFiles(folder) {
  const out = [];
  for (const entry of await fs.readdir(folder, { withFileTypes: true }).catch(() => [])) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) out.push(...await allFiles(file));
    else out.push(file);
  }
  return out;
}

// Studio as main.cjs wires it: one store, one connection, the bridge's handlers and the destination.
async function studio() {
  const t = await makeTour({ chunks: 6 });
  const acct = standIn.addAccount({ name: 'Fake Account', subdomain: `e2e${crypto.randomBytes(3).toString('hex')}` });
  const logs = [];
  const safeStorage = fakeSafeStorage();
  const store = createCredentialStore({ userData: t.userData, safeStorage });
  // The connection keeps this computer's clock; the stand-in's clock is Cloudflare's.
  const connection = createConnection({ store, network: standIn.network, log: (line) => logs.push(line), clientDefaults: { sleep: async () => {} } });
  const method = cloudflareMethod({
    userData: t.userData,
    cloudflare: {
      connection, cache: path.join(t.userData, 'site-staging'), dist: t.dist,
      sleep: async () => {}, apiSleep: async () => {}, verifyTimeoutMs: 50, verifyEveryMs: 1,
      hasher: createHasher({ threads: 0 }), log: (line) => logs.push(line),
    },
  });
  const opened = [];
  const handlers = cloudflareHandlers({
    connection,
    openExternal: async (url) => opened.push(url),
    licence: { source: fileURLToPath(new URL('../LICENSE', import.meta.url)), folder: t.userData, openPath: async (file) => { opened.push(file); return ''; } },
    checkLive: () => method.checkLive(t.root),
  });
  // Every value that crosses to the renderer, as Electron would serialise it.
  const toRenderer = [];
  const ipc = async (channel, ...args) => {
    try {
      const value = await handlers[channel](...args);
      toRenderer.push(structuredClone(value));
      return value;
    } catch (error) {
      toRenderer.push(error.message);
      throw error;
    }
  };
  const run = createPublishRun({ methods: new Map([['cloudflare', method]]) });
  const returned = [];
  const events = [];
  const publish = async (confirm = []) => {
    const result = await run.now({ root: t.root, project: t.project, hosting: t.hosting, sources: t.sources }, { destination: 'cloudflare', setup: { name: 'harbour-tour' }, confirm, progress: (e) => events.push(e) });
    returned.push(result);
    return result;
  };
  return { t, acct, logs, store, connection, method, handlers, ipc, toRenderer, run, publish, returned, events, opened };
}

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

test('connect, publish, republish, versions, put back, token expires, sign in again, publish; no piece of either token anywhere', async () => {
  const s = await studio();
  const first = standIn.addToken({ value: fakeToken(), accounts: [s.acct.id] });

  // Connect with the pasted token through the bridge, as the panel would.
  const before = await s.ipc('cloudflare:status');
  assert.equal(before.state, 'connect');
  assert.equal(before.reason, 'no-token');
  const connected = await s.ipc('cloudflare:connect', `  ${first.value}\n`);
  assert.equal(connected.state, 'connected', JSON.stringify(connected));
  assert.equal(connected.account.id, s.acct.id);
  assert.equal(connected.noticeAcknowledged, false);
  assert.equal((await s.ipc('cloudflare:notice')).acknowledged, false);
  assert.deepEqual(await s.ipc('cloudflare:acknowledge-notice'), { acknowledged: true });
  assert.equal((await s.ipc('cloudflare:notice')).acknowledged, true);

  // Publish.
  const published = await s.publish();
  assert.equal(published.state, 'in-sync', JSON.stringify(published.problems));
  const firstVersion = (await record.readRecord(s.t.root)).places.cloudflare.last.versionId;

  // Republish with one changed file: one upload request, carrying that file and the version file.
  await fs.writeFile(path.join(s.t.root, 'cover #1.webp'), crypto.randomBytes(2999));
  const uploadsBefore = standIn.uploads.length;
  const republished = await s.publish();
  assert.equal(republished.state, 'in-sync', JSON.stringify(republished.problems));
  const sent = standIn.uploads.slice(uploadsBefore);
  assert.equal(sent.length, 1, 'one upload');
  assert.equal(sent[0].hashes.length, 2, 'the changed file and the version file');

  // Versions, newest first; put back the first.
  const place = (await record.readRecord(s.t.root)).places.cloudflare;
  const listed = await s.method.versions({ place });
  assert.equal(listed.versions.length, 2);
  assert.equal(listed.versions[0].live, true);
  assert.equal(listed.versions[1].id, firstVersion);
  const writesBefore = standIn.requests.length;
  const putBack = await s.method.rollback({ id: firstVersion, tour: { root: s.t.root } });
  assert.equal(putBack.state, 'earlier-published');
  assert.equal(standIn.liveVersion(s.acct.id, 'harbour-tour').id, firstVersion);
  assert.ok(!standIn.requests.slice(writesBefore).some((r) => r.path.includes('assets/upload')), 'nothing uploaded');
  s.returned.push(listed, putBack);

  // The token expires at Cloudflare (the stand-in's clock passes its expiry; this computer's does not).
  first.expiresOn = new Date(standIn.now() + 60_000).toISOString();
  standIn.advanceClock(120_000);
  s.t.project.title = 'After expiry';
  const refused = await s.publish();
  assert.equal(refused.state, 'failed');
  assert.equal(refused.problems[0].code, 'sign-in-needed', JSON.stringify(refused.problems));
  assert.equal(s.store.load(), null, 'the stored token is gone');
  assert.equal(s.store.info().hasToken, false);
  assert.equal(s.store.info().accountId, s.acct.id, 'the account is remembered for the sign-in screen');
  const signedOut = await s.ipc('cloudflare:status');
  assert.equal(signedOut.state, 'connect');
  assert.equal(signedOut.reason, 'refused');
  assert.equal(signedOut.account.id, s.acct.id);
  // Every other operation now gives the sign-in state without a request carrying a token.
  const quiet = standIn.requests.length;
  await assert.rejects(s.method.versions({ place }), (e) => e.publishCode === 'sign-in-needed');
  assert.equal((await s.method.status({ place })).signedIn, false);
  assert.equal(standIn.requests.length, quiet, 'no request without a token');

  // Connect again with a new token; publishing works.
  const second = standIn.addToken({ value: fakeToken(), accounts: [s.acct.id] });
  assert.equal((await s.ipc('cloudflare:connect', second.value)).state, 'connected');
  const again = await s.publish();
  assert.equal(again.state, 'in-sync', JSON.stringify(again.problems));
  assert.notEqual(standIn.liveVersion(s.acct.id, 'harbour-tour').id, firstVersion, 'a new version is online');
  assert.equal((await s.ipc('cloudflare:check')).state, 'connected');
  assert.ok(!standIn.requests.slice(quiet).some((r) => WRITES.has(r.method) && r.authorization?.includes(first.value)), 'the expired token was not used again');

  // Planted-token sweep: no six consecutive characters of either token (prefix excepted) in any
  // returned state, IPC value, progress event, log line, project or userData file (records, staging,
  // hash cache; the credentials file holds only the sealed form), or in the published files.
  const published_files = [...standIn.accounts.get(s.acct.id).assetStores.get('harbour-tour').values()].map((a) => a.body.toString('latin1'));
  const files = [];
  for (const file of [...await allFiles(s.t.root), ...await allFiles(s.t.userData)]) files.push([file, await fs.readFile(file, 'latin1')]);
  const sources = [
    ['returned states', JSON.stringify(s.returned)],
    ['IPC to the renderer', JSON.stringify(s.toRenderer)],
    ['progress events', JSON.stringify(s.events)],
    ['log lines', s.logs.join('\n')],
    ['published files', published_files.join('\n')],
    ...files.map(([file, text]) => [path.relative(s.t.base, file), text]),
  ];
  assert.ok(s.logs.length > 0, 'something was logged');
  assert.ok(files.some(([file]) => file.endsWith('cloudflare-credentials.bin')), 'the sealed credentials file was searched too');
  for (const token of [first.value, second.value]) {
    for (let i = 0; i + 6 <= token.length; i += 1) {
      const piece = token.slice(i, i + 6);
      if (piece.startsWith('cfat_')) continue;
      for (const [label, text] of sources) assert.equal(text.includes(piece), false, `${label}: "${piece}" of a token found`);
    }
  }
});

test('a token that expires by this computer\'s clock gives the sign-in state without a request', async () => {
  const s = await studio();
  const tok = standIn.addToken({ value: fakeToken(), accounts: [s.acct.id] });
  tok.expiresOn = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  assert.equal((await s.ipc('cloudflare:connect', tok.value)).expiry, 'set');
  const local = createConnection({ store: s.store, network: standIn.network, now: () => Date.now() + 2 * 60 * 60 * 1000 });
  const method = cloudflareMethod({ userData: s.t.userData, cloudflare: { connection: local, dist: s.t.dist } });
  const before = standIn.requests.length;
  await assert.rejects(method.versions({ place: { name: 'harbour-tour', siteId: crypto.randomUUID() } }), (e) => e.publishCode === 'sign-in-needed' && e.problemValues?.reason === 'expired');
  assert.equal(standIn.requests.length, before);
  assert.equal(s.store.load(), null);
  assert.equal(local.status().reason, 'expired');
});

test('bridge: the pasted token never comes back, errors are redacted, links are Studio\'s own', async () => {
  const token = fakeToken();
  const opened = [];
  const leaky = {
    status: () => ({ state: 'connected', account: { id: 'a'.repeat(32), name: 'Fake' } }),
    connect: async (pasted) => { if (pasted.includes('throw')) throw Object.assign(new Error(`Cloudflare said no to ${pasted}`), { token: pasted }); return { state: 'unexpected', technical: `echo ${pasted}` }; },
    check: async () => { throw new Error(`Authorization: Bearer ${token}`); },
    acknowledgeNotice: (id) => ({ acknowledged: id === 'a'.repeat(32) }),
    noticeAcknowledged: () => false,
    disconnect: () => ({ state: 'connect', reason: 'disconnected', canStore: true }),
  };
  const h = cloudflareHandlers({ connection: leaky, openExternal: async (url) => opened.push(url) });
  const echoed = await h['cloudflare:connect'](token);
  assert.ok(!JSON.stringify(echoed).includes(token.slice(5, 11)), 'a returned state is redacted with the pasted token');
  await assert.rejects(h['cloudflare:connect'](token + 'throw'), (e) => !e.message.includes(token.slice(8, 14)) && e.token === undefined && /said no/.test(e.message));
  await assert.rejects(h['cloudflare:check'](), (e) => !e.message.includes(token.slice(8, 14)));
  assert.deepEqual(await h['cloudflare:connect'](42), { state: 'refused', reason: 'not-a-token' });
  assert.deepEqual(await h['cloudflare:acknowledge-notice']('someone-else'), { acknowledged: true }, 'the account comes from this computer, not the renderer');
  const help = await h['cloudflare:token-help']();
  assert.match(help.link, /^https:\/\/dash\.cloudflare\.com\/\?to=\/:account\/api-tokens&/);
  assert.ok(help.instructions.length >= 1);
  assert.deepEqual((await h['cloudflare:dashboard-links']('r2')).account, `https://dash.cloudflare.com/${'a'.repeat(32)}/r2/overview`);
  await h['cloudflare:open-token-page']('user');
  await h['cloudflare:open-dashboard']('workers-plans', { form: 'account' });
  await assert.rejects(h['cloudflare:open-dashboard']('https://elsewhere.example/'), /Unknown Cloudflare page/);
  assert.ok(opened.every((url) => url.startsWith('https://dash.cloudflare.com/')), opened.join(' '));
  const notice = await h['cloudflare:notice']();
  assert.equal(notice.id, 'K50');
  assert.match(notice.body, /MIT License/);
  await assert.rejects(h['cloudflare:open-licence'](), /not available/);
});
