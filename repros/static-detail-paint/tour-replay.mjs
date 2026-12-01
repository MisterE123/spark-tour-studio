import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import * as THREE from 'three';
import { headMotionSamples, checkEyeMotion } from './tour-micro-pose.mjs';

// Replay a local export. Captured matrices and tour assets stay outside Git.
const [url, output, ...packets] = process.argv.slice(2);
if (!url || !output || !packets.length)
  throw Error(
    'Usage: node repros/static-detail-paint/tour-replay.mjs <export URL> <results directory> <pose.json> [...]',
  );
await fs.mkdir(output, { recursive: true });
const work = await fs.mkdtemp(path.join(os.tmpdir(), 'radix-paint-replay-'));
const selector = path.join(work, 'selector.mjs');
const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: ['--enable-unsafe-webgpu'],
});
try {
  await build({
    stdin: {
      contents:
        "export * from './src/rendering/radix/sog/lod.ts'; export {StereoCoverage} from './src/rendering/radix/sog/stereo-coverage.ts';",
      resolveDir: process.cwd(),
    },
    bundle: true,
    outfile: selector,
    platform: 'node',
    format: 'esm',
  });
  const lod = await import(pathToFileURL(selector));
  const targetClass = (
    await build({
      stdin: { contents: "export {RenderTarget} from 'three';", resolveDir: process.cwd() },
      bundle: true,
      write: false,
      format: 'iife',
      globalName: 'PaintProbe',
    })
  ).outputFiles[0].text;
  for (const packet of packets) {
    const pose = JSON.parse(await fs.readFile(packet));
    const page = await browser.newPage({ ignoreHTTPSErrors: true, bypassCSP: true });
    try {
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      const response = await page.request.get(new URL(pose.source, url).href);
      assert.equal(response.status(), 200);
      const tree = lod.parseLod(await response.json(), response.url());
      const world = new THREE.Matrix4().fromArray(pose.mesh);
      const eyes = pose.eyes.map(({ world, proj }) => {
        const c = new THREE.PerspectiveCamera();
        c.matrixWorld.fromArray(world);
        c.matrixWorldInverse.copy(c.matrixWorld).invert();
        c.projectionMatrix.fromArray(proj);
        c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
        return c;
      });
      const stereo = new lod.StereoCoverage();
      stereo.update(eyes, world);
      const inverse = world.clone().invert();
      const eye = new THREE.Vector3()
        .setFromMatrixPosition(eyes[0].matrixWorld)
        .lerp(new THREE.Vector3().setFromMatrixPosition(eyes[1].matrixWorld), 0.5)
        .applyMatrix4(inverse);
      const forward = new THREE.Vector3()
        .setFromMatrixColumn(eyes[0].matrixWorld, 2)
        .negate()
        .transformDirection(inverse);
      const a = pose.actual,
        p = pose.eyes[0].proj;
      const fov = lod.fovScale(
        THREE.MathUtils.radToDeg(2 * Math.atan(1 / Math.abs(p[5]))),
        Math.abs(p[5] / p[0]),
      );
      const scale = world.getMaxScaleOnAxis();
      const settings = {
        ...lod.defaultLodSettings(false),
        splatBudget: a.selectedSplatBudget,
        baseDistance: a.lodBaseDistance,
        multiplier: a.lodMultiplier,
        rangeMin: a.lodRangeMin,
        rangeMax: a.lodRangeMax,
        behindPenalty: a.lodBehindPenalty,
        budgetMode: a.lodBudgetMode,
        coverage: a.coverage,
        viewPriority: a.viewPriority,
        preferNearbySurfaces: true,
      };
      const levels = new Int8Array(tree.leaves);
      const count = lod.selectLevels(
        tree,
        eye,
        forward,
        settings,
        levels,
        new Float32Array(tree.leaves),
        fov,
        0.35 / scale,
        undefined,
        stereo,
        {},
      );
      const candidates = [];
      const box = new THREE.Box3();
      for (let i = 0; i < levels.length; i++) {
        if (levels[i] <= 0 || tree.file[i * tree.levels] < 0 || stereo.outside(tree.bounds, i * 6, 0))
          continue;
        box.min.fromArray(tree.bounds, i * 6);
        box.max.fromArray(tree.bounds, i * 6 + 3);
        const near = box.distanceToPoint(eye);
        const distance = Math.max(near, 0.15 * box.getCenter(new THREE.Vector3()).distanceTo(eye)) * scale;
        candidates.push({
          i,
          distance,
          extra: tree.count[i * tree.levels] - tree.count[i * tree.levels + levels[i]],
        });
      }
      candidates.sort((x, y) => x.distance - y.distance || x.i - y.i);
      const fine = Int8Array.from(levels);
      const upgrades = [],
        extraBudget = Number(process.env.PAINT_EXTRA_SPLATS || 1200000);
      assert.ok(Number.isFinite(extraBudget) && extraBudget > 0);
      let extra = 0;
      for (const c of candidates) {
        if (extra + c.extra > extraBudget) continue;
        fine[c.i] = 0;
        extra += c.extra;
        upgrades.push(c);
      }
      assert.ok(extra > 0);
      const width = pose.eyes[0].vp[2],
        height = pose.eyes[0].vp[3];
      // Approximate near-first order from the centers of the upgraded boxes.
      // This measures a scheduling policy, independent of the compositing test.
      const tiles = Array.from({ length: 16 }, (_, i) => ({
        x: i % 4,
        y: Math.floor(i / 4),
        distance: Infinity,
      }));
      for (const { i, distance } of upgrades) {
        box.min.fromArray(tree.bounds, i * 6);
        box.max.fromArray(tree.bounds, i * 6 + 3);
        const center = box.getCenter(new THREE.Vector3()).applyMatrix4(world).project(eyes[0]);
        if (Math.abs(center.x) >= 1 || Math.abs(center.y) >= 1 || Math.abs(center.z) > 1) continue;
        const tile = tiles[Math.floor((1 - center.y) * 2) * 4 + Math.floor((1 + center.x) * 2)];
        tile.distance = Math.min(tile.distance, distance);
      }
      tiles.sort((a, b) => a.distance - b.distance || a.y - b.y || a.x - b.x);
      const caseName = pose.scene + (pose.viewName ? ' ' + pose.viewName : '');
      const dir = path.join(output, caseName.replace(/[^a-z0-9]+/gi, '-'));
      await fs.mkdir(dir, { recursive: true });
      const dest = new URL(url);
      dest.searchParams.set('diagnostics', '1');
      dest.searchParams.set('radixBackend', 'webgpu');
      await page.goto(dest.href);
      await page.getByRole('searchbox', { name: 'Search tour contents' }).fill(pose.scene);
      await page
        .getByRole('button', { name: 'Go to scene: ' + pose.scene, exact: true })
        .click({ timeout: 90000 });
      await page.waitForFunction(
        () => window.tourRuntime?.ready && window.tourRuntime.mesh?.stream?.baseReady,
        null,
        { timeout: 120000 },
      );
      await page.addScriptTag({ content: targetClass });
      await page.evaluate(
        ({ pose, width, height }) => {
          const r = window.tourRuntime,
            c = r.camera,
            renderer = r.renderer,
            stream = r.mesh.stream;
          r.applyPerformance({ ...pose.settings, adaptiveDetail: false, pixelRatio: 1 });
          renderer.setAnimationLoop(null);
          renderer.setPixelRatio(1);
          renderer.setSize(width, height, false);
          if (!renderer.backend.device) throw Error('This run requires WebGPU');
          if (stream.matrixWorld.elements.some((v, i) => Math.abs(v - pose.mesh[i]) > 1e-5))
            throw Error('Scene alignment differs from captured pose');
          c.removeFromParent();
          c.matrixAutoUpdate = false;
          c.matrix.fromArray(pose.eyes[0].world);
          c.updateMatrixWorld(true);
          c.projectionMatrix.fromArray(pose.eyes[0].proj);
          c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
          stream.settings.freeze = true;
          stream.settings.underfillLimit = 0;
          stream.settings.residentBudget = 30000000;
          const draw = () => r.backend.renderFrame(() => renderer.render(r.scene, c));
          window.paintReplay = { r, c, renderer, stream, draw, width, height };
        },
        { pose, width, height },
      );
      const results = {
        scene: pose.scene,
        view: pose.viewName,
        source: pose.source,
        eye: 'left',
        width,
        height,
        base: count,
        extra,
        upgradedLeaves: upgrades.length,
        variants: {},
      };
      for (const [name, wanted, n] of [
        ['moving', levels, count],
        ['static-fine', fine, count + extra],
      ]) {
        await page.evaluate(
          async ({ levels, total }) => {
            const { r, c, renderer, stream, draw } = window.paintReplay,
              end = performance.now() + 120000;
            stream.desired.set(levels);
            stream.stats.selected = total;
            stream.changed = true;
            stream.schedulePending = true;
            while (performance.now() < end) {
              r.backend.update(c, performance.now());
              draw();
              r.backend.markRendered();
              if (
                !stream.stats.loading &&
                stream.shown.every((v, i) => v === levels[i]) &&
                r.backend.stats.shown === total
              )
                break;
              await new Promise((resolve) => setTimeout(resolve, 12));
            }
            if (
              !stream.shown.every((v, i) => v === levels[i]) ||
              r.backend.stats.shown !== total ||
              stream.stats.failed
            )
              throw Error('Unsettled test selection');
            await renderer.backend.device.queue.onSubmittedWorkDone();
          },
          { levels: Array.from(wanted), total: n },
        );
        const result = await page.evaluate(
          async ({ tiled, tiles, baseline, baseCount }) => {
            const { renderer, draw, width, height } = window.paintReplay,
              device = renderer.backend.device,
              q = device.queue;
            const target = new PaintProbe.RenderTarget(width, height, { depthBuffer: true, samples: 0 });
            const info = device.adapterInfo;
            const clear = async () => {
              renderer.setScissorTest(false);
              renderer.setRenderTarget(target);
              renderer.clear();
              await q.onSubmittedWorkDone();
            };
            const timed = async (afterDraw) => {
              const t = performance.now();
              draw();
              afterDraw?.();
              const submit = performance.now();
              await q.onSubmittedWorkDone();
              return { submitMs: submit - t, elapsedMs: performance.now() - t };
            };
            const image = async (source = target) => {
              const raw = await renderer.readRenderTargetPixelsAsync(source, 0, 0, width, height);
              const stride = Math.ceil((width * 4) / 256) * 256,
                im = new ImageData(width, height);
              for (let y = 0; y < height; y++)
                im.data.set(raw.subarray(y * stride, y * stride + width * 4), y * width * 4);
              return im;
            };
            const png = (im) => {
              const canv = document.createElement('canvas');
              canv.width = width;
              canv.height = height;
              canv.getContext('2d').putImageData(im, 0, 0);
              return canv.toDataURL('image/png').split(',')[1];
            };
            const full = [],
              tile = [];
            try {
              renderer.autoClear = true;
              await clear();
              for (let i = 0; i < 4; i++) await timed();
              for (let i = 0; i < 15; i++) full.push(await timed());
              const reference = await image();
              if (!reference.data.some((v, i) => i % 4 !== 3 && v > 16)) throw Error('Empty reference');
              let different = 0,
                maxDelta = 0,
                meanDelta = 0,
                progressPng,
                recovery;
              if (tiled) {
                const plate = window.paintReplay.movingTarget;
                const coarse = await image(plate);
                renderer.setScissorTest(true);
                target.scissorTest = true;
                for (const { x, y } of tiles) {
                  const x0 = Math.floor((width * x) / 4),
                    y0 = Math.floor((height * y) / 4);
                  const w = Math.floor((width * (x + 1)) / 4) - x0,
                    h = Math.floor((height * (y + 1)) / 4) - y0;
                  target.scissor.set(x0, y0, w, h);
                  // Keep the background clear and alpha blend in scratch; only
                  // replace the finished rectangle on the persistent coarse image.
                  tile.push(
                    await timed(() => {
                      const encoder = device.createCommandEncoder(),
                        origin = { x: x0, y: y0 };
                      encoder.copyTextureToTexture(
                        { texture: renderer.backend.get(target.texture).texture, origin },
                        { texture: renderer.backend.get(plate.texture).texture, origin },
                        { width: w, height: h },
                      );
                      q.submit([encoder.finish()]);
                    }),
                  );
                  if (tile.length === 1) {
                    const first = await image(plate);
                    for (let i = 0; i < first.data.length; i++) {
                      const px = (i >> 2) % width,
                        py = Math.floor((i >> 2) / width);
                      const expected =
                        px >= x0 && px < x0 + w && py >= y0 && py < y0 + h ? reference : coarse;
                      if (first.data[i] !== expected.data[i])
                        throw Error(
                          'First painted tile differs from its fine or coarse reference at pixel ' +
                            px +
                            ',' +
                            py,
                        );
                    }
                  }
                  if (tile.length === 4) progressPng = png(await image(plate));
                }
                const accumulated = await image(plate);
                for (let i = 0; i < accumulated.data.length; i++) {
                  const d = Math.abs(accumulated.data[i] - reference.data[i]);
                  if (d) different++;
                  meanDelta += d;
                  maxDelta = Math.max(maxDelta, d);
                }
                meanDelta /= accumulated.data.length;
                if (different)
                  throw Error('Completed plate differs from one-shot reference: ' + different + ' channels');
                // Keep the moving levels resident during this experiment. Switch
                // back to those exact levels on the first tick after a head turn.
                // Readbacks for verification happen after the timed draw.
                const { r, c, stream } = window.paintReplay;
                renderer.setScissorTest(false);
                target.scissorTest = false;
                target.scissor.set(0, 0, width, height);
                renderer.autoClear = true;
                const start = performance.now();
                c.matrix.multiply(c.matrix.clone().makeRotationY(Math.PI / 30));
                c.updateMatrixWorld(true);
                stream.desired.set(baseline);
                stream.stats.selected = baseCount;
                stream.changed = true;
                stream.schedulePending = true;
                const updateAndDraw = () => {
                  r.backend.update(c, performance.now());
                  draw();
                  r.backend.markRendered();
                };
                updateAndDraw();
                const submitMs = performance.now() - start;
                await q.onSubmittedWorkDone();
                const elapsedMs = performance.now() - start,
                  firstShown = stream.stats.shown;
                const first = await image();
                for (let k = 0; k < 8; k++) {
                  await new Promise((resolve) => requestAnimationFrame(resolve));
                  updateAndDraw();
                }
                await q.onSubmittedWorkDone();
                const settled = await image();
                let firstToSettled = 0,
                  firstToOld = 0;
                for (let i = 0; i < first.data.length; i++) {
                  if (i % 4 === 3) continue;
                  firstToSettled += Math.abs(first.data[i] - settled.data[i]);
                  firstToOld += Math.abs(first.data[i] - coarse.data[i]);
                }
                const channels = width * height * 3;
                recovery = {
                  yawDegrees: 6,
                  firstShown,
                  settledShown: stream.stats.shown,
                  submitMs,
                  elapsedMs,
                  meanRgbErrorToSettled: firstToSettled / channels,
                  meanRgbErrorToOldPose: firstToOld / channels,
                };
                if (firstToOld <= firstToSettled || firstShown !== baseCount)
                  throw Error('Unable to restore moving view on first draw: ' + JSON.stringify(recovery));
              }
              if (!tiled) window.paintReplay.movingTarget = target;
              return {
                adapter: info
                  ? { vendor: info.vendor, description: info.description, architecture: info.architecture }
                  : null,
                full,
                tile,
                different,
                maxDelta,
                meanDelta,
                png: png(reference),
                progressPng,
                recovery,
              };
            } finally {
              renderer.setScissorTest(false);
              renderer.setRenderTarget(null);
              renderer.autoClear = true;
              if (tiled) {
                target.dispose();
                window.paintReplay.movingTarget.dispose();
              }
            }
          },
          { tiled: name === 'static-fine', tiles, baseline: Array.from(levels), baseCount: count },
        );
        if (result.progressPng) {
          await fs.writeFile(path.join(dir, 'four-tiles.png'), Buffer.from(result.progressPng, 'base64'));
          delete result.progressPng;
        }
        await fs.writeFile(path.join(dir, name + '.png'), Buffer.from(result.png, 'base64'));
        delete result.png;
        results.variants[name] = result;
        console.log(
          pose.scene,
          name,
          n,
          'splats',
          result.full.map((s) => s.elapsedMs.toFixed(1)).join(' '),
          'ms; tile mean pixel delta',
          result.meanDelta,
        );
      }
      const partial = Int8Array.from(levels);
      let promoted = 0;
      for (const upgrade of upgrades) {
        partial[upgrade.i] = 0;
        promoted += upgrade.extra;
        if (promoted >= extra / 4) break;
      }
      results.microPose = await page.evaluate(checkEyeMotion, {
        stages: [
          { name: 'moving', levels: Array.from(levels), total: count },
          { name: 'held-partial', levels: Array.from(partial), total: count + promoted },
          { name: 'fine', levels: Array.from(fine), total: count + extra },
        ],
        eyes: pose.eyes,
        samples: headMotionSamples(pose.eyes),
      });
      console.log(caseName, results.microPose.length, 'first-eye movement comparisons');
      assert.deepEqual(errors, []);
      await fs.writeFile(path.join(dir, 'metrics.json'), JSON.stringify(results, null, 2));
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
  await fs.rm(work, { recursive: true, force: true });
}
