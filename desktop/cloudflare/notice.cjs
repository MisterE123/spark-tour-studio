'use strict';
// The notice shown before Studio sets anything up on a Cloudflare account (README 5.7,
// wording K50 of section 6.3, kept unchanged by the owner in section 15 item 4).
//
// It restates the MIT licence in plain words and adds nothing to it. It is acknowledged
// once per account connection; the acknowledgement is recorded by credentials.cjs beside
// the token, with the account's ID and NOTICE_VERSION, and is cleared by Disconnect.

const crypto = require('node:crypto');

const NOTICE = Object.freeze({
  id: 'K50',
  title: 'Before Studio sets anything up',
  body: 'This is your own Cloudflare account. It is up to you to check that it is set up the way you want, what it makes public and what it costs. Studio is provided as is, without warranty, under the MIT License.',
  licenceLink: 'Read the licence',
  accept: 'I understand',
  cancel: 'Cancel',
});

// Changes whenever the wording changes, so a changed notice is shown again.
const NOTICE_VERSION = crypto.createHash('sha256')
  .update(JSON.stringify([NOTICE.title, NOTICE.body]))
  .digest('hex')
  .slice(0, 16);

module.exports = { NOTICE, NOTICE_VERSION };
