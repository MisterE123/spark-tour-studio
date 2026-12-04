// Every problem a destination can report, as the panel words it: with the values the desktop really sends,
// and with none at all. No placeholder ever reaches the screen ("{sent} of {total} were sent…" did, on
// Cloudflare and GitHub), and the sentence still reads as a sentence.
import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {cloudflareProblems, publishProblems, placeUnchanged} from '../src/publish-wording.ts';

const hook = registerHooks({resolve(specifier, context, next) {
  if (specifier === './publish-wording' && /\/(publish|cloudflare)-panel-text\.ts$/.test(context.parentURL ?? '')) return next('./publish-wording.ts', context);
  return next(specifier, context);
}});
const panel = await import('../src/publish-panel-text.ts');
const cf = await import('../src/cloudflare-panel-text.ts');
hook.deregister();

// What desktop/*.cjs puts in a problem's values (grep of problem(...) and problemValues), per code.
const desktopValues = {
  'upload-interrupted': [{}, {sent: 1240, total: 6480}],
  'upload-stopped': [{}],
  'files-missing': [{}, {count: 2, files: ['scene one/a.radc', 'b.webp']}],
  'looks-private': [{file: 'notes/keys.txt'}],
  'no-permission': [{}, {allows: 'use storage'}],
  'not-showing': [{address: 'https://harbour.tern.workers.dev/', date: '2026-12-03T14:10:00Z'}, {address: 'https://harbour.tern.workers.dev/', date: ''}],
  'place-gone': [{}, {name: 'harbour-tour'}],
  'storage-off': [{n: 2, count: 2, bytes: 3e9, files: [{path: 'big.sog', bytes: 3e9}], link: 'https://dash.cloudflare.com/?to=/:account/r2/overview'}],
  'different-tour': [{name: 'harbour-tour'}, {bucket: 'harbour-tour-files', name: 'harbour-tour'}],
  'holds-something-else': [{}, {name: 'harbour-tour', replaced: true}],
  'storage-holds-something-else': [{bucket: 'harbour-tour-files'}],
  'service-says': [{}, {message: 'An invented message'}],
};
const codes = [...new Set([...Object.keys(publishProblems), ...Object.keys(cloudflareProblems), 'storage-off'])];
const read = (words, label) => {
  for (const part of ['headline', 'sentence']) {
    assert.doesNotMatch(words[part], /[{}]/, `${label}: ${part} "${words[part]}"`);
    assert.doesNotMatch(words[part], /\s{2,}|^\s|\s$| \./, `${label}: ${part} spacing "${words[part]}"`);
  }
  assert.ok(words.headline || words.sentence, label + ': says something');
  if (words.sentence) assert.match(words.sentence, /[.!?)]$|↗$|:$|\S$/, label);
};

test('every problem code, for each destination, with the desktop\'s values and with none: no placeholder on screen', () => {
  for (const code of codes) {
    for (const values of [{}, ...(desktopValues[code] ?? [])]) {
      for (const destination of ['local', 'github']) {
        if (!Object.hasOwn(publishProblems, code)) continue;
        read(panel.problemText(code, values, destination), `${destination} ${code} ${JSON.stringify(values)}`);
      }
      read(cf.problem(code, values), `cloudflare ${code} ${JSON.stringify(values)}`);
    }
  }
});

test('upload-interrupted: with the counts, the design\'s sentence; without them, a sentence that still says what happened', () => {
  assert.equal(cf.problem('upload-interrupted', {sent: 1240, total: 6480}).sentence, '1,240 of 6,480 were sent before the connection dropped. The tour online has not changed.');
  assert.equal(cf.problem('upload-interrupted', {}).sentence, 'The connection dropped before everything was sent. The tour online has not changed.');
  assert.equal(panel.problemText('upload-interrupted', {}, 'github').sentence, 'The connection dropped before everything was sent. GitHub has not changed.');
  assert.equal(panel.problemText('upload-interrupted', {}, 'local').sentence, 'The connection dropped before everything was sent.');
  assert.equal(panel.problemText('unexpected', {}, 'github').sentence, 'Studio did not expect this. ' + placeUnchanged.github);
  // A sentence without its own variant loses only the sentence that named the missing value.
  assert.equal(cf.problem('rate-limited', {}).sentence, 'Cloudflare limits how fast files can be sent. The tour online has not changed.');
  assert.equal(panel.problemText('files-missing', {}, 'github').headline, 'Files this tour needs are missing');
});

test('R12: place-gone when the name now holds another tour says so plainly', () => {
  const words = cf.problem('place-gone', {name: 'harbour-tour', taken: 'yes'});
  assert.equal(words.headline, 'This tour is no longer online at harbour-tour');
  assert.match(words.sentence, /deleted from Cloudflare, and the name harbour-tour is now used by another tour or site/);
});
