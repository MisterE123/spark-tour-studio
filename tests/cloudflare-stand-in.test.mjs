// The stand-in's own tests (plan CF3: "the stand-in's own tests for each switch").
// Switches and certificates are checked with plain node:https requests, independent of
// Studio's client; the imitation of Cloudflare's calls is checked through the client.
import test from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { startStandIn } from './stand-in/cloudflare.mjs';

const require = createRequire(import.meta.url);
const { createClient } = require('../desktop/cloudflare/api.cjs');
const { createS3, keysFromToken, signV4, amzDateOf } = require('../desktop/cloudflare/s3.cjs');

const standIn = await startStandIn({ bucketFiles: 2 });
test.after(() => standIn.close());

function raw(host, method, path, { headers = {}, body, ca = standIn.caPem } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request({ host: '127.0.0.1', port: standIn.port, servername: host, method, path, headers: { host, ...headers }, ca: ca || undefined, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      res.on('error', reject);
      res.on('aborted', () => reject(new Error('aborted')));
    });
    req.on('error', reject);
    req.end(body);
  });
}
const API = 'api.cloudflare.com';

function setup(account = {}, token = {}) {
  const acct = standIn.addAccount({ subdomain: `s${crypto.randomBytes(4).toString('hex')}`, ...account });
  const tok = standIn.addToken({ accounts: [acct.id], ...token });
  const api = createClient({ token: tok.value, network: standIn.network, sleep: async () => {} });
  test.after(() => api.close());
  return { acct, tok, api, a: `/accounts/${acct.id}` };
}

// ---------------------------------------------------------------------------
// Certificates

test('certificates are issued for each host name by an authority only the tests trust', async () => {
  const ca = new crypto.X509Certificate(standIn.caPem);
  assert.equal(ca.ca, true);
  for (const host of [API, '0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com', 'tour.name.workers.dev', 'tour.example.org']) {
    const answer = await raw(host, 'GET', '/');
    assert.ok(answer.status >= 200, host);
  }
  await assert.rejects(raw(API, 'GET', '/client/v4/accounts', { ca: null }), /self.signed|unable to (get|verify)|certificate/i);
  const socketCert = await new Promise((resolve, reject) => {
    const req = https.request({ host: '127.0.0.1', port: standIn.port, servername: 'tour.example.org', path: '/', headers: { host: 'tour.example.org' }, ca: standIn.caPem, agent: false }, (res) => {
      resolve(res.socket.getPeerX509Certificate());
      res.resume();
    });
    req.on('error', reject);
    req.end();
  });
  assert.equal(socketCert.checkHost('tour.example.org'), 'tour.example.org');
  assert.equal(socketCert.checkHost('elsewhere.example'), undefined);
  assert.equal(socketCert.verify(ca.publicKey), true);
});

// ---------------------------------------------------------------------------
// Switches

test('switch: 401, 403 and 404 answer in Cloudflare\'s envelope, once each', async () => {
  const { tok, a } = setup();
  const path = `/client/v4${a}/workers/scripts`;
  const auth = { authorization: `Bearer ${tok.value}` };
  standIn.switches.unauthorized({ path });
  standIn.switches.forbidden({ path });
  standIn.switches.notFound({ path });
  for (const status of [401, 403, 404]) {
    const answer = await raw(API, 'GET', path, { headers: auth });
    assert.equal(answer.status, status);
    const json = JSON.parse(answer.body);
    assert.equal(json.success, false);
    assert.equal(typeof json.errors[0].code, 'number');
  }
  assert.equal((await raw(API, 'GET', path, { headers: auth })).status, 200, 'switches are used up');
});

test('switch: 429 carries retry-after', async () => {
  const { a } = setup();
  standIn.switches.rateLimit(3, { path: `/client/v4${a}/workers/scripts` });
  const answer = await raw(API, 'GET', `/client/v4${a}/workers/scripts`);
  assert.equal(answer.status, 429);
  assert.equal(answer.headers['retry-after'], '3');
});

