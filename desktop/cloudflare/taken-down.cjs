'use strict';
// The own addresses Studio detached when it took a tour down (README 5.6, K52), so that "Put it back
// online" attaches the same ones again (plan CF12). One small file on this computer,
// <userData>/cloudflare-taken-down.json: { "<accountId>/<worker name>/<siteId>": ["tour.example.com"] }.
// No secret, no path. Lost or unreadable, put back online simply attaches nothing; the author can add the
// address again under Details.
//
// createTakenDown(file?) -> { get(key) -> string[], set(key, hostnames), clear(key) }
//   Without a file (tests), kept in memory.

const fs = require('node:fs');
const path = require('node:path');

const KEY = /^[0-9A-Za-z]{8,64}\/[a-z0-9-]{1,63}\/[A-Za-z0-9_-]{8,80}$/;
const HOST = /^[a-z0-9.-]{4,253}$/;

function createTakenDown(file) {
  let memory = {};
  const read = () => {
    if (!file) return memory;
    try {
      const value = JSON.parse(fs.readFileSync(file, 'utf8'));
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch {
      return {};
    }
  };
  const write = (value) => {
    if (!file) { memory = value; return; }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(value, null, 1));
    fs.renameSync(temp, file);
  };
  return {
    get(key) {
      const list = KEY.test(key) ? read()[key] : null;
      return Array.isArray(list) ? list.filter((h) => typeof h === 'string' && HOST.test(h)) : [];
    },
    set(key, hostnames) {
      if (!KEY.test(key)) return;
      const value = read();
      const list = (hostnames || []).filter((h) => typeof h === 'string' && HOST.test(h));
      if (list.length) value[key] = list; else delete value[key];
      write(value);
    },
    clear(key) {
      this.set(key, []);
    },
  };
}

module.exports = { createTakenDown };
