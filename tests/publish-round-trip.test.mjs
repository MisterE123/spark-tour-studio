// Issue #45: the round trip for a tour published by this Studio, against a GitHub stand-in (a bare Git repository and an
// API answered from it). Publish a new project to GitHub; on another computer (another profile, a copy of the project, no
// publishing record) "Connect this project to it" finds it and downloads it; the project then matches what is published
// and can publish an update. A tour published by an earlier Studio is refused as that, not as a sign-in.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {blankProject, newScene} from '../shared/project.mjs';
const require = createRequire(import.meta.url);
const publishing = require('../desktop/publish-run.cjs');
const websites = require('../desktop/site-publish.cjs');
const records = require('../desktop/publish-record.cjs');
const gitTools = require('../desktop/git.cjs');
const publishStatus = require('../desktop/publish-status.cjs');
const {githubMethod} = require('../desktop/publish-methods/github.cjs');
const {networkRunner} = require('../desktop/git-network.cjs');

async function standIn(t) {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'studio round trip ')));
  t.after(() => fs.rm(base, {recursive: true, force: true}));
  const dist = path.join(base, 'Viewer'), bare = path.join(base, 'remote.git');
  await fs.mkdir(path.join(dist, 'assets'), {recursive: true}); await fs.mkdir(path.join(dist, 'licenses'), {recursive: true});
  await fs.writeFile(path.join(dist, 'assets', 'viewer.js'), 'export {};');
  await fs.writeFile(path.join(dist, 'index.html'), '<!doctype html><title>Tour</title>');
  const git = {executable: 'git'}, raw = (dir, args, options) => gitTools.runGit(git.executable, dir, args, options);
  const repository = 'tour-author/harbour', url = 'https://github.com/' + repository;
  let exists = false, privateRepo = true;
  const info = () => ({name: repository, url, cloneUrl: url + '.git', canPush: true, canManagePages: true, private: privateRepo, defaultBranch: 'main'});
  const notFound = () => Object.assign(Error('Not Found (HTTP 404)'), {status: 404});
  const client = {
    authState: async () => ({available: true, authenticated: true, login: 'tour-author', state: 'signed-in'}),
    repository: async name => { if (!exists || name.toLowerCase() !== repository) throw notFound(); return info(); },
    createRepository: async spec => { exists = true; privateRepo = spec.visibility === 'private'; await raw(null, ['init', '--bare', '-b', 'main', bare]); return info(); },
    pages: async () => null,
    api: async endpoint => {
      const contents = endpoint.match(/^repos\/[^/]+\/[^/]+\/contents\/(.+)\?ref=([a-f0-9]+)$/);
      if (contents) {
        const shown = await raw(bare, ['show', contents[2] + ':' + contents[1]], {allowFailure: true});
        if (shown.code) throw notFound();
        return {encoding: 'base64', content: Buffer.from(shown.output).toString('base64')};
      }
      const commit = endpoint.match(/^repos\/[^/]+\/[^/]+\/commits\/([a-f0-9]+)$/);
      if (commit) return {commit: {committer: {date: (await raw(bare, ['log', '-1', '--format=%cI', commit[1]])).output.trim()}}};
      if (endpoint === 'repos/' + repository) return {size: 4};
      if (endpoint.includes('/branches/')) { const head = await raw(bare, ['rev-parse', 'refs/heads/main'], {allowFailure: true}); if (head.code) throw notFound(); return {commit: {sha: head.output.trim()}}; }
      throw notFound();
    },
  };
  // Git sees GitHub's address as the bare repository. (Studio refuses local-path transport when downloading; the stand-in is local.)
  const run = async (exe, dir, args, options) => {
    if (args[0] === 'remote' && args[1] === 'get-url') return {code: 0, output: url + '.git\n', error: ''};
    const mapped = [];
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '-c' && args[i + 1] === 'protocol.file.allow=never') { i++; continue; }
      mapped.push(args[i] === url + '.git' ? bare : args[i]);
    }
    return raw(dir, mapped, options);
  };
  const computer = async name => {
    const root = path.join(base, name, 'Tour'), userData = path.join(base, name, 'profile');
    await fs.mkdir(root, {recursive: true});
    const publisher = websites.publisher({git, cache: path.join(base, name, 'cache'), dist, client, run, estimate: async () => ({missing: []})});
    return {root, userData, publisher, controller: publishing.createPublishRun({git, client, publisher, userData, run}),
      method: githubMethod({git, client, run, network: networkRunner(git, {run}), userData})};
  };
  return {base, git, raw, bare, url, repository, client, run, computer};
}
const tourOf = (root, project) => ({root, project, hosting: {assetBaseUrl: './', sceneUrls: {}}, sources: {}});

