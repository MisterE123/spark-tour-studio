// Issue #45: the round trip for a tour published by this Studio, against a GitHub stand-in (a bare Git repository and an
// API answered from it). Publish a new project to GitHub; on another computer (another profile, a copy of the project, no
// publishing record) "Connect this project to it" finds it and downloads it; the project then matches what is published
// and can publish an update. A tour published by an earlier Studio is refused as that, not as a sign-in.
// Issue #47: connecting from an empty project opens the tour as the project; an unrelated project is never connected silently.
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

// Issue #47: recovering a published tour ends with that tour as the open, editable project, and an unrelated project is
// never connected to it without the explicit choice. A tour with scenes, views, bubbles and pictures.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
async function richTour(root) {
  const {addContentBubble} = await import('../shared/authoring.mjs');
  const project = blankProject(); project.title = 'Harbour';
  project.scenes = [newScene('quay', 'Quay', 'https://example.invalid/quay.sog'), newScene('hall', 'Hall', 'https://example.invalid/hall.sog')];
  project.startScene = 'quay';
  for (const [i, scene] of project.scenes.entries()) scene.viewpoints.push({id: 'window', name: 'Window ' + i, position: [1, 1.7, 0], rotation: [0, 0.5, 0]});
  addContentBubble(project, 'quay', 'boats', [0, 1, 0]); addContentBubble(project, 'quay', 'crane', [1, 1, 0]); addContentBubble(project, 'hall', 'clock', [0, 2, 0]);
  project.pages[0].blocks.push({type: 'image', text: 'Boats at dawn', url: 'media/boats.png'});
  project.cover = 'media/cover.png';
  await fs.mkdir(path.join(root, 'media'), {recursive: true});
  await fs.writeFile(path.join(root, 'media', 'cover.png'), PNG); await fs.writeFile(path.join(root, 'media', 'boats.png'), PNG);
  return project;
}
const recover = require('../desktop/publish-recover.cjs');
const summary = project => ({title: project.title, scenes: project.scenes.map(s => s.id), views: project.scenes.map(s => s.viewpoints.length), bubbles: project.scenes.map(s => s.hotspots.length), cover: project.cover});

async function publishedRich(t) {
  const f = await standIn(t);
  const first = await f.computer('first');
  const project = await richTour(first.root);
  const events = [];
  const published = await first.controller.now(tourOf(first.root, project), {destination: 'github', setup: {name: 'harbour'}, progress: event => events.push(event)});
  assert.equal(published.state, 'in-sync', JSON.stringify(published));
  return {f, first, project, events, head: (await f.raw(f.bare, ['rev-parse', 'refs/heads/main'])).output.trim(), siteId: (await records.readRecord(first.root)).places.github.siteId};
}

test('Sending to GitHub reports {sent} of {total} in bytes on a small publish, and the panel shows it', async t => {
  const {events} = await publishedRich(t);
  const counted = events.filter(e => e.step === 'uploading' && Number.isFinite(e.totalBytes));
  assert.ok(counted.length >= 2, JSON.stringify(events.filter(e => e.step === 'uploading')));
  assert.ok(counted[0].totalBytes > 0); assert.equal(counted[0].sentBytes, 0);
  assert.equal(counted.at(-1).sentBytes, counted.at(-1).totalBytes, 'ends with everything sent');
  const {registerHooks} = await import('node:module');
  const hook = registerHooks({resolve(specifier, context, next) { if (/^\.\/[\w-]+$/.test(specifier) && /\/src\/[\w-]+\.ts$/.test(context.parentURL ?? '')) return next(specifier + '.ts', context); return next(specifier, context); }});
  const {progressFrom} = await import('../src/editor-publish-map.ts');
  const text = await import('../src/publish-panel-text.ts');
  hook.deregister();
  const shown = progressFrom('github', counted.at(-1));
  assert.equal(shown.step, 'sending'); assert.equal(shown.totalBytes, counted.at(-1).totalBytes);
  assert.match(text.stepLabel('github', shown.step, shown.sentBytes, shown.totalBytes), /^Sending to GitHub · .+ of .+$/);
});

