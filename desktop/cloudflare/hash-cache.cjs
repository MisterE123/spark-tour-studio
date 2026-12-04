'use strict';
// Hashes for the Cloudflare website-file manifest, and a cache so that a file is read again
// only when its size or time changed (plan CF4; README 3.4; main plan "Publishing speed").
//
// The hash is the one of Cloudflare's direct-upload guide [S1]: SHA-256 over the file's base64
// text followed by its extension (without the dot), first 32 hexadecimal characters. The trial
// showed that Cloudflare does not check it, so it must be right here: a wrong hash would serve
// another file's bytes under this name, or make Cloudflare skip a changed file.
//
// Hashing reads a file as a stream in a worker thread. Text files are also checked for things
// that look like credentials while they are read (the upload audit), so an unchanged file is
// never read twice and a cached file is never read at all.
//
// The cache lives on this computer only: <userData>/publish-cache/<siteId>.json, published path
// -> source path, size, modification time, inode, hash, audit result. It can be deleted at any
// time; the next publish then reads every file once.

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { Worker } = require('node:worker_threads');

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{7,79}$/;
const HASH = /^[0-9a-f]{32}$/;
// A cache entry is trusted only when the file's time is at least this much older than the moment
// it was hashed: a write in the same clock tick as the hash would otherwise go unnoticed.
const SETTLE_NS = 2_000_000_000n;
const TEXT = /\.(?:json|txt|ya?ml|html?|css|[mc]?js|ts|md|csv|xml|svg)$/i;
const SCAN_LIMIT = 32 * 1024 * 1024;
// The upload audit's credential patterns (desktop/git-network.cjs secretPattern), and Cloudflare
// tokens (`cfut_`, `cfat_` and siblings).
const SECRET = '-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\\bgh[opusr]_[A-Za-z0-9_]{30,}\\b|\\bgithub_pat_[A-Za-z0-9_]{40,}\\b|\\bAKIA[A-Z0-9]{16}\\b|\\bcf[a-z]{2,4}_[A-Za-z0-9_-]{30,}';

const extensionOf = (publishedPath) => path.posix.extname(publishedPath).slice(1);

// Cloudflare's asset hash of bytes already in memory.
function assetHash(bytes, extension) {
  return crypto.createHash('sha256').update(Buffer.from(bytes).toString('base64') + extension).digest('hex').slice(0, 32);
}

// The same, over a stream: base64 is fed in groups of three bytes so the text is identical.
// Shared, as source text, with the worker thread below.
const STREAM_HASH = `
function streamHash(fs, crypto, file, extension, scan, secret, scanLimit) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    let carry = Buffer.alloc(0);
    let size = 0;
    const text = [];
    let textBytes = 0;
    const stream = fs.createReadStream(file, { highWaterMark: 1024 * 1024 });
    stream.on('data', (chunk) => {
      size += chunk.length;
      if (scan && textBytes < scanLimit) { text.push(chunk); textBytes += chunk.length; }
      const all = carry.length ? Buffer.concat([carry, chunk]) : chunk;
      const whole = all.length - (all.length % 3);
      hash.update(all.subarray(0, whole).toString('base64'));
      carry = Buffer.from(all.subarray(whole));
    });
    stream.on('error', reject);
    stream.on('end', () => {
      if (carry.length) hash.update(carry.toString('base64'));
      hash.update(extension);
      const flagged = scan && new RegExp(secret).test(Buffer.concat(text).toString('utf8'));
      resolve({ hash: hash.digest('hex').slice(0, 32), size, flag: flagged ? 'looks-private' : '' });
    });
  });
}`;
// eslint-disable-next-line no-new-func
const streamHash = new Function('fs', 'crypto', 'file', 'extension', 'scan', 'secret', 'scanLimit', `${STREAM_HASH}\nreturn streamHash(fs, crypto, file, extension, scan, secret, scanLimit);`);

const WORKER_SOURCE = `
const { parentPort } = require('node:worker_threads');
const fs = require('node:fs');
const crypto = require('node:crypto');
${STREAM_HASH}
parentPort.on('message', ({ id, file, extension, scan, secret, scanLimit }) => {
  streamHash(fs, crypto, file, extension, scan, secret, scanLimit).then(
    (result) => parentPort.postMessage({ id, result }),
    (error) => parentPort.postMessage({ id, error: { message: error.message, code: error.code } }),
  );
});`;

/**
 * createHasher({ threads }) -> { hash(file, extension, { scan }) -> {hash, size, flag}, close() }
 * Worker threads, started on first use. threads: 0 hashes on the calling thread (tests).
 */
function createHasher({ threads = Math.max(1, Math.min(4, os.cpus().length - 1)) } = {}) {
  if (!threads) {
    return {
      hash: (file, extension, { scan = false } = {}) => streamHash(fs, crypto, file, extension, scan, SECRET, SCAN_LIMIT),
      close: async () => {},
    };
  }
  const pool = [];
  const waiting = new Map();
  let next = 0;
  let turn = 0;
  function worker() {
    if (pool.length < threads) {
      const w = new Worker(WORKER_SOURCE, { eval: true });
      w.on('message', ({ id, result, error }) => {
        const job = waiting.get(id);
        if (!job) return;
        waiting.delete(id);
        if (error) job.reject(Object.assign(new Error(error.message), { code: error.code }));
        else job.resolve(result);
      });
      w.on('error', (error) => {
        for (const [id, job] of waiting) if (job.worker === w) { waiting.delete(id); job.reject(error); }
      });
      pool.push(w);
      return w;
    }
    turn = (turn + 1) % pool.length;
    return pool[turn];
  }
  return {
    hash(file, extension, { scan = false } = {}) {
      return new Promise((resolve, reject) => {
        const id = next++;
        const w = worker();
        waiting.set(id, { resolve, reject, worker: w });
        w.postMessage({ id, file, extension, scan, secret: SECRET, scanLimit: SCAN_LIMIT });
      });
    },
    close: async () => {
      await Promise.all(pool.splice(0).map((w) => w.terminate()));
    },
  };
}

