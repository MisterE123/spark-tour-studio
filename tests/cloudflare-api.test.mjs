import test from 'node:test';
import assert from 'node:assert/strict';
import util from 'node:util';
import { createRequire } from 'node:module';
import { startStandIn } from './stand-in/cloudflare.mjs';

const require = createRequire(import.meta.url);
const { createClient, CloudflareError, RETRY_WAITS } = require('../desktop/cloudflare/api.cjs');
const TRIES = RETRY_WAITS.length + 1;

const standIn = await startStandIn();
// No guardForeignWrites here: these tests drive the API client itself against Workers they make
// without tags; no Studio code decides anything in them.
test.after(() => standIn.close());

// A fresh account and token for each test, so tests do not see each other's state.
function setup({ account = {}, token = {}, client = {} } = {}) {
  const acct = standIn.addAccount({ subdomain: `sub${Math.random().toString(36).slice(2, 8)}`, ...account });
  const tok = standIn.addToken({ accounts: [acct.id], ...token });
  const sleeps = [];
  const lines = [];
  const api = createClient({
    token: tok.value,
    network: standIn.network,
    sleep: async (ms) => { sleeps.push(ms); }, // fake timers: record the wait, do not wait
    log: (line) => lines.push(line),
    ...client,
  });
  test.after(() => api.close());
  return { acct, tok, api, sleeps, lines, a: `/accounts/${acct.id}` };
}

async function rejection(promise) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  assert.fail('expected the call to fail');
}

const countRequests = (predicate) => standIn.requests.filter(predicate).length;

// ---------------------------------------------------------------------------

test('a request returns Cloudflare\'s result and sends the token only to the API host', async () => {
  const { api, a, tok } = setup();
  const before = standIn.requests.length;
  const result = await api.request('GET', `${a}/tokens/verify`);
  assert.deepEqual(result, { id: tok.id, status: 'active' });
  const sent = standIn.requests.slice(before);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].host, 'api.cloudflare.com');
  assert.equal(sent[0].path, `/client/v4${a}/tokens/verify`);
  assert.equal(sent[0].authorization, `Bearer ${tok.value}`);
});

test('envelope: true returns the whole answer, for result_info', async () => {
  const { api } = setup();
  const answer = await api.request('GET', '/accounts', { envelope: true });
  assert.equal(answer.success, true);
  assert.equal(answer.result.length, 1);
  assert.equal(answer.result_info.count, 1);
});

test('a JSON body and a FormData form are both sent', async () => {
  const { api, a } = setup();
  const bucket = await api.request('POST', `${a}/r2/buckets`, { body: { name: 'form-test-files' } });
  assert.equal(bucket.name, 'form-test-files');
  await api.request('PUT', `${a}/workers/scripts/form-test`, { form: moduleForm() });
  const form = new FormData();
  form.append('settings', new Blob([JSON.stringify({ tags: ['3dgs-studio'] })], { type: 'application/json' }));
  const settings = await api.request('PATCH', `${a}/workers/scripts/form-test/settings`, { form });
  assert.deepEqual(settings.tags, ['3dgs-studio']);
});

function moduleForm(metadata = {}) {
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify({ main_module: 'index.js', ...metadata })], { type: 'application/json' }));
  form.append('index.js', new Blob(['export default { fetch() { return new Response("ok"); } }'], { type: 'application/javascript+module' }), 'index.js');
  return form;
}

// ---------------------------------------------------------------------------
// Error mapping (README 5.4; plan CF3's list)

test('401 maps to sign-in-needed (revoked token)', async () => {
  const { api, a } = setup({ token: { status: 'revoked' } });
  const error = await rejection(api.request('GET', `${a}/workers/scripts`));
  assert.ok(error instanceof CloudflareError);
  assert.equal(error.code, 'sign-in-needed');
  assert.equal(error.status, 401);
  assert.equal(error.serviceCode, 10000);
});

