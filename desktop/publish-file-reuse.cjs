// Local-only fingerprints for incremental publication. Never put these in the
// website manifest: inode identity and times belong to this computer.
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const { createHash } = require('node:crypto');

async function signature(file) {
  try {
    const stat = await fs.lstat(file, { bigint: true });
    if (!stat.isFile() || stat.isSymbolicLink()) return null;
    const { size, dev, ino, mtimeNs, ctimeNs } = stat;
    return [size, dev, ino, mtimeNs, ctimeNs].map(String);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

const equal = (a, b) => Array.isArray(a) && Array.isArray(b)
  && a.length === 5 && b.length === 5
  && a.every((value, i) => typeof value === 'string' && value === b[i]);
const trusted = s => s && s[2] !== '0' && s[4] !== '0';

async function digest(file, before, { signal } = {}) {
  signal?.throwIfAborted();
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(file, { signal })) hash.update(bytes);
  const after = await signature(file);
  if (!equal(before, after)) throw Error('A publication file changed during comparison.');
  signal?.throwIfAborted();
  return hash.digest('hex');
}

// The caller resolves and guards the paths, and only supplies previous pairs
// belonging to the same logical output in the same published revision. A prior
// pair means its contents were compared or installed from that source.
// Requiring both inode and change time catches replacements and same-length
// writes even if an editor restores last-modified time.
async function compare(source, destination, previous, options = {}) {
  options.signal?.throwIfAborted();
  const [from, to] = await Promise.all([signature(source), signature(destination)]);
  options.signal?.throwIfAborted();
  if (!from || !to || from[0] !== to[0]) return { unchanged: false, read: false };
  if (trusted(from) && trusted(to) && equal(from, previous?.source) && equal(to, previous?.destination)) {
    return { unchanged: true, read: false, record: { source: from, destination: to } };
  }
  const [a, b] = await Promise.all([digest(source, from, options), digest(destination, to, options)]);
  return { unchanged: a === b, read: true, ...(a === b ? { record: { source: from, destination: to } } : {}) };
}

module.exports = { compare, signature };
