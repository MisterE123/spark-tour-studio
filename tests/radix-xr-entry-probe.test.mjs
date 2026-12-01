import assert from 'node:assert/strict';
import test from 'node:test';
import { installRadixXREntryProbe } from '../scripts/radix-xr-entry-probe.mjs';

function fixture(device) {
  const viewports = [{ x: 4, y: 8, width: 1680, height: 1760 }, { x: 12, y: 0, width: 1668, height: 1760 }];
  const xr = {
    _getWebGPUViewData(frame) {
      if (frame.failAcquisition) throw new Error('projection unavailable');
      return { viewports };
    },
    _onAnimationFrame(time, frame) {
      if (!frame) return;
      try { this._getWebGPUViewData(frame); } catch { return; }
      runtime.frame();
    },
  };
  const submit = pass => {
    if (!device) return;
    const encoder = device.createCommandEncoder();
    encoder[pass]().end();
    device.queue.submit([encoder.finish()]);
  };
  const radix = {
    node: { collection: { objects: [{}] }, sortMode: 'gpu', phase: (_name, run) => run() },
    stats: { backend: 'webgpu', selected: 720000, shown: 600000, loading: 1, coarseCoverageSplats: 700000, guardedCoverageSplats: 475000 },
    settings: { selectedSplatBudget: 750000 },
    update() {},
    markRendered() {},
  };
  const renderer = {
    xr,
    backend: { device, createNodeBuilder: () => ({ build() {} }) },
    render(scene) {
      if (scene === runtime.scene) radix.node.phase('project', () => {
        this.backend.createNodeBuilder().build();
        submit('beginComputePass');
      });
      submit('beginRenderPass');
    },
    _renderOutput() { submit('beginRenderPass'); },
  };
  const runtime = {
    renderer,
    backend: radix,
    scene: {},
    overlay: {},
    async enterXR() {},
    frame() {
      radix.update();
      renderer.render(this.scene);
      renderer.render(this.overlay);
      renderer._renderOutput();
      radix.markRendered();
    },
  };
  return { runtime, renderer, xr, radix };
}

test('XR entry capture distinguishes acquisition failures and restores hooks at the frame limit', async () => {
  const { runtime, renderer, xr, radix } = fixture();
  const original = { frame: xr._onAnimationFrame, render: renderer.render, phase: radix.node.phase };
  const probe = installRadixXREntryProbe(runtime, { frames: 2, gpuTimestamps: true });
  const activeLoop = xr._onAnimationFrame;
  await runtime.enterXR();
  activeLoop.call(xr, undefined, undefined);
  activeLoop.call(xr, 10, { failAcquisition: true });
  radix.node.sortMode = 'cpu';
  radix.node.view = { sortFailure: { attempts: 2, error: new Error('sort rejected'), retryAt: 100 } };
  activeLoop.call(xr, 20, {});
  activeLoop.call(xr, 30, {});
  const { entry, rows, timestamps } = await probe.finish();
  assert.ok(entry.sessionReadyMs >= entry.requestedMs);
  assert.equal(rows.length, 2);
  assert.match(rows[0].acquisitionError, /projection unavailable/);
  assert.equal(rows[0].cpuMs.runtime, undefined);
  assert.equal(rows[1].frameTime, 20);
  assert.deepEqual(rows[1].viewports, [[4, 8, 1680, 1760], [12, 0, 1668, 1760]]);
  assert.ok(rows[1].cpuMs.projectShaderBuild >= 0);
  assert.ok(rows[1].cpuMs.overlay >= 0);
  assert.equal(rows[1].shown, 600000);
  assert.equal(rows[1].selected, 720000);
  assert.equal(rows[1].selectedBudget, 750000);
  assert.equal(rows[1].coarseCoverageSplats, 700000);
  assert.equal(rows[1].guardedCoverageSplats, 475000);
  assert.equal(rows[1].sortMode, 'cpu');
  assert.deepEqual(rows[1].sortFailure, { attempts: 2, message: 'Error: sort rejected', retryAt: 100 });
  assert.equal(timestamps.supported, false);
  assert.equal(xr._onAnimationFrame, original.frame);
  assert.equal(renderer.render, original.render);
  assert.equal(radix.node.phase, original.phase);
});

test('native GPU pass samples are combined by stage after frame callbacks return', async t => {
  const values = new BigUint64Array(8);
  let encoderCreations = 0;
  let destroyed = false;
  const bufferUsage = globalThis.GPUBufferUsage, mapMode = globalThis.GPUMapMode;
  globalThis.GPUBufferUsage = { QUERY_RESOLVE: 1, COPY_SRC: 2, COPY_DST: 4, MAP_READ: 8 };
  globalThis.GPUMapMode = { READ: 1 };
  t.after(() => {
    globalThis.GPUBufferUsage = bufferUsage;
    globalThis.GPUMapMode = mapMode;
  });
  function beginPass({ timestampWrites }) {
    const { beginningOfPassWriteIndex: start, endOfPassWriteIndex: end } = timestampWrites;
    values[start] = 10000000n;
    values[end] = 10000000n + BigInt(start + 1) * 1000000n;
    return { end() {} };
  }
  const device = {
    features: new Set(['timestamp-query']),
    queue: { submit() {}, async onSubmittedWorkDone() {} },
    createQuerySet: () => ({ destroy() { destroyed = true; } }),
    createBuffer: () => ({ async mapAsync() {}, getMappedRange: () => values.buffer, destroy() {} }),
    createCommandEncoder() {
      encoderCreations++;
      return { beginComputePass: beginPass, beginRenderPass: beginPass, resolveQuerySet() {}, copyBufferToBuffer() {}, finish() {} };
    },
  };
  const { runtime, xr } = fixture(device);
  const probe = installRadixXREntryProbe(runtime, { frames: 1, gpuTimestamps: true });
  xr._onAnimationFrame(10, {});
  assert.equal(encoderCreations, 4);
  assert.equal(probe.snapshot().rows[0].gpuMs, undefined);
  const { rows } = await probe.finish();
  assert.equal(encoderCreations, 5);
  assert.deepEqual(rows[0].gpuMs, { project: 1, scene: 3, overlay: 5, output: 7 });
  assert.deepEqual(rows[0].submits, { project: 1, scene: 1, overlay: 1, output: 1 });
  assert.ok(rows[0].queueCompletionMs >= 0);
  assert.equal(destroyed, true);
});
