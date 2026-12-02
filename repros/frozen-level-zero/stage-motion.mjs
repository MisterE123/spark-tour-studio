// Stage a private level-0 reference covering every sampled stereo pose.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";

const [exportRoot, traceFile, output, ...args] = process.argv.slice(2);
if (!exportRoot || !traceFile || !output)
  throw Error("Usage: node stage-motion.mjs <source-export> <samples.jsonl> <staged-root> [frame ...]");
const requested = args.length ? args.map(Number) : [9046, 9066, 9082, 9094];
if (requested.length < 2 || requested.some((frame, i) =>
  !Number.isSafeInteger(frame) || (i > 0 && frame <= requested[i - 1])))
  throw Error("Choose at least two ascending, distinct recorded frame numbers");

const { outputFiles } = await build({
  stdin: {
    contents: `
      export { parseLod } from './src/rendering/radix/sog/lod.ts';
      export { StereoCoverage } from './src/rendering/radix/sog/stereo-coverage.ts';
      export { createAnchorCamera } from './repros/frozen-level-zero/contribution.js';
      export { Matrix4 } from 'three';
    `,
    resolveDir: process.cwd(),
  },
  bundle: true, platform: "node", format: "esm", write: false,
});
const { parseLod, StereoCoverage, createAnchorCamera, Matrix4 } = await import(
  "data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64")
);

async function hash(file) {
  const digest = createHash("sha256");
  for await (const bytes of createReadStream(file)) digest.update(bytes);
  return digest.digest("hex");
}

const rows = (await fs.readFile(traceFile, "utf8")).trim().split(/\r?\n/).map(JSON.parse);
const picked = requested.map((frame) => {
  const row = rows.find(({ value }) => value.frames === frame &&
    value.presenting && value.visibility === "visible" && value.eyes?.length === 2);
  if (!row) throw Error("Missing tracked, visible stereo frame " + frame);
  return row;
});
const first = picked[0].value;
const url = new URL(first.asset);
const source = url.pathname.slice(1);
const manifestFile = path.join(exportRoot, source);
const raw = JSON.parse(await fs.readFile(manifestFile, "utf8"));
const tree = parseLod(raw, url.href);
if (tree.environment) throw Error("This replay needs an empty environment reference");
const savedTree = rows.find(({ value }) => value.sceneId === first.sceneId && value.tree)?.value.tree;
if (!savedTree) throw Error("Missing captured source tree for provenance check");
assert.equal(tree.leaves, savedTree.leaves);
assert.equal(tree.levels, savedTree.levels);
assert.deepEqual(Array.from(tree.bounds), savedTree.bounds);
assert.deepEqual(tree.levelTotals, savedTree.totals);

const coverage = new StereoCoverage();
const assetMatrix = new Matrix4().fromArray(first.assetWorld);
const visible = new Set();
const poses = picked.map(({ host, value }) => {
  assert.equal(value.sceneId, first.sceneId);
  assert.equal(value.asset, first.asset);
  assert.deepEqual(value.assetWorld, first.assetWorld);
  assert.deepEqual(value.eyes.map((eye) => eye.viewport), first.eyes.map((eye) => eye.viewport));
  const pose = {
    frame: value.frames,
    timeMs: value.browserTime - first.browserTime,
    host,
    head: value.headWorld,
    eyes: value.eyes.map((eye) => ({ world: eye.matrix, proj: eye.projection, viewport: eye.viewport })),
  };
  const camera = createAnchorCamera(pose);
  coverage.update(camera.cameras, assetMatrix);
  if (!coverage.active) throw Error("Unusable stereo frustum at frame " + pose.frame);
  const frameLeaves = [];
  for (let leaf = 0; leaf < tree.leaves; leaf++) {
    if (coverage.visibleInAnyEye(tree.bounds, leaf * 6)) {
      frameLeaves.push(leaf);
      visible.add(leaf);
    }
  }
  pose.coverage = { leaves: frameLeaves.length,
    splats: frameLeaves.reduce((sum, leaf) => sum + tree.count[leaf * tree.levels], 0) };
  return pose;
});
const leafNodes = [];
function findLeaves(node) {
  if (node.lods) leafNodes.push(node);
  else for (const child of node.children.slice().reverse()) findLeaves(child);
}
findLeaves(raw.tree);

const filenames = [];
const ranges = [];
const children = [];
let count = 0;
for (const leaf of [...visible].sort((a, b) => a - b)) {
  const at = leaf * tree.levels;
  const name = raw.filenames[tree.file[at]];
  if (!name || !tree.count[at]) throw Error("Missing level 0 in leaf " + leaf);
  const range = { leaf, file: name, offset: tree.offset[at], count: tree.count[at] };
  const authored = leafNodes[leaf].lods["0"];
  assert.deepEqual([authored.file, authored.offset, authored.count],
    [tree.file[at], range.offset, range.count]);
  if (!filenames.includes(name)) filenames.push(name);
  ranges.push(range);
  count += range.count;
  children.push({ bound: leafNodes[leaf].bound,
    lods: { 0: { file: filenames.indexOf(name), offset: range.offset, count: range.count } } });
}

const destination = path.join(output, "north");
await fs.mkdir(output, { recursive: true });
await fs.mkdir(destination);
const payloads = [];
for (const name of filenames) {
  const location = path.resolve(path.dirname(manifestFile), name);
  const relative = path.relative(path.dirname(manifestFile), location);
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw Error("Invalid scene file path");
  const meta = JSON.parse(await fs.readFile(location, "utf8"));
  const directory = path.dirname(location);
  const target = path.join(destination, path.dirname(name));
  await fs.mkdir(target, { recursive: true });
  const inputs = new Set([path.basename(location),
    ...Object.values(meta).flatMap((channel) => channel?.files ?? [])]);
  for (const filename of inputs) {
    if (filename !== path.basename(filename)) throw Error("Invalid SOG payload path");
    const input = path.join(directory, filename), outputFile = path.join(target, filename);
    try {
      await fs.link(input, outputFile);
    } catch (error) {
      if (!["EXDEV", "EPERM", "ENOTSUP"].includes(error.code)) throw error;
      await fs.copyFile(input, outputFile);
    }
    payloads.push({ file: path.posix.join(path.posix.dirname(name), filename), sha256: await hash(outputFile) });
  }
}

const anchor = {
  scene: first.scene, id: first.sceneId, src: source, asset: first.assetWorld,
  head: poses[0].head, eyes: poses[0].eyes, params: first.backendSettings,
  rate: first.rate, ranges,
};
const manifest = { lodLevels: 1, filenames,
  tree: { bound: raw.tree.bound, children }, counts: [count] };
await fs.writeFile(path.join(destination, "anchor.json"), JSON.stringify(anchor));
await fs.writeFile(path.join(destination, "lod-meta.json"), JSON.stringify(manifest));
const motion = {
  scene: first.scene,
  trace: path.basename(traceFile), traceSha256: await hash(traceFile),
  originalManifestSha256: await hash(manifestFile),
  reference: { leaves: ranges.length, files: filenames.length, splats: count,
    sceneSplats: tree.levelTotals[0] },
  poses,
};
await fs.writeFile(path.join(destination, "motion.json"), JSON.stringify(motion, null, 2));
await fs.writeFile(path.join(destination, "payloads.json"), JSON.stringify(payloads, null, 2));
console.log(motion.scene, "motion reference", motion.reference,
  poses.map(({ frame, timeMs, coverage }) => ({ frame, timeMs, coverage })));
