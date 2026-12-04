// Issue #45: how Studio decides it is signed in to GitHub, against a stand-in for the sign-in tool (fixtures/fake-gh.mjs,
// run by Node through gh.prefix, so the same test runs on Windows without a .cmd file). Every answer is its own state:
// signed in, signed out, missing permission, another server, unreachable, a failed check, tool missing. None leaks a token.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
const require = createRequire(import.meta.url);
const github = require('../desktop/github.cjs');
const {githubMethod} = require('../desktop/publish-methods/github.cjs');

const fake = fileURLToPath(new URL('./fixtures/fake-gh.mjs', import.meta.url));
const gh = {executable: process.execPath, prefix: [fake], version: 'gh version 2.102.0'};
const TOKEN = 'gho_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';

async function tool(t, state) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'studio fake gh '));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const file = path.join(dir, 'state.json');
  await fs.writeFile(file, JSON.stringify(state));
  const before = process.env.FAKE_GH_STATE;
  process.env.FAKE_GH_STATE = file;
  t.after(() => { if (before === undefined) delete process.env.FAKE_GH_STATE; else process.env.FAKE_GH_STATE = before; });
  // Replaced whole (written aside, then renamed), as the tool does: a tool run never reads it half written.
  return {set: async next => { await fs.writeFile(file + '.set', JSON.stringify({...JSON.parse(await fs.readFile(file, 'utf8')), ...next})); await fs.rename(file + '.set', file); },
    calls: async () => (await fs.readFile(file + '.calls', 'utf8').catch(() => '')).split('\n').filter(Boolean).map(line => JSON.parse(line))};
}
const clean = value => { const text = JSON.stringify(value); assert.ok(!text.includes(TOKEN), 'no token: ' + text); assert.ok(!/someone@example\.com/.test(text), 'no e-mail: ' + text); };

// What `gh auth status` prints, in the shapes people have.
const NEW_ONE = 'github.com\n  ✓ Logged in to github.com account tour-author (keyring)\n  - Active account: true\n  - Git operations protocol: https\n  - Token: gho_************************************\n  - Token scopes: \'gist\', \'read:org\', \'repo\'\n';
const NEW_TWO = 'github.com\n  ✓ Logged in to github.com account second-account (keyring)\n  - Active account: true\n  - Git operations protocol: https\n\n  ✓ Logged in to github.com account tour-author (keyring)\n  - Active account: false\n  - Git operations protocol: https\n';
const OLD_ONE = 'github.com\n  ✓ Logged in to github.com as tour-author (C:\\Users\\Tour\\AppData\\Roaming\\GitHub CLI\\hosts.yml)\n  ✓ Git operations for github.com configured to use https protocol.\n  ✓ Token: gho_************************************\n';
const BAD = 'github.com\n  X Failed to log in to github.com account tour-author (keyring)\n  - Active account: true\n  - The token in keyring is invalid.\n  - To re-authenticate, run: gh auth login -h github.com\n';
const OLD_BAD = 'github.com\n  X github.com: authentication failed\n  - The github.com token in C:\\Users\\Tour\\AppData\\Roaming\\GitHub CLI\\hosts.yml is no longer valid.\n';
const ENTERPRISE = 'ghe.example.com\n  ✓ Logged in to ghe.example.com account someone (keyring)\n  - Active account: true\n';
const NOBODY = 'You are not logged into any GitHub hosts. To log in, run: gh auth login\n';

