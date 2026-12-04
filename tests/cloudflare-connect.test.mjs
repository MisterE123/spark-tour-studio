import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { startStandIn, guardForeignWrites } from './stand-in/cloudflare.mjs';
import { fakeSafeStorage } from './stand-in/safe-storage.mjs';

const require = createRequire(import.meta.url);
const { createConnection } = require('../desktop/cloudflare/connect.cjs');
const { createCredentialStore, FILE_NAME } = require('../desktop/cloudflare/credentials.cjs');

const standIn = await startStandIn();
guardForeignWrites(standIn, test);
test.after(() => standIn.close());

// Obvious fakes of the right shape; each test gets its own so a leak is traced to it.
let serial = 0;
function fakeToken(prefix = 'cfat_') {
  serial += 1;
  const body = `FAKE${String(serial).padStart(4, '0')}tokenabcdefghijklmnopqrstuvwxyz0123456789`; // 48
  return prefix + body.slice(0, 48);
}

function tempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const DAY = 24 * 60 * 60 * 1000;

function setup({ account = {}, token = {}, storage = {}, clock } = {}) {
  const acct = standIn.addAccount({ name: 'Fake account', ...account });
  const tok = standIn.addToken({ value: fakeToken(token.kind === 'user' ? 'cfut_' : 'cfat_'), accounts: [acct.id], ...token });
  if (token.expiresOn) tok.expiresOn = token.expiresOn;
  const userData = tempDir('cf-userdata-');
  const lines = [];
  const time = { now: clock ?? standIn.now() };
  const make = (dir = userData) => createConnection({
    store: createCredentialStore({ userData: dir, safeStorage: fakeSafeStorage(storage), now: () => time.now }),
    network: standIn.network,
    now: () => time.now,
    log: (line) => lines.push(line),
    clientDefaults: { sleep: async () => {} },
  });
  return { acct, tok, userData, lines, time, make, connection: make() };
}

const requestsSince = (n) => standIn.requests.slice(n);

// Every piece of the token longer than its five-character prefix.
function assertNoToken(text, token, label) {
  for (let i = 0; i + 6 <= token.length; i += 1) {
    const piece = token.slice(i, i + 6);
    if (piece.startsWith('cfat_') || piece.startsWith('cfut_')) continue;
    assert.equal(text.includes(piece), false, `${label}: "${piece}" found`);
  }
}

function walkFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(p));
    else out.push(p);
  }
  return out;
}

// ---------------------------------------------------------------------------

test('an account token (cfat_) connects, is stored encrypted, and asks for the notice', async () => {
  const { connection, tok, acct, userData } = setup();
  const result = await connection.connect(`  ${tok.value}\n`);
  assert.deepEqual(result, {
    state: 'connected',
    account: { id: acct.id, name: 'Fake account' },
    kind: 'account',
    expiresOn: null,
    expiry: 'none',
    noticeAcknowledged: false,
    storageOn: true,
  });
  assert.deepEqual(fs.readdirSync(userData), [FILE_NAME]);
  assert.equal(connection.status().state, 'connected');
});

test('a user token (cfut_) connects and is told apart from an account token', async () => {
  const { connection, tok } = setup({ token: { kind: 'user' } });
  const result = await connection.connect(tok.value);
  assert.equal(result.state, 'connected');
  assert.equal(result.kind, 'user');
});

test('a revoked token is refused and nothing is stored', async () => {
  const { connection, tok, userData } = setup({ token: { status: 'disabled' } });
  const result = await connection.connect(tok.value);
  assert.deepEqual(result, { state: 'refused', reason: 'invalid' });
  assert.deepEqual(fs.readdirSync(userData), []);
});