async function identity(file) {
  const stat = await fsp.stat(file, { bigint: true });
  if (!stat.isFile()) throw Object.assign(new Error(`Not a file: ${path.basename(file)}`), { code: 'ENOTFILE' });
  return { size: String(stat.size), mtimeNs: String(stat.mtimeNs), ino: String(stat.ino) };
}
const sameIdentity = (a, b) => !!a && !!b && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ino === b.ino;
const settled = (entry) => /^\d+$/.test(entry.mtimeNs || '') && /^\d+$/.test(entry.at || '') && BigInt(entry.mtimeNs) <= BigInt(entry.at) - SETTLE_NS;
const nowNs = () => BigInt(Date.now()) * 1_000_000n;

function cacheFile(userData, siteId) {
  if (!ID.test(siteId || '')) throw new Error('Invalid publishing ID.');
  return path.join(userData, 'publish-cache', `${siteId}.json`);
}

async function readCache(file) {
  try {
    const value = JSON.parse(await fsp.readFile(file, 'utf8'));
    if (value?.version !== 1 || !value.files || typeof value.files !== 'object') return { files: Object.create(null), meta: {} };
    const out = Object.create(null);
    for (const [name, entry] of Object.entries(value.files)) {
      if (entry && typeof entry.source === 'string' && HASH.test(entry.hash || '')) out[name] = entry;
    }
    const meta = value.meta && typeof value.meta === 'object' && !Array.isArray(value.meta) ? value.meta : {};
    return { files: out, meta };
  } catch {
    return { files: Object.create(null), meta: {} };
  }
}

/**
 * createHashCache({ userData, siteId, hasher }) -> cache
 *   cache.hashAll(entries, { signal, onFile }) -> { hashed: [published paths read this time] }
 *     entries: [{ path, source }] (path is the published path, source the file on disk). Each entry
 *     gets `hash`, `size` and `flag` ('' or 'looks-private'). A file is read only when its size, time
 *     or inode differs from the cached entry, or when it was hashed within two seconds of its last
 *     write. A file that changes while it is read is an error ('changed-while-reading').
 *   cache.save()  writes the cache atomically, keeping only the entries of the last hashAll.
 *   cache.exists()  whether this computer has a cache for the site (has published it).
 *   cache.getMeta(), cache.setMeta(value)  a small object saved with the cache.
 */
function createHashCache({ userData, siteId, hasher }) {
  const file = cacheFile(userData, siteId);
  let entries = null;
  let meta = {};
  let current = Object.create(null);
  async function load() {
    if (entries) return;
    const read = await readCache(file);
    entries = read.files;
    meta = read.meta;
  }
  const own = !hasher;
  hasher = hasher || createHasher();

  async function hashAll(list, { signal, onFile } = {}) {
    await load();
    const hashed = [];
    current = Object.create(null);
    let index = 0;
    const work = async () => {
      while (index < list.length) {
        signal?.throwIfAborted();
        const item = list[index++];
        const before = await identity(item.source);
        const cached = entries[item.path];
        if (cached && cached.source === item.source && sameIdentity(cached, before) && settled(cached)) {
          Object.assign(item, { hash: cached.hash, size: Number(before.size), flag: cached.flag || '' });
          current[item.path] = cached;
        } else {
          const at = String(nowNs());
          const result = await hasher.hash(item.source, extensionOf(item.path), { scan: TEXT.test(item.path) });
          const after = await identity(item.source);
          if (!sameIdentity(before, after) || String(result.size) !== after.size) {
            throw Object.assign(new Error(`A file changed while Studio was reading it: ${item.path}`), { publishCode: 'files-missing', reason: 'changed-while-reading' });
          }
          Object.assign(item, { hash: result.hash, size: Number(after.size), flag: result.flag || '' });
          current[item.path] = { source: item.source, ...after, hash: result.hash, flag: result.flag || '', at };
          hashed.push(item.path);
        }
        onFile?.(item);
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.min(8, Math.max(1, list.length)) }, work));
    } finally {
      if (own) await hasher.close();
    }
    return { hashed };
  }

  async function save() {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    await fsp.writeFile(temp, JSON.stringify({ version: 1, files: current, meta }));
    await fsp.rename(temp, file);
    entries = current;
  }

  async function exists() {
    try {
      await fsp.access(file);
      return true;
    } catch {
      return false;
    }
  }

  // Small facts about the last publish from this computer (CF11: the previous version's scene paths).
  async function getMeta() {
    await load();
    return meta;
  }
  function setMeta(value) {
    meta = value && typeof value === 'object' ? value : {};
  }

  return { hashAll, save, exists, file, getMeta, setMeta };
}

module.exports = { assetHash, extensionOf, createHasher, createHashCache, cacheFile, SECRET };
