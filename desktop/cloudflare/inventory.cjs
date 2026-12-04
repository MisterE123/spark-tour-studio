'use strict';
// Your tours on Cloudflare (plan CF10; README 2.10, 2.12, 5.6, 8): the list of tours Studio published
// on the connected account, and the four things the author can do to one of them.
//
// createInventory({ connection, createHost? }) -> { list(), act(name, how, { confirmName }) }
//
//   list() -> { state: 'tours', account, workers: { count, mine, limit }, tours: [...] } | connection state
//     Only Workers that carry Studio's marks are listed (README 2.10): the tag `3dgs-studio`, exactly
//     one `site-<siteId>` tag, a live version whose message Studio wrote for that same siteId, and,
//     when the address is on, a version file (config/site-publication.json) naming that siteId.
//     Anything else on the account is counted (the Workers line of K51) and never listed.
//     Each tour also carries storageBytes and earlierStorageBytes when its own bucket (marker proved)
//     holds files Studio recorded, and the list carries storage: { bytes }, Cloudflare's figure for
//     the account's storage (K49, K51, K53).
//   act(name, how, { confirmName }) -> { done: true, how, storage? } | { done: false, reason } | connection state
//     how: 'take-down'  the workers.dev address off; the Worker, its versions and files stay (K52)
//          'online'     the address on again ("Put it back online")
//          'delete-versions'  every version but the live one (K53), then the files in the tour's bucket
//                       that only those versions used (storage.cjs afterDeleteVersions)
//          'delete'     the Worker with every version (K54); only when confirmName is the name; then
//                       every file Studio recorded in the tour's bucket, and the bucket if nothing
//                       else is in it (storage.cjs removeAll). Nothing Studio did not create is touched.
//     The marks are checked again inside the same call, just before the write; the host checks the
//     two tags once more before each write (workers-host.cjs assertOurs).
//
// Every call runs inside connection.use(): the token is never seen here. Nothing is written to a
// Worker without Studio's marks, and no billing endpoint is ever called.

const { createWorkersHost, TAG, WORKER_LIMITS } = require('./workers-host.cjs');
const storageModule = require('./storage.cjs');

const NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const SITE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{7,79}$/;
const ACTIONS = new Set(['take-down', 'online', 'delete-versions', 'delete']);
const MARKER = 'config/site-publication.json';

// The one siteId a Worker's tags name, or '' when the tags are not Studio's.
function siteIdOf(tags) {
  if (!Array.isArray(tags) || !tags.includes(TAG)) return '';
  const sites = tags.filter((t) => typeof t === 'string' && t.startsWith('site-')).map((t) => t.slice(5));
  return sites.length === 1 && SITE_ID.test(sites[0]) ? sites[0] : '';
}

