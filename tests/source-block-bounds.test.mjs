import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {transform} from 'esbuild';
import {chromium} from '@playwright/test';

const adapterKind = process.env.SPARK_SOURCE_BLOCK_WEBGPU_TEST;

test('resident extended splat bounds cover cross-layer texels and the final partial block', {
  skip: !adapterKind,
}, async () => {
  const source = await readFile(new URL('../src/rendering/radix/sog/source-block-bounds.ts', import.meta.url), 'utf8');
  const {code} = await transform(source + '\nexport {shader};', {loader: 'ts', format: 'esm'});
  const browser = await chromium.launch({
    channel: process.env.SPARK_TEST_BROWSER_CHANNEL ?? 'chrome',
    args: adapterKind === 'software'
      ? ['--use-webgpu-adapter=swiftshader', '--enable-unsafe-swiftshader', '--enable-unsafe-webgpu',
        ...(process.platform === 'win32' ? ['--use-angle=d3d11-warp'] : [])]
      : ['--enable-unsafe-webgpu'],
  });
  try {
    const page = await browser.newPage();
    const origin = 'http://127.0.0.1:40009/';
    await page.route(origin, route => route.fulfill({body: '<title>Source block bounds</title>', contentType: 'text/html'}));
    await page.goto(origin);
    const result = await page.evaluate(async ({code, adapterKind}) => {
      const adapter = await navigator.gpu.requestAdapter({forceFallbackAdapter: adapterKind === 'software'});
      if (!adapter || (adapterKind === 'software' && !adapter.info.isFallbackAdapter)) {
        throw Error('Expected a ' + adapterKind + ' WebGPU adapter');
      }
      const device = await adapter.requestDevice();
      const module = await import(URL.createObjectURL(new Blob([code], {type: 'text/javascript'})));
      const compilation = await device.createShaderModule({code: module.shader}).getCompilationInfo();
      const errors = compilation.messages.filter(message => message.type === 'error');
      if (errors.length) throw Error(errors.map(message => message.message).join('\n'));
      const width = 64, height = 3, layers = 4, count = 389;
      const size = {width, height, depthOrArrayLayers: layers};
      const centers = device.createTexture({size, format: 'rgba32uint', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST});
      const scales = device.createTexture({size, format: 'rgba32uint', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST});
      try {
        const a = new Uint32Array(width * height * layers * 4), b = new Uint32Array(a.length);
        const xyz = new Float32Array(a.buffer);
        const cases = [
          {index: 3, center: [-9, 4, 0], logs: [-1, 1, 0], alpha: 128},
          {index: 127, center: [5, -8, 3], logs: [0, -1, 0], alpha: 128},
          {index: 197, center: [4, 3, -10], logs: [0, -1, 1], alpha: 161},
          {index: 294, center: [0, NaN, 0], logs: [0, 0, 0], alpha: 128},
          {index: 384, center: [11, -1, 3], logs: [-1, -1, -1], alpha: 128},
          {index: 388, center: [9, 10, -7], logs: [1, -1, 0], alpha: 128},
          {index: 389, center: [-999, -999, -999], logs: [1, 1, 1], alpha: 255},
        ];
        const encodeHalf = new Map([[-1, 0xbc00], [0, 0], [1, 0x3c00]]);
        for (let index = 0; index < a.length; index += 4) {
          b[index + 1] = 0xfc00fc00;
          b[index + 2] = 0xfc00;
        }
        for (const {index, center, logs, alpha} of cases) {
          const i = index * 4;
          xyz.set(center, i);
          a[i + 3] = alpha << 24;
          b[i + 1] = encodeHalf.get(logs[0]) | (encodeHalf.get(logs[1]) << 16);
          b[i + 2] = encodeHalf.get(logs[2]);
        }
        const dataLayout = {bytesPerRow: width * 16, rowsPerImage: height};
        device.queue.writeTexture({texture: centers}, a, dataLayout, size);
        device.queue.writeTexture({texture: scales}, b, dataLayout, size);
        const renderer = {backend: {isWebGPUBackend: true, device, get: texture => ({texture})}};
        const arrays = {renderer, count, version: 1, bundle: () => ({
          def: {packing: 1}, channels: {extA: {texture: centers}, extB: {texture: scales}},
        })};
        const file = {arrays, layout: 'extSplats'};
        const computed = await module.readSourceBlocks(renderer, file);
        const cached = await module.readSourceBlocks(renderer, file);
        await device.queue.onSubmittedWorkDone();
        if (!computed) throw Error('No source block bounds were returned');
        return {computed: [...computed], cached: computed === cached, cases};
      } finally {
        centers.destroy();
        scales.destroy();
        device.destroy();
      }
    }, {code, adapterKind});
    assert.equal(result.computed.length, 4 * 6);
    assert.equal(result.cached, true);
    const oracle = Array.from({length: 4}, () => ({min: [0, 0, 0], max: [0, 0, 0]}));
    for (const {index, center, logs, alpha} of result.cases) {
      if (index >= 389 || center.some(value => !Number.isFinite(value))) continue;
      const block = oracle[Math.floor(index / 128)];
      const opacity = Math.max(1, alpha / 32 - 3);
      const radius = Math.exp(Math.max(...logs)) * Math.max(
        4 * Math.pow(Math.exp((opacity ** 2 - 1) / Math.E), 1 / 3),
        4 + (opacity - 1) * 0.7,
      );
      for (let axis = 0; axis < 3; axis++) {
        block.min[axis] = Math.min(block.min[axis], center[axis] - radius);
        block.max[axis] = Math.max(block.max[axis], center[axis] + radius);
      }
    }
    for (const [index, {min, max}] of oracle.entries()) {
      const bounds = result.computed.slice(index * 6, index * 6 + 6);
      if (index === 2) {
        assert.ok(bounds.every(Number.isNaN));
      } else {
        for (let axis = 0; axis < 3; axis++) {
          assert.ok(bounds[axis] <= min[axis] && bounds[axis] > min[axis] - .002, `Block ${index} minimum ${axis}`);
          assert.ok(bounds[axis + 3] >= max[axis] && bounds[axis + 3] < max[axis] + .002, `Block ${index} maximum ${axis}`);
        }
      }
    }
  } finally {
    await browser.close();
  }
});
