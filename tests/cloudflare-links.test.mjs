import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const links = require('../desktop/cloudflare/links.cjs');
const { NOTICE, NOTICE_VERSION } = require('../desktop/cloudflare/notice.cjs');

const ACCOUNT = '0123456789abcdef0123456789abcdef'; // a fake account ID of the right shape

test('the token link is the account template link with only documented parameters', () => {
  const link = links.tokenCreationLink();
  const keys = [{ key: 'workers', type: 'admin' }, { key: 'workers_r2', type: 'edit' }, { key: 'account_settings', type: 'read' }, { key: 'workers_routes', type: 'edit' }];
  assert.equal(link, `https://dash.cloudflare.com/?to=/:account/api-tokens&permissionGroupKeys=${encodeURIComponent(JSON.stringify(keys))}&name=3DGS%20Perspectives%20Studio`);
  const url = new URL(link);
  assert.equal(url.origin, 'https://dash.cloudflare.com');
  assert.equal(url.pathname, '/');
  assert.deepEqual([...url.searchParams.keys()], ['to', 'permissionGroupKeys', 'name']);
  assert.equal(url.searchParams.get('to'), '/:account/api-tokens');
  assert.deepEqual(JSON.parse(url.searchParams.get('permissionGroupKeys')), keys);
  // No legacy Workers Scripts group, and no invented expiry parameter.
  assert.equal(link.includes('workers_scripts'), false);
  assert.equal(/expir|ttl|days/i.test(link), false);
  // The encoding matches the link the trial opened (trial.md step 3), entry by entry.
  const trial = fs.readFileSync(new URL('../specs/publishing/cloudflare/trial.md', import.meta.url), 'utf8');
  assert.ok(trial.includes('%7B%22key%22%3A%22workers_r2%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22account_settings%22%2C%22type%22%3A%22read%22%7D%5D'));
  assert.ok(link.includes('%7B%22key%22%3A%22workers_r2%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22account_settings%22%2C%22type%22%3A%22read%22%7D'));
  // Since CF12 (own addresses): Workers Routes, last, so the trial's three stay as they were.
  assert.ok(link.includes('%7B%22key%22%3A%22workers_routes%22%2C%22type%22%3A%22edit%22%7D%5D'));
});

test('the token name can be chosen but stays one short line', () => {
  assert.match(links.tokenCreationLink({ name: 'Studio on laptop' }), /&name=Studio%20on%20laptop$/);
  assert.throws(() => links.tokenCreationLink({ name: 'a\nb' }));
  assert.throws(() => links.tokenCreationLink({ name: 'x'.repeat(200) }));
});

test('the user token link is the by-hand fallback of README 2.4', () => {
  const url = new URL(links.userTokenLink());
  assert.equal(url.origin + url.pathname, 'https://dash.cloudflare.com/profile/api-tokens');
  assert.deepEqual([...url.searchParams.keys()], ['permissionGroupKeys', 'accountId', 'zoneId', 'name']);
  assert.equal(url.searchParams.get('accountId'), '*');
  assert.equal(url.searchParams.get('zoneId'), 'all');
});

test('the link carries every permission, so the instructions ask only for 7 days', () => {
  assert.deepEqual(links.tokenInstructions(), [
    'Under Token expiration, choose 7 days before you create the token.',
  ]);
  assert.deepEqual(links.PERMISSIONS.map((p) => `${p.label}: ${p.role}`), ['Workers: Admin', 'Workers R2 Storage: Edit', 'Account Settings: Read', 'Workers Routes: Edit']);
});

test('dashboard links: the generic form, and the account form once the ID is known', () => {
  assert.equal(links.dashboardLink('r2'), 'https://dash.cloudflare.com/?to=/:account/r2/overview');
  assert.equal(links.dashboardLink('api-tokens'), 'https://dash.cloudflare.com/?to=/:account/api-tokens');
  assert.equal(links.dashboardLink('subscriptions', { accountId: ACCOUNT, form: 'account' }), `https://dash.cloudflare.com/${ACCOUNT}/billing/subscriptions`);
  assert.deepEqual(links.dashboardLinks('workers-plans'), { generic: 'https://dash.cloudflare.com/?to=/:account/workers/plans', account: null });
  assert.deepEqual(links.dashboardLinks('worker-settings', { accountId: ACCOUNT, worker: 'fake-tour' }), {
    generic: 'https://dash.cloudflare.com/?to=/:account/workers/services/view/fake-tour/production/settings',
    account: `https://dash.cloudflare.com/${ACCOUNT}/workers/services/view/fake-tour/production/settings`,
  });
  assert.throws(() => links.dashboardLink('worker'));
  assert.throws(() => links.dashboardLink('worker', { worker: '../evil' }));
  assert.throws(() => links.dashboardLink('nowhere'));
  assert.throws(() => links.dashboardLink('r2', { form: 'account' }));
  assert.throws(() => links.dashboardLink('r2', { accountId: 'not-an-id', form: 'account' }));
  for (const page of Object.keys(links.PAGES)) {
    const made = links.dashboardLinks(page, { accountId: ACCOUNT, worker: 'fake-tour' });
    assert.ok(made.generic.startsWith('https://dash.cloudflare.com/?to=/:account/'), page);
    assert.ok(made.account.startsWith(`https://dash.cloudflare.com/${ACCOUNT}/`), page);
  }
});

test('the notice is wording K50 of the README, word for word', () => {
  const readme = fs.readFileSync(new URL('../specs/publishing/cloudflare/README.md', import.meta.url), 'utf8');
  const row = readme.split('\n').find((line) => line.startsWith('| K50 |'));
  const text = row.split('|')[3].trim();
  assert.equal(text, `${NOTICE.title} — ${NOTICE.body} — ${NOTICE.licenceLink} — ${NOTICE.accept} · ${NOTICE.cancel}`);
  assert.equal(NOTICE.id, 'K50');
  assert.match(NOTICE_VERSION, /^[0-9a-f]{16}$/);
  assert.ok(Object.isFrozen(NOTICE));
});
