// The editor's status history says what the panel says (live findings): after Stop during large files, the log's
// closing line carries the panel's sentence ("1 of 3 were sent. The tour online has not changed."), not
// "Stopped before Cloudflare answered"; on the next publish its Sending line counts the files to send now and their
// size ("0 of 2"), with those already stored apart, as the panel's "0 of 2 · 1 already stored". Stand-in only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire, registerHooks } from 'node:module';
import { startStandIn, guardForeignWrites } from './stand-in/cloudflare.mjs';
import { makeTour, fakeConnection } from './cloudflare-tour-fixture.mjs';

// src/ imports its neighbours without an extension (Vite's way); Node needs it.
registerHooks({ resolve(specifier, context, next) {
  if (/^\.\/[\w-]+$/.test(specifier) && context.parentURL?.includes('/src/')) return next(specifier + '.ts', context);
  return next(specifier, context);
} });
const { createPublishLog } = await import('../src/publish-log.ts');
const cfText = await import('../src/cloudflare-panel-text.ts');
const { progressFrom } = await import('../src/editor-publish-map.ts');
const { formatPublishSize } = await import('../src/publish-wording.ts');
const require = createRequire(import.meta.url);
const { createPublishRun } = require('../desktop/publish-run.cjs');
const { cloudflareMethod } = require('../desktop/publish-methods/cloudflare.cjs');
const { createHasher } = require('../desktop/cloudflare/hash-cache.cjs');

const standIn = await startStandIn({ minPartSize: 16 * 1024 });
guardForeignWrites(standIn, test);
test.after(() => standIn.close());

test('stop during large files, then publish again: the log says what the panel says', async () => {
  const t = await makeTour({ chunks: 3 });
  // Three large files (over this test's limit for website files): they go to storage.
  for (const [i, name] of t.chunkNames.entries()) await fs.writeFile(path.join(t.root, 'scene one', name), crypto.randomBytes(120_000 + i * 20_000));
  const acct = standIn.addAccount({ subdomain: `la${crypto.randomBytes(3).toString('hex')}` });
  const tok = standIn.addToken({ accounts: [acct.id] });
  const method = cloudflareMethod({ userData: t.userData, cloudflare: {
    connection: fakeConnection({ token: tok.value, tokenId: tok.id, accountId: acct.id, network: standIn.network }),
    cache: path.join(t.userData, 'site-staging'), dist: t.dist, sleep: async () => {}, apiSleep: async () => {},
    verifyTimeoutMs: 50, verifyEveryMs: 1, hasher: createHasher({ threads: 0 }), storageReadyMs: 0, bigFileBytes: 100_000, partBytes: 16 * 1024 } });
  const run = createPublishRun({ methods: new Map([['cloudflare', method]]) });
  const tour = { root: t.root, project: t.project, hosting: t.hosting, sources: {} };
  // The editor's part (editor-publishing.tsx): the panel's words for the result go into the log's closing line.
  const finish = (log, result) => {
    const problem = result.problems?.[0];
    const words = problem ? cfText.problem(problem.code, problem.values || {}) : null;
    log.finish(result, { headline: words ? words.headline || words.sentence : '', sentence: words?.sentence || '' });
    return words;
  };

  // First: Stop once one of the three large files is stored.
  const first = [];
  const log1 = createPublishLog({ destination: 'Cloudflare', where: 'stop-tour', emit: (l) => first.push(l) });
  const stopped = await run.now(tour, { destination: 'cloudflare', setup: { name: 'stop-tour' }, progress: (e) => {
    log1.progress(e);
    if (e.stage === 'storage' && e.sent === 1 && !e.waitSeconds) run.stop();
  } });
  assert.equal(stopped.state, 'stopped', JSON.stringify(stopped));
  const words = finish(log1, stopped);
  assert.match(words.sentence, /^1 of 3 were sent\. The tour online has not changed\./, words.sentence);
  const closing = first.at(-1);
  assert.ok(closing.includes(words.sentence), closing);
  assert.doesNotMatch(closing, /Stopped before Cloudflare answered/);
  const all = await (async () => { const line = first.find((l) => /files to send/.test(l)); assert.ok(line, first.join('\n')); return line; })();
  assert.match(all, /— 0 of 3 files to send \(/);

  // Again: one is already stored; two are sent.
  const second = [];
  const events = [];
  const log2 = createPublishLog({ destination: 'Cloudflare', where: 'stop-tour', emit: (l) => second.push(l) });
  const done = await run.now(tour, { destination: 'cloudflare', setup: { name: 'stop-tour' }, progress: (e) => { events.push(e); log2.progress(e); } });
  assert.equal(done.state, 'in-sync', JSON.stringify(done.problems));
  finish(log2, done);
  const counted = events.find((e) => e.stage === 'storage' && Number.isFinite(e.sent));
  assert.deepEqual([counted.sent, counted.total, counted.present], [0, 2, 1]);
  // The panel's line and the log's line, from the same event.
  assert.match(cfText.stepLabel(progressFrom('cloudflare', counted)), /0 of 2.*1 already stored/);
  const line = second.find((l) => /Sending large files.*files to send/.test(l));
  assert.ok(line, second.join('\n'));
  assert.ok(line.includes(`0 of 2 files to send (${formatPublishSize(counted.totalBytes)})`), line);
  assert.ok(counted.totalBytes >= 2 * 120_000 && counted.totalBytes < 3 * 120_000, `${counted.totalBytes}`);
  assert.ok(second.some((l) => /1 files Cloudflare already has were not sent again/.test(l)), second.join('\n'));
  assert.ok(!second.some((l) => /0 of 3/.test(l)), second.join('\n'));
});
