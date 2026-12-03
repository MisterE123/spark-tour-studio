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