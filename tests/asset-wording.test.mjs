import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {assetGroups, assetMenuNotes, assetText, assetWording, fillAsset, formatSize} from '../src/asset-text.ts';
import {SIDE_BY_SIDE_REFUSAL} from '../shared/stereo-preview.mjs';

// README section 8: every table row whose first cell is an ID. The text is the last column, except in
// 8.3 (the asset menu), where it is the Item column and the last column is the shortcut or note.
const section = readFileSync(new URL('../specs/assets/README.md', import.meta.url), 'utf8')
  .split(/^## 8\. Wording/m)[1].split(/^## 9\./m)[0];
const strings = {};
const notes = {};
let column = 2;
for (const line of section.split(/\r?\n/)) {
  if (!line.startsWith('| ')) continue;
  const cells = line.split('|').slice(1, -1).map(cell => cell.trim());
  if (cells[0] === 'ID') { column = cells[1] === 'Item' ? 1 : 2; continue; }
  if (!/^[A-Z]\d+$/.test(cells[0])) continue;
  strings[cells[0]] = cells[column].replaceAll('**', '');
  if (column === 1) notes[cells[0]] = cells[2];
}

test('every ID of README section 8 is in assetWording, exactly as written', () => {
  assert.ok(Object.keys(strings).length >= 112, 'the README table was read');
  assert.deepEqual({...assetWording}, strings);
  assert.deepEqual({...assetMenuNotes}, notes);
});

// Every string a person sees: the README entries and every leaf of assetText, functions called with
// invented values.
const samples = {
  name: 'Harbour lens', scene: 'Harbour Gate', label: 'The lens', folder: 'E:\\Scans', place: 'Harbour Gate › Scene sound',
  fileName: 'lens', next: 'Fish Market Hall', where: 'In the project folder', kind: 'Object', group: 'objects',
  size: '38.4 MB', usedBy: 'Used by Harbour Gate',
  n: 2, shown: 3, total: 7, number: 4, bytes: 38_400_000, percent: 62, views: 9, bubbles: 3, others: 2,
  expanded: true, state: {start: true, missing: true}, links: [{scene: 'Harbour Gate', label: 'To the market'}],
};
const params = fn => (/^\(([^)]*)\)/.exec(fn.toString())?.[1] ?? '').split(',').map(p => p.trim().split(/[\s=]/)[0]).filter(Boolean);
function leaves(value, path = 'assetText') {
  if (typeof value === 'string') return [[path, value]];
  if (typeof value === 'function') {
    if (/remove\.line/.test(path)) return [[path, value('object', samples.place)]];
    return [[path, value(...params(value).map(p => {
      assert.ok(p in samples, `${path}: no sample for ${p}`);
      return samples[p];
    }))]];
  }
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([key, v]) => leaves(v, `${path}.${key}`));
  return [];
}
const shown = leaves(assetText);

test('every piece of assetText is a non-empty string without unfilled values', () => {
  assert.ok(shown.length > 150, `${shown.length} strings`);
  for (const [path, text] of shown) {
    assert.equal(typeof text, 'string', path);
    assert.ok(text.trim(), `${path} is empty`);
    assert.doesNotMatch(text, /[{}]|undefined|NaN|\*\*/, path);
  }
});

test('plain words: no splat, URL, path or asset outside the documented places', () => {
  // README 8 rules: "asset" only in the tab, the inspector tab, "Search assets", the count and "Show in Assets"
  // (A1, A2, A3, A10, A51, F10). The README's own table also uses it in the inspector's eyebrow and empty
  // sentence (A17, A18), the no-match line (A14), the empty list (A50) and the Delete scene note that points
  // at the tab (D8); those are allowed as written.
  const assetAllowed = new Set(['A1', 'A2', 'A3', 'A10', 'A14', 'A17', 'A18', 'A50', 'A51', 'F10', 'D8']);
  for (const [id, text] of Object.entries(assetWording)) {
    assert.doesNotMatch(text.replace(/Background splats?/g, ''), /splat/i, `${id}: "splat" only for background splats`);
    assert.doesNotMatch(text, /\bURL\b/, id);
    assert.doesNotMatch(text, /\bpaths?\b/i, id);
    if (!assetAllowed.has(id)) assert.doesNotMatch(text, /asset/i, `${id} says "asset"`);
  }
  const allowed = [...assetAllowed].flatMap(id => assetWording[id].split(' · '))
    .map(text => new RegExp(text.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{[^}]*\}/g, '.*')));
  for (const [path, text] of shown) {
    assert.doesNotMatch(text.replace(/Background splats?/gi, ''), /splat/i, path);
    assert.doesNotMatch(text, /\bURL\b|\bpaths?\b/i, path);
    if (/asset/i.test(text)) assert.ok(allowed.some(re => re.test(text)), `${path}: "${text}"`);
  }
});

