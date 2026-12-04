// "Published at" and "online since" are the moment the version went online (Cloudflare's own time for the
// deployment), never the moment the publish began. A live publish of 3.3 GB took 31 minutes, and the status line
// said the tour went online at the start of the upload. Stand-in only.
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
const record = require('../desktop/publish-record.cjs');
const publishStatus = require('../desktop/publish-status.cjs');

const standIn = await startStandIn();
guardForeignWrites(standIn, test);
test.after(() => standIn.close());

async function setup({ now } = {}) {
  const t = await makeTour({ chunks: 4 });
  const acct = standIn.addAccount({ subdomain: `ot${Math.random().toString(36).slice(2, 8)}` });
  const tok = standIn.addToken({ accounts: [acct.id] });
  const method = cloudflareMethod({
    userData: t.userData,
    cloudflare: {
      connection: fakeConnection({ token: tok.value, accountId: acct.id, accountName: 'A', network: standIn.network }),
      cache: path.join(t.userData, 'site-staging'), dist: t.dist, sleep: async () => {}, apiSleep: async () => {},
      verifyTimeoutMs: 50, verifyEveryMs: 1, hasher: createHasher({ threads: 0 }), ...(now ? { now } : {}),
    },
  });
  const run = createPublishRun({ methods: new Map([['cloudflare', method]]) });
  const publish = async (title) => {
    t.project.title = title;
    const result = await run.now({ root: t.root, project: t.project, hosting: t.hosting, sources: {} }, { destination: 'cloudflare', setup: { name: 'slow-tour' } });
    assert.equal(result.state, 'in-sync', JSON.stringify(result.problems));
    return (await record.readRecord(t.root)).places.cloudflare;
  };
  const status = () => publishStatus.status({
    projectRoot: t.root, project: t.project, hosting: t.hosting, sources: {}, online: true, userData: t.userData,
    localStatus: ({ place }) => method.localStatus({ place }), destinationStatus: ({ place }) => method.status({ place }),
  });
  const deployedAt = () => new Date(acct.scripts.get('slow-tour').deployments.at(-1).createdOn).toISOString();
  return { t, acct, method, run, publish, status, deployedAt };
}

test('a slow publish: published at is when Cloudflare deployed the version, not when the upload began', async () => {
  const s = await setup();
  // Every batch of website files is answered slowly, as a large tour on a home connection is.
  standIn.switches.slow(700, { method: 'POST', path: `/client/v4/accounts/${s.acct.id}/workers/assets/upload` }, 3);
  const first = await s.publish('Tour one');
  assert.ok(first.last.builtAt, 'the build time is kept apart');
  assert.equal(first.last.publishedAt, s.deployedAt(), 'the deployment\'s own time');
  assert.ok(Date.parse(first.last.publishedAt) - Date.parse(first.last.builtAt) >= 600, `${first.last.builtAt} -> ${first.last.publishedAt}`);

  // A later publish (a deployment Studio makes itself), its upload as slow.
  standIn.switches.slow(700, { method: 'POST', path: `/client/v4/accounts/${s.acct.id}/workers/assets/upload` }, 3);
  const second = await s.publish('Tour two');
  assert.equal(second.last.publishedAt, s.deployedAt());
  assert.ok(Date.parse(second.last.publishedAt) - Date.parse(second.last.builtAt) >= 600);

  // The status line and the version list say the same time.
  const shown = await s.status();
  assert.equal(shown.state, 'in-sync');
  assert.equal(shown.last.publishedAt, second.last.publishedAt);
  const listed = await s.run.listPublishedVersions({ destination: 'cloudflare', root: s.t.root });
  assert.equal(listed.versions.find((v) => v.live).publishedAt, second.last.publishedAt);
});

test('a publish begun 29 minutes before Cloudflare deployed it says the deployment time; nothing changed keeps it', async () => {
  // Studio's clock says the run began 29 minutes before the stand-in's clock.
  const began = new Date(Date.now() - 29 * 60_000);
  const s = await setup({ now: () => began });
  const place = await s.publish('Tour one');
  assert.equal(place.last.builtAt, began.toISOString());
  assert.equal(place.last.publishedAt, s.deployedAt());
  assert.ok(Date.parse(place.last.publishedAt) - began.getTime() >= 28 * 60_000);
  // A publish with nothing changed puts nothing new online: the time stays that version's.
  const again = await s.publish('Tour one');
  assert.equal(again.last.versionId, place.last.versionId);
  assert.equal(again.last.publishedAt, place.last.publishedAt);
});

test('without a time from Cloudflare, published at is when the publish finished here', async () => {
  const s = await setup({ now: () => new Date(Date.now() - 29 * 60_000) });
  await s.publish('Tour one');
  // The deployment answer of the next publish carries no time. (The stand-in answers for it, and makes the
  // deployment just after, when Studio next asks about the Worker's address.)
  const match = { method: 'POST', path: `/client/v4/accounts/${s.acct.id}/workers/scripts/slow-tour/deployments` };
  standIn.switches.before(() => {
    const worker = s.acct.scripts.get('slow-tour');
    const newest = [...worker.versions].sort((a, b) => b.number - a.number)[0];
    worker.deployments.push({ id: 'dep-no-time', createdOn: Date.now(), source: 'api', strategy: 'percentage', versions: [{ version_id: newest.id, percentage: 100 }], annotations: {} });
  }, { method: 'GET', path: `/client/v4/accounts/${s.acct.id}/workers/scripts/slow-tour/subdomain` });
  standIn.switches.answer(200, match, 1, JSON.stringify({ success: true, errors: [], messages: [], result: { id: 'dep-no-time' } }));
  // Cloudflare's clock is ten minutes ahead: a time taken from Cloudflare would show it.
  standIn.advanceClock(10 * 60_000);
  const before = Date.now();
  const place = await s.publish('Tour two').finally(() => standIn.advanceClock(-10 * 60_000));
  assert.ok(Date.parse(place.last.publishedAt) >= before - 1000, place.last.publishedAt);
  assert.ok(Date.parse(place.last.publishedAt) <= Date.now() + 1000, 'Studio\'s own clock: ' + place.last.publishedAt);
  assert.ok(Date.parse(place.last.publishedAt) - Date.parse(place.last.builtAt) >= 28 * 60_000);
});
