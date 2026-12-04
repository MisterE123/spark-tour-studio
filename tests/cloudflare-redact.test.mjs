import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import util from 'node:util';

const require = createRequire(import.meta.url);
const { redact, redactValue, MASK } = require('../desktop/cloudflare/redact.cjs');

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

// ---------------------------------------------------------------------------
// Token shapes seen in the trial, the exact token in use, and every place it can hide.
// All values are obvious fakes of the right shape.

const ACCOUNT_TOKEN = `cfat_${'X'.repeat(48)}`;
// A varied fake, so that a surviving fragment can be told apart from the rest.
const LIVE = 'cfat_FAKEtok0123456789abcdefghijklmnopqrstuvwxyzQRS'; // cfat_ + 45
const SHORT_LIVE = 'FAKEtok0123456789abcdefghijklmnopqrstuvwxyz'; // no prefix, 43
const PREFIX = 'cfat_';

// Every piece of `token` longer than five characters, except pieces of the prefix itself.
function fragments(token, from = 6) {
  const out = new Set();
  for (let len = from; len <= token.length; len += 1) {
    for (let i = 0; i + len <= token.length; i += 1) out.add(token.slice(i, i + len));
  }
  return [...out];
}
function assertNoFragment(text, token, label) {
  const alnum = text.replace(/[^A-Za-z0-9]/g, '');
  const core = token.replace(/[^A-Za-z0-9]/g, '');
  for (const piece of fragments(core)) {
    assert.equal(alnum.includes(piece), false, `${label}: "${piece}" survived in ${text}`);
  }
}

test('cfat_ and cfut_ tokens of any length are masked without being named', () => {
  for (const token of [ACCOUNT_TOKEN, `cfut_${'Y'.repeat(48)}`, 'cfat_ABC', 'cfut_Q', `cfat_${'Z'.repeat(200)}`, 'CFAT_lowerAndUpper9']) {
    const out = redact(`a ${token} b`);
    assert.equal(out, `a ${MASK} b`, token);
  }
  // Glued to a word, in a URL path, and after a quote.
  assert.equal(redact(`x${ACCOUNT_TOKEN}`), `x${MASK}`);
  assert.equal(redact(`https://h/p/${ACCOUNT_TOKEN}/q`), `https://h/p/${MASK}/q`);
  // A zero-width space or soft hyphen inside the token does not end it.
  assert.equal(redact(`t=cfat_ABCD​EFGH­IJ end`), `t=${MASK} end`);
});

test('an older 40-character token is still masked, and 39 characters are not', () => {
  const forty = 'A1'.repeat(20);
  assert.equal(redact(`k ${forty} k`), `k ${MASK} k`);
  const thirtyNine = forty.slice(1);
  assert.equal(redact(`k ${thirtyNine} k`), `k ${thirtyNine} k`);
});

test('the exact token in use is masked in URLs, JSON, headers and query strings', () => {
  const samples = [
    `https://api.example.invalid/x?token=${SHORT_LIVE}&page=2`,
    `https://api.example.invalid/x?other=${SHORT_LIVE.slice(0, 30)}`,
    JSON.stringify({ deep: { deeper: [`value ${SHORT_LIVE}`] } }),
    JSON.stringify(JSON.stringify({ token: SHORT_LIVE })),
    `Authorization: Bearer ${LIVE}`,
    `authorization: ${LIVE}`,
    `{"headers":{"Authorization":"Bearer ${LIVE}"}}`,
    `x-auth-key: ${SHORT_LIVE}`,
    `Basic ${Buffer.from(SHORT_LIVE).toString('base64')}`,
    `body=${Buffer.from(SHORT_LIVE).toString('base64')}`,
    `pct=${[...SHORT_LIVE].map((c) => '%' + c.charCodeAt(0).toString(16)).join('')}`,
    `u=${[...SHORT_LIVE].map((c) => '\\u00' + c.charCodeAt(0).toString(16)).join('')}`,
  ];
  for (const sample of samples) {
    const out = redact(sample, [SHORT_LIVE, LIVE]);
    assert.match(out, /\[redacted\]/, sample);
    assertNoFragment(out, SHORT_LIVE, sample);
  }
  // Ordinary words around it survive.
  assert.equal(redact(`before ${SHORT_LIVE} after`, [SHORT_LIVE]), `before ${MASK} after`);
});

