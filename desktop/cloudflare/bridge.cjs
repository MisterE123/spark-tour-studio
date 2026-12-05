'use strict';
// The Cloudflare connection's calls from the panel (plan CF2 and CF9; README 2.4, 5.2, 5.3, 5.7
// and 8): the handlers main.cjs registers with ipcMain and preload.cjs exposes as window.studio.
//
// cloudflareHandlers({ connection, openExternal, licence, checkLive }) -> { [channel]: handler }
//   connection    CF2's connection (connect.cjs)
//   openExternal  opens an https address in the system browser (Electron's shell.openExternal)
//   licence       { source, folder, openPath }: the shipped LICENSE file, a folder of Studio's own
//                 to copy it to (a file inside the packaged app cannot be opened by another
//                 program), and Electron's shell.openPath
//   checkLive()   the destination's Check again (README 5.3 K21, 5.4 K37)
//   inventory     Your tours on Cloudflare (inventory.cjs); made from the connection when not given
//   takenDownFile where take down remembers the own addresses it detached (taken-down.cjs)
//   ownAddress    { set({ address, replace }), remove({ address }) }: the open project's own address (CF12)
//
// What crosses to the renderer:
//   - A pasted token crosses once, inward, as the argument of `cloudflare:connect`. Nothing
//     returns it: every state is the connection's, which holds no secret, and is passed
//     through the redaction once more with the pasted token named, as a second guard.
//   - Every error a handler throws reaches the renderer as a new Error whose message is the
//     redacted message alone (no stack, no properties, no cause).
//   - Addresses opened in the browser are built here from fixed pages; the renderer cannot
//     pass an address of its own.

const fs = require('node:fs/promises');
const path = require('node:path');
const { redact, redactValue } = require('./redact.cjs');
const links = require('./links.cjs');
const { NOTICE, NOTICE_VERSION } = require('./notice.cjs');
const { createInventory } = require('./inventory.cjs');
const { createTakenDown } = require('./taken-down.cjs');

const ACCOUNT_ID = /^[0-9a-f]{32}$/;
const MAX_PASTE = 4096;

const accountIdOf = (value) => (typeof value === 'string' && ACCOUNT_ID.test(value) ? value : undefined);

// The panel's options, reduced to what each call accepts.
function connectOptions(options) {
  return { accountId: accountIdOf(options?.accountId), expectedAccountId: accountIdOf(options?.expectedAccountId) };
}
const expected = (options) => ({ expectedAccountId: accountIdOf(options?.expectedAccountId) });

