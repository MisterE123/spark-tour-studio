// A small tour project for the Cloudflare tests: a RAD scene with many chunk files, a voxel
// collision pair, a cover image whose name has a space and a #, and a disposable viewer build.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { blankProject, newScene } from '../shared/project.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

// A RAD scene whose header names `count` chunk files, so the tour has about that many files.
function radWithChunks(count) {
  const chunks = [];
  for (let i = 0; i < count; i += 1) chunks.push({ offset: 0, bytes: 16, filename: `chunks/c${String(i).padStart(4, '0')}.radc` });
  const json = Buffer.from(JSON.stringify({ version: 1, type: 'gsplat', count: 1, maxSh: 0, lodTree: true, chunkSize: 65536, allChunkBytes: 16 * count, chunks }));
  const head = Buffer.alloc(8);
  head.write('RAD0');
  head.writeUInt32LE(json.length, 4);
  return { rad: Buffer.concat([head, json]), names: chunks.map((c) => c.filename) };
}

export async function makeTour({ chunks = 2000 } = {}) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'cf listing '));
  const root = path.join(base, 'project');
  const dist = path.join(base, 'runtime');
  const cache = path.join(base, 'site-staging');
  const userData = path.join(base, 'user data');
  await fs.mkdir(path.join(root, 'scene one', 'chunks'), { recursive: true });
  await fs.mkdir(path.join(root, 'collision'), { recursive: true });
  const { rad, names } = radWithChunks(chunks);
  await fs.writeFile(path.join(root, 'scene one', 'scene.rad'), rad);
  for (const [i, name] of names.entries()) await fs.writeFile(path.join(root, 'scene one', name), crypto.createHash('sha256').update(`chunk ${i}`).digest());
  await fs.copyFile(path.join(here, 'fixtures/voxel/tiny.voxel.json'), path.join(root, 'collision', 'tiny.voxel.json'));
  await fs.copyFile(path.join(here, 'fixtures/voxel/tiny.voxel.bin'), path.join(root, 'collision', 'tiny.voxel.bin'));
  await fs.writeFile(path.join(root, 'cover #1.webp'), crypto.randomBytes(3001));
  await fs.writeFile(path.join(root, '.spark-tour-publish.json'), '{"version":2}');
  for (const folder of ['assets', '.vite', 'licenses']) await fs.mkdir(path.join(dist, folder), { recursive: true });
  await fs.writeFile(path.join(dist, 'index.html'), '<!doctype html><html><head><title>x</title></head><body><script type="module" src="./assets/viewer.js"></script></body></html>');
  await fs.writeFile(path.join(dist, 'assets/viewer.js'), '// Disposable runtime fixture');
  await fs.writeFile(path.join(dist, 'assets/worker.mjs'), 'export {};');
  await fs.writeFile(path.join(dist, 'licenses/LICENSE.txt'), 'Fixture license notice');
  await fs.writeFile(path.join(dist, '.vite/manifest.json'), JSON.stringify({ 'index.html': { file: 'assets/viewer.js', assets: ['assets/worker.mjs'] } }));
  const project = blankProject();
  project.title = 'Listing tour';
  project.cover = 'cover%20%231.webp'; // a reference is a URL: the file is `cover #1.webp`
  const scene = newScene('scene', 'Scene', 'scene one/scene.rad');
  scene.collider = 'collision/tiny.voxel.json';
  project.scenes = [scene];
  project.startScene = 'scene';
  const hosting = { assetBaseUrl: './', sceneUrls: {} };
  return { base, root, dist, cache, userData, project, hosting, sources: {}, chunkNames: names };
}

