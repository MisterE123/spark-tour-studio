// What the owner's first real publish showed (slow-down waits, then "{sent} of {total} were sent before the connection
// dropped", Technical details "Cloudflare did not answer."), reproduced against the stand-in: a slow uplink, a share of
// 429s for a while, an upload session that runs out, a connection dropped mid-body; and Continue sending only the rest.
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
const { createClient, routeShape, RETRY_WAITS } = require('../desktop/cloudflare/api.cjs');

const standIn = await startStandIn({ minPartSize: 16 * 1024 });
guardForeignWrites(standIn, test);
test.after(() => standIn.close());

async function setup({ chunks = 40, client = {} } = {}) {
  const t = await makeTour({ chunks });
  const acct = standIn.addAccount({ subdomain: `ru${Math.random().toString(36).slice(2, 8)}` });
  const tok = standIn.addToken({ accounts: [acct.id] });
  const sleeps = [];
  const method = cloudflareMethod({
    userData: t.userData,
    cloudflare: {
      connection: fakeConnection({ token: tok.value, tokenId: tok.id, accountId: acct.id, accountName: 'A', network: standIn.network }),
      cache: path.join(t.userData, 'site-staging'), dist: t.dist, sleep: async () => {}, apiSleep: async (ms) => { sleeps.push(ms); },
      verifyTimeoutMs: 50, verifyEveryMs: 1, hasher: createHasher({ threads: 0 }), ...client,
    },
  });
  const run = createPublishRun({ methods: new Map([['cloudflare', method]]) });
  const events = [];
  const publish = () => run.now({ root: t.root, project: t.project, hosting: t.hosting, sources: {} }, { destination: 'cloudflare', setup: { name: 'harbour-tour' }, progress: (e) => events.push(e) });
  const uploadPath = `/client/v4/accounts/${acct.id}/workers/assets/upload`;
  const uploads = () => standIn.uploads.filter((u) => u.accountId === acct.id);
  return { t, acct, tok, run, publish, events, sleeps, uploadPath, uploads };
}

test('a dropped connection on every try ends as upload-interrupted with the counts and a diagnosis; Continue sends only the rest', async () => {
  const s = await setup();
  // Let the first bucket through, then drop every try of the next one mid-body, more times than Studio retries.
  let first = true;
  standIn.switches.before(() => { if (first) { first = false; standIn.switches.dropBody(100, { method: 'POST', path: s.uploadPath }, 3 * (RETRY_WAITS.length + 1)); } }, { method: 'POST', path: s.uploadPath });
  const result = await s.publish();
  assert.equal(result.state, 'failed', JSON.stringify(result));
  const problem = result.problems[0];
  assert.equal(problem.code, 'upload-interrupted');
  assert.ok(Number.isFinite(problem.values.sent) && Number.isFinite(problem.values.total), JSON.stringify(problem.values));
  assert.ok(problem.values.sent < problem.values.total);
  // Technical details: the stage, the counts, the request's shape, the attempts, the waiting, the last network error.
  const technical = problem.technical;
  assert.match(technical, /^Website files, \d+ of \d+ files sent\. /, technical);
  assert.match(technical, /POST \/accounts\/:account\/workers\/assets\/upload\?base64/, technical);
  assert.match(technical, new RegExp(`${RETRY_WAITS.length + 1} attempts`), technical);
  assert.match(technical, /waiting; last: network/, technical);
  for (const secret of [s.acct.id, s.tok.value, 'harbour-tour']) assert.ok(!technical.includes(secret), 'no ' + secret.slice(0, 8));
  // Every wait on the way was a retry, not Cloudflare asking to slow down.
  const waits = s.events.filter((e) => e.waitSeconds);
  assert.ok(waits.length >= RETRY_WAITS.length && waits.every((e) => e.waitReason === 'retry'), JSON.stringify(waits.slice(0, 3)));
  // Continue: only what Cloudflare does not have yet is sent.
  standIn.switches.clear();
  // What Cloudflare (the stand-in) really holds for this name after the interrupted publish.
  const account = standIn.accounts.get(s.acct.id);
  const held = new Set([...(account.pendingStores?.get('harbour-tour')?.keys() ?? []), ...(account.assetStores?.get('harbour-tour')?.keys() ?? [])]);
  const acceptedBefore = held;
  assert.ok(acceptedBefore.size > 0, 'some files were accepted before the drops');
  const before = s.uploads().length;
  const again = await s.publish();
  assert.equal(again.state, 'in-sync', JSON.stringify(again.problems));
  const resent = s.uploads().slice(before).flatMap((u) => u.hashes);
  assert.ok(resent.length > 0, 'the rest was sent');
  const twice = resent.filter((hash) => acceptedBefore.has(hash));
  assert.deepEqual(twice, [], 'a file Cloudflare already had is not sent again: ' + JSON.stringify({before, after: s.uploads().length, resent: resent.length, accepted: acceptedBefore.size}));
});

