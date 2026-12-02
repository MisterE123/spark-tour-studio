import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const { startServer } = require('../../desktop/server.cjs');
const { PNG } = require('pngjs');
const [tourRoot, build, output, ...packets] = process.argv.slice(2);
assert.ok(packets.length, 'Usage: node live-visibility-check.mjs <export-dir> <viewer-build> <results-dir> <pose.json> [...]');
const reference = process.env.LIVE_VISIBILITY_REFERENCE;
const referenceScope = process.env.LIVE_VISIBILITY_REFERENCE_SCOPE ?? 'central';
const holdMs = Number(process.env.LIVE_VISIBILITY_HOLD_MS ?? 12000);
const frameDelayMs = Number(process.env.LIVE_VISIBILITY_FRAME_DELAY_MS ?? 0);
const budgetSetting = process.env.LIVE_VISIBILITY_BUDGET ?? '425000';
const liveSetting = process.env.LIVE_VISIBILITY_ENABLED;
const priority = process.env.LIVE_VISIBILITY_PRIORITY;
const adaptive = process.env.LIVE_VISIBILITY_ADAPTIVE === 'on';
const profileGpu = process.env.LIVE_VISIBILITY_PROFILE_GPU === '1';
const debugRanks = process.env.LIVE_VISIBILITY_DEBUG_RANKS === '1';
const diagnosticRuntime = process.env.LIVE_VISIBILITY_DIAGNOSTIC_RUNTIME;
const motionMs = 5000;
const size = 960;
const region = .24;
assert.ok(['central', 'frustum', 'full'].includes(referenceScope));
assert.ok(holdMs >= 2000 && holdMs <= 120000 && frameDelayMs >= 0 && frameDelayMs <= 250);
assert.ok(liveSetting === undefined || liveSetting === 'on' || liveSetting === 'off');
assert.ok(priority === undefined || priority === 'view' || priority === 'distance');

const assets = new Set(await fs.readdir(path.join(build, 'assets')));
const manifest = JSON.parse(await fs.readFile(path.join(build, '.vite/manifest.json'), 'utf8'));
const viewer = { entry: manifest['index.html'].file, runtime: manifest['src/runtime.ts']?.file };
const diagnosticSource = diagnosticRuntime ? await fs.readFile(diagnosticRuntime, 'utf8') : undefined;
const { server, url } = await startServer({
  root: tourRoot,
  resolve: name => !name || name === 'index.html'
    ? { root: build, relative: 'index.html' }
    : name.startsWith('assets/') && assets.has(name.slice(7)) ? { root: build, relative: name } : undefined,
});

function imageError(image, target, fraction, cropPath) {
  const a = PNG.sync.read(image), b = PNG.sync.read(target);
  assert.deepEqual([a.width, a.height, b.width, b.height], [size, size, size, size]);
  const start = Math.ceil(size * (.5 - fraction / 2)), end = Math.floor(size * (.5 + fraction / 2));
  const light = (pixels, index) => .2126 * pixels[index] + .7152 * pixels[index + 1] + .0722 * pixels[index + 2];
  let rgbSquared = 0, edgeSquared = 0, changed = 0;
  const crop = new PNG({ width: end - start, height: end - start });
  for (let y = start; y < end; y++) {
    for (let x = start; x < end; x++) {
      const i = (y * size + x) * 4;
      a.data.copy(crop.data, ((y - start) * crop.width + x - start) * 4, i, i + 4);
      let pixelDiff = 0;
      for (let c = 0; c < 3; c++) {
        const d = a.data[i + c] - b.data[i + c];
        rgbSquared += d ** 2;
        pixelDiff = Math.max(pixelDiff, Math.abs(d));
      }
      changed += pixelDiff > 8;
      const d = light(a.data, i) - light(b.data, i);
      for (const j of [i + 4, i + 4 * size]) edgeSquared += (d - light(a.data, j) + light(b.data, j)) ** 2;
    }
  }
  if (cropPath) return fs.writeFile(cropPath, PNG.sync.write(crop));
  const pixels = (end - start) ** 2;
  return { rgbRmse: Math.sqrt(rgbSquared / (3 * pixels)),
    luminanceGradientRmse: Math.sqrt(edgeSquared / (2 * pixels)), changedOver8Fraction: changed / pixels };
}

