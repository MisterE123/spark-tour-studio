// Every sentence of the publishing panel that carries a count, rendered for 0, 1 and 2 (and "n of total" for each
// total up to 3): one reads in the singular ("1 file", "1 of 3 scenes loads", "The scene loads"), never "1 files",
// "1 of 1 scenes" or "0 of 0". Counts that cannot be one are listed at the end with the reason.
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import test from 'node:test';

const hook = registerHooks({resolve(specifier, context, next) {
  if (specifier === './publish-wording' && /\/(publish-panel-text|cloudflare-panel-text|publish-log)\.ts$/.test(context.parentURL ?? '')) return next('./publish-wording.ts', context);
  return next(specifier, context);
}});
const text = await import('../src/publish-panel-text.ts');
const cf = await import('../src/cloudflare-panel-text.ts');
const {createPublishLog} = await import('../src/publish-log.ts');
const {formatPublishSize} = await import('../src/publish-wording.ts');
hook.deregister();

function wrong(line) {
  const found = [];
  if (/(?:^|[^\d.,])1 (?:other |earlier |slow-down )?(?:scenes|files|versions|seconds|tours|sites|apps|Workers|waits|retries|bytes)\b/.test(line)) found.push('"1 <plural>"');
  if (/\bof 1 (?:scenes|files|versions|Workers)\b/.test(line)) found.push('"of 1 <plural>"');
  if (/\b0 of 0\b/.test(line)) found.push('"0 of 0"');
  if (/\ball 1\b/.test(line)) found.push('"all 1"');
  // The verb follows the first number: "1 of 3 scenes loads", "1 of 3 was sent".
  if (/(?:^|[^\d.,])1 (?:of [\d,]+ )?(?:scene|file|tour|version)s? (?:are|were|load|need|have)\b/.test(line)) found.push('verb after 1');
  if (/(?:^|[^\d.,])1 of [\d,]+ (?:were|are)\b/.test(line)) found.push('verb after 1 of');
  if (/\{[\w ]+\}/.test(line)) found.push('placeholder');
  return found;
}
const counts = [0, 1, 2];
const pairs = [[0, 1], [1, 1], [1, 2], [2, 2], [1, 3], [2, 3]];
const lines = [];
const say = (name, value) => { lines.push([name, typeof value === 'string' ? value : [value.title, value.body, value.headline, value.sentence].filter(Boolean).join(' ')]); };

test('every count sentence reads right for 0, 1 and 2', () => {
  for (const n of counts) {
    say(`L6 ${n}`, text.local.hosted(n, 3e6));
    say(`L6 no size ${n}`, text.local.hosted(n, 0));
    say(`D8 ${n}`, text.sceneFiles.allFound(n, 2e6));
    say(`V1 ${n}`, text.versions.heading(n));
    say(`K3b ${n}`, cf.setup.someLarge(n, 3e7));
    say(`K19 ${n}`, cf.slowDown(n));
    say(`retry ${n}`, cf.retryWait(n));
    say(`storage ready ${n}`, cf.storageReady(n));
    say(`K41 ${n}`, cf.guide.large(n, 3e7));
    say(`other sites ${n}`, cf.guide.separate(n));
    say(`K49 ${n}`, cf.tours.versions(n, '2026-12-01T10:00:00Z'));
    say(`K51 paid ${n}`, cf.tours.paid(n));
    say(`deleted ${n}`, cf.deleteOutcome(n, n));
    say(`files-missing ${n}`, text.problemText('files-missing', {count: n}));
    say(`storage-off ${n}`, cf.problem('storage-off', {n}));
    say(`size ${n}`, formatPublishSize(n));
    for (const storage of [undefined, 0, 5e6]) {
      if (n > 0) say(`K53 ${n} ${storage}`, cf.deleteVersions(n, 'Harbour', storage));
      if (n > 0) say(`K53 others ${n} ${storage}`, cf.deleteVersions(n + 1, 'Harbour', storage, n));
      say(`K54 ${n} ${storage}`, cf.deleteTour('Harbour', 'https://h.example/', n, 'harbour', storage));
    }
    say(`stored ${n}`, cf.stepLabel({step: 'sending-scene-files', index: 2, of: 5, presentFiles: n, sentFiles: 0, totalFiles: 0}));
  }
  for (const [n, total] of pairs) {
    say(`L9 ${n}/${total}`, text.stepLabel('local', 'writing', undefined, undefined, {done: n, total}));
    say(`files ${n}/${total}`, text.filesOf(n, total));
    say(`D9 ${n}/${total}`, text.sceneFiles.notFound(n, total, 'a.sog'));
    // Shown only for at least one scene (publish-scene-lines.tsx, editor-scene-hosting.tsx); D14 only while some are not there.
    if (n > 0 && n < total) say(`D14 ${n}/${total}`, text.sceneFiles.someFound(n, total, 2e6));
    if (n > 0) say(`D16 ${n}/${total}`, text.sceneFiles.fromAddress(n, total));
    if (n > 0) say(`D17 ${n}/${total}`, text.sceneFiles.stillSent(n, total));
    for (const code of ['upload-interrupted', 'upload-stopped']) {
      say(`${code} ${n}/${total}`, text.problemText(code, {sent: n, total}));
      say(`${code} cf ${n}/${total}`, cf.problem(code, {sent: n, total}));
    }
    say(`rate-limited ${n}/${total}`, cf.problem('rate-limited', {sent: n, total, time: '14:20'}));
    say(`K4 ${n}/${total}`, cf.stepLabel({step: 'sending', index: 3, of: 5, sentFiles: n, totalFiles: total}));
  }
  for (const n of [0, 1, 2]) say(`upload 0 of 0`, text.problemText('upload-interrupted', {sent: n, total: 0}));
  const bad = lines.map(([name, line]) => [name, line, wrong(line)]).filter(([, , found]) => found.length);
  assert.deepEqual(bad, []);
  // The forms for one are really used.
  const by = Object.fromEntries(lines);
  assert.equal(by['D16 1/1'], 'The scene loads from where you host it and is not sent with the tour.');
  assert.equal(by['D16 1/3'], '1 of 3 scenes loads from where you host it and is not sent with the tour.');
  assert.match(by['D17 1/3'], /^1 of 3 scenes is set to load/);
  assert.equal(by['L6 1'], 'Also download the scene file this tour loads from the internet, so the folder works offline (about 3 MB more)');
  assert.equal(by['L6 no size 2'], 'Also download the 2 scene files this tour loads from the internet, so the folder works offline');
  assert.equal(by['files 1/1'], '1 of 1 file');
  assert.equal(by['K19 1'], 'Cloudflare asked Studio to slow down. Continuing in 1 second.');
  assert.equal(by['files-missing 1'], '1 file this tour needs is missing Nothing was published. Put the file back, or choose it again in the scene, then try again.');
  assert.equal(by['size 1'], '1 byte');
});

