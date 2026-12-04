'use strict';
// The Cloudflare API client (plan CF3; README 2.2, 2.12, 3.3, 5.4, 5.6 and 8).
//
// Every request Studio makes to Cloudflare goes through this file or through s3.cjs,
// which uses the transport below. What it guarantees:
//   - Requests go only to https://api.cloudflare.com, to the account's R2 host (s3.cjs),
//     and, without any credential, to tour addresses passed in for verification.
//     Any other host is refused before a connection is made. Redirects are never followed.
//   - 429 waits for `retry-after` (a wait over five minutes, or waits adding up to more,
//     becomes `rate-limited`); a 5xx answer, a timeout or a dropped connection is tried
//     again after 1, 2, 4, 8 and 16 seconds, then becomes `no-answer`; any other 4xx is
//     final at once.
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
const RETRY_WAITS = [1, 2, 4, 8, 16]; // seconds, README 2.2
const MAX_RATE_WAIT = 300; // seconds; longer is reported as `rate-limited` (README 5.4)
const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_BYTES = 64 * 1024 * 1024;
const METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']);
const USER_AGENT = '3DGS-Perspectives-Studio';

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

function send(url, { method, headers, body, signal, timeoutMs, network, agent, maxBytes, secrets }) {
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
    const settle = (fn, value) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      fn(value);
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
      res.on('data', (chunk) => {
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
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      settle(reject, networkFault('timeout', `no answer within ${Math.round(timeoutMs / 1000)} s`));
    });
    req.on('error', (error) => settle(reject, networkFault('network', error.code || error.message)));
    function onAbort() {
      req.destroy();
      settle(reject, stoppedError(secrets));
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    if (body && body.length) req.end(body);
    else req.end();
  });
}

// Runs attempt() until it gives a final answer, following README 2.2's waits.
// attempt() resolves { status, headers, body } or rejects with a CloudflareError.
// Returns the final response for any status below 500 other than 429; the caller maps it.
async function withRetries(attempt, { sleep, now, signal, onWait, log, label, secrets, retryNetwork = true }) {
  let serverTries = 0;
  let rateTries = 0;
  let rateWaited = 0;
  for (;;) {
    if (signal?.aborted) throw stoppedError(secrets);
    let response;
    let fault;
    try {
      response = await attempt();
    } catch (error) {
      if (!(error instanceof CloudflareError) || error.code !== 'no-answer' || !retryNetwork) throw error;
      fault = error;
    }
    if (response && response.status === 429) {
      const asked = parseRetryAfter(response.headers['retry-after'], now());
      const wait = asked ?? RETRY_WAITS[Math.min(rateTries, RETRY_WAITS.length - 1)];
      rateTries += 1;
      if (wait > MAX_RATE_WAIT || rateWaited + wait > MAX_RATE_WAIT) {
        throw fail(secrets, {
          code: 'rate-limited',
          message: 'Cloudflare asked Studio to wait before sending more.',
          technical: `${label} -> 429, retry-after ${asked ?? 'absent'} s after ${rateWaited} s of waiting`,
          status: 429,
          retryAfter: wait,
          reason: 'rate',
        });
      }
      rateWaited += wait;
      log(`${label} -> 429; waiting ${wait} s`);
      onWait?.({ seconds: wait, reason: 'rate-limited' });
      await sleep(wait * 1000, signal);
      continue;
    }
    if (fault || response.status >= 500) {
      if (serverTries >= RETRY_WAITS.length) {
        if (fault) throw fault;
        throw fail(secrets, {
          code: 'no-answer',
          message: 'Cloudflare did not answer.',
          technical: `${label} -> ${response.status} after ${serverTries + 1} tries${serviceText(response)}`,
          status: response.status,
          reason: 'server',
        });
      }
      const wait = RETRY_WAITS[serverTries];
      serverTries += 1;
      log(`${label} -> ${fault ? fault.reason : response.status}; trying again in ${wait} s`);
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
 * client.request(method, route, { body, form, bearer, signal, envelope, onWait }) -> result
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
  const apiHosts = new Set([API_HOST]);
  const verifyHosts = new Set((options.verifyOrigins || []).map(originOf));
  for (const host of verifyHosts) {
    if (host === API_HOST || host.endsWith('.r2.cloudflarestorage.com')) {
      throw new Error('A verification address cannot be a Cloudflare API or storage host.');
    }
  }

  async function request(method, route, { body, form, bearer, signal, envelope = false, onWait } = {}) {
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
    const label = `${method} ${route.split('?')[0]}`;
    const started = now();
    const response = await withRetries(
      () => send(url, { method, headers, body: payload, signal, timeoutMs, network, agent, maxBytes: DEFAULT_MAX_BYTES, secrets: callSecrets }),
      { sleep, now, signal, onWait: onWait || options.onWait, log, label, secrets: callSecrets },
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
  internal: { send, withRetries, checkUrl, fail, answerError, redirectError, defaultSleep, stoppedError, DEFAULT_TIMEOUT_MS, DEFAULT_MAX_BYTES },
};
