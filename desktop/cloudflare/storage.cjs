'use strict';
// Storage for files over 25 MiB: one R2 bucket per tour (plan CF6, CF8's storage parts; README 2.3,
// 2.6, 2.10, 3.1, 3.2, 3.6, 7 and 8).
//
// The bucket `<name>-files` is made only when the tour has such a file. Its objects:
//   studio/marker.json        { format, siteId, worker }: whose bucket this is. Written right after
//                             Studio creates the bucket, never into a bucket Studio did not create.
//   studio/index.json         which Studio version uses which object, when each object was last in
//                             use, and a deletion in progress
//   big/<hash>/<name>         one file, its key holding Cloudflare's asset hash of its content, so a
//                             key is never reused for other bytes and is never overwritten
// The tour's Worker (big-file-worker.js) serves big/ under /_big/ and under the file's own path, and
// never serves studio/.
//
// What Studio changes, and when:
//   - A bucket is used only when its marker names this tour (siteId and Worker name). A bucket with
//     no marker, or one marked for another Worker, is refused before anything is written
//     (`storage-holds-something-else`). A bucket marked for another Studio tour of the same name
//     needs the author's named confirmation (`different-tour`), which already replaces that tour's
//     Worker; the marker is then rewritten for this tour. It is never taken over silently.
//   - The one unmarked bucket Studio may mark: one it created itself and could not mark (the marker
//     write failed after the create). The destination records the intent to create the bucket on
//     this computer, in the project's publishing record, before the create, and passes it here as
//     `intent: { at }`. An unmarked bucket is then marked only if Cloudflare says it was created
//     after that intent (allowing ten minutes of clock difference) and it holds no object at all.
//     An unmarked bucket that holds anything, or that Studio has no record of creating, is refused.
//   - An object is uploaded only if `HeadObject` does not find it; always by multipart (32 MiB parts,
//     four at a time, `Content-MD5` on each), completed with `If-None-Match: *` so nothing is ever
//     overwritten. An unfinished upload is remembered on this computer (no secret in it) and resumed
//     from the parts R2 lists, each checked against the local bytes.
//   - An object is deleted only when it is under big/, Studio's index records that Studio created it,
//     no kept version uses it, and (after a publish) it has not been in use for seven days. Kept: the
//     newest ten versions in the index, the live one, and every version Cloudflare offers for put back;
//     a version Cloudflare offers that the index does not know, and that is bound to this bucket, stops
//     the clean-up altogether. Studio never lists a bucket to decide what to delete.
//   - A deletion is written into the index before it starts, so an interrupted one is finished by the
//     next run (minus anything a publish has started using again since).
//
// Every remote call goes through the API client (bucket calls) or the S3 client (objects), both
// made by the connection inside connection.use(); nothing here sees the token or the keys.

const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const BIG_FILE_BYTES = 25 * 1024 * 1024; // larger files cannot be website files [S2]
const PART_BYTES = 32 * 1024 * 1024; // README 3.3
const MIN_PART_BYTES = 5 * 1024 * 1024; // R2 [S21]
const MAX_PARTS = 10_000; // R2 [S21]
const PARTS_AT_ONCE = 4;
const KEEP_VERSIONS = 10; // README 3.6
const INDEX_VERSIONS = 100; // Cloudflare keeps the newest 100 deployable [S2]
const UNUSED_MS = 7 * 24 * 60 * 60 * 1000; // README 3.6, decision 4
const MARKER_KEY = 'studio/marker.json';
const INDEX_KEY = 'studio/index.json';
const FORMAT = 'spark-tour-storage';
const BINDING = 'BIG';
const MODULE_NAME = 'big-files.js';
const IMMUTABLE = 'public, max-age=31536000, immutable';
const BIG_KEY = /^big\/[0-9a-f]{32}\/[^/]+$/;
const HASH = /^[0-9a-f]{32}$/;
const NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const CLOCK_SKEW_MS = 10 * 60 * 1000; // between this computer's clock and Cloudflare's

const WORKER_SOURCE = path.join(__dirname, 'big-file-worker.js');
const PLACEHOLDER = '/*PATHS*/{}/*END*/';

function storageError(code, message, fields = {}) {
  return Object.assign(new Error(message), { publishCode: code, code, ...fields });
}

