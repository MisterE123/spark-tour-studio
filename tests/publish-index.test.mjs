import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import staging from '../desktop/publish-index.cjs';
import gitTools from '../desktop/git.cjs';

test('isolated staging retains absent assets by blob and preserves unrelated tracked files', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-publish-index-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const git = { executable: 'git' };
  const run = (...args) => gitTools.runGit(git.executable, root, args);
  await run('init');
  await run('config', 'user.name', 'Tour');
  await run('config', 'user.email', 'tour@example.invalid');
  const put = (name, data) => fs.writeFile(path.join(root, name), data);
  await Promise.all([put('tour.json', 'title one'), put('scan.webp', 'same binary'), put('about.txt', 'unrelated'), put('retired.webp', 'old')]);
  await run('add', '.');
  await run('commit', '-m', 'Published site');
  const base = (await run('rev-parse', 'HEAD')).output.trim();
  await fs.unlink(path.join(root, 'scan.webp'));
  await put('tour.json', 'title two');
  const options = { git, root, base, indexFile: path.join(root, '.git', 'publish-index'), previous: ['tour.json', 'scan.webp', 'retired.webp'], retained: ['scan.webp'] };
  const { tree, remove, add, keep } = await staging.stageDelta({ ...options, written: ['tour.json'] });
  assert.deepEqual({ remove, add, keep }, { remove: ['retired.webp'], add: ['tour.json'], keep: ['scan.webp'] });
  assert.equal((await run('show', tree + ':tour.json')).output, 'title two');
  assert.equal((await run('show', tree + ':scan.webp')).output, 'same binary');
  assert.equal((await run('show', tree + ':about.txt')).output, 'unrelated');
  assert.ok(!(await run('ls-tree', '--name-only', tree)).output.includes('retired.webp'));
  assert.equal((await run('show', ':tour.json')).output, 'title one');
  await assert.rejects(staging.stageDelta({ ...options, written: ['about.txt'] }), /unrelated tracked file/);
  await assert.rejects(staging.stageDelta({ ...options, written: [], retained: ['missing.webp'] }), /No reusable/);
});

test('protects unrelated trees and refuses non-regular retained entries', () => {
  const existing = [{ path: 'notes/tour.txt', mode: '100644' }, { path: 'asset.bin', mode: '120000' }];
  const plan = options => staging.planDelta({ existing, previous: ['asset.bin'], written: [], retained: [], ...options });
  assert.throws(() => plan({ written: ['notes'] }), /unrelated tracked file/);
  assert.throws(() => plan({ written: ['notes/tour.txt/index'] }), /unrelated tracked file/);
  assert.throws(() => plan({ retained: ['asset.bin'] }), /No reusable/);
  assert.throws(() => plan({ written: ['one', 'one/two'] }), /Conflicting/);
  assert.throws(() => plan({ written: ['../other'] }), /Invalid/);
});