function createInventory({ connection, createHost = createWorkersHost, createStorage = storageModule.createStorage } = {}) {
  if (!connection) throw new Error('The list of tours needs the Cloudflare connection.');

  // The Worker `name` with its marks checked: { siteId, versions, live } or null.
  async function marked(host, client, a, name) {
    const settings = await client.request('GET', `${a}/workers/scripts/${encodeURIComponent(name)}/settings`).catch((error) => {
      if (error.code === 'place-gone') return null;
      throw error;
    });
    const siteId = siteIdOf(settings?.tags);
    if (!siteId) return null;
    const { versions, liveVersionId } = await host.versions(name, siteId);
    const live = versions.find((v) => v.id === liveVersionId);
    if (!live) return null;
    return { siteId, versions, live };
  }

  // The tour's storage (CF6), or null: a bucket its live version is bound to, or the one its name
  // gives, and only if that bucket's marker names this Worker and this siteId (storage.cjs inspect).
  // Storage that is off, or a token without storage keys, gives null: the list still shows the tour.
  function storageOf(client, who) {
    if (typeof who.s3 !== 'function') return null;
    return createStorage({ client, s3: who.s3, accountId: who.accountId });
  }
  async function tourBucket(host, storage, name, found) {
    if (!storage) return '';
    const candidates = new Set();
    for (const b of await host.bucketsOf(name, found.siteId, found.live.id).catch(() => [])) candidates.add(b);
    try { candidates.add(storageModule.bucketName(name)); } catch {}
    for (const bucket of candidates) {
      const state = await storage.inspect(bucket, { siteId: found.siteId, name }).then((f) => f.state, () => '');
      if (state === 'ours') return bucket;
    }
    return '';
  }
  // Cloudflare's storage used on the account (K51), from its metrics; undefined when it cannot say.
  async function accountStorage(client, a) {
    try {
      const m = await client.request('GET', `${a}/r2/metrics`);
      let bytes = 0;
      for (const cls of Object.values(m || {})) for (const part of Object.values(cls || {})) bytes += (Number(part?.payloadSize) || 0) + (Number(part?.metadataSize) || 0);
      return Number.isFinite(bytes) ? bytes : undefined;
    } catch {
      return undefined;
    }
  }

  async function list() {
    const first = await connection.use(async (client, who) => {
      const a = `/accounts/${who.accountId}`;
      const host = createHost({ client, accountId: who.accountId });
      const storage = storageOf(client, who);
      const all = await client.request('GET', `${a}/workers/scripts`);
      const tagged = await client.request('GET', `${a}/workers/scripts?tags=${encodeURIComponent(`${TAG}:yes`)}`);
      const subdomain = await host.accountAddress();
      const tours = [];
      for (const script of Array.isArray(tagged) ? tagged : []) {
        // The list may not carry each Worker's tags (the API reference does not say it does): the
        // marks are read from the Worker's own settings in marked().
        const name = typeof script?.id === 'string' ? script.id : '';
        if (!NAME.test(name)) continue;
        const found = await marked(host, client, a, name);
        if (!found) continue;
        const sub = await client.request('GET', `${a}/workers/scripts/${encodeURIComponent(name)}/subdomain`);
        // K49 and K53: what the tour keeps in storage, and what only its earlier versions use.
        const bucket = await tourBucket(host, storage, name, found);
        // No bucket of this tour (storage readable): it keeps nothing there. Not readable: not known (left out).
        const kept = bucket ? await storage.summary(bucket, { siteId: found.siteId, name, remaining: [found.live.id] }).catch(() => null) : storage ? { bytes: 0, earlierBytes: 0 } : null;
        const newer = found.versions.findIndex((v) => v.id === found.live.id);
        tours.push({
          name, siteId: found.siteId, online: !!sub?.enabled,
          address: subdomain ? host.addressOf(name, subdomain) : '',
          publishedAt: found.live.createdOn || '', earlierVersions: Math.max(0, found.versions.length - 1), ...(newer > 0 ? { newerVersions: newer } : {}),
          ...(kept ? { storageBytes: kept.bytes, earlierStorageBytes: kept.earlierBytes } : {}),
        });
      }
      const count = Array.isArray(all) ? all.length : 0;
      const used = storage ? await accountStorage(client, a) : undefined;
      return { account: { id: who.accountId, name: who.accountName }, count, tours, ...(used !== undefined ? { storage: { bytes: used } } : {}) };
    });
    if (first.state !== 'connected') return first;
    const { account, count, tours, storage } = first.value;
    // Mark 2: the version file at the tour's own address, when the address is on.
    const origins = tours.filter((t) => t.online && t.address).map((t) => t.address);
    const read = new Map();
    if (origins.length) {
      const second = await connection.use(async (client) => {
        for (const origin of origins) {
          try {
            const answer = await client.fetchAddress(origin + MARKER, { maxBytes: 16 * 1024 * 1024 });
            read.set(origin, answer.status === 200 ? JSON.parse(answer.body.toString('utf8')) : null);
          } catch {
            read.set(origin, null);
          }
        }
      }, { client: { verifyOrigins: origins } });
      if (second.state !== 'connected') return second;
    }
    const shown = [];
    for (const tour of tours) {
      const file = read.get(tour.address);
      if (file && (file.format !== 'spark-tour-site' || file.siteId !== tour.siteId)) continue; // a forged tag: not Studio's tour
      shown.push({
        name: tour.name, address: tour.address, online: tour.online,
        title: typeof file?.title === 'string' && file.title ? file.title : tour.name,
        publishedAt: typeof file?.publishedAt === 'string' ? file.publishedAt : tour.publishedAt,
        earlierVersions: tour.earlierVersions, ...(tour.newerVersions ? { newerVersions: tour.newerVersions } : {}),
        ...(Array.isArray(file?.files) ? { files: file.files.length } : {}),
        ...(tour.storageBytes !== undefined ? { storageBytes: tour.storageBytes, earlierStorageBytes: tour.earlierStorageBytes } : {}),
      });
    }
    return { state: 'tours', account, workers: { count, mine: shown.length, limit: WORKER_LIMITS.free }, tours: shown, ...(storage ? { storage } : {}) };
  }

  async function act(name, how, { confirmName } = {}) {
    if (!NAME.test(String(name || '')) || !ACTIONS.has(how)) return { done: false, reason: 'not-found' };
    if (how === 'delete' && confirmName !== name) return { done: false, reason: 'confirm' };
    const outcome = await connection.use(async (client, who) => {
      const a = `/accounts/${who.accountId}`;
      const host = createHost({ client, accountId: who.accountId });
      const found = await marked(host, client, a, name);
      if (!found) return { done: false, reason: 'not-studio' };
      // The tour's own bucket, found before anything changes (its marker names this Worker and siteId).
      const storage = how === 'delete-versions' || how === 'delete' ? storageOf(client, who) : null;
      const bucket = storage ? await tourBucket(host, storage, name, found) : '';
      const binds = async (id) => (await host.bucketsOf(name, found.siteId, id)).includes(bucket);
      if (how === 'delete-versions') {
        const out = await host.deleteVersions(name, found.siteId);
        // K53: then the files in storage that only the deleted versions used.
        const stored = bucket ? await storage.afterDeleteVersions(bucket, { siteId: found.siteId, name, remaining: [out.kept, ...(out.skipped || [])], bindsBucket: binds }) : null;
        return { done: true, how, ...(stored ? { storage: { deleted: stored.deleted.length, bytes: stored.bytes, ...(stored.skipped ? { skipped: stored.skipped } : {}) } } : {}) };
      }
      await host.remove(name, found.siteId, { how });
      // K54: the Worker is gone; then every file Studio recorded in its bucket, and the bucket if nothing else is in it.
      if (how === 'delete' && bucket) {
        const stored = await storage.removeAll(bucket, { siteId: found.siteId, name });
        return { done: true, how, storage: { deleted: stored.deleted.length, bytes: stored.bytes, bucketDeleted: stored.bucketDeleted, ...(stored.kept ? { kept: stored.kept } : {}) } };
      }
      return { done: true, how };
    });
    return outcome.state === 'connected' ? outcome.value : outcome;
  }

  return { list, act };
}

module.exports = { createInventory, siteIdOf };