test('switch: 5xx, for a number of requests, matched by method, host and path', async () => {
  const { tok, a } = setup();
  const path = `/client/v4${a}/workers/scripts`;
  const auth = { authorization: `Bearer ${tok.value}` };
  standIn.switches.serverError({ method: 'GET', host: API, path }, 2, 503);
  assert.equal((await raw(API, 'POST', path, { headers: auth })).status, 404, 'another method is not matched');
  assert.equal((await raw(API, 'GET', path, { headers: auth })).status, 503);
  assert.equal((await raw(API, 'GET', path, { headers: auth })).status, 503);
  assert.equal((await raw(API, 'GET', path, { headers: auth })).status, 200);
  standIn.switches.serverError({ path: /\/workers\/scripts$/ }, 1, 500);
  assert.equal((await raw(API, 'GET', path, { headers: auth })).status, 500, 'a RegExp path matches');
});

test('switch: slow delays the answer and then answers normally', async () => {
  const { tok, a } = setup();
  const path = `/client/v4${a}/workers/scripts`;
  standIn.switches.slow(300, { path });
  const started = Date.now();
  const answer = await raw(API, 'GET', path, { headers: { authorization: `Bearer ${tok.value}` } });
  assert.ok(Date.now() - started >= 280);
  assert.equal(answer.status, 200);
});

test('switch: cut sends part of the body and drops the connection', async () => {
  const { a } = setup();
  standIn.switches.cut({ path: `/client/v4${a}/workers/scripts` }, 1, 5);
  await assert.rejects(raw(API, 'GET', `/client/v4${a}/workers/scripts`), /aborted|ECONNRESET|socket hang up/);
});

test('switch: redirect, echo and clear', async () => {
  const { a } = setup();
  const path = `/client/v4${a}/workers/scripts`;
  standIn.switches.redirect('https://elsewhere.example/', { path });
  const moved = await raw(API, 'GET', path);
  assert.equal(moved.status, 302);
  assert.equal(moved.headers.location, 'https://elsewhere.example/');
  standIn.switches.echo(400, { path });
  const echoed = await raw(API, 'POST', path, { headers: { authorization: 'Bearer planted-value' }, body: 'body-text' });
  assert.match(echoed.body.toString(), /planted-value.*body-text/);
  standIn.switches.serverError({ path }, 5);
  standIn.switches.clear();
  assert.notEqual((await raw(API, 'GET', path)).status, 500);
});

test('every request is recorded with its host, path and Authorization', async () => {
  const { a, tok, api } = setup();
  await api.request('GET', `${a}/workers/scripts`);
  const last = standIn.requests.at(-1);
  assert.deepEqual({ ...last }, { method: 'GET', host: API, path: `/client/v4${a}/workers/scripts`, query: '', authorization: `Bearer ${tok.value}`, status: 200 });
});

// ---------------------------------------------------------------------------
// S3: every request's signature is checked

function signedRaw(acct, tok, method, path, { body = Buffer.alloc(0), date = Date.now(), payloadHash, extra = {} } = {}) {
  const host = `${acct.id}.r2.cloudflarestorage.com`;
  const keys = keysFromToken(tok.value, tok.id);
  const amzDate = amzDateOf(date);
  const hash = payloadHash || crypto.createHash('sha256').update(body).digest('hex');
  const headers = { host, 'x-amz-content-sha256': hash, 'x-amz-date': amzDate, ...extra };
  const { authorization } = signV4({ method, path, headers, payloadHash: hash, amzDate, ...keys });
  return raw(host, method, path, { headers: { ...headers, authorization }, body });
}

