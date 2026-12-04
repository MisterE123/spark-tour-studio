// Walks the publish panel (src/publish-panel.tsx) on the stand-in bridge: every README 5.6 state for each destination, every problem
// code, and the main flows. Pictures go to test-output/publish-panel-<time>/ (or $SPARK_PANEL_PICTURES).
//   node scripts/publish-panel-check.mjs        (Chromium; set SPARK_BROWSER_CHANNEL=chrome|msedge to use an installed browser)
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
const channel = process.env.SPARK_BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined);
const browser = await chromium.launch({channel, args: ['--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist']});
const errors = [];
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
const states = ['never', 'in-sync', 'changes', 'earlier-published', 'folder-missing', 'not-set-up-here', 'updated-elsewhere', 'sign-in-needed'];
const names = {local: 'local', github: 'github', cloudflare: 'cloudflare'};
const summary = {};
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
  await page.locator('summary', {hasText: 'Details'}).click();
  await shot(page, 'github-details');
  await page.close();
}
// Keyboard: Escape closes when idle; small window scrolls inside itself and the last line is reachable.
{
  const page = await open({current: 'github', statuses: {github: {...published('github'), state: 'in-sync'}}, versions: {github: versions('github')}}, {width: 1050, height: 700});
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => window.harness.closed), 1);
  await page.locator('summary', {hasText: 'Details'}).click();
  const fits = await page.evaluate(() => { const scroll = document.querySelector('.publish-scroll'), box = document.querySelector('.publish-panel').getBoundingClientRect(); scroll.scrollTop = scroll.scrollHeight;
    const last = [...scroll.querySelectorAll('*')].pop().getBoundingClientRect(); return {inside: box.bottom <= innerHeight + 1, reachable: last.bottom <= scroll.getBoundingClientRect().bottom + 1}; });
  assert.ok(fits.inside && fits.reachable, 'panel scrolls inside itself at 1050 x 700');
  await shot(page, 'github-small-window');
  await page.close();
}
await browser.close();
await server.close();
await fs.writeFile(path.join(out, 'headlines.json'), JSON.stringify(summary, null, 1));
assert.deepEqual(errors, [], 'no page errors');
console.log('publish panel check ok:', Object.keys(summary).length, 'states; pictures in', out);