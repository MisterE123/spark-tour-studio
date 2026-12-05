'use strict';
// The Cloudflare destination behind the publishing contract (plan CF7 and CF8; README 3.8).
//
// It has no website folder and no Git. A publish is: a listing of the built site (CF4), hashes
// from this computer's cache, the web address host (CF5), then a check of the live address.
//
// The token is never held here, nor anywhere outside desktop/cloudflare/connect.cjs and
// credentials.cjs. Every remote operation runs inside `connection.use(fn)` (CF2): the connection
// decrypts the stored token for the length of that one call, hands `fn` an API client that holds
// it, and redacts every error leaving the call with the token as a named secret. A token that has
// expired, or that Cloudflare refuses, comes back as the connection's `connect` state; here that is
// the `sign-in-needed` problem, and the connection has already removed the token from this
// computer. Nothing here writes to a Worker that does not carry this tour's tags; the host checks
// before every write.

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const { createWorkersHost, headersText, MAX_FILE_BYTES, FILE_LIMITS } = require('../cloudflare/workers-host.cjs');
const { createHashCache, cacheFile, assetHash } = require('../cloudflare/hash-cache.cjs');
const { stablePaths } = require('../cloudflare/scene-paths.cjs');
const storageModule = require('../cloudflare/storage.cjs');
const { createLeftovers } = require('../cloudflare/leftovers.cjs');
const { dashboardLink, PERMISSIONS } = require('../cloudflare/links.cjs');
const { redact } = require('../cloudflare/redact.cjs');
const { buildListing } = require('../publish-listing.cjs');
const own = require('../cloudflare/own-address.cjs');
const { createInventory } = require('../cloudflare/inventory.cjs');
const record = require('../publish-record.cjs');
const siteVersion = require('../site-version.cjs');

const marker = 'config/site-publication.json';
const NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

const describe = () => ({
  id: 'cloudflare', name: 'Cloudflare', needs: ['cloudflare-account'], available: true,
  limits: { maxFileBytes: MAX_FILE_BYTES, maxFiles: FILE_LIMITS.free },
  link: 'web', setup: ['name', 'accountAddress'],
});

// Problem codes (README 5.4). `values` are for the wording; `technical` is redacted text.
function problem(code, error, values = {}, secrets = []) {
  const out = { code, values };
  if (error) out.technical = redact(error.technical || error.message || error, secrets).slice(0, 3000);
  return out;
}

// Re-throws any error with a publishing code, redacted text and its values (for publish-run).
// Which part of the publish a failure happened in, for Technical details and the log (README 5.4):
// large files to storage, website files, or putting the new version online; with the counts sent.
const STAGES = { storage: "Large files to Cloudflare's storage", site: 'Website files', online: 'Putting it online' };
function stageText(stage) {
  if (!stage?.stage || !STAGES[stage.stage]) return '';
  const counted = Number.isFinite(stage.sent) && Number.isFinite(stage.total) ? `, ${stage.sent} of ${stage.total} files sent` : '';
  return `${STAGES[stage.stage]}${counted}. `;
}

function wrap(error, secrets, { during, stage } = {}) {
  if (error?.name === 'AbortError' || error?.code === 'stopped') return error;
  let code = error?.publishCode || error?.code || 'unexpected';
  if (code === 'no-answer' && during === 'upload') code = 'upload-interrupted';
  if (!/^[a-z-]+$/.test(code)) code = 'unexpected';
  const out = new Error(redact(error?.message || String(error), secrets));
  out.publishCode = code;
  out.technical = redact(`${stageText(stage)}${error?.technical || error?.message || ''}`, secrets);
  if (error?.problemValues) out.problemValues = error.problemValues;
  // "{sent} of {total} were sent before the connection dropped": the files of the stage that was interrupted.
  if (code === 'upload-interrupted' && Number.isFinite(stage?.sent) && Number.isFinite(stage?.total)) out.problemValues = { ...(out.problemValues || {}), sent: stage.sent, total: stage.total };
  if (error?.serviceSays) out.problemValues = { ...(out.problemValues || {}), message: redact(error.serviceSays, secrets) };
  return out;
}

const blocked = (code, message, values) => Object.assign(new Error(message), { publishCode: code, problemValues: values });

function suggestedName(title) {
  const name = String(title || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63).replace(/-+$/, '');
  return name || 'tour';
}

// The first look at the live tour after a publish waits at most this long (README 3.5, K21 and
// K37). After it the publish ends with `not-showing`, and `checkLive(root)` looks again when the
// author presses Check again.
const FIRST_WAIT_MS = 20_000;

