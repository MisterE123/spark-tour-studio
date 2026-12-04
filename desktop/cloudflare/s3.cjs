'use strict';
// R2 through its S3-compatible interface (plan CF3; README 2.3, 2.4, 3.3).
//
// AWS Signature Version 4 over node:crypto, region `auto`, path-style addresses on
// https://<account>.r2.cloudflarestorage.com/<bucket>/<key>. Requests go through the
// transport of api.cjs: the same host allow-list (this account's R2 host only), the same
// waits and retries, no redirects, and redacted errors.
//
// Keys come from the API token (README 2.4): access key ID = the token's ID,
// secret = SHA-256 (hex) of the token's value. See keysFromToken().

const crypto = require('node:crypto');
const https = require('node:https');
const { redact } = require('./redact.cjs');
const { internal, CloudflareError } = require('./api.cjs');

const { send, withRetries, checkUrl, fail, redirectError, defaultSleep, DEFAULT_TIMEOUT_MS, DEFAULT_MAX_BYTES } = internal;

const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const MAX_DELETE = 1000;

const sha256hex = (data) => crypto.createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();
const md5base64 = (data) => crypto.createHash('md5').update(data).digest('base64');

// RFC 3986 encoding as Signature Version 4 requires (unreserved: A-Z a-z 0-9 - _ . ~).
function uriEncode(text) {
  return encodeURIComponent(text).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

function keysFromToken(token, tokenId) {
  if (typeof token !== 'string' || !token) throw new Error('A token is required.');
  if (typeof tokenId !== 'string' || !tokenId) throw new Error('The token ID is required.');
  return { accessKeyId: tokenId, secretAccessKey: sha256hex(token) };
}

/**
 * signV4({ method, path, query, headers, payloadHash, accessKeyId, secretAccessKey,
 *          amzDate, region = 'auto', service = 's3' })
 *   path:    the canonical URI, already encoded (e.g. /bucket/a%20b.txt)
 *   query:   { name: value } (values '' for flags such as ?uploads)
 *   headers: every header to sign, host included; names in any case
 *   amzDate: YYYYMMDDTHHMMSSZ
 * Returns { authorization, signature, signedHeaders, canonicalRequest, stringToSign, scope }.
 */
function signV4({ method, path, query = {}, headers, payloadHash, accessKeyId, secretAccessKey, amzDate, region = 'auto', service = 's3' }) {
  const day = amzDate.slice(0, 8);
  const canonicalQuery = Object.entries(query)
    .map(([k, v]) => [uriEncode(k), uriEncode(String(v))])
    .sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : a[0] < b[0] ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const lower = {};
  for (const [name, value] of Object.entries(headers)) {
    lower[name.toLowerCase()] = String(value).trim().replace(/\s+/g, ' ');
  }
  const names = Object.keys(lower).sort();
  const signedHeaders = names.join(';');
  const canonicalRequest = [
    method,
    path,
    canonicalQuery,
    names.map((n) => `${n}:${lower[n]}\n`).join(''),
    signedHeaders,
    payloadHash,
  ].join('\n');
  const scope = `${day}/${region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256hex(canonicalRequest)].join('\n');
  const signingKey = hmac(hmac(hmac(hmac('AWS4' + secretAccessKey, day), region), service), 'aws4_request');
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign).digest('hex');
  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return { authorization, signature, signedHeaders, canonicalRequest, stringToSign, scope };
}

function amzDateOf(ms) {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

// ---------------------------------------------------------------------------
// Minimal XML reading for S3's small answers.

function xmlDecode(text) {
  return text
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}
function xmlEscape(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
function xmlValue(xml, tag) {
  const match = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml);
  return match ? xmlDecode(match[1]) : undefined;
}
function xmlBlocks(xml, tag) {
  const out = [];
  const pattern = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g');
  let match;
  while ((match = pattern.exec(xml))) out.push(match[1]);
  return out;
}

// ---------------------------------------------------------------------------
// Names

const BUCKET_NAME = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const ACCOUNT_ID = /^[0-9a-f]{32}$/;

function encodeKey(key) {
  if (typeof key !== 'string' || !key || Buffer.byteLength(key) > 1024 || /[\x00-\x1f\x7f]/.test(key)) {
    throw new Error('Studio refused a storage name it does not accept.');
  }
  const segments = key.split('/');
  if (segments.some((s) => s === '.' || s === '..')) throw new Error('Studio refused a storage name it does not accept.');
  return segments.map(uriEncode).join('/');
}

/**
 * createS3(options) -> storage client for one account
 *   accountId, accessKeyId, secretAccessKey   (see keysFromToken)
 *   secrets   further values to redact (the token itself)
 *   log, onWait, sleep, now, timeoutMs, network   as for api.cjs createClient
 *
 * Every method takes an optional last argument { signal }.
 *   head(bucket, key)                 -> { size, etag, contentType, cacheControl, lastModified } or null
 *   get(bucket, key, { range })       -> { status, headers, body } or null
 *   put(bucket, key, body, { contentType, cacheControl, ifNoneMatch })
 *                                     -> { created: true, etag } or { created: false } on 412
 *   createMultipart(bucket, key, { contentType, cacheControl })   -> uploadId
 *   uploadPart(bucket, key, uploadId, partNumber, body)           -> { partNumber, etag }
 *   completeMultipart(bucket, key, uploadId, parts, { ifNoneMatch = '*' })
 *                                     -> { created: true, etag } or { created: false } on 412
 *   listParts(bucket, key, uploadId)  -> [{ partNumber, etag, size }] (all pages)
 *   abortMultipart(bucket, key, uploadId)   -> undefined (an upload already gone is fine)
 *   listV2(bucket, { prefix, continuationToken, startAfter, maxKeys })
 *                                     -> { objects: [{ key, size, etag, lastModified }], isTruncated, nextContinuationToken }
 *   deleteObjects(bucket, keys)       -> { deleted: [key], errors: [{ key, code, message }] }
 * Bodies are Buffers. Errors are CloudflareError (status and serviceCode set from S3's answer).
 */
function createS3(options = {}) {
  const { accountId, accessKeyId, secretAccessKey } = options;
  if (!ACCOUNT_ID.test(accountId || '')) throw new Error('A Cloudflare account ID (32 hexadecimal characters) is required.');
  if (!accessKeyId || !secretAccessKey) throw new Error('R2 keys are required.');
  const host = `${accountId}.r2.cloudflarestorage.com`;
  const hosts = new Set([host]);
  const secrets = [accessKeyId, secretAccessKey, ...(options.secrets || [])];
  const log = (line) => options.log?.(redact(`r2: ${line}`, secrets));
  const sleep = options.sleep || defaultSleep;
  const now = options.now || Date.now;
  const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
  const agent = new https.Agent({ keepAlive: true, maxSockets: 8 });
  // Shared with the API client of the same call (connect.cjs): a 429 anywhere pauses both.
  const pacer = options.pacer || { until: 0 };

  async function call(method, bucket, key, { query = {}, body, headers = {}, signal, label } = {}) {
    if (!BUCKET_NAME.test(bucket || '')) throw new Error('Studio refused a storage bucket name it does not accept.');
    const path = '/' + bucket + (key ? '/' + encodeKey(key) : '');
    const search = Object.entries(query).map(([k, v]) => (v === '' ? uriEncode(k) : `${uriEncode(k)}=${uriEncode(String(v))}`)).join('&');
    const url = checkUrl(`https://${host}${path}${search ? '?' + search : ''}`, hosts, secrets);
    const payload = body && body.length ? body : undefined;
    const payloadHash = payload ? sha256hex(payload) : EMPTY_SHA256;
    // For logs and diagnosis: the request's kind, never the bucket, the key or a signed value.
    const what = label || `${method} storage:${key ? (key.startsWith('big/') ? 'big/:hash/:name' : key.startsWith('studio/') ? key : ':key') : ':bucket'}${Object.keys(query).length ? '?' + Object.keys(query).join('&') : ''}`;
    const response = await withRetries(() => {
      // Signed again on every try, so the date is current.
      const amzDate = amzDateOf(now());
      const signed = { host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate };
      for (const [name, value] of Object.entries(headers)) if (value !== undefined) signed[name.toLowerCase()] = value;
      if (payload) signed['content-length'] = String(payload.length);
      const { authorization } = signV4({ method, path, query, headers: signed, payloadHash, accessKeyId, secretAccessKey, amzDate });
      const sendHeaders = { ...signed, authorization };
      return send(url, { method, headers: sendHeaders, body: payload, signal, timeoutMs, network: options.network, agent, maxBytes: DEFAULT_MAX_BYTES, secrets });
    }, { sleep, now, signal, onWait: options.onWait, log, label: what, secrets, pacer });
    log(`${what} -> ${response.status}`);
    if (response.status >= 300 && response.status < 400 && response.status !== 304) throw redirectError(secrets, what, response);
    return { ...response, what };
  }

  function s3Error(response, { allow = [] } = {}) {
    const text = response.body.toString('utf8');
    const code = xmlValue(text, 'Code');
    const message = xmlValue(text, 'Message') || '';
    if (allow.includes(response.status)) return null;
    const status = response.status;
    let problem = 'unexpected';
    if (status === 401 || code === 'InvalidAccessKeyId' || code === 'Unauthorized') problem = 'sign-in-needed';
    else if (code === 'NotEntitled') problem = 'storage-off';
    else if (status === 403) problem = 'no-permission';
    else if (status === 404) problem = 'place-gone';
    const headline = {
      'sign-in-needed': 'Cloudflare storage did not accept the token.',
      'storage-off': 'Storage is not switched on in Cloudflare.',
      'no-permission': 'The token is not allowed to do this in storage.',
      'place-gone': 'Cloudflare storage could not find it.',
      unexpected: 'Cloudflare storage refused the request.',
    }[problem];
    return fail(secrets, {
      code: problem,
      message: headline,
      status,
      serviceCode: code,
      serviceSays: message || undefined,
      technical: `${response.what} -> ${status}${code ? ` ${code}` : ''}${message ? `: ${message}` : ''}`,
      // The connection tells "token refused" from "keys refused" by this (connect.cjs use()).
      reason: problem === 'sign-in-needed' ? 's3-auth' : undefined,
    });
  }

  // S3 may answer 200 to CompleteMultipartUpload and put an <Error> in the body.
  function errorInBody(response) {
    const text = response.body.toString('utf8');
    if (!/<Error>/.test(text)) return null;
    const code = xmlValue(text, 'Code');
    const status = code === 'PreconditionFailed' ? 412 : code === 'NoSuchUpload' ? 404 : 500;
    return { ...response, status };
  }

  async function head(bucket, key, { signal } = {}) {
    const r = await call('HEAD', bucket, key, { signal });
    if (r.status === 404) return null;
    if (r.status !== 200) throw s3Error(r);
    return {
      size: Number(r.headers['content-length']),
      etag: r.headers.etag,
      contentType: r.headers['content-type'],
      cacheControl: r.headers['cache-control'],
      lastModified: r.headers['last-modified'],
    };
  }

  async function get(bucket, key, { range, signal } = {}) {
    const r = await call('GET', bucket, key, { headers: { range }, signal });
    if (r.status === 404) return null;
    if (r.status !== 200 && r.status !== 206) throw s3Error(r);
    return { status: r.status, headers: r.headers, body: r.body };
  }

  async function put(bucket, key, body, { contentType, cacheControl, ifNoneMatch, signal } = {}) {
    const data = Buffer.isBuffer(body) ? body : Buffer.from(body);
    const r = await call('PUT', bucket, key, {
      body: data,
      headers: { 'content-md5': md5base64(data), 'content-type': contentType, 'cache-control': cacheControl, 'if-none-match': ifNoneMatch },
      signal,
    });
    if (r.status === 412) return { created: false };
    if (r.status !== 200) throw s3Error(r);
    return { created: true, etag: r.headers.etag };
  }

  async function createMultipart(bucket, key, { contentType, cacheControl, signal } = {}) {
    const r = await call('POST', bucket, key, { query: { uploads: '' }, headers: { 'content-type': contentType, 'cache-control': cacheControl }, signal });
    if (r.status !== 200) throw s3Error(r);
    const uploadId = xmlValue(r.body.toString('utf8'), 'UploadId');
    if (!uploadId) throw fail(secrets, { code: 'unexpected', message: 'Cloudflare storage sent an answer Studio could not read.', technical: `${r.what}: no UploadId` });
    return uploadId;
  }

  async function uploadPart(bucket, key, uploadId, partNumber, body, { signal } = {}) {
    if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10000) throw new Error('Part numbers run from 1 to 10,000.');
    const r = await call('PUT', bucket, key, {
      query: { partNumber: String(partNumber), uploadId },
      body,
      headers: { 'content-md5': md5base64(body) },
      signal,
      label: `PUT storage:big/:hash/:name?partNumber=${partNumber}`,
    });
    if (r.status !== 200) throw s3Error(r);
    return { partNumber, etag: r.headers.etag };
  }

  async function completeMultipart(bucket, key, uploadId, parts, { ifNoneMatch = '*', signal } = {}) {
    const sorted = [...parts].sort((a, b) => a.partNumber - b.partNumber);
    const xml = '<CompleteMultipartUpload>'
      + sorted.map((p) => `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>${xmlEscape(p.etag)}</ETag></Part>`).join('')
      + '</CompleteMultipartUpload>';
    const body = Buffer.from(xml);
    let r = await call('POST', bucket, key, {
      query: { uploadId },
      body,
      headers: { 'content-type': 'application/xml', 'if-none-match': ifNoneMatch || undefined },
      signal,
    });
    if (r.status === 200) r = errorInBody(r) || r;
    if (r.status === 412) return { created: false };
    if (r.status !== 200) throw s3Error(r);
    return { created: true, etag: xmlValue(r.body.toString('utf8'), 'ETag') };
  }

  async function listParts(bucket, key, uploadId, { signal } = {}) {
    const parts = [];
    let marker;
    for (;;) {
      const query = { uploadId };
      if (marker) query['part-number-marker'] = marker;
      const r = await call('GET', bucket, key, { query, signal });
      if (r.status !== 200) throw s3Error(r);
      const xml = r.body.toString('utf8');
      for (const block of xmlBlocks(xml, 'Part')) {
        parts.push({ partNumber: Number(xmlValue(block, 'PartNumber')), etag: xmlValue(block, 'ETag'), size: Number(xmlValue(block, 'Size')) });
      }
      if (xmlValue(xml, 'IsTruncated') !== 'true') return parts;
      marker = xmlValue(xml, 'NextPartNumberMarker');
      if (!marker) return parts;
    }
  }

  async function abortMultipart(bucket, key, uploadId, { signal } = {}) {
    const r = await call('DELETE', bucket, key, { query: { uploadId }, signal });
    if (r.status === 204 || r.status === 200 || r.status === 404) return;
    throw s3Error(r);
  }

  async function listV2(bucket, { prefix, continuationToken, startAfter, maxKeys, signal } = {}) {
    const query = { 'list-type': '2' };
    if (prefix) query.prefix = prefix;
    if (continuationToken) query['continuation-token'] = continuationToken;
    if (startAfter) query['start-after'] = startAfter;
    if (maxKeys) query['max-keys'] = String(maxKeys);
    const r = await call('GET', bucket, '', { query, signal, label: 'GET storage:?list-type' });
    if (r.status !== 200) throw s3Error(r);
    const xml = r.body.toString('utf8');
    return {
      objects: xmlBlocks(xml, 'Contents').map((block) => ({
        key: xmlValue(block, 'Key'),
        size: Number(xmlValue(block, 'Size')),
        etag: xmlValue(block, 'ETag'),
        lastModified: xmlValue(block, 'LastModified'),
      })),
      isTruncated: xmlValue(xml, 'IsTruncated') === 'true',
      nextContinuationToken: xmlValue(xml, 'NextContinuationToken'),
    };
  }

  async function deleteObjects(bucket, keys, { signal } = {}) {
    if (!keys.length) return { deleted: [], errors: [] };
    if (keys.length > MAX_DELETE) throw new Error(`Delete at most ${MAX_DELETE} objects at a time.`);
    for (const key of keys) encodeKey(key);
    const xml = '<Delete><Quiet>false</Quiet>' + keys.map((k) => `<Object><Key>${xmlEscape(k)}</Key></Object>`).join('') + '</Delete>';
    const body = Buffer.from(xml);
    const r = await call('POST', bucket, '', {
      query: { delete: '' },
      body,
      headers: { 'content-md5': md5base64(body), 'content-type': 'application/xml' },
      signal,
      label: `POST storage:?delete (${keys.length} keys)`,
    });
    if (r.status !== 200) throw s3Error(r);
    const answer = r.body.toString('utf8');
    return {
      deleted: xmlBlocks(answer, 'Deleted').map((b) => xmlValue(b, 'Key')),
      errors: xmlBlocks(answer, 'Error').map((b) => ({ key: xmlValue(b, 'Key'), code: xmlValue(b, 'Code'), message: redact(xmlValue(b, 'Message') || '', secrets) })),
    };
  }

  return {
    host,
    head, get, put,
    createMultipart, uploadPart, completeMultipart, listParts, abortMultipart,
    listV2, deleteObjects,
    close: () => agent.destroy(),
  };
}

module.exports = { createS3, keysFromToken, signV4, uriEncode, amzDateOf, CloudflareError, EMPTY_SHA256 };
