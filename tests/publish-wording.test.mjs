import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {registerHooks} from 'node:module';
import test from 'node:test';
import {cloudflareProblem, cloudflareProblems, fill, formatPublishDate, formatPublishSize, publishProblems, publishWording} from '../src/publish-wording.ts';

// Node's native type stripping requires an extension. Keep the Vite-style
// imports in the source and resolve only this fixture's known dependency.
const hook = registerHooks({resolve(specifier, context, next) {
  if (specifier === './publish-wording' && context.parentURL?.endsWith('/publish-bridge-standin.ts')) {
    return next('./publish-wording.ts', context);
  }
  return next(specifier, context);
}});
const {createPublishStandIn} = await import('../src/publish-bridge-standin.ts');
hook.deregister();

const section = readFileSync(new URL('../specs/publishing/README.md', import.meta.url), 'utf8')
  .split(/^## 6\. Wording/m)[1].split(/^## 7\./m)[0];
const rows = section.split(/\r?\n/).filter(line => line.startsWith('| '))
  .map(line => line.split('|').slice(1, -1).map(cell => cell.trim()));

test('every ID and problem in the spec matches the wording table exactly', () => {
  const strings = Object.fromEntries(rows.filter(row => /^[A-Z]\d+$/.test(row[0]))
    .map(([id, , text]) => [id, text.replaceAll('**', '')]));
  strings.gitMissingLinks = rows.find(row => row[0] === '`git-missing` links')[2];
  strings.problemDetails = rows.find(row => row[0] === 'Section')[2];
  assert.deepEqual(publishWording, strings);
  const problems = Object.fromEntries(rows.filter(row => /^`[a-z-]+`$/.test(row[0]))
    .map(([id, headline, sentence, buttons]) => [id.slice(1, -1), {
      headline: headline.startsWith('(') ? '' : headline,
      sentence,
      buttons: buttons ? buttons.split(' · ') : [],
    }]));
  assert.deepEqual(publishProblems, problems);
});

test('plain wording keeps implementation terms within their documented exceptions', () => {
  const messages = [
    ...Object.entries(publishWording),
    ...Object.entries(publishProblems).map(([code, {headline, sentence, buttons}]) => [code, [headline, sentence, ...buttons].join(' ')]),
  ];
  const gitAllowed = new Set(['L3', 'L4', 'L5', 'L22', 'M11', 'gitMissingLinks', 'git-missing', 'git-old', 'private-in-history', 'website-inside-git']);
  const repoAddress = new Set(['G25', 'M22', 'M23']);
  for (const [id, message] of messages) {
    assert.doesNotMatch(message, /\b(?:git clone|git pull|crontab|webhook|deploy key|ssh)\b/i, id);
    if (id === 'G44') continue;
    assert.doesNotMatch(message, /\b(?:branch|remote|push|commit|fetch(?:es|ing)?|merge|clone|untracked|assets?|splats?|URL)\b/i, id);
    if (!gitAllowed.has(id)) assert.doesNotMatch(message, /\bgit\b/i, id);
    if (!repoAddress.has(id)) assert.doesNotMatch(message, /\brepository\b/i, id);
  }
});

test('formatting uses local clock, decimal sizes, and literal interpolation', () => {
  const date = new Date(2026, 11, 2, 14, 10);
  assert.equal(formatPublishDate(date, new Date(2026, 11, 2, 21, 10)), 'today at 14:10');
  assert.equal(formatPublishDate(date, new Date(2026, 11, 3, 9, 1)), '2 Dec 2026, 14:10');
  assert.equal(formatPublishDate('invalid'), '');
  assert.equal(formatPublishSize(1424000000), '1.4 GB');
  assert.equal(formatPublishSize(242480000), '242.5 MB');
  assert.equal(formatPublishSize(0), '0 bytes');assert.equal(formatPublishSize(640), '640 bytes');assert.equal(formatPublishSize(4200), '4 KB');assert.equal(formatPublishSize(999600), '1 MB');assert.equal(formatPublishSize(3.2e6), '3.2 MB');
  assert.equal(fill('{file} {count} {place unchanged} {missing}', {file: '$& {count}', count: 0, 'place unchanged': null}), '$& {count} 0  {missing}');
  assert.equal(fill('{constructor}', {}), '{constructor}');
});

const get = (bridge) => bridge.getPublishStatus({}, {}, {online: false});
const destinations = ['local', 'github', 'cloudflare'];
const states = ['never', 'in-sync', 'changes', 'earlier-published', 'problem', 'folder-missing',
  'not-set-up-here', 'updated-elsewhere', 'sign-in-needed'];
test('fixture can represent all destination, status, problem, web page and folder cases', async () => {
  for (const current of destinations) {
    for (const state of states) {
      const fixture = createPublishStandIn({current, statuses: {[current]: {state}}});
      assert.equal((await get(fixture)).state, state);
    }
    for (const code of Object.keys(publishProblems)) {
      const fixture = createPublishStandIn({current, statuses: {[current]: {state: 'problem', problem: {code, values: {}}}}});
      assert.equal((await get(fixture)).problem.code, code);
    }
  }
  for (const state of ['off', 'on', 'behind', 'refused', 'failed']) {
    assert.equal((await get(createPublishStandIn({current: 'github', statuses: {github: {webPage: {state}}}}))).webPage.state, state);
  }
  for (const tracked of ['plain', 'tracked', 'inside-larger-repository', 'tracked-no-git']) {
    const fixture = createPublishStandIn({folderCheck: {state: 'empty', tracked}});
    assert.equal((await fixture.checkPublishSetup('local', {folder: 'fixture', includeHosted: true})).tracked, tracked);
  }
});

test('fixture supports choosing Cloudflare and keeps destination states independent', async () => {
  assert.equal((await createPublishStandIn().showDestination('cloudflare')).current, null);
  const fixture = createPublishStandIn({cloudflareAvailable: true, current: 'local', statuses: {local: {state: 'in-sync'}}});
  assert.equal((await fixture.showDestination('cloudflare')).current, 'cloudflare');
  const result = await fixture.publishNow({}, {}, {destination: 'cloudflare', setup: {name: 'test'}, confirm: []});
  assert.equal(result.state, 'in-sync');
  assert.equal(result.links[0].kind, 'web');
  result.destinations.local.standing.state = 'changes';
  assert.equal((await fixture.showDestination('local')).state, 'in-sync');
  assert.equal((await get(fixture)).destinations.local.standing.state, 'in-sync');
});

test('stopping and declining confirmation do not create a version', async () => {
  const request = {destination: 'github', setup: {name: 'demo', private: true, webPage: false}, confirm: []};
  const fixture = createPublishStandIn({current: 'github', statuses: {github: {state: 'updated-elsewhere'}},
    publishProblem: {code: 'folder-changed', values: {}, confirmation: 'replace-newer'}});
  assert.equal((await fixture.publishNow({}, {}, request)).problem.confirmation, 'replace-newer');
  assert.equal((await get(fixture)).state, 'updated-elsewhere');
  const steps = [];
  const stop = fixture.onPublishProgress(({step}) => {
    steps.push(step);
    if (step === 'building') void fixture.stopPublish();
  });
  const confirmed = {...request, confirm: ['replace-newer']};
  assert.equal((await fixture.publishNow({}, {}, confirmed)).problem.code, 'upload-stopped');
  assert.deepEqual(await fixture.listPublishedVersions(), []);
  stop();
  const published = await fixture.publishNow({}, {}, confirmed);
  assert.equal(published.state, 'in-sync');
  assert.equal(published.links.some(link => link.kind === 'web'), false);
  assert.deepEqual(steps, ['checking', 'building']);
  const first = published.last.id;
  const reverted = await fixture.putBack(first);
  assert.equal(reverted.state, 'earlier-published');
  assert.notEqual(reverted.last.id, first);
  assert.equal((await fixture.listPublishedVersions()).length, 2);
});

test('production sources do not import the in-memory fixture', () => {
  const src = new URL('../src/', import.meta.url);
  for (const entry of readdirSync(src, {withFileTypes: true, recursive: true})) {
    if (!entry.isFile() || !/\.tsx?$/.test(entry.name) || entry.name === 'publish-bridge-standin.ts') continue;
    const root = entry.parentPath ?? entry.path;
    const source = readFileSync(root + '/' + entry.name, 'utf8');
    assert.equal(source.includes('publish-bridge-standin'), false, entry.name);
  }
});

// Cloudflare's problem wording comes from the K rows of specs/publishing/cloudflare/README.md 6.2.
const cloudflareRows = Object.fromEntries(readFileSync(new URL('../specs/publishing/cloudflare/README.md', import.meta.url), 'utf8')
  .split(/\r?\n/).map(line => /^\| (K\d+) \| [^|]* \| (.*) \|$/.exec(line)).filter(Boolean).map(m => [m[1], m[2].replaceAll('**', '')]));
const kRow = id => {
  const [headline, sentence, buttons] = cloudflareRows[id].split(' — ');
  return {headline, sentence, buttons: buttons ? buttons.split(' · ') : []};
};

test('Cloudflare problem wording matches the K rows of the Cloudflare design', () => {
  for (const [code, id] of [['sign-in-needed', 'K24'], ['no-permission', 'K32'], ['too-many-files', 'K33'], ['too-many-files-any-plan', 'K34'],
    ['too-many-workers', 'K29'], ['rate-limited', 'K35'], ['place-gone', 'K36'], ['not-showing', 'K37']]) {
    assert.deepEqual(cloudflareProblems[code], kRow(id), code);
  }
  // K31 (plan CF6): headline, sentence and buttons, then the dashboard path.
  const k31 = cloudflareRows.K31.split(' — ');
  assert.deepEqual(cloudflareProblems['storage-off'], {...kRow('K31'), where: k31[3]});
  const k15 = cloudflareRows.K15.split(' / ');
  assert.equal(cloudflareProblems['holds-something-else'].sentence, k15[2]);
  assert.equal(cloudflareProblems['not-allowed'].sentence, k15[3]);
  const k16 = cloudflareRows.K16.split(' — ');
  assert.equal(cloudflareProblems['account-address-needed'].headline, k16[0]);
  assert.equal(cloudflareProblems['account-address-needed'].sentence, k16[1].split(' / ')[0]);
  // Every code the Cloudflare destination reports has Cloudflare's wording, or the shared one.
  for (const code of ['sign-in-needed', 'account-address-needed', 'holds-something-else', 'different-tour', 'not-allowed', 'too-many-files',
    'too-many-workers', 'rate-limited', 'not-showing', 'file-too-large', 'place-gone', 'storage-off', 'storage-holds-something-else', 'storage-keys-refused']) {
    assert.ok(Object.hasOwn(cloudflareProblems, code), code);
  }
  assert.equal(cloudflareProblem('too-many-files', {plan: 'any'}), cloudflareProblems['too-many-files-any-plan']);
  assert.equal(cloudflareProblem('too-many-files', {plan: 'free'}), cloudflareProblems['too-many-files']);
  assert.equal(cloudflareProblem('files-missing'), publishProblems['files-missing']);
  assert.equal(cloudflareProblem('no-such-code'), publishProblems.unexpected);
});

test('Cloudflare problem wording uses plain words', () => {
  for (const [code, {headline, sentence, buttons}] of Object.entries(cloudflareProblems)) {
    // README 6: "R2" only in brackets, where the author has to find it in Cloudflare's menu (K31).
    const text = [headline, sentence, ...buttons].join(' ').replace(code === 'storage-off' ? /\(R2\)/g : /^$/, '');
    assert.doesNotMatch(text, /\b(?:R2|bucket|deploy\w*|static assets?|API|manifest|subdomain|JWT|401|403|GitHub)\b/i, code);
    // "Workers" appears only in K29, the README's own text for an account that has no room left.
    if (code !== 'too-many-workers') assert.doesNotMatch(text, /\bWorkers?\b/, code);
  }
});

test('the desktop refuses put back during a publish in V13, at the busy gate and in the publish run (issue #38)', async () => {
  const {createRequire} = await import('node:module');
  const require = createRequire(import.meta.url);
  assert.equal(require('../desktop/publish-run.cjs').WAIT_FOR_PUBLISH, publishWording.V13);
  const main = readFileSync(new URL('../desktop/main.cjs', import.meta.url), 'utf8');
  assert.match(main, /throw Error\(publishing\(\)&&name\.startsWith\('publish:'\)\?WAIT_FOR_PUBLISH:/);
});