// The published configuration points scenes and object inspectors whose file went to storage at
// `./_big/<hash>/<name>` (README 3.2): sceneUrls in config/hosting.json, objectSog in
// config/tour.json. Other references (a background, audio, video) keep their paths; the Worker
// answers those too. Changes the objects given; says whether anything changed.
function pointAtStorage(project, hosting, big) {
  if (!big.length) return false;
  const byPath = new Map(big.map((b) => [b.path, b]));
  const local = (ref) => {
    if (typeof ref !== 'string' || !ref || /^[a-z][a-z0-9+.-]*:/i.test(ref)) return '';
    try {
      return decodeURIComponent(new URL(ref.split(/[?#]/)[0], 'https://spark-tour.local/').pathname.slice(1));
    } catch {
      return '';
    }
  };
  let changed = false;
  hosting.sceneUrls = { ...(hosting.sceneUrls || {}) };
  for (const scene of project.scenes || []) {
    const override = hosting.sceneUrls[scene.id];
    if (!override && hosting.assetBaseUrl && hosting.assetBaseUrl !== './') continue;
    const found = byPath.get(local(override || scene.source));
    if (found) {
      hosting.sceneUrls[scene.id] = storageModule.publicReference(found.key);
      changed = true;
    }
  }
  for (const page of project.pages || []) {
    const found = page.objectSog !== undefined && byPath.get(local(page.objectSog));
    if (found) {
      page.objectSog = storageModule.publicReference(found.key);
      changed = true;
    }
  }
  return changed;
}

// Issue #32: the first publish of a tour records what it is about to create (places.cloudflare.pending,
// publish-record.cjs) before its first remote create. The tour a publish under `name` continues:
// the recorded tour of that name, else a recorded first publish of that name that did not finish
// (on this account). Anything on Cloudflare marked for another siteId is another tour, and is
// replaced only with the author's named confirmation (`different-tour`), never taken over silently.
function pendingFor(place, name, accountId) {
  const pending = place?.pending;
  if (!pending?.siteId || pending.name !== name) return null;
  if (pending.accountId && accountId && pending.accountId !== accountId) return null;
  return pending;
}
function intendedSiteId(place, name, accountId) {
  if (place?.siteId && (!place.name || place.name === name)) return place.siteId;
  return pendingFor(place, name, accountId)?.siteId || '';
}
// The recorded intent to create this bucket for this tour, for storage.cjs (`intent: { at }`).
function bucketIntent(place, bucket, siteId, accountId) {
  const pending = place?.pending;
  if (!pending || pending.siteId !== siteId || pending.bucket !== bucket || !pending.bucketAt) return null;
  if (pending.accountId && accountId && pending.accountId !== accountId) return null;
  return { at: pending.bucketAt };
}

// The list of unfinished attempts: `add` joins it (once), and the attempt now being published or
// continued (same name and siteId) leaves it. At most ten, newest first.
function keepUnfinished(list, add, current) {
  const out = (Array.isArray(list) ? list : []).filter((u) => u?.name && !(u.name === current?.name && u.siteId === current?.siteId));
  if (add?.name && add.siteId && !(add.name === current?.name && add.siteId === current?.siteId) && !out.some((u) => u.name === add.name && u.siteId === add.siteId)) out.unshift(add);
  return out.slice(0, 10);
}

// The recorded tour is this Worker: same publishing ID and same name. After "Change the name…" (issue #51) the
// same tour has two Workers; only the recorded name's versions, storage and own addresses are the record's.
const sameSite = (place, config) => !!place?.siteId && place.siteId === config?.siteId && place.name === config.name;

const isStop = (error, signal) => !!(signal?.aborted || error?.code === 'stopped' || error?.name === 'AbortError');

/**
 * cloudflareMethod(options)
 *   options.cloudflare.connection    CF2's connection (connect.cjs createConnection): the method
 *                                    uses only its `status(opts)` (no network) and `use(fn, opts)`
 *   options.cloudflare.cache         staging parent folder (default <userData>/site-staging)
 *   options.cloudflare.dist          the viewer build
 *   options.cloudflare.plan          'free' (default) or 'paid': the Workers plan, for the file limit
 *   options.cloudflare.sleep(ms), now(), clock() (ms, for the verify wait), verifyTimeoutMs (capped at
 *                                    20 s), verifyEveryMs, apiSleep (API client retries), hasher, log
 *   options.userData
 */
function cloudflareMethod(options = {}) {
  const cf = options.cloudflare || {};
  const userData = options.userData || cf.userData;
  const cache = cf.cache || (userData && path.join(userData, 'site-staging'));
  const dist = cf.dist || options.dist;
  const sleep = cf.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const nowDate = cf.now || (() => new Date());
  const verifyTimeoutMs = Math.min(cf.verifyTimeoutMs ?? FIRST_WAIT_MS, FIRST_WAIT_MS);
  const verifyEveryMs = cf.verifyEveryMs ?? 5_000;
  const clock = cf.clock || Date.now;
  const plan = cf.plan === 'paid' ? 'paid' : 'free';
  const connection = cf.connection || null;
  // Files larger than this go to storage (CF6). Tests may lower it; Studio uses Cloudflare's limit.
  const bigBytes = cf.bigFileBytes ?? MAX_FILE_BYTES;
  const isBig = (f) => f.size > bigBytes && !f.path.startsWith('config/') && f.path !== 'index.html' && f.path !== marker;

  /**
   * One call with the stored connection. `fn({ c, client, host })` runs inside connection.use():
   * `c` is { accountId, accountName } (no secret). Resolves fn's value, or { signedOut: state }
   * when there is no usable token (none stored, expired, refused: the connection's `connect`
   * state, or `wrong-account`). Errors leave redacted by the connection; a stop passes unchanged.
   */
  async function attempt(fn, { verifyOrigins = [], signal, onWait } = {}) {
    if (!connection) return { signedOut: { state: 'connect', reason: 'no-token' } };
    let stop;
    const clientOptions = { verifyOrigins };
    // Told before each wait Cloudflare asks for (K19); the API and storage clients both call it.
    if (onWait) clientOptions.onWait = onWait;
    if (cf.apiSleep) clientOptions.sleep = cf.apiSleep;
    const outcome = await connection.use(async (client, who) => {
      const c = { accountId: who.accountId, accountName: who.accountName || '' };
      const host = createWorkersHost({ client, accountId: c.accountId, plan, log: (line) => cf.log?.(redact(line)), ...(cf.apiSleep ? { sleep: cf.apiSleep } : {}), now: clock });
      // Storage (CF6) reaches R2 only through the S3 client the connection makes for this call.
      const storage = storageModule.createStorage({
        client, s3: who.s3 || (() => { throw blocked('storage-keys-refused', 'Studio has no storage keys for this token. Connect to Cloudflare again.'); }),
        accountId: c.accountId, now: clock, log: (line) => cf.log?.(redact(line)), partBytes: cf.partBytes, ...(cf.apiSleep ? { sleep: cf.apiSleep } : {}), ...(cf.storageReadyMs !== undefined ? { readyWaitMs: cf.storageReadyMs } : {}),
        stateFile: cache ? path.join(cache, 'r2-uploads.json') : undefined,
      });
      try {
        return { value: await fn({ c, client, host, storage }) };
      } catch (error) {
        // A stop is not redacted (nothing in it came from Cloudflare) and keeps its identity.
        if (isStop(error, signal)) {
          stop = error;
          return { stopped: true };
        }
        throw error;
      }
    }, { signal, client: clientOptions });
    if (stop) throw stop;
    if (outcome.state !== 'connected') return { signedOut: outcome };
    return { value: outcome.value.value };
  }
  const signInNeeded = (state) => blocked('sign-in-needed', 'Connect to Cloudflare to publish.', state?.reason ? { reason: state.reason } : {});
  async function withConnection(fn, verifyOrigins, { signal, onWait } = {}) {
    let out;
    try {
      out = await attempt(fn, { verifyOrigins, signal, onWait });
    } catch (error) {
      throw wrap(error, []);
    }
    if (out.signedOut) throw signInNeeded(out.signedOut);
    return out.value;
  }

  // Local only: no request. Whether this computer holds a connection, and whether it published this tour.
  async function localStatus({ place }) {
    let local = null;
    try {
      local = connection ? await connection.status({ expectedAccountId: place?.accountId || undefined }) : null;
    } catch {}
    let publishedHere = false;
    if (place?.siteId && userData) publishedHere = await createHashCache({ userData, siteId: place.siteId, hasher: { close: async () => {} } }).exists();
    // The account's name comes from this computer's connection, never from the project's record.
    return { connected: local?.state === 'connected', publishedHere, ...(local?.state === 'connected' && local.account?.name ? { accountName: local.account.name } : {}) };
  }

  // K15 and K16: what the name holds; whether the account needs its address name first.
  async function checkSetup({ setup = {}, place } = {}) {
    return withConnection(async ({ c, host }) => {
      const name = String(setup.name || place?.name || '').trim().toLowerCase();
      const subdomain = await host.accountAddress();
      const out = { name, account: c.accountName || '', needsAccountAddress: !subdomain, address: subdomain && NAME.test(name) ? host.addressOf(name, subdomain) : '' };
      if (!NAME.test(name)) return { ...out, state: 'not-allowed' };
      const found = await host.inspect(name, intendedSiteId(place, name, c.accountId) || place?.siteId);
      const state = { free: 'free', 'this-tour': 'holds-this-tour', 'other-tour': 'holds-something-else', 'holds-something-else': 'holds-something-else', 'not-allowed': 'not-allowed' }[found.state];
      return { ...out, state, studioTour: found.state === 'other-tour' };
    });
  }

  // For publish-status, online only: the live version, or that the token is gone.
  async function status({ place }) {
    let out;
    try {
      out = await attempt(async ({ c, host }) => {
        if (!place?.name || !place.siteId) return { signedIn: true, account: c.accountName };
        if (place.accountId && place.accountId !== c.accountId) return { signedIn: false, otherAccount: true };
        const found = await host.status(place.name, place.siteId);
        // Gone, or the name now holds another tour or site (R12): this project no longer has a tour there.
        if (!found.ours) return { signedIn: true, account: c.accountName, gone: true, ...(found.availability && found.availability !== 'free' ? { taken: true } : {}) };
        // CF12: the own addresses Cloudflare lists for this Worker, not only the one this project recorded
        // (README 4.1, 5.3), so another computer shows them too. Not readable: left out, the record stands.
        const listed = await host.ownAddresses.list(place.name).then((l) => l.map((d) => d.hostname), () => null);
        return { signedIn: true, account: c.accountName, versionId: found.liveVersionId, ...(listed ? { ownAddresses: listed } : {}) };
      });
    } catch (error) {
      if (error?.code === 'sign-in-needed') return { signedIn: false };
      throw wrap(error, []);
    }
    if (out.signedOut) return { signedIn: false };
    const value = out.value;
    // K25: whether the own address shown as the link serves this tour yet (its version file, no credential).
    if (Array.isArray(value.ownAddresses) && value.ownAddresses.length) {
      const shown = preferredOwn(place, value.ownAddresses);
      const ready = await attempt(({ client }) => own.serves(client, shown, place.siteId), { verifyOrigins: [own.addressOf(shown)] }).then((r) => (r.signedOut ? undefined : r.value), () => undefined);
      value.ownAddresses = value.ownAddresses.map((hostname) => ({ hostname, ...(hostname === shown && ready !== undefined ? { ready } : {}) }));
    }
    return value;
  }

  // ---- Own address (CF12; README 5.3, K25 to K28, K57 to K60) ----
  // The own address shown as the tour's link: the one this project recorded, when Cloudflare still lists it; else the first listed.
  function preferredOwn(place, hostnames) {
    const recorded = own.hostnameOf(place?.ownAddress || '');
    return recorded && hostnames.includes(recorded) ? recorded : hostnames[0];
  }
  const ownStates = { 'own-address-not-valid': 'not-valid', 'own-address-in-use': 'in-use', 'own-address-not-in-account': 'not-in-account', 'own-address-not-allowed': 'not-allowed' };
  async function publishedPlace(root) {
    const saved = await record.readRecord(root);
    const place = saved.places.cloudflare;
    if (!place?.name || !place.siteId) throw blocked('place-gone', 'This project is not published to Cloudflare.');
    return { saved, place };
  }
  // The refusals as the dialog's states; a token that no longer works as sign-in-needed; anything else is thrown.
  function ownOutcome(error, hostname) {
    if (ownStates[error?.publishCode]) {
      // K12 names what the token lacks: Workers Routes, which tokens made by Studio 1.27.0 do not have.
      const lacks = error.publishCode === 'own-address-not-allowed' ? PERMISSIONS.filter((p) => p.id === 'workers_routes').map(({ label, role, allows }) => ({ label, role, allows })) : undefined;
      return { state: ownStates[error.publishCode], hostname, domain: own.domainOf(hostname), ...(lacks ? { lacks } : {}), ...(error.technical ? { technical: redact(error.technical) } : {}) };
    }
    if (error?.publishCode === 'sign-in-needed') return { state: 'sign-in-needed' };
    // Any other answer (no answer, a refusal Studio does not recognise, the Worker's marks gone): said as such,
    // with what Cloudflare said in Technical details. Nothing was attached or removed by Studio after it.
    if (error?.publishCode && error.publishCode !== 'stopped') return { state: error.publishCode === 'no-answer' ? 'no-answer' : 'unexpected', ...(error.technical ? { technical: redact(error.technical) } : {}) };
    throw error;
  }

  /**
   * setOwnAddress({ root, address, replace }) -> { state: 'attached', hostname, address, ready, notRemoved? } | refusal
   * Attaches the hostname the author typed to this tour's Worker. With `replace` (the own address the author is
   * changing from), that one is detached only after Cloudflare accepted the new one; if that second step fails the
   * new address stands and `notRemoved` names the old one (K58). The tour keeps working at its workers.dev address
   * throughout. Refusals: not-valid, in-use (K27), not-in-account (K26), not-allowed (the token lacks Workers Routes,
   * K12), sign-in-needed.
   */
  async function setOwnAddress({ root, address, replace } = {}) {
    const { saved, place } = await publishedPlace(root);
    const hostname = own.hostnameOf(address);
    if (!hostname) return { state: 'not-valid' };
    const old = own.hostnameOf(replace || '');
    let out;
    try {
      out = await withConnection(async ({ client, host }) => {
        const attached = await host.ownAddresses.attach(place.name, place.siteId, hostname);
        let notRemoved = '';
        if (old && old !== hostname) {
          try {
            await host.ownAddresses.detach(place.name, place.siteId, old);
          } catch (error) {
            if (error?.code === 'sign-in-needed') throw error;
            cf.log?.(redact(`the earlier own address was not removed: ${error?.technical || error?.message || error}`));
            notRemoved = old;
          }
        }
        const ready = await own.serves(client, hostname, place.siteId);
        return { hostname, address: attached.address, ready, ...(notRemoved ? { notRemoved } : {}) };
      }, [own.addressOf(hostname)]);
    } catch (error) {
      return ownOutcome(error, hostname);
    }
    await record.writePlace(root, 'cloudflare', { ...place, ownAddress: out.address }, { current: saved.current === 'cloudflare' || !saved.current });
    return { state: 'attached', ...out };
  }

  // ---- A new name (issue #51; README 16.6) ----
  // The noted new-name attempt of this tour that has not finished (K69), or null: same publishing ID, another name.
  const unfinishedNewName = (place) => (place?.pending?.name && place.pending.name !== place.name && place.siteId && place.pending.siteId === place.siteId ? place.pending : null);

  /**
   * checkNewName(root): Check again while a new name is noted and not finished. Looks at the attempt's address; when it
   * shows the version that was sent, the record switches to the new site (as finish() would), the old site is noted
   * and own addresses move. Otherwise nothing changes. null when no such attempt is noted.
   */
  async function checkNewName(root) {
    const { saved, place } = await publishedPlace(root).catch(() => ({}));
    const pending = unfinishedNewName(place);
    if (!pending) return null;
    const staged = pending.staged;
    const address = staged?.address || newAddressOf(place.address, pending.name);
    if (!staged) return { state: 'problem', problems: [problem('not-showing', null, { address, date: '' })] };
    let look;
    try {
      look = await lookAtLive({ address: staged.address, siteId: place.siteId, revision: staged.last.revision, files: [], wait: verifyTimeoutMs });
    } catch (error) {
      if (error.publishCode === 'sign-in-needed') return { state: 'sign-in-needed', problems: [problem('sign-in-needed', null, error.problemValues || {})] };
      if (error.publishCode === 'not-showing') return { state: 'problem', problems: [problem('not-showing', null, { address, date: '' })] };
      throw error;
    }
    if (!look.shows) return { state: 'problem', problems: [problem('not-showing', null, { address, date: '' })] };
    const { pending: _done, liveAt: _putBackAt, ...rest } = place;
    const next = {
      ...rest, name: pending.name, address: staged.address, ownAddress: '', usesStorage: staged.usesStorage, storage: staged.storage,
      live: staged.last.versionId, versionIds: [staged.last.versionId], last: { ...staged.last, status: 'published' },
      previous: { name: place.name, address: place.address, siteId: place.siteId, accountId: place.accountId || '', ownAddresses: [], recorded: own.hostnameOf(place.ownAddress || '') },
    };
    await record.writePlace(root, 'cloudflare', next, { current: saved.current === 'cloudflare' || !saved.current, publishedFrom: root });
    const fields = await moveOwnAddresses(root);
    return { state: 'in-sync', links: [{ kind: 'web', address: fields.ownAddress || staged.address, button: 'copy-link' }] };
  }
  // https://old.account.workers.dev/ -> https://new.account.workers.dev/ (only to name the attempt's address).
  function newAddressOf(address, name) {
    try {
      const url = new URL(address);
      const [, ...rest] = url.hostname.split('.');
      return `https://${name}.${rest.join('.')}/`;
    } catch {
      return '';
    }
  }
  // Moves every own address Cloudflare lists for the old site (place.previous) to the new one, attach first. Writes
  // the record: the moved address the old record showed (or the first moved) becomes the link; what could not be
  // moved stays listed in previous.ownAddresses. Never throws: resolves the fields it wrote.
  async function moveOwnAddresses(root) {
    const { saved, place } = await publishedPlace(root);
    const prev = place.previous;
    if (!prev?.name) return {};
    const moved = [];
    let left = [];
    try {
      await withConnection(async ({ host }) => {
        const listed = (await host.ownAddresses.list(prev.name)).map((d) => d.hostname);
        const wanted = [...new Set([...listed, ...(prev.ownAddresses || [])])];
        for (const hostname of wanted) {
          try {
            await host.ownAddresses.move(prev.name, place.name, place.siteId, hostname);
            moved.push(hostname);
          } catch (error) {
            if (error?.code === 'sign-in-needed') throw error;
            cf.log?.(redact(`own address not moved to the new name: ${error?.technical || error?.message || error}`));
            left.push(hostname);
          }
        }
      });
    } catch (error) {
      cf.log?.(redact(`own addresses not moved to the new name: ${error?.technical || error?.message || error}`));
      const known = [...(prev.ownAddresses || []), ...(prev.recorded ? [prev.recorded] : [])];
      left = [...new Set([...left, ...known])].filter((h) => !moved.includes(h));
    }
    const shown = moved.includes(prev.recorded) ? prev.recorded : moved[0] || own.hostnameOf(place.ownAddress || '');
    const fields = { ownAddress: shown ? own.addressOf(shown) : '', previous: { ...prev, ownAddresses: left } };
    await record.writePlace(root, 'cloudflare', { ...place, ...fields }, { current: saved.current === 'cloudflare' || !saved.current });
    return fields;
  }

  /**
   * oldSite({ root, how }) after a new name (K65 to K68):
   *   how 'move'    moves the own addresses still on the old site
   *   how 'keep'    the old site stays online; Studio forgets it here once its own addresses have moved
   *   how 'remove'  moves the own addresses first, then deletes the old site completely as Delete completely does,
   *                 only if it still carries this tour's marks (proved right before the delete). Its bucket is
   *                 removed only when its marker names the old site; the new site's storage is never touched.
   * -> { state: 'removed' | 'kept' | 'moved' | 'addresses-left' | 'refused' | 'not-removed' | 'sign-in-needed', previous? }
   */
  async function oldSite({ root, how } = {}) {
    if (!['move', 'keep', 'remove'].includes(how)) throw blocked('unexpected', 'Choose what to do with the old site.');
    const { place } = await publishedPlace(root);
    if (!place.previous?.name) return { state: how === 'remove' ? 'removed' : 'kept' };
    if (place.previous.ownAddresses?.length || how !== 'keep') await moveOwnAddresses(root);
    const after = (await publishedPlace(root));
    const prev = after.place.previous;
    if (prev?.ownAddresses?.length) return { state: 'addresses-left', previous: prev };
    if (how === 'move') return { state: 'moved', previous: prev };
    const forget = async () => {
      const { saved, place: now } = await publishedPlace(root);
      const { previous: _gone, ...rest } = now;
      await record.writePlace(root, 'cloudflare', rest, { current: saved.current === 'cloudflare' || !saved.current });
    };
    if (how === 'keep') { await forget(); return { state: 'kept' }; }
    if (!connection) return { state: 'sign-in-needed' };
    let result;
    try {
      result = await createInventory({ connection, createHost: cf.createHost }).act(prev.name, 'delete', { confirmName: prev.name, siteId: prev.siteId });
    } catch (error) {
      cf.log?.(redact(`old site not removed: ${error?.technical || error?.message || error}`));
      return { state: 'not-removed', previous: prev };
    }
    if (result?.state === 'connect') return { state: 'sign-in-needed' };
    if (result?.done) { await forget(); return { state: 'removed', name: prev.name }; }
    if (result?.reason === 'not-studio') { await forget(); return { state: 'refused', address: prev.address }; }
    return { state: 'not-removed', previous: prev };
  }

  /** removeOwnAddress({ root, address }) -> { state: 'removed', hostname, address } | { state: 'sign-in-needed' } (K57). */
  async function removeOwnAddress({ root, address } = {}) {
    const { saved, place } = await publishedPlace(root);
    const hostname = own.hostnameOf(address);
    if (!hostname) return { state: 'not-valid' };
    try {
      await withConnection(({ host }) => host.ownAddresses.detach(place.name, place.siteId, hostname));
    } catch (error) {
      return ownOutcome(error, hostname);
    }
    const recorded = own.hostnameOf(place.ownAddress || '');
    if (recorded === hostname) await record.writePlace(root, 'cloudflare', { ...place, ownAddress: '' }, { current: saved.current === 'cloudflare' || !saved.current });
    return { state: 'removed', hostname, address: place.address };
  }

  // Everything that would stop the publish, all at once, before anything is sent (README 3.8).
  // Builds the listing here so that file counts and sizes are known; it is handed to build().
  async function preflight(tour, { setup = {}, place, confirm = [], signal, progress } = {}) {
    let out;
    try {
      out = await attempt((conn) => preflightWith(conn, tour, { setup, place, confirm, signal, progress }), { signal });
    } catch (error) {
      if (signal?.aborted) throw signal.reason || error;
      const wrapped = wrap(error, []);
      return { problems: [problem(wrapped.publishCode, wrapped, wrapped.problemValues || {})], config: null };
    }
    if (out.signedOut) return { problems: [problem('sign-in-needed', null, out.signedOut.reason ? { reason: out.signedOut.reason } : {})], config: null };
    return out.value;
  }
  async function preflightWith(conn, tour, { setup, place, confirm, signal, progress }) {
    const problems = [];
    let listing;
    try {
      const { collectTourFiles } = require('../tour-files.cjs');
      const { fileCounter } = require('../tour-files.cjs');
      const assets = await collectTourFiles({ projectRoot: tour.root, ...tour, resolveHosting: true, signal, onFile: fileCounter(tour.root, progress, 'Checking the tour.') }).catch((error) => {
        signal?.throwIfAborted();
        problems.push(problem('files-missing', error, {}));
        return null;
      });
      if (assets?.missing.length) problems.push(problem('files-missing', null, { count: assets.missing.length, files: assets.missing.slice(0, 50) }));
      const name = String(setup.name || place?.name || suggestedName(tour.project?.title)).trim().toLowerCase();
      // The recorded tour keeps its publishing ID; a different name is a new tour at a new link. A
      // first publish of this name that did not finish continues with the ID it recorded.
      // Issue #51, "Change the name…" (confirm `new-name`): the same tour, published as a new site under the new
      // name, keeps its publishing ID, so the new Worker carries this tour's marks.
      const renaming = confirm.includes('new-name') && !!place?.siteId && !!place.last?.versionId && !!place.name && place.name !== name;
      const recorded = intendedSiteId(place, name, conn.c.accountId) || (renaming ? place.siteId : '');
      const siteId = recorded || crypto.randomUUID();
      if (place?.accountId && place.accountId !== conn.c.accountId) problems.push(problem('place-gone', null, { name }));
      const subdomain = await conn.host.accountAddress();
      if (!subdomain && !NAME.test(setup.accountAddress || '')) problems.push(problem('account-address-needed', null));
      if (!problems.some((p) => p.code === 'files-missing')) {
        listing = await buildListing({ tour, cache, dist, signal });
        for (const f of listing.flagged) problems.push(problem('looks-private', null, { file: f.path }));
      }
      // CF6: files over the website-file limit go to storage. What would be stored is reported in
      // the result (`storage`), whether or not the publish can go ahead, so the panel can show it.
      const big = listing ? listing.files.filter(isBig) : [];
      const storage = { count: big.length, bytes: big.reduce((t, f) => t + f.size, 0), files: big.map((f) => ({ path: f.path, bytes: f.size })) };
      const bucket = place?.storage && place.siteId === siteId && place.name === name ? place.storage : NAME.test(name) ? storageModule.bucketName(name) : '';
      let storageState = null;
      if (big.length && bucket) {
        try {
          // A first publish that stopped after making the bucket continues through the siteId it
          // recorded before the create (above). A bucket marked for any other siteId is another
          // tour's: storage asks for the named confirmation.
          const checked = await conn.storage.preflight(bucket, { siteId, name, confirm, intent: bucketIntent(place, bucket, siteId, conn.c.accountId) });
          storageState = checked.state;
          for (const p of checked.problems) {
            if (p.code === 'storage-off') problems.push(problem('storage-off', null, { n: storage.count, count: storage.count, bytes: storage.bytes, files: storage.files, link: dashboardLink('r2') }));
            else problems.push(problem(p.code, null, { ...p.values, name }));
          }
        } catch (error) {
          if (error?.code === 'no-permission') problems.push(problem('no-permission', error, { allows: 'use storage' }));
          else if (error?.code === 'storage-keys-refused') problems.push(problem('storage-keys-refused', error, {}));
          else throw error;
        }
      } else if (bucket && place?.storage === bucket && place.siteId === siteId) {
        // The tour had large files before: its storage record keeps track of this version too.
        storageState = await conn.storage.inspect(bucket, { siteId, name }).then((f) => f.state, () => null);
      }
      const files = listing ? listing.files.filter((f) => !isBig(f)).concat([{ path: marker, size: 0 }]) : [];
      const found = await conn.host.preflight({ files: files.filter((f, i, all) => all.findIndex((g) => g.path === f.path) === i), name, siteId, firstPublish: !sameSite(place, { siteId, name }) || !place?.last?.versionId, confirm });
      for (const p of found.problems) if (!problems.some((q) => q.code === p.code)) problems.push({ code: p.code, values: p.values });
      // The tour was deleted in Cloudflare (K36): publishing again makes it anew only when the author says so.
      if (found.availability === 'free' && place?.last?.versionId && place.name === name && !confirm.includes('publish-as-new')) problems.push(problem('place-gone', null, { name }));
      if (problems.length) {
        await listing?.discard();
        return { problems, config: null, storage };
      }
      const storageConfig = big.length || storageState === 'ours' ? { bucket, state: storageState } : null;
      return { problems, storage, config: { name, siteId, ...(renaming ? { renamedFrom: place.name } : {}), subdomain, accountId: conn.c.accountId, accountName: conn.c.accountName || '', availability: found.availability, listing, ...(assets ? { assets } : {}), storage: storageConfig } };
    } catch (error) {
      await listing?.discard().catch(() => {});
      throw error;
    }
  }

  const discardConfig = (config) => config?.listing?.discard();

  // The hashes (reading only files that changed, CF4), scene paths that never change (CF11), the
  // headers text, and the version file.
  async function build(tour, { config, place, signal, progress = () => {} }) {
    signal?.throwIfAborted();
    const { listing } = config;
    const { fingerprint } = require('../tour-files.cjs');
    // The tour's files as preflight read them, not a second read.
    const print = await fingerprint({ projectRoot: tour.root, project: tour.project, hosting: tour.hosting, sources: tour.sources || {}, signal, ...(config.assets ? { inventory: config.assets } : {}) });
    progress('Checking which files changed…');
    const hashes = createHashCache({ userData, siteId: config.siteId, hasher: cf.hasher });
    let entries = listing.files.filter((f) => f.path !== marker).map((f) => ({ path: f.path, source: f.source, contentType: f.contentType, generated: f.generated }));
    // Reading every file the first time (3.4 GB took about 20 s): "{checked} of {toCheck} files" as it goes.
    let hashedCount = 0, told = 0;
    await hashes.hashAll(entries, { signal, onFile: () => { hashedCount += 1; const now = Date.now(); if (now - told >= 250 || hashedCount === entries.length) { told = now; progress({ text: 'Checking which files changed…', checked: hashedCount, toCheck: entries.length }); } } });
    const flagged = entries.filter((e) => e.flag);
    if (flagged.length) throw blocked('looks-private', `A possible credential was found in ${flagged[0].path}. Nothing was sent.`, { file: flagged[0].path });
    // CF6: files over the limit leave the website files for storage, under keys named by their content.
    const mtimes = new Map(listing.files.map((f) => [f.path, f.mtimeMs]));
    const big = entries.filter(isBig).map((e) => ({ path: e.path, key: storageModule.objectKey(e.hash, e.path), source: e.source, size: e.size, mtimeMs: mtimes.get(e.path), contentType: e.contentType }));
    if (big.length && !config.storage?.bucket) throw blocked('unexpected', 'Storage was not checked before publishing.');
    entries = entries.filter((e) => !isBig(e));
    // CF11: scene and collision folders under paths that change only with their content.
    const read = async (name) => JSON.parse(await fs.readFile(entries.find((e) => e.path === name).source, 'utf8'));
    const exported = await read('config/tour.json');
    const exportedHosting = await read('config/hosting.json');
    const { allReferences } = await import('../../shared/project.mjs');
    const rewritten = pointAtStorage(exported, exportedHosting, big);
    const meta = await hashes.getMeta();
    const limit = (cf.fileLimit ?? FILE_LIMITS[plan] ?? FILE_LIMITS.free) - 1; // the version file
    const stable = stablePaths({ entries, project: exported, hosting: exportedHosting, references: allReferences(exported, exportedHosting), previous: meta.scenePaths, fileLimit: limit });
    entries = stable.entries;
    if (stable.changed || rewritten) {
      for (const [name, value] of [['config/tour.json', stable.project], ['config/hosting.json', stable.hosting]]) {
        const bytes = Buffer.from(JSON.stringify(value, null, 2));
        const file = await listing.add(name, bytes);
        Object.assign(entries.find((e) => e.path === name), { source: file, size: bytes.length, hash: assetHash(bytes, 'json') });
      }
    }
    hashes.setMeta({ ...meta, scenePaths: stable.current });
    const files = [...new Set([...entries.filter((e) => !e.carried).map((e) => e.path), marker])].sort();
    const fresh = { format: 'spark-tour-site', version: 1, files, source: { fingerprint: print.fingerprint } };
    const previous = await previousVersionFile(config, place);
    const identity = siteVersion.versionFields({ previous, fresh, siteId: config.siteId, title: tour.project?.title, fingerprint: print.fingerprint, now: nowDate });
    const publication = { ...fresh, siteId: identity.siteId, revision: identity.revision, publishedAt: identity.publishedAt, title: identity.title };
    const bytes = Buffer.from(JSON.stringify(publication, null, 2));
    const file = await listing.add(marker, bytes);
    entries.push({ path: marker, source: file, size: bytes.length, hash: assetHash(bytes, 'json'), contentType: 'application/json', generated: true });
    const worker = big.length ? {
      module: { name: storageModule.MODULE_NAME, source: storageModule.workerModule(Object.fromEntries(big.map((b) => [b.path, b.key]))) },
      bindings: [{ type: 'r2_bucket', name: storageModule.BINDING, bucket_name: config.storage.bucket }],
    } : null;
    return { listing, config, publication, files: entries, big, worker, headers: headersText(stable.headers), hashes, fingerprint: print.fingerprint };
  }


  // The version file the live tour shows now, so that a publish with no change keeps its revision.
  async function previousVersionFile(config, place) {
    if (!config.subdomain || config.availability !== 'this-tour') return null;
    const address = `https://${config.name}.${config.subdomain}.workers.dev/`;
    void place;
    try {
      const out = await attempt(async ({ client }) => {
        const answer = await client.fetchAddress(address + marker, { maxBytes: 16 * 1024 * 1024 });
        if (answer.status !== 200) return null;
        const value = JSON.parse(answer.body.toString('utf8'));
        return value?.siteId === config.siteId ? value : null;
      }, { verifyOrigins: [address] });
      return out.signedOut ? null : out.value;
    } catch {
      return null;
    }
  }

  // Records in the project's publishing record what this publish is about to create (issue #32),
  // keeping everything else there. Written before the first remote create of a tour, and before a
  // bucket is created; a finished publish removes it (finish()).
  async function recordIntent(root, config, extra = {}) {
    if (!root) throw blocked('unexpected', 'Studio could not note what it is about to create. Nothing was sent.');
    const saved = await record.readRecord(root);
    const old = saved.places.cloudflare || {};
    const same = old.pending?.siteId === config.siteId && old.pending?.name === config.name;
    const kept = same ? old.pending : {};
    const pending = { ...kept, siteId: config.siteId, name: config.name, accountId: config.accountId, at: kept.at || new Date(clock()).toISOString(), ...extra };
    // An unfinished attempt under another name is not forgotten: what it may have left in Cloudflare is
    // offered for removal later (leftovers), and only this local note can tell that Studio made it.
    const unfinished = keepUnfinished(old.unfinished, same ? null : old.pending, config);
    await record.writePlace(root, 'cloudflare', { ...old, pending, ...(unfinished.length ? { unfinished } : { unfinished: undefined }) }, { current: false });
    return pending;
  }

  async function upload(site, { setup = {}, place, confirm = [], signal, progress = () => {}, onFinal = () => {}, tour } = {}) {
    const { config } = site;
    const big = site.big || [];
    const bucket = config.storage?.bucket;
    const who = { siteId: config.siteId, name: config.name };
    const root = tour?.root;
    // Progress is structured (README 5.2 step 6, K4 and K19): { text, stage: 'storage' | 'site', sent, total },
    // and the same with waitSeconds while Cloudflare asks Studio to wait. The text is for logs only.
    // The counts shown never go back within a stage (a batch tried again, a new upload session); `accepted` is
    // what Cloudflare confirmed, for "{sent} of {total} were sent" when a publish stops or fails.
    let stage = null;
    const tell = (update) => {
      if (stage && update.stage === stage.stage && Number.isFinite(stage.sent) && Number.isFinite(update.sent) && update.total === stage.total) {
        update = { ...update, sent: Math.max(update.sent, stage.sent), ...(Number.isFinite(update.sentBytes) && Number.isFinite(stage.sentBytes) ? { sentBytes: Math.max(update.sentBytes, stage.sentBytes) } : {}) };
      }
      stage = update;
      progress(update);
    };
    const confirmed = (s) => (s && Number.isFinite(s.accepted) ? { ...s, sent: s.accepted } : s);
    // waitReason: 'rate' when Cloudflare asked Studio to slow down (429, K19); 'retry' when a request got no
    // answer, a dropped connection or a server error and is tried again (not Cloudflare asking to slow down).
    const onWait = ({ seconds, reason, paced }) => { if (stage && Number.isFinite(seconds)) progress({ ...stage, waitSeconds: seconds, ...(paced ? { paced: true } : {}), waitReason: reason === 'rate-limited' ? 'rate' : 'retry', ...(reason && reason !== 'rate-limited' ? { waitWhy: reason } : {}) }); };
    return withConnection(async ({ host, storage }) => {
      let { subdomain } = config;
      if (!subdomain) subdomain = await host.setAccountAddress(setup.accountAddress);
      const last = sameSite(place, config) ? place.last : undefined;
      // Before the first remote create of this tour: its siteId goes into the record, so a publish
      // stopped after the Worker or the bucket was made resumes as this same tour.
      if (!last?.versionId && pendingFor(place, config.name, config.accountId)?.siteId !== config.siteId) await recordIntent(root, config);
      let result;
      try {
        // Large files first (K4: "Sending large files to Cloudflare's storage"); the tour online
        // does not change until the version that names them is deployed.
        if (big.length) {
          // No count yet: storage first looks at what it already has, and the first count (files to send now,
          // their size, and those already stored apart) comes from storage.upload. A count of every large file
          // here put "0 of 3 (0 MB)" in the log while the panel said "0 of 2 · 1 already stored".
          tell({ text: "Sending large files to Cloudflare's storage.", stage: 'storage' });
          await storage.ensure(bucket, {
            ...who, confirm, signal,
            intent: bucketIntent(place, bucket, config.siteId, config.accountId),
            // The intent to make the bucket is on this computer before the bucket is made (README 2.10).
            beforeCreate: async () => ({ at: (await recordIntent(root, config, { bucket, bucketAt: new Date(clock()).toISOString() })).bucketAt }),
            createRefused: () => recordIntent(root, config, { bucket: undefined, bucketAt: undefined }),
            onWait: (seconds) => progress({ ...stage, waitSeconds: seconds, waitReason: 'storage' }),
          });
          await storage.upload(bucket, { ...who, files: big, signal, progress: (p) => tell({ text: "Sending large files to Cloudflare's storage.", stage: 'storage', sent: p.sentFiles, total: p.totalFiles, sentBytes: p.sentBytes, totalBytes: p.totalBytes, present: p.presentFiles, presentBytes: p.presentBytes }) });
        }
        tell({ text: 'Sending to Cloudflare.', stage: 'site' });
        result = await host.upload(
          { files: site.files, headers: site.headers, revision: site.publication.revision, source: site.fingerprint, worker: site.worker },
          { name: config.name, siteId: config.siteId, confirm, last },
          (p) => tell({ text: 'Sending to Cloudflare.', stage: 'site', sent: p.sentFiles, total: p.totalFiles, sentBytes: p.sentBytes, totalBytes: p.totalBytes, files: site.files.length, ...(Number.isFinite(p.acceptedFiles) ? { accepted: p.acceptedFiles, acceptedBytes: p.acceptedBytes } : {}) }),
          signal,
        );
      } catch (error) {
        // A stop, and a refused token (the connection checks it and signs out), pass unchanged.
        // Stopped: what was sent of the stage under way, for "{sent} of {total} were sent" (R8).
        const done = confirmed(stage);
        if (signal?.aborted && done && Number.isFinite(done.sent) && Number.isFinite(done.total) && error && typeof error === 'object') error.problemValues = { sent: done.sent, total: done.total };
        if (signal?.aborted || error?.code === 'sign-in-needed') throw error;
        throw wrap(error, [], { during: 'upload', stage: done });
      }
      onFinal();
      let onlineAt = '';
      try {
        const deployed = await host.deploy(result, { name: config.name, siteId: config.siteId });
        // When this version went online: Cloudflare's time for the deployment, else the moment it was done
        // here. Never the start of the run (a large tour takes many minutes to send).
        if (!result.unchanged) onlineAt = deployed?.onlineAt || new Date(clock()).toISOString();
      } catch (error) {
        if (signal?.aborted || error?.code === 'sign-in-needed') throw error;
        throw wrap(error, [], { during: 'online', stage: { stage: 'online' } });
      }
      await site.hashes.save();
      if (bucket && !result.unchanged) await afterPublish({ host, storage, bucket, who, versionId: result.versionId, keys: big.map((b) => b.key), known: sameSite(place, config) ? knownIds(place) : [] });
      return { status: 'uploaded', ...result, ...(onlineAt ? { onlineAt } : {}), subdomain, address: host.addressOf(config.name, subdomain) };
    }, [], { signal, onWait });
  }

  // After a version is live: storage records which objects it uses, then removes what no kept version
  // has used for seven days (README 3.6). The tour is already online, so a failure here is logged and
  // the publish stands: every object was marked as in use before it was sent, and a version the
  // record does not know stops any later clean-up.
  const bindsBucket = (host, who, bucket) => async (id) => (await host.bucketsOf(who.name, who.siteId, id)).includes(bucket);
  async function afterPublish({ host, storage, bucket, who, versionId, keys, known = [] }) {
    try {
      await storage.recordVersion(bucket, { ...who, versionId, keys });
      const offered = (await host.versions(who.name, who.siteId, { known: [versionId, ...known] })).versions.slice(0, storageModule.KEEP_VERSIONS).map((v) => v.id);
      const done = await storage.cleanup(bucket, { ...who, offered, bindsBucket: bindsBucket(host, who, bucket) });
      if (done.deleted.length) cf.log?.(`removed ${done.deleted.length} unused large files from storage`);
    } catch (error) {
      cf.log?.(redact(`storage record or clean-up did not finish: ${error?.technical || error?.message || error}`));
    }
  }

  // README 3.5, from the tour's own address with no credentials: the version file shows this
  // revision (Cloudflare can take a moment to switch everywhere: pending, not failed), a path that
  // does not exist is 404, one published file and one .mjs answer with their types.
  // `wait` is how long to keep looking for the version file: at most 20 s (FIRST_WAIT_MS).
  async function lookAtLive({ address, siteId, revision, files, wait }) {
    return withConnection(async ({ client }) => {
      const transport = async (url, { signal, headers }) => {
        const answer = await client.fetchAddress(url, { signal, headers });
        return { status: answer.status, headers: answer.headers, body: Readable.from([answer.body]) };
      };
      const started = clock();
      let read;
      for (;;) {
        read = await siteVersion.readSiteVersion(address, { siteId, revision }, { cloudflareAddress: address, transport });
        if (read.shows || clock() - started >= wait) break;
        await sleep(Math.min(verifyEveryMs, Math.max(0, wait - (clock() - started))));
      }
      const checks = { version: read.reason };
      // Until the version file shows this revision, Cloudflare may still be switching the address over (the owner
      // saw its error 1042 for a moment during the first publish): pending, never a failure (R10).
      if (!read.shows) return { shows: false, checks };
      const status = async (url, options) => { try { return await client.fetchAddress(url, options); } catch { return { status: 0, headers: {} }; } };
      const sample = files.find((f) => !f.carried && !f.path.startsWith('config/') && f.path !== 'index.html');
      const module = files.find((f) => f.path.endsWith('.mjs'));
      let failed = true;
      for (let tries = 0; tries < 3 && failed; tries += 1) {
        if (tries) await sleep(verifyEveryMs);
        checks.missing = (await status(`${address}${encodeURI(`studio-check-${crypto.randomUUID()}.json`)}`, { method: 'HEAD' })).status;
        if (sample) checks.file = (await status(address + encodeURI(sample.path), { method: 'HEAD' })).status;
        if (module) checks.module = String((await status(address + encodeURI(module.path), { method: 'HEAD' })).headers?.['content-type'] || '');
        failed = checks.missing !== 404 || (sample && checks.file !== 200) || (module && !/javascript/.test(checks.module));
      }
      if (failed) throw blocked('not-showing', 'The live tour does not answer as it should.', { address });
      return { shows: !!read.shows, checks };
    }, [address]);
  }

  async function verify(site, result) {
    const look = await lookAtLive({ address: result.address, siteId: site.config.siteId, revision: site.publication.revision, files: site.files, wait: verifyTimeoutMs });
    return { address: result.address, versionId: result.versionId, manifest: result.manifest, unchanged: !!result.unchanged, pending: !look.shows, checks: look.checks, ...(result.onlineAt ? { onlineAt: result.onlineAt } : {}) };
  }

  // Check again (K37, K21): after a publish ended with `not-showing`, looks at the live tour once
  // more (the same first wait, at most 20 s). Nothing is sent. Resolves the panel's state.
  async function checkLive(root) {
    const renamed = await checkNewName(root);
    if (renamed) return renamed;
    const place = (await record.readRecord(root)).places.cloudflare;
    if (!place?.siteId || !place.address || !place.last?.revision) throw blocked('place-gone', 'This project is not published to Cloudflare.');
    let look;
    try {
      look = await lookAtLive({ address: place.address, siteId: place.siteId, revision: place.last.revision, files: [], wait: verifyTimeoutMs });
    } catch (error) {
      if (error.publishCode === 'sign-in-needed') return { state: 'sign-in-needed', problems: [problem('sign-in-needed', null, error.problemValues || {})] };
      if (error.publishCode === 'not-showing') return { state: 'problem', problems: [problem('not-showing', null, { address: place.address, date: place.last.publishedAt || '' })] };
      throw error;
    }
    const links = [{ kind: 'web', address: place.ownAddress || place.address, button: 'copy-link' }];
    if (!look.shows) return { state: 'problem', links, problems: [problem('not-showing', null, { address: place.address, date: place.last.publishedAt || '' })] };
    return { state: 'in-sync', links };
  }

  // Writes places.cloudflare (README 7). No secret, no path outside the project.
  async function finish(site, confirmation, { tour }) {
    const saved = await record.readRecord(tour.root);
    const old = saved.places.cloudflare || {};
    // At the web address (the website files) and in storage, kept apart so Details says each truly.
    const bytes = site.files.reduce((t, f) => t + (f.size || 0), 0);
    const { pending: done, unfinished: before, liveAt: _putBackAt, ...rest } = old;
    // "Published at" is when this version went online (verify passes on upload's onlineAt). A publish that
    // changed nothing put nothing new online: the time the record had for that same version stays.
    const sameVersion = old.siteId === site.config.siteId && old.last?.versionId && old.last.versionId === confirmation.versionId;
    const onlineAt = confirmation.onlineAt || (confirmation.unchanged && sameVersion && old.last.publishedAt) || new Date(clock()).toISOString();
    // Issue #51: the same tour under a new name. Until the new site shows this version, the record stays on the old
    // site (it is online and complete); the note of the attempt stays, so trying again continues it (issue #32).
    const renamed = site.config.renamedFrom && old.siteId === site.config.siteId && old.name === site.config.renamedFrom ? old : null;
    if (renamed && confirmation.pending) {
      // What the record becomes once the new site shows the tour, kept with the noted attempt: Check again switches
      // to it without sending anything (checkLive).
      const staged = { address: confirmation.address, storage: site.config.storage?.bucket || '', usesStorage: (site.big || []).length > 0,
        last: { revision: site.publication.revision, versionId: confirmation.versionId, manifest: confirmation.manifest || '', publishedAt: confirmation.onlineAt || new Date(clock()).toISOString(), builtAt: site.publication.publishedAt, fingerprint: site.fingerprint, status: 'published', bytes, files: site.files.length, storageBytes: (site.big || []).reduce((t, f) => t + f.size, 0) } };
      if (old.pending?.name === site.config.name) await record.writePlace(tour.root, 'cloudflare', { ...old, pending: { ...old.pending, staged } }, { current: saved.current === 'cloudflare' || !saved.current });
      return { state: 'problem', unchanged: false, links: [{ kind: 'web', address: old.ownAddress || old.address, button: 'copy-link' }], problems: [problem('not-showing', null, { address: confirmation.address, date: '' })] };
    }
    const same = sameSite(old, site.config);
    // The attempt that just finished is this tour; an attempt under another name stays noted.
    const unfinished = keepUnfinished(before, done && done.name !== site.config.name ? done : null, site.config);
    const place = {
      ...rest,
      ...(unfinished.length ? { unfinished } : {}),
      siteId: site.config.siteId, includeHosted: false,
      name: site.config.name, accountId: site.config.accountId,
      address: confirmation.address, ownAddress: renamed ? '' : old.ownAddress || '', usesStorage: (site.big || []).length > 0,
      storage: site.config.storage?.bucket || (same ? old.storage || '' : ''),
      live: confirmation.versionId,
      versionIds: [confirmation.versionId, ...(same && Array.isArray(old.versionIds) ? old.versionIds : [])].filter(Boolean),
      // The old site, until the author removes it or keeps both (K65): what is left of it to say and to finish.
      ...(renamed ? { previous: { name: old.name, address: old.address, siteId: old.siteId, accountId: old.accountId || '', ownAddresses: [], recorded: own.hostnameOf(old.ownAddress || '') } } : {}),
      last: { revision: site.publication.revision, versionId: confirmation.versionId, manifest: confirmation.manifest || '', publishedAt: onlineAt, builtAt: site.publication.publishedAt, fingerprint: site.fingerprint, status: 'published', bytes, files: site.files.length, storageBytes: (site.big || []).reduce((t, f) => t + f.size, 0) },
    };
    await record.writePlace(tour.root, 'cloudflare', place, { publishedFrom: tour.root });
    // Step (c): the old site's own addresses move to the new one; what could not be moved is noted in `previous`.
    if (renamed) Object.assign(place, await moveOwnAddresses(tour.root));
    const links = [{ kind: 'web', address: place.ownAddress || confirmation.address, button: 'copy-link' }];
    // README 3.5 and 5.4: Cloudflare accepted and deployed the version, but the address still did not show
    // it after the whole wait (two minutes by default): K37. The record is written; the next status check
    // reads the live address again.
    // The panel's Check again calls checkLive(root), which looks once more without sending anything.
    if (confirmation.pending) return { state: 'problem', unchanged: confirmation.unchanged, links, problems: [problem('not-showing', null, { address: confirmation.address, date: old.last?.publishedAt || '' })] };
    return { state: 'in-sync', unchanged: confirmation.unchanged, links };
  }

  const discard = (site) => site?.listing?.discard();

  // Connect existing (K39): from the tour's link. Only an address on this account's workers.dev
  // name is read; the Worker must carry Studio's tag and the version file's publishing ID.
  async function attach({ address } = {}) {
    let url;
    try {
      url = new URL(address);
    } catch {
      throw blocked('place-gone', 'That is not a tour link.');
    }
    const subdomain = await withConnection(({ host }) => host.accountAddress());
    const suffix = `.${subdomain}.workers.dev`;
    const host = url.hostname.toLowerCase();
    const name = subdomain && host.endsWith(suffix) ? host.slice(0, -suffix.length) : '';
    if (url.protocol !== 'https:' || !NAME.test(name)) throw blocked('place-gone', 'That link is not a tour in this Cloudflare account.');
    const origin = `https://${host}/`;
    return withConnection(async ({ c, client, host: workers }) => {
      const answer = await client.fetchAddress(origin + marker, { maxBytes: 16 * 1024 * 1024 }).catch(() => null);
      let identity = null;
      try {
        identity = answer?.status === 200 ? siteVersion.parseIdentity(JSON.parse(answer.body.toString('utf8'))) : null;
      } catch {}
      if (!identity?.siteId) throw blocked('place-gone', 'That link does not show a tour published by Studio.');
      const found = await workers.inspect(name, identity.siteId);
      if (found.state !== 'this-tour') throw blocked('place-gone', 'That tour is not one Studio published in this Cloudflare account.');
      return { found: { name, address: origin, siteId: identity.siteId, title: identity.title, publishedAt: identity.publishedAt, revision: identity.revision, accountId: c.accountId, accountName: c.accountName || '' } };
    }, [origin]);
  }

  // Connects the project to a found tour: writes places.cloudflare without uploading anything.
  async function connectFound(root, found) {
    const place = { siteId: found.siteId, includeHosted: false, name: found.name, accountId: found.accountId, address: found.address, ownAddress: '', usesStorage: false, live: '', last: { revision: found.revision, publishedAt: found.publishedAt, status: 'published' } };
    return record.writePlace(root, 'cloudflare', place);
  }

  // Stop publishing (K30): forgets the link; nothing on Cloudflare changes.
  async function forget(root) {
    const saved = await record.readRecord(root);
    delete saved.migratedFrom;
    const places = { ...saved.places };
    delete places.cloudflare;
    return record.writeRecord(root, { ...saved, places, current: saved.current === 'cloudflare' ? '' : saved.current });
  }

  // Earlier versions (CF8; README 3.6): the newest ten Studio versions of this tour, newest first.
  // versions, rollback and deleteVersions take the publishing contract's object arguments, as the
  // local folder does, so the run controller calls every destination the same way (issue #31).
  // The versions this project made, from its own record: Studio's evidence beside the annotation (README 3.6).
  const knownIds = (place) => [...(Array.isArray(place?.versionIds) ? place.versionIds : []), place?.last?.versionId, place?.live].filter(Boolean);
  async function versions({ place } = {}) {
    if (!place?.name || !place.siteId) return { kept: true, versions: [] };
    return withConnection(async ({ host }) => {
      const { versions: list, liveVersionId } = await host.versions(place.name, place.siteId, { known: knownIds(place) });
      const newest = list[0]?.id;
      return {
        kept: true,
        live: liveVersionId,
        versions: list.slice(0, 10).map((v) => ({ id: v.id, publishedAt: v.createdOn, source: v.source, revision: v.revision, newest: v.id === newest, live: v.id === liveVersionId })),
      };
    });
  }

  // Technical details: how Cloudflare describes one version of this tour (keys and types, Studio's message; no
  // e-mail address, no account), so a real run shows where Cloudflare keeps the annotation (workers-host.cjs).
  async function versionShape({ root } = {}) {
    const place = (await record.readRecord(root)).places.cloudflare;
    if (!place?.name || !place.siteId) throw blocked('place-gone', 'This project is not published to Cloudflare.');
    const shape = await withConnection(({ host }) => host.versionShape(place.name, place.siteId));
    return redact(JSON.stringify(shape));
  }

  // Put back (K22): deploys an earlier version; nothing is uploaded; the record remembers which
  // version this computer put online, so status can say "an earlier version is online".
  async function rollback({ id: versionId, tour } = {}) {
    const root = tour?.root;
    if (!root) throw blocked('unexpected', 'Open a tour project first.');
    const saved = await record.readRecord(root);
    const place = saved.places.cloudflare;
    if (!place?.name || !place.siteId) throw blocked('place-gone', 'This project is not published to Cloudflare.');
    let liveAt = '';
    await withConnection(async ({ host, storage }) => {
      const back = await host.rollback(place.name, place.siteId, versionId, { known: knownIds(place) });
      liveAt = back?.createdOn || '';
      // The version's large files stay: it is among the versions storage keeps. Its record is
      // updated so their seven days start again; a failure here does not undo the put back.
      if (place.storage) {
        await storage.putBack(place.storage, { siteId: place.siteId, name: place.name, versionId }).catch((error) => {
          cf.log?.(redact(`storage record not updated after put back: ${error?.technical || error?.message || error}`));
        });
      }
    });
    await record.writePlace(root, 'cloudflare', { ...place, live: versionId, liveAt: versionId === place.last.versionId ? '' : liveAt }, { current: saved.current === 'cloudflare' || !saved.current });
    return { state: versionId === place.last.versionId ? 'in-sync' : 'earlier-published', live: versionId };
  }

  // Delete earlier versions (K53): every version but the live one. Refused while a publish runs.
  async function deleteVersions({ root, running = false } = {}) {
    if (running) throw blocked('unexpected', require('../publish-run.cjs').WAIT_FOR_PUBLISH);
    const place = (await record.readRecord(root)).places.cloudflare;
    if (!place?.name || !place.siteId) throw blocked('place-gone', 'This project is not published to Cloudflare.');
    // Versions first, then the large files only they used (K53). Run again after an interruption,
    // it deletes what Cloudflare still lists, then finishes the storage deletion.
    return withConnection(async ({ host, storage }) => {
      const out = await host.deleteVersions(place.name, place.siteId, { known: knownIds(place) });
      if (place.storage) {
        const who = { siteId: place.siteId, name: place.name };
        out.storage = await storage.afterDeleteVersions(place.storage, { ...who, remaining: [out.kept, ...(out.skipped || [])], bindsBucket: bindsBucket(host, who, place.storage) });
      }
      return out;
    });
  }

  // Leftovers of unfinished first attempts (desktop/cloudflare/leftovers.cjs). The record's notes are the
  // only evidence; an attempt still pending under the name being published now is not a leftover.
  async function noted(root, { name } = {}) {
    const place = (await record.readRecord(root)).places.cloudflare || {};
    const items = [...(Array.isArray(place.unfinished) ? place.unfinished : [])];
    if (place.pending?.name && place.pending.name !== place.name && place.pending.name !== name) items.push(place.pending);
    // Never the published tour or its bucket.
    return { place, items: items.filter((i) => i.name !== place.name).map((i) => (i.bucket && i.bucket === place.storage ? { ...i, bucket: undefined } : i)) };
  }
  async function forgetNoted(root, done) {
    const saved = await record.readRecord(root);
    const place = saved.places.cloudflare;
    if (!place) return;
    const finished = (i) => done.some((d) => d.name === i.name && d.siteId === i.siteId);
    const unfinished = (place.unfinished || []).filter((i) => !finished(i));
    const next = { ...place, unfinished: unfinished.length ? unfinished : undefined };
    if (place.pending && finished(place.pending)) delete next.pending;
    await record.writePlace(root, 'cloudflare', next, { current: saved.current === 'cloudflare' });
  }
  const leftoverTool = ({ client, c }, who) => createLeftovers({ client, s3: who.s3 || (() => { throw blocked('storage-keys-refused', 'Studio has no storage keys for this token. Connect to Cloudflare again.'); }), accountId: c.accountId, now: clock });
  async function leftovers(root, options = {}) {
    const { items } = await noted(root, options);
    if (!items.length) return { items: [] };
    const found = await withLeftoverTool((tool, accountId) => tool.check(items.filter((i) => !i.accountId || i.accountId === accountId)));
    return { items: found };
  }
  async function removeLeftovers(root, options = {}) {
    const { items } = await noted(root, options);
    if (!items.length) return { items: [] };
    const results = await withLeftoverTool((tool, accountId) => tool.remove(items.filter((i) => !i.accountId || i.accountId === accountId)));
    // An attempt whose every leftover is removed or gone is done with; one with something kept stays noted.
    const settled = items.filter((i) => results.filter((r) => r.name === i.name || r.name === i.bucket).every((r) => r.state === 'removed' || r.state === 'gone'));
    if (settled.length) await forgetNoted(root, settled);
    return { items: results };
  }
  async function dismissLeftover(root, name) {
    const { items } = await noted(root);
    const done = items.filter((i) => i.name === name || i.bucket === name);
    if (done.length) await forgetNoted(root, done);
    return { dismissed: done.length };
  }
  async function withLeftoverTool(fn) {
    if (!connection) throw signInNeeded({ reason: 'no-token' });
    const outcome = await connection.use(async (client, who) => fn(leftoverTool({ client, c: { accountId: who.accountId } }, who), who.accountId));
    if (outcome.state !== 'connected') throw signInNeeded(outcome);
    return outcome.value;
  }

  return { oldSite, checkNewName, unfinishedNewName, newAddressOf, setOwnAddress, removeOwnAddress, versionShape, leftovers, removeLeftovers, dismissLeftover, describe, checkSetup, status, localStatus, preflight, build, upload, verify, checkLive, finish, discard, discardConfig, attach, connectFound, forget, versions, rollback, deleteVersions, cacheFile: (siteId) => cacheFile(userData, siteId) };
}

module.exports = { cloudflareMethod, describe, suggestedName, pointAtStorage };