test('gh auth status: old and new shapes, several accounts with one active, failures and other servers are read', () => {
  assert.deepEqual(github.parseAuthStatus(NEW_ONE), [{host: 'github.com', login: 'tour-author', ok: true, active: true, store: 'keyring'}]);
  assert.deepEqual(github.parseAuthStatus(NEW_TWO).map(a => [a.login, a.active]), [['second-account', true], ['tour-author', false]]);
  assert.deepEqual(github.parseAuthStatus(OLD_ONE).map(a => [a.host, a.login, a.ok, a.active]), [['github.com', 'tour-author', true, true]]);
  assert.deepEqual(github.parseAuthStatus(BAD).map(a => [a.login, a.ok]), [['tour-author', false]]);
  assert.deepEqual(github.parseAuthStatus(OLD_BAD).map(a => [a.host, a.ok]), [['github.com', false]]);
  assert.deepEqual(github.parseAuthStatus(ENTERPRISE).map(a => [a.host, a.login, a.ok]), [['ghe.example.com', 'someone', true]]);
  assert.deepEqual(github.parseAuthStatus(NOBODY), []);
  assert.deepEqual(github.parseIncluded('HTTP/2.0 200 OK\r\nX-Oauth-Scopes: repo\r\n\r\n{"login":"a"}'), {status: 200, headers: {'x-oauth-scopes': 'repo'}, body: '{"login":"a"}'});
  assert.deepEqual(github.parseIncluded('{"login":"a"}'), {status: 0, headers: {}, body: '{"login":"a"}'});
});

test('signed in: with and without the headers, with a fine-grained sign-in, and as the active one of several accounts', async t => {
  const fakeTool = await tool(t, {mode: 'signed-in', status: NEW_ONE});
  let state = await github.client(gh).authState();
  assert.equal(state.state, 'signed-in'); assert.equal(state.authenticated, true); assert.equal(state.login, 'tour-author'); clean(state);
  // The tool is asked for github.com, by machine-readable answer, never for the token.
  const calls = await fakeTool.calls();
  assert.ok(calls.some(c => /^api --hostname github\.com --include .* user$/.test(c)), calls.join('\n'));
  assert.ok(!calls.some(c => /auth token|--show-token/.test(c)));
  await fakeTool.set({mode: 'no-include'});
  assert.equal((await github.client(gh).authState()).state, 'signed-in');
  await fakeTool.set({mode: 'fine-grained'});
  assert.equal((await github.client(gh).authState()).state, 'signed-in');
  await fakeTool.set({mode: 'signed-in', login: 'second-account', status: NEW_TWO});
  state = await github.client(gh).authState();
  assert.equal(state.login, 'second-account');
});

test('signed in without permission to change repositories: says which, and the refusal offers signing in again', async t => {
  await tool(t, {mode: 'signed-in', scopes: 'gist, read:org'});
  const state = await github.client(gh).authState();
  assert.equal(state.state, 'missing-scope'); assert.equal(state.authenticated, false); assert.equal(state.login, 'tour-author'); assert.equal(state.missing, 'repo');
  assert.match(state.technical, /Studio needs: repo/);
  const refusal = github.signInRefusal(state);
  assert.equal(refusal.publishCode, 'sign-in-permission'); assert.deepEqual(refusal.values, {account: 'tour-author', permission: 'repo'});
  await assert.rejects(github.signedIn(github.client(gh)), error => error.publishCode === 'sign-in-permission');
});

test('signed out, a token GitHub no longer accepts, and a token in the environment are "signed out", with the tool\'s words', async t => {
  const fakeTool = await tool(t, {mode: 'signed-out', status: NOBODY, statusCode: 1});
  let state = await github.signInState(gh, {env: {GH_TOKEN: TOKEN}});
  assert.equal(state.state, 'signed-out'); assert.equal(state.authenticated, false);
  assert.match(state.technical, /gh auth login/); assert.match(state.technical, /not logged into any GitHub hosts/);
  assert.match(state.technical, /not used by Studio: GH_TOKEN/); clean(state);
  assert.equal(github.signInRefusal(state).publishCode, 'sign-in-needed');
  for (const status of [BAD, OLD_BAD]) {
    await fakeTool.set({mode: 'bad-token', status, statusCode: 1});
    state = await github.client(gh).authState();
    assert.equal(state.state, 'signed-out'); assert.match(state.technical, /Bad credentials/); assert.match(state.technical, /invalid|no longer valid/);
  }
});

test('signed in to another server only: says which, not "signed out"', async t => {
  await tool(t, {mode: 'signed-out', status: ENTERPRISE});
  const state = await github.client(gh).authState();
  assert.equal(state.state, 'other-host'); assert.equal(state.host, 'ghe.example.com');
  const refusal = github.signInRefusal(state);
  assert.equal(refusal.publishCode, 'sign-in-other-host'); assert.deepEqual(refusal.values, {host: 'ghe.example.com'});
});

