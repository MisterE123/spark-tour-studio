// Stage the original PlayCanvas channels for the public Roman Parish camera.
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join, posix, resolve } from "node:path";
import * as THREE from "three";
import { inspectSogLod, inspectSogMeta } from "../../shared/sog-metadata.mjs";

const manifestUrl = new URL("https://code.playcanvas.com/examples_data/example_roman_parish_03/lod-meta.json");
const manifestHash = "ea6628e17ce4cdce597efa8466f8ade6f2880bf116b4cd6cabeaecd78625e2cd";
const cameraSource = "https://github.com/playcanvas/engine/blob/0964b4d1eee182678a5557b8c95c1bf46324d0a8/examples/src/examples/gaussian-splatting/streamed-sog/example.mjs";
const position = [10.3, 2, -10];
const target = [12, 3, 0];
const asset = new THREE.Matrix4().makeRotationX(-Math.PI / 2);

const [outputArg, calibrationArg, cacheArg, lockArg] = process.argv.slice(2);
if (!outputArg || !calibrationArg || !cacheArg) {
  throw Error("Usage: node stage-roman.mjs <benchmark output> <physical stereo anchor.json> <download cache> [input-lock.json]");
}
const cache = resolve(cacheArg);
const destination = join(resolve(outputArg), "roman");
const lockPath = lockArg ?? new URL("./stage-roman.lock.json", import.meta.url);
const prior = JSON.parse(await readFile(lockPath, "utf8"));
if (prior.manifestUrl !== manifestUrl.href) throw Error("Wrong Roman Parish input lock");
const files = new Map();
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const json = (bytes) => JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/, ""));
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const readOptional = (path) => readFile(path).catch((error) => {
  if (error.code !== "ENOENT") throw error;
});

async function download(name) {
  const url = new URL(name, manifestUrl);
  for (let attempt = 0; attempt < 4; ++attempt) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(90000) });
      if (response.status !== 200) throw Error(`${response.status}: ${url}`);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (!bytes.length || Number(response.headers.get("content-length") || bytes.length) !== bytes.length) {
        throw Error(`Incomplete response: ${url}`);
      }
      if (name.endsWith(".webp") && (bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WEBP" || bytes.readUInt32LE(4) + 8 !== bytes.length)) {
        throw Error(`Invalid WebP response: ${url}`);
      }
      return bytes;
    } catch (error) {
      if (attempt === 3) throw error;
      await pause(1000 * (attempt + 1));
    }
  }
}

async function source(name) {
  if (!/^(?:[\w-]+\/)?[\w-]+\.(?:webp|json)$/.test(name)) throw Error(`Unexpected Roman Parish resource path: ${name}`);
  const path = join(cache, name);
  const pin = name === "lod-meta.json" ? manifestHash : prior.files?.[name]?.sha256;
  if (!pin) throw Error(`Missing payload pin: ${name}`);
  const cached = await readOptional(path);
  const bytes = cached && hash(cached) === pin ? cached : await download(name);
  const sha256 = hash(bytes);
  if (sha256 !== pin) throw Error(`Changed PlayCanvas payload: ${name}`);
  if (bytes !== cached) {
    await mkdir(join(cache, posix.dirname(name)), { recursive: true });
    await writeFile(path + ".part", bytes);
    await rename(path + ".part", path);
  }
  files.set(name, { sha256, bytes: bytes.length });
  return bytes;
}

const originalBytes = await source("lod-meta.json");
const original = json(originalBytes);
const { leaves, required } = inspectSogLod(original);
if (!original.environment) throw Error("Roman Parish environment missing");
const calibrationBytes = await readFile(calibrationArg);
const calibration = json(calibrationBytes);
if (calibration.eyes?.length !== 2 || calibration.params?.method !== "ewa") throw Error("Expected the saved physical Quest stereo EWA anchor");
const headCamera = new THREE.PerspectiveCamera();
headCamera.position.fromArray(position);
headCamera.lookAt(new THREE.Vector3(...target));
headCamera.updateMatrixWorld();
const head = headCamera.matrixWorld.clone();
const inverseCalibration = new THREE.Matrix4().fromArray(calibration.head).invert();
const eyes = calibration.eyes.map(({ world, proj, viewport }) => ({
  world: head.clone().multiply(inverseCalibration).multiply(new THREE.Matrix4().fromArray(world)).toArray(),
  proj,
  viewport,
}));

