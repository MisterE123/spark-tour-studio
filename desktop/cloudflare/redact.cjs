'use strict';
// Removes Cloudflare secrets from any text before it is logged, stored, shown, or
// put in a problem's `technical` text (README section 8; plan CF2 and CF3).
//
// redact(value, secrets?) -> string
//   value:   anything; strings are cleaned, Errors give their message, other values
//            are turned into text first (JSON where possible).
//   secrets: exact values to remove wherever they appear (the token in use, its ID,
//            the S3 secret derived from it, an upload session token). Values shorter
//            than eight characters are ignored so that short words are never blanked.
//            The values are used only during the call: nothing here keeps, caches,
//            logs or writes them.
//
// redactValue(value, secrets?) -> a cleaned deep copy
//   For structured values that are kept or passed on as structures: errors (message,
//   stack, cause, `errors` of an AggregateError and every own property, nested),
//   plain objects, arrays, Maps, Sets and Buffers. Errors stay errors of the same
//   class. Header-like fields (authorization, cookie, x-auth-key, …) are masked whole.
//
// How an exact secret is found. The text is read as its letters and digits only, with
// every other character treated as a separator and `\uXXXX`, `\xXX`, `\n`-style, `%XX`
// and `&#…;` escapes decoded (an escape for a letter or digit counts as that character,
// any other escape as a separator). A secret is found when its own letters and digits
// appear in that order with only separators between them, so a token broken by line
// breaks, zero-width characters, escapes, quotes or spaces is still removed whole, with
// the separators in between. For secrets of 20 or more letters and digits (tokens, keys,
// signatures) any six of its consecutive letters and digits are removed too, so that a
// truncated or partly mangled token leaves at most five characters behind.
//
// The patterns below catch secrets the caller did not name:
//   - Cloudflare API tokens: `cfat_…` (account) and `cfut_…` (user) of any length, and
//     other `cf…_` prefixes of the same form
//   - Authorization, X-Auth-Key and cookie header values, in HTTP, JSON or `key=value`
//     form, and `Bearer …`
//   - token-like query parameters (`token=`, `access_token=`, …)
//   - JWTs (the upload session and completion tokens are JWTs)
//   - AWS Signature Version 4 signatures and credentials, in headers and query strings
//   - any run of 40 or more token characters (an older token, or one pasted without
//     its prefix)

const MASK = '[redacted]';
const MIN_SECRET = 8; // shorter exact values are ignored
const PARTIAL_FROM = 20; // secrets with at least this many letters and digits are also removed in parts
const WINDOW = 6; // the shortest part removed; at most WINDOW - 1 characters of a secret can survive

// Characters that can sit inside a scanned token without ending it.
const INVISIBLE = '\\u00AD\\u200B-\\u200D\\u2060\\uFEFF';