test('403 maps to no-permission (token without the storage permission)', async () => {
  const { api, a } = setup({ token: { permissions: ['workers_scripts', 'account_settings'] } });
  const error = await rejection(api.request('GET', `${a}/r2/buckets`));
  assert.equal(error.code, 'no-permission');
  assert.equal(error.status, 403);
});

test('R2 not switched on maps to storage-off', async () => {
  const { api, a } = setup({ account: { r2Enabled: false } });
  const error = await rejection(api.request('GET', `${a}/r2/buckets/tour-files`));
  assert.equal(error.code, 'storage-off');
  assert.equal(error.serviceCode, 10042);
});

test('404 maps to place-gone', async () => {
  const { api, a } = setup();
  const error = await rejection(api.request('GET', `${a}/workers/scripts/never-made/settings`));
  assert.equal(error.code, 'place-gone');
  assert.equal(error.status, 404);
  assert.equal(error.serviceCode, 10007);
  assert.match(error.serviceSays, /does not exist/);
});

test('a manifest over the plan\'s file limit maps to too-many-files', async () => {
  const { api, a } = setup({ account: { fileLimit: 3 } });
  const manifest = {};
  for (let i = 0; i < 4; i += 1) manifest[`/f${i}.txt`] = { hash: String(i).repeat(32), size: 1 };
  const error = await rejection(api.request('POST', `${a}/workers/scripts/big-tour/assets-upload-session`, { body: { manifest } }));
  assert.equal(error.code, 'too-many-files');
});

test('no room for another Worker maps to too-many-workers', async () => {
  const { api, a } = setup({ account: { workerLimit: 0 } });
  const error = await rejection(api.request('PUT', `${a}/workers/scripts/one-more`, { form: moduleForm() }));
  assert.equal(error.code, 'too-many-workers');
});

test('any other refusal maps to unexpected with Cloudflare\'s message as service-says', async () => {
  const { api, a } = setup();
  const error = await rejection(api.request('POST', `${a}/r2/buckets`, { body: { name: 'Not_Valid' } }));
  assert.equal(error.code, 'unexpected');
  assert.equal(error.status, 400);
  assert.equal(error.serviceSays, 'The specified bucket name is not valid.');
  assert.match(error.technical, /POST \/accounts\/:account\/r2\/buckets -> 400 \[10005\]/);
});

test('success: false in a 200 answer is an error too', async () => {
  const { api, a } = setup();
  standIn.inject({ path: `/client/v4${a}/workers/scripts` }, { status: 200, body: JSON.stringify({ success: false, errors: [{ code: 1234, message: 'odd' }], result: null }) });
  const error = await rejection(api.request('GET', `${a}/workers/scripts`));
  assert.equal(error.code, 'unexpected');
  assert.equal(error.serviceSays, 'odd');
});

test('an answer that is not JSON is unexpected, not a crash', async () => {
  const { api, a } = setup();
  standIn.inject({ path: `/client/v4${a}/workers/scripts` }, { status: 200, body: '<html>gateway</html>' });
  const error = await rejection(api.request('GET', `${a}/workers/scripts`));
  assert.equal(error.code, 'unexpected');
  assert.equal(error.reason, 'unreadable');
});

// ---------------------------------------------------------------------------
// Retries and waits (README 2.2): fake timers record each wait

test('429 with retry-after: 3 waits three seconds and continues', async () => {
  const { api, a, sleeps } = setup();
  const waits = [];
  standIn.switches.rateLimit(3, { path: `/client/v4${a}/workers/scripts` });
  const result = await api.request('GET', `${a}/workers/scripts`, { onWait: (w) => waits.push(w) });
  assert.deepEqual(result, []);
  assert.deepEqual(sleeps, [3000]);
  assert.deepEqual(waits, [{ seconds: 3, reason: 'rate-limited' }]);
});

