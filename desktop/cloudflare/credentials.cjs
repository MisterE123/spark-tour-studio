'use strict';
// Where the Cloudflare token is kept on this computer (README 2.4, 7 and 8; plan CF2).
//
// One file, <userData>/cloudflare-credentials.bin, in Studio's own user data (never the
// project, the published site, a log or crash output). It holds JSON: the token encrypted
// with Electron's safeStorage (tied to this operating-system account), and beside it in
// clear what is not secret: the account's ID and name, the token's kind and ID, when it
// expires, when it was saved, and the acknowledgement of the notice (K50) for this account.
//
// If safeStorage reports that encryption is unavailable, or Electron on Linux would use its
// fixed-password "basic_text" store, nothing is stored and save() says so. There is no
// plain-text fallback.
//
// Electron is injected, so this file runs and is tested without Electron:
//   createCredentialStore({ userData, safeStorage, fs?, now? })
//     safeStorage: { isEncryptionAvailable(), encryptString(text) -> Buffer,
//                    decryptString(buffer) -> text, getSelectedStorageBackend?() }
//
// The store returns the token only from load(), for the main process. info() and every
// other function return no secret.

const nodeFs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { NOTICE_VERSION } = require('./notice.cjs');

const FILE_NAME = 'cloudflare-credentials.bin';
const FORMAT = 'studio-cloudflare-credentials';
const KINDS = new Set(['account', 'user']);
const ACCOUNT_ID = /^[0-9a-f]{32}$/;

class CredentialError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'CredentialError';
    this.code = code;
  }
}

