'use strict';
// Connecting Studio to one Cloudflare account with a pasted token (README 2.4, 3.7, 5.2,
// 5.3, 5.4, 5.7, 8 and 15; plan CF2).
//
// createConnection({ store, network?, createClient?, now?, log? }) -> connection
//   store          credentials.cjs's store (safeStorage injected there)
//   network        tests only: the stand-in's { ca, resolve }; passed to api.cjs
//   createClient   api.cjs's createClient (injectable)
//   now()          the clock, for expiry
//   log(line)      receives redacted lines only
//   clientDefaults tests only: extra createClient options (fake sleep)
//
// Every function returns a plain state object for the panel. None returns, logs or puts
// the token in an error; nothing here keeps it between calls: the pasted value lives
// only for the duration of connect(), the stored value only for the duration of check()
// or use().
//
// States (field `state`):
//   connected              { account: {id, name}, kind, expiresOn, expiry: 'set'|'none',
//                            noticeAcknowledged, storageOn? }
//   connect                { reason: 'no-token'|'expired'|'refused'|'unreadable'|'disconnected',
//                            account?: {id, name}, canStore }      K23 / K24: "Connect to Cloudflare"
//   refused                { reason: 'not-a-token'|'global-key'|'invalid'|'expired'|'revoked' }  K11
//   lacks                  { account, kind, lacks: [{ id, label, role, allows }] }      K12
//   choose-account         { accounts: [{id, name}] }                                    K13
//   wrong-account          { account, accounts, expectedAccountId }
//   encryption-unavailable { }   the token was valid, but this computer cannot lock it away
//   no-answer              { technical }   Cloudflare did not answer (the existing wording)
//   rate-limited           { retryAfter, technical }
//   unexpected             { technical }   redacted

const api = require('./api.cjs');
const { redact, redactValue } = require('./redact.cjs');
const { PERMISSIONS } = require('./links.cjs');
const { CredentialError } = require('./credentials.cjs');
const s3 = require('./s3.cjs');

const ACCOUNT_ID = /^[0-9a-f]{32}$/;
const MAX_ACCOUNTS = 50;

// Cloudflare's Global API Key: 37 hexadecimal characters. Refused without being sent.
const GLOBAL_KEY = /^[0-9a-f]{37}$/i;

const permission = (id) => {
  const p = PERMISSIONS.find((x) => x.id === id);
  return { id: p.id, label: p.label, role: p.role, allows: p.allows };
};

function shapeProblem(token) {
  if (typeof token !== 'string') return 'not-a-token';
  if (GLOBAL_KEY.test(token)) return 'global-key';
  if (token.length < 20 || token.length > 400 || !/^[\x21-\x7e]+$/.test(token)) return 'not-a-token';
  return null;
}

function errorState(error, secrets) {
  if (error instanceof api.CloudflareError) {
    if (error.code === 'no-answer' || error.code === 'stopped') return { state: 'no-answer', technical: redact(error.technical, secrets) };
    if (error.code === 'rate-limited') return { state: 'rate-limited', retryAfter: error.retryAfter, technical: redact(error.technical, secrets) };
    return { state: 'unexpected', technical: redact(error.technical, secrets) };
  }
  return { state: 'unexpected', technical: redact(error, secrets) };
}

const isRefusal = (error) => error instanceof api.CloudflareError && (error.code === 'sign-in-needed'
  || (error.status === 400) || (error.status === 403 && /^(?:1000|6003|6111|9106|9109)$/.test(String(error.serviceCode))));

// The verify answer's own word on the token, or null when it is usable now.
function verifyProblem(result, nowMs) {
  const status = result && result.status;
  if (status === 'expired') return 'expired';
  if (status === 'disabled' || status === 'revoked') return 'revoked';
  if (status && status !== 'active') return 'invalid';
  if (result && result.expires_on && Date.parse(result.expires_on) <= nowMs) return 'expired';
  if (result && result.not_before && Date.parse(result.not_before) > nowMs) return 'invalid';
  return null;
}