test('connecting from a new, empty project opens the published tour as the project; it matches and publishes an update', async t => {
  const {f, project, head, siteId} = await publishedRich(t);
  const second = await f.computer('second');
  const empty = blankProject();
  await fs.mkdir(path.join(second.root, 'config'), {recursive: true});
  await fs.writeFile(path.join(second.root, 'config', 'tour.json'), JSON.stringify(empty));
  await fs.writeFile(path.join(second.root, 'autosave.json'), '{}');
  const plan = await second.method.inspectAttach({address: f.repository, place: {}});
  assert.equal(await recover.relationTo({root: second.root, project: empty, hosting: {assetBaseUrl: './', sceneUrls: {}}, plan}), 'empty');
  assert.ok(recover.allowed('empty', 'open-here')); assert.ok(!recover.allowed('empty', 'connect'));
  const connected = await second.method.attach({root: second.root, address: f.repository, confirm: plan, bring: true, clearRecovery: async root => fs.rm(path.join(root, 'autosave.json'), {force: true})});
  assert.equal(connected.projectRoot, await fs.realpath(second.root));
  // The open project is now the recovered tour: scenes, views, bubbles and pictures.
  const opened = await recover.readProject(second.root);
  assert.deepEqual(summary(opened.project), summary(project));
  assert.ok(opened.project.pages.some(page => page.blocks.some(block => block.url === 'media/boats.png')));
  for (const picture of ['media/cover.png', 'media/boats.png']) assert.deepEqual(await fs.readFile(path.join(second.root, picture)), PNG);
  await assert.rejects(fs.stat(path.join(second.root, 'autosave.json')), {code: 'ENOENT'}, 'the empty project\'s autosave does not come back');
  await assert.rejects(fs.stat(path.join(second.root, 'config', 'site-publication.json')), {code: 'ENOENT'});
  await assert.rejects(fs.stat(path.join(second.root, '.git')), {code: 'ENOENT'});
  const place = (await records.readRecord(second.root)).places.github;
  assert.equal(place.siteId, siteId); assert.equal(place.last.commit, head);
  const status = await publishStatus.status({projectRoot: second.root, project: opened.project, hosting: opened.hosting, sources: {}, userData: second.userData, git: f.git, run: f.run});
  assert.equal(status.state, 'in-sync', JSON.stringify(status));
  // An update publishes on top of the published history, as the same tour.
  opened.project.title = 'Harbour, updated';
  const update = await second.controller.now(tourOf(second.root, opened.project), {destination: 'github', setup: {}});
  assert.equal(update.state, 'in-sync', JSON.stringify(update));
  assert.equal((await f.raw(f.bare, ['rev-parse', 'refs/heads/main~1'])).output.trim(), head);
  assert.equal(JSON.parse((await f.raw(f.bare, ['show', 'main:config/site-publication.json'])).output).siteId, siteId);
  assert.equal(JSON.parse((await f.raw(f.bare, ['show', 'main:config/tour.json'])).output).title, 'Harbour, updated');
});