test('S3: unsigned, tampered, stale and wrong-region requests are refused', async () => {
  const { acct, tok } = setup();
  acct.buckets.set('sig-files', { name: 'sig-files', createdOn: Date.now(), objects: new Map(), uploads: new Map() });
  const host = `${acct.id}.r2.cloudflarestorage.com`;
  assert.equal((await raw(host, 'GET', '/sig-files/x')).status, 401);
  assert.equal((await signedRaw(acct, tok, 'PUT', '/sig-files/x', { body: Buffer.from('a') })).status, 200);
  const tampered = await signedRaw(acct, tok, 'PUT', '/sig-files/x', { body: Buffer.from('a'), payloadHash: crypto.createHash('sha256').update('b').digest('hex') });
  assert.equal(tampered.status, 400);
  assert.match(tampered.body.toString(), /XAmzContentSHA256Mismatch/);
  const stale = await signedRaw(acct, tok, 'GET', '/sig-files/x', { date: Date.now() - 20 * 60_000 });
  assert.match(stale.body.toString(), /RequestTimeTooSkewed/);
  // Signed for one path, sent to another.
  const keys = keysFromToken(tok.value, tok.id);
  const amzDate = amzDateOf(Date.now());
  const empty = crypto.createHash('sha256').update('').digest('hex');
  const headers = { host, 'x-amz-content-sha256': empty, 'x-amz-date': amzDate };
  const { authorization } = signV4({ method: 'GET', path: '/sig-files/x', headers, payloadHash: empty, amzDate, ...keys });
  const moved = await raw(host, 'GET', '/sig-files/y', { headers: { ...headers, authorization } });
  assert.match(moved.body.toString(), /SignatureDoesNotMatch/);
  const region = signV4({ method: 'GET', path: '/sig-files/x', headers, payloadHash: empty, amzDate, region: 'us-east-1', ...keys });
  assert.match((await raw(host, 'GET', '/sig-files/x', { headers: { ...headers, authorization: region.authorization } })).body.toString(), /AuthorizationHeaderMalformed/);
  const md5 = await signedRaw(acct, tok, 'PUT', '/sig-files/z', { body: Buffer.from('a'), extra: { 'content-md5': crypto.createHash('md5').update('b').digest('base64') } });
  assert.match(md5.body.toString(), /BadDigest/);
});

test('S3: non-final parts under 5 MiB are refused, as R2 does', async () => {
  const strict = await startStandIn();
  test.after(() => strict.close());
  const acct = strict.addAccount();
  const tok = strict.addToken({ accounts: [acct.id] });
  acct.buckets.set('part-files', { name: 'part-files', createdOn: Date.now(), objects: new Map(), uploads: new Map() });
  const s3 = createS3({ accountId: acct.id, ...keysFromToken(tok.value, tok.id), network: strict.network });
  test.after(() => s3.close());
  const id = await s3.createMultipart('part-files', 'big/x');
  const p1 = await s3.uploadPart('part-files', 'big/x', id, 1, Buffer.alloc(10));
  const p2 = await s3.uploadPart('part-files', 'big/x', id, 2, Buffer.alloc(10));
  await assert.rejects(s3.completeMultipart('part-files', 'big/x', id, [p1, p2]), (e) => e.serviceCode === 'EntityTooSmall');
});

// ---------------------------------------------------------------------------
// The Cloudflare calls of README 3.3, through Studio's client

const hash32 = (content, ext) => crypto.createHash('sha256').update(Buffer.from(content).toString('base64') + ext).digest('hex').slice(0, 32);

async function uploadSite(api, a, worker, files) {
  const manifest = {};
  for (const [path, content] of Object.entries(files)) manifest[path] = { hash: hash32(content, path.split('.').pop()), size: Buffer.byteLength(content) };
  const session = await api.request('POST', `${a}/workers/scripts/${worker}/assets-upload-session`, { body: { manifest } });
  let completion = session.jwt;
  const sentHashes = [];
  for (const bucket of session.buckets) {
    const form = new FormData();
    for (const hash of bucket) {
      const [path, content] = Object.entries(files).find(([p]) => manifest[p].hash === hash);
      const type = path.endsWith('.html') ? 'text/html' : 'application/json';
      form.append(hash, new Blob([Buffer.from(content).toString('base64')], { type }), hash);
      sentHashes.push(hash);
    }
    const answer = await api.request('POST', `${a}/workers/assets/upload?base64=true`, { bearer: session.jwt, form });
    if (answer?.jwt) completion = answer.jwt;
  }
  return { completion, buckets: session.buckets, sentHashes };
}

