import { openGpu } from './paint-gpu.js';
import { fixture, groups, children, side, eyePose, reference, compare, stride } from './pose-live-scene.js';
import { setup } from './pose-live-gpu.js';

const poses = [
  { label: 'origin', x: 0, yaw: 0 },
  { label: 'yaw-positive', x: 0, yaw: 0.02 },
  { label: 'yaw-negative', x: 0, yaw: -0.02 },
  { label: 'return-from-yaw', x: 0, yaw: 0 },
  { label: 'shift-positive', x: 0.00025, yaw: 0 },
  { label: 'shift-negative', x: -0.00025, yaw: 0 },
  { label: 'return-from-shift', x: 0, yaw: 0 },
  { label: 'combined', x: 0.00025, yaw: 0.02 },
];
function assert(value, description) {
  if (!value) throw Error(description);
}
function depth(data, id, eye) {
  const k = id * stride;
  return eye.s * (data[k] - eye.x) + eye.c * (data[k + 2] - eye.z);
}
export async function run(repeats) {
  const gpu = await openGpu({ width: side, height: side }),
    source = fixture(),
    live = await setup(gpu, source);
  const pixels = () => Promise.all(live.eyes.map((e) => gpu.pixels(e.target)));
  const checks = [],
    samples = [],
    admission = [];
  const referenceTargets = live.eyes.map(() => gpu.target());
  let previousStageOrigin;
  for (const target of [0, groups / 2, groups]) {
    const verify = gpu.querySession();
    async function validateFrame(pose, label, admit = 0) {
      await verify.step(label, (enc, stamp) => {
        if (admit) live.admit(admit);
        live.encode(enc, stamp, pose);
      });
      const firstPixels = await pixels();
      const sorted = await Promise.all(live.eyes.map((e) => live.indices(e)));
      const refs = live.eyes.map((e, i) => {
        const view = eyePose(pose, e.offset);
        const ref = reference(source, live.admitted, view);
        const actual = sorted[i];
        const expected = ref.orderedIds;
        const member = new Set(expected);
        for (const id of actual)
          assert(member.delete(id), 'Duplicate or inactive hierarchy member was drawn');
        assert(member.size === 0, 'Active representation missing');
        let reordered = 0,
          maxInversion = 0;
        actual.forEach((id, j) => {
          if (id !== expected[j]) reordered++;
          if (j)
            maxInversion = Math.max(
              maxInversion,
              depth(source, id, view) - depth(source, actual[j - 1], view),
            );
        });
        assert(maxInversion < 0.000002, 'Depth-order inversion exceeds f32 tolerance');
        return { scene: gpu.upload(ref), reordered, maxInversion };
      });
      await verify.step('independent-reference', (enc, stamp) =>
        refs.forEach(({ scene }, i) =>
          gpu.draw(enc, stamp, 'cpu-projected-reference', referenceTargets[i], scene, scene.direct),
        ),
      );
      const referencePixels = await Promise.all(referenceTargets.map((t) => gpu.pixels(t)));
      const metrics = firstPixels.map((p, i) => {
        const fresh = compare(p, referencePixels[i]),
          opposite = compare(p, referencePixels[1 - i]);
        assert(
          fresh.changed < side * side * 0.005 && fresh.over2 < side * side * 0.0001,
          'Live/reference pixels differ past threshold: ' + JSON.stringify(fresh),
        );
        assert(
          opposite.changed > side * side * 0.1,
          'Wrong-eye negative control did not distinguish the images',
        );
        return { fresh, opposite, reordered: refs[i].reordered, maxInversion: refs[i].maxInversion };
      });
      for (const { scene } of refs) for (const b of scene.storage) b.destroy();
      return { firstPixels, metrics };
    }
    while (live.admitted < target) {
      const pose = poses[1 + ((live.admitted / 128) % 2)];
      const { metrics } = await validateFrame(pose, 'admit-moving', 128);
      admission.push({ groups: live.admitted, pose: pose.label, metrics });
    }
    let origin, last;
    for (const pose of poses) {
      const { firstPixels, metrics } = await validateFrame(pose, 'held-detail');
      metrics.forEach((row, i) => {
        if (last) {
          row.vsPrevious = compare(firstPixels[i], last[i]);
          assert(
            row.vsPrevious.changed > side * side * 0.01,
            'Stale-pose negative control did not distinguish this motion',
          );
        }
        if (pose.label.startsWith('return')) {
          row.vsOrigin = compare(firstPixels[i], origin[i]);
          assert(!row.vsOrigin.changed, 'Return to held pose did not exactly restore image.');
        }
        if (pose.label === 'origin' && previousStageOrigin) {
          row.vsPreviousTier = compare(firstPixels[i], previousStageOrigin[i]);
          assert(
            row.vsPreviousTier.changed > side * side * 0.01,
            'Admitting fine geometry had no meaningful effect.',
          );
        }
      });
      if (!origin) origin = firstPixels;
      last = firstPixels;
      checks.push({ admitted: live.admitted, pose, metrics });
    }
    previousStageOrigin = origin;
    const verificationTiming = await verify.finish();
    const measured = gpu.querySession();
    for (let n = 0; n < repeats; n++)
      for (const pose of poses)
        await measured.step(pose.label, (enc, stamp) => live.encode(enc, stamp, pose));
    samples.push({
      admitted: live.admitted,
      active: groups + (children - 1) * live.admitted,
      frames: await measured.finish(),
      admissionFrames: verificationTiming.filter((f) => f.label === 'admit-moving'),
    });
  }
  assert(!gpu.errors.length, gpu.errors.join(' | '));
  gpu.device.destroy();
  return {
    adapter: gpu.adapter,
    seed: 7229,
    width: side,
    height: side,
    ipdMetres: 0.064,
    groups,
    children,
    admissionGroupsPerFrame: 128,
    bytesPerAdmission: 128 * children * stride * 4,
    poses,
    checks,
    admission,
    samples,
  };
}