// `<name>-files`, kept within the 63 characters a bucket name may have.
function bucketName(name) {
  if (!NAME.test(name || '')) throw new Error('A tour name is required.');
  const plain = `${name}-files`;
  if (plain.length <= 63) return plain;
  const short = name.slice(0, 50).replace(/-+$/, '');
  return `${short}-${crypto.createHash('sha256').update(name).digest('hex').slice(0, 6)}-files`;
}

function objectKey(hash, publishedPath) {
  if (!HASH.test(hash || '')) throw new Error('A large file has no hash.');
  const base = String(publishedPath).split('/').pop();
  if (!base || base === '.' || base === '..' || /[\u0000-\u001f\u007f\\]/.test(base)) throw new Error(`Studio cannot store ${publishedPath}.`);
  return `big/${hash}/${base}`;
}

// The address the published configuration uses for an object, relative to the site root.
function publicReference(key) {
  const [, hash, base] = key.split('/');
  return `./_big/${hash}/${encodeURIComponent(base)}`;
}

// The Worker module, with the published paths of the large files filled in.
function workerModule(paths = {}) {
  const source = fsSync.readFileSync(WORKER_SOURCE, 'utf8');
  if (!source.includes(PLACEHOLDER)) throw new Error('The large-file Worker is damaged.');
  const clean = {};
  for (const [p, key] of Object.entries(paths).sort(([a], [b]) => (a < b ? -1 : 1))) if (BIG_KEY.test(key)) clean[p] = key;
  return source.replace(PLACEHOLDER, JSON.stringify(clean));
}

// ---------------------------------------------------------------------------
// The index

function emptyIndex({ siteId, name }) {
  return { format: FORMAT, version: 1, siteId, worker: name, live: '', versions: [], objects: {}, deleting: [] };
}

function cleanIndex(value, { siteId, name }) {
  const index = emptyIndex({ siteId, name });
  if (!value || value.format !== FORMAT) return index;
  index.live = typeof value.live === 'string' ? value.live : '';
  if (Array.isArray(value.versions)) {
    for (const v of value.versions) {
      if (!v || typeof v.id !== 'string' || !v.id || index.versions.some((x) => x.id === v.id)) continue;
      index.versions.push({ id: v.id, at: Number(v.at) || 0, keys: Array.isArray(v.keys) ? v.keys.filter((k) => BIG_KEY.test(k)) : [] });
    }
  }
  if (value.objects && typeof value.objects === 'object') {
    for (const [key, o] of Object.entries(value.objects)) {
      if (!BIG_KEY.test(key) || !o) continue;
      index.objects[key] = { size: Number(o.size) || 0, created: Number(o.created) || 0, lastUsed: Number(o.lastUsed) || 0 };
    }
  }
  if (Array.isArray(value.deleting)) index.deleting = [...new Set(value.deleting.filter((k) => BIG_KEY.test(k)))];
  return index;
}

// Versions whose objects are kept: the newest ten in the index, the live one, and any named.
function keptIds(index, extra = []) {
  const ids = new Set(index.versions.slice(0, KEEP_VERSIONS).map((v) => v.id));
  if (index.live) ids.add(index.live);
  for (const id of extra) if (id) ids.add(id);
  return ids;
}

function usedKeys(index, ids) {
  const used = new Set();
  for (const v of index.versions) if (ids.has(v.id)) for (const k of v.keys) used.add(k);
  return used;
}

/**
 * planCleanup(index, { now, keep, minUnusedMs }) -> { remove: [key], index }
 *   keep         version IDs to keep (default: keptIds(index))
 *   minUnusedMs  how long an object must have been out of use (default seven days; 0 when the
 *                author asked to delete earlier versions)
 * Pure. `remove` holds only big/ keys Studio's index records as its own, used by no kept version,
 * plus a deletion that did not finish (minus keys in use again). The returned index lists them
 * under `deleting` and no longer under `objects`.
 */
