import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {chromium} from '@playwright/test';
import {build} from 'esbuild';
import {PNG} from 'pngjs';
import {sogLodFixture} from '../tests/sog-fixtures.mjs';

const fixture = sogLodFixture().files;
const metadata = JSON.parse(new TextDecoder().decode(fixture['lod-meta.json']));
const finest = metadata.tree.lods[0];
fixture['lod-meta.json'] = JSON.stringify({
  version: metadata.version,
  asset: metadata.asset,
  count: finest.count,
  counts: [finest.count],
  lodLevels: 1,
  filenames: [metadata.filenames[finest.file]],
  tree: {bound: metadata.tree.bound, lods: {0: {...finest, file: 0}}},
});
const {outputFiles: [bundle]} = await build({
  stdin: {
    resolveDir: fileURLToPath(new URL('../', import.meta.url)),
    contents: `
      import * as THREE from 'three';
      import {createRadixBackend} from './src/rendering/radix/index.ts';

      const requestedBackend = new URL(location.href).searchParams.get('backend');
      const backend = await createRadixBackend({
        backend: requestedBackend,
        xr: false,
        settings: {pixelRatio: 1, sortMode: 'cpu', lodRangeMax: 0},
      });
      const {renderer, node} = backend;
      renderer.setSize(256, 256);
      renderer.setClearColor('#060b10');
      document.body.style.margin = 0;
      document.body.append(renderer.domElement);
      const scene = new THREE.Scene();
      scene.add(node);
      const camera = new THREE.PerspectiveCamera(55, 1, .01, 1000);
      camera.position.set(0, 1.7, 3.5);
      camera.lookAt(0, 1.7, .1);
      const assets = [];
      const addAsset = (x) => {
        const asset = backend.createAsset('/lod-meta.json');
        asset.position.x = x;
        scene.add(asset);
        assets.push(asset);
      };

      const attempts = [];
      let rejects = 0;
      let holdNextResult = false;
      let releaseOrder;
      let onDemand = false;
      let redraw = false;
      let invalidations = 0;
      const sortKeys = node.sortKeys.bind(node);
      node.sortKeys = async (...args) => {
        attempts.push(performance.now());
        if (rejects > 0) {
          rejects--;
          onDemand = true;
          throw new Error('injected worker rejection');
        }
        const hold = holdNextResult;
        holdNextResult = false;
        const order = await sortKeys(...args);
        return hold ? new Promise(resolve => { releaseOrder = () => resolve(order); }) : order;
      };
      node.onInvalidate = () => { invalidations++; redraw = true; };

      window.snapshot = () => ({
        backend: backend.stats.backend,
        mode: node.sortMode,
        frames: backend.stats.frames,
        attempts: [...attempts],
        invalidations,
        collection: node.collection.count,
        applied: node.view.order?.collection === node.collection,
        ordered: node.view.order?.collection.count ?? 0,
        visible: backend.stats.visible,
        instances: node.geometry.instanceCount,
        held: !!releaseOrder,
        sorting: node.view.autoSorting,
        failure: node.view.sortFailure?.attempts ?? 0,
        newestPresented: assets.length > 0 && backend.hasPresented(assets.at(-1)),
      });
      window.installReplacement = () => {
        rejects = 2;
        holdNextResult = true;
        addAsset(1);
      };
      window.installThirdAsset = () => {
        onDemand = false;
        holdNextResult = true;
        addAsset(-1);
      };
      window.releaseOrder = () => {
        releaseOrder();
        releaseOrder = undefined;
      };
      window.detachAll = () => {
        const oldIndices = node.view.orderArrays;
        assets.splice(0).forEach(asset => asset.dispose());
        backend.update(camera);
        return {
          orderGone: node.view.order === undefined,
          indicesFreed: oldIndices.capacity === 0,
          instances: node.geometry.instanceCount,
          liveCollections: node.live.size,
        };
      };
      window.hideRenderer = () => { node.visible = false; };
      window.reinstall = () => { node.visible = true; addAsset(0); };
      window.closeRenderer = () => backend.dispose();
      addAsset(0);
      renderer.setAnimationLoop(time => {
        if (onDemand && !redraw) return;
        redraw = false;
        backend.update(camera, time);
        renderer.render(scene, camera);
        backend.markRendered();
      });
    `,
  },
  write: false,
  bundle: true,
  format: 'esm',
});

