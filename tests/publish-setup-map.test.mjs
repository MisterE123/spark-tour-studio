import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test} from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {publishWording} from '../src/publish-wording.ts';
import {localFolderState, localFolderCheck, localRefusals, githubNameState} from '../src/editor-publish-map.ts';

const hook = registerHooks({resolve(specifier, context, next) {
  if (specifier === './publish-wording' && context.parentURL?.endsWith('/publish-panel-text.ts')) return next('./publish-wording.ts', context);
  return next(specifier, context);
}});
const text = await import('../src/publish-panel-text.ts');
hook.deregister();

const require = createRequire(import.meta.url);
const {localMethod, L2_OTHER, L2_CONTAINED, L2_WRITE, L2_UNFINISHED, L2_DIFFERENT} = require('../desktop/publish-methods/local.cjs');
const [otherFiles, insideProject, notWritable, unfinishedOther, differentTour] = publishWording.L2.split(' / ');

// What the panel says for a folder: the desktop check, through the editor's mapping, to the L2 sentence.
const say = checked => text.folderError(localFolderState(checked));

async function places(t) {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'publish setup map ')));
  t.after(() => fs.rm(base, {recursive: true, force: true}));
  const project = path.join(base, 'Tour'), folder = path.join(base, 'Folder');
  await fs.mkdir(project); await fs.mkdir(folder);
  return {base, project, folder, method: localMethod({git: undefined, run: async () => ({code: 1, output: ''})})};
}

test('each local refusal code has its own L2 sentence, and the codes are all the L2 sentences', () => {
  const sentences = localRefusals.map(code => text.folderError(code));
  assert.deepEqual(sentences, [otherFiles, insideProject, notWritable, unfinishedOther, differentTour]);
  // The desktop's own sentences are the wording table's (issue #46: the unfinished-publish refusal too).
  assert.deepEqual([L2_OTHER, L2_CONTAINED, L2_WRITE, L2_UNFINISHED, L2_DIFFERENT], [otherFiles, insideProject, notWritable, unfinishedOther, differentTour]);
  assert.equal(new Set(sentences).size, localRefusals.length);
  assert.equal(text.folderError('empty'), '');
  assert.equal(text.folderError('this-tour'), '');
});

test('a folder with other files is refused with the other-files sentence (issue #34)', async t => {
  const f = await places(t);
  await fs.writeFile(path.join(f.folder, 'unrelated.txt'), 'not ours');
  const checked = await f.method.checkSetup({setup: {folder: f.folder, projectRoot: f.project}});
  assert.equal(checked.problems[0].code, 'folder-not-usable');
  assert.equal(checked.problems[0].refusal, 'other-files');
  assert.equal(checked.problems[0].technical, L2_OTHER);
  assert.equal(say(checked), otherFiles);
  assert.deepEqual(localFolderCheck(checked), {state: 'other-files', tracked: 'plain'});
});

test('a folder inside the project, or holding it, is refused with the inside-project sentence', async t => {
  const f = await places(t);
  const inside = path.join(f.project, 'inside');
  await fs.mkdir(inside);
  for (const folder of [inside, f.base]) {
    const checked = await f.method.checkSetup({setup: {folder, projectRoot: f.project}});
    assert.equal(checked.problems[0].refusal, 'inside-project', folder);
    assert.equal(checked.problems[0].technical, L2_CONTAINED);
    assert.equal(say(checked), insideProject);
  }
});

test('a folder Studio cannot write to, or that is gone, is refused with the not-writable sentence', async t => {
  const f = await places(t);
  for (const folder of [path.join(f.base, 'gone'), 'relative/path', '']) {
    const checked = await f.method.checkSetup({setup: {folder, projectRoot: f.project}});
    assert.equal(checked.problems[0].refusal, 'not-writable', JSON.stringify(folder));
    assert.equal(checked.problems[0].technical, L2_WRITE);
    assert.equal(say(checked), notWritable);
  }
});

