// The website files' count moves as the work is done, not only when a whole batch is accepted (a live publish of
// 844 files showed "0 of 844" for 78 s), never goes back, and the size beside it is what will be sent (a live
// incremental publish of 3 files said "0 of 3 files to send (3.3 GB)", the whole site). Stand-in only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire, registerHooks } from 'node:module';
import { startStandIn, guardForeignWrites } from './stand-in/cloudflare.mjs';
import { makeTour, fakeConnection } from './cloudflare-tour-fixture.mjs';

const require = createRequire(import.meta.url);
const { createPublishRun } = require('../desktop/publish-run.cjs');
const { cloudflareMethod } = require('../desktop/publish-methods/cloudflare.cjs');
const { createHasher } = require('../desktop/cloudflare/hash-cache.cjs');
registerHooks({ resolve(specifier, context, next) {
  if (specifier === './publish-wording' && context.parentURL?.endsWith('/publish-log.ts')) return next('./publish-wording.ts', context);
  return next(specifier, context);
} });
const { createPublishLog } = await import('../src/publish-log.ts');
const { formatPublishSize } = await import('../src/publish-wording.ts');

// Small batches, so that a publish has several.
const standIn = await startStandIn({ bucketFiles: 2 });
guardForeignWrites(standIn, test);
test.after(() => standIn.close());

async function setup() {
  const t = await makeTour({ chunks: 8 });
  // Website files of some size (the scene's chunks): a batch takes a while to leave on a slow connection.
  for (const name of t.chunkNames) await fs.writeFile(path.join(t.root, 'scene one', name), crypto.randomBytes(768 * 1024));
  const acct = standIn.addAccount({ subdomain: `pb${Math.random().toString(36).slice(2, 8)}` });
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
  const upload = { method: 'POST', path: `/client/v4/accounts/${acct.id}/workers/assets/upload` };
  const publish = async () => {
    const events = [];
    const lines = [];
    const log = createPublishLog({ destination: 'Cloudflare', where: 'progress-tour', emit: (l) => lines.push(l) });
    const result = await run.now({ root: t.root, project: t.project, hosting: t.hosting, sources: {} }, {
      destination: 'cloudflare', setup: { name: 'progress-tour' },
      // Beside each event, how many batches Cloudflare had received whole by then.
      progress: (e) => { events.push({ ...e, received: standIn.uploads.filter((u) => u.accountId === acct.id).length }); log.progress(e); },
    });
    assert.equal(result.state, 'in-sync', JSON.stringify(result.problems));
    log.finish(result, {});
    return { events, lines, site: events.filter((e) => e.step === 'uploading' && e.stage === 'site' && Number.isFinite(e.sent)) };
  };
  return { t, acct, run, upload, publish };
}

test('files are counted as they leave, before the first batch is accepted; the count never goes back', async () => {
  const s = await setup();
  // A slow uplink, as seen from Cloudflare: each batch takes a second or more to arrive.
  standIn.switches.slowBody(2 * 1024 * 1024, s.upload, 100);
  const before = standIn.uploads.length;
  const { site } = await s.publish();
  const batches = standIn.uploads.length - before;
  assert.ok(batches >= 4, `several batches: ${batches}`);
  const total = site[0].total;
  assert.ok(total >= 8);
  assert.equal(site[0].sent, 0, 'it starts at 0');
  assert.equal(site.at(-1).sent, total, 'and ends complete');
  for (let i = 1; i < site.length; i += 1) {
    const [a, b] = [site[i - 1], site[i]];
    assert.ok(b.sent >= a.sent && b.sentBytes >= a.sentBytes, `never back: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`);
    assert.ok(b.sent > a.sent || b.sentBytes > a.sentBytes || b.accepted > a.accepted, `each event says something new: ${JSON.stringify(b)}`);
    assert.ok(b.accepted <= b.sent, 'accepted is never more than sent');
  }
  // Movement before Cloudflare has accepted any batch: bytes, and whole files.
  const early = site.filter((e) => e.received === 0 && e.accepted === 0);
  assert.ok(early.some((e) => e.sentBytes > 0), 'bytes counted before the first batch is accepted: ' + JSON.stringify(site.slice(0, 6)));
  assert.ok(early.some((e) => e.sent > 0), 'files counted before the first batch is accepted');
  // Within a large batch Cloudflare has not answered yet: its bytes, and its files as each one has gone.
  assert.ok(site.some((e) => e.sentBytes - e.acceptedBytes >= 1024 * 1024 && e.sent - e.accepted >= 2), 'progress inside a batch: ' + JSON.stringify(site.map((e) => [e.sent, e.accepted, e.sentBytes])));
  // And well before the last batch: non-zero counts at several points along the way.
  const moving = site.filter((e) => e.sent > 0 && e.sent < total);
  assert.ok(new Set(moving.map((e) => e.sent)).size >= 3, 'the count moves in steps: ' + JSON.stringify(site.map((e) => [e.sent, e.accepted])));
  // Not a flood of events: about one a file, plus bytes at most four times a second.
  assert.ok(site.length < total * 4 + 40, `${site.length} events`);
});

test('the size beside the count is the size of the files to be sent, not the whole site', async () => {
  const s = await setup();
  const first = await s.publish();
  const whole = first.site[0].totalBytes;
  assert.ok(whole > 6 * 768 * 1024, 'a first publish sends everything: ' + JSON.stringify(first.site.slice(0,3)));
  // One file changed: only it (and the version files) are sent again.
  await fs.writeFile(path.join(s.t.root, 'scene one', s.t.chunkNames[3]), crypto.randomBytes(1000));
  const before = standIn.uploads.length;
  const again = await s.publish();
  const sent = standIn.uploads.slice(before).flatMap((u) => u.hashes);
  const store = s.acct.assetStores.get('progress-tour');
  const expected = [...new Set(sent)].reduce((t, h) => t + store.get(h).body.length, 0);
  const counted = again.site[0];
  assert.equal(counted.total, new Set(sent).size);
  assert.equal(counted.totalBytes, expected, 'the files to send');
  assert.ok(counted.totalBytes < 100 * 1024, `${counted.totalBytes} bytes, not the whole site`);
  const line = again.lines.find((l) => / files to send /.test(l));
  assert.ok(line, again.lines.join('\n'));
  assert.ok(line.includes(`(${formatPublishSize(expected)})`), line);
  assert.ok(!line.includes(formatPublishSize(whole)), line);
  assert.ok(again.lines.some((l) => /already has were not sent again/.test(l)), again.lines.join('\n'));
});