test('sizes: KB, MB or GB with at most one decimal, in publishing\'s decimal units', () => {
  assert.equal(formatSize(38_400_000), '38.4 MB');
  assert.equal(formatSize(38_449_999), '38.4 MB');
  assert.equal(formatSize(148_000_000), '148 MB');
  assert.equal(formatSize(2_350_000_000), '2.4 GB');
  assert.equal(formatSize(512_000), '512 KB');
  assert.equal(formatSize(200), '1 KB');
  assert.equal(formatSize(0), '0 KB');
  assert.equal(formatSize(999_999), '1 MB');
  assert.equal(formatSize(999_990_000), '1 GB');
  assert.equal(formatSize(null), '');
  assert.equal(formatSize(-1), '');
});

test('the pieces read as the README sentences', () => {
  const t = assetText;
  assert.equal(t.tab, 'Assets');
  assert.equal(t.chips.notUsed(2), 'Not used 2');
  assert.deepEqual(assetGroups.map(group => t.groups[group]), assetWording.A5.split(' · '));
  assert.equal(t.groupToggle('docs', 4, true), 'Pages and documents, 4, collapse');
  assert.equal(t.detail(38_400_000, 3), '38.4 MB · 3 places');
  assert.equal(t.detail(38_400_000, 1), '38.4 MB · 1 place');
  assert.equal(t.detail(null, 0), 'Not used');
  assert.equal(t.webDetail(2), 'On the web · 2 places');
  assert.equal(t.count(12, 40), '12 of 40 assets');
  assert.equal(t.more('Lighthouse lens'), 'More for Lighthouse lens');
  assert.equal(t.inspector.where.linked('E:\\Scans'), 'Linked from E:\\Scans');
  assert.equal(t.inspector.used(1), 'Used in 1 place.');
  assert.equal(t.inspector.used(3), 'Used in 3 places.');
  assert.equal(t.inspector.missing('E:\\Scans'), "Studio can't find this file. It was in E:\\Scans. Every place that uses it shows nothing until you find it.");
  assert.equal(t.inspector.findFile, 'Find file…');
  assert.equal(t.inspector.tooLarge(148_000_000), '148 MB is more than GitHub accepts (100 MB per file). Publishing to GitHub stops at this file. Use a smaller file, or publish with Cloudflare.');
  assert.equal(t.places.bubble('Lighthouse Gallery', 'The lens'), 'Lighthouse Gallery › Bubble “The lens”');
  assert.equal(t.places.viewSound('Ropewalk Workshop', 'The long walk'), 'Ropewalk Workshop › View “The long walk” › Sound');
  assert.equal(t.places.favicon, 'Branding › Browser icon');
  assert.equal(t.menu.reasons.web, 'This file is on the web');
  assert.equal(t.menu.reasons.undo, 'Undo can still bring this back. It can be deleted after you close the project.');
  assert.equal(t.messages.replaced('Lighthouse lens', 3), '“Lighthouse lens” replaced in 3 places. Undo puts the old file back.');
  assert.equal(t.messages.oldFile('lens'), 'lens (old file)');
  assert.equal(t.messages.clash('Image', 'Harbour at dawn'), 'Another image is already called “Harbour at dawn”.');
  assert.equal(t.messages.wrongKind('Object'), 'That is not an object. Choose an object file.');
  assert.equal(t.messages.wrongKind('Sound'), 'That is not a sound. Choose a sound file.');
  assert.equal(t.messages.deleted(2, 3_100_000), 'Deleted 2 files (3.1 MB) — they are in the Recycle Bin.');
  assert.equal(t.messages.missing(3), '3 files are missing.');
  assert.equal(t.remove.line('scenePicture', 'Harbour Gate › Scene picture'), "Harbour Gate › Scene picture: the scene uses its starting view's picture.");
  assert.equal(t.places.stereo('Harbour Gate'), 'Harbour Gate › 3D preview for VR');
  assert.equal(t.remove.line('stereo', 'Harbour Gate › 3D preview for VR'), "Harbour Gate › 3D preview for VR: VR cards show the scene's flat picture.");
  assert.equal(t.remove.line('link', 'Customs House › Bubble “Prices”'), 'Customs House › Bubble “Prices”: the link is removed; its text stays.');
  assert.equal(t.del.more(4), 'and 4 more');
  assert.equal(t.del.line('lens', 38_400_000), 'lens · 38.4 MB');
  assert.equal(t.del.confirm(3), 'Delete 3 files');
  assert.equal(t.del.confirm(1), 'Delete file');
  assert.equal(t.del.keep(3), 'Keep them');
  assert.equal(t.del.keep(1), 'Keep it');
  assert.equal(t.scenes.detail(9, 3), '9 views · 3 bubbles');
  assert.equal(t.scenes.detail(1, 0), '1 view · 0 bubbles');
  assert.equal(t.scenes.replacing(61.6), 'Replacing scene files · 62%');
  assert.equal(t.scenes.rowName(1, 'Harbour Gate', {start: true}), '1. Harbour Gate, start scene');
  assert.equal(t.scenes.rowName(4, 'Customs House', {missing: true}), '4. Customs House, scene files missing');
  assert.equal(t.scenes.menu.findFiles, 'Find scene files…');
  assert.equal(t.scenes.moved('Ropewalk', 2, 7), 'Moved “Ropewalk” to 2 of 7.');
  assert.equal(t.scenes.drag.cancelled('Ropewalk', 6), 'Cancelled; Ropewalk is back at 6.');
  assert.equal(t.scenes.filesHeading, 'Scene files');
  assert.equal(t.scenes.filesLine('harbour-gate.sog', 'Single-file SOG', 286_000_000, 'In the project folder'), 'harbour-gate.sog · Single-file SOG · 286 MB · In the project folder');
  assert.equal(t.deleteScene.sentence(9, 3), 'Its 9 views and 3 bubbles go with it.');
  assert.equal(t.deleteScene.sentence(1, 3), 'Its 1 view and 3 bubbles go with it.');
  assert.equal(t.deleteScene.sentence(2, 1), 'Its 2 views and 1 bubble go with it.');
  assert.equal(t.deleteScene.links([{scene: 'Harbour Gate', label: 'To the market'}, {scene: 'Ropewalk', label: 'Back'}]),
    '2 bubbles in other scenes lead here and will be removed: Harbour Gate › “To the market”, Ropewalk › “Back”.');
  assert.equal(t.field.empty('Object'), 'No object chosen');
  assert.equal(t.field.detail(38_400_000, 2), '38.4 MB · also used in 2 other places');
  assert.equal(t.field.detail(38_400_000, 1), '38.4 MB · also used in 1 other place');
  assert.equal(t.field.detail(38_400_000, 0), '38.4 MB');
  assert.equal(t.field.find('Image'), 'Find an image');
  assert.equal(t.field.row('lens', 38_400_000, 0), 'lens · 38.4 MB · Not used');
  assert.equal(t.field.addNew('Object'), 'Add a new object file…');
  assert.equal(t.field.labels.stereo, '3D preview for VR');
  assert.equal(t.field.stereo.none, 'None yet. Cards in VR show the flat thumbnail.');
  assert.equal(t.field.stereo.refused, SIDE_BY_SIDE_REFUSAL, 'the refusal is the sentence shared/stereo-preview.mjs gives');
  assert.equal(fillAsset('{n} and {n}', {n: [1, 2]}), '1 and 2');
});

test('the Scene files group and the reading state read as the README sentences', () => {
  const t = assetText;
  assert.equal(t.groups.scenes, 'Scene files');
  assert.equal(assetGroups[0], 'scenes');
  assert.equal(t.sceneFiles.streamed(5), 'Streamed SOG · 5 detail levels');
  assert.equal(t.sceneFiles.streamed(1), 'Streamed SOG · 1 detail level');
  assert.equal(t.sceneFiles.streamed(0), 'Streamed SOG');
  assert.equal(t.sceneFiles.usedBy('Harbour Gate', 1), 'Used by Harbour Gate');
  assert.equal(t.sceneFiles.usedBy('Harbour Gate', 2), 'Used by 2 scenes');
  assert.equal(t.sceneFiles.detail('Single-file SOG', '900 MB', 'Used by Harbour Gate'), 'Single-file SOG · 900 MB · Used by Harbour Gate');
  assert.equal(t.sceneFiles.collisionName('Harbour Gate'), 'Harbour Gate collision');
  assert.equal(t.reading.line, 'Reading file sizes…');
  assert.equal(t.reading.notUsed, 'Not used …');
  assert.equal(t.reading.retry, 'Try again');
});
