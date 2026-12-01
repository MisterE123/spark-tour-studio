import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { build } from 'esbuild';

const { values } = parseArgs({
  options: {
    chunk: { type: 'string' },
    out: { type: 'string' },
    trials: { type: 'string', default: '8' },
    width: { type: 'string', default: '1024' },
    height: { type: 'string', default: '1024' },
    channel: { type: 'string', default: 'chrome' },
  },
});
const here = path.dirname(fileURLToPath(import.meta.url)),
  root = path.resolve(here, '../..');
const trials = Number(values.trials),
  width = Number(values.width),
  height = Number(values.height);
if (!Number.isInteger(trials) || trials < 1 || trials > 40) throw Error('Use 1 to 40 trials.');
if ([width, height].some((x) => !Number.isInteger(x) || x < 128 || x > 4096 || x % 4))
  throw Error('Width and height must be divisible by four, between 128 and 4096.');
const out = path.resolve(
  values.out ??
    path.join(root, 'test-output', 'static-paint-lab', values.chunk ? 'capture.json' : 'fixture.json'),
);
const compiled = await build({
  entryPoints: [path.join(here, 'paint-experiment.js')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  write: false,
});
const routes = new Map([
  ['/', { type: 'text/html', body: '<!doctype html><title>Stationary Gaussian paint experiment</title>' }],
  ['/lab.js', { type: 'text/javascript', body: compiled.outputFiles[0].contents }],
]);
let sourceFingerprint = 'fixture-seed-7283';
if (values.chunk) {
  const directory = path.dirname(path.resolve(values.chunk)),
    metaBytes = await fs.readFile(path.resolve(values.chunk));
  const meta = JSON.parse(metaBytes),
    hash = createHash('sha256').update(metaBytes);
  routes.set('/data/meta.json', { type: 'application/json', body: metaBytes });
  for (const file of [...meta.means.files, ...meta.scales.files, ...meta.quats.files, ...meta.sh0.files]) {
    if (path.basename(file) !== file || file === '.' || file === '..')
      throw Error('Expected sibling SOG texture file.');
    const body = await fs.readFile(path.join(directory, file));
    routes.set('/data/' + encodeURIComponent(file), { type: 'image/webp', body });
    hash.update(body);
  }
  sourceFingerprint = hash.digest('hex');
}
const server = createServer((req, res) => {
  if (req.url === '/favicon.ico') {
    res.writeHead(204).end();
    return;
  }
  const item = routes.get(req.url);
  if (!item) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'Content-Type': item.type, 'Cache-Control': 'no-store' }).end(item.body);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch({
    channel: values.channel,
    headless: true,
    args: ['--enable-unsafe-webgpu', '--enable-webgl'],
  });
  const page = await browser.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text());
  });
  await page.goto('http://127.0.0.1:' + server.address().port);
  const session = await browser.newBrowserCDPSession();
  const { gpu } = await session.send('SystemInfo.getInfo');
  const result = await page.evaluate(async (opts) => (await import('/lab.js')).run(opts), {
    real: !!values.chunk,
    trials,
    width,
    height,
  });
  function stats(ns) {
    if (ns.some((x) => x === null)) return null;
    const a = ns.slice().sort((x, y) => x - y),
      percentile = (p) => a[Math.max(0, Math.ceil(p * a.length) - 1)];
    return { n: a.length, p50: percentile(0.5), p95: percentile(0.95), max: a.at(-1) };
  }
  const steps = result.samples.flat(),
    splitSteps = steps.filter((s) => s.label.startsWith('tile-'));
  const group = (xs) => ({
    gpuSpanMs: stats(xs.map((s) => s.gpuSpanMs ?? null)),
    gpuPassSumMs: stats(xs.map((s) => s.gpuMs)),
    fencedWallMs: stats(xs.map((s) => s.wallMs)),
    wallOver13_89ms: xs.filter((s) => s.wallMs > 1000 / 72).length,
    wallOver11_11ms: xs.filter((s) => s.wallMs > 1000 / 90).length,
  });
  const cycles = result.samples.map((sample) => sample.filter((s) => s.label.startsWith('tile-')));
  const summary = {
    monoDirect: group(steps.filter((s) => s.label === 'mono-direct')),
    direct: group(steps.filter((s) => s.label === 'direct')),
    coarse: group(steps.filter((s) => s.label === 'live')),
    tileStep: group(splitSteps),
    settled: group(steps.filter((s) => s.label === 'settled')),
    stepsPerCycle: cycles.map((s) => s.length),
    paintCycleGpuSpanMs: result.adapter.timestamps
      ? stats(cycles.map((xs) => xs.reduce((s, x) => s + x.gpuSpanMs, 0)))
      : null,
    paintCycleGpuPassSumMs: result.adapter.timestamps
      ? stats(cycles.map((xs) => xs.reduce((s, x) => s + x.gpuMs, 0)))
      : null,
    paintCycleSummedWallMs: stats(cycles.map((xs) => xs.reduce((s, x) => s + x.wallMs, 0))),
  };
  const report = {
    source: values.chunk ? 'SOG chunk' : 'deterministic fixture',
    sourceFingerprint,
    utc: new Date().toISOString(),
    browser: browser.version(),
    devices: gpu.devices.map(({ vendorString, deviceString, driverVersion, vendorId, deviceId }) => ({
      vendorString,
      deviceString,
      driverVersion,
      vendorId,
      deviceId,
    })),
    summary,
    ...result,
  };
  await fs.mkdir(path.dirname(out), { recursive: true });
  await fs.writeFile(out, JSON.stringify(report, null, 2) + '\n');
  console.log(
    JSON.stringify(
      {
        out,
        adapter: report.adapter,
        devices: report.devices,
        sourceCount: report.sourceCount,
        prep: report.prep,
        movePrepMs: report.movePrepMs,
        firstMovedWallMs: report.firstMovedWallMs,
        final: report.finalChecks,
        summary,
      },
      null,
      2,
    ),
  );
} finally {
  try {
    await browser?.close();
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}
