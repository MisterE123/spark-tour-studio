import assert from 'node:assert/strict';
import test from 'node:test';
import {Matrix4, PerspectiveCamera} from 'three';
import {captureVisibilityEyes, GpuVisibilitySnapshot} from '../src/rendering/radix/sog/gpu-visibility-snapshot.ts';

const width = 16, height = 12, cells = width * height;
const world = new Matrix4();
const scope = {};
const floatBits = new DataView(new ArrayBuffer(4));

function code(depth) {
  floatBits.setFloat32(0, depth);
  return 1 + Math.ceil((floatBits.getUint32(0) - (113 << 23)) / 4096);
}

function camera(x = 0) {
  const eye = new PerspectiveCamera(50, 4/3, .02, 1000);
  eye.position.x = x;
  eye.updateMatrixWorld();
  return eye;
}

test('front evidence and stereo occlusion represent different levels of certainty', () => {
  const eyes = [camera(-.033), camera(.033)];
  const packed = new Uint32Array(cells * eyes.length).fill(code(4) | code(4) << 16);
  const front = [-.2, -.2, -4.2, .2, .2, -3.8];
  const rear = [-.2, -.2, -8.2, .2, .2, -7.8];
  const snapshot = new GpuVisibilitySnapshot(captureVisibilityEyes(eyes), scope, 100, width, height, packed);
  const reusable = {};
  const evidence = snapshot.evidence(front, 0, world, reusable);
  assert.equal(evidence, reusable);
  assert.ok(evidence.frontScore > .8, JSON.stringify(evidence));
  const broad = snapshot.evidence([-.2, -.2, -8, .2, .2, -2], 0, world);
  assert.ok(evidence.centerScore > .15 && evidence.centerScore > 2 * broad.centerScore);
  assert.ok(evidence.frontTiles > 0);
  assert.equal(evidence.validTiles, evidence.testedTiles);
  assert.equal(snapshot.classifyLeaf(front, 0, world), 'visible');
  assert.equal(snapshot.classifyLeaf(rear, 0, world), 'occluded');
  assert.ok(snapshot.isOccluded(rear, 0, world));

  packed.fill(code(4), cells);
  const openRightEye = new GpuVisibilitySnapshot(captureVisibilityEyes(eyes), scope, 100, width, height, packed);
  assert.equal(openRightEye.classifyLeaf(rear, 0, world), 'unknown');
  assert.equal(openRightEye.isOccluded(rear, 0, world), false);
  assert.equal(openRightEye.classifyLeaf(front, 0, world), 'visible');

  const crossingEye = [-.2, -.2, -.2, .2, .2, .2];
  const edge = [4.6, -.2, -8.2, 5.1, .2, -7.8];
  assert.equal(snapshot.isOccluded(crossingEye, 0, world), false);
  assert.equal(snapshot.isOccluded(edge, 0, world), false);
  assert.equal(snapshot.isOccluded(rear, 0, new Matrix4().makeTranslation(0, 0, 4)), false);
});

test('a fresh scope and bounded camera pose are required for reuse', () => {
  const eyes = [camera()];
  const snapshot = new GpuVisibilitySnapshot(captureVisibilityEyes(eyes), scope, 100, width, height, new Uint32Array(cells));
  assert.ok(snapshot.matches(eyes, scope, .00025, .02));
  assert.ok(!snapshot.matches(eyes, {}, .00025, .02));
  eyes[0].position.x = .0002;
  eyes[0].updateMatrixWorld();
  assert.ok(snapshot.matches(eyes, scope, .00025, .02));
  eyes[0].position.x = .0003;
  eyes[0].updateMatrixWorld();
  assert.ok(!snapshot.matches(eyes, scope, .00025, .02));
  eyes[0].position.x = 0;
  eyes[0].rotation.y = .03 * Math.PI / 180;
  eyes[0].updateMatrixWorld();
  assert.ok(!snapshot.matches(eyes, scope, .00025, .02));
  eyes[0].rotation.y = 0;
  eyes[0].updateMatrixWorld();
  eyes[0].fov++;
  eyes[0].updateProjectionMatrix();
  assert.ok(!snapshot.matches(eyes, scope, .00025, .02));
});

test('measured central witnesses support eye-straddling boxes without granting rear coverage', () => {
  const eye = camera();
  const central = [camera(-.033), camera(.033)];
  const covered = new Uint32Array(cells * central.length).fill(code(4) | code(4) << 16);
  const snapshot = new GpuVisibilitySnapshot(captureVisibilityEyes(central), scope, 100, width, height, covered);
  const straddling = [-.5,-.35,-4.25,.5,.35,.2];
  const behind = [-.5,-.35,-8,.5,.35,-6];
  assert.equal(snapshot.crossesEyePlane(straddling,0,world),true);
  assert.equal(snapshot.crossesEyePlane(behind,0,world),false);
  assert.equal(snapshot.crossesEyePlane(straddling,0,new Matrix4().makeTranslation(0,0,-8)),false);
  assert.ok(snapshot.centerSupport(straddling, 0, world) > .1);
  assert.ok(snapshot.evidence(straddling, 0, world).centerScore > .1);
  assert.equal(snapshot.isOccluded(straddling, 0, world), false);
  assert.equal(snapshot.centerSupport(behind, 0, world), 0);
  assert.equal(snapshot.isOccluded(behind, 0, world), true);
  assert.equal(snapshot.centerSupport(straddling, 0, new Matrix4().makeTranslation(40, 0, 0)), 0);

  const sky = new GpuVisibilitySnapshot(captureVisibilityEyes([eye]), scope, 100, width, height, new Uint32Array(cells));
  assert.equal(sky.centerSupport(straddling, 0, world), 0);
  assert.equal(sky.evidence(straddling, 0, world).centerScore, 0);
});
