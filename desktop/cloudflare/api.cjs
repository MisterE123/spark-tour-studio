'use strict';
// The Cloudflare API client (plan CF3; README 2.2, 2.12, 3.3, 5.4, 5.6 and 8).
//
// Every request Studio makes to Cloudflare goes through this file or through s3.cjs,
// which uses the transport below. What it guarantees:
//   - Requests go only to https://api.cloudflare.com, to the account's R2 host (s3.cjs),
//     and, without any credential, to tour addresses passed in for verification.
//     Any other host is refused before a connection is made. Redirects are never followed.
//   - 429 waits for `retry-after` (a wait over five minutes, or waits adding up to more,
//     becomes `rate-limited`), and every other request of the same client waits with it: a
//     429 slows the whole stage down, not one request. A 5xx answer, a timeout (no bytes
//     either way for `timeoutMs`) or a dropped connection is tried again after 1, 2, 4, 8,
//     16 and then 30 seconds, until about three minutes have been spent waiting (README 2.2
//     had five tries over 31 s: a home connection that drops for a minute stopped a publish
//     of thousands of files); then it becomes `no-answer`. Any other 4xx is final at once.
//   - The final error's `technical` says what was asked (method and route shape, no IDs, no
//     names, no query values), how many attempts, how long Studio waited, and the last answer
//     or network error.
//   - Errors are CloudflareError objects whose every property is redacted: no token,
//     session token, signature or key reaches a message, a property or a log line.
//
// Transport: node:https rather than the global fetch. Global fetch cannot be given a
// test-only certificate authority or a test address for a real host name without the
// undici package, and the tests must exercise the same code path Studio runs.

const https = require('node:https');
const { redact } = require('./redact.cjs');

const API_HOST = 'api.cloudflare.com';
const API_ORIGIN = `https://${API_HOST}`;
const API_PREFIX = '/client/v4';
const RETRY_WAITS = [1, 2, 4, 8, 16, 30, 30, 30, 30, 30]; // seconds: about three minutes in all
const MAX_RATE_WAIT = 300; // seconds; longer is reported as `rate-limited` (README 5.4)
const DEFAULT_TIMEOUT_MS = 60_000; // no bytes either way for this long (see send())
const BODY_PIECE = 64 * 1024;
const DEFAULT_MAX_BYTES = 64 * 1024 * 1024;
const METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']);
const USER_AGENT = '3DGS-Perspectives-Studio';

// What a request was, for diagnosis: the method and the route with every identifier replaced by
// its kind (account, Worker name, version, bucket, hash), and the query's names without values.
function routeShape(method, route) {
  const [pathPart, query = ''] = String(route).split('?');
  const shaped = pathPart
    .replace(/\/accounts\/[^/]+/, '/accounts/:account')
    .replace(/\/scripts\/[^/]+/, '/scripts/:name')
    .replace(/\/versions\/[^/]+/, '/versions/:version')
    .replace(/\/deployments\/[^/]+/, '/deployments/:deployment')
    .replace(/\/buckets\/[^/]+/, '/buckets/:bucket')
    .replace(/\/domains\/[^/]+/, '/domains/:domain')
    .replace(/\/[0-9a-f]{32,}(?=\/|$)/g, '/:hash');
  const names = query ? query.split('&').map((pair) => pair.split('=')[0]).filter(Boolean) : [];
  return `${method} ${shaped}${names.length ? '?' + names.join('&') : ''}`;
}

// Problem codes this module produces. The first group is the plan's list for CF3;
// `sign-in-needed` is README 5.4's "Token revoked or expired | 401" row; `stopped`
// is the author pressing Stop (the caller decides between upload-stopped and others).
const CODES = [
  'no-permission', 'place-gone', 'too-many-files', 'too-many-workers', 'storage-off',
  'no-answer', 'rate-limited', 'unexpected', 'sign-in-needed', 'stopped',
  // Storage (plan CF6): R2 refused the keys derived from a token the API still accepts.
  'storage-keys-refused',
];

