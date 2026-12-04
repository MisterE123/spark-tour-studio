'use strict';
// Published paths (the names a tour's files have on the web), the same on every operating system.

const path = require('node:path');

// The published path of a staged file: always '/'-separated, whatever the operating system (Cloudflare's manifest,
// the version file and the worker's paths all use it). `pathModule` is for tests (path.win32 on Linux).
const toName = (site, file, pathModule = path) => pathModule.relative(site, file).split(pathModule.sep).join('/');
// A published path: relative, '/'-separated, no empty, '.' or '..' segment, no back-slash, no drive letter, no control character.
function validSitePath(name) {
  if (typeof name !== 'string' || !name || name.length > 1024) return false;
  if (name.includes('\\') || /^[A-Za-z]:/.test(name) || name.startsWith('/') || /[\u0000-\u001f\u007f]/.test(name)) return false;
  return name.split('/').every((segment) => segment && segment !== '.' && segment !== '..');
}

module.exports = { toName, validSitePath };
