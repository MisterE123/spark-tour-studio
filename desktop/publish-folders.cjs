'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const saved = require('./publish-record.cjs');
const { contained } = require('./server.cjs');

const absent = error => error?.code === 'ENOENT';
const readOnly = error => ['EACCES', 'EPERM', 'EROFS'].includes(error?.code);

function separate(root, folder) {
  if (contained(root, folder) || contained(folder, root)) throw Error('Choose a website folder separate from the authoring project.');
  return folder;
}

async function candidate({ root, folder, siteId, ops }) {
  try {
    // The final directory itself must be ordinary, not a symlink or junction.
    const state = await ops.lstat(folder);
    if (!state.isDirectory() || state.isSymbolicLink()) return null;
    const canonical = separate(root, await ops.realpath(folder));
    const entries = await ops.readdir(canonical);
    if (!entries.length) return canonical;
    const identity = siteId && await saved.readIdentity(canonical);
    return siteId && identity?.siteId === siteId ? canonical : null;
  } catch (error) {
    if (!absent(error)) throw error;
    try {
      await ops.mkdir(folder);
      return separate(root, await ops.realpath(folder));
    } catch (createError) {
      if (createError.code === 'EEXIST') return null;
      throw createError;
    }
  }
}

const safeTitle = title => String(title || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').trim().replace(/[. ]+$/g, '').slice(0, 100);

async function chooseWebsiteFolder({ root, title, folder, siteId, documents, ops = fs }) {
  const realRoot = await ops.realpath(root);
  if (folder) {
    if (!path.isAbsolute(folder)) throw Error('Choose an absolute website folder.');
    const parent = await ops.realpath(path.dirname(folder));
    const destination = separate(realRoot, path.join(parent, path.basename(folder)));
    const found = await candidate({ root: realRoot, folder: destination, siteId, ops });
    if (!found) throw Error('The website folder already contains unrelated files.');
    return found;
  }
  const tryNames = async (parent, name) => {
    for (let i = 1; i <= 99; i++) {
      const folder = path.join(parent, name + ' website' + (i === 1 ? '' : ' (' + i + ')'));
      const found = await candidate({ root: realRoot, folder, siteId, ops });
      if (found) return found;
    }
    throw Error('Choose a website folder in Details; the automatic names are occupied.');
  };
  try {
    return await tryNames(path.dirname(realRoot), path.basename(realRoot));
  } catch (error) {
    if (!readOnly(error) || !documents || !path.isAbsolute(documents)) throw error;
  }
  const fallback = path.join(await ops.realpath(documents), '3DGS Perspectives');
  await ops.mkdir(fallback, { recursive: true });
  return tryNames(await ops.realpath(fallback), safeTitle(title) || path.basename(realRoot));
}

module.exports = { chooseWebsiteFolder };