test('an unrelated project is never connected silently: the published tour opens in a new folder; connecting anyway is a separate choice', async t => {
  const {f, project, head, siteId} = await publishedRich(t);
  const second = await f.computer('second');
  const other = blankProject(); other.title = 'Garden'; other.scenes = [newScene('lawn', 'Lawn', 'https://example.invalid/lawn.sog')]; other.startScene = 'lawn';
  await fs.mkdir(path.join(second.root, 'config'), {recursive: true});
  await fs.writeFile(path.join(second.root, 'config', 'tour.json'), JSON.stringify(other));
  const plan = await second.method.inspectAttach({address: f.repository, place: {}});
  assert.equal(await recover.relationTo({root: second.root, project: other, hosting: {assetBaseUrl: './', sceneUrls: {}}, plan}), 'different');
  assert.ok(!recover.allowed('different', 'connect'), 'plain Connect is not offered for another tour');
  assert.ok(!recover.allowed('different', 'open-here'), 'another tour is never overwritten');
  assert.ok(recover.allowed('different', 'connect-anyway'));
  // Open the downloaded tour: a new project folder next to this one, named after the tour.
  const folder = await recover.newProjectFolder(second.root, plan.title);
  assert.equal(path.dirname(folder), path.dirname(await fs.realpath(second.root))); assert.equal(path.basename(folder), 'Harbour');
  assert.equal(path.basename(await recover.newProjectFolder(second.root, plan.title)), 'Harbour (2)', 'an existing folder is never reused');
  const connected = await second.method.attach({root: folder, address: f.repository, confirm: plan, bring: true});
  assert.equal(connected.projectRoot, folder); assert.equal(path.basename(connected.folder), 'Harbour website');
  assert.deepEqual(summary((await recover.readProject(folder)).project), summary(project));
  assert.equal((await records.readRecord(folder)).places.github.siteId, siteId);
  // The unrelated project is untouched and still not connected to anything.
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(second.root, 'config', 'tour.json'), 'utf8')), other);
  assert.deepEqual((await records.readRecord(second.root)).places, {});
  assert.equal((await f.raw(f.bare, ['rev-parse', 'refs/heads/main'])).output.trim(), head, 'nothing was published');
  // A copy of the tour's own project is recognised as the same tour by what was published.
  const copy = await f.computer('copy');
  await fs.cp(path.join(f.base, 'first', 'Tour', 'media'), path.join(copy.root, 'media'), {recursive: true});
  assert.equal(await recover.relationTo({root: copy.root, project, hosting: {assetBaseUrl: './', sceneUrls: {}}, plan}), 'same');
});

test('first setup with the project inside another Git work tree is refused before anything is created; a retry reuses an empty repository', async t => {
  const f = await standIn(t);
  const outer = path.join(f.base, 'outer');
  await fs.mkdir(outer); await f.raw(outer, ['init', '-b', 'main']);
  const project = blankProject(); project.title = 'Harbour'; project.scenes = [newScene('quay', 'Quay', 'https://example.invalid/quay.sog')]; project.startScene = 'quay';
  const inside = await f.computer('outer/inside');
  const created = [], create = f.client.createRepository;
  f.client.createRepository = async spec => { created.push(spec); return create(spec); };
  const refused = await inside.controller.now(tourOf(inside.root, project), {destination: 'github', setup: {name: 'harbour'}});
  assert.equal(refused.state, 'failed'); assert.equal(refused.problems[0].code, 'website-inside-git', JSON.stringify(refused));
  assert.equal(await fs.realpath(refused.problems[0].values.folder), await fs.realpath(outer));
  assert.deepEqual(created, [], 'nothing was created on GitHub');
  // A setup that failed after creating the repository: the retry uses that empty repository and creates nothing.
  const elsewhere = await f.computer('elsewhere');
  const prepare = elsewhere.publisher.prepare;let failures = 1;
  elsewhere.publisher.prepare = async (...args) => { if (failures-- > 0) throw Error('The network dropped.'); return prepare(...args); };
  const first = await elsewhere.controller.now(tourOf(elsewhere.root, project), {destination: 'github', setup: {name: 'harbour'}});
  assert.equal(first.state, 'failed'); assert.equal(created.length, 1, 'the repository was created before the failure');
  const retry = await elsewhere.controller.now(tourOf(elsewhere.root, project), {destination: 'github', setup: {name: 'harbour'}});
  assert.equal(retry.state, 'in-sync', JSON.stringify(retry)); assert.equal(created.length, 1, 'the empty repository was reused');
});