class CloudflareError extends Error {
  // Every text field is redacted by the code that builds the error (see fail()).
  constructor({ code, message, status, serviceCode, serviceSays, technical, retryAfter, reason }) {
    super(message);
    this.name = code === 'stopped' ? 'AbortError' : 'CloudflareError';
    this.code = code;
    if (status !== undefined) this.status = status;
    if (serviceCode !== undefined) this.serviceCode = serviceCode;
    if (serviceSays) this.serviceSays = serviceSays;
    this.technical = technical || message;
    if (retryAfter !== undefined) this.retryAfter = retryAfter;
    if (reason) this.reason = reason;
  }
}

// Builds a CloudflareError with every text redacted against the given secrets.
function fail(secrets, fields) {
  const clean = (text) => (text === undefined ? undefined : redact(String(text), secrets).slice(0, 2000));
  return new CloudflareError({
    ...fields,
    message: clean(fields.message),
    serviceSays: clean(fields.serviceSays),
    technical: clean(fields.technical),
    serviceCode: typeof fields.serviceCode === 'string' ? clean(fields.serviceCode) : fields.serviceCode,
  });
}

function stoppedError(secrets) {
  return fail(secrets, { code: 'stopped', message: 'Stopped before Cloudflare answered.', reason: 'stopped' });
}

function defaultSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(stoppedError([]));
    const timer = setTimeout(done, ms);
    function done() {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }
    function onAbort() {
      clearTimeout(timer);
      reject(stoppedError([]));
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

// `retry-after` is seconds or an HTTP date. Returns whole seconds, or undefined.
function parseRetryAfter(value, nowMs = Date.now()) {
  if (value === undefined || value === null || value === '') return undefined;
  const text = String(value).trim();
  if (/^\d+(\.\d+)?$/.test(text)) return Math.ceil(Number(text));
  const date = Date.parse(text);
  if (Number.isNaN(date)) return undefined;
  return Math.max(0, Math.ceil((date - nowMs) / 1000));
}

// ---------------------------------------------------------------------------
// Hosts

// The allow-list: a set of host names, each reachable only over https on port 443.
function checkUrl(url, allowedHosts, secrets) {
  let parsed;
  try {
    parsed = url instanceof URL ? url : new URL(url);
  } catch {
    throw fail(secrets, { code: 'unexpected', message: 'Studio refused a malformed Cloudflare address.', reason: 'refused-host' });
  }
  const host = parsed.hostname.toLowerCase();
  const ok = parsed.protocol === 'https:' && !parsed.username && !parsed.password
    && (parsed.port === '' || parsed.port === '443') && allowedHosts.has(host);
  if (!ok) {
    throw fail(secrets, {
      code: 'unexpected',
      message: 'Studio refused to contact an address that is not Cloudflare\'s.',
      technical: `refused ${parsed.protocol}//${parsed.host}`,
      reason: 'refused-host',
    });
  }
  return parsed;
}

function originOf(address) {
  const url = new URL(address);
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) {
    throw new Error('A verification address must be an https address without a port or credentials.');
  }
  return url.hostname.toLowerCase();
}

// ---------------------------------------------------------------------------
// One request over node:https. Resolves { status, headers, body }; rejects with a
// CloudflareError (`no-answer` for network faults and timeouts, `stopped` on abort).
//
// `network` is for tests only: { ca, resolve(hostname) -> { address, port } }. It points a
// real host name at the stand-in and trusts the stand-in's certificate authority. TLS
// still checks that the certificate names the real host.