// Use the same 4 side-plane test as capture-anchor.js. The padded companion
// reference also keeps off-screen means whose EWA footprints can reach the eye.
function select(padding) {
  const planes = eyes.map(({ world, proj, viewport }) => {
    const projection = new THREE.Matrix4().fromArray(proj);
    const [,, width, height] = viewport;
    for (const [row, extent] of [[0, width], [1, height]]) {
      for (let col = 0; col < 4; col++) projection.elements[col * 4 + row] /= 1 + 2 * padding / extent;
    }
    const clip = projection.multiply(new THREE.Matrix4().fromArray(world).invert()).multiply(asset);
    return new THREE.Frustum().setFromProjectionMatrix(clip).planes.slice(0, 4);
  });
  const ranges = [];
  for (const [leaf, node] of leaves.entries()) {
    const ref = node.lods[0];
    if (!ref?.count) continue;
    const { min, max } = node.bound;
    const inside = planes.some((eye) => eye.every(({ normal, constant }) => {
      const support = [normal.x, normal.y, normal.z].reduce((sum, n, axis) => sum + n * (n >= 0 ? max[axis] : min[axis]), constant);
      return support >= 0;
    }));
    if (inside) ranges.push({ leaf, file: original.filenames[ref.file], offset: ref.offset, count: ref.count });
  }
  return ranges;
}

const ranges = select(0);
const paddingPixels = Math.ceil(calibration.params.maxPixelRadius) + 1;
const guardedRanges = select(paddingPixels);
const sourceNames = [...new Set([original.environment, ...guardedRanges.map(({ file }) => file)])];
console.log(`Roman Parish: ${ranges.length} bare and ${guardedRanges.length} guarded L0 ranges, ${sourceNames.length} files including the environment`);

await mkdir(destination, { recursive: true });
const previous = await stat(join(destination, "anchor.json")).catch((error) => {
  if (error.code !== "ENOENT") throw error;
});
if (previous) throw Error(`Use a fresh output directory: ${destination}`);

async function stage(name, bytes) {
  const path = join(destination, name);
  await mkdir(join(destination, posix.dirname(name)), { recursive: true });
  await writeFile(path, bytes);
}
await stage("source-lod-meta.json", originalBytes);

const metadata = new Map();
const downloadQueue = sourceNames.slice();
await Promise.all(Array.from({ length: 32 }, async () => {
  while (downloadQueue.length) {
    const name = downloadQueue.shift();
    const bytes = await source(name);
    const meta = inspectSogMeta(json(bytes));
    if (meta.count < (required[original.filenames.indexOf(name)] ?? 1)) throw Error(`Source range out of bounds: ${name}`);
    metadata.set(name, meta);
    await stage(name, bytes);
    for (const channel of meta.files) {
      if (posix.basename(channel) !== channel) throw Error(`Unexpected channel path: ${channel}`);
      const path = posix.join(posix.dirname(name), channel);
      await stage(path, await source(path));
    }
    console.log(`Staged ${name}`);
  }
}));

const environmentCount = metadata.get(original.environment).count;
const residentSplatBudget = [...metadata.values()].reduce((sum, { count }) => sum + count, 0);
const params = { ...calibration.params, residentSplatBudget };
const lock = { manifestUrl: manifestUrl.href, files: Object.fromEntries([...files].sort(([a], [b]) => a.localeCompare(b))) };
const lockBytes = Buffer.from(JSON.stringify(lock, null, 2) + "\n");
await stage("input-lock.json", lockBytes);
const provenance = {
  sceneCredit: "Roman Parish, Opole church scan by Andrii Shramko",
  originalCapture: "https://youtu.be/3RtY_cLK13k",
  cameraSource,
  cameraType: "Published stationary PlayCanvas example camera with optics and eye separation from a physical Quest anchor",
  calibrationScene: calibration.scene,
  calibrationSha256: hash(calibrationBytes),
  position,
  target,
  sceneScale: "Published unit asset scale, with one world unit treated as one headset meter. The location's physical scale was not independently measured.",
  lodManifestSha256: manifestHash,
  payloadLockSha256: hash(lockBytes),
};

for (const [suffix, selection, footprintPaddingPixels] of [["", ranges, 0], ["-guarded", guardedRanges, paddingPixels]]) {
  const filenames = [...new Set(selection.map(({ file }) => file))];
  const children = selection.slice().reverse().map(({ leaf, file, offset, count }) => ({
    bound: leaves[leaf].bound,
    lods: { 0: { file: filenames.indexOf(file), offset, count } },
  }));
  const count = selection.reduce((sum, entry) => sum + entry.count, 0);
  const manifest = { lodLevels: 1, environment: original.environment, filenames, counts: [count], tree: { bound: original.tree.bound, children } };
  inspectSogLod(manifest);
  const anchor = {
    scene: "Roman Parish",
    id: "roman",
    src: manifestUrl.href,
    asset: asset.toArray(),
    head: head.toArray(),
    eyes,
    params,
    ranges: selection,
    environment: original.environment,
    environmentCount,
    rate: calibration.rate,
    provenance: { ...provenance, footprintPaddingPixels },
  };
  await stage(`lod-meta${suffix}.json`, JSON.stringify(manifest));
  await stage(`anchor${suffix}.json`, JSON.stringify(anchor));
  console.log(`${suffix || "bare"}: ${count} leaf splats + ${environmentCount} environment splats`);
}
