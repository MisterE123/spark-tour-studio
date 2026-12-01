// This function is serialized into the diagnostic browser tab before XR entry.
export function installRadixXREntryProbe(runtime, { frames = 8, gpuTimestamps = false } = {}) {
  const { renderer, backend: radix } = runtime;
  const { backend, xr } = renderer;
  const device = backend.device;
  const queue = device?.queue;
  const limit = Math.max(1, Math.min(16, Math.floor(frames) || 8));
  const rows = [];
  const restore = [];
  const pendingFences = [];
  const now = () => performance.now();
  const installedMs = now();
  const entry = { installedMs, backend: radix.stats.backend, timeOrigin: performance.timeOrigin };
  let row;
  let stage = 'callback';
  let stopped = false;
  let results;

  // Two timestamps per pass, with bounded storage even for heavily tiled scenes.
  const maxPasses = 1024;
  const passes = [];
  const timestamps = { supported: device?.features?.has('timestamp-query') === true, requested: gpuTimestamps, dropped: 0 };
  let querySet;
  if (timestamps.supported && gpuTimestamps) {
    try { querySet = device.createQuerySet({ type: 'timestamp', count: maxPasses * 2 }); }
    catch (error) { timestamps.error = String(error); }
  }

  function patch(object, key, interceptor) {
    const original = object?.[key];
    if (typeof original !== 'function') return;
    const own = Object.hasOwn(object, key);
    const wrapped = function (...args) { return interceptor(original.bind(this), args); };
    object[key] = wrapped;
    restore.push(() => {
      if (object[key] !== wrapped) return;
      if (own) object[key] = original;
      else delete object[key];
    });
  }

  function measure(name, run) {
    if (!row) return run();
    const previous = stage;
    const start = now();
    stage = name;
    try { return run(); }
    finally {
      row.cpuMs[name] = (row.cpuMs[name] ?? 0) + now() - start;
      stage = previous;
    }
  }

  function gpuPass(original, args) {
    const [descriptor] = args;
    if (!row || descriptor?.timestampWrites) return original(...args);
    if (passes.length === maxPasses) {
      timestamps.dropped++;
      return original(...args);
    }
    const start = passes.length * 2;
    const timestampWrites = { querySet, beginningOfPassWriteIndex: start, endOfPassWriteIndex: start + 1 };
    const timedDescriptor = Object.create(descriptor ?? null, { timestampWrites: { value: timestampWrites } });
    const pass = original(timedDescriptor);
    passes.push({ row, stage });
    return pass;
  }

  async function collectTimestamps() {
    if (!querySet) return;
    let resolveBuffer, readBuffer;
    try {
      if (!passes.length) return;
      const size = passes.length * 16;
      resolveBuffer = device.createBuffer({ size, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
      readBuffer = device.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const encoder = device.createCommandEncoder();
      encoder.resolveQuerySet(querySet, 0, passes.length * 2, resolveBuffer, 0);
      encoder.copyBufferToBuffer(resolveBuffer, 0, readBuffer, 0, size);
      queue.submit([encoder.finish()]);
      await readBuffer.mapAsync(GPUMapMode.READ);
      const values = new BigUint64Array(readBuffer.getMappedRange());
      for (const [index, pass] of passes.entries()) {
        const start = values[index * 2], end = values[index * 2 + 1];
        if (end < start || (start === 0n && end === 0n)) continue;
        const totals = pass.row.gpuMs ??= {};
        totals[pass.stage] = (totals[pass.stage] ?? 0) + Number(end - start) / 1e6;
      }
    } catch (error) {
      timestamps.error = String(error);
    } finally {
      readBuffer?.destroy();
      resolveBuffer?.destroy();
      querySet.destroy();
    }
  }

  patch(runtime, 'enterXR', (original, args) => {
    entry.requestedMs = now();
    const result = original(...args);
    void result?.then(() => { entry.sessionReadyMs = now(); }, error => { entry.error = String(error); });
    return result;
  });
  patch(xr, '_getWebGPUViewData', (original, args) => measure('projectionAcquisition', () => {
    try {
      const data = original(...args);
      if (row) row.viewports = data.viewports.map(({ x, y, width, height }) => [x, y, width, height]);
      return data;
    } catch (error) {
      if (row) row.acquisitionError = String(error);
      throw error;
    }
  }));
  patch(runtime, 'frame', (original, args) => measure('runtime', () => original(...args)));
  patch(radix, 'update', (original, args) => measure('selection', () => {
    if (row) row.selectedBudget = radix.settings?.selectedSplatBudget;
    return original(...args);
  }));
  patch(radix, 'markRendered', (original, args) => measure('afterRender', () => original(...args)));
  const originalPhase = radix.node.phase;
  const timedPhase = (name, run) => measure(name, () => originalPhase ? originalPhase.call(radix.node, name, run) : run());
  radix.node.phase = timedPhase;
  restore.push(() => { if (radix.node.phase === timedPhase) radix.node.phase = originalPhase; });
  patch(renderer, 'render', (original, args) => {
    const [scene] = args;
    const name = scene === runtime.scene ? 'scene' : scene === runtime.overlay ? 'overlay' : stage;
    return name === stage ? original(...args) : measure(name, () => original(...args));
  });
  patch(renderer, '_renderOutput', (original, args) => measure('output', () => original(...args)));
  patch(backend, 'createNodeBuilder', (original, args) => {
    const builder = original(...args);
    if (row && typeof builder.build === 'function') {
      const build = builder.build;
      const own = Object.hasOwn(builder, 'build');
      builder.build = function (...buildArgs) {
        if (own) builder.build = build;
        else delete builder.build;
        return measure(`${stage}ShaderBuild`, () => build.apply(this, buildArgs));
      };
    }
    return builder;
  });
  patch(queue, 'submit', (original, args) => {
    if (row) row.submits[stage] = (row.submits[stage] ?? 0) + 1;
    return original(...args);
  });
  if (querySet) patch(device, 'createCommandEncoder', (original, args) => {
    const encoder = original(...args);
    if (row) {
      for (const key of ['beginComputePass', 'beginRenderPass']) {
        const begin = encoder[key].bind(encoder);
        encoder[key] = (...passArgs) => gpuPass(begin, passArgs);
      }
    }
    return encoder;
  });

  function stop() {
    if (!stopped) {
      stopped = true;
      while (restore.length) restore.pop()();
      // Queue query readback after the last sampled callback returns.
      results = Promise.resolve().then(collectTimestamps);
    }
  }

  patch(xr, '_onAnimationFrame', (original, args) => {
    const [frameTime, frame] = args;
    if (stopped || !frame || !Number.isFinite(frameTime)) return original(...args);
    const start = now();
    const previous = rows.at(-1);
    row = { frameTime, callbackStartMs: start, intervalMs: previous ? start - previous.callbackStartMs : null, cpuMs: {}, submits: {} };
    const sample = row;
    try { return original(...args); }
    catch (error) { sample.callbackError = String(error); throw error; }
    finally {
      sample.callbackMs = now() - start;
      sample.selected = radix.stats.selected;
      sample.shown = radix.stats.shown;
      sample.loading = radix.stats.loading;
      sample.coarseCoverageSplats = radix.stats.coarseCoverageSplats;
      sample.guardedCoverageSplats = radix.stats.guardedCoverageSplats;
      sample.objects = radix.node.collection.objects.length;
      sample.sortMode = radix.node.sortMode;
      const failure = radix.node.view?.sortFailure;
      if (failure) sample.sortFailure = { attempts: failure.attempts, message: String(failure.error), retryAt: failure.retryAt };
      if (!sample.viewports && 'runtime' in sample.cpuMs && 'scene' in sample.cpuMs) {
        sample.viewports = xr.getCamera().cameras.map(eye => eye.viewport.toArray());
      }
      row = undefined;
      rows.push(sample);
      if (typeof queue?.onSubmittedWorkDone === 'function' && Object.keys(sample.submits).length) {
        // This observes the queue tail without awaiting it in the frame callback.
        // Earlier submissions can contribute to the reported completion delay.
        const submitted = now();
        pendingFences.push(queue.onSubmittedWorkDone().then(() => {
          sample.queueCompletionMs = now() - submitted;
        }, error => { sample.queueError = String(error); }));
      }
      if (rows.length >= limit) stop();
    }
  });

  const snapshot = () => structuredClone({ entry, timestamps, rows });
  return {
    snapshot,
    finish: async () => {
      stop();
      await Promise.all([results, ...pendingFences]);
      return snapshot();
    },
    uninstall: stop,
  };
}
