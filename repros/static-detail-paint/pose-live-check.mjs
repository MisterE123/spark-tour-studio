import { build } from 'esbuild';
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    channel: { type: 'string', default: 'chrome' },
    repeats: { type: 'string', default: '6' },
    out: { type: 'string' },
  },
});
const repeats = Number(values.repeats);
if (!Number.isInteger(repeats) || repeats < 1 || repeats > 24) throw Error('Use 1 to 24 repeats.');
const here = path.dirname(fileURLToPath(import.meta.url));
const compiled = await build({
  entryPoints: [path.join(here, 'pose-live.js')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  write: false,
});
const server = createServer((req, res) => {
  if (req.url === '/')
    res
      .writeHead(200, { 'Content-Type': 'text/html' })
      .end('<!doctype html><title>Pose-live stereo test</title>');
  else if (req.url === '/lab.js')
    res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(compiled.outputFiles[0].contents);
  else res.writeHead(404).end();
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch({
    channel: values.channel,
    headless: true,
    args: ['--enable-unsafe-webgpu'],
  });
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:' + server.address().port);
  const result = await page.evaluate(async (n) => (await import('/lab.js')).run(n), repeats);
  function stats(ns) {
    if (ns.some((n) => n == null) || !ns.length) return null;
    const a = ns.slice().sort((x, y) => x - y),
      q = (p) => a[Math.ceil(p * a.length) - 1];
    return { n: a.length, p50: q(0.5), p95: q(0.95), max: a.at(-1) };
  }
  const summary = result.samples.map(({ active, admitted, frames, admissionFrames }) => ({
    active,
    admitted,
    gpuSpanMs: stats(frames.map((x) => x.gpuSpanMs)),
    encodeMs: stats(frames.map((x) => x.encodeMs)),
    gpuSortMs: result.adapter.timestamps
      ? stats(
          frames.map((x) =>
            x.passes.filter((p) => p.label === 'gpu-depth-sort').reduce((s, p) => s + p.ms, 0),
          ),
        )
      : null,
    gpuDrawMs: result.adapter.timestamps
      ? stats(
          frames.map((x) => x.passes.filter((p) => p.label === 'live-splats').reduce((s, p) => s + p.ms, 0)),
        )
      : null,
    fencedWallMs: stats(frames.map((x) => x.wallMs)),
    over11_11ms: frames.filter((x) => x.wallMs > 1000 / 90).length,
    admissionGpuSpanMs: stats(admissionFrames.map((x) => x.gpuSpanMs)),
  }));
  const cdp = await browser.newBrowserCDPSession(),
    { gpu } = await cdp.send('SystemInfo.getInfo');
  const report = {
    utc: new Date().toISOString(),
    browser: browser.version(),
    devices: gpu.devices.map(({ deviceString, driverVersion }) => ({ deviceString, driverVersion })),
    summary,
    ...result,
  };
  const out = path.resolve(
    values.out ?? path.join(here, '../../test-output/static-paint-lab/pose-live.json'),
  );
  await fs.mkdir(path.dirname(out), { recursive: true });
  await fs.writeFile(out, JSON.stringify(report, null, 2) + '\n');
  console.log(
    JSON.stringify(
      { out, summary, adapter: result.adapter, firstYaw: result.checks[1], firstShift: result.checks[4] },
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