function send(url, { method, headers, body, signal, timeoutMs, network, agent, maxBytes, secrets, onSent }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(stoppedError(secrets));
    const target = network?.resolve ? network.resolve(url.hostname) : undefined;
    const options = {
      protocol: 'https:',
      hostname: url.hostname,
      servername: url.hostname,
      port: target?.port ?? 443,
      path: url.pathname + url.search,
      method,
      // Host is always the real host name (what S3 signs), never the test port.
      headers: { 'user-agent': USER_AGENT, ...headers, host: url.host },
      agent,
      rejectUnauthorized: true,
    };
    if (network?.ca) options.ca = network.ca;
    if (target) {
      options.lookup = (hostname, opts, callback) => {
        if (opts && opts.all) callback(null, [{ address: target.address, family: 4 }]);
        else callback(null, target.address, 4);
      };
    }
    let settled = false;
    // No progress, not total time: the limit restarts whenever a piece of the body has been handed
    // to the network or a byte of the answer arrives. Node's own socket timeout does not see a large
    // body leaving slowly (one write, no activity until it is all gone), so on a slow uplink it cut
    // healthy uploads of a few megabytes and Studio retried them until it gave up ("did not answer").
    let timer;
    const settle = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      fn(value);
    };
    const progressed = (limit = timeoutMs) => {
      if (settled) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        req.destroy();
        settle(reject, networkFault('timeout', `nothing sent or received for ${Math.round(limit / 1000)} s`));
      }, limit);
    };
    const networkFault = (reason, detail) => fail(secrets, {
      code: 'no-answer',
      message: 'Cloudflare did not answer.',
      technical: `${method} ${url.hostname}${url.pathname}: ${detail}`,
      reason,
    });
    const req = https.request(options, (res) => {
      const chunks = [];
      let size = 0;
      let ended = false;
      progressed();
      res.on('data', (chunk) => {
        progressed();
        size += chunk.length;
        if (size > maxBytes) {
          req.destroy();
          settle(reject, fail(secrets, { code: 'unexpected', message: 'Cloudflare sent more than Studio expected.', technical: `${method} ${url.hostname}${url.pathname}: answer over ${maxBytes} bytes`, reason: 'too-large' }));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => {
        ended = true;
        settle(resolve, { status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) });
      });
      res.on('error', (error) => settle(reject, networkFault('network', `connection dropped while reading (${error.code || error.message})`)));
      res.on('close', () => {
        if (!ended) settle(reject, networkFault('network', 'connection dropped while reading'));
      });
    });
    req.on('error', (error) => settle(reject, networkFault('network', error.code || error.message)));
    function onAbort() {
      req.destroy();
      settle(reject, stoppedError(secrets));
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    progressed();
    if (!body || !body.length) {
      req.end();
      return;
    }
    // The body in pieces, each one restarting the no-progress limit when the network has taken it.
    // Once the last piece is handed over, what the system still holds to send cannot be watched: the
    // answer may then take as long again as handing the body over took (at least the usual limit).
    const writing = Date.now();
    (async () => {
      for (let at = 0; at < body.length && !settled; at += BODY_PIECE) {
        const last = at + BODY_PIECE >= body.length;
        const more = req.write(body.subarray(at, at + BODY_PIECE), () => {
          progressed(last ? Math.max(timeoutMs, 2 * (Date.now() - writing)) : timeoutMs);
          // How much of the body the network has taken so far (this attempt), for progress within a request.
          if (onSent && !settled) try { onSent(Math.min(at + BODY_PIECE, body.length), body.length); } catch {}
        });
        if (!more && !settled) await new Promise((done) => { const go = () => { req.off('drain', go); req.off('close', go); done(); }; req.on('drain', go); req.on('close', go); });
      }
      if (!settled) req.end();
    })();
  });
}

