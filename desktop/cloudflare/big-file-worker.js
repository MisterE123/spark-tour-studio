// The tour's Worker, uploaded only when a tour has files over 25 MiB (plan CF6; README 2.3, 3.1,
// 3.2, 9.2). It is not run by Studio: desktop/cloudflare/storage.cjs reads this file as text and
// sends it with the version, with PATHS filled in. Cloudflare serves the tour's website files
// itself and runs this code only for a request that matches no website file.
//
// What it answers, from the bucket bound as BIG, and nothing else:
//   GET/HEAD /_big/<hash>/<name>   the object big/<hash>/<name>; the name holds the content's hash,
//                                  so it is cached for a year (immutable)
//   GET/HEAD /<published path>     the same object under the path the project gave it (PATHS), for
//                                  the references Studio does not rewrite (audio, video, a
//                                  background); revalidated each time, as other website files are
// Range requests (bytes=a-b, a-, -n) are answered with 206 and Content-Range; an unsatisfiable one
// with 416; a malformed or multi-range one with the whole file. If-None-Match gives 304. Any other
// path is 404, any other method 405. No CORS headers: the tour and its files share one origin
// (README 2.5), so a page elsewhere gets no permission to read them. studio/ is never served.

const PATHS = /*PATHS*/{}/*END*/;

const IMMUTABLE = 'public, max-age=31536000, immutable';
const REVALIDATE = 'public, max-age=0, must-revalidate';
const KEY = /^[0-9a-f]{32}\/[^/]+$/;

function keyFor(pathname, paths) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.startsWith('/_big/')) {
    const rest = decoded.slice('/_big/'.length);
    if (!KEY.test(rest) || rest.includes('..') || /[\u0000-\u001f\u007f\\]/.test(rest)) return null;
    return { key: `big/${rest}`, cache: IMMUTABLE };
  }
  const key = Object.prototype.hasOwnProperty.call(paths, decoded.slice(1)) ? paths[decoded.slice(1)] : null;
  return typeof key === 'string' && key.startsWith('big/') ? { key, cache: REVALIDATE } : null;
}

// -> { start, end } | 'unsatisfiable' | null (no range, or one this answers with the whole file)
export function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  if (m[1] === '') {
    const n = Number(m[2]);
    if (n === 0 || size === 0) return 'unsatisfiable';
    return { start: Math.max(0, size - n), end: size - 1 };
  }
  const start = Number(m[1]);
  const end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  if (m[2] !== '' && Number(m[2]) < start) return null; // invalid: ignored, as RFC 9110 allows
  if (start >= size) return 'unsatisfiable';
  return { start, end };
}

function headersOf(object, cache) {
  const headers = new Headers();
  headers.set('content-type', object.httpMetadata?.contentType || 'application/octet-stream');
  headers.set('cache-control', cache);
  headers.set('etag', object.httpEtag);
  headers.set('accept-ranges', 'bytes');
  headers.set('x-content-type-options', 'nosniff');
  return headers;
}

export async function handle(request, env, paths = PATHS) {
  const url = new URL(request.url);
  const found = keyFor(url.pathname, paths);
  if (!found) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } });
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
  const meta = await env.BIG.head(found.key);
  if (!meta) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } });
  const headers = headersOf(meta, found.cache);
  const match = request.headers.get('if-none-match');
  if (match && match.split(',').map((t) => t.trim().replace(/^W\//, '')).some((t) => t === meta.httpEtag || t === '*')) {
    return new Response(null, { status: 304, headers });
  }
  const range = request.headers.has('range') ? parseRange(request.headers.get('range'), meta.size) : null;
  if (range === 'unsatisfiable') {
    headers.set('content-range', `bytes */${meta.size}`);
    return new Response(null, { status: 416, headers });
  }
  if (range) {
    const length = range.end - range.start + 1;
    headers.set('content-range', `bytes ${range.start}-${range.end}/${meta.size}`);
    headers.set('content-length', String(length));
    if (request.method === 'HEAD') return new Response(null, { status: 206, headers });
    const part = await env.BIG.get(found.key, { range: { offset: range.start, length } });
    if (!part) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } });
    return new Response(part.body, { status: 206, headers });
  }
  headers.set('content-length', String(meta.size));
  if (request.method === 'HEAD') return new Response(null, { status: 200, headers });
  const whole = await env.BIG.get(found.key);
  if (!whole) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } });
  return new Response(whole.body, { status: 200, headers });
}

export default {
  fetch: (request, env) => handle(request, env),
};
