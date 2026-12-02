import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';

const {startServer} = createRequire(import.meta.url)('../desktop/server.cjs');
const output = path.resolve('test-output', 'radix-gpu-visibility');
await fs.mkdir(output, {recursive: true});
await fs.writeFile(path.join(output, 'index.html'), '<link rel="icon" href="data:,"><script type="module" src="./harness.js"></script>');
await build({stdin: {resolveDir: process.cwd(), loader: 'js', contents: `
  import {ArrayCamera, Matrix4, PerspectiveCamera, Scene, Vector4} from 'three';
  import {createRenderer, GpuArrays, SplatCollection, SplatRenderer, Splats} from './src/rendering/radix/vendor/radix.module.js';
  import {GpuVisibility} from './src/rendering/radix/sog/gpu-visibility.ts';
  import {visibilityShader} from './src/rendering/radix/sog/gpu-visibility-shader.ts';

  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const check = (ok, description) => { if (!ok) throw Error(description); };
  try {
    const errors = [];
    const renderer = await createRenderer({backend:'webgpu', xr:false});
    const device = renderer.backend.device;
    check(device, 'A native WebGPU device is required');
    device.addEventListener('uncapturederror', event => errors.push(event.error.message));
    const shaderInfo = await device.createShaderModule({code: visibilityShader}).getCompilationInfo();
    check(!shaderInfo.messages.some(m => m.type === 'error'), shaderInfo.messages.map(m => m.message).join(' '));
    renderer.setPixelRatio(1);
    renderer.setSize(800,300);
    document.body.append(renderer.domElement);

    const eye = (x, viewportX) => {
      const camera = new PerspectiveCamera(52, 4/3, .02, 100);
      camera.position.x = x;
      camera.viewport = new Vector4(viewportX, 0, 400, 300);
      camera.updateMatrixWorld();
      return camera;
    };
    const eyes = [eye(-.033,0),eye(.033,400)];
    const arrayCamera = new ArrayCamera(eyes);
    arrayCamera.updateMatrixWorld();
    const monoCamera = new PerspectiveCamera(52, 8/3, .02, 100);
    monoCamera.updateMatrixWorld();

    const plane = [];
    for (let y = -40; y <= 40; y++) {
      for (let x = -52; x <= 52; x++) {
        if (Math.abs(x*.06 - 1.2) < .7 && Math.abs(y*.06) < .7) continue;
        plane.push([x*.06,y*.06,-4]);
      }
    }
    const assetWorld = new Matrix4();
    function makeSplats(positions, count, opacity, radius, layers = false) {
      const data = Splats.make(count);
      const bundle = Splats.get(data).bundle;
      const splat = Splats.makeSplat();
      splat.scales = {x:radius,y:radius,z:.015};
      splat.rgb = {r:.3,g:.6,b:.2};
      splat.opacity = opacity;
      for (let i = 0; i < count; i++) {
        const p = positions[i % positions.length];
        splat.center.x = p[0];
        splat.center.y = p[1];
        splat.center.z = layers ? p[2] - .025 * Math.floor(i / positions.length) : p[2];
        Splats.store(bundle, i, splat);
      }
      return GpuArrays.fromData(renderer, data);
    }

    const arrays = makeSplats(plane, plane.length, .85, .066);
    const node = new SplatRenderer({renderer, sortMode:'gpu', sortBits:24, collection:new SplatCollection([SplatCollection.arrays(arrays, {sh:false})])});
    const scene = new Scene();
    scene.add(node);
    const visibility = GpuVisibility.create(renderer);
    check(visibility, 'native estimator is available');
    const report = {adapter:{vendor:device.adapterInfo.vendor, architecture:device.adapterInfo.architecture, device:device.adapterInfo.device, description:device.adapterInfo.description}, errors};
    let testTime = 0;
    async function start(activeEyes, scope, cutoff) {
      const deadline = performance.now() + 10000;
      testTime += 5000;
      while (performance.now() < deadline) {
        const started = performance.now();
        if (visibility.request(node, activeEyes, scope, testTime, cutoff)) return performance.now() - started;
        await sleep(5);
      }
      throw Error('Visibility pass did not submit. ' + errors.join(' '));
    }
    async function finish() {
      const deadline = performance.now() + 25000;
      while (visibility.pending && performance.now() < deadline) await sleep(2);
      check(!visibility.pending, 'Visibility readback completed');
    }

    renderer.render(scene,arrayCamera);
    await device.queue.onSubmittedWorkDone();
    const scope = {};
    const cpuMs = await start(eyes,scope,.9);
    await finish();
    const stereo = visibility.current(eyes,scope);
    check(stereo?.eyeCount === 2, 'stereo grid is available: ' + errors.join(' '));
    const front = [-.18,-.18,-4.15,.18,.18,-3.85];
    const rear = [-.22,-.22,-8.2,.22,.22,-7.8];
    const hole = [2.1,-.2,-8.2,2.5,.2,-7.8];
    const straddling = [-.5,-.35,-4.25,.5,.35,.2];
    report.stereo = {cpuMs, sampleMs:visibility.sampleMs, splats:arrays.count, grid:[stereo.width,stereo.height], readbackBytes:stereo.width*stereo.height*stereo.eyeCount*4,
      front:stereo.evidence(front,0,assetWorld), rear:stereo.evidence(rear,0,assetWorld), hole:stereo.evidence(hole,0,assetWorld)};
    report.stereo.straddling = stereo.evidence(straddling,0,assetWorld);
    check(stereo.centerSupport(rear,0,assetWorld) === 0, 'reconstructed front witnesses exclude the rear leaf');
    check(report.stereo.straddling.centerScore > .1 && !report.stereo.straddling.occluded, 'eye-straddling leaf uses positive witnesses only');
    check(!visibility.request(node,eyes,scope,testTime+5000,.9), 'exact stable references are not sampled again');
    node.collection = new SplatCollection(node.collection.objects.map(({object}) => object));
    renderer.render(scene,arrayCamera);
    await device.queue.onSubmittedWorkDone();
    await start(eyes,scope,.9);
    check(visibility.current(eyes,scope) === stereo, 'previous evidence survives collection refresh');
    await finish();
    check(visibility.current(eyes,scope) !== stereo, 'changing a collection resamples at the same pose');
    await start(eyes,scope,.6);
    await finish();
    const lowerCutoff = visibility.current(eyes,scope);
    check(lowerCutoff?.evidence(front,0,assetWorld).frontScore === report.stereo.front.frontScore, 'positive evidence is independent of the configurable rear cutoff');
    check(!visibility.current(eyes,{}), 'a changed scope cannot see an older grid');
    eyes[0].position.x += .0003;
    eyes[0].updateMatrixWorld();
    check(!visibility.current(eyes,scope), 'tracking change invalidates the grid');
    eyes[0].position.x -= .0003;
    eyes[0].updateMatrixWorld();
    const discardedScope = {};
    await start(eyes,discardedScope,.9);
    visibility.invalidate();
    await finish();
    check(!visibility.current(eyes,discardedScope), 'in-flight pre-motion grid was discarded');

    renderer.render(scene,monoCamera);
    await device.queue.onSubmittedWorkDone();
    const monoScope = {};
    await start([monoCamera],monoScope,.9);
    await finish();
    const mono = visibility.current([monoCamera],monoScope);
    check(mono?.eyeCount === 1, 'mono grid uses drawing buffer without a camera viewport');
    report.mono = {sampleMs:visibility.sampleMs, front:mono.evidence(front,0,assetWorld), rear:mono.evidence(rear,0,assetWorld), hole:mono.evidence(hole,0,assetWorld)};
    report.nonEwaFallback = false;
    node.method = '3dgut';
    report.nonEwaFallback = !visibility.request(node,[monoCamera],{},testTime+5000);
    node.method = 'ewa';

    if (new URL(location.href).searchParams.has('load')) {
      const dense = makeSplats(plane,425000,.35,.06,true);
      node.collection = new SplatCollection([SplatCollection.arrays(dense, {sh:false})]);
      const began = performance.now();
      node.prepare(arrayCamera);
      await device.queue.onSubmittedWorkDone();
      const precedingProjectionSortMs = performance.now()-began;
      const loadScope = {};
      const samples = [];
      let loadEvidence;
      for (let i = 0; i < 3; i++) {
        const cpuMs = await start(eyes,i === 0 ? loadScope : {},.9);
        await finish();
        if (i === 0) loadEvidence = visibility.current(eyes,loadScope)?.evidence(front,0,assetWorld);
        samples.push({cpuMs,sampleMs:visibility.sampleMs});
      }
      report.dense = {splats:dense.count, precedingProjectionSortMs, samples, front:loadEvidence};
      dense.dispose();
    }

    visibility.dispose();
    node.dispose();
    arrays.dispose();
    renderer.dispose();
    window.result = report;
  } catch (error) { window.failure = error.stack || String(error); }
`}, outfile:path.join(output,'harness.js'), bundle:true, format:'esm', platform:'browser', target:'es2022'});

