import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { redact, MASK } = require('../desktop/cloudflare/redact.cjs');

const TOKEN = 'cfut_Zx81kQ0pL2mN4bV6cX8zA1sD3fG5hJ7kL9qW2eR4tY6u';
const BARE = 'Zx81kQ0pL2mN4bV6cX8zA1sD3fG5hJ7kL9qW2eR4'; // 40 characters, no prefix
const JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzaWQiOiIxMjM0NTY3OCJ9.c2lnbmF0dXJlLXZhbHVlLWhlcmU';
const SIGNATURE = 'f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41';

test('redact removes cfut_ tokens wherever they appear', () => {
  const out = redact(`token was ${TOKEN}, again:${TOKEN}.`);
  assert.equal(out.includes('cfut_'), false);
  assert.equal(out, `token was ${MASK}, again:${MASK}.`);
});

test('redact removes Authorization header values in HTTP, JSON and key=value form', () => {
  const samples = [
    `Authorization: Bearer ${BARE.slice(0, 20)}`,
    `{"authorization":"Bearer abc.def.ghi","x":1}`,
    `authorization=AWS4-HMAC-SHA256 Credential=0123456789abcdef0123456789abcdef/20261203/auto/s3/aws4_request`,
    `headers: { Authorization: 'Bearer secret-ish-value' }`,
  ];
  for (const sample of samples) {
    const out = redact(sample);
    assert.match(out, /\[redacted\]/, sample);
    assert.equal(/Bearer [^\s[]/.test(out), false, out);
    assert.equal(out.includes('secret-ish-value'), false);
    assert.equal(out.includes('0123456789abcdef0123456789abcdef'), false);
  }
  assert.equal(redact('sent Bearer short-session-token to the API'), `sent Bearer ${MASK} to the API`);
});

test('redact removes JWTs (upload session and completion tokens)', () => {
  const out = redact(`{"jwt":"${JWT}","buckets":[]}`);
  assert.equal(out.includes('eyJ'), false);
  assert.equal(out, `{"jwt":"${MASK}","buckets":[]}`);
});

test('redact removes S3 signatures, credentials and echoed signing material', () => {
  const header = `AWS4-HMAC-SHA256 Credential=0123456789abcdef0123456789abcdef/20261203/auto/s3/aws4_request, SignedHeaders=host;x-amz-date, Signature=${SIGNATURE}`;
  const out = redact(header);
  assert.equal(out.includes(SIGNATURE), false);
  assert.equal(out.includes('0123456789abcdef0123456789abcdef'), false);
  const url = `https://x.r2.cloudflarestorage.com/b/k?X-Amz-Credential=AKID%2F20261203&X-Amz-Signature=${SIGNATURE}&X-Amz-Date=20261203T000000Z`;
  const cleaned = redact(url);
  assert.equal(cleaned.includes(SIGNATURE), false);
  assert.equal(cleaned.includes('AKID'), false);
  assert.match(cleaned, /X-Amz-Date=20261203T000000Z/);
  const xml = '<Error><Code>SignatureDoesNotMatch</Code><AWSAccessKeyId>0123456789abcdef</AWSAccessKeyId><StringToSign>AWS4-HMAC-SHA256\n20261203T000000Z</StringToSign><SignatureProvided>abc</SignatureProvided></Error>';
  const x = redact(xml);
  assert.equal(x.includes('0123456789abcdef'), false);
  assert.equal(x.includes('20261203T000000Z'), false);
  assert.equal(x.includes('>abc<'), false);
  assert.match(x, /<Code>SignatureDoesNotMatch<\/Code>/);
});

test('redact removes a 40-character token without prefix, and longer runs', () => {
  assert.equal(redact(`token ${BARE} end`), `token ${MASK} end`);
  assert.equal(redact(`x${BARE}${BARE}`), MASK);
  assert.equal(redact(`"${BARE}"`), `"${MASK}"`);
});

test('redact removes exact secrets the caller names, even short of the patterns', () => {
  const secret = 'abc123secret';
  assert.equal(redact(`one abc123secret two`, [secret]), `one ${MASK} two`);
  // Short values are ignored so that ordinary words survive.
  assert.equal(redact('id is 1234', ['1234']), 'id is 1234');
});

test('redact keeps ordinary technical text intact', () => {
  const text = 'GET /accounts/0123456789abcdef0123456789abcdef/workers/scripts/my-tour/settings -> 404 [10007]: This Worker does not exist on your account. (cf-ray 8f0e1d2c3b4a5968-STANDIN) hash 9f86d081884c7d659a2feaa0c55ad015';
  assert.equal(redact(text), text);
  assert.equal(redact('C:\\Users\\me\\Tours\\scene 1\\level_0.sog'), 'C:\\Users\\me\\Tours\\scene 1\\level_0.sog');
});

test('redact accepts errors and objects', () => {
  assert.equal(redact(new Error(`bad ${TOKEN}`)), `bad ${MASK}`);
  assert.equal(redact({ token: TOKEN }), `{"token":"${MASK}"}`);
  assert.equal(redact(undefined), '');
  assert.equal(redact(42), '42');
});
