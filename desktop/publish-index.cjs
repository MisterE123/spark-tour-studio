'use strict';

// Build a website tree without asking Git to read assets whose prior blobs
// were verified by the export layer. All writes use a throwaway index.
const path = require('node:path');
const { runGit } = require('./git.cjs');
const { privatePath } = require('./git-network.cjs');

function normalize(name) {
  if (typeof name !== 'string' || !name || name.length > 8192 || name.includes('\\')
      || name.includes('\0') || path.posix.isAbsolute(name)
      || name.split('/').some(part => !part || part === '.' || part === '..' || part.toLowerCase() === '.git')
      || privatePath(name)) throw Error('Invalid website publication path.');
  return name;
}

const key = process.platform === 'win32' ? name => name.toLowerCase() : name => name;
const ancestors = name => name.split('/').slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join('/'));
const serialize = names => Buffer.from(names.join('\0') + '\0');

function planDelta({ existing, previous, written, retained }) {
  const managed = new Set(previous.map(normalize));
  const old = new Map(existing.map(entry => [key(entry.path), entry]));
  const next = new Map();
  const blocked = new Set();
  const parentsOfBlocked = new Set();
  for (const entry of existing) {
    if (managed.has(entry.path)) continue;
    blocked.add(key(entry.path));
    for (const parent of ancestors(key(entry.path))) parentsOfBlocked.add(parent);
  }
  const add = (item, reuse) => {
    const name = normalize(item);
    const id = key(name);
    if (next.has(id)) throw Error('Conflicting website publication paths: ' + name);
    if (blocked.has(id) || parentsOfBlocked.has(id) || ancestors(id).some(parent => blocked.has(parent))) {
      throw Error('Publishing would overwrite an unrelated tracked file: ' + name);
    }
    if (reuse) {
      const entry = old.get(id);
      if (!managed.has(name) || entry?.path !== name || entry.mode !== '100644') {
        throw Error('No reusable publication blob for ' + name);
      }
    }
    next.set(id, name);
  };
  for (const name of written) add(name, false);
  for (const name of retained) add(name, true);
  for (const id of next.keys()) {
    if (ancestors(id).some(parent => next.has(parent))) throw Error('Conflicting website publication paths: ' + next.get(id));
  }
  return {
    remove: existing.filter(entry => managed.has(entry.path) && next.get(key(entry.path)) !== entry.path).map(entry => entry.path),
    add: [...written],
    keep: [...retained],
  };
}

async function stageDelta({ git, root, indexFile, base, previous = [], written, retained = [], signal, run = runGit }) {
  if (!path.isAbsolute(indexFile || '')) throw Error('Website staging requires an isolated index.');
  if (base && !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(base)) throw Error('Invalid publication base.');
  const cmd = (args, options) => run(git.executable, root, args, { indexFile, signal, ...options });
  const existing = base ? (await cmd(['ls-tree', '-rz', base])).output.split('\0').filter(Boolean).map(row => {
    const tab = row.indexOf('\t');
    const [mode] = row.slice(0, tab).split(' ');
    return { mode, path: row.slice(tab + 1) };
  }) : [];
  const delta = planDelta({ existing, previous, written, retained });
  await cmd(base ? ['read-tree', base] : ['read-tree', '--empty']);
  for (let offset = 0; offset < delta.remove.length; offset += 128) {
    await cmd(['update-index', '--force-remove', '-z', '--stdin'], { input: serialize(delta.remove.slice(offset, offset + 128)) });
  }
  for (let offset = 0; offset < delta.add.length; offset += 128) {
    await cmd(['add', '--pathspec-from-file=-', '--pathspec-file-nul'], { input: serialize(delta.add.slice(offset, offset + 128)) });
  }
  return { ...delta, tree: (await cmd(['write-tree'])).output.trim() };
}

module.exports = { planDelta, stageDelta };
