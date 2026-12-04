'use strict';
// What an unfinished first publish from this project left in Cloudflare (the owner's first real attempt: a
// bucket made just as storage was switched on, left empty; then a publish under another name).
//
// Cloudflare cannot tell Studio that it made an empty bucket: there is nothing in it to recognise. The only
// evidence is local: before its first remote create, a publish notes its intent in the project's record
// (places.cloudflare.pending, then .unfinished once the author moves to another name): the name, the
// site's ID, when, and the bucket with its time. Studio removes a leftover only if ALL hold:
//   bucket  the record names it; Cloudflare dates it after the noted time (minus ten minutes of clock
//           difference); it holds nothing, or only Studio's marker naming this attempt's site and name.
//   Worker  the record names it; it carries Studio's tag and this attempt's site tag; Cloudflare dates it
//           after the noted time; every version it has is one Studio made for this site.
// Anything else is left where it is, with the reason, so the author can remove it in the dashboard.
// Never from the name alone. Every call runs inside connection.use(): no token is seen here.
//
// createLeftovers({ client, s3, accountId, now }) -> { check(items), remove(items) }
//   items  [{ name, siteId, at, bucket?, bucketAt? }]   (the record's entries)
//   check  -> [{ kind: 'bucket'|'worker', name, state: 'removable'|'kept'|'gone', reason? }]
//   remove -> the same, with state 'removed' for what was removed

const { parseMessage, TAG, createWorkersHost } = require('./workers-host.cjs');
const { MARKER_KEY, FORMAT } = require('./storage.cjs');

const CLOCK_SKEW_MS = 10 * 60 * 1000;
const NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function createLeftovers({ client, s3, accountId, now = Date.now } = {}) {
  if (!/^[A-Za-z0-9]{8,64}$/.test(accountId || '')) throw new Error('A Cloudflare account ID is required.');
  const a = `/accounts/${accountId}`;
  const after = (created, noted) => {
    const c = Date.parse(created || ''), n = Date.parse(noted || '');
    return Number.isFinite(c) && Number.isFinite(n) && c >= n - CLOCK_SKEW_MS;
  };
  const gone = (error) => error?.code === 'place-gone' || error?.status === 404;

  async function checkBucket(item) {
    const out = { kind: 'bucket', name: item.bucket };
    let info;
    try {
      info = await client.request('GET', `${a}/r2/buckets/${encodeURIComponent(item.bucket)}`);
    } catch (error) {
      if (gone(error)) return { ...out, state: 'gone' };
      throw error;
    }
    if (!after(info?.creation_date, item.bucketAt)) return { ...out, state: 'kept', reason: 'older' };
    const listed = await s3().listV2(item.bucket, { maxKeys: 3 });
    const keys = listed.objects.map((o) => o.key);
    if (listed.isTruncated || keys.some((k) => k !== MARKER_KEY)) return { ...out, state: 'kept', reason: 'holds-files' };
    if (keys.includes(MARKER_KEY)) {
      const got = await s3().get(item.bucket, MARKER_KEY);
      let marker = null;
      try { marker = JSON.parse(got?.body?.toString('utf8') || ''); } catch {}
      if (marker?.format !== FORMAT || marker.siteId !== item.siteId || marker.worker !== item.name) return { ...out, state: 'kept', reason: 'not-ours' };
    }
    return { ...out, state: 'removable', marked: keys.includes(MARKER_KEY) };
  }

  async function checkWorker(item) {
    const out = { kind: 'worker', name: item.name };
    const route = `${a}/workers/scripts/${encodeURIComponent(item.name)}`;
    let settings;
    try {
      settings = await client.request('GET', `${route}/settings`);
    } catch (error) {
      if (gone(error)) return { ...out, state: 'gone' };
      throw error;
    }
    const tags = Array.isArray(settings?.tags) ? settings.tags : [];
    if (!tags.includes(TAG) || !tags.includes(`site-${item.siteId}`)) return { ...out, state: 'kept', reason: 'not-ours' };
    const scripts = await client.request('GET', `${a}/workers/scripts`);
    const script = (Array.isArray(scripts) ? scripts : []).find((s) => s?.id === item.name);
    if (!after(script?.created_on, item.at)) return { ...out, state: 'kept', reason: 'older' };
    // Every version must carry Studio's message for this attempt's site (where Cloudflare shows messages: the
    // newer versions list, workers-host.cjs). No record of version IDs exists for an unfinished attempt.
    const { items, messages } = await createWorkersHost({ client, accountId, now }).versionMessages(item.name);
    if (items.some((v) => parseMessage(messages.get(v?.id))?.siteId !== item.siteId)) return { ...out, state: 'kept', reason: 'other-versions' };
    return { ...out, state: 'removable' };
  }

  const usable = (item) => item && NAME.test(item.name || '') && typeof item.siteId === 'string' && item.siteId;
  async function check(items = []) {
    const out = [];
    for (const item of items.filter(usable)) {
      if (item.at) out.push(await checkWorker(item).catch((error) => ({ kind: 'worker', name: item.name, state: 'kept', reason: 'no-answer', technical: error?.technical || error?.message })));
      if (item.bucket && item.bucketAt) out.push(await checkBucket(item).catch((error) => ({ kind: 'bucket', name: item.bucket, state: 'kept', reason: 'no-answer', technical: error?.technical || error?.message })));
    }
    return out;
  }

  // Checks each one again just before removing it, then removes only what is removable.
  async function remove(items = []) {
    const out = [];
    for (const item of items.filter(usable)) {
      if (item.at) {
        const found = await checkWorker(item).catch((error) => ({ kind: 'worker', name: item.name, state: 'kept', reason: 'no-answer', technical: error?.technical || error?.message }));
        if (found.state === 'removable') {
          await client.request('DELETE', `${a}/workers/scripts/${encodeURIComponent(item.name)}?force=true`);
          out.push({ ...found, state: 'removed' });
        } else out.push(found);
      }
      if (item.bucket && item.bucketAt) {
        const found = await checkBucket(item).catch((error) => ({ kind: 'bucket', name: item.bucket, state: 'kept', reason: 'no-answer', technical: error?.technical || error?.message }));
        if (found.state === 'removable') {
          if (found.marked) await s3().deleteObjects(item.bucket, [MARKER_KEY]);
          try {
            await client.request('DELETE', `${a}/r2/buckets/${encodeURIComponent(item.bucket)}`);
            out.push({ kind: 'bucket', name: item.bucket, state: 'removed' });
          } catch (error) {
            out.push({ kind: 'bucket', name: item.bucket, state: 'kept', reason: error?.status === 409 ? 'holds-files' : 'no-answer', technical: error?.technical || error?.message });
          }
        } else out.push(found);
      }
    }
    return out;
  }

  return { check, remove };
}

module.exports = { createLeftovers };