// Runs attempt() until it gives a final answer, following the waits above.
// attempt() resolves { status, headers, body } or rejects with a CloudflareError.
// Returns the final response for any status below 500 other than 429; the caller maps it.
//   pacer   { until } shared by every request of one client: after a 429 all of them wait.
async function withRetries(attempt, { sleep, now, signal, onWait, log, label, secrets, retryNetwork = true, pacer }) {
  let serverTries = 0;
  let rateWaited = 0;
  let rateTries = 0;
  let waited = 0;
  let attempts = 0;
  let last = '';
  let waitedFor = 0;
  const started = now();
  const summary = () => `${label}: ${attempts} attempt${attempts === 1 ? '' : 's'} in ${Math.round((now() - started) / 1000)} s, ${waited} s of it waiting; last: ${last}`;
  for (;;) {
    if (signal?.aborted) throw stoppedError(secrets);
    // Another request of this client was told to wait: this one waits too (once per pause).
    const paused = pacer && pacer.until > waitedFor ? Math.ceil((pacer.until - now()) / 1000) : 0;
    if (paused > 0) {
      onWait?.({ seconds: paused, reason: 'rate-limited', paced: true });
      waited += paused;
      waitedFor = pacer.until;
      await sleep(paused * 1000, signal);
    }
    let response;
    let fault;
    attempts += 1;
    try {
      response = await attempt();
    } catch (error) {
      if (!(error instanceof CloudflareError) || error.code !== 'no-answer' || !retryNetwork) throw error;
      fault = error;
      last = `${error.reason || 'network'} (${String(error.technical || '').replace(/^.*?: /, '')})`;
    }
    if (response) last = `HTTP ${response.status}${serviceText(response)}`;
    if (response && response.status === 429) {
      const asked = parseRetryAfter(response.headers['retry-after'], now());
      const wait = asked ?? RETRY_WAITS[Math.min(rateTries, 4)];
      rateTries += 1;
      if (wait > MAX_RATE_WAIT || rateWaited + wait > MAX_RATE_WAIT) {
        throw fail(secrets, {
          code: 'rate-limited',
          message: 'Cloudflare asked Studio to wait before sending more.',
          technical: `${summary()}, retry-after ${asked ?? 'absent'} s after ${rateWaited} s of waiting`,
          status: 429,
          retryAfter: wait,
          reason: 'rate',
        });
      }
      rateWaited += wait;
      waited += wait;
      if (pacer) waitedFor = pacer.until = Math.max(pacer.until, now() + wait * 1000);
      log(`${label} -> 429; waiting ${wait} s (every request of this stage waits)`);
      onWait?.({ seconds: wait, reason: 'rate-limited' });
      await sleep(wait * 1000, signal);
      continue;
    }
    if (fault || response.status >= 500) {
      if (serverTries >= RETRY_WAITS.length) {
        if (fault) {
          fault.technical = redact(summary(), secrets);
          throw fault;
        }
        throw fail(secrets, {
          code: 'no-answer',
          message: 'Cloudflare did not answer.',
          technical: summary(),
          status: response.status,
          reason: 'server',
        });
      }
      const wait = RETRY_WAITS[serverTries];
      serverTries += 1;
      waited += wait;
      log(`${label} -> ${last}; trying again in ${wait} s`);
      onWait?.({ seconds: wait, reason: fault ? fault.reason : 'server' });
      await sleep(wait * 1000, signal);
      continue;
    }
    return response;
  }
}

function serviceText(response) {
  const ray = response.headers?.['cf-ray'];
  return ray ? ` (cf-ray ${ray})` : '';
}

// ---------------------------------------------------------------------------
// Cloudflare's answers -> problem codes

// Cloudflare's own wording for these limits has not been seen (trial and release gate
// confirm it); the patterns are deliberately narrow and are the only guess in the mapping.
const TOO_MANY_WORKERS = /\blimit of \d[\d,]* (?:workers|scripts)\b|\btoo many (?:workers|scripts)\b/i;
const TOO_MANY_FILES = /\btoo many (?:assets|files)\b|\blimit of \d[\d,]* (?:assets|files)\b|\b(?:asset|file) count limit\b/i;
// R2 not switched on: R2 error 10042 NotEntitled, 403 (developers.cloudflare.com/r2/api/error-codes).
const STORAGE_OFF_CODES = new Set([10042, 'NotEntitled']);

function codeForAnswer(status, serviceCodes, message) {
  if (status === 401) return 'sign-in-needed';
  if (serviceCodes.some((c) => STORAGE_OFF_CODES.has(c)) || /enable R2\b/i.test(message)) return 'storage-off';
  if (TOO_MANY_WORKERS.test(message)) return 'too-many-workers';
  if (TOO_MANY_FILES.test(message)) return 'too-many-files';
  if (status === 403) return 'no-permission';
  if (status === 404) return 'place-gone';
  return 'unexpected';
}

const HEADLINES = {
  'sign-in-needed': 'Cloudflare did not accept the token.',
  'no-permission': 'The token is not allowed to do this.',
  'place-gone': 'Cloudflare could not find it.',
  'too-many-files': 'Cloudflare refused: too many files.',
  'too-many-workers': 'Cloudflare refused: no room for another Worker.',
  'storage-off': 'Storage is not switched on in Cloudflare.',
  unexpected: 'Cloudflare refused the request.',
};