const server = createServer((request, response) => {
  const file = new URL(request.url, 'http://127.0.0.1').pathname.slice(1);
  if (file === 'harness.js') {
    response.setHeader('content-type', 'application/javascript');
    response.end(bundle.contents);
  } else if (Object.hasOwn(fixture, file)) {
    response.setHeader('content-type', file.endsWith('.json') ? 'application/json' : 'image/webp');
    response.end(fixture[file]);
  } else if (!file) {
    response.setHeader('content-type', 'text/html');
    response.end('<link rel="icon" href="data:,"><script type="module" src="/harness.js"></script>');
  } else {
    response.statusCode = 404;
    response.end();
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

const changedChannels = (before, after) => before.reduce((total, channel, index) => total + (channel !== after[index]), 0);
const pixels = async page => PNG.sync.read(await page.screenshot()).data;
const releaseOrder = page => page.evaluate(() => window.releaseOrder());

try {
  for (const backend of ['webgpu-gl', 'webgpu']) {
    const graphicsArgs = backend === 'webgpu-gl'
      ? ['--use-angle=swiftshader']
      : ['--use-webgpu-adapter=swiftshader', ...(process.platform === 'win32' ? ['--use-angle=d3d11-warp'] : [])];
    const browser = await chromium.launch({
      channel: 'chromium',
      args: ['--enable-unsafe-swiftshader', '--enable-unsafe-webgpu', ...graphicsArgs],
    });
    try {
      const page = await browser.newPage({viewport: {width: 256, height: 256}});
      page.setDefaultTimeout(20000);
      const consoleErrors = [];
      const pageErrors = [];
      page.on('pageerror', error => pageErrors.push(error.message));
      page.on('console', message => {
        if (message.type() === 'error') consoleErrors.push(message.text());
      });
      await page.goto('http://127.0.0.1:' + server.address().port + '/?backend=' + backend);
      await page.waitForFunction(() => window.snapshot?.().newestPresented);
      const initial = await page.evaluate(() => window.snapshot());
      assert.equal(initial.backend, backend);
      assert.equal(initial.mode, 'cpu');
      assert.equal(initial.visible, 256);
      assert.ok(initial.applied);
      const before = await pixels(page);

      await page.evaluate(() => window.installReplacement());
      await page.waitForFunction(() => window.snapshot().held);
      const pending = await page.evaluate(() => window.snapshot());
      assert.equal(pending.collection, 512);
      assert.equal(pending.ordered, 256);
      assert.equal(pending.failure, 2);
      assert.equal(pending.applied, false);
      assert.equal(pending.newestPresented, false);
      const [first, second, third] = pending.attempts.slice(initial.attempts.length);
      assert.equal(pending.attempts.length - initial.attempts.length, 3);
      assert.ok(second - first >= 100 && third - second >= 200, 'retry deadlines increase after consecutive failures');
      assert.equal(pending.invalidations - initial.invalidations, 2, 'on-demand frames resumed via each retry timer');
      assert.equal(changedChannels(before, await pixels(page)), 0, 'the last applied geometry remains visible during replacement');

      await releaseOrder(page);
      await page.waitForFunction(() => {
        const state = window.snapshot();
        return state.applied && state.visible === 512 && state.newestPresented && state.failure === 0;
      });
      assert.ok(changedChannels(before, await pixels(page)) > 100, 'the replacement reaches the rendered image');

      await page.evaluate(() => window.installThirdAsset());
      await page.waitForFunction(() => window.snapshot().held);
      const beforeUnload = await page.evaluate(() => window.snapshot());
      assert.equal(beforeUnload.collection, 768, 'paging resumes after a successful retry');
      assert.equal(beforeUnload.ordered, 512);
      const detached = await page.evaluate(() => window.detachAll());
      assert.deepEqual(detached, {orderGone: true, indicesFreed: true, instances: 0, liveCollections: 1});
      await page.waitForFunction(frames => window.snapshot().frames > frames + 2, beforeUnload.frames);
      const activeEmptyPixels = await pixels(page);
      assert.ok(changedChannels(before, activeEmptyPixels) > 100, 'unload clears the old image while the worker is still in flight');
      await releaseOrder(page);
      await page.waitForFunction(() => !window.snapshot().sorting && window.snapshot().visible === 0);
      const settled = await page.evaluate(() => window.snapshot());
      assert.equal(settled.ordered, 0, 'the stale order was not applied');
      assert.equal(settled.instances, 0);
      assert.equal(changedChannels(activeEmptyPixels, await pixels(page)), 0);
      await page.evaluate(() => window.hideRenderer());
      await page.waitForFunction(frames => window.snapshot().frames > frames + 2, settled.frames);
      assert.equal(changedChannels(activeEmptyPixels, await pixels(page)), 0, 'empty rendering matches the hidden splat renderer');

      await page.evaluate(() => window.reinstall());
      await page.waitForFunction(() => window.snapshot().newestPresented && window.snapshot().visible === 256);
      assert.equal(changedChannels(before, await pixels(page)), 0, 'fresh content renders after the stale order retires');
      await page.evaluate(() => window.closeRenderer());
      assert.deepEqual(pageErrors, []);
      assert.equal(consoleErrors.length, 2);
      assert.ok(consoleErrors.every(error => error.includes('injected worker rejection')), consoleErrors.join('\n'));
      console.log(backend + ' CPU sort recovered, retained replacement imagery and cleared unloaded geometry with a sort in flight.');
    } finally {
      await browser.close();
    }
  }
} finally {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
