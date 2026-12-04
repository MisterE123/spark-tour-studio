// The shared pieces of specs/state-audit.md: failures read as their sentence, counts agree with their noun.
import test from 'node:test';
import assert from 'node:assert/strict';
import {problemText} from '../src/problem-text.ts';
import {countOf,shownOf} from '../src/count-words.ts';

test('a desktop failure reads as the sentence the desktop wrote', () => {
  assert.equal(problemText(new Error("Error invoking remote method 'project:save': Error: The folder is read-only.")), 'The folder is read-only.');
  assert.equal(problemText("Error: Error invoking remote method 'history:save': Error: Git is busy."), 'Git is busy.');
  assert.equal(problemText(new TypeError('Failed to fetch')), 'Failed to fetch');
  assert.equal(problemText('Error: Nothing to save.'), 'Nothing to save.');
  assert.equal(problemText('Plain words stay.'), 'Plain words stay.');
});

test('a failure with no words gives a sentence, never undefined, null or an object', () => {
  for (const value of [undefined, null, '', new Error(''), {}, 'undefined', 'Error: '])
    assert.equal(problemText(value), 'Something went wrong. Try again.');
  assert.equal(problemText(null, 'Studio could not read it.'), 'Studio could not read it.');
});

test('one is singular, every other number plural', () => {
  assert.equal(countOf(1, 'file'), '1 file');
  assert.equal(countOf(0, 'file'), '0 files');
  assert.equal(countOf(2, 'more file', 'more files'), '2 more files');
  assert.equal(shownOf(1, 1, 'scene'), '1 of 1 scene');
  assert.equal(shownOf(2, 5, 'view'), '2 of 5 views');
});

import {unfilledText} from '../src/unfilled-text.ts';
test('unfinished text is found: placeholders and missing values', () => {
  assert.equal(unfilledText('Sending {sent} of {total}'), '{sent}');
  assert.equal(unfilledText('Used by {n} scenes'), '{n}');
  assert.equal(unfilledText('Size: undefined'), 'undefined');
  assert.equal(unfilledText('NaN%'), 'NaN');
  assert.equal(unfilledText('Linked from null'), 'null');
  for (const fine of ['3 of 5 views', 'Nullarbor Plain', 'An undefinedness', 'file.null.json', '{ "a": 1 }', 'a {}', ''])
    assert.equal(unfilledText(fine), '', fine);
});
