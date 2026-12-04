'use strict';
// The built site as a listing, for destinations that send files rather than keep a website folder
// (plan CF4; main plan D: "offer the built site as a listing without copying scene files").
//
// The tour is exported into a staging folder as for every destination, with two differences:
//   - scene textures, chunks, media and models are never copied: the export only records them
//     (publishTextures.retain), as the GitHub path does for files it can reuse;
//   - scene roots, SOG archives, collision pairs and the viewer's files are linked, not copied,
//     where the disk allows (publishFiles.place), and the link is removed as soon as the export
//     has finished. If a link cannot be made the file is copied, and that copy is removed too.
// The listing then points every such entry at the project's (or the viewer's) own file. What
// remains in staging is only what the export generates: configuration, pages, the version file.
//
// listing.files: [{ path, source, size, mtimeMs, contentType, generated }]
//   path         the published path, '/'-separated, relative to the site root
//   source       the file on disk whose bytes are published under that path
//   generated    true for files written into staging by this publish
// listing.flagged: [{ path, reason }]  files the upload audit refuses; they are not in `files`
// Never in the listing: the launcher, the publishing record and other private editor files.

const fs = require('node:fs/promises');
const path = require('node:path');
const { exportTour } = require('./export.cjs');
const { contained, types } = require('./server.cjs');
const { privatePath } = require('./git-network.cjs');
const { privateStateFile } = require('./server.cjs');

const RETAINABLE = /\.(?:radc|webp|jpe?g|png|avif|gif|mp4|webm|mp3|ogg|wav|glb)$/i;
// Files the export writes again after placing them must never be links to a project file.
const NEVER_LINK = /^(?:index\.html|config\/.*|README\.txt|EXPORT_INCOMPLETE\.txt)$/i;

const contentType = (name) => types[path.posix.extname(name).toLowerCase()] || 'application/octet-stream';
const { toName, validSitePath } = require('./site-paths.cjs');

function excluded(name) {
  if (name === 'Launch Tour.exe' || name === 'EXPORT_INCOMPLETE.txt') return 'launcher';
  if (privateStateFile(name) || privatePath(name)) return 'looks-private';
  return '';
}

/**
 * buildListing({ tour: {root, project, hosting, sources}, cache, dist, exporter, signal, progress })
 *   -> { stage, site, files, flagged, add(name, bytes), discard() }
 * cache: the folder in which a `publish-…` staging folder is made (the existing site-staging folder).
 */
// A folder on this computer (issue #46) builds the same listing and writes each file from its source straight into
// the folder, so a scene file is copied once, not into staging first. It adds:
//   portable     download hosted scene files into staging (Also download hosted scene files)
//   keepFlagged  keep files the upload audit would refuse in `files` too: a folder on this computer gets them, as before
//   launcher     the export is the full folder (README.txt for Launch Tour.exe), the launcher itself not copied
//   onFile       called once for each project or viewer file the export takes, to count the work as it goes
async function buildListing({ tour, cache, dist, exporter = exportTour, signal, progress = () => {}, portable = false, keepFlagged = false, onFile = () => {}, launcher }) {
  signal?.throwIfAborted();
  await fs.mkdir(cache, { recursive: true });
  const stage = await fs.mkdtemp(path.join(await fs.realpath(cache), 'publish-'));
  const site = path.join(stage, 'site');
  await fs.mkdir(site);
  const sources = new Map(); // staged path -> source file
  const placed = new Set(); // staged paths that are links or copies of a source
  const retained = new Map();
  const publishTextures = {
    retained,
    async retain(from, to) {
      signal?.throwIfAborted();
      if (!contained(site, to) || to === site) throw new Error('A retained file is outside the website stage.');
      if (!RETAINABLE.test(to)) throw new Error('This website payload cannot be retained.');
      const stat = await fs.stat(from);
      if (!stat.isFile()) throw new Error('A tour file is not a regular file.');
      sources.set(path.resolve(to), path.resolve(from));
      onFile(from, to, stat.size);
      return stat.size;
    },
    names: () => [...retained.keys()].map((file) => toName(site, file)),
  };
  const publishFiles = {
    async place(from, to) {
      signal?.throwIfAborted();
      const name = toName(site, to);
      const real = await fs.realpath(from);
      if (!NEVER_LINK.test(name)) {
        try {
          await fs.link(real, to);
        } catch {
          await fs.copyFile(real, to);
        }
      } else {
        await fs.copyFile(real, to);
      }
      if (!NEVER_LINK.test(name)) {
        sources.set(path.resolve(to), real);
        placed.add(path.resolve(to));
      }
      onFile(real, to);
    },
  };
  const listing = { stage, site, files: [], flagged: [], add, discard };
  try {
    progress('Building the website…');
    await exporter({
      project: tour.project, hosting: tour.hosting, projectRoot: tour.root, sources: tour.sources || {},
      destination: site, dist, websiteOnly: !launcher, ...(launcher ? { launcher, includeLauncher: false } : {}), portable,
      publishTextures, publishFiles, signal, progress,
    });
    signal?.throwIfAborted();
    const seen = new Set();
    const push = (name, source, stat, generated) => {
      if (!validSitePath(name)) throw new Error(`Studio refused a website file name: ${JSON.stringify(name)}`);
      if (seen.has(name)) return;
      seen.add(name);
      const reason = excluded(name);
      if (reason) {
        if (reason !== 'launcher') listing.flagged.push({ path: name, reason });
        if (!(keepFlagged && reason !== 'launcher')) return;
      }
      listing.files.push({ path: name, source, size: Number(stat.size), mtimeMs: stat.mtimeMs, contentType: contentType(name), generated });
    };
    const walk = async (folder) => {
      for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
        const file = path.join(folder, entry.name);
        if (entry.isSymbolicLink()) throw new Error(`A website file is a symbolic link: ${toName(site, file)}`);
        if (entry.isDirectory()) await walk(file);
        else if (entry.isFile()) {
          const key = path.resolve(file);
          const source = sources.get(key);
          if (source && placed.has(key)) {
            push(toName(site, file), source, await fs.stat(source), false);
            await fs.unlink(file);
          } else push(toName(site, file), file, await fs.stat(file), true);
        }
      }
    };
    await walk(site);
    for (const [to, from] of sources) {
      if (placed.has(to)) continue;
      if (!retained.has(to)) continue;
      push(toName(site, to), from, await fs.stat(from), false);
    }
    listing.files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    return listing;
  } catch (error) {
    await discard();
    throw error;
  }

  // A file this publish generates (the version file, for example), written into staging.
  async function add(name, bytes) {
    const file = path.join(site, ...name.split('/'));
    if (!contained(site, file) || file === site) throw new Error('A generated file is outside the website stage.');
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, bytes);
    const stat = await fs.stat(file);
    listing.files = listing.files.filter((f) => f.path !== name);
    listing.files.push({ path: name, source: file, size: stat.size, mtimeMs: stat.mtimeMs, contentType: contentType(name), generated: true });
    listing.files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    return file;
  }

  async function discard() {
    const base = await fs.realpath(cache).catch(() => null);
    if (!base || !contained(base, stage) || stage === base || !path.basename(stage).startsWith('publish-')) return;
    await fs.rm(stage, { recursive: true, force: true });
  }
}

module.exports = { buildListing, contentType, toName, validSitePath };
