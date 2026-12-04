// Cloudflare is experimental and lands on main behind its tile: nothing of it runs unless the author chooses it.
// Making Studio's Cloudflare objects (as desktop/main.cjs does at start) reads no file, asks the system's store for
// nothing and contacts nothing; publishing status and the run controller for local and GitHub never call into it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createCredentialStore } = require('../desktop/cloudflare/credentials.cjs');
const { createConnection } = require('../desktop/cloudflare/connect.cjs');
const { cloudflareHandlers } = require('../desktop/cloudflare/bridge.cjs');
const { cloudflareMethod } = require('../desktop/publish-methods/cloudflare.cjs');
const { registry } = require('../desktop/publish-methods/index.cjs');
const { createPublishRun } = require('../desktop/publish-run.cjs');
const record = require('../desktop/publish-record.cjs');
const publishStatus = require('../desktop/publish-status.cjs');

// Records every use; any call at all is a failure of this test.
function spy(name, calls) {
  return new Proxy({}, { get: (_t, key) => (...args) => { calls.push(`${name}.${String(key)}`); throw new Error(`${name}.${String(key)} was used`); } });
}

test('making the Cloudflare connection, its handlers and the destination touches no file, no store and no network', async () => {
  const calls = [];
  const userData = await fs.mkdtemp(path.join(os.tmpdir(), 'cf-inert-'));
  const store = createCredentialStore({ userData, safeStorage: spy('safeStorage', calls), fs: spy('fs', calls) });
  const connection = createConnection({ store, createClient: () => { calls.push('createClient'); throw new Error('no client'); } });
  const handlers = cloudflareHandlers({ connection, openExternal: () => calls.push('openExternal'), licence: {}, checkLive: () => calls.push('checkLive') });
  assert.ok(handlers['cloudflare:connect'], 'the handlers exist');
  const options = { userData, dist: userData, cloudflare: { connection, cache: path.join(userData, 'site-staging') } };
  cloudflareMethod(options);
  registry(options);
  createPublishRun({ ...options, git: undefined });
  assert.deepEqual(calls, []);
  assert.deepEqual(await fs.readdir(userData), [], 'no file was written');
});

test('status and versions for local and GitHub never call into Cloudflare', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cf-inert-project-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await record.writePlace(root, 'local', { siteId: 'site-abcdefgh', folder: path.join(root, 'site'), includeHosted: false, last: { status: 'exported', publishedAt: '2026-12-03T10:00:00Z' } });
  const asked = [];
  const out = await publishStatus.status({
    projectRoot: root, project: { title: 'T', scenes: [], pages: [] }, hosting: {}, online: true,
    localStatus: ({ destination }) => { asked.push('local:' + destination); return null; },
    destinationStatus: async ({ destination }) => { asked.push('remote:' + destination); return {}; },
  });
  assert.equal(out.current, 'local');
  assert.ok(!asked.some((a) => a.endsWith(':cloudflare')), JSON.stringify(asked));
  // The run controller with Studio's real registry: the Cloudflare destination is there but never asked.
  const calls = [];
  const connection = spy('connection', calls);
  const run = createPublishRun({ userData: root, dist: root, cloudflare: { connection } });
  assert.deepEqual(await run.listPublishedVersions({ destination: 'local', root }), { kept: false, versions: [] });
  assert.deepEqual(calls, []);
});