test('an expired token is refused at connect, by Cloudflare\'s refusal or by its verify answer', async () => {
  const past = setup({ token: { expiresOn: new Date(standIn.now() - DAY).toISOString() } });
  assert.deepEqual(await past.connection.connect(past.tok.value), { state: 'refused', reason: 'invalid' });
  assert.deepEqual(fs.readdirSync(past.userData), []);
  // Cloudflare documents status 'expired' in the verify answer; if it answers that way:
  const said = setup();
  standIn.inject({ path: `/client/v4/accounts/${said.acct.id}/tokens/verify` }, { status: 200, body: JSON.stringify({ success: true, errors: [], messages: [], result: { id: said.tok.id, status: 'expired' } }) });
  assert.deepEqual(await said.connection.connect(said.tok.value), { state: 'refused', reason: 'expired' });
  const disabled = setup();
  standIn.inject({ path: `/client/v4/accounts/${disabled.acct.id}/tokens/verify` }, { status: 200, body: JSON.stringify({ success: true, errors: [], messages: [], result: { id: disabled.tok.id, status: 'disabled' } }) });
  assert.deepEqual(await disabled.connection.connect(disabled.tok.value), { state: 'refused', reason: 'revoked' });
});

test('a token lacking a permission names it, and is not stored', async () => {
  const cases = [
    [['workers_scripts', 'account_settings'], 'workers_r2', 'use storage'],
    [['workers_r2', 'account_settings'], 'workers', 'publish websites'],
  ];
  for (const [permissions, id, allows] of cases) {
    const { connection, tok, acct, userData } = setup({ token: { permissions } });
    const result = await connection.connect(tok.value);
    assert.equal(result.state, 'lacks', id);
    assert.deepEqual(result.account, { id: acct.id, name: 'Fake account' });
    assert.deepEqual(result.lacks.map((l) => [l.id, l.allows]), [[id, allows]]);
    assert.deepEqual(fs.readdirSync(userData), []);
  }
  // Without Account Settings: Read an account token cannot even find its account.
  const none = setup({ token: { permissions: ['workers_scripts', 'workers_r2'] } });
  const result = await none.connection.connect(none.tok.value);
  assert.equal(result.state, 'lacks');
  assert.deepEqual(result.lacks.map((l) => [l.id, l.label, l.role, l.allows]), [['account_settings', 'Account Settings', 'Read', 'see your account']]);
  // …but given the account (from the project's record) it can, and still names the lack.
  const known = await none.connection.connect(none.tok.value, { expectedAccountId: none.acct.id });
  assert.equal(known.state, 'lacks');
  assert.deepEqual(known.lacks.map((l) => l.id), ['account_settings']);
});

test('storage not switched on is not a missing permission', async () => {
  const { connection, tok } = setup({ account: { r2Enabled: false } });
  const result = await connection.connect(tok.value);
  assert.equal(result.state, 'connected');
  assert.equal(result.storageOn, false);
});

test('a user token with several accounts asks which one, then connects to the chosen one', async () => {
  const first = standIn.addAccount({ name: 'Fake one' });
  const second = standIn.addAccount({ name: 'Fake two' });
  const { connection, tok } = setup({ token: { kind: 'user' } });
  tok.accounts = [first.id, second.id];
  const ask = await connection.connect(tok.value);
  assert.deepEqual(ask, { state: 'choose-account', accounts: [{ id: first.id, name: 'Fake one' }, { id: second.id, name: 'Fake two' }] });
  const chosen = await connection.connect(tok.value, { accountId: second.id });
  assert.equal(chosen.state, 'connected');
  assert.deepEqual(chosen.account, { id: second.id, name: 'Fake two' });
});

test('a token for another account than the project\'s is the wrong account, and is not stored', async () => {
  const other = standIn.addAccount({ name: 'Fake project account' });
  const { connection, tok, acct, userData } = setup();
  const result = await connection.connect(tok.value, { expectedAccountId: other.id });
  assert.deepEqual(result, { state: 'wrong-account', account: { id: acct.id, name: 'Fake account' }, accounts: [{ id: acct.id, name: 'Fake account' }], expectedAccountId: other.id });
  assert.deepEqual(fs.readdirSync(userData), []);
  // With the right one it connects; status then reports another project's account as wrong.
  assert.equal((await connection.connect(tok.value, { expectedAccountId: acct.id })).state, 'connected');
  assert.equal(connection.status({ expectedAccountId: other.id }).state, 'wrong-account');
});

