// Walks the publish panel (src/publish-panel.tsx) on the stand-in bridge: every README 5.6 state for each destination, every problem
// code, and the main flows. Pictures go to test-output/publish-panel-<time>/ (or $SPARK_PANEL_PICTURES).
//   node scripts/publish-panel-check.mjs        (Chromium; set SPARK_TEST_BROWSER_CHANNEL=chrome|msedge, as the other checks, or SPARK_BROWSER_CHANNEL, to use an installed browser)
//   SPARK_PANEL_ONLY=cloudflare runs only the Cloudflare part; its pictures (1280 x 800) go to evidence-cf-ui/ (or $SPARK_CF_EVIDENCE).
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';

const out = path.resolve(process.env.SPARK_PANEL_PICTURES || path.join('test-output', 'publish-panel-' + Date.now()));
await fs.mkdir(out, {recursive: true});
const server = await createServer({server: {port: 0, host: '127.0.0.1'}, logLevel: 'error'});
await server.listen();
const base = 'http://127.0.0.1:' + server.config.server.port;
const channel = process.env.SPARK_TEST_BROWSER_CHANNEL || process.env.SPARK_BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined);
const onlyCloudflare = process.env.SPARK_PANEL_ONLY === 'cloudflare';
const browser = await chromium.launch({channel, args: ['--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist']});
const errors = [];
const evidence = path.resolve(process.env.SPARK_CF_EVIDENCE || 'evidence-cf-ui');
let cloudflareCount = 0;
const date = '2026-12-03T14:10:00Z';
const links = {
  local: [{kind: 'folder', address: 'C:/Tour preview/Harbour tour to share', button: 'open-folder'}],
  github: [{kind: 'repository', address: 'https://github.com/tour-author/harbour-tour.git', button: 'copy-address'}],
  cloudflare: [{kind: 'web', address: 'https://harbour-tour.example', button: 'copy-link'}],
};
const published = id => ({links: links[id], last: {id: 'v1', publishedAt: date}});
const versions = id => [1, 2, 3].map(index => ({id: 'v' + index, publishedAt: '2026-12-0' + (4 - index) + 'T14:10:00Z', source: {kind: 'unsaved-edits'}, newest: index === 1}));