test('a token split across unusual separators leaves nothing but the five-character prefix', () => {
  const pieces = (token, size) => token.match(new RegExp(`.{1,${size}}`, 'g'));
  const separators = ['\n', '\r\n', '​', '­', ' ', '\t', '\\n', '\\r\\n', '%0A', '" + "', '-\n', '&#10;', '\\u200b', '|', ' '];
  for (const sep of separators) {
    for (const size of [1, 3, 5, 7, 16]) {
      const split = pieces(LIVE, size).join(sep);
      const out = redact(`token: ${split} end`, [LIVE]);
      assertNoFragment(out, LIVE, `sep ${JSON.stringify(sep)} size ${size}`);
      assert.match(out, /^token: /);
      assert.match(out, / end$/);
      // Without the live value, the prefix pattern still takes the first piece.
      const anonymous = redact(`token: ${pieces(LIVE, 16).join(sep)} end`);
      assert.equal(anonymous.includes(LIVE.slice(0, 16)), false, sep);
    }
  }
  // Mixed separators in one token.
  const mixed = 'cf​at_FAKE\ntok01%0A23456789\\nabcdefghij­klmnopqrs tuvwxyz"+"QRS';
  assertNoFragment(redact(`[${mixed}]`, [LIVE]), LIVE, 'mixed');
});

test('a truncated or partly changed token leaves at most five characters', () => {
  const truncated = LIVE.slice(0, 30);
  assertNoFragment(redact(`cut: ${truncated}`, [LIVE]), LIVE, 'truncated head');
  const tail = LIVE.slice(-20);
  assertNoFragment(redact(`tail: ${tail}.`, [LIVE]), LIVE, 'tail');
  // One character changed in the middle: both halves go.
  const changed = LIVE.slice(0, 25) + '!' + LIVE.slice(26);
  assertNoFragment(redact(changed, [LIVE]), LIVE, 'changed');
  // A short secret (an ID) is removed whole but its parts are not hunted, so ordinary
  // words that share letters survive.
  assert.equal(redact('the secret word', ['abc123secret']), 'the secret word');
});

test('redactValue cleans errors: message, stack, cause, nested fields and AggregateError', () => {
  const inner = new Error(`inner ${LIVE}`);
  inner.response = { headers: { authorization: `Bearer ${LIVE}`, 'x-other': 'fine' }, body: Buffer.from(`echo ${SHORT_LIVE}`) };
  const outer = new TypeError(`outer failed with ${SHORT_LIVE}`, { cause: inner });
  outer.request = { url: `https://api.example.invalid/v?token=${SHORT_LIVE}`, list: [new Map([['k', LIVE]])], set: new Set([LIVE]) };
  outer.self = outer;
  const agg = new AggregateError([outer, new RangeError(LIVE)], `several ${LIVE}`);
  const clean = redactValue(agg, [LIVE, SHORT_LIVE]);
  assert.ok(clean instanceof AggregateError);
  assert.ok(clean.errors[0] instanceof TypeError);
  assert.ok(clean.errors[0].cause instanceof Error);
  assert.equal(clean.errors[0].self, clean.errors[0]);
  assert.equal(clean.errors[0].cause.response.headers['x-other'], 'fine');
  assert.equal(clean.errors[0].cause.response.headers.authorization, MASK);
  const everything = [
    clean.message, clean.stack, clean.errors[0].message, clean.errors[0].stack, clean.errors[0].cause.message,
    clean.errors[0].cause.stack, clean.errors[1].message, clean.errors[1].stack,
    JSON.stringify(clean.errors[0].request), clean.errors[0].cause.response.body, util.inspect(clean, { depth: 20 }),
  ].join('\n');
  assertNoFragment(everything, LIVE, 'error');
  assertNoFragment(everything, SHORT_LIVE, 'error');
  assert.match(clean.errors[0].message, /^outer failed with \[redacted\]$/);
  // The original is left as it was.
  assert.equal(inner.message, `inner ${LIVE}`);
  // Without naming the token, the cfat_ pattern still cleans an error's stack.
  const anon = redactValue(new Error(`x ${ACCOUNT_TOKEN}`));
  assert.equal(anon.stack.includes('XXXXXX'), false);
});

test('redact keeps no reference to the secrets it was given', () => {
  // The module exports only functions and the mask: nothing that could hold a value.
  const mod = require('../desktop/cloudflare/redact.cjs');
  redact(`one ${LIVE}`, [LIVE]);
  redactValue({ a: LIVE }, [LIVE]);
  assert.deepEqual(Object.keys(mod).sort(), ['MASK', 'redact', 'redactValue']);
  const source = require('node:fs').readFileSync(require.resolve('../desktop/cloudflare/redact.cjs'), 'utf8');
  assert.equal(/console\.|writeFile|appendFile|process\.std/.test(source), false);
});