test('a Global API Key, or something that is not a token, is refused without being sent', async () => {
  const { connection } = setup();
  const before = standIn.requests.length;
  assert.deepEqual(await connection.connect('0123456789abcdef0123456789abcdef01234'), { state: 'refused', reason: 'global-key' });
  for (const junk of ['', 'short', 'two words but long enough to pass', `cfat_${'X'.repeat(10)}\u0000${'X'.repeat(30)}`, undefined, 42]) {
    assert.deepEqual(await connection.connect(junk), { state: 'refused', reason: 'not-a-token' }, String(junk));
  }
  assert.equal(standIn.requests.length, before);
});

test('when this computer cannot encrypt, a valid token is not stored and the state says so', async () => {
  const { connection, tok, userData } = setup({ storage: { available: false } });
  const result = await connection.connect(tok.value);
  assert.deepEqual(result, { state: 'encryption-unavailable' });
  assert.deepEqual(fs.readdirSync(userData), []);
  assert.deepEqual(connection.status(), { state: 'connect', reason: 'no-token', canStore: false });
});

test('Cloudflare not answering is no-answer, not a refusal', async () => {
  const { connection, tok, userData } = setup();
  standIn.switches.serverError({ path: '/client/v4/accounts' }, 20);
  const result = await connection.connect(tok.value);
  assert.equal(result.state, 'no-answer');
  assert.deepEqual(fs.readdirSync(userData), []);
});

test('a redirect is refused without being followed', async () => {
  const { connection, tok } = setup();
  const before = standIn.requests.length;
  standIn.switches.redirect('https://elsewhere.example.invalid/steal', { path: '/client/v4/accounts' });
  const result = await connection.connect(tok.value);
  assert.equal(result.state, 'unexpected');
  assert.match(result.technical, /refused redirect/);
  assert.ok(requestsSince(before).every((r) => r.host === 'api.cloudflare.com'));
});

test('a 7-day token: its expiry is kept, and after it Studio asks to connect again without calling Cloudflare', async () => {
  const start = standIn.now();
  const expiresOn = new Date(start + 7 * DAY).toISOString();
  const { connection, tok, acct, time, make } = setup({ token: { expiresOn }, clock: start });
  const result = await connection.connect(tok.value);
  assert.equal(result.state, 'connected');
  assert.equal(result.expiresOn, expiresOn);
  assert.equal(result.expiry, 'set');
  connection.acknowledgeNotice(acct.id);
  time.now = start + 8 * DAY;
  const before = standIn.requests.length;
  const later = make();
  assert.deepEqual(later.status(), { state: 'connect', reason: 'expired', account: { id: acct.id, name: 'Fake account' }, canStore: true });
  let ran = false;
  assert.equal((await later.use(async () => { ran = true; })).reason, 'expired');
  assert.equal((await later.check()).reason, 'expired');
  assert.equal(ran, false);
  assert.equal(standIn.requests.length, before);
  // Expiry is not a disconnect: the notice stays acknowledged for this account.
  assert.equal(later.noticeAcknowledged(acct.id), true);
});

test('a token revoked or expired in Cloudflare later gives "connect again" at the next call, and is removed', async () => {
  const { connection, tok, acct, userData } = setup();
  assert.equal((await connection.connect(tok.value)).state, 'connected');
  const used = await connection.use((client, { accountId }) => client.request('GET', `/accounts/${accountId}/workers/scripts`));
  assert.equal(used.state, 'connected');
  assert.deepEqual(used.value, []);
  tok.status = 'disabled';
  const after = await connection.use((client, { accountId }) => client.request('GET', `/accounts/${accountId}/workers/scripts`));
  assert.deepEqual(after, { state: 'connect', reason: 'refused', account: { id: acct.id, name: 'Fake account' }, canStore: true });
  const raw = fs.readFileSync(path.join(userData, FILE_NAME), 'utf8');
  assert.equal(raw.includes('sealed'), false);
  assert.equal(connection.status().reason, 'refused');
  // check() says the same for a token refused by the verify call.
  const second = setup();
  await second.connection.connect(second.tok.value);
  second.tok.status = 'disabled';
  assert.equal((await second.connection.check()).reason, 'refused');
});

