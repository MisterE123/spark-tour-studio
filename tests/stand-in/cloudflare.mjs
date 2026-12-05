// A stand-in for Cloudflare, for tests only (plan CF3). Nothing here is used by Studio itself.
//
// One HTTPS server on 127.0.0.1 and an ephemeral port answers, by Host header, as:
//   api.cloudflare.com                    the API calls of README 2.2, 2.4, 2.12, 3.3 and 5.6
//   <account>.r2.cloudflarestorage.com    R2's S3 interface, checking every signature
//   <worker>.<subdomain>.workers.dev      a tour address: the live version's files, and
//   any own address attached to a Worker  a path that is no website file runs the version's Worker
//                                         module, if it has one, with its R2 bindings (CF6)
//
// Certificates: a certificate authority is made when the stand-in starts (no external tool,
// no file); a certificate for each requested host name is issued on demand through SNI. Only
// a client given `standIn.network` (its `ca` and `resolve`) trusts it and reaches it.
//
// Switches (inject): make matching requests answer 401, 403, 404, 429 with retry-after, 5xx,
// a redirect, answer slowly, or cut the connection mid-body; see `switches` below.
//
// This imitates what README and Cloudflare's documentation describe. Where Cloudflare's exact
// wording or error number is not documented, the stand-in's own is marked "invented" below.

import https from 'node:https';
import tls from 'node:tls';
import crypto from 'node:crypto';

// ---------------------------------------------------------------------------
// A small DER writer, enough for an X.509 certificate authority and server certificates.

function derLength(n) {
  if (n < 0x80) return Buffer.from([n]);
  const bytes = [];
  for (let v = n; v > 0; v = Math.floor(v / 256)) bytes.unshift(v & 0xff);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
const der = (tag, ...parts) => {
  const body = Buffer.concat(parts.map((p) => (Buffer.isBuffer(p) ? p : Buffer.from(p))));
  return Buffer.concat([Buffer.from([tag]), derLength(body.length), body]);
};
const seq = (...parts) => der(0x30, ...parts);
const set = (...parts) => der(0x31, ...parts);
const explicit = (n, ...parts) => der(0xa0 + n, ...parts);
const octets = (buf) => der(0x04, buf);
const bits = (buf, unused = 0) => der(0x03, Buffer.from([unused]), buf);
const bool = (v) => der(0x01, Buffer.from([v ? 0xff : 0]));
const utf8 = (s) => der(0x0c, Buffer.from(s, 'utf8'));
function integer(buf) {
  let b = Buffer.from(buf);
  while (b.length > 1 && b[0] === 0 && !(b[1] & 0x80)) b = b.subarray(1);
  if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0]), b]);
  return der(0x02, b);
}
function oid(text) {
  const [a, b, ...rest] = text.split('.').map(Number);
  const out = [40 * a + b];
  for (const n of rest) {
    const chunk = [n & 0x7f];
    for (let v = Math.floor(n / 128); v > 0; v = Math.floor(v / 128)) chunk.unshift(0x80 | (v & 0x7f));
    out.push(...chunk);
  }
  return der(0x06, Buffer.from(out));
}
function utcTime(date) {
  const s = date.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z';
  return der(0x17, Buffer.from(s));
}
const name = (cn) => seq(set(seq(oid('2.5.4.3'), utf8(cn))));
const ECDSA_SHA256 = seq(oid('1.2.840.10045.4.3.2'));
const extension = (id, critical, value) => (critical ? seq(oid(id), bool(true), octets(value)) : seq(oid(id), octets(value)));
const pem = (label, buf) => `-----BEGIN ${label}-----\n${buf.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END ${label}-----\n`;

function certificate({ subject, issuer, publicKey, signingKey, ca, hostnames = [], issuerKeyId }) {
  const spki = publicKey.export({ type: 'spki', format: 'der' });
  const keyId = crypto.createHash('sha1').update(spki).digest();
  const serial = crypto.randomBytes(16);
  serial[0] &= 0x7f;
  serial[0] |= 0x01;
  const now = Date.now();
  const extensions = [
    extension('2.5.29.19', true, ca ? seq(bool(true)) : seq()),
    extension('2.5.29.15', true, ca ? bits(Buffer.from([0x06]), 1) : bits(Buffer.from([0x80]), 7)),
    extension('2.5.29.14', false, octets(keyId)),
  ];
  if (issuerKeyId) extensions.push(extension('2.5.29.35', false, seq(der(0x80, issuerKeyId))));
  if (!ca) {
    extensions.push(extension('2.5.29.37', false, seq(oid('1.3.6.1.5.5.7.3.1'))));
    const names = hostnames.map((h) => (/^\d+\.\d+\.\d+\.\d+$/.test(h) ? der(0x87, Buffer.from(h.split('.').map(Number))) : der(0x82, Buffer.from(h))));
    extensions.push(extension('2.5.29.17', false, seq(...names)));
  }
  const tbs = seq(
    explicit(0, integer(Buffer.from([2]))),
    integer(serial),
    ECDSA_SHA256,
    name(issuer),
    seq(utcTime(new Date(now - 86_400_000)), utcTime(new Date(now + 30 * 86_400_000))),
    name(subject),
    spki,
    explicit(3, seq(...extensions)),
  );
  const signature = crypto.sign('sha256', tbs, signingKey);
  return { der: seq(tbs, ECDSA_SHA256, bits(signature)), keyId };
}

export function makeCertificateAuthority() {
  const caKeys = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const caName = 'Stand-in for Cloudflare, tests only';
  const ca = certificate({ subject: caName, issuer: caName, publicKey: caKeys.publicKey, signingKey: caKeys.privateKey, ca: true });
  const caPem = pem('CERTIFICATE', ca.der);
  const contexts = new Map();
  function issue(hostname) {
    const keys = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const leaf = certificate({ subject: hostname, issuer: caName, publicKey: keys.publicKey, signingKey: caKeys.privateKey, hostnames: [hostname], issuerKeyId: ca.keyId });
    return { key: keys.privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: pem('CERTIFICATE', leaf.der) };
  }
  function contextFor(hostname) {
    const key = hostname.toLowerCase();
    if (!contexts.has(key)) contexts.set(key, tls.createSecureContext(issue(key)));
    return contexts.get(key);
  }
  return { caPem, issue, contextFor };
}

// ---------------------------------------------------------------------------
// Helpers

const sha256hex = (data) => crypto.createHash('sha256').update(data).digest('hex');
const md5 = (data) => crypto.createHash('md5').update(data);
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();
const hex = (n) => crypto.randomBytes(n).toString('hex');
const b64url = (data) => Buffer.from(data).toString('base64url');
const uriEncode = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const xmlEscape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const xmlDecode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const iso = (ms) => new Date(ms).toISOString();

function mintJwt(kind) {
  return `${b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64url(JSON.stringify({ kind, sid: hex(8) }))}.${b64url(crypto.randomBytes(24))}`;
}

// multipart/form-data -> [{ name, filename, contentType, body }]
function parseMultipart(contentType, body) {
  const match = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType || '');
  if (!match) return null;
  const boundary = Buffer.from('--' + (match[1] || match[2]));
  const parts = [];
  let start = body.indexOf(boundary);
  while (start !== -1) {
    start += boundary.length;
    if (body.subarray(start, start + 2).toString() === '--') break;
    start += 2; // CRLF
    const end = body.indexOf(boundary, start);
    if (end === -1) break;
    const part = body.subarray(start, end - 2);
    const split = part.indexOf('\r\n\r\n');
    const head = part.subarray(0, split).toString('utf8');
    const disposition = /content-disposition:([^\r\n]*)/i.exec(head)?.[1] || '';
    parts.push({
      name: /\bname="([^"]*)"/i.exec(disposition)?.[1],
      filename: /\bfilename="([^"]*)"/i.exec(disposition)?.[1],
      contentType: /content-type:\s*([^\r\n]*)/i.exec(head)?.[1]?.trim(),
      body: part.subarray(split + 4),
    });
    start = end;
  }
  return parts;
}

function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header || '');
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start;
  let end;
  if (m[1] === '') {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start > end || start >= size) return 'unsatisfiable';
  return { start, end };
}

// workers_routes: Zone > Workers Routes > Edit. Cloudflare's Workers authorization page (read 5 December 2026) asks
// for it, on the zone, to add or remove a Custom Domain; tokens made by Studio 1.27.0 do not have it.
const PERMISSIONS = ['workers_scripts', 'workers_r2', 'account_settings', 'workers_routes'];

// ---------------------------------------------------------------------------

/**
 * startStandIn(options) -> Promise<standIn>
 *   options.minPartSize   smallest non-final multipart part (default 5 MiB, as R2)
 *   options.bucketFiles   most hashes per upload bucket in an upload session (default 10)
 *
 * standIn.network        pass to createClient / createS3 as `network`
 * standIn.addAccount({ id, name, subdomain, r2Enabled, plan, workerLimit, fileLimit, zones, dnsRecords, requireModule })
 *                        zones: domain names on Cloudflare in this account; dnsRecords: hostnames that already
 *                        have a DNS record of the owner's (an attach there is refused, as Cloudflare documents
 *                        for a CNAME record)
 * standIn.ownAddressesWait  true: an attached own address answers 525 until standIn.readyDomain(hostname),
 *                        as a hostname whose certificate Cloudflare is still issuing (K25). Default false.
 * standIn.addToken({ value, id, kind: 'account'|'user', accounts: [id], permissions, status })
 * standIn.accounts, standIn.tokens        the state, readable and changeable by tests
 * standIn.requests       every request: { method, host, path, query, authorization, status }
 * standIn.foreignWrites  every write that reached an existing Worker without Studio's tag
 *                        (`3dgs-studio`): { method, path, name }. guardForeignWrites(standIn, test)
 *                        fails any test that leaves an entry here.
 * standIn.inject(match, action, { times })  and the named switches in standIn.switches
 * standIn.advanceClock(ms), standIn.now()
 * standIn.tourHost(accountId, workerName)  the workers.dev host name of a Worker
 * standIn.signaturesChecked  count of S3 requests whose signature was verified
 * standIn.close()
 */
