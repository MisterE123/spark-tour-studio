import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

// Serve a built viewer to this browser alone. Keep project assets and the user's
// running export server in place. Use its normal viewer and animation loop.
const [origin, dist, out, ...scenes] = process.argv.slice(2);
const interval = Number(process.env.PAINT_CHECK_FRAME_MS ?? 0);
assert.ok(Number.isFinite(interval) && interval >= 0 && interval <= 1000);
if (!scenes.length)
  throw Error('Usage: node desktop-tour-check.mjs <export-url> <build-dir> <results-dir> <scene> [...]');
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-webgpu'] });
const files = new Set(await fs.readdir(path.join(dist, 'assets')));
await fs.mkdir(out, { recursive: true });
try {
  for (const scene of scenes) {
    const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 1152, height: 768 } });
    try {
      if (interval)
        await page.addInitScript((ms) => {
          // Test harness only. Keep native timestamps and cancellation while exposing
          // the viewer to the callback spacing of a slow desktop.
          const raf = window.requestAnimationFrame.bind(window);
          const cancel = window.cancelAnimationFrame.bind(window);
          const scheduled = new Map();
          let next = 1;
          window.requestAnimationFrame = (callback) => {
            const key = next++,
              due = performance.now() + ms;
            const tick = (now) => {
              if (now < due) {
                scheduled.set(key, raf(tick));
                return;
              }
              scheduled.delete(key);
              callback(now);
            };
            scheduled.set(key, raf(tick));
            return key;
          };
          window.cancelAnimationFrame = (key) => {
            const handle = scheduled.get(key);
            if (handle !== undefined) cancel(handle);
            scheduled.delete(key);
          };
        }, interval);
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      const url = new URL(origin);
      await page.route(url.origin + '/**', async (route) => {
        const req = new URL(route.request().url());
        if (req.pathname === url.pathname) return route.fulfill({ path: path.join(dist, 'index.html') });
        const name = req.pathname.slice((url.pathname + 'assets/').length);
        if (req.pathname.startsWith(url.pathname + 'assets/') && files.has(name))
          return route.fulfill({
            path: path.join(dist, 'assets', name),
            ...(name.endsWith('.mjs') ? { contentType: 'text/javascript' } : {}),
          });
        await route.continue();
      });
      url.searchParams.set('diagnostics', '1');
      url.searchParams.set('radixBackend', 'webgpu');
      await page.goto(url.href);
      await page.getByRole('searchbox', { name: 'Search tour contents' }).fill(scene);
      await page
        .getByRole('button', { name: 'Go to scene: ' + scene, exact: true })
        .click({ timeout: 120000 });
      await page.waitForFunction(
        () => window.tourRuntime?.ready && window.tourRuntime.mesh?.stream?.baseReady,
        null,
        { timeout: 120000 },
      );
      const pathname = path.join(out, scene.replace(/[^a-z0-9]+/gi, '-'));
      await fs.mkdir(pathname, { recursive: true });
      await page.evaluate(async () => {
        const r = window.tourRuntime;
        r.setMode('fly');
        await r.modeTransition;
        // Exercise the visitor's automatic detail option under a 425k moving budget.
        const p = r.performanceSettings;
        if (!p || !r.mesh?.stream) throw Error('Missing diagnostic controls');
        r.applyPerformance({
          ...p,
          adaptiveDetail: true,
          radix: { ...p.radix, selectedSplatBudget: 425000 },
        });
        window.desktopChecks = [];
        window.holdStationaryDetail = true;
        const update = r.backend.update.bind(r.backend);
        r.backend.update = function (...args) {
          if (window.holdStationaryDetail) args[2] = undefined;
          update(...args);
          const s = r.mesh.stats;
          if (window.desktopChecks.length < 20000)
            window.desktopChecks.push({
              at: performance.now(),
              extra: s.stationaryDetailSplats ?? 0,
              shown: s.shown,
              selected: s.selected,
              loading: s.loading,
              cap: this.settings.selectedSplatBudget,
              eligible: !!args[2],
              position: r.camera.matrixWorld.toArray().slice(12, 15),
            });
        };
      });
      await page.waitForFunction(
        () => {
          const last = window.desktopChecks.slice(-8);
          return (
            last.length === 8 && last.every((s) => s.shown > 0 && !s.loading && s.shown === last[0].shown)
          );
        },
        null,
        { timeout: 90000 },
      );
      await page.screenshot({ path: path.join(pathname, 'initial.png') });
      const baseline = await page.evaluate(() => {
        window.holdStationaryDetail = false;
        return window.desktopChecks.at(-1);
      });
      // A measured positive promotion is required. A static baseline alone cannot pass.
      await page
        .waitForFunction(() => window.desktopChecks.at(-1)?.extra >= 4096, null, { timeout: 60000 })
        .catch(() => {});
      // Allow multiple steps before photographing the stationary result.
      await page.waitForFunction((start) => window.desktopChecks.at(-1).at >= start + 6000, baseline.at);
      const painted = await page.evaluate(() => window.desktopChecks.at(-1));
      const selection = await page.evaluate(() => {
        const r = window.tourRuntime,
          stream = r.mesh.stream,
          { tree, files } = stream;
        const visible = [];
        for (let i = 0; i < tree.leaves; i++) {
          const current = stream.shown[i],
            base = i * tree.levels;
          if (current <= 0 || !stream.stationaryCoverage.visibleInMono(tree.bounds, 6 * i)) continue;
          let next = current - 1;
          while (next >= 0 && tree.file[base + next] < 0) next--;
          if (next < 0) continue;
          const fine = tree.count[base + next],
            file = files[tree.file[base + next]];
          visible.push({
            fine,
            extra: fine - tree.count[base + current],
            fileSize: file.required,
            state: file.state,
            skipped: !!file.stationaryIneligible,
          });
        }
        return {
          rangeMin: stream.settings.rangeMin,
          resident: stream.stats.residentSplats,
          limit: stream.settings.residentBudget,
          candidateCount: visible.length,
          smallest: visible.sort((a, b) => a.fine - b.fine).slice(0, 5),
          visibleResident: visible.filter((v) => v.state === 'resident').length,
        };
      });
      await page.screenshot({ path: path.join(pathname, 'stationary.png') });
      await page.keyboard.down('w');
      try {
        await page.waitForFunction(
          (p) =>
            window.desktopChecks.some((s) => s.at > p.at && s.position.some((x, i) => x !== p.position[i])),
          painted,
          { timeout: 3000 },
        );
      } finally {
        await page.keyboard.up('w');
      }
      const rows = await page.evaluate(() => window.desktopChecks);
      const firstMove = rows.find(
        (s) => s.at > painted.at && s.position.some((x, i) => x !== painted.position[i]),
      );
      const result = {
        scene,
        baseline,
        requestedIntervalMs: interval,
        medianObservedIntervalMs: rows
          .slice(1)
          .map((row, i) => row.at - rows[i].at)
          .sort((a, b) => a - b)[Math.floor((rows.length - 1) / 2)],
        painted,
        firstMove,
        selection,
        mostExtra: Math.max(...rows.map((s) => s.extra)),
        observedFrames: rows.length,
        errors,
      };
      await fs.writeFile(path.join(pathname, 'metrics.json'), JSON.stringify(result, null, 2));
      console.log(JSON.stringify(result));
      assert.ok(painted.extra >= 4096, 'Fewer than 4,096 extra splats visible after one minute on ' + scene);
      assert.equal(firstMove?.extra, 0, 'First moving frame kept stationary promotions');
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
