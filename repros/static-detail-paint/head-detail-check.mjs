import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';

const [origin, build, out, ...packets] = process.argv.slice(2);
if (!packets.length) throw Error('Usage: node head-detail-check.mjs <export-url> <build-dir> <results-dir> <pose.json> [...]');
const reference = process.env.HEAD_DETAIL_REFERENCE;
const duration = Number(process.env.HEAD_DETAIL_SECONDS ?? 12);
assert.ok(Number.isFinite(duration) && duration > 0 && duration <= 120);
const width = 960, height = 960, region = .24;
const PNG = createRequire(import.meta.url)('pngjs').PNG;
const entry = await fs.readFile(path.join(build, 'index.html'), 'utf8');
const assets = new Set(await fs.readdir(path.join(build, 'assets')));
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-webgpu'] });

function compare(image, target, fraction) {
  const a = PNG.sync.read(image), b = PNG.sync.read(target);
  assert.deepEqual([a.width, a.height, b.width, b.height], [width, height, width, height]);
  const start = Math.ceil(width * (.5 - fraction / 2)), end = Math.floor(width * (.5 + fraction / 2));
  const light = (pixels, index) => .2126 * pixels[index] + .7152 * pixels[index + 1] + .0722 * pixels[index + 2];
  let rgbSquared = 0, edgeSquared = 0;
  for (let y = start; y < end; y++) {
    for (let x = start; x < end; x++) {
      const i = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) rgbSquared += (a.data[i + c] - b.data[i + c]) ** 2;
      const d = light(a.data, i) - light(b.data, i);
      for (const j of [i + 4, i + 4 * width]) edgeSquared += (d - light(a.data, j) + light(b.data, j)) ** 2;
    }
  }
  const pixels = (end - start) ** 2;
  return {
    rgbRmse: Math.sqrt(rgbSquared / (3 * pixels)),
    luminanceGradientRmse: Math.sqrt(edgeSquared / (2 * pixels)),
  };
}

