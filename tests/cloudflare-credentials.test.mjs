import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createCredentialStore, CredentialError, FILE_NAME } = require('../desktop/cloudflare/credentials.cjs');
import { fakeSafeStorage } from './stand-in/safe-storage.mjs';

// Obvious fakes of the right shape.
const TOKEN = `cfat_${'X'.repeat(48)}`;
const ACCOUNT_A = 'a'.repeat(32);
const ACCOUNT_B = 'b'.repeat(32);

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-cred-'));
  test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function setup(options) {
  const userData = tempDir();
  const safeStorage = fakeSafeStorage(options);
  const store = createCredentialStore({ userData, safeStorage, now: () => Date.parse('2026-12-03T10:00:00Z') });
  return { userData, safeStorage, store, file: path.join(userData, FILE_NAME) };
}

const save = (store, extra = {}) => store.save({ token: TOKEN, accountId: ACCOUNT_A, accountName: 'Fake account', tokenId: 'f'.repeat(32), kind: 'account', expiresOn: '2026-12-10T10:00:00Z', ...extra });

test('save and load round-trip the token through safeStorage, into Studio\'s user data only', () => {
  const { store, file, userData, safeStorage } = setup();
  const info = save(store);
  assert.equal(safeStorage.calls.encrypt, 1);
  assert.deepEqual(fs.readdirSync(userData), [FILE_NAME]);
  assert.equal(store.file, file);
  const raw = fs.readFileSync(file);
  assert.equal(raw.includes(TOKEN), false);
  assert.equal(raw.includes('XXXXXX'), false);
  assert.equal(JSON.stringify(info).includes('XXXXXX'), false);
  assert.equal(info.hasToken, true);
  assert.equal(info.accountId, ACCOUNT_A);
  assert.equal(info.expiresOn, '2026-12-10T10:00:00Z');
  const loaded = store.load();
  assert.equal(loaded.token, TOKEN);
  assert.equal(loaded.kind, 'account');
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

test('nothing is stored when safeStorage cannot encrypt, and there is no plain-text fallback', () => {
  for (const options of [{ available: false }, { backend: 'basic_text' }, { plain: true }]) {
    const { store, userData } = setup(options);
    assert.equal(store.encryptionAvailable(), !(options.available === false || options.backend === 'basic_text'));
    assert.throws(() => save(store), (e) => e instanceof CredentialError && e.code === 'encryption-unavailable', JSON.stringify(options));
    assert.deepEqual(fs.readdirSync(userData), [], JSON.stringify(options));
    assert.equal(store.load(), null);
  }
});

test('forget removes the file; load then finds nothing', () => {
  const { store, file } = setup();
  save(store);
  store.acknowledgeNotice(ACCOUNT_A);
  store.forget();
  assert.equal(fs.existsSync(file), false);
  assert.equal(store.load(), null);
  assert.equal(store.info(), null);
  assert.equal(store.noticeAcknowledged(ACCOUNT_A), false);
  store.forget(); // twice is fine
});

test('the notice is acknowledged per account and cleared by forget', () => {
  const { store } = setup();
  assert.throws(() => store.acknowledgeNotice(ACCOUNT_A), (e) => e.code === 'not-connected');
  save(store);
  assert.equal(store.noticeAcknowledged(ACCOUNT_A), false);
  store.acknowledgeNotice(ACCOUNT_A);
  assert.equal(store.noticeAcknowledged(ACCOUNT_A), true);
  assert.equal(store.noticeAcknowledged(ACCOUNT_B), false);
  assert.throws(() => store.acknowledgeNotice(ACCOUNT_B), (e) => e.code === 'not-connected');
  // The same account again (a new token after expiry) keeps it.
  save(store);
  assert.equal(store.noticeAcknowledged(ACCOUNT_A), true);
  // Another account drops it.
  save(store, { accountId: ACCOUNT_B });
  assert.equal(store.noticeAcknowledged(ACCOUNT_B), false);
  assert.equal(store.noticeAcknowledged(ACCOUNT_A), false);
});

test('clearToken removes only the token, keeping the account and the notice', () => {
  const { store, file } = setup();
  save(store);
  store.acknowledgeNotice(ACCOUNT_A);
  store.clearToken('expired');
  const info = store.info();
  assert.equal(info.hasToken, false);
  assert.equal(info.cleared, 'expired');
  assert.equal(info.accountId, ACCOUNT_A);
  assert.equal(store.noticeAcknowledged(ACCOUNT_A), true);
  assert.equal(store.load(), null);
  assert.equal(fs.readFileSync(file, 'utf8').includes('sealed'), false);
});

test('a token sealed by another operating-system account is dropped, not an error', () => {
  const { store, userData } = setup();
  save(store);
  const other = createCredentialStore({ userData, safeStorage: { ...fakeSafeStorage(), decryptString() { throw new Error('cannot decrypt'); } } });
  assert.equal(other.load(), null);
  assert.equal(other.info().hasToken, false);
  assert.equal(other.info().cleared, 'unreadable');
});

test('a damaged file reads as "nothing stored" and is replaced on the next save', () => {
  const { store, file } = setup();
  fs.writeFileSync(file, 'not json');
  assert.equal(store.load(), null);
  assert.equal(store.info().hasToken, false);
  save(store);
  assert.equal(store.load().token, TOKEN);
});

test('writes are atomic: no temporary file is left, and a failed write keeps the old file', () => {
  const { store, userData, safeStorage, file } = setup();
  save(store);
  const before = fs.readFileSync(file);
  const failing = {
    ...fs,
    renameSync() {
      const e = new Error(`EPERM rename ${TOKEN}`);
      e.code = 'EPERM';
      throw e;
    },
  };
  const broken = createCredentialStore({ userData, safeStorage, fs: failing });
  assert.throws(() => broken.save({ token: TOKEN, accountId: ACCOUNT_B, kind: 'user' }), (e) => e.code === 'write-failed' && !e.message.includes('XXXXXX'));
  assert.deepEqual(fs.readdirSync(userData), [FILE_NAME]);
  assert.deepEqual(fs.readFileSync(file), before);
});

test('save refuses incomplete records', () => {
  const { store } = setup();
  assert.throws(() => store.save({ token: TOKEN, accountId: 'nope', kind: 'account' }));
  assert.throws(() => store.save({ token: TOKEN, accountId: ACCOUNT_A, kind: 'global' }));
  assert.throws(() => store.save({ token: '', accountId: ACCOUNT_A, kind: 'account' }));
  assert.throws(() => createCredentialStore({ userData: 'relative', safeStorage: fakeSafeStorage() }));
});
