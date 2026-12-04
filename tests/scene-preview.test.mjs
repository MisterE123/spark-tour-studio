import test from 'node:test';
import assert from 'node:assert/strict';
import {scenePreview} from '../shared/viewpoints.mjs';

const entry = {id: 'start', thumbnail: 'entry.jpg'};
const hidden = {id: 'hidden', listed: false, thumbnail: 'hidden.jpg'};
const scene = {entry: 'start', viewpoints: [hidden, {id: 'other', thumbnail: 'other.jpg'}, entry]};

test('scene cards prefer a custom or legacy thumbnail', () => {
 for (const thumbnailMode of ['custom', undefined]) {
  assert.equal(scenePreview({...scene, thumbnailMode, thumbnail: 'chosen.jpg'}), 'chosen.jpg');
 }
 assert.equal(scenePreview({...scene, thumbnailMode: 'custom', thumbnail: ''}), 'other.jpg');
});

test('scene cards use the listed entry, then the first listed picture, then no picture', () => {
 assert.equal(scenePreview({...scene, thumbnailMode: 'starting-view'}), 'entry.jpg');
 assert.equal(scenePreview({...scene, entry: 'hidden'}), 'other.jpg');
 assert.equal(scenePreview({...scene, viewpoints: [{id: 'start'}, hidden, {id: 'end', thumbnail: 'end.jpg'}]}), 'end.jpg');
 assert.equal(scenePreview({...scene, viewpoints: [hidden]}), '');
 assert.equal(scenePreview({...scene, viewpoints: []}), '');
});
