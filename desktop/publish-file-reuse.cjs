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
// A write near the comparison can share its recorded NTFS change time, and
// slower local filesystems have coarser clocks. Do not promote such a record
// just because a later stat still matches it; reread the bytes first.
const settleNs = 2_000_000_000n;
const clockNs = () => BigInt(Date.now()) * 1_000_000n;
const settled = (s, observed) => s && s[2] !== '0' && s[4] !== '0'
  && [s[3], s[4], observed].every(value => typeof value === 'string' && /^\d+$/.test(value))
  && BigInt(s[3]) <= BigInt(observed) - settleNs
  && BigInt(s[4]) <= BigInt(observed) - settleNs;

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
// A non-racy match on inode and change time detects replacements and writes
// even if an editor restores last-modified time.
async function compare(source, destination, previous, options = {}) {
  options.signal?.throwIfAborted();
  const observed = String(clockNs());
  const [from, to] = await Promise.all([signature(source), signature(destination)]);
  options.signal?.throwIfAborted();
  if (!from || !to || from[0] !== to[0]) return { unchanged: false, read: false };
  if (/^[0-9a-f]{64}$/.test(previous?.digest ?? '')
      && settled(from, previous.observed) && settled(to, previous.observed)
      && equal(from, previous.source) && equal(to, previous.destination)) {
    return { unchanged: true, read: false, record: previous };
  }
  const [a, b] = await Promise.all([digest(source, from, options), digest(destination, to, options)]);
  return { unchanged: a === b, read: true, ...(a === b ? { record: { source: from, destination: to, observed, digest: a } } : {}) };
}

module.exports = { compare, signature };
