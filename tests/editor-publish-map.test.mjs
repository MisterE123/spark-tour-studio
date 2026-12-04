// The editor's adapter between the real preload bridge and the publish panel (src/editor-publish-map.ts), without Electron.
import test from 'node:test';
import assert from 'node:assert/strict';
import {progressFrom, publishSteps, setupCheckFrom, sizeFrom, versionsFrom} from '../src/editor-publish-map.ts';

test('progress: desktop {step, text} becomes the panel step with index and count, for each destination', () => {
  assert.deepEqual(progressFrom('local', {step: 'checking', text: 'Checking tour files and destination.', canStop: true}), {step: 'checking', index: 1, of: 4, canStop: true});
  assert.deepEqual(progressFrom('local', {step: 'uploading', text: 'Writing the folder.', canStop: true}), {step: 'writing', index: 3, of: 4, canStop: true});
  assert.deepEqual(progressFrom('local', {step: 'confirming', text: 'Checking the folder.', canStop: false}), {step: 'verifying', index: 4, of: 4, canStop: false});
  assert.deepEqual(progressFrom('github', {step: 'building', text: 'x'}), {step: 'building', index: 2, of: 5});
  assert.deepEqual(progressFrom('github', {step: 'uploading', text: 'Sending the saved version.'}), {step: 'sending', index: 3, of: 5});
  assert.deepEqual(progressFrom('github', {step: 'confirming', text: 'Confirming the final GitHub update.', canStop: false}), {step: 'verifying', index: 4, of: 5, canStop: false});
  assert.deepEqual(progressFrom('github', {step: 'waiting', text: 'Waiting for GitHub to show the web page.', canStop: true}), {step: 'waiting-for-web-page', index: 5, of: 5, canStop: true});
  assert.deepEqual(progressFrom('cloudflare', {step: 'uploading', stage: 'storage', sent: 1, total: 2}), {step: 'sending-scene-files', index: 3, of: 6, sentFiles: 1, totalFiles: 2});
  assert.deepEqual(progressFrom('cloudflare', {step: 'uploading', stage: 'site', sent: 1240, total: 6480, canStop: true}), {step: 'sending', index: 4, of: 6, canStop: true, sentFiles: 1240, totalFiles: 6480});
  assert.deepEqual(progressFrom('cloudflare', {step: 'uploading', stage: 'site'}), {step: 'sending', index: 4, of: 6});
  assert.deepEqual(progressFrom('cloudflare', {step: 'uploading', stage: 'site', sent: 10, total: 20, waitSeconds: 30, waitReason: 'rate'}), {step: 'sending', index: 4, of: 6, sentFiles: 10, totalFiles: 20, waitSeconds: 30, waitReason: 'rate'});
  // A retry after no answer is not Cloudflare asking to slow down: the panel words it differently.
  assert.equal(progressFrom('cloudflare', {step: 'uploading', stage: 'site', waitSeconds: 8, waitReason: 'retry'}).waitReason, 'retry');
  // The text is never read: a line that mentions storage does not move the step.
  assert.equal(progressFrom('cloudflare', {step: 'uploading', text: "Sending large files to Cloudflare's storage · 1 of 2"}).step, 'sending');
  assert.deepEqual(progressFrom('cloudflare', {step: 'confirming', stage: 'online', canStop: false}), {step: 'waiting-for-web-page', index: 5, of: 6, canStop: false});
  assert.deepEqual(progressFrom('cloudflare', {step: 'confirming', text: 'Checking the published version.'}), {step: 'verifying', index: 6, of: 6});
  // The end of a run is not a stage: shown as one, it stepped back from the web page wait.
  assert.equal(progressFrom('cloudflare', {step: 'finished', text: 'The tour online is up to date.'}), null);
  assert.equal(progressFrom('github', {step: 'finished'}), null);
  assert.equal(progressFrom('local', {step: 'something-else'}), null);
  for (const [id, list] of Object.entries(publishSteps)) assert.equal(new Set(list).size, list.length, id);
});

test('versions: one desktop shape {kept, versions} becomes the panel list or {kept: false}', () => {
  assert.deepEqual(versionsFrom({kept: false, versions: []}), {kept: false});
  assert.deepEqual(versionsFrom(null), {kept: false});
  assert.deepEqual(versionsFrom({kept: true, versions: []}), []);
  const list = versionsFrom({kept: true, versions: [
    {id: 'v3', publishedAt: '2026-12-03T10:00:00Z', fingerprint: 'abc', newest: true, live: false},
    {id: 'v2', publishedAt: '2026-12-02T10:00:00Z', fingerprint: '', newest: false, live: true},
    {id: '', publishedAt: 'dropped'},
  ]});
  assert.deepEqual(list, [
    {id: 'v3', publishedAt: '2026-12-03T10:00:00Z', newest: true, live: false, source: {kind: 'studio'}},
    {id: 'v2', publishedAt: '2026-12-02T10:00:00Z', newest: false, live: true, source: {kind: 'outside-studio'}},
  ]);
  // The old array answer is still read.
  assert.equal(versionsFrom([{id: 'a', publishedAt: 'x', fingerprint: 'f'}]).length, 1);
});

