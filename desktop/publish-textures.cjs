'use strict';
const fs = require('node:fs/promises');
const { createHash } = require('node:crypto');
const path = require('node:path');
const { compare } = require('./publish-file-reuse.cjs');
const { atomicJson } = require('./export.cjs');
const { contained } = require('./server.cjs');
const { safeParents } = require('./tour-files.cjs');

async function textureReuse({ cache, site, target, branch, signal }) {
  const dir = path.join(cache, 'file-reuse');
  const identity = createHash('sha256').update(JSON.stringify([target.path, branch])).digest('hex');
  const file = path.join(dir, identity + '.json');
  const tracked = new Set(target.files);
  const sources = new Map(), verified = new Map(), retained = new Map();
  let old = {};
  const canUse = target.head && target.currentBranch === branch && target.currentHead === target.head;
  if (canUse) {
    try {
      const data = JSON.parse(await fs.readFile(file, 'utf8'));
      if (data.version === 1 && data.commit === target.head) old = data.files || {};
    } catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    }
  }
  const getName = dst => {
    if (dst === site || !contained(site, dst)) throw Error('Retained texture is outside the website stage.');
    return path.relative(site, dst).split(path.sep).join('/');
  };
  async function retain(source, dst) {
    signal?.throwIfAborted();
    const name = getName(dst);
    if (!/\.(?:radc|webp|jpe?g|png|avif|gif|mp4|webm|mp3|ogg|wav|glb)$/i.test(name)) throw Error('This website payload cannot be retained.');
    return retainPayload(source,name,false);
  }
  async function retainPayload(source,name,launcher) {
    signal?.throwIfAborted();sources.set(name, source);
    if (!canUse || !launcher&&!tracked.has(name)) return;
    const live = path.join(target.path, name);
    await safeParents(target.path, live);
    const prior = Object.hasOwn(old, name) ? old[name] : undefined;
    const result = await compare(source, live, prior, { signal });
    if (!result.unchanged) return;
    verified.set(name, result.record);
    return Number(result.record.source[0]);
  }
  async function check() {
    for (const [name, record] of verified) {
      signal?.throwIfAborted();
      const live = path.join(target.path, name);
      await safeParents(target.path, live);
      const result = await compare(sources.get(name), live, record, { signal });
      if (!result.unchanged || result.record.digest !== record.digest
          || JSON.stringify(result.record.source) !== JSON.stringify(record.source)
          || JSON.stringify(result.record.destination) !== JSON.stringify(record.destination)) {
        throw Error('A retained website texture changed. Prepare the website again.');
      }
      verified.set(name, result.record);
    }
  }
  async function remember(commit) {
    const files = Object.create(null);
    for (const [name, source] of sources) {
      const live = path.join(target.path, name);
      await safeParents(target.path, live);
      const item = await compare(source, live, verified.get(name));
      if (item.unchanged) files[name] = item.record;
    }
    await atomicJson(file, { version: 1, commit, files });
  }
  return { retained, retain, retainLauncher:source=>retainPayload(source,'Launch Tour.exe',true), check, remember, names: () => [...retained.keys()].map(getName) };
}
module.exports = { textureReuse };