function createConnection({ store, network, createClient = api.createClient, now = Date.now, log, clientDefaults = {} } = {}) {
  if (!store) throw new Error('A credential store is required.');
  const say = (line, secrets) => log?.(redact(line, secrets));

  function open(token, extra = {}) {
    return createClient({ ...clientDefaults, token, network, now, log: log ? (line) => say(line, [token]) : undefined, ...extra });
  }

  // GET a route; resolves { ok, result } or { ok: false, error }. Never throws a CloudflareError.
  async function read(client, route, signal) {
    try {
      return { ok: true, result: await client.request('GET', route, { signal, envelope: false }) };
    } catch (error) {
      if (error instanceof api.CloudflareError) return { ok: false, error };
      throw error;
    }
  }

  // Which kind of token, and for which account(s). Tells user and account tokens apart by
  // which verify call succeeds (README 2.4).
  async function identify(client, { candidates, signal }) {
    const user = await read(client, '/user/tokens/verify', signal);
    if (user.ok) return { kind: 'user', verify: user.result };
    if (!isRefusal(user.error)) throw user.error;
    for (const id of candidates) {
      const acct = await read(client, `/accounts/${id}/tokens/verify`, signal);
      if (acct.ok) return { kind: 'account', verify: acct.result, accountId: id };
      if (!isRefusal(acct.error)) throw acct.error;
    }
    return null;
  }

  async function listAccounts(client, signal) {
    const listed = await read(client, `/accounts?per_page=${MAX_ACCOUNTS}`, signal);
    if (listed.ok) {
      const accounts = (Array.isArray(listed.result) ? listed.result : [])
        .filter((a) => a && ACCOUNT_ID.test(a.id))
        .map((a) => ({ id: a.id, name: typeof a.name === 'string' ? a.name : a.id }));
      return { accounts };
    }
    if (listed.error.code === 'sign-in-needed') return { refused: true };
    if (listed.error.code === 'no-permission') return { accounts: null, lacksAccountSettings: true };
    throw listed.error;
  }

  // One harmless read for each permission (README 2.4; plan CF2).
  async function probe(client, accountId, signal) {
    const lacks = [];
    let name = null;
    let storageOn;
    const acct = await read(client, `/accounts/${accountId}`, signal);
    if (acct.ok) name = typeof acct.result?.name === 'string' ? acct.result.name : null;
    else if (acct.error.code === 'sign-in-needed') return { refused: true };
    else if (acct.error.code === 'no-permission') lacks.push(permission('account_settings'));
    else throw acct.error;
    const workers = await read(client, `/accounts/${accountId}/workers/scripts`, signal);
    if (!workers.ok) {
      if (workers.error.code === 'sign-in-needed') return { refused: true };
      if (workers.error.code === 'no-permission') lacks.push(permission('workers'));
      else throw workers.error;
    }
    const r2 = await read(client, `/accounts/${accountId}/r2/buckets`, signal);
    if (r2.ok) storageOn = true;
    else if (r2.error.code === 'storage-off') storageOn = false; // allowed, but R2 is not switched on yet (K31)
    else if (r2.error.code === 'sign-in-needed') return { refused: true };
    else if (r2.error.code === 'no-permission') lacks.push(permission('workers_r2'));
    else throw r2.error;
    return { lacks, name, storageOn };
  }

  function connectedState(saved, extra = {}) {
    return {
      state: 'connected',
      account: { id: saved.accountId, name: saved.accountName },
      kind: saved.kind,
      expiresOn: saved.expiresOn,
      expiry: saved.expiresOn ? 'set' : 'none',
      noticeAcknowledged: store.noticeAcknowledged(saved.accountId),
      ...extra,
    };
  }

  /**
   * connect(pasted, { accountId, expectedAccountId, signal }) -> state
   *   accountId          the account the person chose from a choose-account list
   *   expectedAccountId  the account the project's publishing record names, if any
   * Stores the token only when it is valid, has every permission and can be encrypted.
   */
  async function connect(pasted, { accountId, expectedAccountId, signal } = {}) {
    const token = typeof pasted === 'string' ? pasted.trim() : pasted;
    const problem = shapeProblem(token);
    if (problem) return { state: 'refused', reason: problem };
    const secrets = [token];
    const client = open(token);
    try {
      const listed = await listAccounts(client, signal);
      // listed.refused (401 on the list): still try the verify calls with what is known,
      // so that the answer is the verify call's.
      const known = [accountId, expectedAccountId].filter((id) => typeof id === 'string' && ACCOUNT_ID.test(id));
      const candidates = [...new Set([...(listed.accounts || []).map((a) => a.id), ...known])].slice(0, MAX_ACCOUNTS);
      const who = await identify(client, { candidates, signal });
      if (!who && listed.lacksAccountSettings && !known.length) {
        // Cloudflare accepted the token (403, not 401, on the account list) but it cannot
        // see any account, so Studio cannot even tell which account it belongs to.
        return { state: 'lacks', account: null, kind: null, lacks: [permission('account_settings')] };
      }
      if (!who) return { state: 'refused', reason: 'invalid' };
      const bad = verifyProblem(who.verify, now());
      if (bad) return { state: 'refused', reason: bad };

      const reachable = listed.accounts
        ? listed.accounts
        : (who.accountId ? [{ id: who.accountId, name: null }] : known.map((id) => ({ id, name: null })));
      const names = new Map(reachable.map((a) => [a.id, a.name]));
      if (who.kind === 'account' && !names.has(who.accountId)) names.set(who.accountId, null);
      const usable = who.kind === 'account' ? [{ id: who.accountId, name: names.get(who.accountId) }] : reachable;

      if (!usable.length) {
        // Valid, but no account to be seen: it needs Account Settings: Read.
        return { state: 'lacks', account: null, kind: who.kind, lacks: [permission('account_settings')] };
      }
      let chosen;
      const wanted = accountId || expectedAccountId;
      if (wanted) {
        chosen = usable.find((a) => a.id === wanted);
        if (!chosen) {
          return {
            state: 'wrong-account',
            account: usable.length === 1 ? usable[0] : null,
            accounts: usable,
            expectedAccountId: wanted,
          };
        }
      } else if (usable.length === 1) {
        chosen = usable[0];
      } else {
        return { state: 'choose-account', accounts: usable };
      }

      const probed = await probe(client, chosen.id, signal);
      if (probed.refused) return { state: 'refused', reason: 'invalid' };
      const account = { id: chosen.id, name: probed.name || chosen.name || null };
      if (probed.lacks.length) return { state: 'lacks', account, kind: who.kind, lacks: probed.lacks };

      try {
        const saved = store.save({
          token,
          accountId: account.id,
          accountName: account.name,
          tokenId: typeof who.verify?.id === 'string' ? who.verify.id : null,
          kind: who.kind,
          expiresOn: who.verify?.expires_on || null,
        });
        return connectedState(saved, { storageOn: probed.storageOn });
      } catch (error) {
        if (error instanceof CredentialError && error.code === 'encryption-unavailable') return { state: 'encryption-unavailable' };
        if (error instanceof CredentialError) return { state: 'unexpected', technical: redact(error.message, secrets) };
        throw redactValue(error, secrets);
      }
    } catch (error) {
      if (error instanceof api.CloudflareError) return errorState(error, secrets);
      throw redactValue(error, secrets);
    } finally {
      client.close();
    }
  }

  /**
   * status({ expectedAccountId }) -> state, from this computer only (no network).
   * A project opened on a computer without a token gets `connect`, not a fault.
   */
  function status({ expectedAccountId } = {}) {
    const canStore = store.encryptionAvailable();
    const info = store.info();
    const account = info && info.accountId ? { id: info.accountId, name: info.accountName } : undefined;
    if (!info || !info.hasToken) {
      const reason = info?.cleared === 'expired' || info?.cleared === 'refused' || info?.cleared === 'unreadable' ? info.cleared : 'no-token';
      return { state: 'connect', reason, ...(account ? { account } : {}), canStore };
    }
    if (info.expiresOn && Date.parse(info.expiresOn) <= now()) {
      store.clearToken('expired');
      return { state: 'connect', reason: 'expired', account, canStore };
    }
    if (expectedAccountId && info.accountId !== expectedAccountId) {
      return { state: 'wrong-account', account, accounts: [account], expectedAccountId };
    }
    return connectedState(info);
  }

  // The verify call for a stored token's kind.
  async function verifyStored(client, saved, signal) {
    const route = saved.kind === 'user' ? '/user/tokens/verify' : `/accounts/${saved.accountId}/tokens/verify`;
    const answer = await read(client, route, signal);
    if (answer.ok) return verifyProblem(answer.result, now());
    if (isRefusal(answer.error)) return 'refused';
    throw answer.error;
  }

  function signedOut(reason, saved) {
    const why = reason === 'expired' || (saved.expiresOn && Date.parse(saved.expiresOn) <= now()) ? 'expired' : 'refused';
    store.clearToken(why);
    return { state: 'connect', reason: why, account: { id: saved.accountId, name: saved.accountName }, canStore: store.encryptionAvailable() };
  }

  /** check({ expectedAccountId, signal }) -> state, asking Cloudflare whether the token still works. */
  async function check({ expectedAccountId, signal } = {}) {
    const local = status({ expectedAccountId });
    if (local.state !== 'connected') return local;
    const saved = store.load();
    if (!saved) return status({ expectedAccountId });
    const client = open(saved.token);
    try {
      const problem = await verifyStored(client, saved, signal);
      if (problem) return signedOut(problem, saved);
      return connectedState(saved);
    } catch (error) {
      if (error instanceof api.CloudflareError) return errorState(error, [saved.token]);
      throw redactValue(error, [saved.token]);
    } finally {
      client.close();
    }
  }

  /**
   * use(fn, { expectedAccountId, signal, client: clientOptions }) -> { state: 'connected', value } | state
   * For the other Cloudflare modules: runs fn(client, { accountId, accountName, s3 }) with a
   * client holding the stored token (and nothing secret in the second argument). The token's
   * ID is redacted too: it is the access key ID of the token's S3 credentials. A token that has expired, or that Cloudflare refuses (401, confirmed
   * by a verify call), gives `connect` instead of an error, and is removed from this
   * computer. Other errors are rethrown redacted.
   *
   * `s3()` returns an S3 client for this account's storage (plan CF6), made on first call. Its
   * keys are derived from the stored token (README 2.4: the token's ID, and the SHA-256 of its
   * value); the derived secret is treated exactly as the token: it exists only for the length of
   * this call, is named for redaction in both clients and in every error leaving it, and is never
   * handed to fn. A token stored without its ID cannot give keys: `s3()` then throws
   * `storage-keys-refused` (connect again). Storage refusing the keys while the API still accepts
   * the token is `storage-keys-refused` too, not a sign-in: the token stays.
   */
  async function use(fn, { expectedAccountId, signal, client: clientOptions = {} } = {}) {
    const local = status({ expectedAccountId });
    if (local.state !== 'connected') return local;
    const saved = store.load();
    if (!saved) return status({ expectedAccountId });
    const keys = typeof saved.tokenId === 'string' && saved.tokenId ? s3.keysFromToken(saved.token, saved.tokenId) : null;
    const secrets = [saved.token, saved.tokenId, keys?.secretAccessKey, ...(clientOptions.secrets || [])].filter((s) => typeof s === 'string' && s);
    // One pause for the API and storage requests of this call: a 429 on one slows both (api.cjs).
    const pacer = { until: 0 };
    const client = open(saved.token, { ...clientOptions, secrets, pacer });
    let storage = null;
    const storageClient = () => {
      if (!keys) {
        throw api.internal.fail(secrets, { code: 'storage-keys-refused', message: 'Studio has no storage keys for this token. Connect to Cloudflare again.', reason: 'no-token-id' });
      }
      if (!storage) {
        storage = s3.createS3({
          accountId: saved.accountId, ...keys, secrets, network, now,
          sleep: clientOptions.sleep, onWait: clientOptions.onWait, timeoutMs: clientOptions.timeoutMs, pacer,
          log: log ? (line) => say(line, secrets) : undefined,
        });
      }
      return storage;
    };
    try {
      const value = await fn(client, { accountId: saved.accountId, accountName: saved.accountName ?? null, s3: storageClient });
      return { state: 'connected', value };
    } catch (error) {
      if (error instanceof api.CloudflareError && error.code === 'sign-in-needed') {
        let problem;
        try {
          problem = await verifyStored(client, saved, signal);
        } catch (again) {
          throw redactValue(again, secrets);
        }
        if (problem) return signedOut(problem, saved);
        if (error.reason === 's3-auth') {
          throw api.internal.fail(secrets, { code: 'storage-keys-refused', message: 'Cloudflare\'s storage did not accept the keys made from this token.', status: error.status, serviceCode: error.serviceCode, technical: error.technical, reason: 's3-auth' });
        }
      }
      throw redactValue(error, secrets);
    } finally {
      client.close();
      storage?.close();
    }
  }

  /** Records the notice (K50) for the connected account. */
  function acknowledgeNotice(accountId) {
    try {
      store.acknowledgeNotice(accountId);
      return { acknowledged: true };
    } catch (error) {
      if (error instanceof CredentialError) return { acknowledged: false, reason: error.code };
      throw error;
    }
  }

  const noticeAcknowledged = (accountId) => store.noticeAcknowledged(accountId);

  /**
   * disconnect() -> { state: 'connect', reason: 'disconnected' }
   * Removes the token, the account and the notice acknowledgement from this computer.
   * Contacts nothing; the token keeps working elsewhere until deleted in Cloudflare (K38).
   */
  function disconnect() {
    store.forget();
    return { state: 'connect', reason: 'disconnected', canStore: store.encryptionAvailable() };
  }

  return { connect, status, check, use, acknowledgeNotice, noticeAcknowledged, disconnect };
}

module.exports = { createConnection };
