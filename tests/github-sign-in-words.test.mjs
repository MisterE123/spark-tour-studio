// Issue #45: the editor's side of a GitHub sign-in Studio cannot use (src/github-sign-in.ts): one problem per situation,
// a sign-in that finished but cannot be used is never a silent "Sign in", the connect card's words for each refusal, and
// the editor log line, with no token and no e-mail address.
import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

// Node strips types but needs extensions; the sources use Vite-style imports inside src/.
const hook = registerHooks({resolve(specifier, context, next) {
  if (/^\.\/[\w-]+$/.test(specifier) && /\/src\/[\w-]+\.ts$/.test(context.parentURL ?? '')) return next(specifier + '.ts', context);
  return next(specifier, context);
}});
const {signInProblem, attachError, signInLine} = await import('../src/github-sign-in.ts');
hook.deregister();

const TOKEN = 'gho_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';

test('each sign-in answer is its own problem; plain "signed out" stays the Sign in screen unless a sign-in just finished', () => {
  assert.equal(signInProblem(null), null);
  assert.equal(signInProblem({available: true, authenticated: true, login: 'a', state: 'signed-in'}), null);
  assert.equal(signInProblem({available: true, authenticated: false, login: '', state: 'signed-out'}), null);
  assert.deepEqual(signInProblem({available: true, authenticated: false, login: 'tour-author', state: 'missing-scope', missing: 'repo'}), {code: 'sign-in-permission', values: {account: 'tour-author', permission: 'repo'}});
  assert.deepEqual(signInProblem({available: true, authenticated: false, login: 'x', state: 'other-host', host: 'ghe.example.com'}), {code: 'sign-in-other-host', values: {host: 'ghe.example.com'}});
  assert.equal(signInProblem({available: true, authenticated: false, login: '', state: 'unreachable', technical: 'no such host'}).code, 'sign-in-unreachable');
  assert.equal(signInProblem({available: true, authenticated: false, login: '', state: 'check-failed'}).code, 'sign-in-check-failed');
  assert.equal(signInProblem({available: false, authenticated: false, login: ''}).code, 'no-github-support');
  // The reported case: the sign-in finished, the next check still finds no usable sign-in.
  const finished = {available: true, authenticated: false, login: '', state: 'signed-out', signInFinished: true, technical: 'Sign-in said:\n✓ Logged in as tour-author'};
  const after = signInProblem({available: true, authenticated: false, login: '', state: 'signed-out', technical: 'gh: Bad credentials (HTTP 401)'}, finished);
  assert.equal(after.code, 'sign-in-check-failed'); assert.match(after.technical, /Bad credentials/); assert.match(after.technical, /Logged in as tour-author/);
});

test('the connect card says what a refusal is: an earlier Studio, another account, nothing there, or sign in', () => {
  const earlier = attachError({code: 'published-by-earlier', message: 'x', values: {place: 'tour-author/harbour'}});
  assert.match(earlier.message, /^tour-author\/harbour was published by an earlier version of Studio/); assert.doesNotMatch(earlier.message, /sign in/i);
  assert.match(attachError({code: 'no-permission', values: {account: 'visitor', place: 'tour-author/harbour'}}).message, /^visitor is not allowed to open or upload to tour-author\/harbour/);
  assert.match(attachError({code: 'not-a-tour', message: 'x'}).message, /did not find a tour published from Studio/);
  // Issue #48: nothing there yet, and something else there, are different sentences.
  assert.equal(attachError({code: 'nothing-published', message: 'x', values: {place: 'tour-author/harbour'}}).message, 'Nothing is published at tour-author/harbour yet. Publish the tour there from its project first.');
  assert.equal(attachError({code: 'not-a-tour', message: 'x', values: {place: 'tour-author/harbour'}}).message, 'tour-author/harbour has something else in it, not a tour published from Studio.');
  assert.match(attachError({code: 'sign-in-needed'}).message, /^Sign in to GitHub to publish\. Studio is not signed in/);
  // Issue #48: offline during Connect is "GitHub did not answer", never a sign-in.
  const offline = attachError({code: 'no-answer', message: 'fatal: unable to access', technical: 'fatal: unable to access', unreachable: true});
  assert.match(offline.message, /^GitHub did not answer\. Check your internet connection/); assert.equal(offline.code, 'no-answer');
  // GitHub not reached is one problem wherever it shows: the sign-in check and a slow answer say the same as offline.
  assert.equal(attachError({code: 'sign-in-unreachable'}).message, offline.message); assert.equal(attachError({code: 'sign-in-unreachable'}).code, 'no-answer');
  const other = attachError({code: 'no-answer', message: 'GitHub did not respond in time. Try again.', technical: 'detail'});
  assert.equal(other.message, offline.message); assert.equal(other.code, 'no-answer'); assert.equal(other.technical, 'detail');
});

test('the editor log line gives the reason with no token and no e-mail address', () => {
  const line = signInLine({code: 'sign-in-check-failed', values: {}, technical: 'gh auth status:\n  X Failed to log in to github.com account tour-author (keyring)\n  Token: ' + TOKEN + '\n  someone@example.com'});
  assert.match(line, /^GitHub sign-in: Studio could not check the GitHub sign-in\. /);
  assert.match(line, /Failed to log in to github\.com account tour-author/);
  assert.ok(!line.includes(TOKEN), line); assert.ok(!line.includes('someone@example.com'), line); assert.ok(!line.includes('\n'));
});
