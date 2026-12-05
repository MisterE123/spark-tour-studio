// Plan CF9: Cloudflare's wording matches the C5 and K rows of specs/publishing/cloudflare/README.md section 6, and every
// static string the Cloudflare part of the panel shows is cut out of the wording tables.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import test from 'node:test';
import {cloudflareDashboardPages, cloudflareLines, cloudflareProblems, cloudflareWording, publishProblems, publishWording} from '../src/publish-wording.ts';

const hook = registerHooks({resolve(specifier, context, next) {
  if (specifier === './publish-wording' && context.parentURL?.endsWith('/cloudflare-panel-text.ts')) return next('./publish-wording.ts', context);
  return next(specifier, context);
}});
const text = await import('../src/cloudflare-panel-text.ts');
hook.deregister();

const readme = readFileSync(new URL('../specs/publishing/cloudflare/README.md', import.meta.url), 'utf8');
const rows = Object.fromEntries(readme.split(/\r?\n/).map(line => /^\| ((?:K|C)\d+[ab]?) \| [^|]* \| (.*) \|$/.exec(line)).filter(Boolean)
  .filter(m => m[1] !== 'C6').map(m => [m[1], m[2].replaceAll('**', '')]));

test('cloudflareWording is exactly the README rows C5 and K1 to K68', () => {
  assert.deepEqual(cloudflareWording, rows);
  for (let n = 1; n <= 68; n++) if (n !== 3) assert.ok(Object.hasOwn(cloudflareWording, 'K' + n), 'K' + n);
  assert.ok(cloudflareWording.K3a && cloudflareWording.K3b);
});

test('the lines the README describes without exact words use plain words', () => {
  for (const [id, line] of Object.entries(cloudflareLines)) {
    assert.doesNotMatch(line, /\b(?:R2|deploy\w*|static assets?|API|manifest|subdomain|JWT|GitHub)\b/i, id);
    if (id !== 'accountRows') assert.doesNotMatch(line, /\bWorkers?\b/, id);
  }
});

const whole = [Object.values(cloudflareWording), Object.values(cloudflareLines), JSON.stringify(cloudflareProblems), JSON.stringify(publishProblems),
  Object.values(publishWording), JSON.stringify(cloudflareDashboardPages)].flat().join('\n');
const leaves = (value, found = []) => {
  if (typeof value === 'string') found.push(value);
  else if (typeof value === 'function') return found;
  else if (Array.isArray(value)) for (const item of value) leaves(item, found);
  else if (value && typeof value === 'object') for (const item of Object.values(value)) leaves(item, found);
  return found;
};

test('every static string of the Cloudflare panel is cut out of the wording tables', () => {
  // README 5.3 says to use M32 to M38 (and V8 to V11) "with 'online' for 'on GitHub'", and 5.4 gives {place unchanged}.
  const derived = whole.replaceAll('The tour on GitHub', 'The tour online').replaceAll('what is on GitHub', 'what is online')
    .replaceAll('{place unchanged}', cloudflareLines.placeUnchanged);
  const missing = leaves(text).filter(value => value.trim() && !derived.includes(value));
  assert.deepEqual(missing, []);
});

test('every Cloudflare problem code and K31 have a headline or sentence, and no placeholder is left with values given', () => {
  const values = {count: 1, limit: 2, mine: 3, plan: 'free', sent: '1 MB', total: '2 MB', time: '14:20', name: 'tour', address: 'https://tour.example/', date: '2026-12-03T14:10:00Z', message: 'm', n: 2, allows: 'use storage'};
  for (const code of [...Object.keys(cloudflareProblems), 'storage-off', ...Object.keys(publishProblems)]) {
    const p = text.problem(code, values);
    assert.ok(p.headline || p.sentence, code);
    // Skipped: codes whose text needs values this list does not give (shared GitHub and folder codes), and
    // account-address-needed, which the panel shows at the name field with the name typed (setup.accountNote).
    if (code !== 'account-address-needed' && (Object.hasOwn(cloudflareProblems, code) || code === 'storage-off' || ['upload-interrupted', 'upload-stopped', 'unexpected', 'no-answer'].includes(code))) {
      assert.doesNotMatch(p.headline + p.sentence, /\{[\w ]+\}/, code);
    }
  }
  assert.match(text.problem('no-permission', {}).sentence, /publish websites/);
  assert.equal(text.problem('not-showing', {address: 'a', date: '2026-12-03T14:10:00Z'}).sentence.includes('2026-12-03T'), false, 'dates are formatted');
});

test('K4 large files: storage already holding some is said apart from what is sent (R4)', async () => {
  const { registerHooks } = await import('node:module');
  registerHooks({ resolve(specifier, context, next) {
    if (specifier === './publish-wording' && /cloudflare-panel-text\.ts$/.test(context.parentURL ?? '')) return next('./publish-wording.ts', context);
    return next(specifier, context);
  } });
  const cf = await import('../src/cloudflare-panel-text.ts');
  const { default: assert } = await import('node:assert/strict');
  assert.equal(cf.stepLabel({ step: 'sending-scene-files', index: 3, of: 6, sentFiles: 0, totalFiles: 1, presentFiles: 1 }), "Sending large files to Cloudflare's storage · 0 of 1 · 1 already stored");
  assert.equal(cf.stepLabel({ step: 'sending-scene-files', index: 3, of: 6, sentFiles: 0, totalFiles: 0, presentFiles: 2 }), "Sending large files to Cloudflare's storage · all 2 already stored");
  assert.equal(cf.stepLabel({ step: 'sending-scene-files', index: 3, of: 6, sentFiles: 1, totalFiles: 2 }), "Sending large files to Cloudflare's storage · 1 of 2");
});

test('a new name (K64): one own address, two, or none each read right', () => {
  assert.equal(text.newName.ownMoves(['tour.example.com']), 'tour.example.com moves to the new site and keeps working.');
  assert.equal(text.newName.ownMoves(['tour.example.com', 'shop.example.com']), 'tour.example.com, shop.example.com move to the new site and keep working.');
  assert.equal(text.newName.onlyOwn, 'Only an address on your own domain keeps working when the name changes.');
  assert.equal(text.newName.sentAgain(3e9), 'Studio sends 3 GB of large files again, to new storage for the new name.');
});