// Issue #48: a change made on GitHub outside Studio is noticed and named, listed as a version, and publishing asks
// before replacing it. Files that are not part of the tour (added by hand) are kept by the next publish; the tour's
// own files (here config/tour.json, edited by hand) are replaced by the project's.
test('a change made outside Studio is named, listed and never replaced silently; files added by hand are kept', async t => {
  const f = await standIn(t);
  const first = await f.computer('first');
  const project = blankProject(); project.title = 'Harbour'; project.scenes = [newScene('quay', 'Quay', 'https://example.invalid/quay.sog')]; project.startScene = 'quay';
  const tour = tourOf(first.root, project);
  assert.equal((await first.controller.now(tour, {destination: 'github', setup: {name: 'harbour'}})).state, 'in-sync');
  const studioHead = (await f.raw(f.bare, ['rev-parse', 'refs/heads/main'])).output.trim();
  // On GitHub, by hand: a note added and the tour's title edited.
  const work = path.join(f.base, 'by hand');
  await f.raw(null, ['clone', '--branch', 'main', f.bare, work]);
  await fs.writeFile(path.join(work, 'notes.txt'), 'added on GitHub');
  const data = JSON.parse(await fs.readFile(path.join(work, 'config', 'tour.json'), 'utf8')); data.title = 'Edited on GitHub';
  await fs.writeFile(path.join(work, 'config', 'tour.json'), JSON.stringify(data));
  await f.raw(work, ['add', '.']); await f.raw(work, ['-c', 'user.name=Someone', '-c', 'user.email=someone@example.invalid', 'commit', '-m', 'Edit on GitHub']);
  await f.raw(work, ['push', 'origin', 'main']);
  const handHead = (await f.raw(f.bare, ['rev-parse', 'refs/heads/main'])).output.trim();
  // GitHub's compare answer, as the stand-in's API.
  const api = f.client.api;
  f.client.api = async (endpoint, options) => {
    const compare = endpoint.match(/\/compare\/([a-f0-9]+)\.\.\.([a-f0-9]+)$/);
    if (compare) return {files: (await f.raw(f.bare, ['diff', '--name-only', compare[1], compare[2]])).output.trim().split('\n').map(filename => ({filename}))};
    return api(endpoint, options);
  };
  const place = (await records.readRecord(first.root)).places.github;
  const remote = await first.method.status({place});
  assert.equal(remote.commit, handHead);
  assert.deepEqual(remote.outside, {files: ['config/tour.json', 'notes.txt'], count: 2});
  const status = await publishStatus.status({projectRoot: first.root, ...tour, userData: first.userData, git: f.git, run: f.run, online: true, destinationStatus: () => remote});
  assert.equal(status.state, 'updated-elsewhere'); assert.deepEqual(status.outside.files, ['config/tour.json', 'notes.txt']);
  // Listed as the newest version, changed outside Studio.
  const versions = await first.controller.listPublishedVersions({destination: 'github', root: first.root});
  assert.equal(versions.versions[0].id, handHead); assert.equal(versions.versions[0].source.kind ?? versions.versions[0].source, 'outside-studio');
  // Publishing asks first, and replaces only after the explicit choice.
  project.title = 'Harbour, from the project';
  const asked = await first.controller.now(tour, {destination: 'github', setup: {}});
  assert.equal(asked.state, 'updated-elsewhere'); assert.equal(asked.remoteHead, handHead);
  assert.equal((await f.raw(f.bare, ['rev-parse', 'refs/heads/main'])).output.trim(), handHead, 'nothing replaced without asking');
  const replaced = await first.controller.now(tour, {destination: 'github', setup: {}, confirm: ['replace-newer'], remoteHead: handHead});
  assert.equal(replaced.state, 'in-sync', JSON.stringify(replaced));
  assert.equal(JSON.parse((await f.raw(f.bare, ['show', 'main:config/tour.json'])).output).title, 'Harbour, from the project');
  assert.equal((await f.raw(f.bare, ['show', 'main:notes.txt'])).output, 'added on GitHub', 'a file added by hand is kept');
  assert.equal((await f.raw(f.bare, ['merge-base', '--is-ancestor', handHead, 'main'], {allowFailure: true})).code, 0, 'the changed version stays in the history');
  assert.notEqual(studioHead, handHead);
});