function metadataForm(metadata) {
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  return form;
}

test('a first publish, an update with one change, a put back and a tour address that follows', async () => {
  const { acct, tok, api, a } = setup();
  const site = { '/index.html': '<h1>one</h1>', '/config/tour.json': '{"v":1}', '/config/site-publication.json': '{"r":1}', '/a.json': '{}', '/b.json': '[]' };
  const first = await uploadSite(api, a, 'my-tour', site);
  assert.deepEqual(first.buckets.map((b) => b.length), [2, 2, 1], 'buckets of at most bucketFiles hashes');
  assert.match(first.completion, /^eyJ/);
  const tags = ['3dgs-studio', 'site-abc'];
  await api.request('PUT', `${a}/workers/scripts/my-tour`, { form: metadataForm({ assets: { jwt: first.completion, config: { html_handling: 'auto-trailing-slash', not_found_handling: 'none' } }, tags, compatibility_date: '2026-12-01' }) });
  await api.request('POST', `${a}/workers/scripts/my-tour/subdomain`, { body: { enabled: true, previews_enabled: false } });
  const host = standIn.tourHost(acct.id, 'my-tour');
  const verifier = createClient({ token: tok.value, network: standIn.network, verifyOrigins: [`https://${host}`] });
  test.after(() => verifier.close());
  const page = await verifier.fetchAddress(`https://${host}/`);
  assert.equal(page.status, 200);
  assert.equal(page.body.toString(), '<h1>one</h1>');
  assert.equal(page.headers['content-type'], 'text/html');

  // Only what changed is asked for.
  const changed = { ...site, '/config/tour.json': '{"v":2}', '/config/site-publication.json': '{"r":2}' };
  const second = await uploadSite(api, a, 'my-tour', changed);
  assert.deepEqual(second.buckets, [[hash32('{"v":2}', 'json'), hash32('{"r":2}', 'json')]]);
  const v2 = await api.request('POST', `${a}/workers/scripts/my-tour/versions`, { form: metadataForm({ assets: { jwt: second.completion }, annotations: { 'workers/message': 'revision 2' } }) });
  assert.equal(v2.number, 2);
  assert.equal((await verifier.fetchAddress(`https://${host}/config/tour.json`)).body.toString(), '{"v":1}', 'a version is not live until deployed');
  await api.request('POST', `${a}/workers/scripts/my-tour/deployments`, { body: { strategy: 'percentage', versions: [{ version_id: v2.id, percentage: 100 }] } });
  assert.equal((await verifier.fetchAddress(`https://${host}/config/tour.json`)).body.toString(), '{"v":2}');

  // Nothing changed: no buckets, and the session token is already the completion token.
  const third = await uploadSite(api, a, 'my-tour', changed);
  assert.deepEqual(third.buckets, []);
  assert.match(third.completion, /^eyJ/);

  // Put back version 1 by deploying it.
  const versions = await api.request('GET', `${a}/workers/scripts/my-tour/versions`);
  assert.deepEqual(versions.items.map((v) => v.number), [2, 1]);
  // As Cloudflare's API reference documents it: no annotations in this list; they are in the newer one.
  assert.equal(versions.items[0].annotations, undefined);
  const newer = await api.request('GET', `${a}/workers/workers/my-tour/versions?per_page=10`);
  assert.equal(newer.find((v) => v.id === versions.items[0].id).annotations['workers/message'], 'revision 2');
  await api.request('POST', `${a}/workers/scripts/my-tour/deployments`, { body: { strategy: 'percentage', versions: [{ version_id: versions.items[1].id, percentage: 100 }] } });
  assert.equal((await verifier.fetchAddress(`https://${host}/config/tour.json`)).body.toString(), '{"v":1}');
  const deployments = await api.request('GET', `${a}/workers/scripts/my-tour/deployments`);
  assert.equal(deployments.deployments.length, 3);
  await assert.rejects(api.request('DELETE', `${a}/workers/scripts/my-tour/versions/${versions.items[1].id}`), (e) => e.status === 400);
  await api.request('DELETE', `${a}/workers/scripts/my-tour/versions/${v2.id}`);

  // Tags and the tags filter; subdomain flags.
  assert.deepEqual((await api.request('GET', `${a}/workers/scripts/my-tour/settings`)).tags, tags);
  await api.request('PUT', `${a}/workers/scripts/other-software`, { form: metadataForm({ assets: { jwt: (await uploadSite(api, a, 'other-software', { '/x.html': 'x' })).completion } }) });
  assert.deepEqual((await api.request('GET', `${a}/workers/scripts?tags=3dgs-studio:yes`)).map((s) => s.id), ['my-tour']);
  assert.deepEqual((await api.request('GET', `${a}/workers/scripts?tags=3dgs-studio:no`)).map((s) => s.id), ['other-software']);
  assert.deepEqual(await api.request('GET', `${a}/workers/scripts/my-tour/subdomain`), { enabled: true, previews_enabled: false });

  // Taking the address down; deleting the Worker.
  await api.request('POST', `${a}/workers/scripts/my-tour/subdomain`, { body: { enabled: false } });
  assert.equal((await verifier.fetchAddress(`https://${host}/`)).status, 404);
  await api.request('DELETE', `${a}/workers/scripts/my-tour?force=true`);
  await assert.rejects(api.request('GET', `${a}/workers/scripts/my-tour/settings`), (e) => e.code === 'place-gone');
});

