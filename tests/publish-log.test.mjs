// The editor's status history for a publish (src/publish-log.ts): start, stages with counts and sizes, waits with how
// many so far, what was not sent again, the result or the failure; never a token or a signed address.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire, registerHooks } from 'node:module';
import { startStandIn, guardForeignWrites } from './stand-in/cloudflare.mjs';
import { makeTour, fakeConnection } from './cloudflare-tour-fixture.mjs';

registerHooks({ resolve(specifier, context, next) {
  if (specifier === './publish-wording' && context.parentURL?.endsWith('/publish-log.ts')) return next('./publish-wording.ts', context);
  return next(specifier, context);
} });
const { createPublishLog, scrub, took } = await import('../src/publish-log.ts');
const require = createRequire(import.meta.url);
const { createPublishRun } = require('../desktop/publish-run.cjs');
const { cloudflareMethod } = require('../desktop/publish-methods/cloudflare.cjs');
const { createHasher } = require('../desktop/cloudflare/hash-cache.cjs');

const standIn = await startStandIn({ minPartSize: 16 * 1024 });
guardForeignWrites(standIn, test);
test.after(() => standIn.close());

test('a Cloudflare publish through the stand-in: every step is logged, with waits counted, and no token appears', async () => {
  const t = await makeTour({ chunks: 30 });
  const acct = standIn.addAccount({ subdomain: 'logtest' });
  const tok = standIn.addToken({ accounts: [acct.id] });
  const method = cloudflareMethod({ userData: t.userData, cloudflare: {
    connection: fakeConnection({ token: tok.value, tokenId: tok.id, accountId: acct.id, network: standIn.network }),
    cache: path.join(t.userData, 'site-staging'), dist: t.dist, sleep: async () => {}, apiSleep: async () => {},
    verifyTimeoutMs: 50, verifyEveryMs: 1, hasher: createHasher({ threads: 0 }), storageReadyMs: 0 } });
  const run = createPublishRun({ methods: new Map([['cloudflare', method]]) });
  // Two 429s and one dropped connection on the way.
  const uploadPath = `/client/v4/accounts/${acct.id}/workers/assets/upload`;
  standIn.switches.rateLimit(1, { method: 'POST', path: uploadPath }, 2);
  standIn.switches.dropBody(50, { method: 'POST', path: uploadPath }, 1);
  const lines = [];
  let clock = 1_000_000;
  const log = createPublishLog({ destination: 'Cloudflare', where: 'harbour-tour', emit: (l) => lines.push(l), now: () => clock });
  const result = await run.now({ root: t.root, project: t.project, hosting: t.hosting, sources: {} }, { destination: 'cloudflare', setup: { name: 'harbour-tour' }, progress: (e) => log.progress(e) });
  standIn.switches.clear();
  assert.equal(result.state, 'in-sync', JSON.stringify(result.problems));
  clock += 65_000;
  log.finish(result, { versionId: 'v-123', address: 'https://harbour-tour.logtest.workers.dev/' });
  const text = lines.join('\n');
  assert.match(lines[0], /^Publishing to Cloudflare started: harbour-tour\.$/);
  assert.match(text, /Cloudflare: Sending to Cloudflare — 0 of \d+ files to send \(/);
  assert.match(text, /Cloudflare asked Studio to slow down, continuing in 1 second \(1 so far\)/);
  assert.match(text, /Cloudflare did not answer \([^)]+\); trying again in 1 second \(1 so far\)/);
  assert.match(text, /Cloudflare: Sending to Cloudflare — \d+ files sent \(/);
  assert.match(lines.at(-1), /^Published to Cloudflare in 1 min 5 s: version v-123; at https:\/\/harbour-tour\.logtest\.workers\.dev\/; \d+ files sent \(.+\); \d slow-down waits and 1 retries on the way\.$/);
  for (const secret of [tok.value, tok.id]) assert.ok(!text.includes(secret));
  assert.ok(!/\{[a-z ]+\}/.test(text), 'no placeholder: ' + text);
  // Again, unchanged: says so.
  const again = [];
  const log2 = createPublishLog({ destination: 'Cloudflare', where: 'harbour-tour', emit: (l) => again.push(l) });
  const second = await run.now({ root: t.root, project: t.project, hosting: t.hosting, sources: {} }, { destination: 'cloudflare', setup: { name: 'harbour-tour' }, progress: (e) => log2.progress(e) });
  log2.finish(second, {});
  assert.match(again.at(-1), /nothing had changed, nothing was sent\.$/);
});

test('folder and GitHub: start, stages, result; a failure carries its technical details', () => {
  for (const [destination, where, result, after] of [
    ['A folder', '/tours/harbour', { state: 'in-sync' }, { address: '/tours/harbour' }],
    ['GitHub', 'harbour-tour', { state: 'in-sync', commit: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678' }, { address: 'https://github.com/me/harbour-tour' }],
  ]) {
    const lines = [];
    const log = createPublishLog({ destination, where, emit: (l) => lines.push(l), now: () => 0 });
    log.progress({ step: 'checking', text: 'Checking tour files and destination.' });
    log.progress({ step: 'building', text: 'Building the website.' });
    log.progress({ step: 'uploading', text: 'Sending the saved version.' });
    log.finish(result, after);
    assert.equal(lines[0], `Publishing to ${destination} started: ${where}.`);
    assert.ok(lines.includes(`${destination}: Checking tour files and destination`));
    assert.ok(lines.includes(`${destination}: Sending the saved version`));
    assert.match(lines.at(-1), new RegExp(`^Published to ${destination} in 0 seconds: `));
    if (result.commit) assert.ok(lines.at(-1).includes(result.commit), 'a commit id is kept');
  }
  const lines = [];
  const log = createPublishLog({ destination: 'GitHub', where: 'harbour-tour', emit: (l) => lines.push(l), secrets: ['planted-secret-value'] });
  log.finish({ state: 'failed', problems: [{ technical: 'PUT /repos/:owner/:repo -> 502 authorization: Bearer ghp_abcdefghijklmnop1234 planted-secret-value https://x.r2.cloudflarestorage.com/b/k?X-Amz-Signature=abc123&X-Amz-Credential=zzz' }] }, { headline: 'GitHub did not answer' });
  assert.match(lines.at(-1), /^Publishing to GitHub did not finish: GitHub did not answer\. PUT \/repos\/:owner\/:repo -> 502/);
  for (const s of ['ghp_abcdefghijklmnop1234', 'planted-secret-value', 'X-Amz-Signature=abc123', 'zzz']) assert.ok(!lines.at(-1).includes(s), s + ' in ' + lines.at(-1));
});

test('scrub: tokens, JWTs, keys and signed query strings go; version ids, hashes and addresses stay', () => {
  const kept = 'version 3f1c9a52-7d0e-4b8a-9b51-0c2d4e6f8a10 hash 0123456789abcdef0123456789abcdef commit a1b2c3d4e5f60718293a4b5c6d7e8f9012345678 at https://harbour-tour.x.workers.dev/';
  assert.equal(scrub(kept), kept);
  for (const s of ['cfut_' + 'A1b2'.repeat(10), 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.c2lnbmF0dXJlX2hlcmVfeHg', 'Bearer abc.def', 'token=Abc123', 'Kx9' + 'aB3dE'.repeat(8)]) {
    assert.ok(!scrub(`x ${s} y`).includes(s), s);
  }
  assert.equal(took(1000), '1 second');
  assert.equal(took(125_000), '2 min 5 s');
});
