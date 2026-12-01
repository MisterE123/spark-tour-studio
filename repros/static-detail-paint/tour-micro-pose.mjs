import * as THREE from 'three';

// Apply a single rigid head motion to the captured eyes around their shared midpoint.
// Distances are in tour world units (meters), independent of the scene's asset scale.
export function headMotionSamples(eyes) {
  const originals = eyes.map((eye) => new THREE.Matrix4().fromArray(eye.world));
  const midpoint = new THREE.Vector3();
  for (const eye of originals) midpoint.add(new THREE.Vector3().setFromMatrixPosition(eye));
  midpoint.divideScalar(originals.length);
  return [
    ['rest', 0, 0],
    ['yaw', 0.02, 0],
    ['level', 0, 0],
    ['lean', 0, 0.00025],
    ['reverse', -0.02, -0.00025],
    ['return', 0, 0],
  ].map(([name, degrees, meters]) => {
    const delta = new THREE.Matrix4()
      .makeTranslation(midpoint.x + meters, midpoint.y, midpoint.z)
      .multiply(new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(degrees)))
      .multiply(new THREE.Matrix4().makeTranslation(-midpoint.x, -midpoint.y, -midpoint.z));
    return { name, degrees, meters, worlds: originals.map((eye) => delta.clone().multiply(eye).toArray()) };
  });
}

// Executes inside an existing diagnostic export, after coarse and fine geometry are resident.
// A partially refined *world-space* selection stays alive while the next promotion is held.
// Each eye is replayed separately. This tests submitted eye images, outside the XR compositor.
export async function checkEyeMotion({ stages, eyes, samples }) {
  const { r, c, renderer, stream, draw, width, height } = window.paintReplay;
  const q = renderer.backend.device.queue;
  const target = new PaintProbe.RenderTarget(width, height, { depthBuffer: true, samples: 0 });
  const setEye = (sample, eye) => {
    c.matrix.fromArray(sample.worlds[eye]);
    c.updateMatrixWorld(true);
    c.projectionMatrix.fromArray(eyes[eye].proj);
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
  };
  const submit = () => {
    r.backend.update(c, performance.now());
    draw();
    r.backend.markRendered();
  };
  const pixels = () => renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height);
  const difference = (a, b) => {
    const stride = Math.ceil((width * 4) / 256) * 256;
    let changedPixels = 0,
      absolute = 0;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i = y * stride + x * 4;
        const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
        if (d) changedPixels++;
        absolute += d;
      }
    return { changedPixels, meanRgbError: absolute / (width * height * 3) };
  };
  const results = [];
  try {
    renderer.setScissorTest(false);
    renderer.setRenderTarget(target);
    for (const stage of stages) {
      stream.desired.set(stage.levels);
      stream.stats.selected = stage.total;
      stream.changed = true;
      stream.schedulePending = true;
      setEye(samples[0], 0);
      for (let i = 0; i < 30; i++) {
        submit();
        await q.onSubmittedWorkDone();
        if (r.backend.stats.shown === stage.total && stream.shown.every((v, j) => v === stage.levels[j]))
          break;
      }
      if (r.backend.stats.shown !== stage.total || !stream.shown.every((v, j) => v === stage.levels[j])) {
        throw Error('Refinement stage did not settle: ' + stage.name);
      }
      for (let eye = 0; eye < eyes.length; eye++) {
        // Generate independent direct-render references before the movement sequence.
        const refs = [];
        for (const sample of samples) {
          setEye(sample, eye);
          for (let i = 0; i < 3; i++) submit();
          refs.push(await pixels());
        }
        setEye(samples[0], eye);
        submit();
        let previous = await pixels();
        for (let i = 1; i < samples.length; i++) {
          setEye(samples[i], eye);
          const start = performance.now();
          submit();
          const submitMs = performance.now() - start;
          await q.onSubmittedWorkDone();
          const elapsedMs = performance.now() - start;
          const current = await pixels(),
            fresh = difference(current, refs[i]),
            stale = difference(current, previous);
          if (fresh.changedPixels !== 0 || !stale.changedPixels)
            throw Error(
              'First draw did not follow ' +
                samples[i].name +
                ': ' +
                JSON.stringify({ eye, stage: stage.name, fresh, stale }),
            );
          results.push({
            stage: stage.name,
            shown: r.backend.stats.shown,
            eye,
            motion: samples[i].name,
            fresh,
            stale,
            submitMs,
            elapsedMs,
          });
          previous = current;
        }
      }
    }
    return results;
  } finally {
    renderer.setRenderTarget(null);
    target.dispose();
  }
}