test('the mapping reads codes, not words', () => {
  // A reworded message must not change the sentence; an unknown failure says Studio cannot write there.
  assert.equal(say({problems: [{code: 'folder-not-usable', refusal: 'other-files', technical: 'anything at all'}]}), otherFiles);
  assert.equal(say({problems: [{code: 'folder-not-usable', refusal: 'inside-project', technical: 'Studio can\'t write'}]}), insideProject);
  assert.equal(say({problems: [{code: 'folder-not-usable', technical: 'The folder can\'t be inside the project folder'}]}), notWritable);
  assert.equal(say({problems: [{code: 'file-in-the-way'}]}), otherFiles);
  assert.equal(say({problems: [{code: 'service-says', technical: 'EACCES'}]}), notWritable);
  assert.equal(localFolderState({availability: 'empty', git: 'tracked'}), 'empty');
  assert.equal(localFolderState({availability: 'this-tour'}), 'this-tour');
  assert.deepEqual(localFolderCheck({availability: 'empty', git: 'tracked'}), {state: 'empty', tracked: 'tracked'});
});

test('an empty folder and the folder of this tour are accepted', async t => {
  const f = await places(t);
  const checked = await f.method.checkSetup({setup: {folder: f.folder, projectRoot: f.project}});
  assert.equal(checked.availability, 'empty', JSON.stringify(checked));
  assert.equal(say(checked), '');
});

test('the GitHub name check maps by code too', () => {
  assert.equal(githubNameState({availability: 'this-tour'}), 'holds-this-tour');
  assert.equal(githubNameState({availability: 'free'}), 'free');
  assert.equal(githubNameState({problems: [{code: 'file-in-the-way'}]}), 'holds-something-else');
  assert.equal(githubNameState({problems: [{code: 'no-permission'}]}), 'not-allowed');
});

test('a folder being written says how much of the tour is written (issue #46)', () => {
  const label = text.stepLabel('local', 'writing', 1.2e9, 3.4e9);
  assert.match(label, /^Writing the folder · \S+ GB of \S+ GB$/);
  assert.equal(text.stepLabel('local', 'writing'), 'Writing the folder');
  assert.equal(text.stepLabel('local', 'writing', 1.2e9, 3.4e9, {done: 2500, total: 7813}), 'Writing the folder · 2,500 of 7,813 files · 1.2 GB of 3.4 GB');
  assert.equal(text.stepLabel('local', 'building', undefined, undefined, {done: 120, total: 7813}), 'Building the website · 120 of 7,813 files');
  assert.equal(text.stepLabel('local', 'verifying'), 'Checking the folder');
  assert.equal(text.stepLabel('github', 'sending', 5e6, 2e7), 'Sending to GitHub · 5 MB of 20 MB');
});

test('Sending to GitHub shows a count that says something at every size, and none when the total is unknown or zero (issue #48)', () => {
  assert.equal(text.stepLabel('github', 'sending', 0, 0), 'Sending to GitHub');
  assert.equal(text.stepLabel('github', 'sending'), 'Sending to GitHub');
  assert.equal(text.stepLabel('github', 'sending', 0, 640), 'Sending to GitHub · 0 bytes of 640 bytes');
  assert.equal(text.stepLabel('github', 'sending', 1500, 4200), 'Sending to GitHub · 2 KB of 4 KB');
  assert.equal(text.stepLabel('github', 'sending', 512e3, 3.2e6), 'Sending to GitHub · 512 KB of 3.2 MB');
  assert.equal(text.stepLabel('github', 'sending', 1.2e9, 3.4e9), 'Sending to GitHub · 1.2 GB of 3.4 GB');
  for (const [sent, total] of [[0, 1], [10, 999], [2e3, 9e5], [9.9e5, 1e6], [5e6, 7e6]]) assert.doesNotMatch(text.stepLabel('github', 'sending', sent, total), /\b0 MB of 0 MB\b|· 0 \S+ of 0 /);
});
