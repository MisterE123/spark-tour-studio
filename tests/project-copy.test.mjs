// Save as (desktop/project-copy.cjs): the copy says how many files are copied, and copies what fs.cp copied.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
const {copyProject,copyLine}=createRequire(import.meta.url)('../desktop/project-copy.cjs');

test('Save as copies every file and folder, leaves out what it is told to, and counts as it goes', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'project copy ')), from = path.join(root, 'from'), to = path.join(root, 'to');
  try {
    await fs.mkdir(path.join(from, 'config'), {recursive: true});
    await fs.mkdir(path.join(from, 'assets', 'sogs', 'a'), {recursive: true});
    await fs.mkdir(path.join(from, 'empty'));
    await fs.writeFile(path.join(from, 'config', 'tour.json'), '{}');
    await fs.writeFile(path.join(from, 'assets', 'sogs', 'a', 'lod-meta.json'), '{"x":1}');
    await fs.writeFile(path.join(from, 'assets', 'sogs', 'a', 'chunk.webp'), Buffer.alloc(1000, 1));
    await fs.writeFile(path.join(from, '.git'), 'gitdir: elsewhere');
    const said = [];
    const result = await copyProject(from, to, {progress: text => said.push(text), skip: async (file, stat) => path.basename(file) === '.git' && stat.isFile()});
    assert.equal(result.files, 3);
    assert.equal(said[0], 'Counting the project’s files…');
    assert.equal(said[1], copyLine(0, 3));
    assert.equal(said.at(-1), 'Copying the project to its new folder · 3 of 3 files');
    assert.equal(await fs.readFile(path.join(to, 'assets', 'sogs', 'a', 'lod-meta.json'), 'utf8'), '{"x":1}');
    assert.equal((await fs.stat(path.join(to, 'assets', 'sogs', 'a', 'chunk.webp'))).size, 1000);
    assert.ok((await fs.stat(path.join(to, 'empty'))).isDirectory());
    await assert.rejects(fs.stat(path.join(to, '.git')));
  } finally { await fs.rm(root, {recursive: true, force: true}); }
});

test('one file is a file', () => {
  assert.equal(copyLine(1, 1), 'Copying the project to its new folder · 1 of 1 file');
});
