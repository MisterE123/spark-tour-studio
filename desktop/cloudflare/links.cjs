'use strict';
// Links into Cloudflare's dashboard (README 2.4, 5.1 and 15 items 6, 7 and 9; plan CF2).
//
// Nothing here contacts anything: it only builds addresses for the panel to open in the
// system browser. The token never appears in a link.
//
// tokenCreationLink({ name }) -> string
//   The account token template link of README 2.4, as the trial opened it:
//   https://dash.cloudflare.com/?to=/:account/api-tokens&permissionGroupKeys=<JSON>&name=<name>
//   Only the two parameters Cloudflare documents (permissionGroupKeys and name) are used.
//   There is no documented parameter for the expiry; TOKEN_INSTRUCTIONS tells the person
//   to choose 7 days instead (README 15 item 9).
// userTokenLink({ name }) -> string
//   The user token form of the same link (the "by hand" fallback of README 2.4).
// tokenInstructions() -> string[]
//   The lines the connect screen shows beside the link, in order.
// dashboardLink(page, { accountId, worker, form }) -> string
//   A page of the dashboard. form 'generic' (default) is
//   https://dash.cloudflare.com/?to=/:account/<page>, which works signed in or out and needs
//   no account ID; form 'account' is https://dash.cloudflare.com/<accountId>/<page>, the
//   fallback once the account ID is known (README 15 item 6).
// dashboardLinks(page, { accountId, worker }) -> { generic, account }
//   Both forms; `account` is null until the account ID is known.

const DASHBOARD = 'https://dash.cloudflare.com/';
const DEFAULT_TOKEN_NAME = '3DGS Perspectives Studio';

// The token's permissions (README 15 item 7 and trial-results.md): Workers with the role
// Admin, Workers R2 Storage: Edit, Account Settings: Read; nothing legacy; and, since CF12,
// Workers Routes: Edit on zones, for own addresses.
//
// The template keys `workers_r2` and `account_settings` are documented [S15] and the
// trial's link applied them. The documented Workers key, `workers_scripts`, is the group
// the dashboard now marks Legacy, which Studio does not ask for. The key that selects
// "Workers" with the role Admin is `workers` with the type `admin`: Cloudflare does not
// document it; the owner opened a link with it on 3 December 2026 and the form came up
// with Workers: Admin ticked ("Previously named Workers Scripts Write"). A permission
// with no key is left out of the link and tokenInstructions() asks for it by hand.
const PERMISSIONS = Object.freeze([
  Object.freeze({ id: 'workers', key: 'workers', type: 'admin', label: 'Workers', role: 'Admin', allows: 'publish websites' }),
  Object.freeze({ id: 'workers_r2', key: 'workers_r2', type: 'edit', label: 'Workers R2 Storage', role: 'Edit', allows: 'use storage' }),
  Object.freeze({ id: 'account_settings', key: 'account_settings', type: 'read', label: 'Account Settings', role: 'Read', allows: 'see your account' }),
  // Own addresses (plan CF12). Attach Worker Domain's own reference names only Workers permissions, but Cloudflare's
  // Workers authorization page (updated 25 November 2026, read 5 December 2026) says adding or removing a Custom
  // Domain also needs Zone > Workers Routes > Write on the zone. Template key `workers_routes`, type `edit`, as
  // Cloudflare's template documentation's "Workers full access" example has it [S15]. Tokens made by Studio
  // 1.27.0 do not have it: the own-address dialog says so (K12) and offers this link. Not tried on a real
  // account: the release gate (plan CF14) records how the account token form scopes it to zones.
  Object.freeze({ id: 'workers_routes', key: 'workers_routes', type: 'edit', label: 'Workers Routes', role: 'Edit', allows: 'add your own addresses', level: 'zone' }),
]);

const EXPIRY_INSTRUCTION = 'Under Token expiration, choose 7 days before you create the token.';

function permissionGroupKeys() {
  return PERMISSIONS.filter((p) => p.key).map((p) => ({ key: p.key, type: p.type }));
}

function tokenName(name) {
  const text = typeof name === 'string' && name.trim() ? name.trim() : DEFAULT_TOKEN_NAME;
  if (text.length > 120 || /[\u0000-\u001f\u007f]/.test(text)) throw new Error('A token name must be one short line.');
  return text;
}

function query(params) {
  return params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
}

function tokenCreationLink({ name } = {}) {
  return `${DASHBOARD}?to=/:account/api-tokens&${query([
    ['permissionGroupKeys', JSON.stringify(permissionGroupKeys())],
    ['name', tokenName(name)],
  ])}`;
}

function userTokenLink({ name } = {}) {
  return `${DASHBOARD}profile/api-tokens?${query([
    ['permissionGroupKeys', JSON.stringify(permissionGroupKeys())],
    ['accountId', '*'],
    ['zoneId', 'all'],
    ['name', tokenName(name)],
  ])}`;
}

function tokenInstructions() {
  const lines = [];
  for (const p of PERMISSIONS) {
    if (!p.key) lines.push(`Under Permissions, add ${p.label} with the role ${p.role}.`);
  }
  lines.push(EXPIRY_INSTRUCTION);
  return lines;
}

// Dashboard pages Studio links to. Only `api-tokens` was opened in the trial; the release
// gate (plan CF14) opens every one, signed in and signed out, and records where it lands.
const PAGES = Object.freeze({
  'api-tokens': { path: () => 'api-tokens', proven: true },
  r2: { path: () => 'r2/overview', proven: false },
  'workers-overview': { path: () => 'workers-and-pages', proven: false },
  'workers-plans': { path: () => 'workers/plans', proven: false },
  billing: { path: () => 'billing', proven: false },
  'billable-usage': { path: () => 'billing/billable-usage', proven: false },
  subscriptions: { path: () => 'billing/subscriptions', proven: false },
  worker: { path: (w) => `workers/services/view/${w}/production`, proven: false, needsWorker: true },
  'worker-settings': { path: (w) => `workers/services/view/${w}/production/settings`, proven: false, needsWorker: true },
  // K26: where a domain is added to the account (README 5.1, "An own address").
  'add-domain': { path: () => 'add-site', proven: false },
});

const ACCOUNT_ID = /^[0-9a-f]{32}$/;
const WORKER_NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function pagePath(page, worker) {
  const spec = PAGES[page];
  if (!spec) throw new Error(`Unknown Cloudflare page: ${page}`);
  if (spec.needsWorker && !(typeof worker === 'string' && WORKER_NAME.test(worker))) {
    throw new Error('A tour\'s Cloudflare page needs its name in the web address.');
  }
  return spec.path(worker);
}

function dashboardLinks(page, { accountId, worker } = {}) {
  const path = pagePath(page, worker);
  const known = typeof accountId === 'string' && ACCOUNT_ID.test(accountId);
  return {
    generic: `${DASHBOARD}?to=/:account/${path}`,
    account: known ? `${DASHBOARD}${accountId}/${path}` : null,
  };
}

function dashboardLink(page, { accountId, worker, form = 'generic' } = {}) {
  const links = dashboardLinks(page, { accountId, worker });
  if (form === 'generic') return links.generic;
  if (form === 'account') {
    if (!links.account) throw new Error('The account form of a link needs the account ID.');
    return links.account;
  }
  throw new Error(`Unknown link form: ${form}`);
}

module.exports = {
  DASHBOARD,
  DEFAULT_TOKEN_NAME,
  PERMISSIONS,
  EXPIRY_INSTRUCTION,
  PAGES,
  permissionGroupKeys,
  tokenCreationLink,
  userTokenLink,
  tokenInstructions,
  dashboardLink,
  dashboardLinks,
};
