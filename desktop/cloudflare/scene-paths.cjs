'use strict';
// Scene paths that never change (plan CF11; README 3.6 and 9.2).
//
// Each scene folder and collision folder is published under `_s/<fingerprint>/<folder>/…`, where
// the fingerprint is taken from the folder's files (their paths and Cloudflare hashes). The
// published configuration points there: `sceneUrls[scene]` in config/hosting.json (read by the
// viewer with the site root as base) and `collider` in config/tour.json (read against
// `collisionBaseUrl`, which must be unset for this). The headers text marks `/_s/*` immutable, so a
// returning visitor asks for no scene file at all. An unchanged scene keeps its path; a changed one
// gets a new path, and the previous version's scene files stay in the new version's file list for
// visitors still in the middle of a visit, unless that would pass the file limit.
//
// A folder is moved only when it is safe: it is not the site root, it holds no file the export
// generated, and nothing else the tour references lies inside it (a thumbnail, audio, a page's
// image…). Otherwise its scene keeps the paths it has, as on any other host.
//
// Pure: works on the listing's entries (with hashes) and the parsed configuration; no file access.

const crypto = require('node:crypto');

const PREFIX = '_s/';
const IMMUTABLE = ['/_s/*', '  Cache-Control: public, max-age=31536000, immutable'];

function decode(ref) {
  try {
    return decodeURIComponent(String(ref).split(/[?#]/)[0]);
  } catch {
    return '';
  }
}
const folderOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const remote = (ref) => /^[a-z][a-z0-9+.-]*:/i.test(String(ref || ''));

function fingerprintOf(folder, files) {
  const hash = crypto.createHash('sha256');
  for (const f of [...files].sort((a, b) => (a.path < b.path ? -1 : 1))) hash.update(`${f.path.slice(folder.length + 1)}\0${f.hash}\0`);
  return hash.digest('hex').slice(0, 16);
}

// Encodes a published path as a relative reference the viewer can resolve.
const toReference = (p) => p.split('/').map(encodeURIComponent).join('/');

/**
 * stablePaths({ entries, project, hosting, references, previous, fileLimit })
 *   entries     [{ path, hash, size, generated, … }] with hashes, without the version file
 *   project, hosting   the exported (published) tour.json and hosting.json, parsed
 *   references  every reference the tour makes (shared/project.mjs allReferences of the export)
 *   previous    { own, carried }: the `_s/` files of the version before ({ [path]: { hash, size, source } }),
 *               and those it carried itself. When nothing of `own` is gone, `carried` is carried again, so
 *               publishing with no change gives the same file list.
 *   fileLimit   the plan's file limit
 * -> { entries, project, hosting, changed, carried, current, headers }
 *   entries   with moved paths, plus carried entries ({ carried: true })
 *   current   the `_s/` entries of this version, to remember for the next publish
 */
function stablePaths({ entries, project, hosting, references, previous = {}, fileLimit = Infinity }) {
  project = structuredClone(project);
  hosting = structuredClone(hosting);
  const scenes = project.scenes || [];
  const splatRefs = new Map(); // scene id -> published path of its splat entry
  const colliderRefs = new Map();
  const collisionBaseSet = hosting.collisionBaseUrl && hosting.collisionBaseUrl !== './';
  for (const s of scenes) {
    const override = hosting.sceneUrls?.[s.id];
    const ref = override || s.source;
    if (ref && !remote(ref) && !(!override && hosting.assetBaseUrl && hosting.assetBaseUrl !== './')) splatRefs.set(s.id, decode(ref).replace(/^\.\//, ''));
    if (s.collider && !remote(s.collider) && !collisionBaseSet) colliderRefs.set(s.id, decode(s.collider).replace(/^\.\//, ''));
  }
  const byPath = new Map(entries.map((e) => [e.path, e]));
  // Candidate folders: those of scene entries and colliders, outermost only.
  let folders = [...new Set([...splatRefs.values(), ...colliderRefs.values()].filter((p) => byPath.has(p)).map(folderOf).filter(Boolean))];
  folders = folders.filter((f) => !folders.some((g) => g !== f && f.startsWith(`${g}/`)));
  const ours = new Set([...splatRefs.values(), ...colliderRefs.values()]);
  const inside = (folder, p) => p.startsWith(`${folder}/`);
  const moved = new Map(); // folder -> new prefix
  for (const folder of folders) {
    if (folder.startsWith('_s/') || folder === '_s') continue;
    const files = entries.filter((e) => inside(folder, e.path));
    if (!files.length || files.some((e) => e.generated)) continue;
    const blocked = references.map(decode).some((r) => r && !remote(r) && inside(folder, r.replace(/^\.\//, '')) && !ours.has(r.replace(/^\.\//, '')));
    if (blocked) continue;
    moved.set(folder, `${PREFIX}${fingerprintOf(folder, files)}/${folder}`);
  }
  const rename = (p) => {
    for (const [folder, prefix] of moved) if (inside(folder, p)) return prefix + p.slice(folder.length);
    return p;
  };
  const out = entries.map((e) => ({ ...e, path: rename(e.path) }));
  hosting.sceneUrls = { ...(hosting.sceneUrls || {}) };
  for (const s of scenes) {
    const splat = splatRefs.get(s.id);
    if (splat && rename(splat) !== splat) hosting.sceneUrls[s.id] = toReference(rename(splat));
    const collider = colliderRefs.get(s.id);
    if (collider && rename(collider) !== collider) s.collider = toReference(rename(collider));
  }
  const current = { own: {}, carried: {} };
  for (const e of out) if (e.path.startsWith(PREFIX)) current.own[e.path] = { hash: e.hash, size: e.size, source: e.source, contentType: e.contentType };
  // The previous version's scene files that this one no longer has, folder by folder, while the
  // file limit allows. They are the first thing dropped when it does not.
  const have = new Set(out.map((e) => e.path));
  const groups = new Map();
  const gone = (list) => Object.entries(list || {}).filter(([p]) => !have.has(p));
  let candidates = gone(previous?.own);
  if (!candidates.length) candidates = gone(previous?.carried);
  for (const [p, v] of candidates) {
    if (!p.startsWith(PREFIX) || have.has(p) || !/^[0-9a-f]{32}$/.test(v?.hash || '') || !Number.isSafeInteger(v?.size)) continue;
    const key = p.split('/').slice(0, 2).join('/');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ path: p, hash: v.hash, size: v.size, source: v.source || '', carried: true, contentType: v.contentType });
  }
  const carried = [];
  let count = out.length;
  for (const key of [...groups.keys()].sort()) {
    const group = groups.get(key);
    if (count + group.length > fileLimit) continue;
    carried.push(...group);
    count += group.length;
  }
  for (const e of carried) current.carried[e.path] = { hash: e.hash, size: e.size, source: e.source, contentType: e.contentType };
  const changed = moved.size > 0;
  return { entries: out.concat(carried), project, hosting, changed, carried, current, moved: Object.fromEntries(moved), headers: IMMUTABLE };
}

module.exports = { stablePaths, fingerprintOf, IMMUTABLE, PREFIX };