function answerError(secrets, { label, status, serviceCodes, message, reason, extra }) {
  const code = codeForAnswer(status, serviceCodes, message || '');
  const codes = serviceCodes.length ? ` [${serviceCodes.join(', ')}]` : '';
  return fail(secrets, {
    code,
    message: HEADLINES[code],
    status,
    serviceCode: serviceCodes[0],
    serviceSays: message || undefined,
    technical: `${label} -> ${status}${codes}${message ? `: ${message}` : ''}${extra || ''}`,
    reason,
  });
}

function redirectError(secrets, label, response) {
  let where = 'elsewhere';
  try {
    where = new URL(response.headers.location).host || where;
  } catch {}
  return fail(secrets, {
    code: 'unexpected',
    message: 'Cloudflare answered with a redirect, which Studio does not follow.',
    status: response.status,
    technical: `${label} -> ${response.status}, refused redirect to ${where}`,
    reason: 'redirect',
  });
}

// ---------------------------------------------------------------------------
// The client

function validRoute(route) {
  return typeof route === 'string' && /^\/[\x21-\x7e]*$/.test(route) && !route.includes('#') && !route.startsWith('//')
    && !/(^|\/)\.\.?(\/|\?|$)/.test(route.split('?')[0]);
}

// Serialises a FormData (Node's built-in) to { contentType, body }.
async function encodeForm(form) {
  const response = new Response(form);
  return { contentType: response.headers.get('content-type'), body: Buffer.from(await response.arrayBuffer()) };
}

/**
 * createClient(options) -> client
 *   token          the API token (required)
 *   verifyOrigins  tour addresses (e.g. https://tour.name.workers.dev) that fetchAddress may read
 *   secrets        further values to redact (token ID, derived S3 secret)
 *   log(line)      receives one redacted line per request and per wait
 *   onWait({seconds, reason})  told before each wait (for K19)
 *   sleep(ms, signal), now()   injectable timers (tests)
 *   timeoutMs      inactivity limit for one request (default 60 s)
 *   network        tests only: { ca, resolve(hostname) -> { address, port } }
 *
 * client.request(method, route, { body, form, bearer, signal, envelope, onWait, onSent }) -> result
 *   onSent(bytes, total): how much of the body the network has taken, as it goes (restarts at 0 on a retry).
 *   route is the path after /client/v4 (it may carry a query string). body is sent as
 *   JSON, form (a FormData) as multipart. bearer replaces the token for this call (the
 *   upload session token). Resolves Cloudflare's `result`, or the whole answer with
 *   envelope: true (for `result_info`). Throws CloudflareError.
 * client.fetchAddress(url, { method, headers, signal, maxBytes }) -> { status, headers, body }
 *   One attempt, no credential, only to a verifyOrigins host. Never follows a redirect.
 * client.close()
 */