test('the editor log says each count in its own form', () => {
  const out = [];
  let clock = 0;
  const log = createPublishLog({destination: 'Cloudflare', where: 'harbour', emit: line => out.push(line), now: () => clock});
  log.progress({step: 'uploading', stage: 'website', text: 'Sending to Cloudflare.', sent: 0, total: 1, totalBytes: 10, files: 2});
  log.progress({step: 'uploading', stage: 'website', text: 'Sending to Cloudflare.', waitSeconds: 1, waitReason: 'retry'});
  log.progress({step: 'uploading', stage: 'website', text: 'Sending to Cloudflare.', sent: 1, total: 1, sentBytes: 10, totalBytes: 10});
  log.progress({step: 'uploading', stage: 'storage', text: 'Sending large files.', sent: 0, total: 0, present: 1});
  clock = 1000;
  log.finish({state: 'in-sync'}, {versionId: 'v-1'});
  const all = out.join('\n');
  assert.match(all, /0 of 1 file to send/);
  assert.match(all, /1 file Cloudflare already has was not sent again/);
  assert.match(all, /nothing to send/);
  assert.match(all, /1 file sent/);
  assert.match(all, /1 retry on the way/);
  for (const line of out) assert.deepEqual(wrong(line), [], line);
});

// Counts left as they are, because they cannot be one or nought where they are shown:
// - K33, K34, K43, too-many-files: the tour's files, shown only above 20,000.
// - K29, too-many-workers: the account's Workers, shown only when it has as many as its plan allows (100 or more).
// - K41 "{files} files", K49 "{files} files", K6 "{count} of {limit} files": a published tour always has its page, the
//   viewer and the version file. K3 (main table): Cloudflare's setup is shown by cloudflare-panel.tsx with K3a and K3b.

// Checking the tour, Cloudflare reading every file, and the check at the end say "{done} of {total} files" (item 3).
test('a long read of the tour\'s files shows its count at every destination', async () => {
  for (const destination of ['local', 'github']) {
    assert.equal(text.stepLabel(destination, 'checking', undefined, undefined, {done: 3000, total: 7800}), 'Checking the tour · 3,000 of 7,800 files');
    assert.match(text.stepLabel(destination, 'verifying', undefined, undefined, {done: 1, total: 1}), / · 1 of 1 file$/);
  }
  assert.equal(cf.stepLabel({step: 'checking', index: 1, of: 6, sentFiles: 3000, totalFiles: 7800}), 'Checking the tour · 3,000 of 7,800 files');
  assert.equal(cf.stepLabel({step: 'building', index: 2, of: 6, sentFiles: 10, totalFiles: 7800}), 'Building the website · 10 of 7,800 files');
  assert.match(cf.stepLabel({step: 'verifying', index: 6, of: 6, sentFiles: 7800, totalFiles: 7800}), / · 7,800 of 7,800 files$/);
  assert.equal(cf.stepLabel({step: 'checking', index: 1, of: 6}), 'Checking the tour');
  // The desktop's counter: never above the total, never back, and nothing said before a total is known.
  const {createRequire} = await import('node:module');
  const {fileCounter} = createRequire(import.meta.url)('../desktop/tour-files.cjs');
  const said = [];
  const counter = fileCounter('/tmp/x', update => said.push(update), 'Checking the tour.', 3);
  for (const n of [1, 1, 2, 5, 4, 6]) counter(n);
  assert.deepEqual(said.map(u => u.checked), [1, 3]);
  assert.ok(said.every(u => u.toCheck === 3));
  const none = [];
  fileCounter('/tmp/never-read-' + Date.now(), u => none.push(u), 'x')(5);
  assert.deepEqual(none, []);
});
