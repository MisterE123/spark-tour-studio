'use strict';
// Removes Cloudflare secrets from any text before it is logged, stored, shown, or
// put in a problem's `technical` text (README section 8; plan CF2 and CF3).
//
// redact(value, secrets?) -> string
//   value:   anything; strings are cleaned, Errors give their message, other values
//            are turned into text first (JSON where possible).
//   secrets: exact values to remove wherever they appear (the token, its ID, the S3
//            secret derived from it, an upload session token). Values shorter than
//            eight characters are ignored so that short words are never blanked.
//
// The patterns below catch secrets the caller did not name:
//   - Cloudflare API tokens (`cfut_…`, and other `cf…_` prefixes of the same form)
//   - Authorization header values, in HTTP, JSON or `key=value` form, and `Bearer …`
//   - JWTs (the upload session and completion tokens are JWTs)
//   - AWS Signature Version 4 signatures and credentials, in headers and query strings
//   - any run of 40 or more token characters (a token pasted without its prefix)

const MASK = '[redacted]';

const PATTERNS = [
  // Authorization header values: `Authorization: …`, `"authorization":"…"`, `authorization=…`.
  [/(authorization["']?\s*[:=]\s*["']?)[^"'\r\n]*/gi, `$1${MASK}`],
  [/\b(Bearer|Basic)\s+[^\s"',;]+/gi, `$1 ${MASK}`],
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
  // Cloudflare tokens with a scanning prefix (`cfut_` and siblings).
  [/\bcf[a-z]{1,4}_[A-Za-z0-9_-]{8,}/g, MASK],
  // Anything that looks like a token without a prefix.
  [/(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{40,}(?![A-Za-z0-9_-])/g, MASK],
];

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

function redact(value, secrets = []) {
  let text = toText(value);
  const exact = [...new Set((secrets || []).filter((s) => typeof s === 'string' && s.length >= 8))];
  // Longest first, so a secret that contains another is removed whole.
  exact.sort((a, b) => b.length - a.length);
  for (const secret of exact) text = text.split(secret).join(MASK);
  for (const [pattern, replacement] of PATTERNS) text = text.replace(pattern, replacement);
  return text;
}

module.exports = { redact, MASK };