function planCleanup(index, { now, keep, minUnusedMs = UNUSED_MS } = {}) {
  const ids = keep ? new Set(keep) : keptIds(index);
  const used = usedKeys(index, ids);
  const remove = new Set(index.deleting.filter((k) => BIG_KEY.test(k) && !used.has(k)));
  for (const [key, o] of Object.entries(index.objects)) {
    if (!BIG_KEY.test(key) || used.has(key)) continue;
    if (now - (o.lastUsed || 0) < minUnusedMs) continue;
    remove.add(key);
  }
  const objects = {};
  for (const [key, o] of Object.entries(index.objects)) if (!remove.has(key)) objects[key] = o;
  return { remove: [...remove].sort(), index: { ...index, objects, deleting: [...remove].sort() } };
}

// ---------------------------------------------------------------------------

/**
 * createStorage({ client, s3, accountId, now, log, partBytes, partsAtOnce, stateFile })
 *   client      the API client (bucket calls)
 *   s3()        returns the S3 client for this account (the connection makes it on first use)
 *   stateFile   where unfinished multipart uploads are remembered (no secret in it)
 */
// Right after the author switches storage on, Cloudflare can make a bucket before its storage interface
// accepts the token's keys or finds the bucket (the owner's first real publish: a bucket with nothing in it,
// not even the marker). Studio's first write into a bucket it has just made is tried again for this long.
const READY_WAIT_MS = 2 * 60 * 1000;
const READY_EVERY_MS = 5 * 1000;
const NOT_READY = new Set(['sign-in-needed', 'storage-keys-refused', 'no-permission', 'place-gone', 'no-answer', 'storage-off', 'unexpected']);