try {
  for (const packet of packets) {
    const pose = JSON.parse(await fs.readFile(packet, 'utf8'));
    const dir = path.join(out, pose.scene.replace(/[^a-z0-9]+/gi, '-'));
    await fs.mkdir(dir, { recursive: true });
    const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width, height } });
    try {
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const url = new URL(origin);
      await page.route(url.origin + '/**', route => {
        const name = new URL(route.request().url()).pathname;
        if (name === url.pathname) return route.fulfill({ body: entry, contentType: 'text/html' });
        const assetPath = name.slice((url.pathname + 'assets/').length);
        if (name.startsWith(url.pathname + 'assets/') && assets.has(assetPath))
          return route.fulfill({
            path: path.join(build, 'assets', assetPath),
            ...(assetPath.endsWith('.mjs') ? { contentType: 'text/javascript' } : {}),
          });
        return route.continue();
      });
      url.searchParams.set('diagnostics', '1');
      url.searchParams.set('radixBackend', 'webgpu');
      await page.goto(url.href);
      await page.getByRole('searchbox', { name: 'Search tour contents' }).fill(pose.scene);
      await page.getByRole('button', { name: 'Go to scene: ' + pose.scene, exact: true }).click({ timeout: 90000 });
      await page.waitForFunction(
        () => window.tourRuntime?.ready && window.tourRuntime.mesh?.stream?.baseReady,
        null, { timeout: 120000 },
      );
      const setup = await page.evaluate(({ pose, width, height, region }) => {
        const r = window.tourRuntime, { camera, renderer, mesh } = r, { stream } = mesh;
        renderer.setAnimationLoop(null);
        if (!renderer.backend.device || r.backend.node.sortMode !== 'gpu') throw Error('WebGPU GPU sorting required');
        if (r.active.source !== pose.source ||
          stream.matrixWorld.elements.some((v, i) => Math.abs(v - pose.mesh[i]) > 1e-5))
          throw Error('Scene source or transform does not match the capture');
        r.applyPerformance({
          ...r.performanceSettings, adaptiveDetail: false, pixelRatio: 1,
          radix: { ...r.performanceSettings.radix, selectedSplatBudget: 425000 },
        });
        renderer.setPixelRatio(1);
        renderer.setSize(width, height, false);
        renderer.domElement.style.cssText =
          'position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;z-index:2147483647!important';
        document.body.appendChild(renderer.domElement);
        r.fade.visible = r.bubbles.visible = r.viewMarkers.visible = false;
        camera.removeFromParent();
        camera.matrixAutoUpdate = false;
        const [left, right] = pose.eyes;
        camera.matrix.fromArray(left.world);
        for (let i = 12; i < 15; i++) camera.matrix.elements[i] = (left.world[i] + right.world[i]) / 2;
        camera.matrixWorldNeedsUpdate = true;
        camera.updateMatrixWorld(true);
        // Use a symmetric lens so the sampled patch is centered on the physical forward direction.
        camera.projectionMatrix.fromArray(left.proj);
        camera.projectionMatrix.elements[0] = left.proj[5] * height / width;
        camera.projectionMatrix.elements[8] = camera.projectionMatrix.elements[9] = 0;
        camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
        const { tree } = stream;
        const clip = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).multiply(stream.matrixWorld).elements;
        const intersects = (leaf) => {
          const b = leaf * 6, sides = new Uint8Array(5);
          for (let k = 0; k < 8; k++) {
            const x = tree.bounds[b + (k & 1 ? 3 : 0)], y = tree.bounds[b + (k & 2 ? 4 : 1)];
            const z = tree.bounds[b + (k & 4 ? 5 : 2)];
            const cx = clip[0] * x + clip[4] * y + clip[8] * z + clip[12];
            const cy = clip[1] * x + clip[5] * y + clip[9] * z + clip[13];
            const cw = clip[3] * x + clip[7] * y + clip[11] * z + clip[15];
            sides[0] ||= cw > 0;
            sides[1] ||= cx >= -region * cw;
            sides[2] ||= cx <= region * cw;
            sides[3] ||= cy >= -region * cw;
            sides[4] ||= cy <= region * cw;
          }
          return sides.every(Boolean);
        };
        const available = Array.from({ length: tree.leaves }, (_, i) => i)
          .filter(i => tree.file[i * tree.levels] >= 0 && intersects(i));
        const inverseWorld = stream.matrixWorld.clone().invert();
        const eye = camera.position.clone().setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverseWorld).toArray();
        const ray = camera.getWorldDirection(camera.position.clone()).transformDirection(inverseWorld).toArray();
        const distanceOnRay = (leaf) => {
          let lo = 0, hi = Infinity;
          for (let axis = 0; axis < 3; axis++) {
            const min = tree.bounds[leaf * 6 + axis], max = tree.bounds[leaf * 6 + axis + 3];
            if (Math.abs(ray[axis]) < 1e-9) {
              if (eye[axis] < min || eye[axis] > max) return Infinity;
              continue;
            }
            const a = (min - eye[axis]) / ray[axis], b = (max - eye[axis]) / ray[axis];
            lo = Math.max(lo, Math.min(a, b));
            hi = Math.min(hi, Math.max(a, b));
          }
          return hi >= lo ? lo : Infinity;
        };
        const rayHits = available.map(leaf => ({ leaf, distance: distanceOnRay(leaf) }))
          .filter(hit => Number.isFinite(hit.distance)).sort((a, b) => a.distance - b.distance);
        const metrics = () => {
          const histogram = {};
          for (const leaf of available) histogram[stream.shown[leaf]] = (histogram[stream.shown[leaf]] ?? 0) + 1;
          return {
            ...stream.stats, histogram, available: available.length,
            centerRay: rayHits.map(hit => ({ ...hit, level: stream.shown[hit.leaf] })),
          };
        };
        const queue = renderer.backend.device.queue;
        const draw = () => r.backend.renderFrame(() => renderer.render(r.scene, camera));
        const tick = async (stationary) => {
          r.backend.update(camera, performance.now(), stationary ? { asset: mesh, maxBudget: r.backend.settings.selectedSplatBudget } : undefined);
          if (draw() !== false) r.backend.markRendered();
          await queue.onSubmittedWorkDone();
          await new Promise(resolve => setTimeout(resolve, 24));
        };
        const settle = async () => {
          let stable = 0, last = -1;
          const end = performance.now() + 90000;
          while (performance.now() < end) {
            await tick(false);
            const { shown, loading, failed } = stream.stats;
            if (failed) throw Error('SOGS chunk failed');
            stable = shown > 0 && !loading && last === shown ? stable + 1 : 0;
            if (stable === 8) return;
            last = shown;
          }
          throw Error('SOGS selection did not settle');
        };
        window.headDetailCheck = {
          stream, available, metrics, tick, settle,
          collectionMatches: levels => stream.shown.every((level, i) => level === levels[i]),
        };
        return { camera: camera.matrixWorld.toArray(), projection: camera.projectionMatrix.toArray(), budget: r.backend.settings.selectedSplatBudget };
      }, { pose, width, height, region });
      const moving = await page.evaluate(async () => {
        const h = window.headDetailCheck;
        await h.settle();
        h.moving = h.stream.shown.slice();
        return h.metrics();
      });
      console.log('Moving', pose.scene, moving.shown, moving.histogram);
      await page.screenshot({ path: path.join(dir, 'moving.png') });
      const stationary = await page.evaluate(async seconds => {
        const h = window.headDetailCheck, end = performance.now() + seconds * 1000;
        while (performance.now() < end) await h.tick(true);
        return h.metrics();
      }, duration);
      console.log('Stationary', pose.scene, stationary.shown, stationary.histogram);
      const stationaryPng = await page.screenshot({ path: path.join(dir, 'stationary.png') });
      const afterEligibilityDrop = await page.evaluate(async () => {
        const h = window.headDetailCheck;
        await h.tick(false);
        return h.metrics();
      });
      let targetPng, forced;
      if (!reference) {
        forced = await page.evaluate(async () => {
          const h = window.headDetailCheck, { stream } = h;
          const levels = h.moving.slice(), { tree } = stream;
          for (const leaf of h.available) levels[leaf] = 0;
          stream.settings.freeze = true;
          stream.settings.underfillLimit = 0;
          stream.settings.residentBudget = 30000000;
          stream.desired.set(levels);
          stream.stats.selected = levels.reduce((total, level, leaf) => total + (level >= 0 ? tree.count[leaf * tree.levels + level] : 0), 0);
          stream.changed = stream.schedulePending = true;
          await h.settle();
          if (!h.collectionMatches(levels)) throw Error('The forced level-zero reference did not reach its exact selection');
          return h.metrics();
        });
        targetPng = await page.screenshot({ path: path.join(dir, 'level-zero.png') });
      } else {
        const refDir = path.join(reference, path.basename(dir));
        targetPng = await fs.readFile(path.join(refDir, 'level-zero.png'));
        const baseline = JSON.parse(await fs.readFile(path.join(refDir, 'metrics.json'), 'utf8'));
        assert.deepEqual(setup, baseline.setup, 'Mismatched camera, projection or moving budget');
        forced = baseline.forced;
      }
      assert.ok(moving.available > 0, 'No available level-zero leaves in center crop');
      assert.equal(forced.histogram[0], forced.available, 'Reference lacks level zero in the measured region');
      assert.equal(afterEligibilityDrop.stationaryDetailSplats, 0, 'Stationary detail survived interruption');
      const movingPng = await fs.readFile(path.join(dir, 'moving.png'));
      const result = {
        scene: pose.scene, duration, region, width, height, setup, moving, stationary, afterEligibilityDrop, forced,
        movingError: compare(movingPng, targetPng, region),
        stationaryError: compare(stationaryPng, targetPng, region),
        innerMovingError: compare(movingPng, targetPng, .08),
        innerStationaryError: compare(stationaryPng, targetPng, .08),
        errors,
      };
      await fs.writeFile(path.join(dir, 'metrics.json'), JSON.stringify(result, null, 2));
      console.log(JSON.stringify(result));
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