test('an upload session runs out after an hour (stand-in clock)', async () => {
  const { api, a } = setup();
  const manifest = { '/index.html': { hash: hash32('x', 'html'), size: 1 } };
  const session = await api.request('POST', `${a}/workers/scripts/slow-tour/assets-upload-session`, { body: { manifest } });
  standIn.advanceClock(61 * 60_000);
  try {
    const form = new FormData();
    form.append(session.buckets[0][0], new Blob([Buffer.from('x').toString('base64')], { type: 'text/html' }), 'x');
    await assert.rejects(api.request('POST', `${a}/workers/assets/upload?base64=true`, { bearer: session.jwt, form }), (e) => e.code === 'sign-in-needed');
  } finally {
    standIn.advanceClock(-61 * 60_000);
  }
});

test('an account that requires a module refuses a Worker with website files only (trial step 5)', async () => {
  const { api, a } = setup({ requireModule: true });
  const { completion } = await uploadSite(api, a, 'files-only', { '/index.html': 'x' });
  await assert.rejects(api.request('PUT', `${a}/workers/scripts/files-only`, { form: metadataForm({ assets: { jwt: completion } }) }), /refused/);
});

test('verify calls tell user and account tokens apart; accounts are listed', async () => {
  const { acct, api, a } = setup({}, { kind: 'account' });
  await api.request('GET', `${a}/tokens/verify`);
  await assert.rejects(api.request('GET', '/user/tokens/verify'), (e) => e.code === 'sign-in-needed');
  const user = setup({}, { kind: 'user' });
  await user.api.request('GET', '/user/tokens/verify');
  await assert.rejects(user.api.request('GET', `${user.a}/tokens/verify`), (e) => e.code === 'sign-in-needed');
  assert.deepEqual((await api.request('GET', '/accounts')).map((x) => x.id), [acct.id]);
  await assert.rejects(api.request('GET', `/accounts/${user.acct.id}/workers/scripts`), (e) => e.code === 'no-permission');
});

test('the account\'s workers.dev name: absent, created, unavailable to another account', async () => {
  const { api, a } = setup({ subdomain: null });
  await assert.rejects(api.request('GET', `${a}/workers/subdomain`), (e) => e.code === 'place-gone');
  const name = `n${crypto.randomBytes(4).toString('hex')}`;
  await api.request('PUT', `${a}/workers/subdomain`, { body: { subdomain: name } });
  assert.deepEqual(await api.request('GET', `${a}/workers/subdomain`), { subdomain: name });
  const other = setup({ subdomain: null });
  await assert.rejects(other.api.request('PUT', `${other.a}/workers/subdomain`, { body: { subdomain: name } }), (e) => e.status === 409);
});