function createCredentialStore({ userData, safeStorage, fs = nodeFs, now = Date.now } = {}) {
  if (typeof userData !== 'string' || !path.isAbsolute(userData)) throw new Error('The credential store needs Studio\'s user data folder.');
  if (!safeStorage) throw new Error('The credential store needs safeStorage.');
  const file = path.join(userData, FILE_NAME);

  function encryptionAvailable() {
    try {
      if (!safeStorage.isEncryptionAvailable()) return false;
      // On Linux without a keyring Electron falls back to a fixed password: not encryption.
      const backend = typeof safeStorage.getSelectedStorageBackend === 'function' ? safeStorage.getSelectedStorageBackend() : undefined;
      return backend !== 'basic_text';
    } catch {
      return false;
    }
  }

  function read() {
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw new CredentialError('unreadable', 'Studio could not read its Cloudflare connection on this computer.');
    }
    try {
      const data = JSON.parse(text);
      if (data && data.format === FORMAT && data.version === 1) return data;
    } catch {}
    return { format: FORMAT, version: 1, unreadable: true };
  }

  // Written beside the file and renamed over it, so a crash leaves the old or the new file.
  function write(data) {
    fs.mkdirSync(userData, { recursive: true });
    const temp = `${file}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    try {
      fs.writeFileSync(temp, JSON.stringify(data), { mode: 0o600 });
      fs.renameSync(temp, file);
    } catch (error) {
      try {
        fs.rmSync(temp, { force: true });
      } catch {}
      throw new CredentialError('write-failed', `Studio could not save its Cloudflare connection: ${error.code || 'write failed'}.`);
    }
  }

  /**
   * save({ token, accountId, accountName, tokenId, kind, expiresOn }) -> info()
   * Throws CredentialError 'encryption-unavailable' (nothing is written) or 'write-failed'.
   * The notice acknowledgement is kept when the account is the same, dropped otherwise.
   */
  function save({ token, accountId, accountName, tokenId, kind, expiresOn = null }) {
    if (typeof token !== 'string' || token.length < 8) throw new Error('A token is required.');
    if (!ACCOUNT_ID.test(accountId || '')) throw new Error('An account ID is required.');
    if (!KINDS.has(kind)) throw new Error('The token kind must be account or user.');
    if (!encryptionAvailable()) {
      throw new CredentialError('encryption-unavailable', 'This computer cannot lock the token to your account, so Studio will not store it.');
    }
    const sealed = Buffer.from(safeStorage.encryptString(token));
    if (sealed.includes(Buffer.from(token, 'utf8'))) {
      throw new CredentialError('encryption-unavailable', 'This computer cannot lock the token to your account, so Studio will not store it.');
    }
    const before = safeRead();
    const notice = before && !before.unreadable && before.notice && before.notice.accountId === accountId ? before.notice : null;
    write({
      format: FORMAT,
      version: 1,
      accountId,
      accountName: typeof accountName === 'string' ? accountName.slice(0, 200) : null,
      kind,
      tokenId: typeof tokenId === 'string' ? tokenId.slice(0, 100) : null,
      expiresOn: typeof expiresOn === 'string' && !Number.isNaN(Date.parse(expiresOn)) ? expiresOn : null,
      savedAt: new Date(now()).toISOString(),
      notice,
      sealed: sealed.toString('base64'),
    });
    return info();
  }

  function safeRead() {
    try {
      return read();
    } catch {
      return null;
    }
  }

  /** load() -> { token, accountId, accountName, kind, tokenId, expiresOn } | null. Main process only. */
  function load() {
    const data = safeRead();
    if (!data || data.unreadable || !data.sealed) return null;
    if (!encryptionAvailable()) return null;
    let token;
    try {
      token = safeStorage.decryptString(Buffer.from(data.sealed, 'base64'));
    } catch {
      // Another operating-system account, or a profile copied from another computer.
      clearToken('unreadable');
      return null;
    }
    if (typeof token !== 'string' || token.length < 8) {
      clearToken('unreadable');
      return null;
    }
    return { token, accountId: data.accountId, accountName: data.accountName, kind: data.kind, tokenId: data.tokenId, expiresOn: data.expiresOn };
  }

  /** info() -> what is stored, without the token, or null when nothing is. */
  function info() {
    const data = safeRead();
    if (!data) return null;
    if (data.unreadable) return { hasToken: false, cleared: 'unreadable', noticeAcknowledged: false };
    return {
      hasToken: typeof data.sealed === 'string' && data.sealed.length > 0,
      accountId: data.accountId ?? null,
      accountName: data.accountName ?? null,
      kind: data.kind ?? null,
      tokenId: data.tokenId ?? null,
      expiresOn: data.expiresOn ?? null,
      savedAt: data.savedAt ?? null,
      cleared: data.cleared ?? null,
      noticeAcknowledged: !!(data.notice && data.notice.accountId === data.accountId && data.notice.version === NOTICE_VERSION),
    };
  }

  /** Removes the token but keeps the account and the notice (an expired or refused token). */
  function clearToken(reason) {
    const data = safeRead();
    if (!data) return;
    if (data.unreadable) {
      forget();
      return;
    }
    delete data.sealed;
    data.cleared = typeof reason === 'string' ? reason : 'cleared';
    write(data);
  }

  /** Disconnect: deletes the file (token, account and notice acknowledgement). */
  function forget() {
    try {
      fs.rmSync(file, { force: true });
    } catch (error) {
      throw new CredentialError('write-failed', `Studio could not remove its Cloudflare connection: ${error.code || 'remove failed'}.`);
    }
  }

  /** Records that the notice was acknowledged for this account. Needs a stored connection to it. */
  function acknowledgeNotice(accountId) {
    const data = safeRead();
    if (!data || data.unreadable || data.accountId !== accountId) {
      throw new CredentialError('not-connected', 'Connect to this Cloudflare account first.');
    }
    data.notice = { accountId, version: NOTICE_VERSION, acknowledgedAt: new Date(now()).toISOString() };
    write(data);
    return true;
  }

  function noticeAcknowledged(accountId) {
    const data = safeRead();
    return !!(data && !data.unreadable && data.notice && data.notice.accountId === accountId
      && data.accountId === accountId && data.notice.version === NOTICE_VERSION);
  }

  return { file, encryptionAvailable, save, load, info, clearToken, forget, acknowledgeNotice, noticeAcknowledged };
}

module.exports = { createCredentialStore, CredentialError, FILE_NAME };
