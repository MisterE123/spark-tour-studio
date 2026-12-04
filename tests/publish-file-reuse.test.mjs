import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import reuse from '../desktop/publish-file-reuse.cjs';

async function pair(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-publish-reuse-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const source = path.join(root, 'source');
  const destination = path.join(root, 'destination');
  await Promise.all([fs.writeFile(source, 'abc'), fs.writeFile(destination, 'abc')]);
  return { source, destination };
}

test('establishes equal contents once; an unchanged verified pair skips content reads', async t => {
  const { source, destination } = await pair(t);
  await wait(2100);
  const first = await reuse.compare(source, destination);
  assert.equal(first.unchanged, true);
  assert.equal(first.read, true);
  const second = await reuse.compare(source, destination, first.record);
  assert.equal(second.unchanged, true);
  assert.equal(second.read, false);
});

test('a recently verified pair is reread even when its stats match', async t => {
  const { source, destination } = await pair(t);
  const first = await reuse.compare(source, destination);
  const second = await reuse.compare(source, destination, first.record);
  assert.equal(second.unchanged, true);
  assert.equal(second.read, true);
});

test('same-length source edit with restored mtime requires content comparison', async t => {
  const { source, destination } = await pair(t);
  const date = new Date('2020-01-01T12:00:00Z');
  await fs.utimes(source, date, date);
  const first = await reuse.compare(source, destination);
  await fs.writeFile(source, 'xyz');
  await fs.utimes(source, date, date);
  const changed = await reuse.compare(source, destination, first.record);
  assert.deepEqual(changed, { unchanged: false, read: true });
});

test('destination edits invalidate the pair even when source is unchanged', async t => {
  const { source, destination } = await pair(t);
  const first = await reuse.compare(source, destination);
  await fs.writeFile(destination, 'bad');
  assert.deepEqual(await reuse.compare(source, destination, first.record), { unchanged: false, read: true });
});

test('not a file, missing, or unequal size never reuse', async t => {
  const { source, destination } = await pair(t);
  await fs.writeFile(destination, 'too large');
  assert.deepEqual(await reuse.compare(source, destination), { unchanged: false, read: false });
  await fs.unlink(destination);
  assert.deepEqual(await reuse.compare(source, destination), { unchanged: false, read: false });
  await fs.mkdir(destination);
  assert.deepEqual(await reuse.compare(source, destination), { unchanged: false, read: false });
});

test('already cancelled before comparing', async t => {
  const { source, destination } = await pair(t);
  const signal = AbortSignal.abort(new Error('stop'));
  await assert.rejects(reuse.compare(source, destination, null, { signal }), /stop/);
});
