import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import test from 'node:test';
import {publishProblems, publishWording} from '../src/publish-wording.ts';

const hook = registerHooks({resolve(specifier, context, next) {
  if (specifier === './publish-wording' && context.parentURL?.endsWith('/publish-panel-text.ts')) return next('./publish-wording.ts', context);
  return next(specifier, context);
}});
const text = await import('../src/publish-panel-text.ts');
hook.deregister();

const whole = Object.values(publishWording).join('\n') + '\n' + JSON.stringify(publishProblems);
const leaves = (value, found = []) => {
  if (typeof value === 'string') found.push(value);
  else if (typeof value === 'function') return found;
  else if (value && typeof value === 'object') for (const item of Object.values(value)) leaves(item, found);
  return found;
};

test('every static string the panel shows is cut out of the wording tables', () => {
  const literal = new Set([text.stopLabel]);
  const missing = leaves(text).filter(value => value.trim() && !literal.has(value) && !whole.includes(value));
  assert.deepEqual(missing, [], 'strings not found in publish-wording.ts');
});

test('the only literal string of the panel is Stop', () => {
  assert.equal(text.stopLabel, 'Stop');
});

test('every problem code has text with a headline or a sentence', () => {
  for (const code of Object.keys(publishProblems)) {
    const result = text.problemText(code, {});
    assert.ok(result.headline || result.sentence, code);
  }
});
test('GitHub not reached is one problem wherever it shows: no-answer\'s headline, sentence and Try again', () => {
  const reach = text.problemText('no-answer', {}, 'github');
  assert.deepEqual(text.problemText('sign-in-unreachable', {}, 'github'), reach);
  assert.equal(reach.buttons[0], 'Try again');
  assert.doesNotMatch(reach.headline + reach.sentence, /sign-in|sign in/i);
  // The status check that could not reach the place: W9's line and its own Try again.
  assert.equal(text.unchecked.failed('GitHub'), 'Studio could not check GitHub just now.');
  assert.equal(text.unchecked.again, reach.buttons[0]);
});

test('a Stop that cannot be used says why, for each destination, never that stopping is safe', () => {
  const lines = ['local', 'github', 'cloudflare'].map(id => text.cannotStop(id));
  assert.equal(new Set(lines).size, 3);
  for (const line of lines) { assert.match(line, /^Stop is not available now: /); assert.doesNotMatch(line, /safe/); }
  assert.match(text.cannotStop('github'), /GitHub/); assert.match(text.cannotStop('cloudflare'), /Cloudflare/); assert.match(text.cannotStop('local'), /folder/);
});