test('a share of 429s for a while: Studio honours retry-after, every request of the stage waits, and the publish finishes', async () => {
  const s = await setup({ chunks: 60 });
  standIn.switches.rateLimitShare(3, { method: 'POST', path: s.uploadPath }, { every: 2, forMs: 60_000 });
  const result = await s.publish();
  standIn.switches.clear();
  assert.equal(result.state, 'in-sync', JSON.stringify(result.problems));
  const waits = s.events.filter((e) => e.waitSeconds);
  assert.ok(waits.length > 0 && waits.every((e) => e.waitReason === 'rate' && e.waitSeconds === 3), JSON.stringify(waits.slice(0, 3)));
  assert.ok(s.sleeps.filter((ms) => ms === 3000).length >= 1);
});

test('one 429 pauses the other requests of the same client (the whole stage slows down)', async () => {
  const acct = standIn.addAccount({ subdomain: `pc${Math.random().toString(36).slice(2, 8)}` });
  const tok = standIn.addToken({ accounts: [acct.id] });
  let clock = Date.now();
  const sleeps = [];
  const api = createClient({ token: tok.value, network: standIn.network, now: () => clock, sleep: async (ms) => { sleeps.push(ms); clock += ms; } });
  test.after(() => api.close());
  const a = `/accounts/${acct.id}`;
  standIn.switches.rateLimit(5, { path: `/client/v4${a}/workers/scripts` });
  await api.request('GET', `${a}/workers/scripts`);
  // Another request of the same client, right after: it waits for what is left of the pause.
  clock -= 2000;
  const waits = [];
  await api.request('GET', `${a}/workers/subdomain`, { onWait: (w) => waits.push(w) }).catch(() => {});
  assert.deepEqual(waits, [{ seconds: 2, reason: 'rate-limited', paced: true }]);
  assert.deepEqual(sleeps, [5000, 2000]);
});

test('an upload session that runs out mid-publish is replaced, and only the missing files are asked for again', async () => {
  const s = await setup({ chunks: 60 });
  // After the first bucket, Cloudflare's clock passes the session's hour.
  let done = false;
  standIn.switches.after(() => { if (!done) { done = true; standIn.advanceClock(2 * 3_600_000); } }, { method: 'POST', path: s.uploadPath });
  const result = await s.publish();
  standIn.switches.clear();
  assert.equal(result.state, 'in-sync', JSON.stringify(result.problems));
  const sessions = standIn.requests.filter((r) => r.path.endsWith('/assets-upload-session') && r.path.includes(s.acct.id));
  assert.ok(sessions.length >= 2, 'a new session was started');
  const all = s.uploads().flatMap((u) => u.hashes);
  const accepted = s.uploads().filter((u, i) => i === 0).flatMap((u) => u.hashes);
  for (const hash of accepted) assert.equal(all.filter((h) => h === hash).length, 1, 'no file accepted before the new session is sent twice');
  assert.ok(!s.events.some((e) => e.step === 'failed'));
  standIn.advanceClock(-2 * 3_600_000); // back to now: R2 checks the request time
});

test('a slow uplink is not a timeout: no progress is, a long steady upload is not', async () => {
  const acct = standIn.addAccount({ subdomain: `sl${Math.random().toString(36).slice(2, 8)}` });
  const tok = standIn.addToken({ accounts: [acct.id] });
  const api = createClient({ token: tok.value, network: standIn.network, timeoutMs: 2000, sleep: async () => {} });
  test.after(() => api.close());
  const a = `/accounts/${acct.id}`;
  const path = `/client/v4${a}/workers/scripts/slow-site`;
  // 16 MB read at 2 MB/s: eight seconds, four times the 2 s limit, with bytes moving all the time. Before the
  // fix the socket's own timeout cut it after 2 s and the request was sent again (and again, on a real uplink).
  standIn.switches.slowBody(2_000_000, { method: 'PUT', path });
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify({ main_module: 'w.js', tags: ['3dgs-studio'] })], { type: 'application/json' }));
  form.append('w.js', new Blob(['export default {}; //' + 'x'.repeat(16_000_000)], { type: 'application/javascript+module' }), 'w.js');
  const before = standIn.requests.length;
  const started = Date.now();
  await api.request('PUT', `${a}/workers/scripts/slow-site`, { form });
  assert.ok(Date.now() - started > 5000, 'the body really took longer than the limit');
  assert.equal(standIn.requests.slice(before).filter((r) => r.path === path).length, 1, 'sent once, not retried');
  // No progress at all is still a timeout.
  const quiet = createClient({ token: tok.value, network: standIn.network, timeoutMs: 300, sleep: async () => {} });
  test.after(() => quiet.close());
  standIn.switches.slow(2000, { path: `/client/v4${a}/workers/scripts` }, RETRY_WAITS.length + 1);
  await assert.rejects(quiet.request('GET', `${a}/workers/scripts`), (e) => e.code === 'no-answer' && /nothing sent or received for 0 s|attempts/.test(e.technical));
  standIn.switches.clear();
});