test('own addresses: zone not in the account, attached, in use elsewhere, detached', async () => {
  const { acct, tok, api, a } = setup({ zones: ['example.org'] });
  const { completion } = await uploadSite(api, a, 'own-tour', { '/index.html': 'own' });
  await api.request('PUT', `${a}/workers/scripts/own-tour`, { form: metadataForm({ assets: { jwt: completion } }) });
  await assert.rejects(api.request('PUT', `${a}/workers/domains`, { body: { hostname: 'tour.not-mine.example', service: 'own-tour', environment: 'production' } }), (e) => e.status === 400);
  const domain = await api.request('PUT', `${a}/workers/domains`, { body: { hostname: 'tour.example.org', service: 'own-tour', environment: 'production' } });
  assert.equal(domain.zone_name, 'example.org');
  const verifier = createClient({ token: tok.value, network: standIn.network, verifyOrigins: ['https://tour.example.org'] });
  test.after(() => verifier.close());
  assert.equal((await verifier.fetchAddress('https://tour.example.org/')).body.toString(), 'own');
  const other = setup({ zones: ['example.org'] });
  const second = await uploadSite(other.api, other.a, 'thief', { '/index.html': 'x' });
  await other.api.request('PUT', `${other.a}/workers/scripts/thief`, { form: metadataForm({ assets: { jwt: second.completion } }) });
  await assert.rejects(other.api.request('PUT', `${other.a}/workers/domains`, { body: { hostname: 'tour.example.org', service: 'thief' } }), (e) => e.status === 409);
  assert.equal((await api.request('GET', `${a}/workers/domains?service=own-tour`)).length, 1);
  await api.request('DELETE', `${a}/workers/domains/${domain.id}`);
  assert.equal((await verifier.fetchAddress('https://tour.example.org/')).status, 404);
  assert.equal(acct.domains.size, 0);
});

test('R2 buckets through the API, and /_big/ answered by the version\'s own Worker module from its bucket binding', async () => {
  const { acct, tok, api, a } = setup();
  await api.request('POST', `${a}/r2/buckets`, { body: { name: 'big-tour-files' } });
  await assert.rejects(api.request('POST', `${a}/r2/buckets`, { body: { name: 'big-tour-files' } }), (e) => e.status === 409);
  assert.equal((await api.request('GET', `${a}/r2/buckets/big-tour-files`)).name, 'big-tour-files');
  const s3 = createS3({ accountId: acct.id, ...keysFromToken(tok.value, tok.id), network: standIn.network });
  test.after(() => s3.close());
  const h = 'ab'.repeat(16);
  await s3.put('big-tour-files', `big/${h}/archive.sog`, Buffer.from('0123456789'), { contentType: 'application/octet-stream' });
  await assert.rejects(api.request('DELETE', `${a}/r2/buckets/big-tour-files`), (e) => e.status === 409);
  const { completion } = await uploadSite(api, a, 'big-tour', { '/index.html': 'big' });
  const { workerModule } = require('../desktop/cloudflare/storage.cjs');
  const form = metadataForm({ main_module: 'worker.js', assets: { jwt: completion }, bindings: [{ type: 'r2_bucket', name: 'BIG', bucket_name: 'big-tour-files' }] });
  form.append('worker.js', new Blob([workerModule({})], { type: 'application/javascript+module' }), 'worker.js');
  await api.request('PUT', `${a}/workers/scripts/big-tour`, { form });
  await api.request('POST', `${a}/workers/scripts/big-tour/subdomain`, { body: { enabled: true } });
  const host = standIn.tourHost(acct.id, 'big-tour');
  const verifier = createClient({ token: tok.value, network: standIn.network, verifyOrigins: [`https://${host}`] });
  test.after(() => verifier.close());
  const url = `https://${host}/_big/${h}/archive.sog`;
  const whole = await verifier.fetchAddress(url);
  assert.equal(whole.status, 200);
  assert.equal(whole.headers['cache-control'], 'public, max-age=31536000, immutable');
  const first = await verifier.fetchAddress(url, { headers: { range: 'bytes=0-0' } });
  assert.equal(first.status, 206);
  assert.equal(first.body.toString(), '0');
  assert.equal(first.headers['content-range'], 'bytes 0-0/10');
  assert.equal((await verifier.fetchAddress(url, { headers: { range: 'bytes=-3' } })).body.toString(), '789');
  assert.equal((await verifier.fetchAddress(url, { headers: { range: 'bytes=7-' } })).body.toString(), '789');
  assert.equal((await verifier.fetchAddress(url, { method: 'HEAD' })).headers['content-length'], '10');
  assert.equal((await verifier.fetchAddress(`https://${host}/studio/index.json`)).status, 404);
  assert.equal((await verifier.fetchAddress(`https://${host}/index.html`)).body.toString(), 'big', 'website files are served without the Worker');
  const metrics = await api.request('GET', `${a}/r2/metrics`);
  assert.equal(metrics.standard.published.payloadSize, 10);
});