test('a tour published by this Studio connects and downloads on another computer, matches, and publishes an update', async t => {
  const f = await standIn(t);
  const project = blankProject(); project.title = 'Harbour'; project.scenes = [newScene('first', 'First', 'https://example.invalid/scene.sog')]; project.startScene = 'first';
  // First computer: a new project, published to GitHub.
  const first = await f.computer('first');
  const published = await first.controller.now(tourOf(first.root, project), {destination: 'github', setup: {name: 'harbour'}});
  assert.equal(published.state, 'in-sync', JSON.stringify(published));
  const head = (await f.raw(f.bare, ['rev-parse', 'refs/heads/main'])).output.trim();
  const siteId = (await records.readRecord(first.root)).places.github.siteId;
  assert.ok(siteId);

  // Second computer: a copy of the project with no publishing record. Find it, then connect.
  const second = await f.computer('second');
  const copy = structuredClone(project);
  const found = await second.method.inspectAttach({address: 'https://github.com/' + f.repository, place: {}});
  assert.equal(found.repository, f.repository); assert.equal(found.revision, head); assert.equal(found.siteId, siteId);
  assert.equal(found.title, 'Harbour'); assert.equal(found.hasProjectIdentity, false);
  const asked = await second.method.attach({root: second.root, address: f.repository});
  assert.equal(asked.needsConfirmation, true, 'connecting is confirmed first');
  const connected = await second.method.attach({root: second.root, address: f.repository, confirm: asked});
  assert.equal(connected.needsConfirmation, false); assert.equal(connected.adopted, false);
  assert.equal((await f.raw(connected.folder, ['rev-parse', 'HEAD'])).output.trim(), head, 'the published history was downloaded');
  const place = (await records.readRecord(second.root)).places.github;
  assert.equal(place.siteId, siteId); assert.equal(place.repository, f.repository); assert.equal(place.last.commit, head);

  // The recovered project opens and matches what is published.
  const status = await publishStatus.status({projectRoot: second.root, project: copy, hosting: tourOf(second.root, copy).hosting, sources: {}, userData: second.userData, git: f.git, run: f.run});
  assert.equal(status.current, 'github'); assert.equal(status.folder, connected.folder);
  assert.equal(status.state, 'in-sync', JSON.stringify(status));
  assert.ok(!status.problem, JSON.stringify(status.problem));

  // And publishes an update from here: the same tour on GitHub gets a new version on top of the first.
  copy.title = 'Harbour, updated';
  const update = await second.controller.now(tourOf(second.root, copy), {destination: 'github', setup: {}});
  assert.equal(update.state, 'in-sync', JSON.stringify(update)); assert.equal(update.unchanged, false);
  const newHead = (await f.raw(f.bare, ['rev-parse', 'refs/heads/main'])).output.trim();
  assert.equal(update.commit, newHead); assert.notEqual(newHead, head);
  assert.equal((await f.raw(f.bare, ['rev-parse', 'refs/heads/main~1'])).output.trim(), head, 'an ordinary new version, history kept');
  const marker = JSON.parse((await f.raw(f.bare, ['show', 'main:config/site-publication.json'])).output);
  assert.equal(marker.siteId, siteId, 'still the same published tour');
  const again = await publishStatus.status({projectRoot: second.root, project: copy, hosting: tourOf(second.root, copy).hosting, sources: {}, userData: second.userData, git: f.git, run: f.run});
  assert.equal(again.state, 'in-sync', JSON.stringify(again));
});

test('a tour published by an earlier Studio is refused as that, with what to do; never as a sign-in', async t => {
  const f = await standIn(t);
  const project = blankProject(); project.title = 'Old harbour'; project.scenes = [newScene('first', 'First', 'https://example.invalid/scene.sog')]; project.startScene = 'first';
  const first = await f.computer('first');
  assert.equal((await first.controller.now(tourOf(first.root, project), {destination: 'github', setup: {name: 'harbour'}})).state, 'in-sync');
  // Rewrite the published version file as an earlier Studio wrote it: no publishing ID.
  const work = path.join(f.base, 'old');
  await f.raw(null, ['clone', '--branch', 'main', f.bare, work]);
  const file = path.join(work, 'config', 'site-publication.json');
  const marker = JSON.parse(await fs.readFile(file, 'utf8'));
  delete marker.siteId; delete marker.revision; delete marker.source;
  await fs.writeFile(file, JSON.stringify(marker));
  await f.raw(work, ['-c', 'user.name=Old Studio', '-c', 'user.email=old@example.invalid', 'commit', '-am', 'Published by an earlier Studio']);
  await f.raw(work, ['push', 'origin', 'main']);
  const second = await f.computer('second');
  await assert.rejects(second.method.inspectAttach({address: f.repository, place: {}}),
    error => error.publishCode === 'published-by-earlier' && /earlier version of Studio/.test(error.message) && /again from its project/.test(error.message));
  await assert.rejects(second.method.attach({root: second.root, address: f.repository}), error => error.publishCode === 'published-by-earlier');
  assert.deepEqual((await records.readRecord(second.root)).places, {}, 'nothing was connected');
});
