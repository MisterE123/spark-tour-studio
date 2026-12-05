'use strict';
// The web address host: one Worker with static assets per tour (plan CF5; README 2.2, 2.10, 3.3, 3.6).
//
// The seam a second host (Pages, CF12b) would implement:
//   host.inspect(name, siteId)                 what the name holds
//   host.preflight({ files, name, siteId, … }) every problem found before anything is sent
//   host.upload(listing, record, progress, signal) -> { versionId, created, unchanged, sent }
//   host.deploy(result, { name, siteId })      makes that version the live one
//   host.status(name, siteId), host.versions(name, siteId), host.rollback(…), host.deleteVersions(…), host.remove(…)
//   host.ownAddresses                         list, attach, detach, detachAll of own addresses (CF12, own-address.cjs)
//
// Rules this file keeps:
//   - Every remote call goes through the API client (api.cjs).
//   - A Worker is written to, deployed, taken down or deleted only when it carries both of
//     Studio's tags, `3dgs-studio` and `site-<siteId>` (README 2.10). A name that holds anything
//     else is refused before any write; the check is made again immediately before each write
//     (each upload session, each bucket, the version, each deployment, each address switch, each
//     deletion), so that something that changed in between is never written to.
//   - A first publish creates the Worker with `PUT …/workers/scripts/{name}`, which on Cloudflare
//     (and on the stand-in) overwrites whatever holds the name. Neither README nor the API notes in
//     this repository document a create-only form of that call (no `If-None-Match` precondition, no
//     create endpoint that fails when the name is taken). The newer `…/workers/workers` resource
//     API (beta, September 2025) creates a Worker separately, but whether it refuses a name that is
//     taken is not documented, so it is not relied on. Studio therefore proves the name is still free
//     immediately before the PUT, and proves right after it that the Worker holds exactly one
//     version, this one: if anything else appeared in that gap it has been replaced, which cannot
//     be undone, and the publish stops there with `replaced: true` and says so plainly; its address
//     is not switched on. That small gap is a residual risk this code cannot close.
//   - The manifest always lists every file; Cloudflare answers with what it lacks, and only that
//     is sent (three buckets at a time). Uploaded bytes are hashed again as they are read and
//     compared with the manifest: Cloudflare does not check (trial), so Studio does.
//   - An upload session older than 55 minutes is replaced by a new one with the same manifest,
//     which asks only for what is still missing.
//   - Nothing a visitor sees changes until deploy().

const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const { assetHash, extensionOf } = require('./hash-cache.cjs');
const { createOwnAddresses } = require('./own-address.cjs');

const TAG = '3dgs-studio';
const siteTag = (siteId) => `site-${siteId}`;
const NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const SITE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{7,79}$/;
const MAX_FILE_BYTES = 25 * 1024 * 1024; // per website file, every plan [S2]; trial: no file over it was needed
const FILE_LIMITS = { free: 20_000, paid: 100_000 }; // per version [S2]
const WORKER_LIMITS = { free: 100, paid: 500 }; // per account [S2]
const SESSION_RENEW_MS = 55 * 60 * 1000;
const COMPATIBILITY_DATE = '2026-12-01';
const BUCKETS_AT_ONCE = 3;
// Pacing of the file buckets (README 2.2, S17: 1,200 API calls in five minutes for the user, counted across
// tokens, over which every call is refused for five minutes). Studio starts at 2 bucket calls a second, half
// the average the limit allows, leaving room for its other calls and the author's dashboard; each 429 halves
// it, down to one call every two seconds, so that 429s stay rare and never end a publish on their own.
const BUCKETS_PER_SECOND = 2;
const BUCKETS_PER_SECOND_MIN = 0.5;
const MESSAGE = /^3dgs-studio site=([A-Za-z0-9_-]+) revision=([A-Za-z0-9_-]*)(?: source=([A-Za-z0-9:_-]*))?/;

// README 9.2. Scene paths that never change (`/_s/*`) are added by the destination (CF11).
const BASE_HEADERS = ['/assets/*', '  Cache-Control: public, max-age=31536000, immutable', '/*', '  X-Content-Type-Options: nosniff'];
function headersText(extra = []) {
  return [...extra, ...BASE_HEADERS].join('\n') + '\n';
}

const { validSitePath } = require('../site-paths.cjs');

// A time Cloudflare gave, as ISO text; '' when it is missing or not a time.
function timeOf(value) {
  const t = typeof value === 'string' && value.length <= 64 ? Date.parse(value) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : '';
}

