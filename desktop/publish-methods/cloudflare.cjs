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
const { redact } = require('../cloudflare/redact.cjs');
const { buildListing } = require('../publish-listing.cjs');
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
function wrap(error, secrets, { during } = {}) {
  if (error?.name === 'AbortError' || error?.code === 'stopped') return error;
  let code = error?.publishCode || error?.code || 'unexpected';
  if (code === 'no-answer' && during === 'upload') code = 'upload-interrupted';
  if (!/^[a-z-]+$/.test(code)) code = 'unexpected';
  const out = new Error(redact(error?.message || String(error), secrets));
  out.publishCode = code;
  out.technical = redact(error?.technical || error?.message || '', secrets);
  if (error?.problemValues) out.problemValues = error.problemValues;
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

  /**
   * One call with the stored connection. `fn({ c, client, host })` runs inside connection.use():
   * `c` is { accountId, accountName } (no secret). Resolves fn's value, or { signedOut: state }
   * when there is no usable token (none stored, expired, refused: the connection's `connect`
   * state, or `wrong-account`). Errors leave redacted by the connection; a stop passes unchanged.
   */
  async function attempt(fn, { verifyOrigins = [], signal } = {}) {
    if (!connection) return { signedOut: { state: 'connect', reason: 'no-token' } };
    let stop;
    const clientOptions = { verifyOrigins };
    if (cf.apiSleep) clientOptions.sleep = cf.apiSleep;
    const outcome = await connection.use(async (client, who) => {
      const c = { accountId: who.accountId, accountName: who.accountName || '' };
      const host = createWorkersHost({ client, accountId: c.accountId, plan, log: (line) => cf.log?.(redact(line)) });
      try {
        return { value: await fn({ c, client, host }) };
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
  async function withConnection(fn, verifyOrigins, { signal } = {}) {
    let out;
    try {
      out = await attempt(fn, { verifyOrigins, signal });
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
    return { connected: local?.state === 'connected', publishedHere };
  }

  // K15 and K16: what the name holds; whether the account needs its address name first.
  async function checkSetup({ setup = {}, place } = {}) {
    return withConnection(async ({ c, host }) => {
      const name = String(setup.name || place?.name || '').trim().toLowerCase();
      const subdomain = await host.accountAddress();
      const out = { name, account: c.accountName || '', needsAccountAddress: !subdomain, address: subdomain && NAME.test(name) ? host.addressOf(name, subdomain) : '' };
      if (!NAME.test(name)) return { ...out, state: 'not-allowed' };
      const found = await host.inspect(name, place?.siteId);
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
        if (!found.ours) return { signedIn: true, account: c.accountName, gone: true };
        return { signedIn: true, account: c.accountName, versionId: found.liveVersionId };
      });
    } catch (error) {
      if (error?.code === 'sign-in-needed') return { signedIn: false };
      throw wrap(error, []);
    }
    return out.signedOut ? { signedIn: false } : out.value;
  }

  // Everything that would stop the publish, all at once, before anything is sent (README 3.8).
  // Builds the listing here so that file counts and sizes are known; it is handed to build().
  async function preflight(tour, { setup = {}, place, confirm = [], signal } = {}) {
    let out;
    try {
      out = await attempt((conn) => preflightWith(conn, tour, { setup, place, confirm, signal }), { signal });
    } catch (error) {
      if (signal?.aborted) throw signal.reason || error;
      const wrapped = wrap(error, []);
      return { problems: [problem(wrapped.publishCode, wrapped, wrapped.problemValues || {})], config: null };
    }
    if (out.signedOut) return { problems: [problem('sign-in-needed', null, out.signedOut.reason ? { reason: out.signedOut.reason } : {})], config: null };
    return out.value;
  }
  async function preflightWith(conn, tour, { setup, place, confirm, signal }) {
    const problems = [];
    let listing;
    try {
      const { collectTourFiles } = require('../tour-files.cjs');
      const assets = await collectTourFiles({ projectRoot: tour.root, ...tour, resolveHosting: true, signal }).catch((error) => {
        signal?.throwIfAborted();
        problems.push(problem('files-missing', error, {}));
        return null;
      });
      if (assets?.missing.length) problems.push(problem('files-missing', null, { count: assets.missing.length, files: assets.missing.slice(0, 50) }));
      const name = String(setup.name || place?.name || suggestedName(tour.project?.title)).trim().toLowerCase();
      // The recorded tour keeps its publishing ID; a different name is a new tour at a new link.
      const siteId = place?.siteId && (!place.name || place.name === name) ? place.siteId : crypto.randomUUID();
      if (place?.accountId && place.accountId !== conn.c.accountId) problems.push(problem('place-gone', null, { name }));
      const subdomain = await conn.host.accountAddress();
      if (!subdomain && !NAME.test(setup.accountAddress || '')) problems.push(problem('account-address-needed', null));
      if (!problems.some((p) => p.code === 'files-missing')) {
        listing = await buildListing({ tour, cache, dist, signal });
        for (const f of listing.flagged) problems.push(problem('looks-private', null, { file: f.path }));
      }
      const files = listing ? listing.files.concat([{ path: marker, size: 0 }]) : [];
      const found = await conn.host.preflight({ files: files.filter((f, i, all) => all.findIndex((g) => g.path === f.path) === i), name, siteId, firstPublish: !place?.last?.versionId, confirm });
      problems.push(...found.problems.map((p) => ({ code: p.code, values: p.values })));
      // The tour was deleted in Cloudflare (K36): publishing again makes it anew only when the author says so.
      if (found.availability === 'free' && place?.last?.versionId && place.name === name && !confirm.includes('publish-as-new')) problems.push(problem('place-gone', null, { name }));
      if (problems.length) {
        await listing?.discard();
        return { problems, config: null };
      }
      return { problems, config: { name, siteId, subdomain, accountId: conn.c.accountId, accountName: conn.c.accountName || '', availability: found.availability, listing } };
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
    const print = await fingerprint({ projectRoot: tour.root, project: tour.project, hosting: tour.hosting, sources: tour.sources || {}, signal });
    progress('Checking which files changed…');
    const hashes = createHashCache({ userData, siteId: config.siteId, hasher: cf.hasher });
    let entries = listing.files.filter((f) => f.path !== marker).map((f) => ({ path: f.path, source: f.source, contentType: f.contentType, generated: f.generated }));
    await hashes.hashAll(entries, { signal });
    const flagged = entries.filter((e) => e.flag);
    if (flagged.length) throw blocked('looks-private', `A possible credential was found in ${flagged[0].path}. Nothing was sent.`, { file: flagged[0].path });
    // CF11: scene and collision folders under paths that change only with their content.
    const read = async (name) => JSON.parse(await fs.readFile(entries.find((e) => e.path === name).source, 'utf8'));
    const exported = await read('config/tour.json');
    const exportedHosting = await read('config/hosting.json');
    const { allReferences } = await import('../../shared/project.mjs');
    const meta = await hashes.getMeta();
    const limit = (cf.fileLimit ?? FILE_LIMITS[plan] ?? FILE_LIMITS.free) - 1; // the version file
    const stable = stablePaths({ entries, project: exported, hosting: exportedHosting, references: allReferences(exported, exportedHosting), previous: meta.scenePaths, fileLimit: limit });
    entries = stable.entries;
    if (stable.changed) {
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
    return { listing, config, publication, files: entries, headers: headersText(stable.headers), hashes, fingerprint: print.fingerprint };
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

  async function upload(site, { setup = {}, place, confirm = [], signal, progress = () => {}, onFinal = () => {} } = {}) {
    const { config } = site;
    return withConnection(async ({ host }) => {
      let { subdomain } = config;
      if (!subdomain) subdomain = await host.setAccountAddress(setup.accountAddress);
      const last = place?.siteId === config.siteId ? place.last : undefined;
      let result;
      try {
        result = await host.upload(
          { files: site.files, headers: site.headers, revision: site.publication.revision, source: site.fingerprint },
          { name: config.name, siteId: config.siteId, confirm, last },
          (p) => progress(`Sending to Cloudflare · ${p.sentFiles} of ${p.totalFiles}`),
          signal,
        );
      } catch (error) {
        // A stop, and a refused token (the connection checks it and signs out), pass unchanged.
        if (signal?.aborted || error?.code === 'sign-in-needed') throw error;
        throw wrap(error, [], { during: 'upload' });
      }
      onFinal();
      await host.deploy(result, { name: config.name, siteId: config.siteId });
      await site.hashes.save();
      return { status: 'uploaded', ...result, subdomain, address: host.addressOf(config.name, subdomain) };
    }, [], { signal });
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
      const missing = await client.fetchAddress(`${address}${encodeURI(`studio-check-${crypto.randomUUID()}.json`)}`, { method: 'HEAD' });
      checks.missing = missing.status;
      const sample = files.find((f) => !f.carried && !f.path.startsWith('config/') && f.path !== 'index.html');
      if (sample) checks.file = (await client.fetchAddress(address + encodeURI(sample.path), { method: 'HEAD' })).status;
      const module = files.find((f) => f.path.endsWith('.mjs'));
      if (module) checks.module = String((await client.fetchAddress(address + encodeURI(module.path), { method: 'HEAD' })).headers['content-type'] || '');
      const failed = (read.shows && checks.missing !== 404) || (sample && checks.file !== 200) || (module && !/javascript/.test(checks.module));
      if (failed) throw blocked('not-showing', 'The live tour does not answer as it should.', { address });
      return { shows: !!read.shows, checks };
    }, [address]);
  }

  async function verify(site, result) {
    const look = await lookAtLive({ address: result.address, siteId: site.config.siteId, revision: site.publication.revision, files: site.files, wait: verifyTimeoutMs });
    return { address: result.address, versionId: result.versionId, manifest: result.manifest, unchanged: !!result.unchanged, pending: !look.shows, checks: look.checks };
  }

  // Check again (K37, K21): after a publish ended with `not-showing`, looks at the live tour once
  // more (the same first wait, at most 20 s). Nothing is sent. Resolves the panel's state.
  async function checkLive(root) {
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
    const bytes = site.files.reduce((t, f) => t + (f.size || 0), 0);
    const place = {
      ...old,
      siteId: site.config.siteId, includeHosted: false,
      name: site.config.name, accountId: site.config.accountId, accountName: site.config.accountName,
      address: confirmation.address, ownAddress: old.ownAddress || '', usesStorage: false,
      live: confirmation.versionId,
      last: { revision: site.publication.revision, versionId: confirmation.versionId, manifest: confirmation.manifest || '', publishedAt: site.publication.publishedAt, fingerprint: site.fingerprint, status: 'published', bytes, files: site.files.length },
    };
    await record.writePlace(tour.root, 'cloudflare', place, { publishedFrom: tour.root });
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
    const place = { siteId: found.siteId, includeHosted: false, name: found.name, accountId: found.accountId, accountName: found.accountName, address: found.address, ownAddress: '', usesStorage: false, live: '', last: { revision: found.revision, publishedAt: found.publishedAt, status: 'published' } };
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
  async function versions(place) {
    if (!place?.name || !place.siteId) return { kept: true, versions: [] };
    return withConnection(async ({ host }) => {
      const { versions: list, liveVersionId } = await host.versions(place.name, place.siteId);
      const newest = list[0]?.id;
      return {
        kept: true,
        live: liveVersionId,
        versions: list.slice(0, 10).map((v) => ({ id: v.id, publishedAt: v.createdOn, source: v.source, revision: v.revision, newest: v.id === newest, live: v.id === liveVersionId })),
      };
    });
  }

  // Put back (K22): deploys an earlier version; nothing is uploaded; the record remembers which
  // version this computer put online, so status can say "an earlier version is online".
  async function rollback(root, versionId) {
    const saved = await record.readRecord(root);
    const place = saved.places.cloudflare;
    if (!place?.name || !place.siteId) throw blocked('place-gone', 'This project is not published to Cloudflare.');
    await withConnection(({ host }) => host.rollback(place.name, place.siteId, versionId));
    await record.writePlace(root, 'cloudflare', { ...place, live: versionId }, { current: saved.current === 'cloudflare' || !saved.current });
    return { state: versionId === place.last.versionId ? 'in-sync' : 'earlier-published', live: versionId };
  }

  // Delete earlier versions (K53): every version but the live one. Refused while a publish runs.
  async function deleteVersions(root, { running = false } = {}) {
    if (running) throw blocked('unexpected', 'Wait until publishing has finished.');
    const place = (await record.readRecord(root)).places.cloudflare;
    if (!place?.name || !place.siteId) throw blocked('place-gone', 'This project is not published to Cloudflare.');
    return withConnection(({ host }) => host.deleteVersions(place.name, place.siteId));
  }

  return { describe, checkSetup, status, localStatus, preflight, build, upload, verify, checkLive, finish, discard, discardConfig, attach, connectFound, forget, versions, rollback, deleteVersions, cacheFile: (siteId) => cacheFile(userData, siteId) };
}

module.exports = { cloudflareMethod, describe, suggestedName };
