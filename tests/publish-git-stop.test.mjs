import assert from 'node:assert/strict';
import { test } from 'node:test';
import git from '../desktop/git.cjs';

test('runGit does not start a child when already stopped', async () => {
  const stop = new Error('stopped before spawn');
  await assert.rejects(git.runGit('this-command-must-not-start', null, [], {
    signal: AbortSignal.abort(stop),
  }), error => error === stop);
});

test('runGit stops its running child and preserves the caller abort reason', async () => {
  const controller = new AbortController();
  const stop = new Error('stopped after spawn');
  // Stop while the child still has its output stream open.
  const result = git.runGit('git', null, ['--version'], {
    allowFailure: true, signal: controller.signal,
    onOutput() { controller.abort(stop); },
  });
  await assert.rejects(result, error => error === stop);
  assert.match((await git.runGit('git', null, ['--version'])).output, /^git version /);
});