const local = await startServer({root: output});
let browser;
try {
  const channel = process.env.SPARK_TEST_BROWSER_CHANNEL ?? 'msedge';
  const browserOptions = process.env.SPARK_BROWSER_EXECUTABLE ? {executablePath:process.env.SPARK_BROWSER_EXECUTABLE} :
    channel === 'bundled' ? {} : {channel};
  browser = await chromium.launch({...browserOptions, headless:true, args:['--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--use-webgpu-adapter=swiftshader',
    ...(process.platform === 'win32' ? ['--use-angle=d3d11-warp'] : [])]});
  const page = await browser.newPage({viewport:{width:800,height:300}});
  page.on('console', message => { if (['warning','error'].includes(message.type())) console.log(message.text()); });
  page.on('pageerror', error => console.error(error));
  await page.goto(local.url + 'index.html' + (process.argv.includes('--load') ? '?load' : ''));
  await page.waitForFunction(() => window.result || window.failure, null, {timeout:65000});
  const {result, failure} = await page.evaluate(() => ({result:window.result, failure:window.failure}));
  if (failure) throw Error(failure);
  await fs.writeFile(path.join(output,'result.json'), JSON.stringify(result,null,2));
  assert.deepEqual(result.errors, []);
  assert.ok(result.adapter);
  assert.equal(result.stereo.readbackBytes, 48*1024);
  for (const evidence of [result.stereo,result.mono]) {
    assert.ok(evidence.front.frontScore > .8, JSON.stringify(evidence));
    assert.ok(evidence.front.frontTiles > 0 && evidence.front.centerScore > .5);
    assert.equal(evidence.rear.occluded,true,JSON.stringify(evidence));
    assert.equal(evidence.hole.occluded,false,JSON.stringify(evidence));
  }
  if (result.dense) assert.ok(result.dense.front.centerScore > .5, JSON.stringify(result.dense));
  assert.equal(result.nonEwaFallback, true);
  console.log(JSON.stringify(result,null,2));
} finally {
  await browser?.close();
  await new Promise((resolve,reject) => local.server.close(error => error ? reject(error) : resolve()));
}