test('setup checks: local and GitHub as before; Cloudflare passes its own shape and rejects on a problem', () => {
  assert.deepEqual(setupCheckFrom('local', {availability: 'empty', git: 'tracked'}), {state: 'empty', tracked: 'tracked'});
  assert.deepEqual(setupCheckFrom('local', {problems: [{code: 'file-in-the-way'}]}), {state: 'other-files', tracked: 'plain'});
  assert.deepEqual(setupCheckFrom('local', {problems: [{code: 'folder-not-usable', refusal: 'inside-project', technical: 'any wording'}]}), {state: 'inside-project', tracked: 'plain'});
  assert.deepEqual(setupCheckFrom('github', {availability: 'this-tour', private: true}), {state: 'holds-this-tour', private: true});
  assert.deepEqual(setupCheckFrom('github', {problems: [{code: 'file-in-the-way'}]}), {state: 'holds-something-else', private: undefined});
  // Issue #38: a name that holds this tour carries the title and time G6 names; nothing else does.
  assert.deepEqual(setupCheckFrom('github', {availability: 'this-tour', private: false, title: 'Harbour tour', publishedAt: '2026-12-01T10:00:00.000Z'}),
    {state: 'holds-this-tour', private: false, title: 'Harbour tour', date: '2026-12-01T10:00:00.000Z'});
  assert.deepEqual(setupCheckFrom('github', {availability: 'free', private: true, title: 'x', publishedAt: '2026-12-01T10:00:00.000Z'}), {state: 'free', private: true});
  assert.deepEqual(setupCheckFrom('cloudflare', {state: 'free', name: 'harbour-tour', address: 'https://harbour-tour.sub.workers.dev/', account: 'A', needsAccountAddress: false, studioTour: false}),
    {state: 'free', address: 'https://harbour-tour.sub.workers.dev/', account: 'A'});
  assert.deepEqual(setupCheckFrom('cloudflare', {state: 'free', address: '', needsAccountAddress: true}), {state: 'free', needsAccountAddress: true});
  assert.throws(() => setupCheckFrom('cloudflare', {problems: [{code: 'sign-in-needed', technical: 'Connect to Cloudflare to publish.'}]}), e => e.code === 'sign-in-needed');
});

test('size: estimate with files over 25 MB; a preflight storage summary replaces them; the record when published', () => {
  assert.equal(sizeFrom(null, null, undefined), undefined);
  assert.deepEqual(sizeFrom({bytes: 4e9, files: 6482, largeFiles: [{path: 'a.sog', bytes: 1e9}, {path: 'b.sog', bytes: 2e9}]}),
    {bytes: 4e9, hostedFiles: 0, hostedBytes: 0, files: 6482, largeFiles: 2, largeBytes: 3e9});
  assert.deepEqual(sizeFrom({bytes: 1e9, files: 10, largeFiles: []}), {bytes: 1e9, hostedFiles: 0, hostedBytes: 0, files: 10, largeFiles: 0, largeBytes: 0});
  assert.deepEqual(sizeFrom({bytes: 4e9, files: 6482, largeFiles: []}, {count: 3, bytes: 5e9, files: []}).largeFiles, 3);
  assert.deepEqual(sizeFrom(null, null, {bytes: 5, hostedFiles: 0, hostedBytes: 0, files: 2}), {bytes: 5, hostedFiles: 0, hostedBytes: 0, files: 2});
});

// The step the author sees never moves back (GitHub on Windows showed "Checking GitHub has it → Waiting for GitHub to
// show the web page → Checking GitHub has it"): the real run controller's events, through progressFrom and the
// panel's forwardProgress, for every destination, including a late line from an earlier step.
test('progress: the visible step only moves forward, after the panel mapping, for every destination', async () => {
  const {createRequire} = await import('node:module');
  const {mkdtemp} = await import('node:fs/promises');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const {forwardProgress} = await import('../src/editor-publish-map.ts');
  const {createPublishRun} = createRequire(import.meta.url)('../desktop/publish-run.cjs');
  const root = await mkdtemp(join(tmpdir(), 'studio-steps-'));
  const fake = (destination) => ({
    preflight: async () => ({problems: [], config: {}}),
    build: async (tour, {progress}) => { progress('Building.'); return {includeWebPage: destination === 'github', config: {}}; },
    upload: async (site, {progress, onFinal}) => { progress(destination === 'cloudflare' ? {text: 'Sending.', stage: 'site', sent: 1, total: 2} : 'Sending.'); onFinal?.(); return {status: 'uploaded'}; },
    verify: async (site, result, {progress, onPagesWait}) => {
      if (destination === 'github') { progress('Checking.'); onPagesWait(); progress('Waiting for the web page.'); }
      else progress('Checking.');
      return {};
    },
    finish: async () => ({state: 'in-sync'}),
    discard: async () => {},
  });
  for (const destination of ['local', 'github', 'cloudflare']) {
    const run = createPublishRun({methods: new Map([[destination, fake(destination)]])});
    const shown = [];
    let visible = null;
    await run.now({root}, {destination, setup: {}, progress: event => {
      // A late line from an earlier step, as a slow destination can send it.
      for (const e of [event, ...(event.step === 'confirming' ? [{step: 'building', text: 'late'}] : [])]) {
        const mapped = progressFrom(destination, e);
        if (!mapped) continue;
        visible = forwardProgress(visible, mapped);
        shown.push(visible.index);
      }
    }});
    assert.ok(shown.length >= 3, destination + ': ' + shown);
    for (let i = 1; i < shown.length; i++) assert.ok(shown[i] >= shown[i - 1], destination + ' went back: ' + shown.join(' → '));
    if (destination === 'github') assert.equal(visible.step, 'waiting-for-web-page', 'GitHub ends on the web page wait, not back on Checking');
  }
});