const PATTERNS = [
  // Authorization header values: `Authorization: …`, `"authorization":"…"`, `authorization=…`.
  [/(authorization["']?\s*[:=]\s*["']?)[^"'\r\n]*/gi, `$1${MASK}`],
  // The Global API Key header, and cookies.
  [/(x-auth-key["']?\s*[:=]\s*["']?)[^"'\r\n]*/gi, `$1${MASK}`],
  [/((?:set-)?cookie["']?\s*[:=]\s*["']?)[^"'\r\n]*/gi, `$1${MASK}`],
  [/\b(Bearer|Basic)\s+[^\s"',;]+/gi, `$1 ${MASK}`],
  // Token-like query parameters in addresses.
  [/([?&](?:token|access_token|api_token|apitoken|api_key|apikey|jwt)=)[^&\s"'#]+/gi, `$1${MASK}`],
  // AWS Signature Version 4, header form and presigned-URL form.
  [/(\bSignature=)[0-9a-fA-F]+/g, `$1${MASK}`],
  [/(\bCredential=)[^,\s"'&]+/g, `$1${MASK}`],
  [/([?&]X-Amz-(?:Signature|Credential|Security-Token)=)[^&\s"']+/gi, `$1${MASK}`],
  [/(x-amz-security-token["']?\s*[:=]\s*["']?)[^"'\r\n]*/gi, `$1${MASK}`],
  // S3 error bodies may echo the access key and what was signed.
  [/(<AWSAccessKeyId>)[^<]*/g, `$1${MASK}`],
  [/(<(?:StringToSign|SignatureProvided|StringToSignBytes|CanonicalRequest|CanonicalRequestBytes)>)[^<]*/g, `$1${MASK}`],
  // JWTs: three base64url parts, the first starting with `eyJ` (`{"`).
  [/\beyJ[A-Za-z0-9_-]{4,}(?:\.[A-Za-z0-9_-]*){1,2}/g, MASK],
  // Cloudflare account and user tokens, at any length and wherever they start (the trial
  // saw `cfat_` plus 48 characters; `cfut_` is documented [S16]). Invisible characters
  // inside the token do not end it.
  [new RegExp(`cf[${INVISIBLE}]*[au][${INVISIBLE}]*t[${INVISIBLE}]*_[A-Za-z0-9_\\-${INVISIBLE}]+`, 'gi'), MASK],
  // Other Cloudflare tokens with a scanning prefix (`cf…_`).
  [/\bcf[a-z]{1,4}_[A-Za-z0-9_-]{8,}/g, MASK],
  // Anything that looks like a token without a prefix.
  [/(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{40,}(?![A-Za-z0-9_-])/g, MASK],
];

const HEADER_KEYS = /^(?:authorization|proxy-authorization|x-auth-key|x-auth-email|cookie|set-cookie|x-amz-security-token|token|api[-_]?token|access[-_]?token|secret|password)$/i;

function toText(value) {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return String(value.message);
  if (value === undefined) return '';
  try {
    const json = JSON.stringify(value);
    if (json !== undefined) return json;
  } catch {}
  return String(value);
}

const isAlnum = (code) => (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
const SIMPLE_ESCAPES = new Set(['n', 'r', 't', 'b', 'f', 'v', '0', '/', '\\', '"', "'"]);
const HEX = /^[0-9a-fA-F]+$/;

// The text as letters and digits only: `chars[i]` came from text[starts[i]] … text[ends[i] - 1].
function alnumView(text) {
  const chars = [];
  const starts = [];
  const ends = [];
  const push = (code, start, end) => {
    if (!isAlnum(code)) return;
    chars.push(String.fromCharCode(code));
    starts.push(start);
    ends.push(end);
  };
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '\\') {
      const next = text[i + 1];
      if (next === 'u' && HEX.test(text.slice(i + 2, i + 6)) && text.slice(i + 2, i + 6).length === 4) {
        push(parseInt(text.slice(i + 2, i + 6), 16), i, i + 6);
        i += 6;
        continue;
      }
      if (next === 'x' && HEX.test(text.slice(i + 2, i + 4)) && text.slice(i + 2, i + 4).length === 2) {
        push(parseInt(text.slice(i + 2, i + 4), 16), i, i + 4);
        i += 4;
        continue;
      }
      if (next !== undefined && SIMPLE_ESCAPES.has(next)) {
        i += 2; // a separator
        continue;
      }
    } else if (c === '%' && HEX.test(text.slice(i + 1, i + 3)) && text.slice(i + 1, i + 3).length === 2) {
      push(parseInt(text.slice(i + 1, i + 3), 16), i, i + 3);
      i += 3;
      continue;
    } else if (c === '&' && text[i + 1] === '#') {
      const m = /^&#(?:x([0-9a-fA-F]{1,6})|([0-9]{1,7}));/.exec(text.slice(i, i + 12));
      if (m) {
        push(m[1] ? parseInt(m[1], 16) : parseInt(m[2], 10), i, i + m[0].length);
        i += m[0].length;
        continue;
      }
    }
    push(text.charCodeAt(i), i, i + 1);
    i += 1;
  }
  return { view: chars.join(''), starts, ends };
}

// Spans of `text` that hold a named secret, whole or (for long secrets) in parts.
function secretSpans(text, secrets) {
  const { view, starts, ends } = alnumView(text);
  const spans = [];
  if (!view) return spans;
  const mark = (from, length) => spans.push([starts[from], ends[from + length - 1]]);
  for (const secret of secrets) {
    const core = secret.replace(/[^A-Za-z0-9]/g, '');
    if (core.length < 4) continue;
    for (let at = view.indexOf(core); at !== -1; at = view.indexOf(core, at + 1)) mark(at, core.length);
    if (core.length < PARTIAL_FROM) continue;
    const parts = new Set();
    for (let k = 0; k + WINDOW <= core.length; k += 1) parts.add(core.slice(k, k + WINDOW));
    for (const part of parts) {
      for (let at = view.indexOf(part); at !== -1; at = view.indexOf(part, at + 1)) mark(at, WINDOW);
    }
  }
  return spans;
}

function maskSpans(text, spans) {
  if (!spans.length) return text;
  spans.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged = [];
  for (const [s, e] of spans) {
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  let out = '';
  let pos = 0;
  for (const [s, e] of merged) {
    out += text.slice(pos, s) + MASK;
    pos = e;
  }
  return out + text.slice(pos);
}

function exactSecrets(secrets) {
  const list = [];
  for (const s of Array.isArray(secrets) ? secrets : [secrets]) {
    if (typeof s !== 'string' || s.length < MIN_SECRET) continue;
    list.push(s);
    // The same secret as it would appear base64-encoded (for example in a Basic header).
    const b64 = Buffer.from(s, 'utf8').toString('base64');
    if (b64.length >= MIN_SECRET) list.push(b64);
  }
  return [...new Set(list)];
}

function redactText(text, secrets) {
  let out = text;
  if (secrets.length) {
    // Plain occurrences first, longest first, so the common case stays readable.
    for (const secret of [...secrets].sort((a, b) => b.length - a.length)) out = out.split(secret).join(MASK);
    out = maskSpans(out, secretSpans(out, secrets));
  }
  for (const [pattern, replacement] of PATTERNS) out = out.replace(pattern, replacement);
  return out;
}

function redact(value, secrets = []) {
  return redactText(toText(value), exactSecrets(secrets || []));
}

// A cleaned deep copy of `value`. Never returns a reference to anything in `value`
// except numbers, booleans, null and undefined.
function redactValue(value, secrets = []) {
  const exact = exactSecrets(secrets || []);
  const seen = new WeakMap();
  const walk = (v, depth, key) => {
    if (typeof v === 'string') return key !== undefined && HEADER_KEYS.test(key) && v ? MASK : redactText(v, exact);
    if (v === null || typeof v !== 'object') {
      if (typeof v === 'function') return '[function]';
      if (typeof v === 'symbol' || typeof v === 'bigint') return redactText(String(v), exact);
      return v;
    }
    if (seen.has(v)) return seen.get(v) ?? '[circular]';
    if (depth > 12) return '[too deep]';
    if (Buffer.isBuffer(v) || ArrayBuffer.isView(v)) return redactText(Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('utf8'), exact);
    if (v instanceof Error) {
      const copy = Object.create(Object.getPrototypeOf(v));
      seen.set(v, copy);
      for (const name of Object.getOwnPropertyNames(v)) {
        const desc = Object.getOwnPropertyDescriptor(v, name);
        let raw;
        try {
          raw = 'value' in desc ? desc.value : v[name]; // `stack` can be an accessor
        } catch {}
        Object.defineProperty(copy, name, { value: walk(raw, depth + 1, name), writable: true, configurable: true, enumerable: desc.enumerable });
      }
      // `message` and `stack` may live on the prototype chain only; keep them visible and clean.
      for (const name of ['message', 'stack', 'cause']) {
        if (!Object.prototype.hasOwnProperty.call(copy, name) && v[name] !== undefined) {
          Object.defineProperty(copy, name, { value: walk(v[name], depth + 1, name), writable: true, configurable: true, enumerable: false });
        }
      }
      return copy;
    }
    if (Array.isArray(v)) {
      const copy = [];
      seen.set(v, copy);
      for (const item of v) copy.push(walk(item, depth + 1));
      return copy;
    }
    if (v instanceof Map) {
      const copy = {};
      seen.set(v, copy);
      for (const [k, item] of v) copy[redactText(String(k), exact)] = walk(item, depth + 1, String(k));
      return copy;
    }
    if (v instanceof Set) {
      const copy = [];
      seen.set(v, copy);
      for (const item of v) copy.push(walk(item, depth + 1));
      return copy;
    }
    const copy = {};
    seen.set(v, copy);
    for (const k of Object.keys(v)) copy[redactText(k, exact)] = walk(v[k], depth + 1, k);
    return copy;
  };
  return walk(value, 0);
}

module.exports = { redact, redactValue, MASK };