test('an upload session for a name with no Worker keeps its files apart; they become a Worker\'s only through that session\'s completion token', async () => {
  const { acct, api, a } = setup();
  const content = Buffer.from('<h1>tour</h1>');
  const hash = crypto.createHash('sha256').update(content.toString('base64') + 'html').digest('hex').slice(0, 32);
  const manifest = { '/index.html': { hash, size: content.length } };
  const session = await api.request('POST', `${a}/workers/scripts/new-name/assets-upload-session`, { body: { manifest } });
  const form = new FormData();
  form.append(hash, new Blob([content.toString('base64')], { type: 'text/html' }), hash);
  const done = await api.request('POST', `${a}/workers/assets/upload?base64=true`, { bearer: session.jwt, form });
  assert.equal(acct.assetStores.has('new-name'), false, 'no Worker, no store of its own');
  // A Worker made under that name by something else does not get the files.
  standIn.addWorker(acct.id, 'new-name', { tags: ['production'] });
  assert.equal(acct.assetStores.get('new-name')?.size || 0, 0);
  acct.scripts.delete('new-name');
  // Made with the session's completion token, it does.
  const meta = new FormData();
  meta.append('metadata', new Blob([JSON.stringify({ assets: { jwt: done.jwt }, tags: ['3dgs-studio', 'site-standin-0001'] })], { type: 'application/json' }));
  await api.request('PUT', `${a}/workers/scripts/new-name`, { form: meta });
  assert.equal(acct.assetStores.get('new-name').get(hash).body.toString(), '<h1>tour</h1>');
  assert.equal(acct.pendingStores.has('new-name'), false);
});

test('the plain list of Workers carries no tags; the tags filter still selects by them; writes to untagged Workers are recorded', async () => {
  const { acct, api, a } = setup();
  standIn.addWorker(acct.id, 'theirs', { tags: ['production'] });
  standIn.addWorker(acct.id, 'ours', { tags: ['3dgs-studio', 'site-standin-0002'] });
  const plain = await api.request('GET', `${a}/workers/scripts`);
  assert.deepEqual(plain.map((w) => w.id).sort(), ['ours', 'theirs']);
  assert.ok(plain.every((w) => w.tags === undefined));
  assert.deepEqual((await api.request('GET', `${a}/workers/scripts?tags=3dgs-studio:yes`)).map((w) => w.id), ['ours']);
  const from = standIn.foreignWrites.length;
  await api.request('POST', `${a}/workers/scripts/ours/subdomain`, { body: { enabled: true } });
  assert.equal(standIn.foreignWrites.length, from, 'a write to a tagged Worker is not recorded');
  await api.request('POST', `${a}/workers/scripts/theirs/subdomain`, { body: { enabled: true } });
  assert.deepEqual(standIn.foreignWrites.splice(from).map((w) => `${w.method} ${w.name}`), ['POST theirs']);
});
