import test from 'node:test';
import assert from 'node:assert/strict';
import util from 'node:util';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { startStandIn } from './stand-in/cloudflare.mjs';

const require = createRequire(import.meta.url);
const { createS3, keysFromToken, signV4, EMPTY_SHA256 } = require('../desktop/cloudflare/s3.cjs');
const { createClient, CloudflareError } = require('../desktop/cloudflare/api.cjs');

// ---------------------------------------------------------------------------
// The signer against AWS's published examples
// (Amazon S3 API Reference, "Signature Calculations for the Authorization Header:
// Transferring Payload in a Single Chunk (AWS Signature Version 4)", Examples).

const AWS = {
  accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  amzDate: '20130524T000000Z',
  region: 'us-east-1',
};
const HOST = 'examplebucket.s3.amazonaws.com';

test('the signer reproduces AWS\'s published S3 example: GET Object with Range', () => {
  const signed = signV4({
    ...AWS,
    method: 'GET',
    path: '/test.txt',
    headers: { host: HOST, range: 'bytes=0-9', 'x-amz-content-sha256': EMPTY_SHA256, 'x-amz-date': AWS.amzDate },
    payloadHash: EMPTY_SHA256,
  });
  assert.equal(signed.canonicalRequest, [
    'GET', '/test.txt', '',
    `host:${HOST}`, 'range:bytes=0-9', `x-amz-content-sha256:${EMPTY_SHA256}`, 'x-amz-date:20130524T000000Z', '',
    'host;range;x-amz-content-sha256;x-amz-date', EMPTY_SHA256,
  ].join('\n'));
  assert.equal(signed.stringToSign, 'AWS4-HMAC-SHA256\n20130524T000000Z\n20130524/us-east-1/s3/aws4_request\n7344ae5b7ee6c3e7e6b0fe0640412a37625d1fbfff95c48bbb2dc43964946972');
  assert.equal(signed.signature, 'f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
  assert.equal(signed.authorization, 'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
});

test('the signer reproduces AWS\'s other S3 examples: PUT Object, GET lifecycle, GET bucket list', () => {
  const putHash = '44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072';
  assert.equal(signV4({
    ...AWS,
    method: 'PUT',
    path: '/test%24file.text',
    headers: { date: 'Fri, 24 May 2013 00:00:00 GMT', host: HOST, 'x-amz-content-sha256': putHash, 'x-amz-date': AWS.amzDate, 'x-amz-storage-class': 'REDUCED_REDUNDANCY' },
    payloadHash: putHash,
  }).signature, '98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd');
  assert.equal(signV4({
    ...AWS,
    method: 'GET',
    path: '/',
    query: { lifecycle: '' },
    headers: { host: HOST, 'x-amz-content-sha256': EMPTY_SHA256, 'x-amz-date': AWS.amzDate },
    payloadHash: EMPTY_SHA256,
  }).signature, 'fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543');
  assert.equal(signV4({
    ...AWS,
    method: 'GET',
    path: '/',
    query: { 'max-keys': '2', prefix: 'J' },
    headers: { host: HOST, 'x-amz-content-sha256': EMPTY_SHA256, 'x-amz-date': AWS.amzDate },
    payloadHash: EMPTY_SHA256,
  }).signature, '34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7');
});

test('R2 keys come from the token: its ID, and the SHA-256 of its value (README 2.4)', () => {
  const keys = keysFromToken('cfut_example-token-value', 'abcdef0123456789abcdef0123456789');
  assert.equal(keys.accessKeyId, 'abcdef0123456789abcdef0123456789');
  assert.equal(keys.secretAccessKey, crypto.createHash('sha256').update('cfut_example-token-value').digest('hex'));
  assert.throws(() => keysFromToken('', 'x'));
});

// ---------------------------------------------------------------------------
// Against the stand-in, which checks every signature on its own

const standIn = await startStandIn({ minPartSize: 16 });
test.after(() => standIn.close());

let bucketCount = 0;
async function setup({ account = {}, token = {}, client = {}, bucket = true } = {}) {
  const acct = standIn.addAccount(account);
  const tok = standIn.addToken({ accounts: [acct.id], ...token });
  const sleeps = [];
  const lines = [];
  const s3 = createS3({
    accountId: acct.id,
    ...keysFromToken(tok.value, tok.id),
    secrets: [tok.value],
    network: standIn.network,
    sleep: async (ms) => { sleeps.push(ms); },
    log: (line) => lines.push(line),
    ...client,
  });
  test.after(() => s3.close());
  const name = `tour-${++bucketCount}-files`;
  if (bucket) acct.buckets.set(name, { name, createdOn: Date.now(), objects: new Map(), uploads: new Map() });
  return { acct, tok, s3, sleeps, lines, bucket: name };
}

async function rejection(promise) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  assert.fail('expected the call to fail');
}

test('put, head, get with Range, list and delete round-trip, every request signed and verified', async () => {
  const { s3, bucket, acct } = await setup();
  const checked = standIn.signaturesChecked;
  const before = standIn.requests.length;
  const body = Buffer.from('0123456789abcdef');
  const key = 'big/9f86d081884c7d65/scene one+two & more é.sog';
  const put = await s3.put(bucket, key, body, { contentType: 'application/octet-stream', cacheControl: 'public, max-age=31536000, immutable' });
  assert.equal(put.created, true);
  assert.equal(put.etag, `"${crypto.createHash('md5').update(body).digest('hex')}"`);
  const head = await s3.head(bucket, key);
  assert.equal(head.size, 16);
  assert.equal(head.contentType, 'application/octet-stream');
  assert.equal(head.cacheControl, 'public, max-age=31536000, immutable');
  const part = await s3.get(bucket, key, { range: 'bytes=0-0' });
  assert.equal(part.status, 206);
  assert.equal(part.body.toString(), '0');
  assert.equal(await s3.head(bucket, 'big/absent'), null);
  assert.equal(await s3.get(bucket, 'big/absent'), null);
  const list = await s3.listV2(bucket, { prefix: 'big/' });
  assert.deepEqual(list.objects.map((o) => o.key), [key]);
  const gone = await s3.deleteObjects(bucket, [key]);
  assert.deepEqual(gone, { deleted: [key], errors: [] });
  assert.equal((await s3.listV2(bucket)).objects.length, 0);
  const sent = standIn.requests.slice(before);
  assert.equal(standIn.signaturesChecked - checked, sent.length, 'the stand-in verified every request');
  assert.ok(sent.every((r) => r.host === `${acct.id}.r2.cloudflarestorage.com` && r.status < 400 || r.status === 404));
  assert.ok(sent.every((r) => /^AWS4-HMAC-SHA256 Credential=/.test(r.authorization)));
});

test('the stand-in refuses a request signed with the wrong secret', async () => {
  const { acct, tok, bucket } = await setup();
  const wrong = createS3({ accountId: acct.id, accessKeyId: tok.id, secretAccessKey: 'f'.repeat(64), network: standIn.network, sleep: async () => {} });
  test.after(() => wrong.close());
  const error = await rejection(wrong.put(bucket, 'big/x', Buffer.from('x')));
  assert.equal(error.code, 'no-permission');
  assert.equal(error.serviceCode, 'SignatureDoesNotMatch');
});

test('put with If-None-Match: * does not overwrite, and says so', async () => {
  const { s3, bucket } = await setup();
  assert.equal((await s3.put(bucket, 'studio/marker.json', Buffer.from('{"siteId":"a"}'), { ifNoneMatch: '*' })).created, true);
  assert.deepEqual(await s3.put(bucket, 'studio/marker.json', Buffer.from('{"siteId":"b"}'), { ifNoneMatch: '*' }), { created: false });
  assert.equal((await s3.get(bucket, 'studio/marker.json')).body.toString(), '{"siteId":"a"}');
});

test('multipart: create, parts with Content-MD5, list parts to resume, complete', async () => {
  const { s3, bucket } = await setup();
  const key = 'big/abc/archive.sog';
  const uploadId = await s3.createMultipart(bucket, key, { contentType: 'application/octet-stream' });
  const one = Buffer.alloc(32, 1);
  const two = Buffer.alloc(32, 2);
  const three = Buffer.alloc(7, 3);
  const p1 = await s3.uploadPart(bucket, key, uploadId, 1, one);
  await s3.uploadPart(bucket, key, uploadId, 2, two);
  // Resume as after a cut connection: ask which parts are there.
  const listed = await s3.listParts(bucket, key, uploadId);
  assert.deepEqual(listed.map((p) => [p.partNumber, p.size]), [[1, 32], [2, 32]]);
  assert.equal(listed[0].etag, p1.etag);
  const p3 = await s3.uploadPart(bucket, key, uploadId, 3, three);
  const done = await s3.completeMultipart(bucket, key, uploadId, [listed[1], p3, listed[0]]);
  assert.equal(done.created, true);
  assert.match(done.etag, /-3"$/);
  const whole = await s3.get(bucket, key);
  assert.deepEqual(whole.body, Buffer.concat([one, two, three]));
  await assert.rejects(s3.uploadPart(bucket, key, uploadId, 0, one), /1 to 10,000/);
});

test('completing a multipart upload refuses to overwrite an object already there', async () => {
  const { s3, bucket } = await setup();
  const key = 'big/same/file.bin';
  await s3.put(bucket, key, Buffer.from('first'));
  const uploadId = await s3.createMultipart(bucket, key);
  const part = await s3.uploadPart(bucket, key, uploadId, 1, Buffer.from('second'));
  assert.deepEqual(await s3.completeMultipart(bucket, key, uploadId, [part]), { created: false });
  assert.equal((await s3.get(bucket, key)).body.toString(), 'first');
  await s3.abortMultipart(bucket, key, uploadId);
  await s3.abortMultipart(bucket, key, uploadId); // already gone is fine
});

test('listParts and listV2 follow pages', async () => {
  const { s3, bucket } = await setup();
  for (let i = 0; i < 5; i += 1) await s3.put(bucket, `big/k${i}`, Buffer.from(String(i)));
  const first = await s3.listV2(bucket, { prefix: 'big/', maxKeys: 2 });
  assert.equal(first.isTruncated, true);
  assert.deepEqual(first.objects.map((o) => o.key), ['big/k0', 'big/k1']);
  const second = await s3.listV2(bucket, { prefix: 'big/', maxKeys: 2, continuationToken: first.nextContinuationToken });
  assert.deepEqual(second.objects.map((o) => o.key), ['big/k2', 'big/k3']);
  assert.equal((await s3.listV2(bucket, { startAfter: 'big/k3' })).objects[0].key, 'big/k4');

  const uploadId = await s3.createMultipart(bucket, 'big/many');
  for (let n = 1; n <= 3; n += 1) await s3.uploadPart(bucket, 'big/many', uploadId, n, Buffer.alloc(16, n));
  standIn.inject({ method: 'GET', path: `/${bucket}/big/many` }, { delayMs: 0 }); // no change; proves matching by path
  const parts = await s3.listParts(bucket, 'big/many', uploadId);
  assert.deepEqual(parts.map((p) => p.partNumber), [1, 2, 3]);
});

test('deleteObjects takes at most 1,000 keys and refuses names it does not accept', async () => {
  const { s3, bucket } = await setup();
  await assert.rejects(s3.deleteObjects(bucket, Array.from({ length: 1001 }, (_, i) => `big/${i}`)), /at most 1000/);
  assert.deepEqual(await s3.deleteObjects(bucket, []), { deleted: [], errors: [] });
  await assert.rejects(s3.deleteObjects(bucket, ['big/../studio/index.json']), /does not accept/);
  await assert.rejects(s3.put(bucket, 'big/./x', Buffer.from('x')), /does not accept/);
  await assert.rejects(s3.put('Not_A_Bucket', 'x', Buffer.from('x')), /bucket name/);
  await assert.rejects(s3.put('../x', 'x', Buffer.from('x')), /bucket name/);
});

test('the client reaches only this account\'s R2 host', async () => {
  assert.throws(() => createS3({ accountId: 'evil.example/x', accessKeyId: 'a', secretAccessKey: 'b' }), /account ID/);
  assert.throws(() => createS3({ accountId: 'ABCDEF0123456789ABCDEF0123456789', accessKeyId: 'a', secretAccessKey: 'b' }), /account ID/);
  const { s3, acct } = await setup();
  assert.equal(s3.host, `${acct.id}.r2.cloudflarestorage.com`);
});

// ---------------------------------------------------------------------------
// Errors, waits and redirects

test('storage not switched on maps to storage-off', async () => {
  const { s3, bucket } = await setup({ account: { r2Enabled: false } });
  const error = await rejection(s3.put(bucket, 'x', Buffer.from('x')));
  assert.equal(error.code, 'storage-off');
  assert.equal(error.serviceCode, 'NotEntitled');
  // A HEAD answer has no body, so it cannot say NotEntitled: preflight asks the REST API (README 3.3).
  const head = await rejection(s3.head(bucket, 'studio/marker.json'));
  assert.equal(head.code, 'no-permission');
});

test('a revoked token maps to sign-in-needed; a token without storage to no-permission', async () => {
  const revoked = await setup({ token: { status: 'revoked' } });
  const error = await rejection(revoked.s3.put(revoked.bucket, 'x', Buffer.from('x')));
  assert.equal(error.code, 'sign-in-needed');
  assert.equal(error.status, 401);
  const lacking = await setup({ token: { permissions: ['workers_scripts', 'account_settings'] } });
  const denied = await rejection(lacking.s3.put(lacking.bucket, 'x', Buffer.from('x')));
  assert.equal(denied.code, 'no-permission');
  assert.equal(denied.serviceCode, 'AccessDenied');
});

test('a missing bucket or upload maps to place-gone', async () => {
  const { s3, bucket } = await setup();
  const error = await rejection(s3.put('no-such-bucket', 'x', Buffer.from('x')));
  assert.equal(error.code, 'place-gone');
  assert.equal(error.serviceCode, 'NoSuchBucket');
  const upload = await rejection(s3.uploadPart(bucket, 'big/x', 'not-an-upload', 1, Buffer.from('x')));
  assert.equal(upload.code, 'place-gone');
  assert.equal(upload.serviceCode, 'NoSuchUpload');
});

test('R2 answers are waited for and retried as the API\'s are, re-signed each time', async () => {
  const { s3, bucket, sleeps } = await setup();
  standIn.switches.serverError({ host: /r2\.cloudflarestorage\.com$/, path: `/${bucket}/big/retry` }, 2, 503);
  standIn.switches.rateLimit(4, { host: /r2\.cloudflarestorage\.com$/, path: `/${bucket}/big/retry` });
  const checked = standIn.signaturesChecked;
  assert.equal((await s3.put(bucket, 'big/retry', Buffer.from('x'))).created, true);
  assert.deepEqual(sleeps, [1000, 2000, 4000]);
  assert.equal(standIn.signaturesChecked - checked, 1, 'switches answer before the signature check; the final request was verified');

  const second = await setup();
  standIn.switches.serverError({ path: `/${second.bucket}/big/never` }, 6);
  const error = await rejection(second.s3.put(second.bucket, 'big/never', Buffer.from('x')));
  assert.equal(error.code, 'no-answer');
  assert.deepEqual(second.sleeps, [1000, 2000, 4000, 8000, 16000]);

  const third = await setup();
  standIn.switches.answer(400, { path: `/${third.bucket}/big/bad` }, 1, '<Error><Code>InvalidArgument</Code><Message>bad</Message></Error>');
  const bad = await rejection(third.s3.put(third.bucket, 'big/bad', Buffer.from('x')));
  assert.equal(bad.code, 'unexpected');
  assert.equal(bad.serviceSays, 'bad');
  assert.deepEqual(third.sleeps, []);
});

test('a part cut mid-answer is sent again; a redirect from R2 is refused', async () => {
  const { s3, bucket, sleeps } = await setup();
  const uploadId = await s3.createMultipart(bucket, 'big/cut');
  standIn.switches.cut({ method: 'PUT', path: `/${bucket}/big/cut` });
  const part = await s3.uploadPart(bucket, 'big/cut', uploadId, 1, Buffer.alloc(20, 9));
  assert.ok(part.etag);
  assert.deepEqual(sleeps, [1000]);
  standIn.switches.redirect('https://elsewhere.example/', { path: `/${bucket}/big/moved` });
  const error = await rejection(s3.get(bucket, 'big/moved'));
  assert.equal(error.reason, 'redirect');
});

// ---------------------------------------------------------------------------
// The planted token

function dump(error) {
  return [error?.message, error?.stack, JSON.stringify(error), util.inspect(error, { depth: Infinity, showHidden: true }), ...Object.values(error || {}).map(String)].join('\n');
}

test('planted-token grep over every error path of the R2 client', async () => {
  const { s3, bucket, tok, lines, acct } = await setup({ client: { timeoutMs: 150 } });
  const secret = crypto.createHash('sha256').update(tok.value).digest('hex');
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
  const path = `/${bucket}/big/leak`;
  for (const status of [400, 401, 403, 412]) {
    await attempt(() => { standIn.switches.echo(status, { path }); return s3.get(bucket, 'big/leak'); });
  }
  await attempt(() => { standIn.switches.echo(404, { path }); return s3.put(bucket, 'big/leak', Buffer.from('x')); });
  await attempt(() => { standIn.switches.echo(500, { path }, 6); return s3.put(bucket, 'big/leak', Buffer.from(tok.value)); });
  await attempt(() => { standIn.switches.rateLimit(999, { path }); return s3.get(bucket, 'big/leak'); });
  await attempt(() => { standIn.switches.slow(1000, { path }, 6); return s3.get(bucket, 'big/leak'); });
  await attempt(() => { standIn.switches.cut({ path }, 6); return s3.get(bucket, 'big/leak'); });
  await attempt(() => { standIn.switches.redirect(`https://elsewhere.example/?k=${tok.id}`, { path }); return s3.get(bucket, 'big/leak'); });
  await attempt(() => s3.put('no-such-bucket', 'x', Buffer.from('x')));
  await attempt(() => s3.uploadPart(bucket, 'big/x', 'nope', 1, Buffer.from('x')));
  const wrong = createS3({ accountId: acct.id, accessKeyId: tok.id, secretAccessKey: 'f'.repeat(64), secrets: [tok.value], network: standIn.network, log: (l) => lines.push(l) });
  test.after(() => wrong.close());
  await attempt(() => wrong.put(bucket, 'x', Buffer.from('x')));
  standIn.switches.clear();

  assert.equal(errors.length, 13);
  assert.ok(errors.every((e) => e instanceof CloudflareError));
  const everything = [...errors.map(dump), ...lines].join('\n');
  for (const value of [tok.value, tok.id, secret]) {
    assert.equal(everything.includes(value), false, 'a secret reached an error or a log line');
  }
  assert.equal(/Signature=[0-9a-f]{64}/.test(everything), false, 'a signature reached an error or a log line');
  assert.ok(lines.length > 0);
});

test('the API client and the R2 client are separate: no bearer token goes to R2', async () => {
  const { acct, tok, s3, bucket } = await setup();
  const api = createClient({ token: tok.value, network: standIn.network });
  test.after(() => api.close());
  await api.request('GET', `/accounts/${acct.id}/r2/buckets/${bucket}`).catch(() => {});
  await s3.head(bucket, 'x');
  const r2 = standIn.requests.filter((r) => r.host.endsWith('.r2.cloudflarestorage.com'));
  assert.ok(r2.length > 0);
  assert.equal(r2.some((r) => (r.authorization || '').includes(tok.value)), false);
  assert.equal(standIn.requests.filter((r) => r.host === 'api.cloudflare.com').some((r) => /AWS4/.test(r.authorization || '')), false);
});