test('GitHub unreachable, too slow, the tool failing, and the tool missing are each their own answer, never "signed out"', async t => {
  const fakeTool = await tool(t, {mode: 'offline'});
  let state = await github.client(gh).authState();
  assert.equal(state.state, 'unreachable'); assert.match(state.technical, /no such host/);
  // The shapes seen live: offline prints only "error connecting to… / check your internet connection"; a refused proxy on Windows.
  for (const mode of ['offline-live', 'proxy-refused', 'certificate']) {
    await fakeTool.set({mode});
    state = await github.client(gh).authState();
    assert.equal(state.state, 'unreachable', mode + ': ' + state.technical);
    assert.equal(github.signInRefusal(state).publishCode, 'sign-in-unreachable');
  }
  await fakeTool.set({mode: 'slow'});
  state = await github.client(gh).authState({signal: AbortSignal.timeout(400)});
  assert.equal(state.state, 'unreachable');
  await fakeTool.set({mode: 'broken'});
  state = await github.client(gh).authState();
  assert.equal(state.state, 'check-failed'); assert.match(state.technical, /panic: runtime error/); clean(state);
  assert.equal(github.signInRefusal(state).publishCode, 'sign-in-check-failed');
  const missing = path.join(os.tmpdir(), 'no such folder', process.platform === 'win32' ? 'gh.exe' : 'gh');
  assert.equal(await github.findGh(missing), null);
  state = await github.signInState({executable: missing, version: ''});
  assert.equal(state.state, 'tool-missing'); assert.equal(state.available, false);
  assert.equal((await github.signInState(null)).state, 'tool-missing');
  assert.equal(github.signInRefusal({available: false}).publishCode, 'no-github-support');
});

test('a sign-in that completes flips the state; one that completes but cannot be used says why, without the code', async t => {
  const fakeTool = await tool(t, {mode: 'signed-out', status: NOBODY});
  assert.equal((await github.client(gh).authState()).state, 'signed-out');
  const devices = [];
  let result = await github.login(gh, {onDevice: value => devices.push(value)}).promise;
  assert.deepEqual(devices, [{code: 'ABCD-EFGH', url: 'https://github.com/login/device'}]);
  assert.equal(result.authenticated, true); assert.equal(result.login, 'tour-author');
  assert.equal((await github.client(gh).authState()).state, 'signed-in', 'the next check sees the sign-in');
  // The sign-in finished, yet GitHub still refuses what it saved: Studio says so, with what the tool said.
  await fakeTool.set({mode: 'signed-out', afterLogin: {mode: 'bad-token', status: BAD}});
  result = await github.login(gh, {}).promise;
  assert.equal(result.authenticated, false); assert.equal(result.signInFinished, true); assert.equal(result.state, 'signed-out');
  assert.match(result.technical, /Sign-in said:/); assert.match(result.technical, /Logged in as tour-author/);
  assert.doesNotMatch(result.technical, /ABCD-EFGH/); clean(result);
});