function createStorage({ client, s3, accountId, now = Date.now, log = () => {}, partBytes = PART_BYTES, partsAtOnce = PARTS_AT_ONCE, stateFile, sleep = (ms) => new Promise((done) => setTimeout(done, ms)), readyWaitMs = READY_WAIT_MS } = {}) {
  if (!/^[A-Za-z0-9]{8,64}$/.test(accountId || '')) throw new Error('A Cloudflare account ID is required.');
  const a = `/accounts/${accountId}`;
  const objects = () => s3();

  // What the bucket of this name is: absent, this tour's, another Studio tour's, something else's,
  // or storage is not switched on.
  //   intent  { at } when this computer recorded, at that time, that it was about to create this
  //           bucket for this tour: an unmarked bucket made since then and holding nothing is
  //           `ours-unmarked` (Studio's own, its marker never written).
  async function inspect(bucket, { siteId, name, intent }) {
    let info;
    try {
      info = await client.request('GET', `${a}/r2/buckets/${encodeURIComponent(bucket)}`);
    } catch (error) {
      if (error.code === 'place-gone') return { state: 'absent' };
      if (error.code === 'storage-off') return { state: 'storage-off' };
      throw error;
    }
    const got = await objects().get(bucket, MARKER_KEY);
    if (!got) {
      if (await madeByStudio(bucket, info, intent)) return { state: 'ours-unmarked' };
      return { state: 'foreign', reason: 'no-marker' };
    }
    let marker;
    try {
      marker = JSON.parse(got.body.toString('utf8'));
    } catch {
      return { state: 'foreign', reason: 'unreadable-marker' };
    }
    if (marker?.format !== FORMAT || typeof marker.siteId !== 'string') return { state: 'foreign', reason: 'not-studio' };
    if (marker.worker !== name) return { state: 'foreign', reason: 'other-worker' };
    if (marker.siteId !== siteId) return { state: 'other-tour', marker };
    return { state: 'ours', marker };
  }

  // Created after the recorded intent (Cloudflare's creation date), and empty: one request to list
  // at most one key. Only ever asked for a bucket Studio recorded that it was about to create.
  async function madeByStudio(bucket, info, intent) {
    const at = Date.parse(intent?.at || '');
    const created = Date.parse(info?.creation_date || '');
    if (!Number.isFinite(at) || !Number.isFinite(created) || created < at - CLOCK_SKEW_MS) return false;
    const listed = await objects().listV2(bucket, { maxKeys: 1 });
    return !listed.objects.length;
  }

  // Problems that would stop a publish, before anything is sent.
  async function preflight(bucket, { siteId, name, confirm = [], intent }) {
    const found = await inspect(bucket, { siteId, name, intent });
    if (found.state === 'storage-off') return { state: found.state, problems: [{ code: 'storage-off' }] };
    if (found.state === 'foreign') return { state: found.state, problems: [{ code: 'storage-holds-something-else', values: { bucket } }] };
    if (found.state === 'other-tour' && !confirm.includes('different-tour')) return { state: found.state, problems: [{ code: 'different-tour', values: { bucket } }] };
    return { state: found.state, problems: [] };
  }

  async function writeMarker(bucket, { siteId, name }, { overwrite = false } = {}) {
    const body = Buffer.from(JSON.stringify({ format: FORMAT, version: 1, siteId, worker: name, createdAt: new Date(now()).toISOString() }, null, 2));
    return objects().put(bucket, MARKER_KEY, body, { contentType: 'application/json', ifNoneMatch: overwrite ? undefined : '*' });
  }

  // Makes the bucket if it is absent and marks it; refuses one that is not this tour's.
  //   intent          { at }: see inspect()
  //   beforeCreate()  records on this computer, before the create, that Studio is about to make
  //                   this bucket; resolves the intent ({ at }) it recorded
  //   createRefused() Cloudflare said the bucket already exists: it is not Studio's, the intent goes
  // fn() tried again while Cloudflare's storage is still getting ready (see READY_WAIT_MS); onWait(seconds)
  // before each wait, for the panel's line. A stop ends it at once.
  async function whenReady(fn, { onWait, signal } = {}) {
    const started = now();
    for (;;) {
      try {
        return await fn();
      } catch (error) {
        if (signal?.aborted || error?.code === 'stopped' || !NOT_READY.has(error?.code) || now() - started >= readyWaitMs) throw error;
        log(`storage not ready yet (${error.code}); trying again in ${READY_EVERY_MS / 1000} s`);
        onWait?.(READY_EVERY_MS / 1000);
        await sleep(READY_EVERY_MS);
      }
    }
  }

  async function ensure(bucket, { siteId, name, confirm = [], signal, intent, beforeCreate, createRefused, onWait }) {
    let found = await inspect(bucket, { siteId, name, intent });
    if (found.state === 'absent') {
      signal?.throwIfAborted();
      if (beforeCreate) intent = (await beforeCreate()) || intent;
      let made = false;
      try {
        await client.request('POST', `${a}/r2/buckets`, { body: { name: bucket }, signal });
        made = true;
      } catch (error) {
        if (error.status !== 409) throw error; // someone made it meanwhile: look again, as not Studio's
        intent = null;
        await createRefused?.();
      }
      if (made) {
        const marked = await whenReady(() => writeMarker(bucket, { siteId, name }), { onWait, signal });
        if (marked.created) return { created: true };
      }
      found = await inspect(bucket, { siteId, name, intent });
    }
    if (found.state === 'storage-off') throw storageError('storage-off', 'Storage is not switched on in Cloudflare.');
    if (found.state === 'ours') return { created: false };
    if (found.state === 'ours-unmarked') {
      // Studio's own bucket whose marker was never written: marked now, never over another marker.
      const marked = await writeMarker(bucket, { siteId, name });
      if (marked.created) return { created: false, marked: true };
      if ((await inspect(bucket, { siteId, name })).state === 'ours') return { created: false };
    }
    if (found.state === 'other-tour' && confirm.includes('different-tour')) {
      await writeMarker(bucket, { siteId, name }, { overwrite: true });
      return { created: false, adopted: true };
    }
    if (found.state === 'other-tour') throw storageError('different-tour', `The storage bucket ${bucket} holds another tour published by Studio. Studio changes nothing there without your confirmation.`, { problemValues: { bucket, name } });
    throw storageError('storage-holds-something-else', `The storage bucket ${bucket} holds something Studio did not put there for this tour. Studio changes nothing there.`, { problemValues: { bucket } });
  }

  async function readIndex(bucket, who) {
    const got = await objects().get(bucket, INDEX_KEY);
    if (!got) return emptyIndex(who);
    try {
      return cleanIndex(JSON.parse(got.body.toString('utf8')), who);
    } catch {
      throw storageError('unexpected', 'Studio could not read its record in Cloudflare\'s storage. Nothing was deleted.');
    }
  }

  async function writeIndex(bucket, index, signal) {
    const body = Buffer.from(JSON.stringify({ ...index, versions: index.versions.slice(0, INDEX_VERSIONS) }));
    await objects().put(bucket, INDEX_KEY, body, { contentType: 'application/json', signal });
  }

  // Before uploading: every object this publish needs is marked as in use now, so that no clean-up
  // (here or on another computer) removes it while the publish runs.
  async function markInUse(bucket, who, files, signal) {
    const index = await readIndex(bucket, who);
    const t = now();
    const needed = new Set(files.map((f) => f.key));
    for (const f of files) {
      const old = index.objects[f.key];
      index.objects[f.key] = { size: f.size, created: old?.created || t, lastUsed: t };
    }
    index.deleting = index.deleting.filter((k) => !needed.has(k));
    await writeIndex(bucket, index, signal);
    return index;
  }

  // ----- unfinished multipart uploads, on this computer -----------------------

  async function loadState() {
    if (!stateFile) return { uploads: {} };
    try {
      const value = JSON.parse(await fs.readFile(stateFile, 'utf8'));
      return value && typeof value.uploads === 'object' ? value : { uploads: {} };
    } catch {
      return { uploads: {} };
    }
  }
  async function saveState(state) {
    if (!stateFile) return;
    await fs.mkdir(path.dirname(stateFile), { recursive: true });
    const temp = `${stateFile}.${process.pid}.tmp`;
    await fs.writeFile(temp, JSON.stringify(state));
    await fs.rename(temp, stateFile);
  }

  const partSizeFor = (size) => {
    let bytes = Math.max(partBytes, 1);
    if (Math.ceil(size / bytes) > MAX_PARTS) bytes = Math.ceil(size / MAX_PARTS / MIN_PART_BYTES) * MIN_PART_BYTES;
    return bytes;
  };
  const md5hex = (buf) => crypto.createHash('md5').update(buf).digest('hex');
  const bareEtag = (etag) => String(etag || '').replace(/"/g, '');

  async function readPart(handle, number, bytes, size) {
    const offset = (number - 1) * bytes;
    const length = Math.min(bytes, size - offset);
    const buffer = Buffer.alloc(length);
    let read = 0;
    while (read < length) {
      const { bytesRead } = await handle.read(buffer, read, length - read, offset + read);
      if (!bytesRead) throw storageError('files-missing', 'A large file became shorter while it was being sent. Publish again.', { reason: 'changed-while-sending' });
      read += bytesRead;
    }
    return buffer;
  }

  async function sendOne(bucket, file, state, report, signal) {
    const s3c = objects();
    const id = `${bucket}/${file.key}`;
    const bytes = partSizeFor(file.size);
    const count = Math.max(1, Math.ceil(file.size / bytes));
    const done = new Map();
    let uploadId;
    const handle = await fs.open(file.source, 'r');
    try {
      const before = await handle.stat();
      if (before.size !== file.size) throw storageError('files-missing', `A file changed while it was being sent: ${file.path}. Publish again.`, { reason: 'changed-while-sending' });
      const saved = state.uploads[id];
      if (saved && saved.size === file.size && saved.partBytes === bytes && typeof saved.uploadId === 'string') {
        try {
          for (const part of await s3c.listParts(bucket, file.key, saved.uploadId, { signal })) {
            const expected = part.partNumber < count ? bytes : file.size - (count - 1) * bytes;
            if (part.partNumber < 1 || part.partNumber > count || part.size !== expected) continue;
            // A part already there counts only if it is these bytes.
            if (bareEtag(part.etag) === md5hex(await readPart(handle, part.partNumber, bytes, file.size))) done.set(part.partNumber, part.etag);
          }
          uploadId = saved.uploadId;
          log(`resuming ${file.key}: ${done.size} of ${count} parts already in storage`);
        } catch (error) {
          if (error.code !== 'place-gone') throw error; // the unfinished upload expired (seven days [S26])
          delete state.uploads[id];
        }
      }
      if (!uploadId) {
        uploadId = await s3c.createMultipart(bucket, file.key, { contentType: file.contentType || 'application/octet-stream', cacheControl: IMMUTABLE, signal });
        state.uploads[id] = { uploadId, size: file.size, partBytes: bytes, startedAt: now() };
        await saveState(state);
      }
      for (const n of done.keys()) report(Math.min(bytes, file.size - (n - 1) * bytes));
      const queue = [];
      for (let n = 1; n <= count; n += 1) if (!done.has(n)) queue.push(n);
      const worker = async () => {
        while (queue.length) {
          signal?.throwIfAborted();
          const n = queue.shift();
          const body = await readPart(handle, n, bytes, file.size);
          const sent = await s3c.uploadPart(bucket, file.key, uploadId, n, body, { signal });
          done.set(n, sent.etag);
          report(body.length);
        }
      };
      await Promise.all(Array.from({ length: Math.min(partsAtOnce, queue.length) }, worker));
      const after = await handle.stat();
      if (after.size !== before.size || after.mtimeMs !== before.mtimeMs) {
        throw storageError('files-missing', `A file changed while it was being sent: ${file.path}. Publish again.`, { reason: 'changed-while-sending' });
      }
      const parts = [...done.entries()].map(([partNumber, etag]) => ({ partNumber, etag }));
      const completed = await s3c.completeMultipart(bucket, file.key, uploadId, parts, { ifNoneMatch: '*', signal });
      if (!completed.created) {
        // Already there (another computer, or a race): the key names the content, so it is these bytes.
        log(`${file.key} was already in storage; nothing was overwritten`);
        await s3c.abortMultipart(bucket, file.key, uploadId, { signal }).catch(() => {});
      }
      delete state.uploads[id];
      await saveState(state);
    } finally {
      await handle.close();
    }
  }

  /**
   * upload(bucket, { siteId, name, files: [{ path, key, source, size, contentType }], progress, signal })
   *   -> { sent: { files, bytes }, present }
   * Marks every file as in use in the index, then sends those storage lacks.
   */
  async function upload(bucket, { siteId, name, files, progress = () => {}, signal }) {
    const who = { siteId, name };
    await mustBeOurs(bucket, who);
    await markInUse(bucket, who, files, signal);
    const state = await loadState();
    // First what storage already has (one HEAD each), so the counts say only what is really sent
    // (the owner's run showed "0 of 2" for two files already stored).
    const toSend = [];
    let present = 0;
    let presentBytes = 0;
    for (const file of files) {
      signal?.throwIfAborted();
      const there = await objects().head(bucket, file.key, { signal });
      if (there) {
        if (there.size !== file.size) throw storageError('storage-holds-something-else', `Storage holds other bytes under ${file.key}. Studio changes nothing there.`, { problemValues: { bucket } });
        present += 1;
        presentBytes += file.size;
      } else toSend.push(file);
    }
    const totalBytes = toSend.reduce((t, f) => t + f.size, 0);
    const sent = { files: 0, bytes: 0 };
    let doneBytes = 0;
    const tell = () => progress({ sentFiles: sent.files, totalFiles: toSend.length, sentBytes: doneBytes, totalBytes, presentFiles: present, presentBytes });
    tell();
    for (const file of toSend) {
      signal?.throwIfAborted();
      await mustBeOurs(bucket, who); // again before each file sent
      await sendOne(bucket, file, state, (n) => {
        doneBytes += n;
        sent.bytes += n;
        tell();
      }, signal);
      sent.files += 1;
      tell();
    }
    // Unfinished uploads of this bucket that this publish no longer needs are given up.
    const needed = new Set(files.map((f) => `${bucket}/${f.key}`));
    for (const [id, saved] of Object.entries(state.uploads)) {
      if (!id.startsWith(`${bucket}/`) || needed.has(id)) continue;
      await objects().abortMultipart(bucket, id.slice(bucket.length + 1), saved.uploadId, { signal }).catch(() => {});
      delete state.uploads[id];
    }
    await saveState(state);
    return { sent: { files: sent.files, bytes: sent.bytes }, present };
  }

  // Refuses unless the bucket's marker names this tour. Called before every write that is not
  // part of ensure() and upload() (which check it themselves).
  async function mustBeOurs(bucket, who) {
    const found = await inspect(bucket, who);
    if (found.state !== 'ours') throw storageError(found.state === 'storage-off' ? 'storage-off' : 'storage-holds-something-else', `The storage bucket ${bucket} is not this tour's. Studio changes nothing there.`, { problemValues: { bucket } });
  }

  // After a version is made and deployed: it is the newest, it is live, its objects are in use.
  async function recordVersion(bucket, { siteId, name, versionId, keys, signal }) {
    await mustBeOurs(bucket, { siteId, name });
    const index = await readIndex(bucket, { siteId, name });
    index.versions = [{ id: versionId, at: now(), keys: [...new Set(keys)].filter((k) => BIG_KEY.test(k)).sort() }, ...index.versions.filter((v) => v.id !== versionId)];
    index.live = versionId;
    touch(index, keptIds(index));
    await writeIndex(bucket, index, signal);
  }

  function touch(index, ids) {
    const t = now();
    for (const key of usedKeys(index, ids)) if (index.objects[key]) index.objects[key].lastUsed = t;
  }

  // Put back: the version is live again; its objects are in use now.
  async function putBack(bucket, { siteId, name, versionId, signal }) {
    await mustBeOurs(bucket, { siteId, name });
    const index = await readIndex(bucket, { siteId, name });
    index.live = versionId;
    touch(index, keptIds(index));
    await writeIndex(bucket, index, signal);
  }

  // Deletes what the plan says, writing the plan into the index first. The marker is proved again
  // immediately before each batch of deletions.
  async function execute(bucket, plan, signal, who) {
    if (!plan.remove.length) return { deleted: [] };
    await writeIndex(bucket, plan.index, signal);
    const deleted = [];
    for (let i = 0; i < plan.remove.length; i += 1000) {
      signal?.throwIfAborted();
      await mustBeOurs(bucket, who);
      const batch = plan.remove.slice(i, i + 1000);
      const answer = await objects().deleteObjects(bucket, batch, { signal });
      deleted.push(...answer.deleted.filter((k) => batch.includes(k)));
      if (answer.errors.length) throw storageError('unexpected', `Cloudflare's storage did not delete ${answer.errors.length} files. Studio finishes this next time.`);
    }
    await writeIndex(bucket, { ...plan.index, deleting: plan.index.deleting.filter((k) => !deleted.includes(k)) }, signal);
    return { deleted };
  }

  // Is any version Cloudflare offers, but the index does not know, bound to this bucket? Then Studio
  // cannot tell what it uses, and deletes nothing.
  async function unknownUser(index, offered, bindsBucket) {
    const known = new Set(index.versions.map((v) => v.id));
    for (const id of offered) {
      if (!id || known.has(id)) continue;
      if (!bindsBucket || await bindsBucket(id)) return id;
    }
    return '';
  }

  /**
   * cleanup(bucket, { siteId, name, offered, bindsBucket, signal }) -> { deleted, skipped? }
   * After a publish: objects no kept version uses and out of use for seven days. `offered` are the
   * versions Cloudflare offers for put back (kept too); bindsBucket(id) says whether a version is
   * bound to this bucket.
   */
  async function cleanup(bucket, { siteId, name, offered = [], bindsBucket, signal } = {}) {
    const found = await inspect(bucket, { siteId, name });
    if (found.state !== 'ours') return { deleted: [], skipped: found.state };
    const index = await readIndex(bucket, { siteId, name });
    const unknown = await unknownUser(index, offered, bindsBucket);
    if (unknown) return { deleted: [], skipped: 'unknown-version', version: unknown };
    const plan = planCleanup(index, { now: now(), keep: keptIds(index, offered) });
    return execute(bucket, plan, signal, { siteId, name });
  }

  /**
   * afterDeleteVersions(bucket, { siteId, name, remaining, bindsBucket, signal }) -> { deleted, bytes, skipped? }
   * The author deleted earlier versions: only `remaining` (the versions Cloudflare still has) are kept,
   * and objects no remaining version uses are deleted now. Safe to run again after an interruption.
   */
  async function afterDeleteVersions(bucket, { siteId, name, remaining, bindsBucket, signal }) {
    const found = await inspect(bucket, { siteId, name });
    if (found.state !== 'ours') return { deleted: [], bytes: 0, skipped: found.state };
    const index = await readIndex(bucket, { siteId, name });
    const unknown = await unknownUser(index, remaining, bindsBucket);
    if (unknown) return { deleted: [], bytes: 0, skipped: 'unknown-version', version: unknown };
    const keep = new Set(remaining);
    index.versions = index.versions.filter((v) => keep.has(v.id));
    if (index.live && !keep.has(index.live)) index.live = remaining[0] || '';
    const plan = planCleanup(index, { now: now(), keep, minUnusedMs: 0 });
    const bytes = plan.remove.reduce((t, k) => t + (index.objects[k]?.size || 0), 0);
    if (!plan.remove.length) {
      await writeIndex(bucket, plan.index, signal);
      return { deleted: [], bytes: 0 };
    }
    const done = await execute(bucket, plan, signal, { siteId, name });
    return { ...done, bytes };
  }

  /**
   * summary(bucket, { siteId, name, remaining }) -> { bytes, earlierBytes } | null
   * For Your tours on Cloudflare (K49, K51, K53): what Studio's index records in this tour's bucket,
   * and how much of it only versions other than `remaining` use (what Delete earlier versions frees).
   * Null when the bucket is not this tour's (its marker is checked first). Reads only Studio's index.
   */
  async function summary(bucket, { siteId, name, remaining = [] }) {
    const found = await inspect(bucket, { siteId, name });
    if (found.state !== 'ours') return null;
    const index = await readIndex(bucket, { siteId, name });
    const used = usedKeys(index, new Set(remaining.filter(Boolean)));
    let bytes = 0, earlierBytes = 0;
    for (const [key, o] of Object.entries(index.objects)) {
      bytes += o.size || 0;
      if (!used.has(key)) earlierBytes += o.size || 0;
    }
    return { bytes, earlierBytes };
  }

  /**
   * removeAll(bucket, { siteId, name, signal }) -> { deleted, bytes, bucketDeleted, kept?, skipped? }
   * Delete completely (K54), after the tour's Worker is gone: every object Studio's index records as
   * its own (big/ keys only), the marker proved again before each batch; then, only if nothing else is
   * in the bucket, Studio's index and marker and the bucket itself. Anything Studio did not put there
   * stays, and so does the bucket with its marker (`kept: 'other-files'`). A bucket that is not this
   * tour's is not touched (`skipped`). Safe to run again after an interruption.
   */
  async function removeAll(bucket, { siteId, name, signal }) {
    const who = { siteId, name };
    const found = await inspect(bucket, who);
    if (found.state !== 'ours') return { deleted: [], bytes: 0, bucketDeleted: false, skipped: found.state };
    const index = await readIndex(bucket, who);
    const remove = [...new Set([...Object.keys(index.objects), ...index.deleting])].filter((k) => BIG_KEY.test(k)).sort();
    const bytes = remove.reduce((t, k) => t + (index.objects[k]?.size || 0), 0);
    const done = await execute(bucket, { remove, index: { ...index, versions: [], live: '', objects: {}, deleting: remove } }, signal, who);
    // Whatever is left that Studio did not record stays, and so the bucket stays, marked.
    const listed = await objects().listV2(bucket, { maxKeys: 10, signal });
    const others = listed.objects.filter((o) => o.key !== MARKER_KEY && o.key !== INDEX_KEY);
    if (others.length || listed.isTruncated) return { ...done, bytes, bucketDeleted: false, kept: 'other-files' };
    signal?.throwIfAborted();
    await mustBeOurs(bucket, who);
    const answer = await objects().deleteObjects(bucket, [INDEX_KEY, MARKER_KEY], { signal });
    if (answer.errors.length) throw storageError('unexpected', `Cloudflare's storage did not delete Studio's own files in ${bucket}. Studio finishes this next time.`);
    try {
      await client.request('DELETE', `${a}/r2/buckets/${encodeURIComponent(bucket)}`, { signal });
    } catch (error) {
      // Something arrived in the last instant: the bucket stays, marked as this tour's again.
      await writeMarker(bucket, who).catch(() => {});
      if (error.status === 409) return { ...done, bytes, bucketDeleted: false, kept: 'other-files' };
      throw error;
    }
    return { ...done, bytes, bucketDeleted: true };
  }

  return { inspect, preflight, ensure, readIndex, upload, recordVersion, putBack, cleanup, afterDeleteVersions, summary, removeAll };
}

module.exports = {
  createStorage, planCleanup, keptIds, bucketName, objectKey, publicReference, workerModule,
  BIG_FILE_BYTES, PART_BYTES, KEEP_VERSIONS, UNUSED_MS, MARKER_KEY, INDEX_KEY, FORMAT, BINDING, MODULE_NAME, IMMUTABLE, BIG_KEY,
};