test('other errors from a later call are rethrown, redacted, and keep the token', async () => {
  const { connection, tok } = setup();
  await connection.connect(tok.value);
  standIn.switches.echo(418, { path: /\/workers\/scripts$/ });
  await assert.rejects(
    connection.use((client, { accountId }) => client.request('GET', `/accounts/${accountId}/workers/scripts`)),
    (error) => {
      assertNoToken(JSON.stringify({ m: error.message, t: error.technical, s: error.stack, said: error.serviceSays }), tok.value, 'error');
      return error.code === 'unexpected';
    },
  );
  assert.equal(connection.status().state, 'connected');
});

test('a project opened on another computer: no token there is the "connect" state, not a fault', async () => {
  const { make, acct } = setup();
  const elsewhere = make(tempDir('cf-other-computer-'));
  const before = standIn.requests.length;
  assert.deepEqual(elsewhere.status({ expectedAccountId: acct.id }), { state: 'connect', reason: 'no-token', canStore: true });
  assert.equal((await elsewhere.check({ expectedAccountId: acct.id })).state, 'connect');
  assert.equal((await elsewhere.use(async () => 1)).state, 'connect');
  assert.equal(standIn.requests.length, before);
});

test('the notice is recorded per account connection and asked again after disconnect', async () => {
  const { connection, tok, acct } = setup();
  await connection.connect(tok.value);
  assert.equal(connection.noticeAcknowledged(acct.id), false);
  assert.deepEqual(connection.acknowledgeNotice(acct.id), { acknowledged: true });
  assert.equal(connection.status().noticeAcknowledged, true);
  assert.equal((await connection.connect(tok.value)).noticeAcknowledged, true);
  assert.deepEqual(connection.acknowledgeNotice('c'.repeat(32)), { acknowledged: false, reason: 'not-connected' });
  connection.disconnect();
  assert.equal(connection.noticeAcknowledged(acct.id), false);
  assert.equal((await connection.connect(tok.value)).noticeAcknowledged, false);
});

test('disconnect removes the token from this computer and contacts nothing', async () => {
  const { connection, tok, userData } = setup();
  await connection.connect(tok.value);
  const before = standIn.requests.length;
  assert.deepEqual(connection.disconnect(), { state: 'connect', reason: 'disconnected', canStore: true });
  assert.equal(standIn.requests.length, before);
  assert.deepEqual(fs.readdirSync(userData), []);
  assert.equal(tok.status, 'active'); // still valid in Cloudflare
  assert.deepEqual(connection.status(), { state: 'connect', reason: 'no-token', canStore: true });
  assert.equal((await connection.use(async () => 1)).state, 'connect');
  assert.equal(standIn.requests.length, before);
});

test('a planted token appears nowhere but encrypted in the credentials file', async () => {
  const { connection, tok, acct, userData, lines, make } = setup();
  const project = tempDir('cf-project-');
  fs.writeFileSync(path.join(project, 'tour.json'), '{}');
  const states = [];
  states.push(await connection.connect(tok.value));
  states.push(connection.acknowledgeNotice(acct.id));
  states.push(connection.status());
  states.push(await connection.check());
  states.push(await connection.use((client, { accountId }) => client.request('GET', `/accounts/${accountId}/workers/scripts`)));
  standIn.switches.echo(418, { path: /\/r2\/buckets$/ });
  states.push(await make().connect(tok.value));
  states.push(await connection.connect(`${tok.value}`, { expectedAccountId: 'd'.repeat(32) }));
  tok.status = 'disabled';
  states.push(await connection.use(async (client) => client.request('GET', '/user/tokens/verify')));
  states.push(connection.disconnect());
  const everything = [JSON.stringify(states), ...lines].join('\n');
  assertNoToken(everything, tok.value, 'states and log lines');
  assert.ok(lines.length > 5);
  for (const file of [...walkFiles(project), ...walkFiles(userData)]) assertNoToken(fs.readFileSync(file, 'latin1'), tok.value, file);
  // While connected the file held it only sealed.
  const again = setup();
  await again.connection.connect(again.tok.value);
  const sealed = fs.readFileSync(path.join(again.userData, FILE_NAME), 'utf8');
  assertNoToken(sealed, again.tok.value, 'credentials file');
  assert.match(sealed, /"sealed":"/);
});