function percentiles(values) {
  const sorted = values.slice().sort((a,b) => a - b);
  return Object.fromEntries([.5, .9, .95, .99, 1].map(p => [p, sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)] ?? null]));
}

function summarize(rows) {
  const intervals = group => group.slice(1).map((r,i) => r.t - group[i].t);
  const actual = rows.filter(r => r.drawn);
  const drawIntervals = intervals(actual);
  return {
    callbacks: rows.length, drawFrames: actual.length, fps: actual.length > 1 ? 1000 * (actual.length - 1) / (actual.at(-1).t - actual[0].t) : null,
    callbacksMs: percentiles(intervals(rows)), drawIntervalsMs: percentiles(drawIntervals),
    submittedAfter33Ms: drawIntervals.filter(ms => ms > 33.5).length,
    callbackCpuMs: percentiles(rows.map(r => r.cpuMs)),
    visibleSplats: percentiles(rows.map(r => r.visible)),
    collectionSplats: percentiles(rows.map(r => r.collection)),
    selectedSplats: percentiles(rows.map(r => r.selected)), displayedSplats: percentiles(rows.map(r => r.shown)),
    extraSplats: percentiles(rows.map(r => r.extra)),
    liveLevelZeroSplats: percentiles(rows.map(r => r.liveLevelZero).filter(Number.isFinite)),
    liveCulledSplats: percentiles(rows.map(r => r.liveCulled).filter(Number.isFinite)),
    liveDrawFrames: rows.filter(r => r.drawn && r.livePlan).length,
    livePlanUpdates: (rows.at(-1)?.livePlans ?? 0) - (rows[0]?.livePlans ?? 0),
    liveFrontLeaves: percentiles(rows.map(r => r.liveFrontLeaves).filter(Number.isFinite)),
    visibilityPendingFrames: rows.filter(r => r.visibilityPending).length,
    selectionUpdates: rows.length ? rows.at(-1).selections - rows[0].selections : 0,
    mostPending: Math.max(0, ...rows.map(r => r.loading)),
    visibleBudgetChanges: [...new Set(rows.map(r => r.budget))],
    feedbackReadbackMs: percentiles([...new Map(rows.filter(r => Number.isFinite(r.visibilityTimestamp))
      .map(r => [r.visibilityTimestamp, r.visibilitySampleMs])).values()]),
  };
}

