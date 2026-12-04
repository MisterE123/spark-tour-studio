import test from 'node:test';
import assert from 'node:assert/strict';
import {scenePreview,scenePicture,scenePictureUrl} from '../shared/viewpoints.mjs';
import {tourDirectory} from '../shared/tour-directory.mjs';

const entry = {id: 'start', thumbnail: 'entry.jpg'};
const hidden = {id: 'hidden', listed: false, thumbnail: 'hidden.jpg'};
const scene = {entry: 'start', viewpoints: [hidden, {id: 'other', thumbnail: 'other.jpg'}, entry]};

test('scene cards prefer a custom or legacy thumbnail', () => {
 for (const thumbnailMode of ['custom', undefined]) {
  assert.equal(scenePreview({...scene, thumbnailMode, thumbnail: 'chosen.jpg'}), 'chosen.jpg');
 }
 // Custom chosen but no file picked: the starting view's picture, as for any scene without its own.
 assert.equal(scenePreview({...scene, thumbnailMode: 'custom', thumbnail: ''}), 'entry.jpg');
});

test('scene cards use the starting view (listed or not), then the first listed picture, then no picture', () => {
 assert.equal(scenePreview({...scene, thumbnailMode: 'starting-view'}), 'entry.jpg');
 // The visitor arrives at the starting view, so its picture is shown even when the view is not listed (issue #44).
 assert.equal(scenePreview({...scene, entry: 'hidden'}), 'hidden.jpg');
 assert.equal(scenePreview({...scene, entry: 'hidden', viewpoints: [{...hidden, thumbnail: undefined}, {id: 'other', thumbnail: 'other.jpg'}]}), 'other.jpg');
 assert.equal(scenePreview({...scene, viewpoints: [{id: 'start'}, hidden, {id: 'end', thumbnail: 'end.jpg'}]}), 'end.jpg');
 assert.equal(scenePreview({...scene, viewpoints: [hidden]}), '');
 assert.equal(scenePreview({...scene, viewpoints: []}), '');
});

test('every visitor surface resolves one scene picture against the tour base', () => {
 const base = 'https://example.org/tours/seven/';
 assert.equal(scenePictureUrl({...scene, thumbnailMode: 'custom', thumbnail: './media/old%20place/a.png'}, base), base + 'media/old%20place/a.png');
 assert.equal(scenePictureUrl({...scene, thumbnailMode: 'starting-view', viewpoints: [{id: 'start', thumbnail: 'data:image/png;base64,AA=='}]}, base), 'data:image/png;base64,AA==');
 assert.equal(scenePictureUrl({...scene, viewpoints: []}, base), '');
 assert.equal(scenePicture(undefined), '');
 const project = {scenes: [{id: 'a', name: 'A', hotspots: [], ...scene, entry: 'hidden'}], pages: []};
 assert.equal(tourDirectory(project).find(entry => entry.kind === 'scene').thumbnail, scenePicture(project.scenes[0]));
});
