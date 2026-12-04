// README 5.2 step 6 (K4, K19): the Cloudflare destination reports structured progress (stage, sent, total) and the
// wait Cloudflare asks for (waitSeconds), through the run controller, so the panel needs no text to parse. Stand-in only.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { startStandIn, guardForeignWrites } from './stand-in/cloudflare.mjs';
import { makeTour, fakeConnection } from './cloudflare-tour-fixture.mjs';
import { progressFrom } from '../src/editor-publish-map.ts';

const require = createRequire(import.meta.url);
const { createPublishRun } = require('../desktop/publish-run.cjs');
const { cloudflareMethod } = require('../desktop/publish-methods/cloudflare.cjs');
const { createHasher } = require('../desktop/cloudflare/hash-cache.cjs');

const standIn = await startStandIn();
guardForeignWrites(standIn, test);
test.after(() => standIn.close());

test('upload progress is structured, and a 429 wait reaches the panel as waitSeconds on the step it interrupted', async () => {
  const t = await makeTour({ chunks: 12 });
  const acct = standIn.addAccount({ subdomain: `pg${Math.random().toString(36).slice(2, 8)}` });
  const tok = standIn.addToken({ accounts: [acct.id] });
  const method = cloudflareMethod({
    userData: t.userData,
    cloudflare: {
      connection: fakeConnection({ token: tok.value, accountId: acct.id, accountName: 'A', network: standIn.network }),
      cache: path.join(t.userData, 'site-staging'), dist: t.dist, sleep: async () => {}, apiSleep: async () => {},
      verifyTimeoutMs: 50, verifyEveryMs: 1, hasher: createHasher({ threads: 0 }),
    },
  });
  const run = createPublishRun({ methods: new Map([['cloudflare', method]]) });
  // Cloudflare asks Studio to wait 7 seconds on the first batch of website files.
  standIn.switches.rateLimit(7, { method: 'POST', path: `/client/v4/accounts/${acct.id}/workers/assets/upload` });
  const events = [];
  const result = await run.now({ root: t.root, project: t.project, hosting: t.hosting, sources: {} }, { destination: 'cloudflare', setup: { name: 'progress-tour' }, progress: (e) => events.push(e) });
  assert.equal(result.state, 'in-sync', JSON.stringify(result.problems));

  const sending = events.filter((e) => e.step === 'uploading' && e.stage === 'site');
  assert.ok(sending.length >= 2, JSON.stringify(events));
  const counted = sending.filter((e) => Number.isFinite(e.sent) && Number.isFinite(e.total));
  assert.ok(counted.length, 'sent and total are numbers');
  assert.equal(counted.at(-1).sent, counted.at(-1).total, 'the last count is complete');
  const waited = events.find((e) => e.waitSeconds !== undefined);
  assert.ok(waited, 'the wait is reported: ' + JSON.stringify(events));
  assert.equal(waited.waitSeconds, 7);
  assert.equal(waited.stage, 'site', 'on the step that was waiting');
  assert.ok(events.some((e) => e.step === 'confirming' && e.stage === 'online'), 'putting it online is its own stage');
  assert.ok(!events.some((e) => /GitHub/.test(e.text || '')), 'no GitHub wording');

  // The panel's step, counts and wait come from these fields, not from the text.
  const shown = progressFrom('cloudflare', { ...waited, text: '' });
  assert.equal(shown.step, 'sending');
  assert.equal(shown.waitSeconds, 7);
  const last = progressFrom('cloudflare', { ...counted.at(-1), text: '' });
  assert.equal(last.sentFiles, counted.at(-1).sent);
  assert.equal(last.totalFiles, counted.at(-1).total);
  assert.equal(progressFrom('cloudflare', events.find((e) => e.stage === 'online')).step, 'waiting-for-web-page');
});