function hostError(code, message, fields = {}) {
  return Object.assign(new Error(message), { publishCode: code, code, ...fields });
}

function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}

// The Worker part of a version: one module and its bindings, checked here so nothing else is sent.
function workerPart(worker) {
  if (!worker) return null;
  const { module, bindings = [] } = worker;
  if (!module || !/^[a-z0-9-]+\.js$/.test(module.name || '') || typeof module.source !== 'string' || !module.source) throw hostError('unexpected', 'The Worker part of this tour is incomplete.');
  for (const b of bindings) {
    if (b?.type !== 'r2_bucket' || !/^[A-Z][A-Z0-9_]*$/.test(b.name || '') || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(b.bucket_name || '')) throw hostError('unexpected', 'The Worker part of this tour has a binding Studio does not make.');
  }
  return { module: { name: module.name, source: module.source }, bindings: bindings.map((b) => ({ type: 'r2_bucket', name: b.name, bucket_name: b.bucket_name })) };
}

function parseMessage(text) {
  const m = MESSAGE.exec(typeof text === 'string' ? text : '');
  return m ? { siteId: m[1], revision: m[2], source: m[3] || '' } : null;
}

/**
 * createWorkersHost({ client, accountId, now, plan, log })
 *   client     an api.cjs client for the connected token
 *   plan       'free' (default) or 'paid': which limits preflight applies. Studio cannot see the
 *              plan; 'paid' is used once Cloudflare has accepted a version over the free limit.
 */