export async function startStandIn(options = {}) {
  const authority = makeCertificateAuthority();
  const minPartSize = options.minPartSize ?? 5 * 1024 * 1024;
  const bucketFiles = options.bucketFiles ?? 10;
  let clockOffset = 0;
  const now = () => Date.now() + clockOffset;

  const accounts = new Map();
  const domainReady = new Map(); // domain id -> whether its address answers yet
  const ownWait = { on: false };
  const tokens = new Map(); // value -> token
  const sessions = new Map(); // upload session jwt -> session
  const completions = new Map(); // completion jwt -> { accountId, script, manifest, expires }
  const requests = [];
  const foreignWrites = [];
  const uploads = []; // every asset upload request: { accountId, script, hashes, bytes }
  const rules = [];
  const bodyRules = [];
  const timers = new Set();
  let signaturesChecked = 0;

  function addAccount(spec = {}) {
    const id = spec.id || hex(16);
    const account = {
      id,
      name: spec.name || `Account ${id.slice(0, 4)}`,
      subdomain: spec.subdomain ?? null,
      r2Enabled: spec.r2Enabled ?? true,
      plan: spec.plan || 'free',
      workerLimit: spec.workerLimit ?? (spec.plan === 'paid' ? 500 : 100),
      fileLimit: spec.fileLimit ?? (spec.plan === 'paid' ? 100_000 : 20_000),
      requireModule: spec.requireModule ?? false,
      zones: (spec.zones || []).map((z) => ({ id: hex(16), name: z })),
      dnsRecords: new Set((spec.dnsRecords || []).map((h) => h.toLowerCase())),
      scripts: new Map(),
      assetStores: new Map(), // worker name -> Map(hash -> { body, contentType })
      // Files uploaded through a session for a name that holds no Worker yet. The trial made a session
      // before the Worker existed, so Cloudflare accepts that; what it does with the files is not
      // documented. Here they become the Worker's only when an upload with that session's completion
      // token creates it, and they never become another Worker's (invented, the safe reading).
      pendingStores: new Map(), // worker name -> Map(hash -> { body, contentType })
      domains: new Map(),
      buckets: new Map(),
    };
    accounts.set(id, account);
    return account;
  }

  function addToken(spec = {}) {
    const token = {
      value: spec.value || `cfut_${crypto.randomBytes(30).toString('base64url')}`,
      id: spec.id || hex(16),
      kind: spec.kind || 'account',
      accounts: spec.accounts || [...accounts.keys()].slice(0, 1),
      permissions: new Set(spec.permissions || PERMISSIONS),
      status: spec.status || 'active',
    };
    tokens.set(token.value, token);
    return token;
  }

  function newScript(name) {
    const t = now();
    return { name, tags: [], createdOn: t, modifiedOn: t, subdomain: { enabled: false, previews_enabled: true }, versions: [], deployments: [] };
  }

  // A Worker made by other software, straight into the state (no request, so nothing is recorded):
  // one version with a module, deployed. For tests of what Studio does when such a Worker exists.
  function addWorker(accountId, name, { tags = [], source = 'export default { fetch() { return new Response("not a tour"); } };' } = {}) {
    const account = accounts.get(accountId);
    const s = newScript(name);
    s.tags = [...tags];
    const version = { id: crypto.randomUUID(), number: 1, createdOn: now(), annotations: {}, bindings: [], assets: null, hasModule: true, mainModule: 'w.js', modules: [{ name: 'w.js', filename: 'w.js', body: Buffer.from(source) }] };
    s.versions.push(version);
    s.deployments.push({ id: crypto.randomUUID(), createdOn: now(), source: 'api', strategy: 'percentage', versions: [{ version_id: version.id, percentage: 100 }], annotations: {} });
    account.scripts.set(name, s);
    return s;
  }

  // ----- switches ---------------------------------------------------------

  function matches(match = {}, req, url) {
    if (match.method && match.method !== req.method) return false;
    const host = (req.headers.host || '').split(':')[0];
    if (match.host && !(match.host instanceof RegExp ? match.host.test(host) : match.host === host)) return false;
    if (match.path && !(match.path instanceof RegExp ? match.path.test(url.pathname) : match.path === url.pathname)) return false;
    if (match.query && !match.query.test(url.search)) return false;
    return true;
  }
  function inject(match, action, { times = 1 } = {}) {
    const rule = { match, action, times };
    rules.push(rule);
    return rule;
  }
  const switches = {
    answer: (status, match, times = 1, body) => inject(match, { status, body }, { times }),
    unauthorized: (match, times = 1) => inject(match, { status: 401, body: { code: 10000, message: 'Authentication error' } }, { times }),
    forbidden: (match, times = 1) => inject(match, { status: 403, body: { code: 10000, message: 'Authentication error' } }, { times }),
    notFound: (match, times = 1) => inject(match, { status: 404, body: { code: 10007, message: 'This Worker does not exist on your account.' } }, { times }),
    rateLimit: (seconds, match, times = 1) => inject(match, { status: 429, retryAfter: seconds, body: { code: 971, message: 'Please wait and consider throttling your request speed' } }, { times }),
    serverError: (match, times = 1, status = 500) => inject(match, { status, body: { code: 10013, message: 'An unknown error has occurred' } }, { times }),
    slow: (ms, match, times = 1) => inject(match, { delayMs: ms }, { times }),
    cut: (match, times = 1, afterBytes = 10) => inject(match, { cutAfterBytes: afterBytes }, { times }),
    redirect: (location, match, times = 1) => inject(match, { status: 302, location }, { times }),
    // Answers with an error that repeats the request's Authorization header and its body,
    // as a careless server might: for the tests that grep for a planted token.
    echo: (status, match, times = 1) => inject(match, { status, echo: true }, { times }),
    // Carries the request out, then drops the connection instead of answering (an answer lost).
    dropAnswer: (match, times = 1) => inject(match, { dropAnswer: true }, { times }),
    // Runs fn (may be async, may call the stand-in) just before the matching request is handled:
    // something else changing the account in the middle of a publish.
    before: (fn, match, times = 1) => inject(match, { before: fn }, { times }),
    // Runs fn (synchronously) right after the matching request has been answered.
    after: (fn, match, times = 1) => inject(match, { after: fn }, { times }),
    // Bodies: Cloudflare reads the request body at `bytesPerSecond` (a slow uplink, as seen from the far end),
    // or drops the connection after `afterBytes` of it (a connection lost mid-upload).
    slowBody: (bytesPerSecond, match, times = 1) => bodyRules.push({ match, times, bytesPerSecond }),
    dropBody: (afterBytes, match, times = 1) => bodyRules.push({ match, times, dropAfterBytes: afterBytes }),
    // For `forMs` from now, every `every`-th matching request answers 429 with retry-after `seconds`
    // (Cloudflare's per-account limit over minutes, met by a publish of thousands of files).
    rateLimitShare: (seconds, match, { every = 2, forMs = 60_000 } = {}) => inject(match, { status: 429, retryAfter: seconds, body: { code: 971, message: 'Please wait and consider throttling your request speed' }, every, until: now() + forMs, seen: 0 }, { times: Infinity }),
    clear: () => { rules.splice(0); bodyRules.splice(0); },
  };

  // ----- answers ----------------------------------------------------------

  function finish(res, status, headers, body) {
    res.statusCode = status;
    for (const [k, v] of Object.entries(headers || {})) if (v !== undefined) res.setHeader(k, v);
    res.log.status = status;
    res.end(body);
  }
  const sendJson = (res, status, value, headers = {}) => finish(res, status, { 'content-type': 'application/json', ...headers }, JSON.stringify(value));
  const ok = (res, result, status = 200, extra = {}) => sendJson(res, status, { success: true, errors: [], messages: [], result, ...extra });
  const err = (res, status, code, message) => sendJson(res, status, { success: false, errors: [{ code, message }], messages: [], result: null });
  const s3err = (res, status, code, message, extra = '') => finish(res, status, { 'content-type': 'application/xml' },
    res.req.method === 'HEAD' ? undefined : `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${xmlEscape(message)}</Message>${extra}</Error>`);
  const xml = (res, body, status = 200, headers = {}) => finish(res, status, { 'content-type': 'application/xml', ...headers }, `<?xml version="1.0" encoding="UTF-8"?>${body}`);

  function later(ms, fn) {
    const timer = setTimeout(() => {
      timers.delete(timer);
      fn();
    }, ms);
    timers.add(timer);
  }

  function applyRule(rule, req, res, body, url, proceed) {
    const { action } = rule;
    const act = () => {
      if (res.destroyed || res.writableEnded) return;
      if (action.dropAnswer) {
        // The request is carried out, then the connection drops before the answer arrives.
        res.end = () => {
          res.log.status = 'dropped';
          res.socket?.destroy();
        };
        return proceed();
      }
      if (action.cutAfterBytes !== undefined) {
        const filler = Buffer.from(JSON.stringify({ success: true, result: { filler: 'x'.repeat(4096) } }));
        res.statusCode = action.status || 200;
        res.log.status = `${res.statusCode} cut`;
        res.setHeader('content-type', 'application/json');
        res.setHeader('content-length', String(filler.length));
        res.write(filler.subarray(0, action.cutAfterBytes));
        later(20, () => res.socket?.destroy());
        return;
      }
      if (action.after) {
        proceed();
        return action.after();
      }
      if (action.before) {
        // Something else happens on the account just before this request is handled (a race).
        return Promise.resolve().then(action.before).then(() => (action.status === undefined ? proceed() : finish(res, action.status, {}, '')), (error) => err(res, 500, 10013, `stand-in fault: ${error.message}`));
      }
      if (action.status === undefined) return proceed();
      const headers = { ...(action.headers || {}) };
      if (action.retryAfter !== undefined) headers['retry-after'] = String(action.retryAfter);
      if (action.location) headers.location = action.location;
      headers['cf-ray'] = `${hex(8)}-STANDIN`;
      if (action.echo) {
        const said = `You sent ${req.headers.authorization || ''} with ${body.toString('utf8').slice(0, 500)} to ${url.pathname}${url.search}`;
        if (req.headers.host?.endsWith('.r2.cloudflarestorage.com')) {
          // Also repeats the secret key it holds for that access key, broken in two (each half too
          // short to look like a token): a planted copy of the derived secret (plan CF6).
          const keyId = /Credential=([^/]+)/.exec(req.headers.authorization || '')?.[1] || '';
          const owner = [...tokens.values()].find((t) => t.id === keyId);
          const secret = owner ? sha256hex(owner.value) : '';
          return s3err(res, action.status, 'AccessDenied', `${said} (secret ${secret.slice(0, 30)} ${secret.slice(30)})`, `<AWSAccessKeyId>${keyId}</AWSAccessKeyId>`);
        }
        return sendJson(res, action.status, { success: false, errors: [{ code: 10000, message: said }], messages: [], result: null }, headers);
      }
      const b = action.body;
      if (b === undefined || action.status === 302) return finish(res, action.status, headers, '');
      if (typeof b === 'string') return finish(res, action.status, headers, b);
      return sendJson(res, action.status, { success: false, errors: [b], messages: [], result: null }, headers);
    };
    if (action.delayMs) later(action.delayMs, act);
    else act();
  }

  // ----- the server ------------------------------------------------------

  const server = https.createServer({
    SNICallback: (servername, callback) => callback(null, authority.contextFor(servername)),
    ...authority.issue('localhost'),
  }, (req, res) => {
    const chunks = [];
    const early = new URL(req.url, 'https://stand-in');
    const bodyRule = bodyRules.find((r) => r.times > 0 && matches(r.match, req, early));
    if (bodyRule) bodyRule.times -= 1;
    let received = 0;
    req.on('data', (c) => {
      chunks.push(c);
      received += c.length;
      if (bodyRule?.dropAfterBytes !== undefined && received >= bodyRule.dropAfterBytes) {
        requests.push({ method: req.method, host: (req.headers.host || '').split(':')[0], path: early.pathname, query: early.search, status: 'dropped mid-body' });
        req.socket.destroy();
        return;
      }
      if (bodyRule?.bytesPerSecond) {
        req.pause();
        later(Math.ceil((c.length / bodyRule.bytesPerSecond) * 1000), () => req.resume());
      }
    });
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const url = new URL(req.url, 'https://stand-in');
      const host = (req.headers.host || '').split(':')[0].toLowerCase();
      res.log = { method: req.method, host, path: url.pathname, query: url.search, authorization: req.headers.authorization, status: undefined };
      res.req = req;
      requests.push(res.log);
      // A shared 429 applies to every `every`-th matching request while it lasts; the others pass.
      const rule = rules.find((r) => r.times > 0 && matches(r.match, req, url) && (!r.action.every || (now() < r.action.until && (r.action.seen++ % r.action.every) === 0)));
      const proceed = () => route(req, res, body, url, host);
      if (rule) {
        rule.times -= 1;
        return applyRule(rule, req, res, body, url, proceed);
      }
      proceed();
    });
  });

  function route(req, res, body, url, host) {
    try {
      if (host === 'api.cloudflare.com') return api(req, res, body, url);
      if (host.endsWith('.r2.cloudflarestorage.com')) return s3(req, res, body, url, host);
      return tour(req, res, url, host);
    } catch (error) {
      return err(res, 500, 10013, `stand-in fault: ${error.message}`);
    }
  }

  // ----- api.cloudflare.com ------------------------------------------------

  const API_ROUTES = [];
  const on = (method, pattern, permission, handler) => API_ROUTES.push({ method, pattern, permission, handler });

  function api(req, res, body, url) {
    if (!url.pathname.startsWith('/client/v4/')) return err(res, 404, 7000, 'No route for that URI');
    const path = url.pathname.slice('/client/v4'.length);
    const bearer = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
    for (const r of API_ROUTES) {
      if (r.method !== req.method) continue;
      const m = r.pattern.exec(path);
      if (!m) continue;
      const ctx = { req, res, body, url, params: m.slice(1).map(decodeURIComponent), bearer };
      if (r.permission === 'session') return r.handler(ctx);
      const token = bearer && tokens.get(bearer);
      // An expired token is refused on every route, as a revoked one is (CF2 wiring).
      if (!token || token.status !== 'active' || (token.expiresOn && Date.parse(token.expiresOn) <= now())) {
        if (path === '/user/tokens/verify' || /\/tokens\/verify$/.test(path)) return err(res, 401, 1000, 'Invalid API Token');
        return err(res, 401, 10000, 'Authentication error');
      }
      ctx.token = token;
      const accountId = /^\/accounts\/([^/]+)/.exec(path)?.[1];
      if (accountId) {
        ctx.account = accounts.get(accountId);
        if (!ctx.account || !token.accounts.includes(accountId)) return err(res, 403, 9109, 'Unauthorized to access requested resource');
      }
      if (r.permission && !token.permissions.has(r.permission)) return err(res, 403, 10000, 'Authentication error');
      if (r.permission === 'workers_r2' && !ctx.account.r2Enabled) return err(res, 403, 10042, 'Please enable R2 through the Cloudflare Dashboard.');
      noteForeignWrite(ctx, path);
      return r.handler(ctx);
    }
    return err(res, 404, 7003, 'Could not route to ' + path + ', perhaps your object identifier is invalid?');
  }

  // A write (anything but GET) to an existing Worker that lacks Studio's tag, recorded for
  // guardForeignWrites. An upload session counts: it is made against that Worker's name.
  function noteForeignWrite(ctx, path) {
    if (ctx.req.method === 'GET' || !ctx.account) return;
    const name = /^\/accounts\/[^/]+\/workers\/scripts\/([^/]+)/.exec(path)?.[1];
    if (!name) return;
    const s = ctx.account.scripts.get(decodeURIComponent(name));
    if (s && !s.tags.includes('3dgs-studio')) foreignWrites.push({ method: ctx.req.method, path, name: s.name });
  }

  const json = (ctx) => {
    try {
      return JSON.parse(ctx.body.toString('utf8') || '{}');
    } catch {
      return null;
    }
  };
  const script = (ctx, name) => ctx.account.scripts.get(name);
  // What a Worker upload answers. The list of Workers uses listView: the API reference does not say
  // that List Workers returns tags, so the stand-in leaves them out and Studio may not rely on them.
  const scriptView = (s) => ({
    id: s.name,
    tags: s.tags,
    created_on: iso(s.createdOn),
    modified_on: iso(s.modifiedOn),
    has_assets: s.versions.some((v) => v.assets),
    has_modules: s.versions.some((v) => v.hasModule),
  });
  // Cloudflare's API reference (cloudflare/api-schemas, workers_version-item-short and -full): List Versions and
  // Get Version Detail under /workers/scripts/{name}/versions give id, number and metadata (with the author's
  // e-mail address), and the detail adds resources; neither lists the annotations set on upload. The newer
  // /workers/workers/{name}/versions list (workers_Version) has them. The stand-in answers the same way;
  // options.annotationsInList puts them back in the older list, as the stand-in used to.
  const versionView = (v) => ({
    id: v.id,
    number: v.number,
    metadata: { author_email: 'author@example.invalid', author_id: 'a0', created_on: iso(v.createdOn), modified_on: iso(v.createdOn), source: 'api', hasPreview: false },
    ...(options.annotationsInList ? { annotations: v.annotations } : {}),
    resources: { bindings: v.bindings, script: { has_assets: !!v.assets, has_modules: v.hasModule } },
  });
  const newerVersionView = (v) => ({
    id: v.id, number: v.number, created_on: iso(v.createdOn), author_email: 'author@example.invalid', source: 'api',
    annotations: { ...v.annotations, 'workers/triggered_by': 'upload' }, bindings: v.bindings, main_module: v.mainModule,
  });
  const liveVersion = (s) => {
    const d = s.deployments.at(-1);
    if (!d) return null;
    const top = [...d.versions].sort((a, b) => b.percentage - a.percentage)[0];
    return s.versions.find((v) => v.id === top.version_id) || null;
  };

  // ----- CF2 token verification (begin) ------------------------------------
  // Registered before the verify routes below, so these answer first. They add what
  // Cloudflare's verify answer documents beyond { id, status }: `expires_on` and
  // `not_before` when the token has them. A test gives a token an expiry by setting
  // `token.expiresOn` (an ISO time); once the stand-in's clock passes it, verify refuses
  // the token as Cloudflare refuses an expired one (the exact answer Cloudflare gives for
  // an expired token was not seen; the client treats it like any refusal). Revoking is
  // `token.status = 'disabled'`, which the existing check refuses on every route.
  const cf2VerifyAnswer = (ctx) => {
    const t = ctx.token;
    if (t.expiresOn && Date.parse(t.expiresOn) <= now()) return err(ctx.res, 401, 1000, 'Invalid API Token');
    ok(ctx.res, {
      id: t.id,
      status: 'active',
      ...(t.expiresOn ? { expires_on: t.expiresOn } : {}),
      ...(t.notBefore ? { not_before: t.notBefore } : {}),
    });
  };
  on('GET', /^\/user\/tokens\/verify$/, null, (ctx) => {
    if (ctx.token.kind !== 'user') return err(ctx.res, 401, 1000, 'Invalid API Token');
    cf2VerifyAnswer(ctx);
  });
  on('GET', /^\/accounts\/([^/]+)\/tokens\/verify$/, null, (ctx) => {
    if (ctx.token.kind !== 'account') return err(ctx.res, 401, 1000, 'Invalid API Token');
    cf2VerifyAnswer(ctx);
  });
  // ----- CF2 token verification (end) --------------------------------------

  // Tokens and accounts
  on('GET', /^\/user\/tokens\/verify$/, null, (ctx) => {
    if (ctx.token.kind !== 'user') return err(ctx.res, 401, 1000, 'Invalid API Token');
    ok(ctx.res, { id: ctx.token.id, status: 'active' });
  });
  on('GET', /^\/accounts\/([^/]+)\/tokens\/verify$/, null, (ctx) => {
    if (ctx.token.kind !== 'account') return err(ctx.res, 401, 1000, 'Invalid API Token');
    ok(ctx.res, { id: ctx.token.id, status: 'active' });
  });
  on('GET', /^\/accounts$/, 'account_settings', (ctx) => {
    const list = ctx.token.accounts.map((id) => accounts.get(id)).filter(Boolean).map((a) => ({ id: a.id, name: a.name, type: 'standard' }));
    ok(ctx.res, list, 200, { result_info: { page: 1, per_page: 20, count: list.length, total_count: list.length } });
  });
  on('GET', /^\/accounts\/([^/]+)$/, 'account_settings', (ctx) => ok(ctx.res, { id: ctx.account.id, name: ctx.account.name, type: 'standard' }));

  // The account's workers.dev name
  on('GET', /^\/accounts\/([^/]+)\/workers\/subdomain$/, 'workers_scripts', (ctx) => {
    if (!ctx.account.subdomain) return err(ctx.res, 404, 10007, 'This account does not have a workers.dev subdomain.'); // invented wording
    ok(ctx.res, { subdomain: ctx.account.subdomain });
  });
  on('PUT', /^\/accounts\/([^/]+)\/workers\/subdomain$/, 'workers_scripts', (ctx) => {
    const wanted = json(ctx)?.subdomain;
    if (!/^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/.test(wanted || '')) return err(ctx.res, 400, 10034, 'Invalid subdomain.'); // invented
    if ([...accounts.values()].some((a) => a !== ctx.account && a.subdomain === wanted)) return err(ctx.res, 409, 10036, 'Subdomain unavailable.'); // invented
    ctx.account.subdomain = wanted;
    ok(ctx.res, { subdomain: wanted });
  });

  // Workers
  on('GET', /^\/accounts\/([^/]+)\/workers\/scripts$/, 'workers_scripts', (ctx) => {
    let list = [...ctx.account.scripts.values()];
    const filter = ctx.url.searchParams.get('tags');
    if (filter) {
      for (const term of filter.split(',')) {
        const [tag, want = 'yes'] = term.split(':');
        list = list.filter((s) => s.tags.includes(tag) === (want !== 'no'));
      }
    }
    ok(ctx.res, list.map((s) => {
      const { tags, ...view } = scriptView(s);
      void tags;
      return view;
    }));
  });

  function readMetadata(ctx) {
    const parts = parseMultipart(ctx.req.headers['content-type'], ctx.body);
    if (!parts) return { error: 'expected multipart/form-data' };
    const metaPart = parts.find((p) => p.name === 'metadata');
    if (!metaPart) return { error: 'missing metadata part' };
    let metadata;
    try {
      metadata = JSON.parse(metaPart.body.toString('utf8'));
    } catch {
      return { error: 'metadata is not JSON' };
    }
    const modules = parts.filter((p) => p.name !== 'metadata');
    return { metadata, modules };
  }

  // Builds a version from upload metadata; returns { version } or { status, code, message }.
  function buildVersion(ctx, name, metadata, modules, previous) {
    const hasModule = !!metadata.main_module && modules.some((p) => p.name === metadata.main_module || p.filename === metadata.main_module);
    if (metadata.main_module && !hasModule) return { status: 400, code: 10021, message: `main_module ${metadata.main_module} was not uploaded` };
    let assets = null;
    if (metadata.assets?.jwt) {
      const done = completions.get(metadata.assets.jwt);
      if (!done || done.accountId !== ctx.account.id || done.script !== name) return { status: 400, code: 10200, message: 'Invalid assets completion token' }; // invented
      if (done.expires < now()) return { status: 400, code: 10201, message: 'Assets completion token expired' }; // invented
      assets = { manifest: done.manifest, config: metadata.assets.config || {} };
    } else if (metadata.keep_assets && previous?.assets) {
      assets = previous.assets;
    }
    if (!hasModule && !assets) return { status: 400, code: 10021, message: 'No modules or assets were uploaded' };
    if (!hasModule && ctx.account.requireModule) return { status: 400, code: 10021, message: 'No modules were uploaded' };
    const s = ctx.account.scripts.get(name);
    return {
      version: {
        id: crypto.randomUUID(),
        number: (s?.versions.length || 0) + 1,
        createdOn: now(),
        annotations: metadata.annotations || {},
        bindings: metadata.bindings || [],
        assets,
        hasModule,
        mainModule: hasModule ? metadata.main_module : '',
        modules: modules.map((p) => ({ name: p.name, filename: p.filename, body: p.body })),
      },
    };
  }

  // Upload a Worker: creates it if absent, makes a version and deploys it.
  on('PUT', /^\/accounts\/([^/]+)\/workers\/scripts\/([^/]+)$/, 'workers_scripts', (ctx) => {
    const [, name] = ctx.params;
    const read = readMetadata(ctx);
    if (read.error) return err(ctx.res, 400, 10021, read.error);
    const existing = ctx.account.scripts.get(name);
    if (!existing && ctx.account.scripts.size >= ctx.account.workerLimit) {
      return err(ctx.res, 400, 10037, `You have exceeded the limit of ${ctx.account.workerLimit} Workers on your account.`); // invented wording and number
    }
    const built = buildVersion(ctx, name, read.metadata, read.modules, existing && liveVersion(existing));
    if (built.status) return err(ctx.res, built.status, built.code, built.message);
    const s = existing || newScript(name);
    if (!existing) {
      // A new Worker takes the files uploaded for its name only through that upload's own session.
      const pending = ctx.account.pendingStores.get(name);
      const done = read.metadata.assets?.jwt && completions.get(read.metadata.assets.jwt);
      if (pending && done?.pending) ctx.account.assetStores.set(name, pending);
      ctx.account.pendingStores.delete(name);
    }
    ctx.account.scripts.set(name, s);
    if (Array.isArray(read.metadata.tags)) s.tags = [...read.metadata.tags];
    s.modifiedOn = now();
    s.versions.push(built.version);
    s.deployments.push({ id: crypto.randomUUID(), createdOn: now(), source: 'api', strategy: 'percentage', versions: [{ version_id: built.version.id, percentage: 100 }], annotations: {} });
    ok(ctx.res, scriptView(s));
  });

  on('DELETE', /^\/accounts\/([^/]+)\/workers\/scripts\/([^/]+)$/, 'workers_scripts', (ctx) => {
    const [, name] = ctx.params;
    if (!script(ctx, name)) return err(ctx.res, 404, 10007, 'This Worker does not exist on your account.');
    ctx.account.scripts.delete(name);
    ctx.account.assetStores.delete(name);
    for (const [id, d] of ctx.account.domains) if (d.service === name) ctx.account.domains.delete(id);
    ok(ctx.res, null);
  });

  on('GET', /^\/accounts\/([^/]+)\/workers\/scripts\/([^/]+)\/settings$/, 'workers_scripts', (ctx) => {
    const s = script(ctx, ctx.params[1]);
    if (!s) return err(ctx.res, 404, 10007, 'This Worker does not exist on your account.');
    ok(ctx.res, { tags: s.tags, bindings: liveVersion(s)?.bindings || [], compatibility_date: '2026-12-01' });
  });
  on('PATCH', /^\/accounts\/([^/]+)\/workers\/scripts\/([^/]+)\/settings$/, 'workers_scripts', (ctx) => {
    const s = script(ctx, ctx.params[1]);
    if (!s) return err(ctx.res, 404, 10007, 'This Worker does not exist on your account.');
    let settings = json(ctx);
    const parts = parseMultipart(ctx.req.headers['content-type'], ctx.body);
    if (parts) settings = JSON.parse(parts.find((p) => p.name === 'settings')?.body.toString('utf8') || '{}');
    if (!settings) return err(ctx.res, 400, 10021, 'settings are not JSON');
    if (Array.isArray(settings.tags)) s.tags = [...settings.tags];
    ok(ctx.res, { tags: s.tags });
  });

  on('GET', /^\/accounts\/([^/]+)\/workers\/scripts\/([^/]+)\/subdomain$/, 'workers_scripts', (ctx) => {
    const s = script(ctx, ctx.params[1]);
    if (!s) return err(ctx.res, 404, 10007, 'This Worker does not exist on your account.');
    ok(ctx.res, s.subdomain);
  });
  on('POST', /^\/accounts\/([^/]+)\/workers\/scripts\/([^/]+)\/subdomain$/, 'workers_scripts', (ctx) => {
    const s = script(ctx, ctx.params[1]);
    if (!s) return err(ctx.res, 404, 10007, 'This Worker does not exist on your account.');
    const wanted = json(ctx);
    if (!wanted || typeof wanted.enabled !== 'boolean') return err(ctx.res, 400, 10021, 'enabled must be true or false');
    s.subdomain = { enabled: wanted.enabled, previews_enabled: typeof wanted.previews_enabled === 'boolean' ? wanted.previews_enabled : s.subdomain.previews_enabled };
    ok(ctx.res, s.subdomain);
  });

  // Versions and deployments
  on('POST', /^\/accounts\/([^/]+)\/workers\/scripts\/([^/]+)\/versions$/, 'workers_scripts', (ctx) => {
    const [, name] = ctx.params;
    const s = script(ctx, name);
    if (!s) return err(ctx.res, 404, 10007, 'This Worker does not exist on your account.');
    const read = readMetadata(ctx);
    if (read.error) return err(ctx.res, 400, 10021, read.error);
    const built = buildVersion(ctx, name, read.metadata, read.modules, liveVersion(s));
    if (built.status) return err(ctx.res, built.status, built.code, built.message);
    s.versions.push(built.version);
    s.modifiedOn = now();
    ok(ctx.res, versionView(built.version));
  });
  on('GET', /^\/accounts\/([^/]+)\/workers\/scripts\/([^/]+)\/versions$/, 'workers_scripts', (ctx) => {
    const s = script(ctx, ctx.params[1]);
    if (!s) return err(ctx.res, 404, 10007, 'This Worker does not exist on your account.');
    ok(ctx.res, { items: [...s.versions].reverse().map(versionView) });
  });
  on('GET', /^\/accounts\/([^/]+)\/workers\/workers\/([^/]+)\/versions$/, 'workers_scripts', (ctx) => {
    const s = script(ctx, decodeURIComponent(ctx.params[1]));
    if (!s) return err(ctx.res, 404, 10007, 'This Worker does not exist on your account.');
    const per = Math.min(100, Number(ctx.url.searchParams.get('per_page')) || 10), page = Math.max(1, Number(ctx.url.searchParams.get('page')) || 1);
    ok(ctx.res, [...s.versions].reverse().slice((page - 1) * per, page * per).map(newerVersionView));
  });
  on('GET', /^\/accounts\/([^/]+)\/workers\/scripts\/([^/]+)\/versions\/([^/]+)$/, 'workers_scripts', (ctx) => {
    const s = script(ctx, ctx.params[1]);
    const v = s?.versions.find((x) => x.id === ctx.params[2]);
    if (!v) return err(ctx.res, 404, 10220, 'Version not found.'); // invented
    ok(ctx.res, versionView(v));
  });
  on('DELETE', /^\/accounts\/([^/]+)\/workers\/scripts\/([^/]+)\/versions\/([^/]+)$/, 'workers_scripts', (ctx) => {
    const s = script(ctx, ctx.params[1]);
    const v = s?.versions.find((x) => x.id === ctx.params[2]);
    if (!v) return err(ctx.res, 404, 10220, 'Version not found.'); // invented
    if (liveVersion(s) === v) return err(ctx.res, 400, 10221, 'The version is deployed and cannot be deleted.'); // invented
    s.versions.splice(s.versions.indexOf(v), 1);
    ok(ctx.res, null);
  });
  on('POST', /^\/accounts\/([^/]+)\/workers\/scripts\/([^/]+)\/deployments$/, 'workers_scripts', (ctx) => {
    const s = script(ctx, ctx.params[1]);
    if (!s) return err(ctx.res, 404, 10007, 'This Worker does not exist on your account.');
    const wanted = json(ctx);
    const list = wanted?.versions;
    if (!Array.isArray(list) || !list.length) return err(ctx.res, 400, 10021, 'versions are required');
    if (list.reduce((t, v) => t + Number(v.percentage), 0) !== 100) return err(ctx.res, 400, 10021, 'percentages must add up to 100');
    if (list.some((v) => !s.versions.some((x) => x.id === v.version_id))) return err(ctx.res, 400, 10220, 'Version not found.');
    const deployment = { id: crypto.randomUUID(), createdOn: now(), source: 'api', strategy: wanted.strategy || 'percentage', versions: list.map((v) => ({ version_id: v.version_id, percentage: Number(v.percentage) })), annotations: wanted.annotations || {} };
    s.deployments.push(deployment);
    ok(ctx.res, { ...deployment, created_on: iso(deployment.createdOn) });
  });
  on('GET', /^\/accounts\/([^/]+)\/workers\/scripts\/([^/]+)\/deployments$/, 'workers_scripts', (ctx) => {
    const s = script(ctx, ctx.params[1]);
    if (!s) return err(ctx.res, 404, 10007, 'This Worker does not exist on your account.');
    ok(ctx.res, { deployments: [...s.deployments].reverse().map((d) => ({ ...d, created_on: iso(d.createdOn) })) });
  });

  // Website files: the upload session and its buckets (README 2.2)
  on('POST', /^\/accounts\/([^/]+)\/workers\/scripts\/([^/]+)\/assets-upload-session$/, 'workers_scripts', (ctx) => {
    const [, name] = ctx.params;
    const manifest = json(ctx)?.manifest;
    if (!manifest || typeof manifest !== 'object') return err(ctx.res, 400, 10021, 'manifest is required');
    const entries = Object.entries(manifest);
    if (entries.length > ctx.account.fileLimit) {
      return err(ctx.res, 400, 10202, `Too many assets: ${entries.length} files exceed the limit of ${ctx.account.fileLimit} files.`); // invented wording
    }
    for (const [path, entry] of entries) {
      if (!path.startsWith('/') || !/^[0-9a-f]{32}$/.test(entry?.hash || '') || !Number.isInteger(entry?.size)) {
        return err(ctx.res, 400, 10021, `invalid manifest entry ${path}`);
      }
      if (entry.size > 25 * 1024 * 1024) return err(ctx.res, 400, 10203, `Asset ${path} is over 25 MiB.`); // invented
    }
    // A name that holds no Worker yet keeps its files apart until a Worker is made with them.
    const pending = !ctx.account.scripts.has(name);
    const stores = pending ? ctx.account.pendingStores : ctx.account.assetStores;
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    const missing = [...new Set(entries.map(([, e]) => e.hash))].filter((h) => !store.has(h));
    const buckets = [];
    for (let i = 0; i < missing.length; i += bucketFiles) buckets.push(missing.slice(i, i + bucketFiles));
    const expires = now() + 3_600_000;
    if (!missing.length) {
      const jwt = mintJwt('completion');
      completions.set(jwt, { accountId: ctx.account.id, script: name, manifest, expires, pending });
      return ok(ctx.res, { jwt, buckets: [] });
    }
    const jwt = mintJwt('upload');
    sessions.set(jwt, { accountId: ctx.account.id, script: name, manifest, missing: new Set(missing), expires });
    ok(ctx.res, { jwt, buckets });
  });

  on('POST', /^\/accounts\/([^/]+)\/workers\/assets\/upload$/, 'session', (ctx) => {
    const session = ctx.bearer && sessions.get(ctx.bearer);
    if (!session || session.accountId !== ctx.params[0]) return err(ctx.res, 401, 10000, 'Authentication error');
    if (session.expires < now()) return err(ctx.res, 401, 10000, 'Expired JWT'); // invented wording
    const parts = parseMultipart(ctx.req.headers['content-type'], ctx.body);
    if (!parts) return err(ctx.res, 400, 10021, 'expected multipart/form-data');
    const base64 = ctx.url.searchParams.get('base64') === 'true';
    const account = accounts.get(session.accountId);
    // Files go to the store of whatever the name holds now: a Worker made meanwhile by someone else
    // would receive them, which is what Studio's check before each bucket prevents.
    const current = account.scripts.get(session.script);
    if (current && !current.tags.includes('3dgs-studio')) foreignWrites.push({ method: 'POST', path: ctx.url.pathname, name: current.name });
    const pending = !current;
    const stores = pending ? account.pendingStores : account.assetStores;
    if (!stores.has(session.script)) stores.set(session.script, new Map());
    const store = stores.get(session.script);
    const log = { accountId: session.accountId, script: session.script, hashes: [], bytes: 0 };
    uploads.push(log);
    for (const part of parts) {
      log.hashes.push(part.name);
      log.bytes += part.body.length;
      if (!session.missing.has(part.name)) continue;
      const content = base64 ? Buffer.from(part.body.toString('ascii'), 'base64') : part.body;
      store.set(part.name, { body: content, contentType: part.contentType || 'application/octet-stream' });
      session.missing.delete(part.name);
    }
    if (session.missing.size) return ok(ctx.res, {}, 202);
    sessions.delete(ctx.bearer);
    const jwt = mintJwt('completion');
    completions.set(jwt, { accountId: session.accountId, script: session.script, manifest: session.manifest, expires: now() + 3_600_000, pending });
    ok(ctx.res, { jwt }, 201);
  });

  // Own addresses (Worker domains)
  on('GET', /^\/accounts\/([^/]+)\/workers\/domains$/, 'workers_scripts', (ctx) => {
    let list = [...ctx.account.domains.values()];
    for (const key of ['service', 'hostname', 'zone_id']) {
      const want = ctx.url.searchParams.get(key);
      if (want) list = list.filter((d) => d[key] === want);
    }
    ok(ctx.res, list);
  });
  // Adding or removing a Custom Domain needs Workers Routes on the zone as well as the Worker permission
  // (Workers authorization page, 5 December 2026). The refusal's code and words are invented.
  // A domain attached to, or detached from, a Worker without Studio's tag is a foreign write too.
  const noteForeignDomain = (ctx, service) => {
    const s = ctx.account.scripts.get(service);
    if (!s || !s.tags.includes('3dgs-studio')) foreignWrites.push({ method: ctx.req.method, path: ctx.url.pathname, name: service });
  };
  const routesAllowed = (ctx) => ctx.token.permissions.has('workers_routes');
  on('PUT', /^\/accounts\/([^/]+)\/workers\/domains$/, 'workers_scripts', (ctx) => {
    const wanted = json(ctx);
    const hostname = String(wanted?.hostname || '').toLowerCase();
    if (!script(ctx, wanted?.service)) return err(ctx.res, 404, 10007, 'This Worker does not exist on your account.');
    const zone = ctx.account.zones.find((z) => hostname === z.name || hostname.endsWith('.' + z.name));
    if (!zone) return err(ctx.res, 400, 100117, `Hostname ${hostname} is not in a zone on this account.`); // invented
    if (!routesAllowed(ctx)) return err(ctx.res, 403, 10000, 'Authentication error');
    noteForeignDomain(ctx, wanted.service);
    for (const a of accounts.values()) {
      for (const d of a.domains.values()) {
        if (d.hostname === hostname && d.service !== wanted.service) return err(ctx.res, 409, 100116, 'Hostname already has a Worker attached.'); // invented
      }
    }
    if (ctx.account.dnsRecords.has(hostname)) return err(ctx.res, 409, 100116, `Hostname ${hostname} already has an existing CNAME DNS record.`); // invented
    const existing = [...ctx.account.domains.values()].find((d) => d.hostname === hostname);
    const domain = existing || { id: hex(16), hostname, service: wanted.service, environment: 'production', zone_id: zone.id, zone_name: zone.name, cert_id: crypto.randomUUID(), previews_enabled: wanted.previews_enabled !== false };
    if (!existing) domainReady.set(domain.id, !ownWait.on);
    ctx.account.domains.set(domain.id, domain);
    ok(ctx.res, domain);
  });
  on('DELETE', /^\/accounts\/([^/]+)\/workers\/domains\/([^/]+)$/, 'workers_scripts', (ctx) => {
    if (!ctx.account.domains.has(ctx.params[1])) return err(ctx.res, 404, 100114, 'Domain not found.'); // invented
    if (!routesAllowed(ctx)) return err(ctx.res, 403, 10000, 'Authentication error');
    noteForeignDomain(ctx, ctx.account.domains.get(ctx.params[1]).service);
    ctx.account.domains.delete(ctx.params[1]);
    ok(ctx.res, null);
  });

  // R2 through the REST API
  const BUCKET_NAME = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
  const bucketView = (b) => ({ name: b.name, creation_date: iso(b.createdOn), location: 'ENAM', storage_class: 'Standard' });
  on('GET', /^\/accounts\/([^/]+)\/r2\/buckets$/, 'workers_r2', (ctx) => ok(ctx.res, { buckets: [...ctx.account.buckets.values()].map(bucketView) }));
  on('POST', /^\/accounts\/([^/]+)\/r2\/buckets$/, 'workers_r2', (ctx) => {
    const wanted = json(ctx)?.name;
    if (!BUCKET_NAME.test(wanted || '')) return err(ctx.res, 400, 10005, 'The specified bucket name is not valid.');
    if (ctx.account.buckets.has(wanted)) return err(ctx.res, 409, 10073, 'The bucket you tried to create already exists, and you own it.');
    const bucket = { name: wanted, createdOn: now(), objects: new Map(), uploads: new Map() };
    ctx.account.buckets.set(wanted, bucket);
    ok(ctx.res, bucketView(bucket));
  });
  on('GET', /^\/accounts\/([^/]+)\/r2\/buckets\/([^/]+)$/, 'workers_r2', (ctx) => {
    const b = ctx.account.buckets.get(ctx.params[1]);
    if (!b) return err(ctx.res, 404, 10006, 'The specified bucket does not exist.');
    ok(ctx.res, bucketView(b));
  });
  on('DELETE', /^\/accounts\/([^/]+)\/r2\/buckets\/([^/]+)$/, 'workers_r2', (ctx) => {
    const b = ctx.account.buckets.get(ctx.params[1]);
    if (!b) return err(ctx.res, 404, 10006, 'The specified bucket does not exist.');
    if (b.objects.size) return err(ctx.res, 409, 10008, 'The bucket you tried to delete is not empty.');
    ctx.account.buckets.delete(b.name);
    ok(ctx.res, null);
  });
  on('GET', /^\/accounts\/([^/]+)\/r2\/metrics$/, 'workers_r2', (ctx) => {
    let objects = 0;
    let payloadSize = 0;
    for (const b of ctx.account.buckets.values()) for (const o of b.objects.values()) {
      objects += 1;
      payloadSize += o.body.length;
    }
    ok(ctx.res, { standard: { published: { objects, payloadSize, metadataSize: 0 }, uploaded: { objects: 0, payloadSize: 0, metadataSize: 0 } } });
  });

  // ----- R2's S3 interface --------------------------------------------------

  function canonicalQuery(search) {
    if (!search || search === '?') return '';
    return search.slice(1).split('&').filter(Boolean).map((pair) => {
      const i = pair.indexOf('=');
      const k = decodeURIComponent(i === -1 ? pair : pair.slice(0, i));
      const v = i === -1 ? '' : decodeURIComponent(pair.slice(i + 1));
      return [uriEncode(k), uriEncode(v)];
    }).sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : a[0] < b[0] ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('&');
  }

  // Checks the request's Signature Version 4 independently of Studio's signer.
  // Returns null when good, or [status, code, message].
  function verifySignature(req, body, url, account) {
    const auth = req.headers.authorization || '';
    const m = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/([^/]+)\/s3\/aws4_request, ?SignedHeaders=([a-z0-9;-]+), ?Signature=([0-9a-f]{64})$/.exec(auth);
    if (!m) return [401, 'Unauthorized', 'Missing or malformed Authorization header.'];
    const [, keyId, day, region, signedHeaders, signature] = m;
    const token = [...tokens.values()].find((t) => t.id === keyId);
    if (!token || token.status !== 'active') return [401, 'Unauthorized', 'The access key is not valid.'];
    if (!token.accounts.includes(account.id)) return [401, 'Unauthorized', 'The access key is not valid for this account.'];
    if (region !== 'auto') return [400, 'AuthorizationHeaderMalformed', `Region ${region} is not valid; use auto.`];
    const amzDate = req.headers['x-amz-date'] || '';
    if (!/^\d{8}T\d{6}Z$/.test(amzDate) || amzDate.slice(0, 8) !== day) return [403, 'AccessDenied', 'x-amz-date is missing or does not match the credential.'];
    const when = Date.parse(`${amzDate.slice(0, 4)}-${amzDate.slice(4, 6)}-${amzDate.slice(6, 8)}T${amzDate.slice(9, 11)}:${amzDate.slice(11, 13)}:${amzDate.slice(13, 15)}Z`);
    if (Math.abs(when - now()) > 15 * 60_000) return [403, 'RequestTimeTooSkewed', 'The difference between the request time and the current time is too large.'];
    const names = signedHeaders.split(';');
    if (!names.includes('host') || !names.includes('x-amz-content-sha256') || !names.includes('x-amz-date')) return [403, 'AccessDenied', 'host, x-amz-content-sha256 and x-amz-date must be signed.'];
    const payloadHash = req.headers['x-amz-content-sha256'];
    if (payloadHash !== 'UNSIGNED-PAYLOAD' && payloadHash !== sha256hex(body)) return [400, 'XAmzContentSHA256Mismatch', 'The provided x-amz-content-sha256 does not match what was computed.'];
    const headerValue = (n) => String(req.headers[n] ?? '').trim().replace(/\s+/g, ' ');
    const canonical = [
      req.method,
      url.pathname, // as sent, not normalised
      canonicalQuery(url.search),
      names.map((n) => `${n}:${headerValue(n)}\n`).join(''),
      signedHeaders,
      payloadHash,
    ].join('\n');
    const scope = `${day}/auto/s3/aws4_request`;
    const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256hex(canonical)].join('\n');
    const secret = sha256hex(token.value); // README 2.4
    const key = hmac(hmac(hmac(hmac('AWS4' + secret, day), 'auto'), 's3'), 'aws4_request');
    const expected = crypto.createHmac('sha256', key).update(toSign).digest('hex');
    if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) return [403, 'SignatureDoesNotMatch', 'The request signature we calculated does not match the signature you provided.'];
    if (!token.permissions.has('workers_r2')) return [403, 'AccessDenied', 'Access Denied'];
    signaturesChecked += 1;
    return null;
  }

  const etagOf = (buf) => `"${md5(buf).digest('hex')}"`;

  function s3(req, res, body, url, host) {
    const account = accounts.get(host.split('.')[0]);
    if (!account) return s3err(res, 404, 'NoSuchAccount', 'Unknown account.'); // invented
    const bad = verifySignature(req, body, url, account);
    if (bad) return s3err(res, ...bad);
    if (!account.r2Enabled) return s3err(res, 403, 'NotEntitled', 'Account not entitled to this feature.');
    const segments = url.pathname.split('/').slice(1);
    const bucketName = decodeURIComponent(segments[0] || '');
    const key = segments.slice(1).map(decodeURIComponent).join('/');
    const q = url.searchParams;
    const bucket = account.buckets.get(bucketName);
    if (!bucket) return s3err(res, 404, 'NoSuchBucket', 'The specified bucket does not exist.');
    const md5Header = req.headers['content-md5'];
    if (md5Header !== undefined && md5Header !== md5(body).digest('base64')) return s3err(res, 400, 'BadDigest', 'The Content-MD5 you specified did not match what we received.');

    if (!key) {
      if (req.method === 'GET' && q.get('list-type') === '2') {
        const prefix = q.get('prefix') || '';
        const max = Math.min(Number(q.get('max-keys') || 1000), 1000);
        const after = q.get('continuation-token') ? Buffer.from(q.get('continuation-token'), 'base64url').toString() : q.get('start-after') || '';
        const keys = [...bucket.objects.keys()].filter((k) => k.startsWith(prefix) && k > after).sort();
        const page = keys.slice(0, max);
        const truncated = keys.length > max;
        const contents = page.map((k) => {
          const o = bucket.objects.get(k);
          return `<Contents><Key>${xmlEscape(k)}</Key><Size>${o.body.length}</Size><ETag>${xmlEscape(o.etag)}</ETag><LastModified>${iso(o.lastModified)}</LastModified></Contents>`;
        }).join('');
        const next = truncated ? `<NextContinuationToken>${Buffer.from(page.at(-1)).toString('base64url')}</NextContinuationToken>` : '';
        return xml(res, `<ListBucketResult><Name>${bucket.name}</Name><Prefix>${xmlEscape(prefix)}</Prefix><KeyCount>${page.length}</KeyCount><MaxKeys>${max}</MaxKeys><IsTruncated>${truncated}</IsTruncated>${contents}${next}</ListBucketResult>`);
      }
      if (req.method === 'POST' && q.has('delete')) {
        if (md5Header === undefined) return s3err(res, 400, 'InvalidRequest', 'Missing required header for this request: Content-MD5.');
        const keys = [...body.toString('utf8').matchAll(/<Key>([\s\S]*?)<\/Key>/g)].map((x) => xmlDecode(x[1]));
        if (keys.length > 1000) return s3err(res, 400, 'MalformedXML', 'At most 1000 keys.');
        for (const k of keys) bucket.objects.delete(k);
        return xml(res, `<DeleteResult>${keys.map((k) => `<Deleted><Key>${xmlEscape(k)}</Key></Deleted>`).join('')}</DeleteResult>`);
      }
      return s3err(res, 400, 'NotImplemented', 'The stand-in does not implement this bucket call.');
    }

    const uploadId = q.get('uploadId');
    if (req.method === 'POST' && q.has('uploads')) {
      const id = hex(24);
      bucket.uploads.set(id, { key, parts: new Map(), contentType: req.headers['content-type'], cacheControl: req.headers['cache-control'] });
      return xml(res, `<InitiateMultipartUploadResult><Bucket>${bucket.name}</Bucket><Key>${xmlEscape(key)}</Key><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`);
    }
    if (uploadId !== null) {
      const upload = bucket.uploads.get(uploadId);
      if (!upload || upload.key !== key) return s3err(res, 404, 'NoSuchUpload', 'The specified multipart upload does not exist.');
      if (req.method === 'PUT') {
        const n = Number(q.get('partNumber'));
        if (!Number.isInteger(n) || n < 1 || n > 10000) return s3err(res, 400, 'InvalidArgument', 'Part number must be an integer between 1 and 10000.');
        const etag = etagOf(body);
        upload.parts.set(n, { body, etag, size: body.length });
        return finish(res, 200, { etag }, '');
      }
      if (req.method === 'GET') {
        const marker = Number(q.get('part-number-marker') || 0);
        const max = Number(q.get('max-parts') || 1000);
        const all = [...upload.parts.entries()].sort((a, b) => a[0] - b[0]).filter(([n]) => n > marker);
        const page = all.slice(0, max);
        const truncated = all.length > max;
        return xml(res, `<ListPartsResult><Bucket>${bucket.name}</Bucket><Key>${xmlEscape(key)}</Key><UploadId>${uploadId}</UploadId><IsTruncated>${truncated}</IsTruncated>${truncated ? `<NextPartNumberMarker>${page.at(-1)[0]}</NextPartNumberMarker>` : ''}${page.map(([n, p]) => `<Part><PartNumber>${n}</PartNumber><ETag>${xmlEscape(p.etag)}</ETag><Size>${p.size}</Size></Part>`).join('')}</ListPartsResult>`);
      }
      if (req.method === 'DELETE') {
        bucket.uploads.delete(uploadId);
        return finish(res, 204, {}, '');
      }
      if (req.method === 'POST') {
        const listed = [...body.toString('utf8').matchAll(/<Part>\s*<PartNumber>(\d+)<\/PartNumber>\s*<ETag>([\s\S]*?)<\/ETag>\s*<\/Part>/g)].map((x) => ({ n: Number(x[1]), etag: xmlDecode(x[2]) }));
        if (!listed.length) return s3err(res, 400, 'MalformedXML', 'No parts listed.');
        for (let i = 0; i < listed.length; i += 1) {
          const part = upload.parts.get(listed[i].n);
          if (!part || part.etag !== listed[i].etag || (i > 0 && listed[i].n <= listed[i - 1].n)) return s3err(res, 400, 'InvalidPart', 'One or more of the specified parts could not be found.');
          if (i < listed.length - 1 && part.size < minPartSize) return s3err(res, 400, 'EntityTooSmall', 'Your proposed upload is smaller than the minimum allowed object size.');
          if (i < listed.length - 1 && part.size !== upload.parts.get(listed[0].n).size) return s3err(res, 400, 'InvalidPart', 'All non-trailing parts must have the same length.');
        }
        if (req.headers['if-none-match'] === '*' && bucket.objects.has(key)) return s3err(res, 412, 'PreconditionFailed', 'At least one of the pre-conditions you specified did not hold.');
        const parts = listed.map((p) => upload.parts.get(p.n));
        const whole = Buffer.concat(parts.map((p) => p.body));
        const etag = `"${md5(Buffer.concat(parts.map((p) => Buffer.from(p.etag.replace(/"/g, ''), 'hex')))).digest('hex')}-${parts.length}"`;
        bucket.objects.set(key, { body: whole, etag, contentType: upload.contentType, cacheControl: upload.cacheControl, lastModified: now() });
        bucket.uploads.delete(uploadId);
        return xml(res, `<CompleteMultipartUploadResult><Bucket>${bucket.name}</Bucket><Key>${xmlEscape(key)}</Key><ETag>${xmlEscape(etag)}</ETag></CompleteMultipartUploadResult>`);
      }
    }
    if (req.method === 'PUT') {
      if (req.headers['if-none-match'] === '*' && bucket.objects.has(key)) return s3err(res, 412, 'PreconditionFailed', 'At least one of the pre-conditions you specified did not hold.');
      const etag = etagOf(body);
      bucket.objects.set(key, { body, etag, contentType: req.headers['content-type'], cacheControl: req.headers['cache-control'], lastModified: now() });
      return finish(res, 200, { etag }, '');
    }
    if (req.method === 'DELETE') {
      bucket.objects.delete(key);
      return finish(res, 204, {}, '');
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      const o = bucket.objects.get(key);
      if (!o) return s3err(res, 404, 'NoSuchKey', 'The specified key does not exist.');
      return serveBytes(req, res, o.body, { 'content-type': o.contentType, 'cache-control': o.cacheControl, etag: o.etag, 'last-modified': new Date(o.lastModified).toUTCString() });
    }
    return s3err(res, 400, 'NotImplemented', 'The stand-in does not implement this object call.');
  }

  function serveBytes(req, res, bytes, headers) {
    const range = req.headers.range ? parseRange(req.headers.range, bytes.length) : null;
    if (range === 'unsatisfiable') return finish(res, 416, { 'content-range': `bytes */${bytes.length}` }, '');
    const base = { ...headers, 'accept-ranges': 'bytes' };
    if (range) {
      const slice = bytes.subarray(range.start, range.end + 1);
      return finish(res, 206, { ...base, 'content-length': String(slice.length), 'content-range': `bytes ${range.start}-${range.end}/${bytes.length}` }, req.method === 'HEAD' ? undefined : slice);
    }
    return finish(res, 200, { ...base, 'content-length': String(bytes.length) }, req.method === 'HEAD' ? undefined : bytes);
  }

  // ----- tour addresses ------------------------------------------------------

  function findTour(host) {
    for (const account of accounts.values()) {
      for (const d of account.domains.values()) if (d.hostname === host) return { account, script: account.scripts.get(d.service), pending: domainReady.get(d.id) === false };
      if (account.subdomain && host.endsWith(`.${account.subdomain}.workers.dev`)) {
        const name = host.slice(0, -`.${account.subdomain}.workers.dev`.length);
        const s = account.scripts.get(name);
        if (s && s.subdomain.enabled) return { account, script: s };
      }
    }
    return null;
  }

  function tour(req, res, url, host) {
    const found = findTour(host);
    // An own address whose certificate is not issued yet (invented status; a real one may not answer at all).
    if (found?.pending) return finish(res, 525, { 'content-type': 'text/plain' }, 'SSL handshake failed');
    const notFound = () => finish(res, 404, { 'content-type': 'text/plain' }, req.method === 'HEAD' ? undefined : 'Not found');
    if (!found?.script) return finish(res, 404, { 'content-type': 'text/plain' }, 'There is nothing here yet');
    const version = liveVersion(found.script);
    if (!version) return notFound();
    let path = decodeURIComponent(url.pathname);
    // Website files first, as Cloudflare serves them without running the Worker (run_worker_first
    // off, the default); a path that is no website file goes to the Worker, if the version has one.
    const manifest = version.assets?.manifest || {};
    if (path.endsWith('/')) path += 'index.html';
    const entry = (req.method === 'GET' || req.method === 'HEAD') && (manifest[path] || manifest[`${path}.html`] || manifest[`${path}/index.html`]);
    const asset = entry && found.account.assetStores.get(found.script.name)?.get(entry.hash);
    if (!asset) {
      if (version.mainModule) return runWorker(found, version, req, res, url, host);
      if (req.method !== 'GET' && req.method !== 'HEAD') return finish(res, 405, {}, '');
      return notFound();
    }
    // As observed in the trial: website files carry `public, max-age=0, must-revalidate` unless a
    // `_headers` rule says otherwise, and a Range request is answered with the whole file and 200.
    const headers = { 'content-type': asset.contentType, etag: `"${entry.hash}"`, 'cache-control': 'public, max-age=0, must-revalidate', ...headerRules(version.assets.config?._headers, url.pathname) };
    return finish(res, 200, { ...headers, 'content-length': String(asset.body.length) }, req.method === 'HEAD' ? undefined : asset.body);
  }

  // ----- the Worker runtime, as far as CF6 needs it -------------------------
  // Runs the version's main module in this process (Node's own Request, Response and Headers) with
  // its R2 bindings. The binding follows the R2 Workers API reference [S29]: head(key) and
  // get(key, { range: { offset, length } | { offset } | { suffix } }) resolve an object or null;
  // the object has size, etag, httpEtag, httpMetadata and (from get) body and range. A range outside
  // the object throws, as R2 is documented to reject it. Modelled from the documentation; not
  // observed on a real account.
  const workerModules = new Map(); // version id -> module namespace
  const r2Reads = [];

  function r2Binding(account, bucketName) {
    const bucket = () => account.buckets.get(bucketName);
    const view = (key, o, extra = {}) => ({
      key,
      size: o.body.length,
      etag: o.etag.replace(/"/g, ''),
      httpEtag: o.etag,
      uploaded: new Date(o.lastModified),
      httpMetadata: { contentType: o.contentType, cacheControl: o.cacheControl },
      customMetadata: {},
      writeHttpMetadata(headers) {
        if (o.contentType) headers.set('content-type', o.contentType);
        if (o.cacheControl) headers.set('cache-control', o.cacheControl);
      },
      ...extra,
    });
    return {
      async head(key) {
        r2Reads.push({ op: 'head', bucket: bucketName, key });
        const o = bucket()?.objects.get(key);
        return o ? view(key, o) : null;
      },
      async get(key, options = {}) {
        r2Reads.push({ op: 'get', bucket: bucketName, key, range: options.range });
        const o = bucket()?.objects.get(key);
        if (!o) return null;
        const size = o.body.length;
        let start = 0;
        let end = size;
        const r = options.range;
        if (r) {
          if (r.suffix !== undefined) start = Math.max(0, size - r.suffix);
          else {
            start = r.offset ?? 0;
            end = r.length !== undefined ? start + r.length : size;
          }
          if (start < 0 || start > size || end > size || end < start) throw new Error('get: The requested range is not satisfiable (10039)');
        }
        const bytes = Buffer.from(o.body.subarray(start, end));
        return view(key, o, {
          range: { offset: start, length: bytes.length },
          body: new Blob([bytes]).stream(),
          arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
        });
      },
    };
  }

  async function loadModule(version) {
    if (!workerModules.has(version.id)) {
      const part = version.modules.find((m) => m.name === version.mainModule || m.filename === version.mainModule);
      workerModules.set(version.id, import(`data:text/javascript;base64,${part.body.toString('base64')}`));
    }
    return workerModules.get(version.id);
  }

  async function runWorker(found, version, req, res, url, host) {
    try {
      const mod = await loadModule(version);
      const env = {};
      for (const b of version.bindings) if (b.type === 'r2_bucket') env[b.name] = r2Binding(found.account, b.bucket_name);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (!['host', 'connection', 'content-length'].includes(k)) headers.set(k, String(v));
      const request = new Request(`https://${host}${url.pathname}${url.search}`, { method: req.method, headers });
      const response = await mod.default.fetch(request, env, { waitUntil() {}, passThroughOnException() {} });
      const out = {};
      response.headers.forEach((v, k) => { out[k] = v; });
      const body = req.method === 'HEAD' || response.body === null ? undefined : Buffer.from(await response.arrayBuffer());
      if (body !== undefined && out['content-length'] === undefined) out['content-length'] = String(body.length);
      if (body !== undefined && Number(out['content-length']) !== body.length) return finish(res, 500, { 'content-type': 'text/plain' }, 'Worker sent a Content-Length that does not match its body');
      return finish(res, response.status, out, body);
    } catch (error) {
      return finish(res, 500, { 'content-type': 'text/plain' }, `Worker threw exception: ${error.message}`); // as error 1101
    }
  }

  // The `_headers` text sent in assets.config (README 9.2): a line without indentation is a path
  // pattern (`*` matches anything), indented `Name: value` lines are its headers. Modelled on
  // Cloudflare's documentation [S34]; not checked against a real account.
  function headerRules(text, pathname) {
    const out = {};
    if (typeof text !== 'string') return out;
    let applies = false;
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim() || line.trim().startsWith('#')) continue;
      if (!/^\s/.test(line)) {
        const pattern = new RegExp('^' + line.trim().split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
        applies = pattern.test(pathname);
        continue;
      }
      const m = /^\s+([^:]+):\s*(.*)$/.exec(line);
      if (applies && m) out[m[1].trim().toLowerCase()] = m[2].trim();
    }
    return out;
  }

  // ----- start -------------------------------------------------------------

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  return {
    port,
    caPem: authority.caPem,
    network: { ca: authority.caPem, resolve: () => ({ address: '127.0.0.1', port }) },
    accounts,
    tokens,
    requests,
    foreignWrites,
    uploads,
    addAccount,
    addToken,
    addWorker,
    inject,
    switches,
    now,
    advanceClock: (ms) => {
      clockOffset += ms;
    },
    get signaturesChecked() {
      return signaturesChecked;
    },
    r2Reads,
    get ownAddressesWait() {
      return ownWait.on;
    },
    set ownAddressesWait(value) {
      ownWait.on = !!value;
    },
    // Cloudflare has finished setting up an own address: it serves the tour from now on.
    readyDomain: (hostname) => {
      for (const account of accounts.values()) for (const d of account.domains.values()) if (d.hostname === hostname.toLowerCase()) domainReady.set(d.id, true);
    },
    tourHost: (accountId, worker) => `${worker}.${accounts.get(accountId).subdomain}.workers.dev`,
    liveVersion: (accountId, worker) => liveVersion(accounts.get(accountId).scripts.get(worker)),
    close: () => new Promise((resolve) => {
      for (const t of timers) clearTimeout(t);
      server.closeAllConnections();
      server.close(() => resolve());
    }),
  };
}

/**
 * guardForeignWrites(standIn, test)
 * Fails every test after which the stand-in has recorded a write that reached an existing Worker
 * without Studio's tag (README 2.10: Studio never changes what it did not create). A test that
 * provokes such a write on purpose, to show it is detected, takes the entries it expects out of
 * `standIn.foreignWrites` itself before it ends.
 */
export function guardForeignWrites(standIn, test) {
  test.afterEach(() => {
    const found = standIn.foreignWrites.splice(0);
    if (found.length) throw new Error(`A write reached a Worker without Studio's tags: ${found.map((w) => `${w.method} ${w.path}`).join('; ')}`);
  });
}