async function open(options, viewport = {width: 1200, height: 900}) {
  const page = await browser.newPage({viewport});
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error' && !/favicon|404/.test(message.text() + message.location().url)) errors.push(message.text()); });
  await page.goto(base + '/scripts/publish-panel-harness.html?options=' + encodeURIComponent(JSON.stringify(options)));
  await page.waitForSelector('.publish-panel h2');
  return page;
}
const dialog = page => page.locator('.publish-panel');
const shot = async (page, name) => { await dialog(page).screenshot({path: path.join(out, name + '.png')}); };
async function inspect(page, name) {
  const info = await page.evaluate(() => {
    const root = document.querySelector('.publish-panel'), box = root.getBoundingClientRect();
    return {primaries: [...root.querySelectorAll('button.primary')].filter(b => b.checkVisibility()).length, width: box.width, headline: root.querySelector('h2')?.textContent ?? '',
      focused: document.activeElement?.tagName, status: !!root.querySelector('[role=status]'), text: root.innerText};
  });
  assert.ok(info.primaries <= 1, name + ': at most one primary button, got ' + info.primaries);
  assert.ok(info.headline.trim(), name + ': has a headline');
  assert.ok(info.width <= 600.5, name + ': width stays within 600px');
  assert.doesNotMatch(info.text, /\{\w+\}/, name + ': no unfilled placeholder');
  await shot(page, name);
  return info;
}
const summary = {};
if (!onlyCloudflare) {
const states = ['never', 'in-sync', 'changes', 'earlier-published', 'folder-missing', 'not-set-up-here', 'updated-elsewhere', 'sign-in-needed'];
const names = {local: 'local', github: 'github', cloudflare: 'cloudflare'};
for (const id of Object.keys(names)) {
  for (const state of states) {
    const status = state === 'never' ? {} : {...published(id), state};
    const page = await open({current: id, cloudflareAvailable: true, statuses: {[id]: status}, versions: {[id]: versions(id)}, folderCheck: {state: 'empty', tracked: 'plain'}});
    const info = await inspect(page, id + '-' + state);
    summary[id + '/' + state] = info.headline;
    await page.close();
  }
}
let codes, holders;
{
  const page = await open({current: 'github', statuses: {github: {...published('github'), state: 'in-sync'}}});
  codes = await page.evaluate(() => window.harness.problemCodes);
  holders = await page.evaluate(() => window.harness.placeholders);
  await page.close();
}
assert.ok(codes.length >= 20, 'problem codes read from the wording tables');
for (const id of Object.keys(names)) {
  for (const code of codes) {
    const problem = {code, values: Object.fromEntries(holders.map(name => [name, /^(count|total|sent)$/.test(name) ? 3 : name === 'date' ? date : name + ' sample'])), technical: 'detail'};
    const page = await open({current: id, cloudflareAvailable: true, statuses: {[id]: {...published(id), state: 'problem', problem}}});
    const info = await inspect(page, id + '-problem-' + code);
    summary[id + '/problem/' + code] = info.headline;
    await page.close();
  }
}

// Chooser: three tiles; Cloudflare is "Coming later" and cannot be chosen, then can be with the stand-in presenting it available.
{
  const page = await open({current: null});
  const tiles = page.locator('.publish-tile');
  assert.equal(await tiles.count(), 3);
  assert.ok(await tiles.nth(2).isDisabled(), 'unavailable destination cannot be chosen');
  assert.match(await tiles.nth(2).innerText(), /Coming later/);
  await shot(page, 'chooser');
  await page.close();
  const other = await open({current: null, cloudflareAvailable: true});
  assert.ok(await other.locator('.publish-tile').nth(2).isEnabled());
  await other.locator('.publish-tile').nth(2).click();
  await other.waitForSelector('.publish-folded');
  await shot(other, 'chooser-cloudflare-chosen');
  await other.close();
}
// Issue #45: what a "Find it" refusal is, said as it is. A tour published by an earlier Studio is said so, without Sign in;
// another kind of refusal is not a sign-in either; signed out offers Sign in, and after signing in Studio finds the tour by itself.
{
  const findWith = async (attachErrors, name) => {
    const page = await open({current: null, attachErrors});
    await page.getByRole('button', {name: 'Already published from another computer? Connect this project to it.'}).click();
    await dialog(page).locator('.publish-card input').fill('https://github.com/tour-author/harbour-tour');
    await dialog(page).getByRole('button', {name: 'Find it', exact: true}).click();
    await page.waitForSelector('.publish-card [role=alert]');
    await inspect(page, name);
    return page;
  };
  const earlier = await findWith([{code: 'published-by-earlier', message: 'tour-author/harbour-tour was published by an earlier version of Studio, and this version can\'t connect to it. Open the tour\'s project, publish it again from there, then connect to it here.', technical: 'config/site-publication.json has no publishing ID.'}], 'connect-published-by-earlier');
  assert.match(await dialog(earlier).innerText(), /earlier version of Studio/);
  assert.equal(await dialog(earlier).getByRole('button', {name: 'Sign in to GitHub', exact: true}).count(), 0, 'an older tour is not a sign-in problem');
  assert.equal(await earlier.locator('.publish-card summary', {hasText: 'Technical details'}).count(), 1);
  await earlier.close();
  const other = await findWith([{code: 'not-a-tour', message: 'tour-author/harbour-tour has something else in it, not a tour published from Studio.'}], 'connect-not-a-tour');
  assert.match(await dialog(other).innerText(), /has something else in it/);
  assert.equal(await dialog(other).getByRole('button', {name: 'Sign in to GitHub', exact: true}).count(), 0, 'something else at the address is not a sign-in problem');
  await other.close();
  const nothing = await findWith([{code: 'nothing-published', message: 'Nothing is published at tour-author/harbour-tour yet. Publish the tour there from its project first.'}], 'connect-nothing-published');
  assert.match(await dialog(nothing).innerText(), /Nothing is published at/, 'an empty place has its own sentence');
  assert.equal(await dialog(nothing).getByRole('button', {name: 'Sign in to GitHub', exact: true}).count(), 0);
  await nothing.close();
  // Issue #48: GitHub could not be reached during Connect: no Sign in, Find it again is the way on.
  const offline = await findWith([{code: 'sign-in-unreachable', message: "Studio can't reach GitHub. Studio could not check the GitHub sign-in. Check your internet connection, then check again. Nothing has changed.", technical: 'error connecting to api.github.com'}], 'connect-unreachable');
  assert.equal(await dialog(offline).getByRole('button', {name: 'Sign in to GitHub', exact: true}).count(), 0, 'offline is not a sign-in problem');
  assert.match(await dialog(offline).innerText(), /can't reach GitHub/);
  // Try again finds it once GitHub answers.
  await dialog(offline).getByRole('button', {name: 'Try again', exact: true}).click();
  await offline.waitForSelector('.publish-card [role=status]');
  await offline.close();
  // The live shape on Windows: the bundled tool's connection refused by a proxy, reported as unreachable ("no-answer").
  const proxy = await findWith([{code: 'no-answer', message: 'GitHub did not answer. Check your internet connection, then try again. GitHub has not changed.', technical: 'proxyconnect tcp: dial tcp 127.0.0.1:9:connectex: No connection could be made because the target machine actively refused it.'}], 'connect-proxy-refused');
  assert.equal(await dialog(proxy).getByRole('button', {name: 'Sign in to GitHub', exact: true}).count(), 0);
  assert.doesNotMatch(await dialog(proxy).innerText(), /did not expect|sign-in/i);
  await dialog(proxy).getByRole('button', {name: 'Try again', exact: true}).waitFor();
  await proxy.close();
  const out = await findWith([{code: 'sign-in-needed', message: 'Sign in to GitHub to publish. Studio is not signed in to GitHub on this computer.'}], 'connect-sign-in-needed');
  await dialog(out).getByRole('button', {name: 'Sign in to GitHub', exact: true}).click();
  await out.waitForSelector('.publish-card [role=status]');
  assert.match(await dialog(out).innerText(), /Found "Harbour tour"/, 'after signing in, Studio finds the tour again by itself');
  assert.equal(await out.evaluate(() => window.harness.signedIn), 1);
  assert.equal(await out.evaluate(() => window.harness.calls.filter(c => c.call === 'attachPublished').length), 2);
  await shot(out, 'connect-found-after-sign-in');
  await out.close();
}
// Issue #47: what Connect offers depends on the open project. This tour: Connect. An empty project: Download and open.
// Another tour: both are named, the main action opens the downloaded tour, and connecting this project is a separate choice.
{
  const found = relation => ({title: 'Harbour tour', publishedAt: date, versions: 3, sameTour: false, hasProjectIdentity: false, private: true, webPage: {state: 'off'}, bytes: 4e8, relation, projectTitle: 'Garden'});
  const cases = [['same', 'Connect', 'It matches this project.'], ['empty', 'Download and open', 'This project is empty.'], ['different', 'Open the downloaded tour', 'This project ("Garden") is a different tour from "Harbour tour".']];
  for (const [relation, primary, line] of cases) {
    const page = await open({current: null, foundTour: found(relation)});
    await page.getByRole('button', {name: 'Already published from another computer? Connect this project to it.'}).click();
    await dialog(page).locator('.publish-card input').fill('https://github.com/tour-author/harbour-tour');
    await dialog(page).getByRole('button', {name: 'Find it', exact: true}).click();
    await page.waitForSelector('.publish-card [role=status]');
    const info = await inspect(page, 'connect-found-' + relation);
    assert.ok(info.text.includes(line), relation + ': ' + info.text);
    assert.equal(await dialog(page).locator('.publish-card button.primary').innerText(), primary, relation + ': the main action');
    const anyway = dialog(page).getByRole('button', {name: 'Connect this project anyway', exact: true});
    assert.equal(await anyway.count(), relation === 'different' ? 1 : 0, relation + ': connecting another tour is only an explicit, separate choice');
    await dialog(page).locator('.publish-card button.primary').click();
    await page.waitForFunction(() => !document.querySelector('.publish-card'));
    const choice = await page.evaluate(() => window.harness.calls.filter(c => c.call.startsWith('attachPublished:')).map(c => c.call));
    assert.deepEqual(choice, ['attachPublished:' + {same: 'connect', empty: 'open-here', different: 'open-new'}[relation]]);
    await page.close();
  }
}
// Issue #48: GitHub's newest version was changed outside Studio: said so, with the files named, and publishing asks first.
{
  const page = await open({current: 'github', statuses: {github: {...published('github'), state: 'updated-elsewhere', remoteHead: 'f'.repeat(40), outside: {files: ['notes.txt', 'config/tour.json', 'a.txt', 'b.txt'], count: 4}}}});
  const info = await inspect(page, 'github-changed-outside-studio');
  assert.match(info.headline, /changed outside Studio/);
  assert.ok(info.text.includes('"notes.txt", "config/tour.json", "a.txt" and 1 more changed on GitHub'), info.text);
  await dialog(page).getByRole('button', {name: 'Publish my version…', exact: true}).click();
  await page.waitForSelector('.publish-confirm');
  await page.close();
}
// Issue #48: "up to date" only once the place's own version was read and matched. From the record alone: when it was last
// sent, with a turning ring, and the panel asks at once; could not check: said so, with Try again; then the place's answer.
for (const [id, name] of [['github', 'GitHub'], ['cloudflare', 'Cloudflare']]) {
  const upToDate = /up to date|the same tour you have here/i;
  const checking = await open({current: id, cloudflareAvailable: true, statuses: {[id]: {...published(id), state: 'in-sync', check: 'checking'}}});
  let info = await inspect(checking, id + '-checking');
  assert.match(info.headline, /^Last sent /); assert.ok(info.text.includes('Checking what ' + name + ' has now.'), info.text); assert.doesNotMatch(info.text, upToDate);
  assert.ok(await dialog(checking).locator('.publish-loading .loading-ring').count() >= 1, 'a turning ring while it checks');
  await checking.close();
  const failed = await open({current: id, cloudflareAvailable: true, statuses: {[id]: {...published(id), state: 'in-sync', check: 'failed'}}});
  info = await inspect(failed, id + '-could-not-check');
  assert.match(info.headline, /^Last sent /); assert.ok(info.text.includes('Studio could not check ' + name + ' just now.'), info.text); assert.doesNotMatch(info.text, upToDate);
  await dialog(failed).getByRole('button', {name: 'Try again', exact: true}).waitFor();
  await failed.close();
  // Opened from the record, then the place's own answer: up to date, or updated somewhere else.
  const verified = await open({current: id, cloudflareAvailable: true, statuses: {[id]: {...published(id), state: 'in-sync', check: 'checking'}}, afterCheck: {state: 'in-sync'}});
  await verified.waitForSelector('.publish-done');
  assert.match(await dialog(verified).innerText(), upToDate);
  await verified.close();
  const elsewhere = await open({current: id, cloudflareAvailable: true, statuses: {[id]: {...published(id), state: 'in-sync', check: 'checking'}}, afterCheck: {state: 'updated-elsewhere', remoteHead: 'f'.repeat(40), updatedAt: date}});
  await elsewhere.waitForFunction(() => /somewhere else|changed outside|updated/i.test(document.querySelector('.publish-panel h2')?.textContent ?? ''));
  await inspect(elsewhere, id + '-checked-updated-elsewhere');
  await elsewhere.close();
  // An earlier version put back, from the record: neutral words with the ring, never "An earlier version is …" (W10).
  const earlier = await open({current: id, cloudflareAvailable: true, statuses: {[id]: {...published(id), state: 'earlier-published', check: 'checking'}}});
  info = await inspect(earlier, id + '-earlier-checking');
  assert.match(info.headline, /^Earlier version put back /); assert.doesNotMatch(info.text, /An earlier version is/);
  assert.ok(await dialog(earlier).locator('.publish-loading .loading-ring').count() >= 1, 'a turning ring while it checks');
  await earlier.close();
  // Read, with nothing to compare (W11): its own sentence and Publish my project, never "could not check".
  for (const [reason, words] of [['no-record', 'Studio has no note of which version'], ['no-live', name + ' has no version of this tour online.']]) {
    const page = await open({current: id, cloudflareAvailable: true, statuses: {[id]: {...published(id), state: 'in-sync', check: reason}}});
    info = await inspect(page, id + '-' + reason);
    assert.ok(info.text.includes(words), info.text); assert.doesNotMatch(info.text, /could not check|up to date/i);
    await dialog(page).getByRole('button', {name: 'Publish my project', exact: true}).waitFor();
    await page.close();
  }
}
// Issue #45: signing in moves the panel on without reopening it: from "Sign in to GitHub to publish", and from the setup's Sign in.
{
  const page = await open({current: 'github', statuses: {github: {...published('github'), state: 'sign-in-needed'}}, afterSignIn: {state: 'in-sync'}});
  await dialog(page).getByRole('button', {name: 'Sign in to GitHub', exact: true}).click();
  await page.waitForSelector('.publish-done');
  await inspect(page, 'github-signed-in-moves-on');
  await page.close();
  const setup = await open({current: 'github', statuses: {github: {account: ''}}, afterSignIn: {account: 'tour-author'}});
  await dialog(setup).getByRole('button', {name: 'Sign in to GitHub', exact: true}).click();
  await setup.waitForFunction(() => document.querySelector('.publish-panel')?.textContent?.includes('tour-author'));
  await inspect(setup, 'github-setup-after-sign-in');
  await setup.close();
}
// Local folder: plain folder shows nothing about Git; tracked shows its line and versions; publish flows to up to date.
{
  const page = await open({current: 'local', folderCheck: {state: 'empty', tracked: 'plain'}});
  await page.waitForTimeout(300);
  assert.doesNotMatch(await dialog(page).innerText(), /Git|version/i, 'plain folder says nothing about Git or versions');
  assert.equal(await page.locator('.publish-check').count(), 0, 'no hosted-files tick without hosted files');
  await page.locator('button.primary').click();
  await page.waitForSelector('.publish-done');
  assert.equal(await page.locator('summary', {hasText: 'Earlier versions'}).count(), 0);
  await shot(page, 'local-published-plain');
  await page.close();
  const tracked = await open({current: 'local', folderCheck: {state: 'empty', tracked: 'tracked'}});
  await tracked.waitForTimeout(300);
  assert.match(await dialog(tracked).innerText(), /Git/);
  await tracked.locator('button.primary').click();
  await tracked.waitForSelector('.publish-done');
  assert.equal(await tracked.locator('summary', {hasText: 'Earlier versions'}).count(), 1);
  await shot(tracked, 'local-published-tracked');
  await tracked.close();
  const hosted = await open({current: 'local', statuses: {local: {size: {bytes: 4e8, hostedFiles: 3, hostedBytes: 2e8}}}});
  await hosted.waitForSelector('.publish-check');
  await shot(hosted, 'local-hosted-tick');
  await hosted.close();
}
// Local folder in the editor (issue #35): after a publish the panel offers "Use a different folder…" (L22) and one Open folder, not a second
// "Open website folder" that opens the same place; choosing another folder sets it up and publishes there.
{
  const picked = 'D:/Other place/Harbour tour';
  for (const state of ['in-sync', 'changes']) {
    const page = await open({editor: true, picked, current: 'local', statuses: {local: {...published('local'), state}}});
    await page.waitForTimeout(300);
    const pane = dialog(page);
    assert.equal(await pane.getByRole('button', {name: 'Open website folder', exact: true}).count(), 0, state + ': no second button for the same folder');
    assert.equal(await pane.getByRole('button', {name: 'Open folder', exact: true}).filter({visible: true}).count(), 1, state + ': one Open folder');
    await pane.locator('summary', {hasText: 'Details'}).click();
    const other = pane.getByRole('button', {name: 'Use a different folder…', exact: true});
    assert.equal(await other.count(), 1, state + ': Use a different folder… is offered');
    await shot(page, 'editor-local-' + state + '-details');
    await other.click();
    await page.waitForFunction(value => document.querySelector('.publish-folder-row input')?.value === value, picked);
    await pane.locator('button.primary').click();
    await page.waitForSelector('.publish-done');
    assert.match(await pane.innerText(), /D:\/Other place\/Harbour tour/, state + ': published to the new folder');
    await shot(page, 'editor-local-' + state + '-other-folder');
    await page.close();
  }
}
// Issue #46, the owner's screen: "That folder has other files in it…" over an empty Folder field. A refusal from finding a
// folder names the folder it is about and goes with the view it was given in; a folder on this computer that is empty, or
// holds this tour's unfinished publish, is taken into the Folder field instead.
{
  const other = 'That folder has other files in it. Choose an empty folder, or the folder this tour was published to before.';
  const folder = 'D:/Tours/Harbour tour (3.4 GB)';
  const page = await open({editor: true, current: 'github', statuses: {github: {...published('github'), state: 'folder-missing', account: 'tour-author', folder: 'C:/Tour preview/Harbour tour website'}},
    findFolder: {ok: false, reason: 'unreadable', message: other, why: 'other-files', folder}});
  const pane = dialog(page);
  await pane.getByRole('button', {name: /Find it/}).click();
  await page.waitForSelector('.publish-recovery');
  assert.equal(await pane.locator('[role=alert]').innerText(), other);
  assert.equal(await pane.locator('.publish-recovery-folder').innerText(), folder, 'the refusal names its folder');
  assert.match(await pane.innerText(), /It was at C:\/Tour preview\/Harbour tour website\./);
  await inspect(page, 'find-refused-names-folder');
  await pane.locator('.publish-folded button').click();
  await pane.locator('.publish-tile').nth(0).click();
  await page.waitForSelector('.publish-folder-row input');
  assert.equal(await pane.locator('[role=alert]').count(), 0, 'the refusal does not follow onto the folder setup');
  await inspect(page, 'find-refused-then-local-setup');
  await page.close();
  // The owner's second report: the refusal from finding a folder stayed over "The folder is up to date" after he chose a
  // new empty folder and published there. It belongs to the attempt it describes and goes when another folder is chosen.
  {
    const fresh = 'E:/New empty folder';
    const local = await open({editor: true, picked: fresh, current: 'local', statuses: {local: {...published('local'), state: 'folder-missing', folder: 'C:/Tour preview/Harbour tour to share'}},
      findFolder: {ok: false, reason: 'unreadable', message: other, why: 'other-files', folder}});
    const view = dialog(local);
    await view.getByRole('button', {name: /Find it/}).click();
    await local.waitForSelector('.publish-recovery');
    await view.getByRole('button', {name: 'Use a different folder…', exact: true}).click();
    await local.waitForFunction(value => document.querySelector('.publish-folder-row input')?.value === value, fresh);
    await local.waitForFunction(() => !document.querySelector('.publish-recovery'), undefined, {timeout: 3000}).catch(() => assert.fail('choosing another folder replaces the refusal'));
    await local.waitForFunction(() => document.querySelector('.publish-panel button.primary')?.disabled === false);
    await view.locator('button.primary').click();
    await local.waitForSelector('.publish-done');
    assert.equal(await view.locator('[role=alert]').count(), 0, 'no refusal over a successful publish');
    assert.match(await view.innerText(), /E:\/New empty folder/);
    await inspect(local, 'find-refused-then-published-elsewhere');
    await local.close();
  }
  for (const [why, found] of [['empty', 'D:/Tours/Empty'], ['unfinished-this-tour', folder]]) {
    const local = await open({editor: true, current: 'local', statuses: {local: {...published('local'), state: 'folder-missing', folder: 'C:/Tour preview/Harbour tour to share'}},
      findFolder: {ok: false, reason: 'unreadable', message: 'x', why, folder: found}, folderCheck: {state: why === 'empty' ? 'empty' : 'this-tour', tracked: 'plain'}});
    const view = dialog(local);
    assert.match(await view.innerText(), /It was at C:\/Tour preview\/Harbour tour to share\./, 'the missing folder is named');
    await view.getByRole('button', {name: /Find it/}).click();
    await local.waitForFunction(value => document.querySelector('.publish-folder-row input')?.value === value, found);
    assert.equal(await view.locator('[role=alert]').count(), 0, why + ': taken as the folder to publish to, not refused');
    await local.waitForFunction(() => document.querySelector('.publish-panel button.primary')?.disabled === false);
    await inspect(local, 'find-local-' + why);
    await local.close();
  }
}
// The editor's panel shows what its bridge supports: earlier versions and Put back for local and GitHub, Publish changes,
// Open folder and Move… in Details, Sign out that signs out; Stop publishing only where it has a backend (Cloudflare).
{
  for (const id of ['local', 'github']) {
    const page = await open({editor: true, current: id, statuses: {[id]: {...published(id), state: 'changes', account: 'tour-author', folder: 'C:/Tour preview/site', ...(id === 'local' ? {tracked: 'tracked'} : {})}}, versions: {[id]: versions(id)}});
    await page.waitForTimeout(300);
    const pane = dialog(page);
    assert.equal(await pane.getByRole('button', {name: 'Publish changes', exact: true}).count(), 1, id + ': Publish changes');
    assert.equal(await pane.getByText('Open existing publishing tools').count(), 0, id + ': no link to the removed tools');
    await pane.locator('summary', {hasText: 'Earlier versions'}).click();
    assert.equal(await pane.locator('.publish-versions button', {hasText: 'Put back'}).count(), 2, id + ': Put back for the earlier versions');
    await pane.locator('summary', {hasText: /^Details$/}).click();
    assert.equal(await pane.getByRole('button', {name: 'Stop publishing', exact: true}).count(), 0, id + ': no Stop publishing without a backend');
    if (id === 'github') {
      assert.equal(await pane.getByRole('button', {name: 'Move…', exact: true}).count(), 1, 'github: Move… in Details');
      await pane.getByRole('button', {name: 'Sign out', exact: true}).click();
      const harness = await page.evaluate(() => ({signedOut: window.harness.signedOut, signedIn: window.harness.signedIn}));
      assert.deepEqual(harness, {signedOut: 1, signedIn: 0}, 'Sign out signs out');
    }
    const cloudflareCalls = (await page.evaluate(() => window.harness.calls.map(c => c.call))).filter(c => /Cloudflare|Licence|PublishedAgain/.test(c));
    assert.deepEqual(cloudflareCalls, [], id + ': nothing of Cloudflare runs unless its tile is chosen');
    await shot(page, 'editor-' + id + '-ungated');
    await pane.locator('.publish-versions button', {hasText: 'Put back'}).first().click();
    await page.waitForSelector('.publish-confirm');
    await page.close();
  }
}
// GitHub: private first, web page ticked selects public unless the author chose; finished state shows the address and Copy address.
{
  const page = await open({current: 'github'});
  await page.waitForTimeout(500);
  await shot(page, 'github-setup');
  assert.ok(await page.locator('input[name=who]').nth(1).isChecked(), 'starts private');
  const web = page.locator('.publish-check input');
  assert.ok(!(await web.isChecked()), 'web page starts off');
  await web.check();
  assert.ok(await page.locator('input[name=who]').nth(0).isChecked(), 'web page selects public when untouched');
  await web.uncheck();
  await page.locator('input[name=who]').nth(1).check();
  await web.check();
  assert.ok(await page.locator('input[name=who]').nth(1).isChecked(), 'a made choice is never changed');
  assert.match(await dialog(page).innerText(), /./);
  await shot(page, 'github-setup-private-with-web-note');
  await web.uncheck();
  await page.locator('button.primary').click();
  await page.waitForSelector('.publish-done');
  const text = await dialog(page).innerText();
  assert.doesNotMatch(text, /github\.io/, 'no web address with the web page off');
  await page.locator('.publish-copy-button').click();
  assert.deepEqual(await page.evaluate(() => window.harness.copied), ['https://github.com/tour-author/harbour-tour.git']);
  await page.waitForSelector('.publish-copy-button .icon-check_circle, .publish-copy-button [data-icon=check_circle], .publish-copy-button svg');
  await shot(page, 'github-synced');
  await page.close();
  const onWeb = await open({current: 'github'});
  await onWeb.waitForTimeout(500);
  await onWeb.locator('.publish-check input').check();
  await onWeb.locator('button.primary').click();
  await onWeb.waitForSelector('.publish-done');
  assert.equal(await onWeb.locator('.publish-link-row').count(), 2, 'a second row for the web page');
  await shot(onWeb, 'github-synced-web');
  await onWeb.close();
}
// Confirmations and details.
{
  const page = await open({current: 'github', statuses: {github: {...published('github'), state: 'in-sync', private: true, webPage: {state: 'off'}}}, versions: {github: versions('github')}});
  await page.locator('summary', {hasText: 'Earlier versions'}).click();
  await page.locator('.publish-versions button').first().click();
  await page.waitForSelector('.publish-confirm');
  await shot(page, 'github-confirm-put-back');
  await page.locator('.publish-confirm button:not(.primary)').click();
  await page.locator('summary', {hasText: /^Details$/}).click();
  await shot(page, 'github-details');
  await page.close();
}
// Issue #48, item 1: after Put back on GitHub the panel says an earlier version is on GitHub, with Publish my project (as Cloudflare).
{
  const page = await open({current: 'github', statuses: {github: {...published('github'), state: 'in-sync'}}, versions: {github: versions('github')}});
  await page.locator('summary', {hasText: 'Earlier versions'}).click();
  await page.locator('.publish-versions button', {hasText: 'Put back'}).first().click();
  await page.locator('.publish-confirm button.primary').click();
  await page.waitForFunction(() => /earlier version/i.test(document.querySelector('.publish-panel h2')?.textContent ?? ''));
  const info = await inspect(page, 'github-after-put-back');
  assert.match(info.headline, /An earlier version is on GitHub/);
  await dialog(page).getByRole('button', {name: 'Publish my project', exact: true}).waitFor();
  assert.doesNotMatch(info.text, /up to date|You have changes/);
  await page.close();
}
// Keyboard: Escape closes when idle; small window scrolls inside itself and the last line is reachable.
{
  const page = await open({current: 'github', statuses: {github: {...published('github'), state: 'in-sync'}}, versions: {github: versions('github')}}, {width: 1050, height: 700});
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => window.harness.closed), 1);
  await page.locator('summary', {hasText: /^Details$/}).click();
  const fits = await page.evaluate(() => { const scroll = document.querySelector('.publish-scroll'), box = document.querySelector('.publish-panel').getBoundingClientRect(); scroll.scrollTop = scroll.scrollHeight;
    const last = [...scroll.querySelectorAll('*')].pop().getBoundingClientRect(); return {inside: box.bottom <= innerHeight + 1, reachable: last.bottom <= scroll.getBoundingClientRect().bottom + 1}; });
  assert.ok(fits.inside && fits.reachable, 'panel scrolls inside itself at 1050 x 700');
  await shot(page, 'github-small-window');
  await page.close();
}
// Scene files hosted somewhere else (README 5.16, D14 to D17): the panel says before publishing how many scenes load from where
// they are hosted and are not sent, and how many are still sent because their files were not found there.
{
  const fromAddress = '2 of 3 scenes load from where you host them and are not sent with the tour.';
  const stillSent = '1 of 3 scenes is set to load from where you host it, but is still sent with the tour, because Studio has not found its files there. Check it in Scene files.';
  const sceneFiles = {total: 3, fromAddress: 2, notFound: 1, hostedFiles: 2};
  for (const [id, state] of [['local', 'never'], ['github', 'never'], ['local', 'changes'], ['github', 'changes'], ['cloudflare', 'changes']]) {
    const status = state === 'never' ? {sceneFiles, ...(id === 'local' ? {size: {bytes: 4e8, hostedFiles: 2, hostedBytes: 0}} : {})} : {...published(id), state, sceneFiles};
    const page = await open({current: id, cloudflareAvailable: true, statuses: {[id]: status}, folderCheck: {state: 'empty', tracked: 'plain'}, githubName: {state: 'free'}});
    await page.waitForTimeout(300);
    const info = await inspect(page, 'scene-files-' + id + '-' + state);
    assert.ok(info.text.includes(fromAddress), id + '/' + state + ': D16 ' + info.text);
    assert.ok(info.text.includes(stillSent), id + '/' + state + ': D17');
    summary['scene-files/' + id + '/' + state] = info.headline;
    if (id === 'local' && state === 'never') {
      // Also download (L6) gives the folder every file, so nothing is left out and D16 is not said.
      await page.locator('.publish-check input').check();
      const ticked = await dialog(page).innerText();
      assert.ok(!ticked.includes(fromAddress), 'local with Also download: no D16');
      assert.ok(ticked.includes(stillSent), 'local with Also download: D17 stays');
      await shot(page, 'scene-files-local-also-download');
    }
    await page.close();
  }
  // Nothing hosted: no line at all.
  const plain = await open({current: 'local', statuses: {local: {...published('local'), state: 'changes'}}});
  assert.equal(await plain.locator('.publish-scene-files').count(), 0, 'no scene files line without hosting');
  await plain.close();
  // The Scene files screen: where the files are (D15), all found (D8), some found (D9 and D14), and Done for a partial result.
  const screen = async (name, sceneCheck) => {
    const page = await browser.newPage({viewport: {width: 1200, height: 900}});
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + '/scripts/publish-panel-harness.html?options=' + encodeURIComponent(JSON.stringify({sceneCheck})));
    await page.waitForSelector('[role=dialog] h2');
    const text0 = await page.locator('[role=dialog]').innerText();
    assert.ok(text0.includes('The scene files are in the project folder, in its imports folder. Upload that folder as it is into the folder at the address, so every file keeps its place.'), name + ': D15');
    const done = page.getByRole('button', {name: 'Done', exact: true});
    assert.ok(await done.isDisabled(), name + ': Done waits for a check');
    await page.getByRole('button', {name: 'Check scene files', exact: true}).click();
    await page.waitForSelector('.scene-files-check');
    const text = await page.locator('[role=dialog]').innerText();
    assert.doesNotMatch(text, /\{\w+\}/, name + ': no unfilled placeholder');
    await page.locator('[role=dialog]').screenshot({path: path.join(out, 'scene-files-screen-' + name + '.png')});
    return {page, text, done};
  };
  {
    const {page, text, done} = await screen('all-found', {found: ['a.sog', 'b.sog', 'c.sog'], missing: [], bytesSaved: 3e8, scenes: {found: 3, total: 3}});
    assert.ok(text.includes('Studio found all 3 scene files there. They will not be sent with the tour (saves 300 MB).'), 'D8');
    assert.ok(await done.isEnabled(), 'Done after everything was found');
    await page.close();
  }
  {
    const {page, text, done} = await screen('some-found', {found: ['a.sog', 'b.sog'], missing: ['c.sog'], bytesSaved: 2e8, scenes: {found: 2, total: 3}});
    assert.ok(text.includes('Studio could not find 1 of 3 scene files there: c.sog. Check the address, or upload it first.'), 'D9');
    assert.ok(text.includes('2 of 3 scenes are there. They will load from that address and are not sent with the tour (saves 200 MB). The other scene is still sent with the tour.'), 'D14');
    assert.ok(await done.isEnabled(), 'Done with some scenes found: the others are sent');
    await done.click();
    assert.deepEqual(await page.evaluate(() => window.harness.applied), {assetBaseUrl: 'https://files.example.com/tour/', sceneUrls: {}});
    await page.close();
  }
  {
    const {page, done} = await screen('none-found', {found: ['a.sog'], missing: ['a-chunk.webp', 'b.sog', 'c.sog'], bytesSaved: 0, scenes: {found: 0, total: 3}});
    assert.ok(await done.isDisabled(), 'Done stays off when no scene was found whole');
    await page.close();
  }
}
}
await readinessChecks();
await cloudflareChecks();
await browser.close();
await server.close();
await fs.writeFile(path.join(out, 'headlines.json'), JSON.stringify(summary, null, 1));
assert.deepEqual(errors, [], 'no page errors');
console.log('publish panel check ok:', Object.keys(summary).length, 'states;', cloudflareCount, 'Cloudflare states and actions; pictures in', out, 'and', evidence);
// ---------------------------------------------------------------------------------------------
// Issue #44: before every publish, for every destination, one compact list of the scenes whose card picture or Walk
// visitors will not get. Back publishes nothing; Publish anyway sends the very same request; Show scene names the scene.
async function readinessChecks() {
  const readiness = [
    {sceneId: 'attic', sceneName: 'Attic', topic: 'picture', reason: 'moved', fallback: 'other', reference: 'old place/attic.png'},
    {sceneId: 'vault', sceneName: 'Vault', topic: 'picture', reason: 'none', fallback: 'none'},
    {sceneId: 'cellar', sceneName: 'Cellar', topic: 'picture', reason: 'missing', fallback: 'none', reference: 'media/cellar.png'},
    {sceneId: 'study', sceneName: 'Study', topic: 'picture', reason: 'unreadable', fallback: 'other', reference: 'media/study.png'},
    {sceneId: 'garden', sceneName: 'Garden', topic: 'collision', reason: 'none'},
    {sceneId: 'cellar', sceneName: 'Cellar', topic: 'collision', reason: 'missing', reference: 'colliders/cellar/scene.voxel.json'},
    {sceneId: 'hall', sceneName: 'Hall', topic: 'collision', reason: 'unreadable', reference: 'colliders/hall/scene.voxel.json'},
  ];
  const expected = [
    'Attic Its picture points to old place/attic.png, an old place that no longer exists. Visitors see another picture of the scene instead.',
    'Vault It has no picture yet. Visitors see a plain card. Open the scene and choose Refresh starting screenshot, or choose a picture.',
    'Cellar Its picture file media/cellar.png is missing. Visitors see a plain card.',
    'Study Its picture cannot be read as an image.',
    'Garden No collision is set up, so Walk is not available there.',
    'Cellar Its collision colliders/cellar/scene.voxel.json is missing from the tour files, so Walk is not available there.',
    'Hall Its collision file colliders/hall/scene.voxel.json cannot be read, so Walk is not available there.',
  ];
  const cloudflare = {connection: {state: 'connected', account: {id: '0123456789abcdef0123456789abcdef', name: 'Tern Studio'}, kind: 'account', expiresOn: '2026-12-10T14:10:00Z', expiry: 'set', noticeAcknowledged: true, storageOn: true}};
  const statuses = {local: {...published('local'), state: 'changes', folder: 'C:/Tour preview/site'}, github: {...published('github'), state: 'changes', account: 'tour-author'},
    cloudflare: {links: links.cloudflare, last: {id: 'v1', publishedAt: date}, state: 'changes'}};
  for (const id of ['local', 'github', 'cloudflare']) {
    const page = await open({editor: true, current: id, cloudflareAvailable: true, cloudflare, statuses: {[id]: statuses[id]}, readiness}, {width: 1280, height: 800});
    const publishCalls = () => page.evaluate(() => window.harness.calls.filter(c => c.call === 'publishNow').map(c => c.args.at(-1)));
    const press = async () => { await dialog(page).getByRole('button', {name: id === 'cloudflare' ? /^Publish/ : 'Publish changes', exact: id !== 'cloudflare'}).first().click(); await page.waitForSelector('.publish-readiness'); };
    await press();
    const info = await inspect(page, id + '-readiness');
    assert.equal(info.headline, 'Some scenes are not ready for visitors', id + ': the warning headline');
    const rows = await page.locator('.publish-readiness-lines li').evaluateAll(items => items.map(item => item.querySelector('span').innerText.replace(/\s+/g, ' ').trim()));
    for (const [index, line] of expected.entries()) assert.ok(rows[index].startsWith(line), id + ': line ' + index + ' reads ' + rows[index]);
    assert.equal(await page.locator('.publish-readiness-lines li button', {hasText: 'Show scene'}).count(), readiness.length, id + ': each line shows its scene');
    assert.deepEqual(await publishCalls(), [], id + ': nothing is published while the warnings are shown');
    // Back: nothing published, the panel is where it was.
    await page.locator('.publish-readiness button', {hasText: 'Back'}).click();
    await page.waitForSelector('.publish-readiness', {state: 'detached'});
    assert.deepEqual(await publishCalls(), [], id + ': Back publishes nothing');
    // Show scene: the editor is asked for that scene; nothing is published.
    await press();
    await page.getByRole('button', {name: 'Show scene Vault', exact: true}).click();
    assert.deepEqual(await page.evaluate(() => window.harness.shown), ['vault'], id + ': Show scene names the scene');
    assert.deepEqual(await publishCalls(), [], id + ': Show scene publishes nothing');
    // Publish anyway: the same request, settings untouched.
    await page.waitForSelector('.publish-readiness', {state: 'detached'});
    await press();
    await page.locator('.publish-readiness button', {hasText: 'Publish anyway'}).click();
    await page.waitForFunction(() => window.harness.calls.some(c => c.call === 'publishNow'));
    const [sent] = await publishCalls();
    assert.equal(sent.destination, id, id + ': Publish anyway publishes to the same destination');
    assert.deepEqual(sent.confirm, [], id + ': no extra confirmation is invented');
    summary[id + '/readiness'] = info.headline;
    await page.close();
  }
  // With nothing to warn about, Publish publishes at once.
  const page = await open({editor: true, current: 'local', statuses: {local: statuses.local}, readiness: []});
  await dialog(page).getByRole('button', {name: 'Publish changes', exact: true}).click();
  await page.waitForFunction(() => window.harness.calls.some(c => c.call === 'publishNow'));
  assert.equal(await page.locator('.publish-readiness').count(), 0, 'no warnings, no warning area');
  await page.close();
}
// ---------------------------------------------------------------------------------------------
// Cloudflare (plan CF9 and CF10; specs/publishing/cloudflare/README.md 5.2 to 5.7). Every state renders from the stand-in
// with its wording, at most one main button, labelled fields and no unfilled placeholder; each is pictured at 1280 x 800.
async function cloudflareChecks() {
  const cfOut = evidence;
  await fs.mkdir(cfOut, {recursive: true});
  const viewport = {width: 1280, height: 800};
  const ACCOUNT = {id: '0123456789abcdef0123456789abcdef', name: 'Tern Studio'};
  const connected = (extra = {}) => ({state: 'connected', account: ACCOUNT, kind: 'account', expiresOn: '2026-12-10T14:10:00Z', expiry: 'set', noticeAcknowledged: true, storageOn: true, ...extra});
  const FAKE_TOKEN = 'cfat_' + 'FAKEFAKE'.repeat(5);
  const addr = name => 'https://' + name + '.tern-studio.workers.dev/';
  const base = (extra = {}) => ({current: 'cloudflare', cloudflareAvailable: true, ...extra});
  const cfPublished = (state, extra = {}) => ({links: [{kind: 'web', address: addr('harbour-tour'), button: 'copy-link'}], last: {id: 'v1', publishedAt: date}, state, ...extra});
  const tours = {state: 'tours', account: ACCOUNT, workers: {count: 5, mine: 3, limit: 100}, tours: [
    {name: 'harbour-tour', title: 'Harbour tour', address: addr('harbour-tour'), online: true, publishedAt: date, earlierVersions: 3, files: 6480},
    {name: 'mill-yard', title: 'Mill yard', address: addr('mill-yard'), online: true, publishedAt: '2026-11-12T10:00:00Z', earlierVersions: 9, files: 1920},
    {name: 'old-quay', title: 'Old quay', address: addr('old-quay'), online: false, publishedAt: '2026-11-28T10:00:00Z', earlierVersions: 5, files: 58200},
  ]};
  const view = page => page.getAttribute('[data-cf-view]', 'data-cf-view');
  const calls = page => page.evaluate(() => window.harness.calls.map(c => c.call));
  const text = page => dialog(page).innerText();
  async function picture(page, name) {
    await page.screenshot({path: path.join(cfOut, name + '.png')});
    const long = await page.evaluate(() => { const s = document.querySelector('.publish-scroll'); return s && s.scrollHeight > s.clientHeight + 4; });
    if (long) { await page.evaluate(() => { const s = document.querySelector('.publish-scroll'); s.scrollTop = s.scrollHeight; }); await page.screenshot({path: path.join(cfOut, name + '-end.png')}); await page.evaluate(() => { document.querySelector('.publish-scroll').scrollTop = 0; }); }
  }
  async function check(page, name, expect = {}) {
    if (expect.view) await page.waitForSelector(`[data-cf-view="${expect.view}"]`, {timeout: 4000});
    const info = await page.evaluate(() => {
      const root = document.querySelector('.publish-panel');
      const unlabelled = [...root.querySelectorAll('input, select, textarea')].filter(el => el.checkVisibility() && !el.labels?.length && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby')).length;
      const unnamed = [...root.querySelectorAll('button')].filter(b => b.checkVisibility() && !(b.innerText.trim() || b.getAttribute('aria-label'))).length;
      return {primaries: [...root.querySelectorAll('button.primary')].filter(b => b.checkVisibility()).length, text: root.innerText, unlabelled, unnamed, headline: root.querySelector('h2')?.textContent ?? ''};
    });
    assert.ok(info.primaries <= 1, name + ': at most one main button, got ' + info.primaries);
    assert.equal(info.unlabelled, 0, name + ': every field has a label');
    assert.equal(info.unnamed, 0, name + ': every button has a name');
    assert.ok(info.headline.trim(), name + ': has a headline');
    assert.doesNotMatch(info.text, /\{[\w ]+\}/, name + ': no unfilled placeholder');
    assert.doesNotMatch(info.text, /FAKEFAKE/, name + ': the token never shows');
    for (const line of expect.has ?? []) assert.ok(info.text.includes(line), name + ': shows "' + line + '"');
    for (const line of expect.not ?? []) assert.ok(!info.text.includes(line), name + ': does not show "' + line + '"');
    if (expect.primary) assert.equal((await page.locator('.publish-panel button.primary').innerText()).trim(), expect.primary, name + ': main button');
    await picture(page, name);
    cloudflareCount++;
    return info;
  }
  const openCf = (options) => open(options, viewport);
  const button = (page, name) => page.locator('.publish-panel button', {hasText: name}).first();

  // Tiles: the Cloudflare tile has no "Coming later" and the new sentence (C5 of README 6.1).
  { const page = await openCf({current: null, cloudflareAvailable: true});
    await check(page, 'cf-01-tiles', {has: ["The tour gets a fast web address on Cloudflare's network", 'Experimental'], not: ['Coming later']});
    assert.match(await page.locator('.publish-tile').nth(2).innerText(), /Experimental/, 'the Cloudflare tile is marked experimental');
    await page.close(); }

  // Connect: K1, the reach line, K7, the 7-day instruction, K8, K9, K10.
  { const page = await openCf(base());
    await check(page, 'cf-02-connect', {view: 'connect', primary: 'Connect', has: ['First, connect Studio to your Cloudflare account.', 'The token can change every website', 'Open Cloudflare to create a token ↗', 'Under Token expiration, choose 7 days', 'Paste the token here', 'No Cloudflare account yet?']});
    assert.equal(await page.locator('[data-cf-view=connect] input[type=password]').count(), 1, 'the paste field hides what is typed');
    await button(page, 'Open Cloudflare to create a token').click();
    assert.ok((await calls(page)).includes('openCloudflareTokenPage'), 'K7 opens the prefilled token page through the bridge');
    await button(page, 'Create one free').click();
    assert.ok((await page.evaluate(() => window.harness.opened)).some(a => a.includes('sign-up')), 'K10 opens sign-up');
    // The paste goes inward once and the field is empty at once; the token is not in the page.
    const field = page.locator('[data-cf-view=connect] input[type=password]');
    await field.fill(FAKE_TOKEN);
    await page.keyboard.press('Enter');
    assert.equal(await field.inputValue().catch(() => ''), '', 'the field is cleared at once');
    await page.waitForSelector('[data-cf-view=notice]');
    assert.ok(!(await page.content()).includes('FAKEFAKE'), 'the token is nowhere in the page');
    const log = await page.evaluate(() => window.harness.calls);
    const connectCall = log.find(c => c.call === 'connectCloudflare');
    assert.equal(connectCall.args[0], '[a token was given]');
    // The notice (K50): after the token is accepted, before anything can be created.
    await check(page, 'cf-03-notice', {view: 'notice', primary: 'I understand', has: ['Before Studio sets anything up', 'This is your own Cloudflare account.', 'under the MIT License', 'Read the licence', 'Cancel']});
    await button(page, 'Read the licence').click();
    assert.ok((await calls(page)).includes('openLicence'), 'Read the licence opens the shipped LICENSE');
    assert.ok(!(await calls(page)).includes('publishNow'), 'nothing is created before the notice');
    await button(page, 'I understand').click();
    await page.waitForSelector('[data-cf-view=guide]');
    const order = await calls(page);
    assert.ok(order.indexOf('acknowledgeCloudflareNotice') >= 0 && !order.includes('publishNow'), 'acknowledged, still nothing created');
    await page.close(); }

  // Each connect answer (connect.cjs states).
  const refusedReasons = ['not-a-token', 'global-key', 'invalid', 'expired', 'revoked'];
  const answers = [
    ...refusedReasons.map(reason => ['refused-' + reason, {state: 'refused', reason}, ['Cloudflare did not accept that token.']]),
    ['lacks', {state: 'lacks', account: ACCOUNT, kind: 'account', lacks: [{id: 'workers_r2', label: 'Workers R2 Storage', role: 'Edit', allows: 'use storage'}]}, ['This token is not allowed to use storage.', 'Workers R2 Storage: Edit']],
    ['lacks-two', {state: 'lacks', account: ACCOUNT, kind: 'account', lacks: [{id: 'workers', label: 'Workers', role: 'Admin', allows: 'publish websites'}, {id: 'account_settings', label: 'Account Settings', role: 'Read', allows: 'see your account'}]}, ['publish websites, see your account', 'Workers: Admin, Account Settings: Read']],
    ['choose-account', {state: 'choose-account', accounts: [ACCOUNT, {id: 'fedcba9876543210fedcba9876543210', name: 'Second Example'}]}, ['Which Cloudflare account?', 'Tern Studio', 'Second Example']],
    ['wrong-account', {state: 'wrong-account', account: {id: 'fedcba9876543210fedcba9876543210', name: 'Second Example'}, accounts: [], expectedAccountId: ACCOUNT.id}, ['This token is for a different Cloudflare account']],
    ['encryption-unavailable', {state: 'encryption-unavailable'}, ['cannot lock it away safely']],
    ['no-answer', {state: 'no-answer', technical: 'timeout'}, ['Cloudflare did not answer']],
    ['rate-limited', {state: 'rate-limited', retryAfter: 300, technical: '429'}, ['Cloudflare asked Studio to wait']],
    ['unexpected', {state: 'unexpected', technical: 'something'}, ['Something went wrong']],
  ];
  for (const [name, result, lines] of answers) {
    const page = await openCf(base({cloudflare: {connectResults: [result]}}));
    await page.waitForSelector('[data-cf-view=connect]');
    await page.locator('[data-cf-view=connect] input[type=password]').fill(FAKE_TOKEN);
    await button(page, 'Connect').click();
    await page.waitForSelector('[data-cf-answer="' + result.state + '"]');
    await check(page, 'cf-04-connect-' + name, {view: 'connect', has: lines});
    if (name === 'choose-account') {
      await page.locator('label', {hasText: 'Second Example'}).click();
      await check(page, 'cf-04-connect-choose-account-chosen', {view: 'connect', has: ['Paste the token here', 'Paste the token again']});
      await page.locator('[data-cf-view=connect] input[type=password]').fill(FAKE_TOKEN);
      await button(page, 'Connect').click();
      await page.waitForSelector('[data-cf-view=notice]');
      const log = await page.evaluate(() => window.harness.calls.filter(c => c.call === 'connectCloudflare'));
      assert.equal(log[1].args[1].accountId, 'fedcba9876543210fedcba9876543210', 'the chosen account is sent with the second paste');
    }
    await page.close();
  }

  // A token with no expiry: warned, pointed to the 7-day choice.
  { const page = await openCf(base({cloudflare: {connection: connected({expiry: 'none', expiresOn: null})}}));
    await check(page, 'cf-05-no-expiry', {view: 'guide', has: ['This token never expires.', '7 days']});
    await page.close(); }

  // Guided setup: facts, question 1, the card, compare, why not storage; domain elsewhere; question 2; storage; another account.
  { const page = await openCf(base({cloudflare: {connection: connected()}, statuses: {cloudflare: {size: {bytes: 1.2e9, hostedFiles: 0, hostedBytes: 0, files: 6480, largeFiles: 0, largeBytes: 0}}}}));
    await check(page, 'cf-06-guide', {view: 'guide', primary: 'Use this setup', has: ['This tour: 1.2 GB, 6,480 files.', 'None is larger than 25 MB.', 'Where should visitors open the tour?', 'At an address Cloudflare provides', "Recommended: Free plan, Cloudflare's address", 'About $0 a month.', 'What you do in Cloudflare: nothing.']});
    await button(page, 'Compare other ways').click();
    await page.waitForSelector('table.cf-compare');
    await button(page, "Why not put everything in Cloudflare's storage?").click();
    await check(page, 'cf-07-guide-compare', {view: 'guide', has: ['Where visitors open it', 'Served from the Cloudflare location nearest the visitor.', 'Not faster; more room.', 'It would not be faster.']});
    await page.locator('[role=radio]', {hasText: 'kept somewhere else'}).click();
    await check(page, 'cf-08-guide-domain-elsewhere', {view: 'guide', has: ['Your tour starts at an address Cloudflare provides.', 'Studio cannot set this up yet.']});
    await page.locator('[role=radio]', {hasText: 'I already have on Cloudflare'}).click();
    await check(page, 'cf-09-guide-domain-on-cloudflare', {view: 'guide', has: ['at an address on your own domain', 'Studio adds the address after the first publish.']});
    await button(page, 'Use this setup').click();
    await page.waitForSelector('[data-cf-view=setup]');
    await page.close(); }
  { const page = await openCf(base({cloudflare: {connection: connected()}, statuses: {cloudflare: {size: {bytes: 17e9, hostedFiles: 0, hostedBytes: 0, files: 58200, largeFiles: 0, largeBytes: 0}}}}));
    await check(page, 'cf-10-guide-paid', {view: 'guide', has: ["This tour has more files than Cloudflare's free plan takes", 'It has 58,200 files', "Use Cloudflare's paid plan", "Recommended: Cloudflare's paid plan", 'About $5, plus storage beyond 10 GB a month.', 'choose the paid plan', 'Workers & Pages → Plans']});
    await page.locator('[role=radio]', {hasText: 'Keep it free'}).click();
    await check(page, 'cf-11-guide-keep-free', {view: 'guide', has: ['On Cloudflare this tour cannot be free.']});
    assert.ok(await button(page, 'Use this setup').isDisabled(), 'no setup to use when it cannot be free');
    await page.close(); }
  { const page = await openCf(base({cloudflare: {connection: connected()}, statuses: {cloudflare: {size: {bytes: 4.2e9, hostedFiles: 0, hostedBytes: 0, files: 6482, largeFiles: 2, largeBytes: 3e9}}}}));
    await check(page, 'cf-12-guide-storage', {view: 'guide', has: ['2 files are larger than 25 MB (3 GB in all).', "the large files in Cloudflare's storage", 'switch on storage once']});
    await page.close(); }
  { const page = await openCf(base({cloudflare: {connection: connected(), tours: {...tours, workers: {count: 4, mine: 0, limit: 100}, tours: []}}, statuses: {cloudflare: {size: {bytes: 1.2e9, hostedFiles: 0, hostedBytes: 0, files: 6480}}}}));
    await check(page, 'cf-13-guide-other-sites', {view: 'guide', has: ['already has 4 other sites or apps', 'Use this account anyway']});
    await page.close(); }

  // Name: K14, K2, K15 (each), K16, K3a, K3b, K17, Publish · About, G19.
  const setupStates = [
    ['free', {}, ['Connected to Cloudflare account Tern Studio', 'Name in the web address', 'is free. Studio will create it.', 'Everything in this tour goes to the web address.', 'Anyone with the link can open the tour', 'The first publish sends everything.']],
    ['holds-this-tour', {state: 'holds-this-tour', title: 'Harbour tour', date}, ['already holds this tour: "Harbour tour"', 'Connect to that tour']],
    ['holds-something-else', {state: 'holds-something-else'}, ['That name is already used for something else in this Cloudflare account.']],
    ['not-allowed', {state: 'not-allowed'}, ['Use small letters, numbers and hyphens, 63 at most.']],
    ['account-address', {needsAccountAddress: true}, ['Name for your Cloudflare addresses', 'It is public, and you choose it once.']],
  ];
  for (const [name, check0, lines] of setupStates) {
    const page = await openCf(base({cloudflare: {connection: connected(), tours: {...tours, tours: tours.tours.slice(1)}}, cloudflareName: check0}));
    await page.waitForSelector('[data-cf-view=setup]');
    await page.waitForTimeout(450);
    await check(page, 'cf-14-setup-' + name, {view: 'setup', has: lines});
    if (name === 'holds-something-else' || name === 'not-allowed') assert.ok(await page.locator('.publish-panel button.primary').isDisabled(), name + ': cannot publish');
    await page.close();
  }
  { const page = await openCf(base({cloudflare: {connection: connected(), tours: {...tours, tours: tours.tours.slice(1)}}, statuses: {cloudflare: {size: {bytes: 4.2e9, hostedFiles: 0, hostedBytes: 0, files: 6482, largeFiles: 2, largeBytes: 3e9}}}}));
    await page.waitForSelector('[data-cf-view=setup]');
    await check(page, 'cf-15-setup-storage', {view: 'setup', has: ['2 files in this tour are larger than 25 MB (3 GB in all)']});
    await page.close(); }

  // Publishing: K4 with counts, K18 beside Stop, K19 when Cloudflare asks to wait; then K5 and the link row.
  { const page = await openCf(base({cloudflare: {connection: connected(), tours: {...tours, tours: tours.tours.slice(1)}, pauseAt: 'sending', waitSeconds: 30}}));
    await page.waitForSelector('[data-cf-view=setup]');
    await page.waitForTimeout(450);
    await page.locator('.publish-panel button.primary').click();
    await page.waitForSelector('.publish-running');
    await check(page, 'cf-16-progress', {has: ['Sending to Cloudflare · 1,240 of 6,480', 'Stopping is safe. The tour online does not change until everything has been sent.', 'Cloudflare asked Studio to slow down. Continuing in 30 seconds.']});
    await page.evaluate(() => window.harness.release());
    await page.waitForSelector('[data-cf-view=synced]');
    await page.close(); }
  // R13: "Putting it online" on Cloudflare says Cloudflare's stop sentence, never GitHub's.
  { const page = await openCf(base({cloudflare: {connection: connected(), tours: {...tours, tours: tours.tours.slice(1)}, pauseAt: 'waiting-for-web-page'}}));
    await page.waitForSelector('[data-cf-view=setup]');
    await page.waitForTimeout(450);
    await page.locator('.publish-panel button.primary').click();
    await page.waitForSelector('.publish-running');
    await page.waitForFunction(() => document.querySelector('.publish-running')?.textContent.includes('Putting it online'));
    await check(page, 'cf-16b-putting-online', {has: ['Putting it online', 'Stop is not available now: Cloudflare may already be showing the new version.'], not: ['GitHub', 'Stopping is safe']});
    // A Stop that can't be used says why on screen, not only in a tooltip (item 5).
    assert.ok(await page.getByRole('button', {name: 'Stop', exact: true}).isDisabled(), 'Stop is disabled while it goes online');
    await page.evaluate(() => window.harness.release());
    await page.waitForSelector('[data-cf-view=synced]');
    await check(page, 'cf-17-synced', {view: 'synced', has: ['Online and up to date', 'Cloudflare is showing the same tour you have here.', addr('harbour-tour'), 'Copy link', 'Open tour']});
    await button(page, 'Copy link').click();
    assert.deepEqual(await page.evaluate(() => window.harness.copied), [addr('harbour-tour')]);
    await button(page, 'Open tour').click();
    assert.ok((await page.evaluate(() => window.harness.opened)).includes(addr('harbour-tour')));
    await page.close(); }

  // Afterwards (README 5.3): versions, put back, earlier, delete earlier versions; changes; another computer; signed out; elsewhere.
  const cfVersions = [1, 2, 3].map(index => ({id: 'v' + index, publishedAt: '2026-12-0' + (4 - index) + 'T14:10:00Z', source: index === 2 ? {kind: 'project-version', name: 'Path lights'} : {kind: 'unsaved-edits'}, newest: index === 1}));
  { const page = await openCf(base({cloudflare: {connection: connected()}, statuses: {cloudflare: cfPublished('in-sync')}, versions: {cloudflare: cfVersions}}));
    await page.waitForSelector('[data-cf-view=synced]');
    await page.locator('summary', {hasText: 'Earlier versions'}).click();
    await check(page, 'cf-18-versions', {view: 'synced', has: ['Putting a version back does not change your project. Studio keeps the newest 10 versions.', 'Path lights', 'Delete earlier versions…']});
    await page.locator('.publish-versions button', {hasText: 'Put back'}).first().click();
    await check(page, 'cf-19-put-back-confirm', {view: 'confirm', primary: 'Put it back', has: ['back?', 'Nothing is uploaded.']});
    await button(page, 'Put it back').click();
    await check(page, 'cf-20-earlier', {view: 'earlier', primary: 'Publish my project', has: ['An earlier version is online']});
    await page.close(); }
  { const page = await openCf(base({cloudflare: {connection: connected()}, statuses: {cloudflare: cfPublished('in-sync')}, versions: {cloudflare: cfVersions}}));
    await page.waitForSelector('[data-cf-view=synced]');
    await page.locator('summary', {hasText: 'Earlier versions'}).click();
    await button(page, 'Delete earlier versions…').click();
    await check(page, 'cf-21-delete-versions-confirm', {view: 'confirm', has: ['Delete the 2 earlier versions of "Harbour tour"?', 'The tour online stays as it is.', "This can't be undone."]});
    await page.locator('[data-cf-view=confirm] button.primary').click();
    await page.waitForSelector('[data-cf-view=synced]');
    assert.ok((await calls(page)).includes('deleteEarlierVersions'));
    // R2: what really happened is said, not a silent refresh.
    await page.waitForSelector('[data-cf-delete-outcome]');
    await check(page, 'cf-21b-delete-versions-done', {view: 'synced', has: ['Deleted 2 earlier versions.']});
    await page.close(); }
  // K53 after a put back (live finding): the version online is the oldest of three. Both newer ones are named as
  // deleted, the version online stays, and storage is named even when the size is not known.
  { const backVersions = cfVersions.map(version => ({...version, live: version.id === 'v3'}));
    const page = await openCf(base({cloudflare: {connection: connected()}, statuses: {cloudflare: cfPublished('earlier-published')}, versions: {cloudflare: backVersions}}));
    await page.waitForSelector('[data-cf-view=earlier]');
    await page.locator('summary', {hasText: 'Earlier versions'}).click();
    await button(page, 'Delete earlier versions…').click();
    await check(page, 'cf-21e-delete-versions-put-back', {view: 'confirm', has: ['Delete the 2 other versions of "Harbour tour"?', 'The version online, which was put back, stays as it is. The 2 newer versions are deleted with the older ones.', 'Studio cannot tell their size now.', "This can't be undone."]});
    await page.close(); }
  // R2: Cloudflare left every earlier version (not Studio's): a visible outcome, not success. R6: K53 names the size.
  { const withSizes = {...tours, tours: tours.tours.map(tour => tour.name === 'harbour-tour' ? {...tour, earlierStorageBytes: 98.2e6} : tour)};
    const page = await openCf(base({cloudflare: {connection: connected(), tours: withSizes, deleteSkips: ['v2', 'v3']}, statuses: {cloudflare: cfPublished('in-sync')}, versions: {cloudflare: cfVersions}}));
    await page.waitForSelector('[data-cf-view=synced]');
    await page.locator('summary', {hasText: 'Earlier versions'}).click();
    await button(page, 'Delete earlier versions…').click();
    await page.waitForFunction(() => document.querySelector('[data-cf-view=confirm]')?.textContent.includes('of files in storage'));
    await check(page, 'cf-21c-delete-versions-size', {view: 'confirm', has: ['98.2 MB of files in storage that only they used are deleted.']});
    await page.locator('[data-cf-view=confirm] button.primary').click();
    await page.waitForSelector('[data-cf-delete-outcome]');
    await check(page, 'cf-21d-delete-versions-skipped', {view: 'synced', has: ['Nothing was deleted. 2 versions were not made by Studio for this tour and were left. You can remove them in Cloudflare.']});
    assert.equal(await page.locator('[data-cf-delete-outcome]').getAttribute('role'), 'alert');
    await page.close(); }
  for (const [name, state, expect] of [
    ['changes', 'changes', {view: 'changes', primary: 'Publish changes', has: ['You have changes that are not online']}],
    ['not-set-up-here', 'not-set-up-here', {view: 'not-set-up-here', primary: 'Connect to Cloudflare', has: ['Online, but not connected on this computer', 'Nothing is downloaded.']}],
    ['sign-in-needed', 'sign-in-needed', {view: 'sign-in-needed', primary: 'Connect to Cloudflare', has: ['Connect to Cloudflare to publish', "Studio can't check Cloudflare until you connect."]}],
    ['updated-elsewhere', 'updated-elsewhere', {view: 'updated-elsewhere', has: ['The tour online was updated from somewhere else']}],
  ]) {
    const signedOut = name === 'not-set-up-here' || name === 'sign-in-needed';
    const page = await openCf(base({cloudflare: {connection: signedOut ? {state: 'connect', reason: 'no-token', canStore: true} : connected()}, statuses: {cloudflare: cfPublished(state)}}));
    await check(page, 'cf-22-' + name, expect);
    if (signedOut) { await button(page, 'Connect to Cloudflare').click(); await check(page, 'cf-22-' + name + '-connect', {view: 'connect'}); }
    await page.close();
  }

  // Every problem code with its Cloudflare text, and the buttons that act.
  const {cloudflareProblems: cfCodes} = await import('../src/publish-wording.ts').catch(() => ({cloudflareProblems: null}));
  const codeList = cfCodes ? Object.keys(cfCodes) : ['sign-in-needed', 'account-address-needed', 'holds-something-else', 'not-allowed', 'different-tour', 'no-permission', 'too-many-files', 'too-many-files-any-plan', 'too-many-workers', 'rate-limited', 'place-gone', 'not-showing', 'file-too-large', 'no-answer', 'service-says'];
  const values = {count: 20412, limit: 100, mine: 3, plan: 'free', sent: '1.2 GB', total: '3.3 GB', time: '14:20', name: 'harbour-tour', address: addr('harbour-tour'), date, allows: 'use storage', message: 'An invented message', n: 2, file: 'notes/keys.txt'};
  for (const code of [...codeList.filter(code => code !== 'too-many-files-any-plan'), 'storage-off', 'upload-interrupted', 'upload-stopped', 'files-missing', 'looks-private', 'unexpected']) {
    const problemValues = code === 'too-many-files-any-plan' ? {...values, plan: 'any'} : values;
    const page = await openCf(base({cloudflare: {connection: connected()}, statuses: {cloudflare: cfPublished('problem', {problem: {code, values: problemValues, technical: 'detail'}})}}));
    // A problem with the name is shown where the name is typed (README 5.4: "(setup line)").
    const atName = ['account-address-needed', 'holds-something-else', 'not-allowed', 'storage-holds-something-else'].includes(code);
    const info = await check(page, 'cf-30-problem-' + code, {view: atName ? 'setup' : 'problem'});
    assert.ok(!/GitHub/.test(info.text), code + ': no GitHub words');
    await page.close();
  }
  { const page = await openCf(base({cloudflare: {connection: connected()}, statuses: {cloudflare: cfPublished('problem', {problem: {code: 'too-many-files', values: {...values, plan: 'any'}}})}}));
    await check(page, 'cf-30-problem-too-many-files-any-plan', {view: 'problem', has: ["Cloudflare takes 100,000"]});
    await page.close(); }
  // Buttons that go to Cloudflare's dashboard, through openCloudflareDashboard.
  for (const [code, label, target] of [['too-many-files', "See Cloudflare's plans ↗", 'workers-plans'], ['storage-off', 'Switch on storage in Cloudflare ↗', 'r2'], ['too-many-workers', "See Cloudflare's plans ↗", 'workers-plans']]) {
    const page = await openCf(base({cloudflare: {connection: connected()}, statuses: {cloudflare: cfPublished('problem', {problem: {code, values}})}}));
    await page.waitForSelector('[data-cf-view=problem]');
    await button(page, label).click();
    const log = await page.evaluate(() => window.harness.calls.filter(c => c.call === 'openCloudflareDashboard'));
    assert.equal(log.at(-1)?.args[0], target, code + ' opens ' + target);
    await page.close();
  }
  // not-showing → Check again asks the live tour once more and clears.
  { const page = await openCf(base({cloudflare: {connection: connected()}, statuses: {cloudflare: cfPublished('problem', {problem: {code: 'not-showing', values}})}}));
    await page.waitForSelector('[data-cf-view=problem]');
    await button(page, 'Check again').click();
    await page.waitForSelector('[data-cf-view=synced]');
    assert.ok((await calls(page)).includes('checkPublishedAgain'));
    await page.close(); }

  // Storage (R2) problems with their dashboard links, and the storage summary before publishing (README 5.2 step 5, 5.4).
  { const large = [{path: 'scenes/harbour/harbour.sog', bytes: 1.8e9}, {path: 'scenes/quay/quay.sog', bytes: 1.2e9}];
    const page = await openCf(base({cloudflare: {connection: connected()}, statuses: {cloudflare: cfPublished('problem', {problem: {code: 'storage-off', values: {n: 2, count: 2, bytes: 3e9, files: large}}, size: {bytes: 4.2e9, hostedFiles: 0, hostedBytes: 0, files: 6482, largeFiles: 2, largeBytes: 3e9}})}}));
    await check(page, 'cf-60-storage-off', {view: 'problem', primary: 'Switch on storage in Cloudflare ↗', has: ["Cloudflare's storage is not switched on for this account", '2 files in this tour are larger than 25 MB', 'Storage & databases → R2 → Overview', 'scenes/harbour/harbour.sog · 1.8 GB', 'Check again', 'Publish somewhere else…']});
    await button(page, 'Switch on storage in Cloudflare ↗').click();
    assert.equal((await page.evaluate(() => window.harness.calls.filter(c => c.call === 'openCloudflareDashboard'))).at(-1).args[0], 'r2');
    await page.close(); }
  { const page = await openCf(base({cloudflare: {connection: connected()}, statuses: {cloudflare: cfPublished('problem', {problem: {code: 'storage-keys-refused', values: {}}})}}));
    await check(page, 'cf-61-storage-keys-refused', {view: 'problem', primary: 'Connect again', has: ["Cloudflare's storage did not accept this token", 'Publish somewhere else…', 'Open Cloudflare to create a token ↗']});
    await button(page, 'Open Cloudflare to create a token ↗').click();
    assert.equal((await page.evaluate(() => window.harness.calls.filter(c => c.call === 'openCloudflareDashboard'))).at(-1).args[0], 'api-tokens');
    await button(page, 'Connect again').click();
    await page.waitForSelector('[data-cf-view=connect]');
    await page.close(); }
  { const page = await openCf(base({cloudflare: {connection: connected()}, statuses: {cloudflare: {state: 'problem', links: [], problem: {code: 'storage-holds-something-else', values: {bucket: 'harbour-tour-files', name: 'harbour-tour'}}}}}));
    await page.waitForSelector('[data-cf-view=setup]');
    await page.locator('[data-cf-view=setup] input').first().fill('harbour-tour');
    await page.waitForTimeout(450);
    await check(page, 'cf-62-storage-holds-something-else', {view: 'setup', has: ["Cloudflare's storage already holds something under this tour's name", "Open Cloudflare's storage ↗"]});
    assert.ok(await page.locator('.publish-panel button.primary').isDisabled(), 'cannot publish under that name');
    await button(page, "Open Cloudflare's storage ↗").click();
    assert.equal((await page.evaluate(() => window.harness.calls.filter(c => c.call === 'openCloudflareDashboard'))).at(-1).args[0], 'r2');
    await page.locator('[data-cf-view=setup] input').first().fill('harbour-tour-2');
    await page.waitForTimeout(450);
    assert.ok(!(await text(page)).includes("already holds something under this tour's name"), 'another name clears the line');
    assert.ok(await page.locator('.publish-panel button.primary').isEnabled(), 'another name can be published');
    await page.close(); }
  // holds-something-else with replaced: true (something appeared under the name in the last instant): said plainly, with the link to it.
  { const page = await openCf(base({cloudflare: {connection: connected()}, statuses: {cloudflare: {state: 'problem', links: [], problem: {code: 'holds-something-else', values: {name: 'harbour-tour', replaced: true}}}}}));
    await check(page, 'cf-67-replaced', {view: 'problem', primary: 'Open in Cloudflare ↗', has: ['Something appeared under this name while Studio was publishing', 'Something named harbour-tour appeared', 'Cloudflare may have replaced it with this tour', 'Studio did not switch the address on.', 'Choose another name'], not: ['Studio changes nothing there', 'already used for something else']});
    await button(page, 'Open in Cloudflare ↗').click();
    const opened = (await page.evaluate(() => window.harness.calls.filter(c => c.call === 'openCloudflareDashboard'))).at(-1).args;
    assert.equal(opened[0], 'worker');
    assert.equal(opened[1]?.worker, 'harbour-tour', 'the link goes to that name in Cloudflare');
    await button(page, 'Choose another name').click();
    await check(page, 'cf-67-replaced-choose-name', {view: 'setup'});
    await page.close(); }
  // different-tour, from the Worker and from the storage bucket: each reads right; Replace it confirms by name.
  for (const [name, values, has, not] of [
    ['cf-68-different-tour-worker', {name: 'harbour-tour'}, ['That name already holds a different tour', 'harbour-tour holds another tour published from Studio.', 'this tour replaces it online'], ["large files"]],
    ['cf-69-different-tour-storage', {bucket: 'harbour-tour-files', name: 'harbour-tour'}, ["That name already holds another tour's large files", "Cloudflare's storage for harbour-tour holds the large files of another tour published from Studio.", 'takes that storage over'], ['Its earlier versions are kept', 'harbour-tour-files']],
  ]) {
    const page = await openCf(base({cloudflare: {connection: connected()}, statuses: {cloudflare: cfPublished('problem', {problem: {code: 'different-tour', values}})}}));
    await check(page, name, {view: 'problem', primary: 'Choose another name', has: [...has, 'Replace it'], not});
    await button(page, 'Replace it').click();
    await page.waitForFunction(() => window.harness.calls.some(c => c.call === 'publishNow'));
    const request = (await page.evaluate(() => window.harness.calls.filter(c => c.call === 'publishNow'))).at(-1).args.at(-1);
    assert.deepEqual(request.confirm, ['different-tour'], name + ': Replace it confirms the replacement by name');
    await page.close();
  }

  // R5: Cloudflare's account storage figure lags (0 MB beside a tour holding 98.2 MB): never shown smaller than the row beside it.
  { const lagging = {...tours, storage: {bytes: 0}, tours: tours.tours.map((tour, i) => i === 0 ? {...tour, storageBytes: 98.2e6} : tour)};
    const page = await openCf(base({cloudflare: {connection: connected(), tours: lagging}, statuses: {cloudflare: cfPublished('in-sync')}}));
    await page.waitForSelector('[data-cf-view=synced]');
    await page.locator('summary', {hasText: /^Details$/}).click();
    await button(page, 'Your tours on Cloudflare…').click();
    await check(page, 'cf-63b-tours-storage-lags', {view: 'tours', has: ['98.2 MB of 10 GB free storage used', "At least this much: Cloudflare's own figure for the account (0 bytes) can take a while to catch up.", "98.2 MB in Cloudflare's storage"], not: ['0 MB of 10 GB']});
    await page.close(); }
  // Your tours with what each keeps in storage (K49, K51, K53, K54 with their storage parts).
  { const stored = {...tours, storage: {bytes: 3.4e9}, tours: tours.tours.map((tour, i) => i === 1 ? {...tour, storageBytes: 3.4e9, earlierStorageBytes: 1.1e9} : tour)};
    const page = await openCf(base({cloudflare: {connection: connected(), tours: stored}, statuses: {cloudflare: cfPublished('in-sync')}}));
    await page.waitForSelector('[data-cf-view=synced]');
    await page.locator('summary', {hasText: /^Details$/}).click();
    await button(page, 'Your tours on Cloudflare…').click();
    await check(page, 'cf-63-tours-storage', {view: 'tours', has: ['3.4 GB of 10 GB free storage used', "3.4 GB in Cloudflare's storage"]});
    const mill = page.locator('.cf-tour', {hasText: 'Mill yard'});
    await mill.locator('button', {hasText: 'Delete earlier versions…'}).click();
    await check(page, 'cf-64-delete-versions-storage', {view: 'tours', has: ['1.1 GB of files in storage that only they used are deleted.']});
    await page.locator('.cf-confirm button', {hasText: 'Cancel'}).click();
    await mill.locator('button', {hasText: 'Delete completely…'}).click();
    await check(page, 'cf-65-delete-storage', {view: 'tours', has: ["its 9 earlier versions, and 3.4 GB of files in Cloudflare's storage"]});
    await page.locator('.cf-confirm button', {hasText: 'Cancel'}).click();
    // A tour the list says nothing about in storage keeps the shorter sentences.
    await page.locator('.cf-tour', {hasText: 'Harbour tour'}).locator('button', {hasText: 'Delete completely…'}).click();
    await check(page, 'cf-66-delete-no-storage', {view: 'tours', not: ["of files in Cloudflare's storage"]});
    await page.close(); }

  // Details (K6), Disconnect (K38), Stop publishing (K30), Technical details (K40), About this setup (K50 again).
  { const page = await openCf(base({cloudflare: {connection: connected(), tours}, statuses: {cloudflare: cfPublished('in-sync', {size: {bytes: 1.2e9, hostedFiles: 0, hostedBytes: 0, files: 6480}})}}));
    await page.waitForSelector('[data-cf-view=synced]');
    await page.locator('summary', {hasText: /^Details$/}).click();
    await page.locator('summary', {hasText: 'Technical details'}).click();
    await check(page, 'cf-40-details', {view: 'synced', has: ['Published with', 'Cloudflare account', 'Tern Studio', 'Disconnect', 'Size', '1.2 GB at the web address, 6,480 of 20,000 files', 'About this setup', 'Your tours on Cloudflare…', 'Stop publishing to Cloudflare…', 'Worker', 'Account ID', '0123456789abcdef0123456789abcdef', 'Version ID', 'Open in Cloudflare ↗']});
    await button(page, 'Open in Cloudflare ↗').click();
    assert.equal((await page.evaluate(() => window.harness.calls.filter(c => c.call === 'openCloudflareDashboard'))).at(-1).args[0], 'worker');
    // R1 (d): how Cloudflare lists a version, copied for a report.
    await button(page, 'Copy how Cloudflare lists a version').click();
    await page.waitForFunction(() => window.harness.copied.some(text => text.includes('listEntry')));
    await button(page, 'Disconnect').click();
    await check(page, 'cf-41-disconnect-confirm', {view: 'confirm', has: ['Disconnect from Cloudflare on this computer?', 'Published tours stay online.']});
    await page.locator('[data-cf-view=confirm] button', {hasText: 'Cancel'}).click();
    await page.locator('summary', {hasText: /^Details$/}).click().catch(() => {});
    await button(page, 'Stop publishing to Cloudflare…').click();
    await check(page, 'cf-42-stop-publishing', {view: 'confirm', has: ['Stop publishing to Cloudflare from this project?', 'The tour stays online.']});
    await page.locator('[data-cf-view=confirm] button', {hasText: 'Cancel'}).click();
    await page.locator('summary', {hasText: /^Details$/}).click();
    await button(page, 'About this setup').click();
    await check(page, 'cf-43-about-this-setup', {view: 'notice', has: ['Before Studio sets anything up']});
    await page.close(); }

  // Leftovers of an unfinished publish from this project: offered, checked, the empty bucket removed, the kept one named
  // with a dashboard link and forgotten on request; tagged in Your tours.
  { const unfinished = [{name: 'first-try', bucket: 'first-try-files'}, {name: 'old-try'}];
    const leftovers = [{kind: 'worker', name: 'first-try', state: 'gone'}, {kind: 'bucket', name: 'first-try-files', state: 'removable'}, {kind: 'worker', name: 'old-try', state: 'kept', reason: 'other-versions'}];
    const page = await openCf(base({cloudflare: {connection: connected(), tours: {...tours, tours: [...tours.tours, {...tours.tours[0], name: 'old-try', title: 'old-try', address: 'https://old-try.tern.workers.dev/'}]}, leftovers}, statuses: {cloudflare: cfPublished('in-sync', {unfinished})}}));
    await page.waitForSelector('[data-cf-view=synced]');
    await check(page, 'cf-70-leftovers-offered', {view: 'synced', has: ['An unfinished publish from this project may have left something in Cloudflare: first-try, first-try-files, old-try.', 'Check and remove…'], not: ['{']});
    await button(page, 'Check and remove…').click();
    await page.waitForSelector('[data-cf-leftover-state=removable]');
    await check(page, 'cf-71-leftovers-checked', {view: 'synced', has: ['first-try is no longer in Cloudflare.', 'first-try-files was left by an unfinished publish from this project and holds nothing else. Studio can remove it.', 'old-try is left where it is: it has versions Studio did not make for this tour. If you no longer need it, remove it in Cloudflare.', 'Remove', 'Forget this'], not: ['{', '1 seconds']});
    await page.locator('.cf-leftovers button', {hasText: 'Open in Cloudflare ↗'}).click();
    const opened = (await page.evaluate(() => window.harness.calls.filter(c => c.call === 'openCloudflareDashboard'))).at(-1).args;
    assert.deepEqual(opened, ['worker', {worker: 'old-try'}]);
    await page.locator('.cf-leftovers button', {hasText: /^Remove$/}).click();
    await page.waitForSelector('[data-cf-leftover-state=removed]');
    await check(page, 'cf-72-leftovers-removed', {view: 'synced', has: ['first-try-files was removed.']});
    await page.locator('.cf-leftovers button', {hasText: 'Forget this'}).click();
    await page.waitForFunction(() => !document.querySelector('.cf-leftovers'));
    const calls = await page.evaluate(() => window.harness.calls.map(c => c.call).filter(c => /Leftover/.test(c)));
    assert.deepEqual(calls, ['checkCloudflareLeftovers', 'removeCloudflareLeftovers', 'dismissCloudflareLeftover']);
    await page.close(); }
  { const page = await openCf(base({cloudflare: {connection: connected(), tours: {...tours, tours: [...tours.tours, {...tours.tours[0], name: 'old-try', title: 'Old try', address: 'https://old-try.tern.workers.dev/'}]}}, statuses: {cloudflare: cfPublished('in-sync', {unfinished: [{name: 'first-try', bucket: 'first-try-files'}, {name: 'old-try'}]})}}));
    await page.waitForSelector('[data-cf-view=synced]');
    await page.locator('summary', {hasText: /^Details$/}).click();
    await button(page, 'Your tours on Cloudflare…').click();
    await page.waitForSelector('[data-cf-leftover=old-try]');
    await check(page, 'cf-73-leftovers-in-tours', {view: 'tours', has: ['Left by an unfinished publish from this project', 'first-try-files']});
    assert.equal(await page.locator('[data-cf-leftover]').count(), 3);
    await page.close(); }

  // Your tours on Cloudflare (K49, K51 to K56).
  { const page = await openCf(base({cloudflare: {connection: connected(), tours}, statuses: {cloudflare: cfPublished('in-sync')}}));
    await page.waitForSelector('[data-cf-view=synced]');
    await page.locator('summary', {hasText: /^Details$/}).click();
    await button(page, 'Your tours on Cloudflare…').click();
    await check(page, 'cf-50-tours', {view: 'tours', has: ['Your tours on Cloudflare', 'Tern Studio', '5 of 100 Workers used, 3 by tours from Studio', '1 tour needs the paid plan', 'Estimated: about $5 a month', 'Cloudflare does not tell Studio about visits', 'Harbour tour', 'This project', '6,480 files', '3 earlier versions kept', 'Taken down', 'Put it back online', 'See what Cloudflare charges ↗', 'Stop paying…']});
    await button(page, 'See what Cloudflare charges ↗').click();
    assert.equal((await page.evaluate(() => window.harness.calls.filter(c => c.call === 'openCloudflareDashboard'))).at(-1).args[0], 'billable-usage');
    const harbour = page.locator('.cf-tour', {hasText: 'Harbour tour'});
    await harbour.locator('button', {hasText: 'Take down…'}).click();
    await check(page, 'cf-51-take-down-confirm', {view: 'tours', has: ['Take "Harbour tour" off the internet?', 'stops working']});
    await page.locator('.cf-confirm button.primary').click();
    await page.waitForSelector('.cf-tour:has-text("Harbour tour") >> text=Put it back online');
    await check(page, 'cf-52-taken-down', {view: 'tours'});
    await page.locator('.cf-tour', {hasText: 'Harbour tour'}).locator('button', {hasText: 'Put it back online'}).click();
    await page.waitForSelector('.cf-tour:has-text("Harbour tour") >> text=Take down…');
    await page.locator('.cf-tour', {hasText: 'Mill yard'}).locator('button', {hasText: 'Delete earlier versions…'}).click();
    await check(page, 'cf-53-delete-versions-confirm', {view: 'tours', has: ['Delete the 9 earlier versions of "Mill yard"?']});
    await page.locator('.cf-confirm button', {hasText: 'Cancel'}).click();
    await page.locator('.cf-tour', {hasText: 'Mill yard'}).locator('button', {hasText: 'Delete completely…'}).click();
    await check(page, 'cf-54-delete-confirm', {view: 'tours', has: ['Delete "Mill yard" from Cloudflare?', 'Type mill-yard to confirm']});
    const yes = page.locator('.cf-confirm button.primary');
    assert.ok(await yes.isDisabled(), 'delete waits for the typed name');
    assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'INPUT', 'focus goes to the confirmation field');
    await page.keyboard.type('mill-yar');
    assert.ok(await yes.isDisabled());
    await page.keyboard.type('d');
    await yes.click();
    await page.waitForFunction(() => !document.querySelector('.publish-panel').innerText.includes('Mill yard'));
    const acted = await page.evaluate(() => window.harness.calls.filter(c => c.call === 'changeCloudflareTour').map(c => c.args));
    assert.deepEqual(acted.map(a => a[1]), ['take-down', 'online', 'delete']);
    assert.equal(acted[2][2].confirmName, 'mill-yard');
    await check(page, 'cf-55-after-delete', {view: 'tours'});
    await button(page, 'Stop paying…').click();
    await check(page, 'cf-56-stop-paying', {view: 'tours-pay', has: ['What only you can do in Cloudflare', 'Billing → Subscriptions → Workers Paid → Cancel', 'Taking a tour down stops visits at once', 'Open Cloudflare billing ↗', 'I have done this']});
    await button(page, 'Open Cloudflare billing ↗').click();
    assert.equal((await page.evaluate(() => window.harness.calls.filter(c => c.call === 'openCloudflareDashboard'))).at(-1).args[0], 'subscriptions');
    await button(page, 'I have done this').click();
    await page.waitForSelector('[data-cf-view=tours]');
    // Keyboard: Back returns to the tour, reachable by keyboard.
    await page.locator('[data-cf-view=tours] button', {hasText: 'Back'}).first().focus();
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-cf-view=synced]');
    await page.close(); }

  // Own address (plan CF12; README 5.3, K6, K12, K25 to K28, K57 to K62). Hostnames are example.com-style only.
  const details = async page => { await page.locator('summary', {hasText: /^Details$/}).click(); };
  { const page = await openCf(base({cloudflare: {connection: connected(), own: {zones: ['example.com'], pendingReads: 1}}, statuses: {cloudflare: cfPublished('in-sync', {workersAddress: addr('harbour-tour')})}}));
    await page.waitForSelector('[data-cf-view=synced]');
    await details(page);
    await button(page, 'Use your own address…').click();
    await check(page, 'cf-80-own-dialog', {view: 'own-address', primary: 'Use this address', has: ['Use your own address', 'For example tour.example.com. The domain has to be managed by Cloudflare in this account.', 'Address', 'Cancel']});
    assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'INPUT', 'focus goes to the address field');
    // Not an address (K62), then a domain not in the account (K26).
    await page.keyboard.type('https://tour.example.com/x');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-cf-answer=not-valid]');
    await check(page, 'cf-81-own-not-valid', {view: 'own-address', has: ['Type an address like tour.example.com.']});
    await page.locator('[data-cf-view=own-address] input').fill('tour.example.org');
    await button(page, 'Use this address').click();
    await page.waitForSelector('[data-cf-answer=not-in-account]');
    await check(page, 'cf-82-own-not-in-account', {view: 'own-address', has: ['example.org is not in this Cloudflare account. An address of your own has to belong to a domain that Cloudflare manages.', 'Add the domain in Cloudflare ↗', 'or leave this empty and keep the link you have.']});
    await button(page, 'Add the domain in Cloudflare ↗').click();
    assert.equal((await page.evaluate(() => window.harness.calls.filter(c => c.call === 'openCloudflareDashboard'))).at(-1).args[0], 'add-domain');
    // Attach: the pending line (K25) with Check again, the own address as the link row.
    await page.locator('[data-cf-view=own-address] input').fill('Tour.Example.com');
    await button(page, 'Use this address').click();
    await page.waitForSelector('[data-cf-own-pending]');
    await check(page, 'cf-83-own-pending', {view: 'synced', has: ['Online. Your own address is not ready yet', 'Cloudflare is setting up tour.example.com, which can take a few minutes. The tour already works at ' + addr('harbour-tour') + '.', 'Check again', 'https://tour.example.com/']});
    await button(page, 'Check again').click();
    await page.waitForFunction(() => !document.querySelector('[data-cf-own-pending]'));
    await details(page).catch(() => {});
    if (!(await page.locator('[data-cf-own-row]').isVisible())) await page.locator('summary', {hasText: /^Details$/}).click();
    await check(page, 'cf-84-own-ready', {view: 'synced', has: ['https://tour.example.com/', 'tour.example.com', 'Change…', 'Remove…'], not: ['not ready yet']});
    await button(page, 'Copy link').click();
    assert.deepEqual(await page.evaluate(() => window.harness.copied), ['https://tour.example.com/'], 'the link copied is the own address');
    await button(page, 'Open tour').click();
    assert.ok((await page.evaluate(() => window.harness.opened)).includes('https://tour.example.com/'));
    // Change: the dialog replaces the shown one.
    await button(page, 'Change…').click();
    await page.locator('[data-cf-view=own-address] input').fill('harbour.example.com');
    await button(page, 'Use this address').click();
    await page.waitForSelector('[data-cf-view=synced]');
    const set = await page.evaluate(() => window.harness.calls.filter(c => c.call === 'setCloudflareOwnAddress').map(c => c.args[0]));
    assert.deepEqual(set.at(-1), {address: 'harbour.example.com', replace: 'tour.example.com'});
    // Remove (K57): the certificate stays; the workers.dev address is the link again.
    if (!(await page.locator('[data-cf-own-row]').first().isVisible())) await page.locator('summary', {hasText: /^Details$/}).click();
    await button(page, 'Remove…').click();
    await check(page, 'cf-85-own-remove-confirm', {view: 'confirm', has: ['Remove harbour.example.com from this tour?', "Links to harbour.example.com stop working. The tour's link is " + addr('harbour-tour') + ' again.', 'Cloudflare keeps the certificate it made for harbour.example.com until you delete it: SSL/TLS → Edge Certificates.']});
    await page.locator('[data-cf-view=confirm] button.primary').click();
    await page.waitForFunction(() => !document.querySelector('.publish-panel').innerText.includes('harbour.example.com'));
    await check(page, 'cf-86-own-removed', {view: 'synced', has: [addr('harbour-tour')], not: ['example.com/']});
    await button(page, 'Copy link').click();
    assert.equal((await page.evaluate(() => window.harness.copied)).at(-1), addr('harbour-tour'));
    await page.close(); }
  // Already used for something else (K27).
  { const page = await openCf(base({cloudflare: {connection: connected(), own: {inUse: ['shop.example.com']}}, statuses: {cloudflare: cfPublished('in-sync', {workersAddress: addr('harbour-tour')})}}));
    await page.waitForSelector('[data-cf-view=synced]');
    await details(page);
    await button(page, 'Use your own address…').click();
    await page.locator('[data-cf-view=own-address] input').fill('shop.example.com');
    await button(page, 'Use this address').click();
    await page.waitForSelector('[data-cf-answer=in-use]');
    await check(page, 'cf-87-own-in-use', {view: 'own-address', has: ['shop.example.com is already used for something else in Cloudflare. Choose a different address, or remove the other use in Cloudflare first.']});
    await button(page, 'Cancel').click();
    await page.waitForSelector('[data-cf-view=synced]');
    await page.close(); }
  // Cloudflare refuses the token (403): K71 names no permission; Cloudflare's answer under Technical details; token page and Connect again.
  { const page = await openCf(base({cloudflare: {connection: connected(), own: {refused: true}}, statuses: {cloudflare: cfPublished('in-sync', {workersAddress: addr('harbour-tour')})}}));
    await page.waitForSelector('[data-cf-view=synced]');
    await details(page);
    await button(page, 'Use your own address…').click();
    await page.locator('[data-cf-view=own-address] input').fill('tour.example.com');
    await button(page, 'Use this address').click();
    await page.waitForSelector('[data-cf-answer=not-allowed]');
    await check(page, 'cf-88-own-token-lacks', {view: 'own-address', has: ["This token is not allowed to add or remove this address. Cloudflare's own answer is under Technical details. If you change the token in Cloudflare or create a new one, connect again.", 'Technical details', 'Open Cloudflare to create a token ↗', 'Connect again'], not: ['Workers Routes', 'Missing:']});
    await button(page, 'Open Cloudflare to create a token ↗').click();
    assert.ok((await calls(page)).includes('openCloudflareTokenPage'));
    await button(page, 'Connect again').click();
    await check(page, 'cf-89-own-connect-again', {view: 'connect'});
    await page.close(); }
  // Your tours on Cloudflare with an own address: it is the tour's link; take down names both addresses, put back
  // online says what could not be attached again (K61), delete completely says the certificate stays (K60).
  { const ownTours = {...tours, tours: tours.tours.map(t => t.name === 'harbour-tour' ? {...t, ownAddresses: ['tour.example.com']} : t)};
    const page = await openCf(base({cloudflare: {connection: connected(), tours: ownTours, own: {inUse: ['tour.example.com']}}, statuses: {cloudflare: cfPublished('in-sync', {workersAddress: addr('harbour-tour'), links: [{kind: 'web', address: 'https://tour.example.com/', button: 'copy-link'}], ownAddresses: [{hostname: 'tour.example.com', ready: true}]})}}));
    await page.waitForSelector('[data-cf-view=synced]');
    await details(page);
    await button(page, 'Your tours on Cloudflare…').click();
    await check(page, 'cf-90-tours-own', {view: 'tours', has: ['https://tour.example.com/', 'This project']});
    const harbour = page.locator('.cf-tour', {hasText: 'Harbour tour'});
    await harbour.locator('button', {hasText: 'Delete completely…'}).click();
    await check(page, 'cf-91-delete-own-certificate', {view: 'tours', has: ['tour.example.com is removed from the tour too. Cloudflare keeps the certificate it made for it until you delete it: SSL/TLS → Edge Certificates.']});
    await page.locator('.cf-confirm button', {hasText: 'Cancel'}).click();
    await harbour.locator('button', {hasText: 'Take down…'}).click();
    await check(page, 'cf-92-take-down-own', {view: 'tours', has: [addr('harbour-tour') + ' and tour.example.com stop working.']});
    await page.locator('.cf-confirm button.primary').click();
    await page.waitForSelector('.cf-tour:has-text("Harbour tour") >> text=Put it back online');
    await page.locator('.cf-tour', {hasText: 'Harbour tour'}).locator('button', {hasText: 'Put it back online'}).click();
    await page.waitForSelector('[data-cf-not-back]');
    await check(page, 'cf-93-online-own-not-back', {view: 'tours', has: ['The tour is online again at ' + addr('harbour-tour') + '. Studio could not attach tour.example.com again; you can add it under Details.']});
    await page.close(); }

  // A new name (issue #51; README 6.5 and 16.6, K63 to K68): Change the name… publishes the tour again as a new site.
  const openRename = async page => {
    if (!(await page.locator('[data-cf-workers-row]').first().isVisible())) await page.locator('summary', {hasText: /^Details$/}).click();
    await button(page, 'Change the name…').click();
    await page.waitForSelector('[data-cf-view=new-name]');
  };
  { const page = await openCf(base({cloudflare: {connection: connected()}, statuses: {cloudflare: cfPublished('in-sync', {workersAddress: addr('harbour-tour'), size: {bytes: 4.2e9, hostedFiles: 0, hostedBytes: 0, files: 6482, storageBytes: 3e9}})}}));
    await page.waitForSelector('[data-cf-view=synced]');
    await openRename(page);
    assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'INPUT', 'focus goes to the name field');
    await check(page, 'cf-100-new-name-dialog', {view: 'new-name', primary: 'Publish under the new name', has: ['Change the name in the web address', 'Cloudflare cannot rename a site. Studio publishes this tour again under the new name, as a new site.',
      'The old link, ' + addr('harbour-tour') + ', stops working when the old site is removed. So does every link, QR code and bookmark to it.', 'Only an address on your own domain keeps working when the name changes.', 'Studio sends 3 GB of large files again, to new storage for the new name.', 'Name in the web address']});
    assert.ok(await page.locator('[data-cf-view=new-name] button.primary').isDisabled(), 'nothing to publish before a new name');
    await page.keyboard.type('Harbour Walk');
    await page.waitForSelector('[data-cf-view=new-name] [role=alert]');
    await check(page, 'cf-101-new-name-rule', {view: 'new-name', has: ['Use small letters, numbers and hyphens, 63 at most.']});
    await page.locator('[data-cf-view=new-name] input').fill('harbour-walk');
    await page.waitForSelector('[data-cf-name-state=free]');
    await check(page, 'cf-102-new-name-free', {view: 'new-name', has: [addr('harbour-walk') + ' is free. Studio will create it.']});
    await button(page, 'Publish under the new name').click();
    await page.waitForSelector('[data-cf-old-site]');
    const sent = (await page.evaluate(() => window.harness.calls.filter(c => c.call === 'publishNow').map(c => c.args[0]))).at(-1);
    assert.deepEqual([sent.setup.name, sent.confirm], ['harbour-walk', ['new-name']]);
    await check(page, 'cf-103-old-site-question', {view: 'synced', has: [addr('harbour-walk'), 'The old site is still online', addr('harbour-tour') + ' still shows the tour.', 'Remove: the old site is deleted completely, with its earlier versions. Its link stops working.',
      'Keep both: the old link keeps working. It counts as a second site; you can remove it later from Your tours on Cloudflare.', 'Remove the old site', 'Keep both for now']});
    await button(page, 'Remove the old site').click();
    await page.waitForSelector('[data-cf-old-note]');
    await check(page, 'cf-104-old-site-removed', {view: 'synced', has: ['The old site was removed.'], not: ['The old site is still online']});
    assert.deepEqual((await page.evaluate(() => window.harness.calls.filter(c => c.call === 'changeCloudflareOldSite').map(c => c.args[0]))), ['remove']);
    await page.close(); }
  // Name taken by something else: refused as in first setup.
  { const page = await openCf(base({cloudflare: {connection: connected()}, cloudflareName: {state: 'holds-something-else'}, statuses: {cloudflare: cfPublished('in-sync', {workersAddress: addr('harbour-tour')})}}));
    await page.waitForSelector('[data-cf-view=synced]');
    await openRename(page);
    await page.locator('[data-cf-view=new-name] input').fill('shop');
    await page.waitForSelector('[data-cf-name-state=holds-something-else]');
    await check(page, 'cf-105-new-name-taken', {view: 'new-name', has: ['That name is already used for something else in this Cloudflare account. Choose another name.']});
    assert.ok(await page.locator('[data-cf-view=new-name] button.primary').isDisabled());
    await button(page, 'Cancel').click();
    await page.waitForSelector('[data-cf-view=synced]');
    await page.close(); }
  // With an own address: it moves; one that does not move is named with Move it now; Keep both; the old site refused at delete.
  { const page = await openCf(base({cloudflare: {connection: connected(), own: {stuck: ['shop.example.com'], oldRefused: true}}, statuses: {cloudflare: cfPublished('in-sync', {workersAddress: addr('harbour-tour'),
      links: [{kind: 'web', address: 'https://tour.example.com/', button: 'copy-link'}], ownAddresses: [{hostname: 'tour.example.com', ready: true}, {hostname: 'shop.example.com', ready: true}]})}}));
    await page.waitForSelector('[data-cf-view=synced]');
    await openRename(page);
    await check(page, 'cf-106-new-name-own', {view: 'new-name', has: ['tour.example.com, shop.example.com move to the new site and keep working.'], not: ['Studio sends']});
    await page.locator('[data-cf-view=new-name] input').fill('harbour-walk');
    await page.waitForSelector('[data-cf-name-state=free]');
    await button(page, 'Publish under the new name').click();
    await page.waitForSelector('[data-cf-old-left]');
    await check(page, 'cf-107-own-left-on-old', {view: 'synced', has: ['https://tour.example.com/', 'shop.example.com is still on the old site at ' + addr('harbour-tour') + '. Studio could not move it to the new site.', 'Move it now'], not: ['Remove the old site']});
    await button(page, 'Move it now').click();
    await page.waitForSelector('[data-cf-old-site]');
    await button(page, 'Remove the old site').click();
    await page.waitForSelector('[data-cf-old-note]');
    await check(page, 'cf-108-old-site-refused', {view: 'synced', has: ['Studio did not remove ' + addr('harbour-tour') + ": it no longer carries this tour's marks. Remove it in Cloudflare if you no longer need it."]});
    await page.close(); }
  { const page = await openCf(base({cloudflare: {connection: connected(), own: {oldFails: true}}, statuses: {cloudflare: cfPublished('in-sync', {workersAddress: addr('harbour-tour')})}}));
    await page.waitForSelector('[data-cf-view=synced]');
    await openRename(page);
    await page.locator('[data-cf-view=new-name] input').fill('harbour-walk');
    await page.waitForSelector('[data-cf-name-state=free]');
    await button(page, 'Publish under the new name').click();
    await page.waitForSelector('[data-cf-old-site]');
    await button(page, 'Remove the old site').click();
    await page.waitForSelector('[data-cf-old-note]');
    await check(page, 'cf-109-old-site-not-removed', {view: 'synced', has: ['Studio could not remove the old site. It is still online at ' + addr('harbour-tour') + '.', 'Try again', 'The old site is still online']});
    await button(page, 'Keep both for now').click();
    await page.waitForFunction(() => !document.querySelector('[data-cf-old-site]'));
    await check(page, 'cf-110-kept-both', {view: 'synced', not: ['The old site is still online']});
    await page.close(); }
  // A new name noted and not finished (K69): never "up to date"; Check again, finish, or remove the unfinished site.
  const renaming = {name: 'harbour-walk', address: addr('harbour-walk')};
  { const page = await openCf(base({cloudflare: {connection: connected()}, statuses: {cloudflare: cfPublished('in-sync', {workersAddress: addr('harbour-tour'), renaming})}}));
    await check(page, 'cf-111-name-unfinished', {view: 'name-unfinished', primary: 'Publish under the new name', has: ['The name change is not finished', 'Studio has not finished publishing the tour at ' + addr('harbour-walk') + '. It is still online at ' + addr('harbour-tour') + '.', 'Check again', 'Remove the unfinished site'], not: ['Online and up to date']});
    await button(page, 'Check again').click();
    await page.waitForSelector('[data-cf-view=name-unfinished]');
    assert.ok((await calls(page)).includes('checkPublishedAgain'));
    await button(page, 'Remove the unfinished site').click();
    await page.waitForSelector('[data-cf-view=synced]');
    await check(page, 'cf-112-name-unfinished-dropped', {view: 'synced', has: [addr('harbour-tour')], not: ['The name change is not finished']});
    await page.close(); }
  { const page = await openCf(base({cloudflare: {connection: connected(), own: {renameShows: true}}, statuses: {cloudflare: cfPublished('in-sync', {workersAddress: addr('harbour-tour'), renaming})}}));
    await page.waitForSelector('[data-cf-view=name-unfinished]');
    await button(page, 'Check again').click();
    await page.waitForSelector('[data-cf-old-site]');
    await check(page, 'cf-113-name-unfinished-shows', {view: 'synced', has: [addr('harbour-walk'), 'The old site is still online', addr('harbour-tour') + ' still shows the tour.']});
    // Another name change while that old site is undecided: the dialog says it stays online and where it is listed (K70).
    await openRename(page);
    await check(page, 'cf-114-new-name-old-undecided', {view: 'new-name', has: [addr('harbour-tour') + ' stays online and is listed under Your tours on Cloudflare, where you can remove it.']});
    await page.close(); }
  { const page = await openCf(base({cloudflare: {connection: connected()}, statuses: {cloudflare: cfPublished('in-sync', {workersAddress: addr('harbour-tour'), renaming})}}));
    await page.waitForSelector('[data-cf-view=name-unfinished]');
    await button(page, 'Publish under the new name').click();
    await page.waitForSelector('[data-cf-old-site]');
    const sent = (await page.evaluate(() => window.harness.calls.filter(c => c.call === 'publishNow').map(c => c.args[0]))).at(-1);
    assert.deepEqual([sent.setup.name, sent.confirm], ['harbour-walk', ['new-name']]);
    await page.close(); }
}