function cloudflareHandlers({ connection, openExternal, licence, checkLive, leftovers, versionShape, ownAddress, takenDownFile, inventory = connection && createInventory({ connection, takenDown: createTakenDown(takenDownFile) }) } = {}) {
  if (!connection) throw new Error('The Cloudflare bridge needs the connection.');

  // Wraps a handler: its value is redacted against `secrets`, and so is any error, which leaves
  // as a plain Error carrying only its message.
  const guarded = (fn) => async (...args) => {
    const secrets = [];
    try {
      return redactValue(await fn(secrets, ...args), secrets);
    } catch (error) {
      throw new Error(redact(error?.message || String(error), secrets) || 'Something went wrong.');
    }
  };

  // The connected account's ID, from this computer only; never taken from the renderer.
  const connectedAccount = () => {
    const state = connection.status();
    return state.state === 'connected' ? state.account : null;
  };

  return {
    // A pasted token, inward only.
    'cloudflare:connect': guarded(async (secrets, pasted, options) => {
      if (typeof pasted !== 'string' || pasted.length > MAX_PASTE) return { state: 'refused', reason: 'not-a-token' };
      secrets.push(pasted, pasted.trim());
      return connection.connect(pasted, connectOptions(options));
    }),
    // From this computer only: no request (K23, K24 and the connected line K14).
    'cloudflare:status': guarded(async (_secrets, options) => connection.status(expected(options))),
    // Asks Cloudflare whether the stored token still works.
    'cloudflare:check': guarded(async (_secrets, options) => connection.check(expected(options))),
    // K50, for the connected account.
    'cloudflare:acknowledge-notice': guarded(async () => {
      const account = connectedAccount();
      if (!account) return { acknowledged: false, reason: 'not-connected' };
      return connection.acknowledgeNotice(account.id);
    }),
    // K38: forgets the token, the account and the notice on this computer. Contacts nothing.
    'cloudflare:disconnect': guarded(async () => connection.disconnect()),
    // K7 and the lines beside it: the token page (account form first, user form as the fallback).
    'cloudflare:token-help': guarded(async () => ({
      link: links.tokenCreationLink(),
      userLink: links.userTokenLink(),
      instructions: links.tokenInstructions(),
      permissions: links.PERMISSIONS.map(({ label, role, allows }) => ({ label, role, allows })),
    })),
    'cloudflare:open-token-page': guarded(async (_secrets, form) => {
      await openExternal(form === 'user' ? links.userTokenLink() : links.tokenCreationLink());
      return true;
    }),
    // Dashboard pages (README 5.1, 15 items 6 and 7): both forms; `account` once connected.
    'cloudflare:dashboard-links': guarded(async (_secrets, page, options) => links.dashboardLinks(String(page || ''), { accountId: connectedAccount()?.id, worker: options?.worker })),
    'cloudflare:open-dashboard': guarded(async (_secrets, page, options) => {
      const found = links.dashboardLinks(String(page || ''), { accountId: connectedAccount()?.id, worker: options?.worker });
      await openExternal(options?.form === 'account' && found.account ? found.account : found.generic);
      return true;
    }),
    // K50's text, and whether the connected account has acknowledged it.
    'cloudflare:notice': guarded(async () => {
      const account = connectedAccount();
      return { ...NOTICE, version: NOTICE_VERSION, acknowledged: account ? connection.noticeAcknowledged(account.id) : false };
    }),
    // "Read the licence": the shipped LICENSE in the system's text viewer.
    'cloudflare:open-licence': guarded(async () => {
      if (!licence?.source || !licence.folder || !licence.openPath) throw new Error('The licence is not available.');
      const text = await fs.readFile(licence.source, 'utf8');
      await fs.mkdir(licence.folder, { recursive: true });
      const copy = path.join(licence.folder, 'LICENSE.txt');
      await fs.writeFile(copy, text);
      const failed = await licence.openPath(copy);
      if (failed) throw new Error(`Studio could not open the licence: ${failed}`);
      return true;
    }),
    // ---- Your tours on Cloudflare (CF10; README 5.6) begin: only Workers carrying Studio's marks ----
    'cloudflare:tours': guarded(async () => inventory.list()),
    // take-down, online, delete-versions, delete. `delete` needs the typed name (K54), checked here.
    'cloudflare:tour-action': guarded(async (_secrets, name, how, options) => inventory.act(
      typeof name === 'string' ? name : '', typeof how === 'string' ? how : '',
      { confirmName: typeof options?.confirmName === 'string' ? options.confirmName : undefined },
    )),
    // ---- Your tours on Cloudflare end ----
    // ---- Own address (CF12; README 5.3): only what the author typed in the dialog, as text ----
    'publish:own-address': guarded(async (_secrets, options) => {
      if (!ownAddress) throw new Error('Not available.');
      const text = (v) => (typeof v === 'string' && v.length <= 300 ? v : '');
      return ownAddress.set({ address: text(options?.address), replace: text(options?.replace) });
    }),
    // After a new name (issue #51): what to do with the old site. Only the choice crosses, never a name.
    'publish:old-site': guarded(async (_secrets, how) => {
      if (!ownAddress?.oldSite) throw new Error('Not available.');
      if (!['move', 'keep', 'remove'].includes(how)) throw new Error('Choose what to do with the old site.');
      return ownAddress.oldSite({ how });
    }),
    'publish:remove-own-address': guarded(async (_secrets, options) => {
      if (!ownAddress) throw new Error('Not available.');
      return ownAddress.remove({ address: typeof options?.address === 'string' && options.address.length <= 300 ? options.address : '' });
    }),
    // Check again, after `not-showing`: looks at the live tour once more; sends nothing.
    'publish:check-live': guarded(async () => {
      if (!checkLive) throw new Error('Not available.');
      return checkLive();
    }),
    // Leftovers of an unfinished publish from this project: names come from the project's record only;
    // from the renderer, only which one to forget, and the name now in the setup field.
    'publish:leftovers': guarded(async (_secrets, options) => {
      if (!leftovers) throw new Error('Not available.');
      return leftovers.check({ name: typeof options?.name === 'string' ? options.name : undefined });
    }),
    'publish:remove-leftovers': guarded(async (_secrets, options) => {
      if (!leftovers) throw new Error('Not available.');
      return leftovers.remove({ name: typeof options?.name === 'string' ? options.name : undefined });
    }),
    // Technical details: how Cloudflare lists one version of this tour (keys and types; no e-mail, no account).
    'publish:cloudflare-version-shape': guarded(async () => {
      if (!versionShape) throw new Error('Not available.');
      return versionShape();
    }),
    'publish:dismiss-leftover': guarded(async (_secrets, name) => {
      if (!leftovers || typeof name !== 'string') throw new Error('Not available.');
      return leftovers.dismiss(name);
    }),
  };
}

module.exports = { cloudflareHandlers };