test('route shapes carry no identifiers', () => {
  assert.equal(routeShape('POST', '/accounts/0123456789abcdef0123456789abcdef/workers/scripts/harbour-tour/assets-upload-session'), 'POST /accounts/:account/workers/scripts/:name/assets-upload-session');
  assert.equal(routeShape('POST', '/accounts/0123456789abcdef0123456789abcdef/workers/assets/upload?base64=true'), 'POST /accounts/:account/workers/assets/upload?base64');
  assert.equal(routeShape('DELETE', '/accounts/x/workers/scripts/harbour/versions/1f2e'), 'DELETE /accounts/:account/workers/scripts/:name/versions/:version');
  assert.equal(routeShape('GET', '/accounts/x/r2/buckets/harbour-tour-files'), 'GET /accounts/:account/r2/buckets/:bucket');
});

test('storage only just switched on: the first write into the new bucket is tried again, the panel says why, the publish goes on', async () => {
  const fs = await import('node:fs/promises');
  const crypto = await import('node:crypto');
  const s = await setup({ chunks: 3, client: { bigFileBytes: 100_000, partBytes: 16 * 1024 } });
  await fs.mkdir(path.join(s.t.root, 'big'), { recursive: true });
  await fs.writeFile(path.join(s.t.root, 'cover #1.webp'), crypto.randomBytes(150_000));
  // R2 refuses the keys for the first three writes after the bucket is made, as right after switching it on.
  standIn.switches.answer(403, { method: 'PUT', host: /r2\.cloudflarestorage\.com$/, path: /studio\/marker\.json$/ }, 3, '<Error><Code>AccessDenied</Code><Message>Access Denied</Message></Error>');
  const result = await s.publish();
  standIn.switches.clear();
  assert.equal(result.state, 'in-sync', JSON.stringify(result.problems));
  const waits = s.events.filter((e) => e.waitReason === 'storage');
  assert.equal(waits.length, 3, JSON.stringify(s.events.filter((e) => e.waitSeconds)));
  assert.ok(waits.every((e) => e.waitSeconds === 5));
  assert.ok(s.acct.buckets.get('harbour-tour-files').objects.has('studio/marker.json'), 'the bucket is marked');
});

test('R8: Stop while large files are sent gives a stopped problem whose words have no placeholder', async () => {
  const fs = await import('node:fs/promises');
  const crypto = await import('node:crypto');
  const { registerHooks } = await import('node:module');
  const hook = registerHooks({ resolve(specifier, context, next) {
    if (specifier === './publish-wording' && /cloudflare-panel-text\.ts$/.test(context.parentURL ?? '')) return next('./publish-wording.ts', context);
    return next(specifier, context);
  } });
  const cf = await import('../src/cloudflare-panel-text.ts');
  hook.deregister();
  const s = await setup({ chunks: 3, client: { bigFileBytes: 100_000, partBytes: 16 * 1024 } });
  await fs.writeFile(path.join(s.t.root, 'cover #1.webp'), crypto.randomBytes(150_000));
  let stopped = false;
  const result = await s.run.now({ root: s.t.root, project: s.t.project, hosting: s.t.hosting, sources: {} }, { destination: 'cloudflare', setup: { name: 'harbour-tour' }, progress: (e) => {
    if (!stopped && e.stage === 'storage' && e.total > 0) { stopped = true; s.run.stop(); }
  } });
  assert.equal(result.state, 'stopped', JSON.stringify(result));
  const problem = result.problems[0];
  assert.equal(problem.code, 'upload-stopped');
  assert.deepEqual(problem.values, { sent: 0, total: 1 });
  const words = cf.problem(problem.code, problem.values);
  assert.ok(!/[{}]/.test(words.headline + words.sentence), JSON.stringify(words));
  assert.match(words.sentence, /^0 of 1 were sent\. The tour online has not changed\./);
  const none = cf.problem('upload-stopped', {});
  assert.ok(!/[{}]/.test(none.headline + none.sentence), JSON.stringify(none));
  assert.equal(s.acct.scripts.has('harbour-tour'), false, 'nothing went online');
});

test('R10: Cloudflare error 1042 from the new address for a moment during a first publish is "not showing yet", not a failure', async () => {
  const s = await setup({ chunks: 3 });
  const host = standIn.tourHost(s.acct.id, 'harbour-tour');
  standIn.switches.answer(404, { host }, 3, 'error code: 1042');
  const result = await s.publish();
  standIn.switches.clear();
  assert.equal(result.state, 'in-sync', JSON.stringify(result.problems));
});

test('R10: 1042 on a file check after the version shows is looked at again, not failed at once', async () => {
  const s = await setup({ chunks: 3 });
  const host = standIn.tourHost(s.acct.id, 'harbour-tour');
  standIn.switches.answer(404, { host, method: 'HEAD' }, 2, 'error code: 1042');
  const result = await s.publish();
  standIn.switches.clear();
  assert.equal(result.state, 'in-sync', JSON.stringify(result.problems));
});