test('429 with retry-after as an HTTP date waits until then', async () => {
  const now = Date.parse('2026-12-03T12:00:00Z');
  const { api, a, sleeps } = setup({ client: { now: () => now } });
  standIn.inject({ path: `/client/v4${a}/workers/scripts` }, { status: 429, headers: { 'retry-after': new Date(now + 7000).toUTCString() } });
  await api.request('GET', `${a}/workers/scripts`);
  assert.deepEqual(sleeps, [7000]);
});

test('429 without retry-after waits 1 second', async () => {
  const { api, a, sleeps } = setup();
  standIn.inject({ path: `/client/v4${a}/workers/scripts` }, { status: 429 });
  await api.request('GET', `${a}/workers/scripts`);
  assert.deepEqual(sleeps, [1000]);
});

test('a wait longer than five minutes is reported as rate-limited without waiting', async () => {
  const { api, a, sleeps } = setup();
  standIn.switches.rateLimit(301, { path: `/client/v4${a}/workers/scripts` });
  const error = await rejection(api.request('GET', `${a}/workers/scripts`));
  assert.equal(error.code, 'rate-limited');
  assert.equal(error.retryAfter, 301);
  assert.deepEqual(sleeps, []);
});

test('exactly five minutes is waited; waits adding up to more are rate-limited', async () => {
  const first = setup();
  standIn.switches.rateLimit(300, { path: `/client/v4${first.a}/workers/scripts` });
  await first.api.request('GET', `${first.a}/workers/scripts`);
  assert.deepEqual(first.sleeps, [300_000]);

  const { api, a, sleeps } = setup();
  standIn.switches.rateLimit(120, { path: `/client/v4${a}/workers/scripts` }, 3);
  const error = await rejection(api.request('GET', `${a}/workers/scripts`));
  assert.equal(error.code, 'rate-limited');
  assert.deepEqual(sleeps, [120_000, 120_000]);
});