test('the publish status, connect and publish setup report the sign-in state they found, never a sign-in for another reason', async t => {
  const fakeTool = await tool(t, {mode: 'offline'});
  const method = githubMethod({git: {executable: 'git'}, client: github.client(gh), network: async () => ({output: ''})});
  let status = await method.status({place: {repository: 'tour-author/demo'}});
  assert.equal(status.signedIn, false); assert.equal(status.problem.code, 'sign-in-unreachable'); assert.match(status.problem.technical, /no such host/);
  // Issue #48: Connect while GitHub can't be reached, in the shapes seen live (offline; a proxy refusing the bundled tool on
  // Windows): "can't reach GitHub", never a sign-in Studio did not expect.
  for (const mode of ['offline-live', 'proxy-refused']) {
    await fakeTool.set({mode});
    await assert.rejects(method.inspectAttach({address: 'tour-author/demo'}), error => error.publishCode === 'sign-in-unreachable' || (console.error(mode, error.publishCode, error.message), false));
    status = await method.status({place: {repository: 'tour-author/demo'}});
    assert.equal(status.problem.code, 'sign-in-unreachable', mode);
  }
  await fakeTool.set({mode: 'signed-out', status: NOBODY});
  status = await method.status({place: {repository: 'tour-author/demo'}});
  assert.deepEqual(status, {signedIn: false});
  await assert.rejects(method.inspectAttach({address: 'tour-author/demo'}), error => error.publishCode === 'sign-in-needed');
  await assert.rejects(method.checkSetup({setup: {name: 'demo'}}), error => error.publishCode === 'sign-in-needed');
  await fakeTool.set({mode: 'signed-in', scopes: 'read:org'});
  await assert.rejects(method.inspectAttach({address: 'tour-author/demo'}), error => error.publishCode === 'sign-in-permission' && error.values.permission === 'repo');
  await assert.rejects(method.setWebPage(true, {place: {repository: 'tour-author/demo'}}), error => error.publishCode === 'sign-in-permission');
  await assert.rejects(githubMethod({git: {executable: 'git'}}).inspectAttach({address: 'tour-author/demo'}), error => error.publishCode === 'no-github-support');
});

test('the online status asks GitHub whether it serves the web page now (issue #48)', async () => {
  const client = {authState: async () => ({authenticated: true, login: 'tour-author'}), repository: async () => ({name: 'tour-author/demo', private: false}),
    api: async () => ({commit: {sha: 'a'.repeat(40), commit: {committer: {date: '2026-12-04T00:00:00Z'}}}}), pages: async () => ({html_url: 'https://tour-author.github.io/demo/', source: {branch: 'main', path: '/'}})};
  const method = githubMethod({git: {executable: 'git'}, client, network: async () => ({output: ''})});
  const place = {repository: 'tour-author/demo', branch: 'main', siteId: 'site-0001', last: {commit: 'a'.repeat(40)}};
  assert.deepEqual((await method.status({place})).webPage, {on: true, address: 'https://tour-author.github.io/demo/'});
  assert.deepEqual((await githubMethod({git: {executable: 'git'}, client: {...client, pages: async () => null}}).status({place})).webPage, {on: false, address: ''});
});

test('the online status: GitHub\'s newest version, or that it is missing where Studio sent it; never "the same" without one (issue #48)', async () => {
  const notFound = () => Object.assign(Error('HTTP 404: Branch not found'), {status: 404});
  const base = {authState: async () => ({authenticated: true, login: 'tour-author'}), repository: async () => ({name: 'tour-author/demo', private: false}), pages: async () => null};
  const place = {repository: 'tour-author/demo', branch: 'main', siteId: 'site-0001', last: {commit: 'a'.repeat(40)}};
  let status = await githubMethod({git: {executable: 'git'}, client: {...base, api: async () => ({commit: {sha: 'a'.repeat(40)}})}}).status({place});
  assert.equal(status.commit, 'a'.repeat(40)); assert.equal(status.missing, undefined);
  status = await githubMethod({git: {executable: 'git'}, client: {...base, api: async () => { throw notFound(); }}}).status({place});
  assert.equal(status.commit, undefined); assert.equal(status.missing, true); assert.equal(status.signedIn, true);
  // Any other failure is not an answer: the check fails (publish-status says "could not check").
  await assert.rejects(githubMethod({git: {executable: 'git'}, client: {...base, api: async () => { throw Object.assign(Error('HTTP 502'), {status: 502}); }}}).status({place}));
});

test('turning the web page off reaches GitHub even when Studio\'s record says it is off (switched on outside Studio, issue #48)', async () => {
  const calls = [];
  const client = {authState: async () => ({authenticated: true, login: 'tour-author'}), pages: async () => ({html_url: 'https://tour-author.github.io/demo/', source: {branch: 'main', path: '/'}}), disablePages: async name => { calls.push(name); return {enabled: false}; }};
  const result = await githubMethod({git: {executable: 'git'}, client}).setWebPage(false, {place: {repository: 'tour-author/demo', branch: 'main', webPage: false}});
  assert.equal(result.webPage, 'off'); assert.deepEqual(calls, ['tour-author/demo']);
});