let browser;
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-webgpu'] });
  const browserSession = await browser.newBrowserCDPSession();
  const { gpu } = await browserSession.send('SystemInfo.getInfo');
  const host = { browser: await browserSession.send('Browser.getVersion'), gpu: gpu.devices,
    compositor: gpu.auxAttributes?.glRenderer };
  await browserSession.detach();
  const failures = [];
  for (const packet of packets) {
    const pose = JSON.parse(await fs.readFile(packet, 'utf8'));
    const movingBudget = budgetSetting === 'pose' ? pose.actual?.selectedSplatBudget : Number(budgetSetting);
    assert.ok(Number.isSafeInteger(movingBudget) && movingBudget > 0, 'A valid moving budget is required');
    const slug = pose.scene.replace(/[^a-z0-9]+/gi, '-');
    const folder = path.join(output, slug);
    await fs.mkdir(folder, { recursive: true });
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    try {
      await page.route('**/*', route => {
        const request = route.request().url();
        if (!request.startsWith(url)) return route.abort();
        if (diagnosticSource && new URL(request).pathname === '/' + viewer.runtime)
          return route.fulfill({ body: diagnosticSource, contentType: 'text/javascript' });
        return route.continue();
      });
      if (liveSetting) await page.addInitScript(value => localStorage.setItem('perspectives-live-detail', value), liveSetting);
      if (frameDelayMs) await page.addInitScript(delay => {
        const raf = window.requestAnimationFrame.bind(window), cancel = window.cancelAnimationFrame.bind(window);
        let next = 0;
        const pending = new Map();
        window.requestAnimationFrame = callback => {
          const id = ++next, due = performance.now() + delay;
          const tick = t => {
            if (t < due) pending.set(id, raf(tick));
            else { pending.delete(id); callback(t); }
          };
          pending.set(id, raf(tick));
          return id;
        };
        window.cancelAnimationFrame = id => { if (pending.has(id)) cancel(pending.get(id)); pending.delete(id); };
      }, frameDelayMs);
      await page.goto(`${url}?diagnostics=1&radixBackend=webgpu`);
      await page.getByRole('searchbox', { name: 'Search tour contents' }).fill(pose.scene);
      await page.getByRole('button', { name: `Go to scene: ${pose.scene}`, exact: true }).click({ timeout: 90000 });
      await page.waitForFunction(() => window.tourRuntime?.ready && window.tourRuntime.mesh?.stream?.baseReady && !window.tourRuntime.loading,
        null, { timeout: 120000 });

      const setup = await page.evaluate(async ({ pose, size, movingBudget, priority, adaptive, profileGpu, debugRanks }) => {
        const r = window.tourRuntime, { renderer, camera, backend, mesh } = r, { stream } = mesh;
        if (!renderer.backend.device || backend.node.sortMode !== 'gpu') throw Error('WebGPU GPU sorting required');
        if (r.active.source !== pose.source || stream.matrixWorld.elements.some((value, i) => Math.abs(value - pose.mesh[i]) > 1e-5))
          throw Error('Scene source or matrix differs from the captured pose');
        if (r.mode !== 'fly') { r.setMode('fly'); await r.modeTransition; }
        r.stopFlight();
        r.applyPerformance({ ...r.performanceSettings, adaptiveDetail: adaptive, pixelRatio: 1,
          radix: { ...r.performanceSettings.radix, selectedSplatBudget: movingBudget, ...(priority ? { lodSelection: priority } : {}) } });
        if (r.performanceTransition) await r.performanceTransition;
        renderer.setPixelRatio(1);
        renderer.setSize(size, size, false);
        renderer.domElement.style.cssText = 'position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;z-index:2147483647!important';
        document.body.append(renderer.domElement);
        r.bubbles.visible = r.viewMarkers.visible = false;

        const [left, right] = pose.eyes;
        const matrix = camera.matrix.clone().fromArray(left.world);
        for (let i = 12; i < 15; i++) matrix.elements[i] = (left.world[i] + right.world[i]) / 2;
        const origin = camera.position.clone().setFromMatrixPosition(matrix);
        const orientation = camera.quaternion.clone().setFromRotationMatrix(matrix).normalize();
        const rightward = camera.position.clone().set(1, 0, 0).applyQuaternion(orientation);
        const up = camera.position.clone().set(0, 1, 0);
        camera.aspect = 1;
        camera.fov = 2 * Math.atan(1 / left.proj[5]) * 180 / Math.PI;
        camera.near = left.proj[14] / (left.proj[10] - 1);
        camera.far = left.proj[14] / (left.proj[10] + 1);
        camera.updateProjectionMatrix();

        const check = window.liveVisibilityCheck = { phase: 'warmup', rows: [], motionStart: null, motionMs: 0 };
        const originalFrame = r.frame.bind(r);
        const { device } = renderer.backend, { queue } = device;
        check.gpuErrors = [];
        check.gpuSamples = [];
        device.addEventListener('uncapturederror', e => check.gpuErrors.push(e.error.message));
        const profiling = profileGpu && device.features.has('timestamp-query');
        if (profiling) {
          const querySet = device.createQuerySet({ type: 'timestamp', count: 2 });
          const resolve = device.createBuffer({ size: 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
          const read = device.createBuffer({ size: 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
          const createEncoder = device.createCommandEncoder.bind(device);
          let waiting = false;
          device.createCommandEncoder = descriptor => {
            const encoder = createEncoder(descriptor);
            if (descriptor?.label !== 'Splat visibility' || waiting) return encoder;
            const phase = check.phase;
            const begin = encoder.beginComputePass.bind(encoder), finish = encoder.finish.bind(encoder);
            encoder.beginComputePass = desc => begin({ ...desc, timestampWrites: { querySet, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 } });
            encoder.finish = desc => {
              encoder.resolveQuerySet(querySet, 0, 2, resolve, 0);
              encoder.copyBufferToBuffer(resolve, 0, read, 0, 16);
              const commands = finish(desc);
              waiting = true;
              queueMicrotask(async () => {
                try {
                  await read.mapAsync(GPUMapMode.READ);
                  const [start, end] = new BigUint64Array(read.getMappedRange());
                  if (end >= start && end > 0n) check.gpuSamples.push({ phase, ms: Number(end - start) / 1e6 });
                } catch (error) {
                  check.gpuErrors.push(String(error));
                } finally {
                  if (read.mapState === 'mapped') read.unmap();
                  waiting = false;
                }
              });
              return commands;
            };
            return encoder;
          };
        }
        const checkpoint = .04;
        const world = () => ({ camera: camera.matrixWorld.toArray(), projection: camera.projectionMatrix.toArray() });
        // The desktop canvas uses COPY_SRC. Copy the explicitly chosen submitted
        // frame to a distinct buffer so browser screenshot timing cannot select
        // a different camera during the turn.
        const captureCanvas = async () => {
          const texture = renderer.domElement.getContext('webgpu').getCurrentTexture();
          const { width, height, format } = texture;
          if (width !== size || height !== size || !['rgba8unorm','bgra8unorm'].includes(format))
            throw Error(`Unexpected canvas texture ${width}x${height} ${format}`);
          const stride = Math.ceil(width * 4 / 256) * 256;
          const buffer = device.createBuffer({ size: stride * height, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
          try {
            const encoder = device.createCommandEncoder();
            encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow: stride }, [width, height]);
            queue.submit([encoder.finish()]);
            await buffer.mapAsync(GPUMapMode.READ);
            const rgba = new Uint8Array(buffer.getMappedRange());
            const canvas = new OffscreenCanvas(width, height), ctx = canvas.getContext('2d');
            const image = ctx.createImageData(width, height);
            const red = format === 'bgra8unorm' ? 2 : 0, blue = 2 - red;
            for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
              const source = y * stride + x * 4, destination = (y * width + x) * 4;
              image.data[destination] = rgba[source + red];
              image.data[destination + 1] = rgba[source + 1];
              image.data[destination + 2] = rgba[source + blue];
              image.data[destination + 3] = 255;
            }
            ctx.putImageData(image, 0, 0);
            const blob = await canvas.convertToBlob({ type: 'image/png' });
            return await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result.split(',')[1]);
              reader.onerror = reject;
              reader.readAsDataURL(blob);
            });
          } finally {
            buffer.destroy();
          }
        };
        const read = (time, drawn, cpuMs) => ({ t: time, phase: check.phase, drawn, cpuMs, shown: stream.stats.shown,
          selected: stream.stats.selected, extra: stream.stats.stationaryDetailSplats ?? 0,
          exchange: stream.stats.stationaryExchangeSplats ?? 0, loading: stream.stats.loading, failed: stream.stats.failed,
          resident: stream.stats.residentSplats, selections: stream.stats.selections, detail: backend.desktopIdle ?? false,
          budget: backend.settings.selectedSplatBudget, drawnCount: backend.completedDraw,
          collection: backend.node.collection.count, visible: backend.stats.visible,
          liveLevelZero: stream.stats.liveLevelZero, liveCulled: stream.stats.liveCulled,
          livePlans: stream.stats.livePlans, liveFrontLeaves: stream.stats.liveFrontLeaves, livePlan: !!stream.livePlan,
          visibilityPending: backend.visibility?.pending, visibilitySampleMs: backend.visibility?.sampleMs,
          visibilityTimestamp: backend.visibility?.latest?.sampledAt,
          pose: camera.matrixWorld.elements.slice(0, 16),
        });
        r.frame = (time, xrFrame) => {
          if (!Number.isFinite(time)) return originalFrame(time, xrFrame);
          const reference = check.phase === 'reference';
          if (reference && check.referencePending) return;
          let moving = reference && check.referencePose === 'turn' ? checkpoint : 0;
          let captureTurn = false;
          if (check.phase === 'motion') {
            check.motionStart ??= time;
            moving = (time - check.motionStart) / check.motionMs;
            if (moving >= checkpoint && !check.turn) { moving = checkpoint; captureTurn = true; }
            if (moving >= 1) { moving = 0; check.phase = 'return'; }
          }
          r.rig.position.copy(origin).addScaledVector(rightward, .7 * Math.sin(Math.PI * moving));
          r.rig.rotation.set(0, 0, 0);
          camera.position.set(0, 0, 0);
          camera.quaternion.setFromAxisAngle(up, .55 * Math.sin(2 * Math.PI * moving)).multiply(orientation);
          const start = performance.now(), before = backend.completedDraw;
          originalFrame(time, xrFrame);
          const drawn = backend.completedDraw > before;
          check.rows.push(read(time, drawn, performance.now() - start));
          if (drawn && captureTurn) check.turn = { ...check.capture(), capture: captureCanvas() };
          if (drawn && check.nextCapture) {
            check.nextCapture({ ...check.capture(), image: captureCanvas() });
            check.nextCapture = null;
          }
          if (reference) {
            if (drawn && check.referenceCapture && check.referenceReady()) {
              check.referenceCapture({ ...check.capture(), image: captureCanvas() });
              check.referenceCapture = null;
            }
            check.referencePending = true;
            queue.onSubmittedWorkDone().catch(error => check.gpuErrors.push(String(error)))
              .finally(() => { check.referencePending = false; });
          }
        };
        const diagnoseRanks = () => {
          const { tree, livePlan: plan } = stream, current = backend.visibility?.latest;
          const feedback = plan?.feedback ?? current;
          const toAsset = stream.matrixWorld.clone().invert();
          const eye = origin.clone().setFromMatrixPosition(camera.matrixWorld).applyMatrix4(toAsset).toArray();
          const ray = camera.getWorldDirection(origin.clone()).transformDirection(toAsset).toArray();
          const view = camera.matrixWorldInverse.clone().multiply(stream.matrixWorld).elements;
          const known = pose.scene === 'North Graveyard' ? [713, 716, 625, 624, 717, 219, 216]
            : pose.scene === 'Hungars Aerial' ? [997, 1002, 1000, 1308, 1309, 996, 999, 1001, 2, 3, 2316, 2317] : [];
          const rows = Array.from({ length: tree.leaves }, (_, leaf) => {
            const index = leaf * tree.levels, bounds = tree.bounds.slice(leaf * 6, leaf * 6 + 6);
            const shown = stream.shown[leaf], desired = stream.desired[leaf], levelZero = tree.file[index] >= 0;
            const countAt = (level, actual) => level < 0 ? 0 :
              (actual ? plan?.ranges.get(index + level)?.count : undefined) ?? tree.count[index + level];
            const zeroFile = levelZero ? stream.files[tree.file[index]] : undefined;
            let near = Infinity, far = -Infinity, entry = 0, exit = Infinity;
            for (let i = 0; i < 8; i++) {
              const depth = -(view[2] * bounds[i & 1 ? 3 : 0] + view[6] * bounds[i & 2 ? 4 : 1]
                + view[10] * bounds[i & 4 ? 5 : 2] + view[14]);
              near = Math.min(near, depth);
              far = Math.max(far, depth);
            }
            for (let axis = 0; axis < 3; axis++) {
              if (Math.abs(ray[axis]) < 1e-10) {
                if (eye[axis] < bounds[axis] || eye[axis] > bounds[axis + 3]) exit = -Infinity;
                continue;
              }
              const a = (bounds[axis] - eye[axis]) / ray[axis], b = (bounds[axis + 3] - eye[axis]) / ray[axis];
              entry = Math.max(entry, Math.min(a, b));
              exit = Math.min(exit, Math.max(a, b));
            }
            const resident = zeroFile?.state === 'resident';
            const evidence = feedback?.evidence(tree.bounds, leaf * 6, stream.matrixWorld);
            return { leaf, bounds: Array.from(bounds), shown, desired, levelZero, resident, levelZeroFileState: zeroFile?.state,
              nominalShown: countAt(shown, false), actualShown: countAt(shown, true),
              nominalToLevelZero: levelZero ? countAt(0, false) - countAt(shown, false) : null,
              actualToLevelZero: levelZero ? countAt(0, true) - countAt(shown, true) : null,
              actualDesiredToLevelZero: levelZero ? countAt(0, true) - countAt(desired, true) : null,
              rankDistance: stream.distance[leaf], rankScale: plan?.rankScale[leaf], near, far,
              nearPlaneCrossing: near <= camera.near && far > camera.near,
              centerRayEntry: exit >= entry ? entry : null, ...evidence };
          });
          const strongest = rows.filter(row => row.frontScore > 0).sort((a,b) =>
            (b.centerScore ?? 0) - (a.centerScore ?? 0) || b.frontScore - a.frontScore);
          const ranked = rows.filter(row => Number.isFinite(row.rankDistance) && row.far > camera.near && row.levelZero)
            .sort((a,b) => a.rankDistance - b.rankDistance);
          return { budget: backend.settings.selectedSplatBudget, selected: stream.stats.selected,
            configuredNear: camera.near, feedbackTime: feedback?.sampledAt, latestFeedbackTime: current?.sampledAt,
            feedbackFromPlan: feedback === plan?.feedback && !!feedback,
            topRanked: ranked.slice(0, 12), topRankedWithoutNearPlane: ranked.filter(r => !r.nearPlaneCrossing).slice(0, 12),
            topFront: strongest.slice(0, 12), topFrontWithoutNearPlane: strongest.filter(r => !r.nearPlaneCrossing).slice(0, 12),
            centerRay: rows.filter(r => r.centerRayEntry !== null).sort((a,b) => a.centerRayEntry - b.centerRayEntry).slice(0, 12),
            known: known.map(leaf => rows[leaf]).filter(Boolean) };
        };
        check.capture = () => {
          const levels = Array.from(stream.shown), { tree } = stream;
          const levelZeroRanges = levels.flatMap((level, leaf) => {
            if (level !== 0) return [];
            const index = leaf * tree.levels;
            return [{ leaf, count: stream.livePlan?.ranges.get(index)?.count ?? tree.count[index], nominal: tree.count[index] }];
          });
          const levelZeroSplats = stream.stats.liveLevelZero ?? levelZeroRanges.reduce((sum, range) => sum + range.count, 0);
          return { ...world(), ...stream.stats, collection: backend.node.collection.count, levelZeroSplats,
            visible: backend.stats.visible, levels, desired: Array.from(stream.desired), levelZeroRanges,
            ranks: debugRanks && check.phase !== 'reference' ? diagnoseRanks() : undefined,
            lodDiagnostics: window.__liveLodDiagnostics,
            livePlan: stream.livePlan ? { testedBlocks: stream.livePlan.testedBlocks, outsideSplats: stream.livePlan.outsideSplats,
              occludedSplats: stream.livePlan.occludedSplats, frontLeaves: stream.livePlan.frontLeaves } : undefined,
            visibility: backend.visibility ? { pending: backend.visibility.pending, sampleMs: backend.visibility.sampleMs,
              available: !!backend.visibility.latest } : undefined };
        };
        check.turnCapture = async () => {
          const { capture, ...snapshot } = check.turn;
          return { ...snapshot, image: await capture };
        };
        const nextImage = (slot, phase) => new Promise((resolve, reject) => {
          const deadline = setTimeout(() => { check[slot] = null; reject(Error(`No draw for ${phase} image`)); }, 15000);
          check[slot] = ({ image, ...snapshot }) => {
            clearTimeout(deadline);
            image.then(data => resolve({ ...snapshot, image: data }), reject);
          };
        });
        check.captureNext = phase => { check.phase = phase; return nextImage('nextCapture', phase); };
        check.forceLevelZero = (scope, region) => {
          const { tree } = stream;
          const clip = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).multiply(stream.matrixWorld).elements;
          const turnView = camera.matrixWorld.clone().fromArray(check.turn.camera).invert();
          const turnClip = camera.projectionMatrix.clone().multiply(turnView).multiply(stream.matrixWorld).elements;
          const intersects = (matrix, leaf, guard) => {
            const b = leaf * 6, sides = [false, false, false, false, false];
            for (let k = 0; k < 8; k++) {
              const x = tree.bounds[b + (k & 1 ? 3 : 0)], y = tree.bounds[b + (k & 2 ? 4 : 1)], z = tree.bounds[b + (k & 4 ? 5 : 2)];
              const cx = matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12];
              const cy = matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13];
              const cw = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15];
              sides[0] ||= cw > 0;
              sides[1] ||= cx >= -guard * cw; sides[2] ||= cx <= guard * cw;
              sides[3] ||= cy >= -guard * cw; sides[4] ||= cy <= guard * cw;
            }
            return sides.every(Boolean);
          };
          const levels = check.movingLevels.slice();
          const guard = scope === 'central' ? region : 1.25;
          let forcedLeaves = 0, authoredLevelZeroSplats = 0;
          stream.settings.freeze = true;
          stream.settings.underfillLimit = 0;
          stream.settings.residentBudget = 64000000;
          for (let leaf = 0; leaf < tree.leaves; leaf++) {
            const at = leaf * tree.levels;
            if (tree.file[at] < 0) continue;
            authoredLevelZeroSplats += tree.count[at];
            if (scope !== 'full' && !intersects(clip, leaf, guard) && !intersects(turnClip, leaf, guard)) continue;
            levels[leaf] = 0;
            forcedLeaves++;
          }
          stream.desired.set(levels);
          stream.stats.selected = levels.reduce((sum, level, leaf) => sum + (level < 0 ? 0 : tree.count[leaf * tree.levels + level]), 0);
          stream.changed = stream.schedulePending = true;
          check.referenceLevels = levels;
          check.phase = 'reference';
          return { scope, forcedLeaves, authoredLevelZeroSplats, requestedSplats: stream.stats.selected };
        };
        check.referenceReady = () => stream.stats.loading === 0 && stream.shown.every((level, i) => level === check.referenceLevels[i]);
        check.captureReference = poseName => {
          check.referencePose = poseName;
          return nextImage('referenceCapture', poseName);
        };
        return { scene: r.active.name, source: pose.source, stationaryDetail: r.stationaryDetail, liveDetail: r.liveDetail,
          backend: backend.stats.backend, sort: backend.node.sortMode, device: renderer.backend.device.adapterInfo?.description,
          method: backend.settings.method, maxStdDev: backend.settings.maxStdDev, profiling, viewPriority: backend.settings.viewPriority,
          adaptive: r.performanceSettings.adaptiveDetail, authoredBudget: movingBudget,
          limits: { maxBufferSize: renderer.backend.device.limits.maxBufferSize,
            maxStorageBufferBindingSize: renderer.backend.device.limits.maxStorageBufferBindingSize },
          size: [renderer.domElement.width, renderer.domElement.height], budget: backend.settings.selectedSplatBudget };
      }, { pose, size, movingBudget, priority, adaptive, profileGpu, debugRanks });

      // Re-enter the production stationary policy only after a settled moving selection.
      await page.evaluate(() => { const r = window.tourRuntime; r.stationaryDetail = false; });
      await page.waitForFunction(() => {
        const rows = window.liveVisibilityCheck.rows.slice(-12);
        return rows.length === 12 && rows.every(r => r.drawn && r.shown > 0 && r.shown === rows[0].shown && !r.loading && !r.failed);
      }, null, { timeout: 90000 });
      const { image: movingImage, ...moving } = await page.evaluate(async () => {
        const check = window.liveVisibilityCheck;
        const snapshot = await check.captureNext('warmup-capture');
        check.movingLevels = snapshot.levels;
        return snapshot;
      });
      const movingPng = Buffer.from(movingImage, 'base64');
      await fs.writeFile(path.join(folder, 'moving-control.png'), movingPng);
      console.log(`${pose.scene} loaded moving control with ${moving.shown} splats`);
      await page.evaluate(() => { window.tourRuntime.stationaryDetail = true; window.liveVisibilityCheck.phase = 'stationary'; });
      await page.waitForTimeout(holdMs);
      const { image: stationaryImage, ...stationary } = await page.evaluate(() => window.liveVisibilityCheck.captureNext('stationary-capture'));
      const stationaryPng = Buffer.from(stationaryImage, 'base64');
      await fs.writeFile(path.join(folder, 'stationary.png'), stationaryPng);

      await page.evaluate(motionMs => Object.assign(window.liveVisibilityCheck, { motionMs, phase: 'motion' }), motionMs);
      await page.waitForFunction(() => window.liveVisibilityCheck.phase === 'return', null, { timeout: 30000 });
      await page.waitForFunction(() => window.liveVisibilityCheck.rows.filter(r => r.phase === 'return').length >= 15);
      const { image: turnImage, ...turning } = await page.evaluate(() => window.liveVisibilityCheck.turnCapture());
      const turnPng = Buffer.from(turnImage, 'base64');
      await fs.writeFile(path.join(folder, 'moving-turn.png'), turnPng);
      const { image: returnImage, ...returning } = await page.evaluate(() => window.liveVisibilityCheck.captureNext('return-capture'));
      const returnPng = Buffer.from(returnImage, 'base64');
      await fs.writeFile(path.join(folder, 'return.png'), returnPng);
      const rows = await page.evaluate(() => window.liveVisibilityCheck.rows);
      await fs.writeFile(path.join(folder, 'frames.json'), JSON.stringify(rows));
      const motionRows = rows.filter(r => r.phase === 'motion');
      const firstMoved = motionRows.find(r => r.pose.some((v, i) => Math.abs(v - stationary.camera[i]) > 1e-6));
      const firstMovedDraw = motionRows.find(r => r.drawn && r.pose.some((v, i) => Math.abs(v - stationary.camera[i]) > 1e-6));

      let targetPng, targetTurn, forced;
      if (reference) {
        const refDir = path.join(reference, slug);
        targetPng = await fs.readFile(path.join(refDir, 'level-zero.png'));
        targetTurn = await fs.readFile(path.join(refDir, 'level-zero-turn.png'));
        const referenceMetrics = JSON.parse(await fs.readFile(path.join(refDir, 'metrics.json'), 'utf8'));
        assert.equal(referenceMetrics.setup.source, setup.source, 'Reference uses a different SOGS source');
        forced = referenceMetrics.forced;
      } else {
        const spec = await page.evaluate(({ referenceScope, region }) => {
          window.tourRuntime.stationaryDetail = false;
          return window.liveVisibilityCheck.forceLevelZero(referenceScope, region);
        }, { referenceScope, region });
        console.log(`${pose.scene} requesting ${spec.scope} level zero for ${spec.forcedLeaves} leaves and ${spec.requestedSplats} selected splats`);
        await page.waitForFunction(() => window.liveVisibilityCheck.referenceReady(), null, { timeout: 180000 });
        const { image: stationaryReference, ...stationaryPose } = await page.evaluate(() => window.liveVisibilityCheck.captureReference('stationary'));
        const { image: turningReference, ...turningPose } = await page.evaluate(() => window.liveVisibilityCheck.captureReference('turn'));
        forced = { ...spec, ...stationaryPose, turning: turningPose };
        targetPng = Buffer.from(stationaryReference, 'base64');
        targetTurn = Buffer.from(turningReference, 'base64');
        await fs.writeFile(path.join(folder, 'level-zero.png'), targetPng);
        await fs.writeFile(path.join(folder, 'level-zero-turn.png'), targetTurn);
      }
      for (const [snapshot, expected] of [[moving, forced], [stationary, forced], [returning, forced], [turning, forced.turning]]) {
        for (const key of ['camera', 'projection'])
          assert.ok(snapshot[key].every((v, i) => Math.abs(v - expected[key][i]) < 1e-6), `Reference ${key} does not match ${pose.scene}`);
      }
      const gpuErrors = await page.evaluate(() => window.liveVisibilityCheck.gpuErrors);
      const gpuSamples = await page.evaluate(() => window.liveVisibilityCheck.gpuSamples);
      const metrics = {
        setup, viewer, host, holdMs, motionMs, frameDelayMs, moving, stationary, turning, returning, forced, errors, gpuErrors, gpuSamples,
        frames: Object.fromEntries(['stationary', 'motion', 'return'].map(phase => [phase, summarize(rows.filter(r => r.phase === phase))])),
        firstMoved, firstMovedDraw, images: {},
      };
      for (const [name, png, target] of [['moving', movingPng, targetPng], ['stationary', stationaryPng, targetPng],
        ['return', returnPng, targetPng], ['level-zero', targetPng, targetPng], ['moving-turn', turnPng, targetTurn],
        ['level-zero-turn', targetTurn, targetTurn]]) {
        metrics.images[name] = { wide: imageError(png, target, .55), medium: imageError(png, target, .4),
          central: imageError(png, target, region), inner: imageError(png, target, .08) };
        await imageError(png, target, .55, path.join(folder, `${name}-wide.png`));
        await imageError(png, target, .4, path.join(folder, `${name}-medium.png`));
        await imageError(png, target, region, path.join(folder, `${name}-crop.png`));
      }
      await fs.writeFile(path.join(folder, 'metrics.json'), JSON.stringify(metrics, null, 2));
      console.log(JSON.stringify({ scene: pose.scene, device: setup.device, stationary: metrics.images.stationary,
        motion: metrics.frames.motion, firstMovedDraw: firstMovedDraw?.extra, errors }));
      assert.deepEqual(errors, []);
      assert.deepEqual(gpuErrors, []);
      assert.ok(firstMovedDraw?.extra === 0 && firstMovedDraw.exchange === 0, 'The first changed pose did not draw with ordinary moving detail');
      assert.equal(firstMoved?.t, firstMovedDraw.t, 'The first changed pose skipped the splat draw');
    } catch (error) {
      failures.push(error);
      console.error(pose.scene, error);
      await fs.writeFile(path.join(folder, 'failure.json'), JSON.stringify({ message: String(error), errors }, null, 2));
    } finally {
      await page.close();
    }
  }
  if (failures.length) throw new AggregateError(failures, 'Live visibility comparison failed');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