function createWorkersHost({ client, accountId, now = Date.now, plan = 'free', log = () => {}, sleep = (ms) => new Promise((done) => setTimeout(done, ms)) }) {
  if (!/^[A-Za-z0-9]{8,64}$/.test(accountId || '')) throw new Error('A Cloudflare account ID is required.');
  const a = `/accounts/${accountId}`;
  const route = (name, rest = '') => `${a}/workers/scripts/${encodeURIComponent(name)}${rest}`;

  async function inspect(name, siteId) {
    if (!NAME.test(name || '')) return { state: 'not-allowed' };
    let settings;
    try {
      settings = await client.request('GET', route(name, '/settings'));
    } catch (error) {
      if (error.code === 'place-gone') return { state: 'free' };
      throw error;
    }
    const tags = Array.isArray(settings?.tags) ? settings.tags.filter((t) => typeof t === 'string') : [];
    if (!tags.includes(TAG)) return { state: 'holds-something-else', tags };
    const sites = tags.filter((t) => t.startsWith('site-')).map((t) => t.slice(5));
    if (siteId && sites.includes(siteId)) return { state: 'this-tour', tags };
    return { state: 'other-tour', tags, siteId: sites[0] || '' };
  }

  // Refuses unless the Worker carries this tour's two tags. Called before every write.
  async function assertOurs(name, siteId) {
    if (!SITE_ID.test(siteId || '')) throw hostError('unexpected', 'This tour has no publishing ID.');
    const found = await inspect(name, siteId);
    if (found.state === 'this-tour') return found;
    if (found.state === 'free') throw hostError('place-gone', `Cloudflare has no Worker named ${name}.`);
    throw hostError('holds-something-else', `${name} holds something Studio did not publish for this tour. Studio changes nothing there.`, { availability: found.state });
  }

  // Proves, immediately before a write, that the name still holds what this publish expects:
  //   expected 'free'  a first publish: nothing may have appeared under the name since the first look
  //   expected 'ours'  this tour's two tags, or another Studio tour's with the named confirmation
  async function prove(name, siteId, expected, confirm = []) {
    const found = await inspect(name, siteId);
    if (expected === 'free') {
      if (found.state === 'free') return found;
      throw hostError('holds-something-else', `Something appeared under ${name} while Studio was publishing. Studio changes nothing there.`, { availability: found.state });
    }
    if (found.state === 'this-tour') return found;
    if (found.state === 'other-tour' && confirm.includes('different-tour')) return found;
    throw hostError('holds-something-else', `${name} no longer holds this tour. Studio changes nothing there.`, { availability: found.state });
  }

  async function accountAddress() {
    try {
      const result = await client.request('GET', `${a}/workers/subdomain`);
      return result?.subdomain || '';
    } catch (error) {
      if (error.code === 'place-gone') return '';
      throw error;
    }
  }

  // Creates the account's workers.dev name only when it has none, checked immediately before. No
  // create-only form of this PUT is documented either: a name set by another tool in the instant
  // between the check and the PUT would be changed. That gap is a residual risk.
  async function setAccountAddress(subdomain) {
    if (!NAME.test(subdomain || '')) throw hostError('not-allowed', 'That name cannot be used for Cloudflare addresses.');
    if (await accountAddress()) throw hostError('unexpected', 'This account already has a Cloudflare address name; Studio never changes it.');
    const result = await client.request('PUT', `${a}/workers/subdomain`, { body: { subdomain } });
    return result?.subdomain || subdomain;
  }

  const addressOf = (name, subdomain) => `https://${name}.${subdomain}.workers.dev/`;

  // The latest deployment: the version it serves to most visitors, and when Cloudflare made it (its own
  // created_on, '' when it gives none or one that is not a time).
  async function liveDeployment(name) {
    const result = await client.request('GET', route(name, '/deployments'));
    const latest = result?.deployments?.[0];
    if (!latest) return { versionId: '', createdOn: '' };
    const top = [...(latest.versions || [])].sort((x, y) => y.percentage - x.percentage)[0];
    return { versionId: top?.version_id || '', createdOn: timeOf(latest.created_on) };
  }
  async function liveVersionId(name) {
    return (await liveDeployment(name)).versionId;
  }

  // Which versions are Studio's for this tour (README 3.6). Cloudflare's API reference documents no annotations
  // in List Versions or Get Version Detail of /workers/scripts/{name}/versions (only id, number, metadata and,
  // for the detail, resources); the annotations Studio sets on upload are documented in the newer
  // /workers/workers/{name}/versions list. So: the annotation where a list gives it; else that newer list; else
  // the detail (in case it has them); and beside all of these, the version IDs this project recorded as it made
  // them (`known`). A version is this tour's if any of this evidence says so; never by the Worker's name alone
  // (its tags are checked separately, assertOurs).
  const messageIn = (v) => {
    const a = v?.annotations || v?.metadata?.annotations || v?.resources?.annotations;
    const text = a && typeof a === 'object' ? a['workers/message'] : undefined;
    return typeof text === 'string' ? text : undefined;
  };
  async function listVersions(name) {
    const list = await client.request('GET', route(name, '/versions'));
    return Array.isArray(list?.items) ? list.items : Array.isArray(list) ? list : [];
  }
  async function messagesOf(name, items) {
    const messages = new Map();
    for (const v of items) { const m = messageIn(v); if (v?.id && m !== undefined) messages.set(v.id, m); }
    let missing = items.filter((v) => v?.id && !messages.has(v.id));
    if (missing.length) {
      try {
        for (let page = 1; page <= 10 && missing.length; page += 1) {
          const found = await client.request('GET', `${a}/workers/workers/${encodeURIComponent(name)}/versions?per_page=100&page=${page}`);
          const list = Array.isArray(found) ? found : Array.isArray(found?.items) ? found.items : [];
          for (const v of list) { const m = messageIn(v); if (v?.id && m !== undefined) messages.set(v.id, m); }
          missing = missing.filter((v) => !messages.has(v.id));
          if (list.length < 100) break;
        }
      } catch (error) {
        if (error?.code === 'sign-in-needed' || error?.code === 'stopped') throw error;
        log(`the newer versions list did not answer: ${error?.technical || error?.message || error}`);
      }
    }
    for (const v of missing.slice(0, 20)) {
      try {
        const m = messageIn(await client.request('GET', route(name, `/versions/${encodeURIComponent(v.id)}`)));
        if (m !== undefined) messages.set(v.id, m);
      } catch (error) {
        if (error?.code === 'sign-in-needed' || error?.code === 'stopped') throw error;
      }
    }
    return messages;
  }
  const evidence = (messages, known, siteId) => (v) => {
    const meta = parseMessage(messages.get(v?.id));
    // A message cut short before its source (Studio used to cut it at 100 bytes) is still Studio's.
    if (meta) return meta.siteId === siteId ? { ...meta, source: meta.source || 'recorded' } : null;
    // Known from the record only: Studio made it for this tour, which fingerprint is not known ('recorded').
    return known.has(v?.id) ? { siteId, revision: '', source: 'recorded' } : null;
  };

  // The shape of one version entry as Cloudflare returned it, for Technical details when this guess about the
  // real API is wrong: keys and value types only, Studio's own message, the version ID; nothing else (the
  // metadata holds the author's e-mail address, which is never copied).
  function shapeOf(v, newer) {
    const types = (o, depth = 0) => o === null ? 'null' : Array.isArray(o) ? `array(${o.length})` : typeof o !== 'object' ? typeof o
      : depth > 1 ? 'object' : Object.fromEntries(Object.keys(o).sort().map((k) => [k, types(o[k], depth + 1)]));
    return { id: typeof v?.id === 'string' ? v.id : '', keys: types(v || {}), message: messageIn(v) ?? null, newerListMessage: newer ?? null };
  }
  async function versionShape(name, siteId) {
    await assertOurs(name, siteId);
    const items = await listVersions(name);
    const first = items[0];
    if (!first) return { list: [], note: 'no versions' };
    let detail = null;
    try { detail = await client.request('GET', route(name, `/versions/${encodeURIComponent(first.id)}`)); } catch (error) { detail = { error: error?.code || 'failed' }; }
    let newer = null;
    try {
      const found = await client.request('GET', `${a}/workers/workers/${encodeURIComponent(name)}/versions?per_page=10`);
      const list = Array.isArray(found) ? found : Array.isArray(found?.items) ? found.items : [];
      newer = list.find((v) => v?.id === first.id) ?? null;
    } catch (error) { newer = { error: error?.code || 'failed' }; }
    return { listEntry: shapeOf(first), detail: detail?.error ? detail : shapeOf(detail), newerList: newer?.error ? newer : newer ? shapeOf(newer) : 'not listed', count: items.length };
  }

  // Everything that would stop a publish, all at once, before anything is sent.
  async function preflight({ files, name, siteId, firstPublish, confirm = [] }) {
    const problems = [];
    const tooLarge = files.filter((f) => f.size > MAX_FILE_BYTES).map((f) => ({ path: f.path, bytes: f.size }));
    if (tooLarge.length) problems.push({ code: 'file-too-large', values: { count: tooLarge.length, files: tooLarge, limit: MAX_FILE_BYTES } });
    const limit = FILE_LIMITS[plan] || FILE_LIMITS.free;
    if (files.length > FILE_LIMITS.paid) problems.push({ code: 'too-many-files', values: { count: files.length, limit: FILE_LIMITS.paid, plan: 'any' } });
    else if (files.length > limit) problems.push({ code: 'too-many-files', values: { count: files.length, limit, plan } });
    const found = await inspect(name, siteId);
    if (found.state === 'not-allowed') problems.push({ code: 'not-allowed', values: { name } });
    else if (found.state === 'holds-something-else') problems.push({ code: 'holds-something-else', values: { name } });
    else if (found.state === 'other-tour' && !confirm.includes('different-tour')) problems.push({ code: 'different-tour', values: { name } });
    if (found.state === 'free' || firstPublish) {
      const scripts = await client.request('GET', `${a}/workers/scripts`);
      const count = Array.isArray(scripts) ? scripts.length : 0;
      const workerLimit = WORKER_LIMITS[plan] || WORKER_LIMITS.free;
      if (found.state === 'free' && count >= workerLimit) {
        // Studio's own Workers, through the documented tags filter (README 2.10): the plain list
        // need not carry each Worker's tags. Asked only when the number is shown.
        const tagged = await client.request('GET', `${a}/workers/scripts?tags=${encodeURIComponent(`${TAG}:yes`)}`);
        const mine = Array.isArray(tagged) ? tagged.length : 0;
        problems.push({ code: 'too-many-workers', values: { count, limit: workerLimit, mine, plan } });
      }
    }
    return { problems, availability: found.state };
  }


  // Reads one file for a bucket and proves it is still the bytes the manifest names.
  async function readChecked(file) {
    const bytes = await fs.readFile(file.source);
    if (bytes.length !== file.size || assetHash(bytes, extensionOf(file.path)) !== file.hash) {
      throw hostError('files-missing', `A file changed while it was being sent: ${file.path}. Publish again.`, { reason: 'changed-while-sending' });
    }
    return bytes;
  }

  /**
   * upload(listing, record, progress, signal)
   *   listing: { files: [{ path, source, size, hash, contentType }], headers, message, revision, source,
   *              worker? }  worker: { module: { name, source }, bindings } for a tour with files in
   *              storage (CF6): the version then carries that module and its bucket binding
   *   record:  { name, siteId, confirm, last: { versionId, manifest } }
   *   -> { versionId, created, unchanged, manifest (digest), sent: { files, bytes }, address? }
   */
  async function upload(listing, record, progress = () => {}, signal) {
    const { name, siteId } = record;
    const found = await inspect(name, siteId);
    if (found.state === 'not-allowed') throw hostError('not-allowed', `${name} cannot be a name in a web address.`);
    if (found.state === 'holds-something-else') throw hostError('holds-something-else', `${name} holds something Studio did not publish. Studio changes nothing there.`);
    if (found.state === 'other-tour' && !(record.confirm || []).includes('different-tour')) throw hostError('different-tour', `${name} holds another tour published by Studio.`);
    const expected = found.state === 'free' ? 'free' : 'ours';
    const confirm = record.confirm || [];
    const proveNow = () => prove(name, siteId, expected, confirm);
    const config = { html_handling: 'auto-trailing-slash', not_found_handling: 'none', _headers: listing.headers ?? headersText() };
    // Entries marked `carried` (the previous version's scene files, kept for visitors in the middle of
    // a visit) are sent only if Cloudflare still has them; if it asks for one, they are left out.
    let files = listing.files;
    let manifest = manifestOf(files);
    const worker = workerPart(listing.worker);
    const digestOf = () => crypto.createHash('sha256').update(stable(worker ? { manifest, config, worker: { module: worker.module, bindings: worker.bindings } } : { manifest, config })).digest('hex');
    let digest = digestOf();
    if (found.state === 'this-tour' && record.last?.manifest === digest && record.last?.versionId) {
      const live = await liveVersionId(name);
      if (live === record.last.versionId) return { versionId: live, created: false, unchanged: true, manifest: digest, sent: { files: 0, bytes: 0 } };
    }
    const byHash = new Map();
    for (const f of files) if (!f.carried && !byHash.has(f.hash)) byHash.set(f.hash, f);
    const sent = { files: 0, bytes: 0 }; // accepted by Cloudflare
    let completion = '';
    let askedFor = 0;
    let askedBytes = 0; // the files to send, not the whole site: the size shown beside the count
    // Progress as the work is done (a live publish showed "0 of 844" for 78 s until the first whole bucket was
    // accepted). Cloudflare answers once per bucket, so a file cannot be counted as accepted on its own; what
    // the network has taken of each bucket's body is counted instead (no extra request): a file is sent once
    // its whole part has gone, its bytes as they go. What is shown never goes back: a bucket tried again, or
    // asked for again by a new session, does not lower it. `acceptedFiles` is what Cloudflare has confirmed.
    const flight = new Map();
    const shown = { files: 0, bytes: 0, accepted: -1 };
    let lastShown = -Infinity;
    const report = (force = false) => {
      let files = sent.files;
      let bytes = sent.bytes;
      for (const f of flight.values()) { files += f.files; bytes += f.bytes; }
      files = Math.min(Math.max(shown.files, files), askedFor);
      bytes = Math.min(Math.max(shown.bytes, bytes), askedBytes);
      const more = files > shown.files || bytes > shown.bytes;
      // A new file counted is told at once, and so is a change in what Cloudflare confirmed (`force`: a bucket
      // accepted, a session begun); bytes alone at most four times a second. Nothing is told twice.
      const confirmed = force && sent.files !== shown.accepted;
      if (!confirmed && !(files > shown.files || (more && now() - lastShown >= 250))) return;
      shown.accepted = sent.files;
      shown.files = files;
      shown.bytes = bytes;
      lastShown = now();
      progress({ step: 'uploading', sentFiles: files, totalFiles: askedFor, sentBytes: bytes, totalBytes: askedBytes, acceptedFiles: sent.files, acceptedBytes: sent.bytes });
    };
    // Sessions: renewed silently when older than 55 minutes (the token lasts an hour).
    for (let round = 0; !completion; round += 1) {
      signal?.throwIfAborted();
      if (round > 20) throw hostError('upload-interrupted', 'Cloudflare kept asking for files again.');
      const started = now();
      await proveNow();
      const session = await client.request('POST', route(name, '/assets-upload-session'), { body: { manifest }, signal });
      const buckets = Array.isArray(session?.buckets) ? session.buckets : [];
      const lacking = new Set(buckets.flat().filter((hash) => !byHash.has(hash)));
      if (lacking.size && files.some((f) => f.carried && lacking.has(f.hash))) {
        files = files.filter((f) => !(f.carried && lacking.has(f.hash)));
        manifest = manifestOf(files);
        log('Cloudflare no longer has some files of the previous version; they are left out');
        continue;
      }
      if (!buckets.length) {
        completion = session.jwt;
        break;
      }
      if (!round) {
        askedFor = buckets.reduce((t, b) => t + b.length, 0);
        askedBytes = buckets.flat().reduce((t, hash) => t + (byHash.get(hash)?.size || 0), 0);
      }
      report(true);
      const queue = [...buckets];
      let expired = false;
      // When one bucket fails for good, the others stop too: nothing keeps sending after Studio has
      // reported the failure (a Continue would otherwise race with uploads still running).
      const halt = new AbortController();
      const onOuterAbort = () => halt.abort(signal.reason);
      signal?.addEventListener('abort', onOuterAbort, { once: true });
      let failure = null;
      let rate = BUCKETS_PER_SECOND;
      let nextSlot = 0;
      const paced = async () => {
        const t = now();
        const slot = Math.max(t, nextSlot);
        nextSlot = slot + 1000 / rate;
        if (slot > t) await sleep(slot - t);
      };
      const slower = (w) => {
        if (w?.reason !== 'rate-limited' || rate <= BUCKETS_PER_SECOND_MIN) return;
        rate = Math.max(BUCKETS_PER_SECOND_MIN, rate / 2);
        log(`Cloudflare asked Studio to wait; sending ${rate} bucket calls a second from now on`);
      };
      const worker = async () => {
        while (queue.length && !expired && !failure) {
          signal?.throwIfAborted();
          if (now() - started > SESSION_RENEW_MS) {
            expired = true;
            log('upload session older than 55 minutes; starting a new one');
            return;
          }
          const bucket = queue.shift();
          const form = new FormData();
          let bytes = 0;
          const ends = []; // where each file's part ends, in base64 characters from the first part
          let encoded = 0;
          for (const hash of bucket) {
            const file = byHash.get(hash);
            if (!file) throw hostError('unexpected', 'Cloudflare asked for a file that is not in this tour.');
            const content = await readChecked(file);
            bytes += content.length;
            const text = content.toString('base64');
            encoded += text.length;
            ends.push(encoded);
            form.append(hash, new Blob([text], { type: file.contentType || 'application/octet-stream' }), hash);
          }
          // The body is the parts in order with small headers between: a file is taken as sent once that
          // share of the body has gone (each attempt starts again at 0; the highest share is kept).
          const inFlight = { files: 0, bytes: 0 };
          const onSent = (written, size) => {
            if (!size) return;
            const share = Math.min(1, written / size);
            let out = 0;
            while (out < ends.length && ends[out] <= share * encoded) out += 1;
            if (share < 1) out = Math.min(out, bucket.length - 1);
            inFlight.files = Math.max(inFlight.files, out);
            inFlight.bytes = Math.max(inFlight.bytes, Math.floor(share * bytes));
            report();
          };
          flight.set(bucket, inFlight);
          await proveNow();
          signal?.throwIfAborted();
          let answer;
          try {
            await paced();
            answer = await client.request('POST', `${a}/workers/assets/upload?base64=true`, { bearer: session.jwt, form, signal: halt.signal, onWait: slower, onSent });
          } catch (error) {
            flight.delete(bucket);
            // The upload session's token is short-lived: refused (401) means it ran out, perhaps
            // while Studio waited for Cloudflare. A new session asks only for what is still missing.
            if (error?.status === 401) {
              queue.unshift(bucket);
              expired = true;
              log('the upload session was refused (expired); starting a new one');
              return;
            }
            throw error;
          }
          flight.delete(bucket);
          sent.files += bucket.length;
          sent.bytes += bytes;
          if (answer?.jwt) completion = answer.jwt;
          report(true);
        }
      };
      const guarded = async () => {
        try {
          await worker();
        } catch (error) {
          if (!failure) failure = error;
          halt.abort(error);
        }
      };
      await Promise.all(Array.from({ length: Math.min(BUCKETS_AT_ONCE, queue.length) }, guarded));
      signal?.removeEventListener('abort', onOuterAbort);
      if (failure) throw signal?.aborted ? signal.reason ?? failure : failure;
      if (!completion && !expired && !queue.length) {
        // Every bucket went and no completion token came: ask again with the same manifest.
        log('no completion token after the last bucket; asking Cloudflare again');
      }
    }
    signal?.throwIfAborted();
    digest = digestOf();
    const annotations = { 'workers/message': `3dgs-studio site=${siteId} revision=${listing.revision || ''} source=${listing.source || ''}`.slice(0, 1000) };
    const metadata = { assets: { jwt: completion, config }, compatibility_date: COMPATIBILITY_DATE, annotations };
    if (worker) Object.assign(metadata, { main_module: worker.module.name, bindings: worker.bindings });
    const form = new FormData();
    const appendModule = () => {
      if (worker) form.append(worker.module.name, new Blob([worker.module.source], { type: 'application/javascript+module' }), worker.module.name);
    };
    let versionId;
    let deployedOn = '';
    let created = false;
    if (found.state === 'free') {
      // First publish: one call creates the Worker with its tags and this version. Its address stays
      // off until deploy() switches it on, so nothing is reachable yet.
      form.append('metadata', new Blob([JSON.stringify({ ...metadata, tags: [TAG, siteTag(siteId)] })], { type: 'application/json' }));
      appendModule();
      await proveNow();
      signal?.throwIfAborted();
      await client.request('PUT', route(name), { form, signal });
      ({ versionId, deployedOn } = await provenCreated(name, siteId));
      created = true;
    } else {
      form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
      appendModule();
      await proveNow();
      const version = await client.request('POST', route(name, '/versions'), { form, signal });
      versionId = version?.id;
      if (found.state === 'other-tour') {
        await proveNow();
        await client.request('PATCH', route(name, '/settings'), { body: { tags: [...found.tags.filter((t) => !t.startsWith('site-')), siteTag(siteId)] }, signal });
      }
    }
    if (!versionId) throw hostError('unexpected', 'Cloudflare did not name the new version.');
    return { versionId, created, unchanged: false, manifest: digest, sent, ...(deployedOn ? { deployedOn } : {}) };
  }

  // Right after the create: the Worker carries this tour's tags and holds exactly one version, the
  // one just made with this tour's message. Anything else means a Worker appeared under the name
  // between the last check and the create, and Cloudflare replaced it: that cannot be undone, so
  // the publish stops here (the address is not switched on) and says so.
  async function provenCreated(name, siteId) {
    const replaced = () => hostError('holds-something-else', `A Worker named ${name} appeared in Cloudflare while Studio was creating this tour there. Cloudflare may have replaced it with this tour. Studio switched nothing on; check ${name} in Cloudflare's dashboard.`, { replaced: true, problemValues: { name, replaced: true } });
    const found = await inspect(name, siteId);
    if (found.state !== 'this-tour') throw replaced();
    const items = await listVersions(name);
    if (items.length !== 1) throw replaced();
    // The one version must be this tour's: its message where Cloudflare shows one (another tool's message means
    // something else was there). Without any message, the tags (checked above) and the single version stand.
    const message = (await messagesOf(name, items)).get(items[0]?.id);
    if (message !== undefined && parseMessage(message)?.siteId !== siteId) throw replaced();
    const live = await liveDeployment(name);
    if (live.versionId && live.versionId !== items[0].id) throw replaced();
    // When the version went online: the deployment Cloudflare made with it, else the version's own time.
    return { versionId: items[0].id, deployedOn: (live.versionId && live.createdOn) || timeOf(items[0]?.metadata?.created_on) };
  }

  // Makes the version live. First publish: switches the workers.dev address on and per-version
  // preview addresses off (README 8). Later: one deployment at 100 per cent.
  // -> { versionId, onlineAt }: onlineAt is the deployment's time as Cloudflare gives it ('' when it gives
  // none; the caller then uses its own clock). Unchanged: nothing new went online, so no time.
  async function deploy(result, { name, siteId, signal }) {
    await assertOurs(name, siteId);
    if (result.unchanged) return { versionId: result.versionId, onlineAt: '' };
    let onlineAt = result.created ? timeOf(result.deployedOn) : '';
    if (!result.created) {
      await assertOurs(name, siteId);
      const made = await client.request('POST', route(name, '/deployments'), { body: { strategy: 'percentage', versions: [{ version_id: result.versionId, percentage: 100 }] }, signal });
      onlineAt = timeOf(made?.created_on);
    }
    const sub = await client.request('GET', route(name, '/subdomain'), { signal });
    if (!sub?.enabled || sub?.previews_enabled !== false) {
      await assertOurs(name, siteId);
      await client.request('POST', route(name, '/subdomain'), { body: { enabled: true, previews_enabled: false }, signal });
    }
    return { versionId: result.versionId, onlineAt };
  }

  async function status(name, siteId) {
    const found = await inspect(name, siteId);
    if (found.state !== 'this-tour') return { exists: found.state !== 'free', ours: false, availability: found.state };
    return { exists: true, ours: true, availability: found.state, liveVersionId: await liveVersionId(name) };
  }

  // Studio's versions of this tour, newest first (README 3.6).
  async function versions(name, siteId, { known = [] } = {}) {
    await assertOurs(name, siteId);
    const [items, live] = await Promise.all([listVersions(name), liveVersionId(name)]);
    const ours = evidence(await messagesOf(name, items), new Set(known), siteId);
    const out = [];
    for (const v of items) {
      const meta = ours(v);
      if (!meta) continue;
      out.push({ id: v.id, number: v.number, createdOn: v.metadata?.created_on || '', revision: meta.revision, source: meta.source, live: v.id === live });
    }
    out.sort((x, y) => (y.number ?? 0) - (x.number ?? 0));
    return { versions: out, liveVersionId: live };
  }

  // The R2 buckets a version of this tour is bound to (CF6: storage keeps what such a version uses).
  async function bucketsOf(name, siteId, versionId) {
    await assertOurs(name, siteId);
    const v = await client.request('GET', route(name, `/versions/${encodeURIComponent(versionId)}`));
    const bindings = Array.isArray(v?.resources?.bindings) ? v.resources.bindings : [];
    return bindings.filter((b) => b?.type === 'r2_bucket' && typeof b.bucket_name === 'string').map((b) => b.bucket_name);
  }

  // Put back: deploys an earlier Studio version of this tour at 100 per cent. Nothing is uploaded.
  async function rollback(name, siteId, versionId, { signal, known = [] } = {}) {
    const { versions: list } = await versions(name, siteId, { known });
    const chosen = list.find((v) => v.id === versionId);
    if (!chosen) throw hostError('place-gone', 'That version is not one of this tour\'s versions on Cloudflare.');
    await assertOurs(name, siteId);
    await client.request('POST', route(name, '/deployments'), { body: { strategy: 'percentage', versions: [{ version_id: versionId, percentage: 100 }] }, signal });
    return { versionId, createdOn: chosen.createdOn };
  }

  // Deletes every version Studio made for this tour except the live one (README 5.6, K53). A version
  // without Studio's message for this tour (made with another tool) is not Studio's and stays; it is
  // returned in `skipped`, so storage keeps what it may use. Safe to run again after an
  // interruption: it starts from what Cloudflare still lists. The tags are checked before each one.
  async function deleteVersions(name, siteId, { signal, onDeleted = () => {}, known = [] } = {}) {
    await assertOurs(name, siteId);
    const live = await liveVersionId(name);
    if (!live) throw hostError('unexpected', 'Cloudflare shows no live version; nothing was deleted.');
    const items = await listVersions(name);
    const ours = evidence(await messagesOf(name, items), new Set(known), siteId);
    const deleted = [];
    const skipped = [];
    for (const v of items) {
      signal?.throwIfAborted();
      if (!v?.id || v.id === live) continue;
      if (!ours(v)) {
        skipped.push(v.id);
        continue;
      }
      await assertOurs(name, siteId);
      await client.request('DELETE', route(name, `/versions/${encodeURIComponent(v.id)}`), { signal });
      deleted.push(v.id);
      onDeleted(v.id);
    }
    return { deleted, kept: live, skipped };
  }

  // take-down: the workers.dev address off; online: back on; delete: the Worker and every version.
  async function remove(name, siteId, { how, signal } = {}) {
    await assertOurs(name, siteId);
    if (how === 'take-down' || how === 'online') {
      await client.request('POST', route(name, '/subdomain'), { body: { enabled: how === 'online', previews_enabled: false }, signal });
      return { how };
    }
    if (how === 'delete') {
      await client.request('DELETE', route(name, '?force=true'), { signal });
      return { how };
    }
    throw new Error('Unknown removal.');
  }

  const ownAddresses = createOwnAddresses({ client, accountId, assertOurs });
  const versionMessages = async (name) => { const items = await listVersions(name); return { items, messages: await messagesOf(name, items) }; };
  return { ownAddresses, versionMessages, versionShape, bucketsOf, inspect, assertOurs, accountAddress, setAccountAddress, addressOf, liveVersionId, preflight, upload, deploy, status, versions, rollback, deleteVersions, remove };
}

// The asset manifest Cloudflare receives: '/' + the published path. A path that is not a clean '/'-separated
// relative path (a back-slash or drive letter from Windows, '..', an empty segment) stops the publish here.
function manifestOf(files) {
  const manifest = {};
  for (const f of files) {
    if (!validSitePath(f.path)) throw hostError('unexpected', `Studio refused a website file name: ${JSON.stringify(f.path)}.`);
    if (!/^[0-9a-f]{32}$/.test(f.hash || '')) throw hostError('unexpected', `No hash for ${f.path}.`);
    manifest[`/${f.path}`] = { hash: f.hash, size: f.size };
  }
  return manifest;
}

module.exports = { manifestOf, createWorkersHost, headersText, parseMessage, TAG, siteTag, MAX_FILE_BYTES, FILE_LIMITS, WORKER_LIMITS, SESSION_RENEW_MS };