test('5xx is tried again after 1, 2, 4, 8, 16 and then 30 seconds, and succeeds when Cloudflare answers', async () => {
  const { api, a, sleeps } = setup();
  const path = `/client/v4${a}/workers/scripts`;
  standIn.switches.serverError({ path }, 7, 503);
  const before = countRequests((r) => r.path === path);
  await api.request('GET', `${a}/workers/scripts`);
  // About three minutes of waiting in all before giving up (README 2.2 had 31 s: too short for a home connection).
  assert.deepEqual(RETRY_WAITS, [1, 2, 4, 8, 16, 30, 30, 30, 30, 30]);
  assert.equal(RETRY_WAITS.reduce((t, w) => t + w, 0), 181);
  assert.deepEqual(sleeps, [1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  assert.equal(countRequests((r) => r.path === path) - before, 8);
});

test('repeated 5xx gives no-answer after the last wait, with a diagnosis', async () => {
  const { api, a, sleeps } = setup();
  const path = `/client/v4${a}/workers/scripts`;
  standIn.switches.serverError({ path }, TRIES + 2, 502);
  const before = countRequests((r) => r.path === path);
  const error = await rejection(api.request('GET', `${a}/workers/scripts`));
  assert.equal(error.code, 'no-answer');
  assert.equal(error.reason, 'server');
  assert.equal(error.status, 502);
  assert.deepEqual(sleeps, RETRY_WAITS.map((w) => w * 1000));
  assert.equal(countRequests((r) => r.path === path) - before, TRIES);
  assert.match(error.technical, new RegExp(`^GET /accounts/:account/workers/scripts: ${TRIES} attempts in \\d+ s, 181 s of it waiting; last: HTTP 502`));
  standIn.switches.clear();
});

test('nothing is retried after a 4xx other than 429', async () => {
  for (const status of [400, 401, 403, 404, 409, 412, 413]) {
    const { api, a, sleeps } = setup();
    const path = `/client/v4${a}/workers/scripts`;
    standIn.switches.answer(status, { path }, 1, { code: 1, message: `answer ${status}` });
    const before = countRequests((r) => r.path === path);
    const error = await rejection(api.request('GET', `${a}/workers/scripts`));
    assert.equal(error.status, status);
    assert.deepEqual(sleeps, [], `no wait after ${status}`);
    assert.equal(countRequests((r) => r.path === path) - before, 1, `one request for ${status}`);
  }
});

test('a slow answer times out, is tried again, and gives no-answer when it stays slow', async () => {
  const { api, a, sleeps } = setup({ client: { timeoutMs: 150 } });
  const path = `/client/v4${a}/workers/scripts`;
  standIn.switches.slow(1000, { path });
  assert.deepEqual(await api.request('GET', `${a}/workers/scripts`), []);
  assert.deepEqual(sleeps, [1000]);

  const second = setup({ client: { timeoutMs: 150 } });
  standIn.switches.slow(1000, { path: `/client/v4${second.a}/workers/scripts` }, TRIES);
  const error = await rejection(second.api.request('GET', `${second.a}/workers/scripts`));
  assert.equal(error.code, 'no-answer');
  assert.equal(error.reason, 'timeout');
  assert.equal(second.sleeps.length, RETRY_WAITS.length);
});

test('a connection cut mid-body is tried again, and gives no-answer when it keeps happening', async () => {
  const { api, a, sleeps } = setup();
  standIn.switches.cut({ path: `/client/v4${a}/workers/scripts` });
  assert.deepEqual(await api.request('GET', `${a}/workers/scripts`), []);
  assert.deepEqual(sleeps, [1000]);

  const second = setup();
  standIn.switches.cut({ path: `/client/v4${second.a}/workers/scripts` }, TRIES);
  const error = await rejection(second.api.request('GET', `${second.a}/workers/scripts`));
  assert.equal(error.code, 'no-answer');
  assert.equal(error.reason, 'network');
  assert.equal(second.sleeps.length, RETRY_WAITS.length);
});

test('Stop during a wait ends the call at once with stopped', async () => {
  const controller = new AbortController();
  const { api, a } = setup({ client: { sleep: undefined } }); // real timers
  standIn.switches.rateLimit(60, { path: `/client/v4${a}/workers/scripts` });
  const started = Date.now();
  const pending = api.request('GET', `${a}/workers/scripts`, { signal: controller.signal, onWait: () => setTimeout(() => controller.abort(), 20) });
  const error = await rejection(pending);
  assert.equal(error.code, 'stopped');
  assert.equal(error.name, 'AbortError');
  assert.ok(Date.now() - started < 5000);
});

// ---------------------------------------------------------------------------
// Hosts and redirects (README 8)

test('a redirect is refused without being followed', async () => {
  const { api, a, sleeps } = setup();
  const path = `/client/v4${a}/workers/scripts`;
  standIn.switches.redirect('https://elsewhere.example/steal', { path });
  const before = standIn.requests.length;
  const error = await rejection(api.request('GET', `${a}/workers/scripts`));
  assert.equal(error.code, 'unexpected');
  assert.equal(error.reason, 'redirect');
  assert.equal(error.status, 302);
  assert.match(error.technical, /refused redirect to elsewhere\.example/);
  const after = standIn.requests.slice(before);
  assert.equal(after.length, 1);
  assert.equal(after.some((r) => r.host === 'elsewhere.example'), false);
  assert.deepEqual(sleeps, []);
});

test('routes that could leave the API are refused before any connection', async () => {
  const { api } = setup();
  const before = standIn.requests.length;
  for (const route of ['//elsewhere.example/x', 'https://elsewhere.example/', '/accounts/../../x', '/a b', '/x#y', 'accounts', '/x\r\nHost: evil']) {
    const error = await rejection(api.request('GET', route));
    assert.equal(error.reason, 'refused-request', route);
  }
  const error = await rejection(api.request('TRACE', '/accounts'));
  assert.equal(error.reason, 'refused-request');
  assert.equal(standIn.requests.length, before);
});

test('tour addresses are reachable only when passed for verification, and get no credential', async () => {
  const { acct, a, tok } = setup();
  const plain = createClient({ token: tok.value, network: standIn.network, sleep: async () => {} });
  test.after(() => plain.close());
  // Publish a one-file tour through the stand-in so the address answers.
  await plain.request('PUT', `${a}/workers/scripts/verify-me`, { form: moduleForm() });
  await plain.request('POST', `${a}/workers/scripts/verify-me/subdomain`, { body: { enabled: true, previews_enabled: false } });
  const address = `https://${standIn.tourHost(acct.id, 'verify-me')}/`;

  const before = standIn.requests.length;
  const refused = await rejection(plain.fetchAddress(address));
  assert.equal(refused.reason, 'refused-host');
  assert.equal(standIn.requests.length, before, 'no connection to an address that was not passed');

  const verifier = createClient({ token: tok.value, network: standIn.network, verifyOrigins: [address] });
  test.after(() => verifier.close());
  const answer = await verifier.fetchAddress(address + 'index.html', { headers: { authorization: 'Bearer nope', range: 'bytes=0-0' } });
  assert.equal(answer.status, 200); // a module-only Worker: its code answers (the stand-in runs it)
  assert.equal(answer.body.toString(), 'ok');
  const sent = standIn.requests.at(-1);
  assert.equal(sent.host, standIn.tourHost(acct.id, 'verify-me'));
  assert.equal(sent.authorization, undefined);

  for (const other of ['https://elsewhere.example/', 'http://' + new URL(address).host + '/', `https://${new URL(address).host}:8443/`, 'https://api.cloudflare.com/client/v4/accounts']) {
    const error = await rejection(verifier.fetchAddress(other));
    assert.equal(error.reason, 'refused-host', other);
  }
  assert.throws(() => createClient({ token: tok.value, verifyOrigins: ['https://api.cloudflare.com'] }), /cannot be a Cloudflare API or storage host/);
  assert.throws(() => createClient({ token: tok.value, verifyOrigins: [`https://${acct.id}.r2.cloudflarestorage.com`] }), /cannot be a Cloudflare API or storage host/);
});

test('a verification address that redirects is refused, not followed', async () => {
  const { tok } = setup();
  const address = 'https://some-tour.example-sub.workers.dev/';
  const verifier = createClient({ token: tok.value, network: standIn.network, verifyOrigins: [address] });
  test.after(() => verifier.close());
  standIn.switches.redirect('https://elsewhere.example/', { host: 'some-tour.example-sub.workers.dev' });
  const error = await rejection(verifier.fetchAddress(address));
  assert.equal(error.reason, 'redirect');
});

test('the stand-in\'s certificate is trusted only by a client given its authority', async () => {
  const { tok, a } = setup();
  const untrusting = createClient({ token: tok.value, network: { resolve: standIn.network.resolve }, sleep: async () => {} });
  test.after(() => untrusting.close());
  const error = await rejection(untrusting.request('GET', `${a}/tokens/verify`));
  assert.equal(error.code, 'no-answer');
  assert.match(error.technical, /SELF_SIGNED|UNABLE_TO_VERIFY|unable to verify|self.signed|CERT/i);
});

// ---------------------------------------------------------------------------
// The planted token (plan "For every task"; CF3's required test)

function dump(error) {
  return [
    error?.message,
    error?.stack,
    JSON.stringify(error),
    util.inspect(error, { depth: Infinity, showHidden: true }),
    ...Object.values(error || {}).map((v) => String(v)),
  ].join('\n');
}

for (const [label, value] of [
  ['a cfut_ token', undefined],
  ['a 40-character token without prefix', 'Pq9rS8tU7vW6xY5zA4bC3dE2fG1hJ0kL9mN8pQ7r'],
]) {
  test(`planted-token grep over every error path of the API client (${label})`, async () => {
    const { api, a, acct, tok, lines } = setup({ token: value ? { value } : {}, client: { timeoutMs: 150 } });
    const secrets = [tok.value, tok.id];
    const route = `${a}/workers/scripts`;
    const path = `/client/v4${route}`;
    const errors = [];
    const attempt = async (fn) => {
      try {
        await fn();
      } catch (error) {
        errors.push(error);
        return;
      }
      assert.fail('expected an error');
    };

    // Each switch and mapping, with the stand-in echoing the Authorization header where it can.
    await attempt(() => { standIn.switches.echo(401, { path }); return api.request('GET', route); });
    await attempt(() => { standIn.switches.echo(403, { path }); return api.request('GET', route); });
    await attempt(() => { standIn.switches.echo(404, { path }); return api.request('GET', route); });
    await attempt(() => { standIn.switches.echo(400, { path }); return api.request('POST', route, { body: { token: tok.value } }); });
    await attempt(() => { standIn.switches.echo(500, { path }, TRIES); return api.request('GET', route); });
    await attempt(() => { standIn.switches.rateLimit(900, { path }); return api.request('GET', route); });
    await attempt(() => { standIn.switches.slow(1000, { path }, TRIES); return api.request('GET', route); });
    await attempt(() => { standIn.switches.cut({ path }, TRIES); return api.request('GET', route); });
    await attempt(() => { standIn.switches.redirect(`https://elsewhere.example/?t=${tok.value}`, { path }); return api.request('GET', route); });
    await attempt(() => { standIn.inject({ path }, { status: 200, body: `not json ${tok.value}` }); return api.request('GET', route); });
    await attempt(() => { standIn.inject({ path }, { status: 418, body: `teapot ${tok.value} Authorization: Bearer ${tok.value}` }); return api.request('GET', route); });
    // Errors that never reach the network.
    await attempt(() => api.request('GET', `/x/${tok.value}/y z`));
    await attempt(() => api.request('GET', `https://elsewhere.example/${tok.value}`));
    await attempt(() => api.fetchAddress(`https://elsewhere.example/${tok.value}`));
    // A session token as bearer, echoed back.
    const session = 'eyJhbGciOiJIUzI1NiJ9.eyJzaWQiOiJhYmMifQ.c2Vzc2lvbi1zaWduYXR1cmU';
    await attempt(() => { standIn.switches.echo(400, { path: `/client/v4${a}/workers/assets/upload` }); return api.request('POST', `${a}/workers/assets/upload?base64=true`, { bearer: session, form: new FormData() }); });
    // Real refusals from the stand-in, not only switches.
    await attempt(() => api.request('GET', `${a}/workers/scripts/none/settings`));
    await attempt(() => api.request('POST', `/accounts/${acct.id}/r2/buckets`, { body: { name: tok.value } }));
    standIn.switches.clear();

    assert.ok(errors.length >= 17);
    assert.ok(errors.every((e) => e instanceof CloudflareError));
    const everything = [...errors.map(dump), ...lines].join('\n');
    for (const secret of [...secrets, session]) {
      assert.equal(everything.includes(secret), false, `a secret reached an error or a log line (${label})`);
    }
    assert.equal(everything.includes('Bearer cf'), false);
    assert.ok(lines.length > 0, 'the log was exercised');
  });
}

test('the module declares every problem code that the mapping tests above produce', async () => {
  const { CODES } = require('../desktop/cloudflare/api.cjs');
  for (const code of ['no-permission', 'place-gone', 'too-many-files', 'too-many-workers', 'storage-off', 'no-answer', 'unexpected', 'rate-limited', 'sign-in-needed', 'stopped']) {
    assert.ok(CODES.includes(code), code);
  }
});