function createClient(options = {}) {
  const { token } = options;
  if (typeof token !== 'string' || token.length < 8) throw new Error('A Cloudflare API token is required.');
  const secrets = [token, ...(options.secrets || [])];
  const log = (line) => options.log?.(redact(`cloudflare: ${line}`, secrets));
  const sleep = options.sleep || defaultSleep;
  const now = options.now || Date.now;
  const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
  const network = options.network;
  const agent = new https.Agent({ keepAlive: true, maxSockets: 8 });
  // One pause for every request of this client (see withRetries).
  const pacer = options.pacer || { until: 0 };
  const apiHosts = new Set([API_HOST]);
  const verifyHosts = new Set((options.verifyOrigins || []).map(originOf));
  for (const host of verifyHosts) {
    if (host === API_HOST || host.endsWith('.r2.cloudflarestorage.com')) {
      throw new Error('A verification address cannot be a Cloudflare API or storage host.');
    }
  }

  async function request(method, route, { body, form, bearer, signal, envelope = false, onWait, onSent } = {}) {
    const callSecrets = bearer ? [...secrets, bearer] : secrets;
    if (!METHODS.has(method)) throw fail(callSecrets, { code: 'unexpected', message: `Studio refused the request method ${method}.`, reason: 'refused-request' });
    if (!validRoute(route)) throw fail(callSecrets, { code: 'unexpected', message: 'Studio refused a malformed Cloudflare route.', technical: `route ${route}`, reason: 'refused-request' });
    const url = checkUrl(API_ORIGIN + API_PREFIX + route, apiHosts, callSecrets);
    const headers = { accept: 'application/json', authorization: `Bearer ${bearer || token}` };
    let payload;
    if (body !== undefined && form !== undefined) throw new Error('Give a JSON body or a form, not both.');
    if (body !== undefined) {
      payload = Buffer.from(JSON.stringify(body));
      headers['content-type'] = 'application/json';
    } else if (form !== undefined) {
      const encoded = await encodeForm(form);
      payload = encoded.body;
      headers['content-type'] = encoded.contentType;
    }
    if (payload) headers['content-length'] = String(payload.length);
    const label = routeShape(method, route);
    const started = now();
    const response = await withRetries(
      () => send(url, { method, headers, body: payload, signal, timeoutMs, network, agent, maxBytes: DEFAULT_MAX_BYTES, secrets: callSecrets, onSent }),
      // Both are told: the caller's (e.g. the upload's pacing) and the client's (the panel's progress).
      { sleep, now, signal, onWait: onWait && options.onWait ? (w) => { onWait(w); options.onWait(w); } : onWait || options.onWait, log, label, secrets: callSecrets, pacer },
    );
    log(`${label} -> ${response.status} (${now() - started} ms)`);
    if (response.status >= 300 && response.status < 400) throw redirectError(callSecrets, label, response);
    let json;
    const text = response.body.toString('utf8');
    if (text.trim()) {
      try {
        json = JSON.parse(text);
      } catch {
        json = undefined;
      }
    }
    const errors = Array.isArray(json?.errors) ? json.errors : [];
    const serviceCodes = errors.map((e) => e?.code).filter((c) => c !== undefined);
    const message = errors.map((e) => e?.message).filter(Boolean).join('; ');
    if (response.status >= 400 || json?.success === false) {
      throw answerError(callSecrets, {
        label,
        status: response.status,
        serviceCodes,
        message: message || (json ? '' : text.slice(0, 300)),
        extra: serviceText(response),
      });
    }
    if (text.trim() && json === undefined) {
      throw fail(callSecrets, { code: 'unexpected', message: 'Cloudflare sent an answer Studio could not read.', status: response.status, technical: `${label} -> ${response.status}, not JSON`, reason: 'unreadable' });
    }
    if (envelope) return json ?? null;
    return json ? json.result ?? null : null;
  }

  async function fetchAddress(address, { method = 'GET', headers = {}, signal, maxBytes = DEFAULT_MAX_BYTES } = {}) {
    if (method !== 'GET' && method !== 'HEAD') throw fail(secrets, { code: 'unexpected', message: 'Studio only reads tour addresses.', reason: 'refused-request' });
    const url = checkUrl(address, verifyHosts, secrets);
    const sent = {};
    for (const [name, value] of Object.entries(headers)) {
      if (/^(authorization|cookie|proxy-authorization)$/i.test(name)) continue;
      sent[name.toLowerCase()] = value;
    }
    const label = `${method} ${url.hostname}${url.pathname}`;
    const response = await send(url, { method, headers: sent, signal, timeoutMs, network, agent, maxBytes, secrets });
    log(`${label} -> ${response.status}`);
    if (response.status >= 300 && response.status < 400) throw redirectError(secrets, label, response);
    return response;
  }

  return {
    request,
    fetchAddress,
    close: () => agent.destroy(),
  };
}

module.exports = {
  createClient,
  CloudflareError,
  CODES,
  API_HOST,
  API_ORIGIN,
  API_PREFIX,
  RETRY_WAITS,
  MAX_RATE_WAIT,
  parseRetryAfter,
  // For s3.cjs: the same transport, allow-list, waits and error mapping.
  routeShape,
  internal: { send, withRetries, checkUrl, fail, answerError, redirectError, defaultSleep, stoppedError, DEFAULT_TIMEOUT_MS, DEFAULT_MAX_BYTES },
};
