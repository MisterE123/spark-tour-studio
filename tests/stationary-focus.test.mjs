import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { StationaryFocus } from '../src/rendering/radix/sog/stationary-focus.ts';
import { StereoCoverage } from '../src/rendering/radix/sog/stereo-coverage.ts';

test('stationary painting finishes the foreground at screen center and around it before cheaper peripheral regions', () => {
  const camera = new PerspectiveCamera(90, 1, .1, 100);
  camera.updateMatrixWorld();
  const coverage = new StereoCoverage(), world = new Matrix4(), origin = new Vector3();
  const focus = new StationaryFocus();
  const boxes = new Float32Array([
    .9, -.05, -2, 1.0, .05, -1.7,     // nearer, but far off-axis
    -.2, -.2, -8, .2, .2, -7.5,       // center surface
    -.2, -.2, -16, .2, .2, -15.5,     // same ray, behind it
    1.1, -.15, -8, 1.35, .15, -7.5,   // immediate neighbor of center
  ]);
  const shown = new Int8Array([1,0,2,1]); // the center is already at L0
  coverage.update([camera], world);
  focus.update(boxes, shown, origin, camera, world, coverage);
  assert.deepEqual([...shown].map((_, i) => focus.band(i)), [3,0,3,1]);
  camera.lookAt(.95, 0, -1.85);
  camera.updateMatrixWorld();
  coverage.update([camera], world);
  focus.update(boxes, shown, origin, camera, world, coverage);
  assert.equal(focus.band(0), 0);
  assert.notEqual(focus.band(1), 0);
});
