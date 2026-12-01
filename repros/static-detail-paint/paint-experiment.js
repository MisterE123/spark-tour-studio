import { loadPoints, framing, project } from './scene.js';
import { openGpu } from './paint-gpu.js';

function check(condition, message) {
  if (!condition) throw Error(message);
}
function diff(a, b) {
  let changedPixels = 0,
    maxChannelError = 0,
    sum = 0,
    coveredPixels = 0;
  for (let i = 0; i < a.length; i += 4) {
    let changed = false;
    for (let c = 0; c < 4; c++) {
      const delta = Math.abs(a[i + c] - b[i + c]);
      changed ||= delta > 0;
      sum += delta;
      maxChannelError = Math.max(maxChannelError, delta);
    }
    if (changed) changedPixels++;
    if (a[i + 3]) coveredPixels++;
  }
  return { changedPixels, maxChannelError, meanAbsoluteChannelError: sum / a.length, coveredPixels };
}

export async function run({ real, trials, width, height }) {
  const config = { width, height, columns: 4, rows: 4, capPerEye: 4096, coarseStride: 8 };
  const gpu = await openGpu(config),
    sourceStart = performance.now();
  const source = await loadPoints(real),
    readAndDecodeMs = performance.now() - sourceStart;
  const frame = framing(source),
    eyes = [-0.032, 0.032],
    prep = [];
  const views = eyes.map((eye) => {
    const start = performance.now(),
      p = project(source, frame, { eye, shift: 0 }, config),
      projected = performance.now();
    const scene = gpu.upload(p);
    prep.push({
      projectBinSortMs: projected - start,
      createUploadMs: performance.now() - projected,
      visible: scene.direct.count,
      coarse: scene.coarse.count,
      tileInstances: scene.tiles.reduce((s, t) => s + t.count, 0),
    });
    return { scene, work: gpu.target(), cache: gpu.target(), output: gpu.target() };
  });
  const tileWidth = width / config.columns,
    tileHeight = height / config.rows;
  const tileOrder = Array.from({ length: 16 }, (_, i) => i).sort((a, b) => {
    const dist = (i) => ((i % 4) - 1.5) ** 2 + (Math.floor(i / 4) - 1.5) ** 2;
    return dist(a) - dist(b) || a - b;
  });
  const rectangle = (i) => [
    (i % config.columns) * tileWidth,
    Math.floor(i / config.columns) * tileHeight,
    tileWidth,
    tileHeight,
  ];
  const read = () => Promise.all(views.map((v) => gpu.pixels(v.output)));
  let generation = 0;
  async function live(session, scenes, label) {
    generation++;
    await session.step(label, (enc, stamp) => {
      views.forEach(({ cache, output }, index) => {
        const scene = scenes[index];
        gpu.draw(enc, stamp, 'live', cache, scene, scene.coarse);
        gpu.display(enc, stamp, cache, output);
      });
    });
  }
  const scenes = views.map((v) => v.scene);
  async function direct(session, mono = false) {
    await session.step(mono ? 'mono-direct' : 'direct', (enc, stamp) => {
      for (const { cache, output, scene } of mono ? views.slice(0, 1) : views) {
        gpu.draw(enc, stamp, 'fine', cache, scene, scene.direct);
        gpu.display(enc, stamp, cache, output);
      }
    });
  }
  function beginPaint() {
    return { generation: ++generation, tileNumber: 0, offset: [0, 0], maxInstancesSubmitted: 0 };
  }
  async function advance(state, session) {
    if (state.generation !== generation || state.tileNumber >= tileOrder.length) return false;
    const tile = tileOrder[state.tileNumber],
      rect = rectangle(tile),
      offsets = state.offset;
    const batches = views.map(({ scene }, i) => {
      const range = scene.tiles[tile];
      return { start: range.start + offsets[i], count: Math.min(config.capPerEye, range.count - offsets[i]) };
    });
    const publish = views.every(({ scene }, i) => offsets[i] + batches[i].count === scene.tiles[tile].count);
    const clear = state.tileNumber === 0 && offsets.every((n) => n === 0);
    await session.step('tile-' + tile + (publish ? '-publish' : ''), (enc, stamp) => {
      views.forEach(({ work, cache, output, scene }, i) => {
        if (clear || batches[i].count)
          gpu.draw(enc, stamp, 'paint', work, scene, batches[i], clear ? 'clear' : 'load', rect);
        if (publish) gpu.replaceTile(enc, work, cache, rect);
        gpu.display(enc, stamp, cache, output);
      });
    });
    state.maxInstancesSubmitted = Math.max(state.maxInstancesSubmitted, batches[0].count + batches[1].count);
    if (publish) {
      state.tileNumber++;
      state.offset = [0, 0];
    } else {
      state.offset = offsets.map((n, i) => n + batches[i].count);
    }
    return true;
  }
  const pre = gpu.querySession();
  await direct(pre);
  const reference = await read();
  await live(pre, scenes, 'live');
  const coarse = await read();
  const first = beginPaint();
  while (first.tileNumber === 0) await advance(first, pre);
  const partial = await read(),
    [left, top, w, h] = rectangle(tileOrder[0]);
  check(!gpu.errors.length, gpu.errors.join(' | '));
  const partialChecks = partial.map((img, i) => {
    const expected = coarse[i].slice();
    for (let y = top; y < top + h; y++) {
      const start = 4 * (left + y * width);
      expected.set(reference[i].subarray(start, start + 4 * w), start);
    }
    return {
      vsExpected: diff(img, expected),
      vsCoarse: diff(img, coarse[i]),
      vsFinal: diff(img, reference[i]),
    };
  });
  for (const row of partialChecks)
    check(
      !row.vsExpected.changedPixels && row.vsCoarse.changedPixels && row.vsFinal.changedPixels,
      'Partial display mismatch ' + JSON.stringify(row),
    );
  // Shift while the epoch has unfinished work. Recompute and sort only coarse geometry on this update.
  const moveStart = performance.now(),
    selected = source.filter((_, i) => i % config.coarseStride === 0);
  const moved = eyes.map((eye) =>
    gpu.upload(project(selected, frame, { eye, shift: 0.14 }, { ...config, coarseStride: 1 })),
  );
  const movePrepMs = performance.now() - moveStart;
  await live(pre, moved, 'first-moved-frame');
  const firstMovedWallMs = performance.now() - moveStart,
    movedPixels = await read();
  const staleAccepted = await advance(first, pre);
  check(!staleAccepted, 'Retired work was accepted.');
  const afterStale = await read();
  // Independent full-scene reprojection; stride selection occurs after sorting in this reference.
  const movedReference = eyes.map((eye) => gpu.upload(project(source, frame, { eye, shift: 0.14 }, config)));
  await live(pre, movedReference, 'independent-moved-coarse');
  const expectedMove = await read();
  const interruption = movedPixels.map((p, i) => ({
    vsFresh: diff(p, expectedMove[i]),
    vsOld: diff(p, partial[i]),
    afterStale: diff(afterStale[i], p),
  }));
  for (const row of interruption)
    check(
      !row.vsFresh.changedPixels && row.vsOld.changedPixels && !row.afterStale.changedPixels,
      'First moved frame must exactly match independently drawn fresh coarse and ignore stale writes.',
    );
  for (const scene of [...moved, ...movedReference]) for (const buffer of scene.storage) buffer.destroy();
  await live(pre, scenes, 'restart');
  const warm = beginPaint();
  while (await advance(warm, pre)) {}
  const final = await read();
  const finalChecks = final.map((p, i) => ({
    sameEye: diff(p, reference[i]),
    oppositeEye: diff(p, reference[1 - i]),
    vsCoarse: diff(p, coarse[i]),
  }));
  for (const row of finalChecks)
    check(
      !row.sameEye.changedPixels &&
        row.sameEye.coveredPixels &&
        row.oppositeEye.changedPixels &&
        row.vsCoarse.changedPixels,
      'Final paint must be byte-identical to the same eye and distinguishable from opposite eye and coarse.',
    );
  const validationSteps = await pre.finish();
  const samples = [];
  for (let t = 0; t < trials; t++) {
    const session = gpu.querySession();
    // Alternate A/B order, and sample stationary re-presentation without issuing any splat draw.
    async function paintCycle() {
      await live(session, scenes, 'live');
      const state = beginPaint();
      while (await advance(state, session)) {}
      check(state.maxInstancesSubmitted <= 2 * config.capPerEye, 'Incremental work cap exceeded');
      await session.step('settled', (enc, stamp) =>
        views.forEach(({ cache, output }) => gpu.display(enc, stamp, cache, output)),
      );
    }
    if (t % 2) {
      await paintCycle();
      await direct(session);
    } else {
      await direct(session);
      await paintCycle();
    }
    await direct(session, true);
    samples.push(await session.finish());
  }
  check(!gpu.errors.length, gpu.errors.join('\n'));
  const adapter = gpu.adapter;
  gpu.device.destroy();
  return {
    config,
    adapter,
    sourceCount: source.length,
    readAndDecodeMs,
    framing: frame,
    prep,
    partialChecks,
    finalChecks,
    interruption,
    movePrepMs,
    firstMovedWallMs,
    staleAccepted,
    maxStereoPaintInstances: warm.maxInstancesSubmitted,
    validationSteps,
    samples,
  };
}
