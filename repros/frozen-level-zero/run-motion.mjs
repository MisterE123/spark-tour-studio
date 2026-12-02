// Replay the staged physical poses. WebGPU is used for image comparisons.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const [base, staged, results, ...args] = process.argv.slice(2);
if (!base || !staged || !results)
  throw Error("Usage: node run-motion.mjs <base-url> <staged-root> <result-dir> [--refit=frame] [opacity ...]");
const refit = args.find((argument) => /^--refit=\d+$/.test(argument));
const cutoffs = args.filter((argument) => argument !== refit);
if (!cutoffs.length) cutoffs.push("70", "97.5");
if (cutoffs.some((value) => !/^\d+(\.\d+)?$/.test(value)) || new Set(cutoffs).size !== cutoffs.length)
  throw Error("Choose distinct numeric cutoffs");
const sourceDir = path.join(staged, "north");
const dataDir = refit ? results : sourceDir;
const images = path.join(results, "native");
await fs.mkdir(images, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true,
  args: ["--enable-unsafe-webgpu", "--disable-background-timer-throttling", "--js-flags=--max-old-space-size=6000"] });
try {
  const page = await browser.newPage({ ignoreHTTPSErrors: true, acceptDownloads: true });
  const saves = new Map();
  page.on("download", (download) => {
    const filename = download.suggestedFilename();
    if (!/^[\w.-]+$/.test(filename)) throw Error("Unexpected output filename");
    const destination = /^rank-\d+\.bin$/.test(filename) ? dataDir : images;
    saves.set(filename, download.saveAs(path.join(destination, filename)));
  });
  page.on("pageerror", (error) => console.error("PAGE", error.message));
  page.on("crash", () => console.error("Desktop WebGPU replay tab stopped"));
  async function waitFile(filename) {
    for (let i = 0; !saves.has(filename) && i < 600; i++)
      await new Promise((resolve) => setTimeout(resolve, 100));
    if (!saves.has(filename)) throw Error("Missing download " + filename);
    await saves.get(filename);
    saves.delete(filename);
  }

  const url = new URL("index.html", base);
  url.search = "?scene=north&prepare&motion";
  if (refit) {
    const frame = Number(refit.slice("--refit=".length));
    const anchor = JSON.parse(await fs.readFile(path.join(sourceDir, "anchor.json"), "utf8"));
    const motion = JSON.parse(await fs.readFile(path.join(sourceDir, "motion.json"), "utf8"));
    const pose = motion.poses.find((sample) => sample.frame === frame);
    if (!pose) throw Error("The refit frame is outside the original recorded union");
    await page.route(new URL("north/anchor.json", base).href, (route) =>
      route.fulfill({ json: { ...anchor, head: pose.head, eyes: pose.eyes } }));
    await page.route(new URL("north/motion.json", base).href, (route) =>
      route.fulfill({ json: { ...motion, poses: [pose], refitFrom: motion.poses[0].frame } }));
  }
  await page.goto(url.href, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => ["ready", "failed"].includes(window.benchmark?.phase), null, { timeout: 600000 });
  const start = await page.evaluate(() => window.benchmark);
  if (start.phase === "failed") throw Error(JSON.stringify(start.errors));
  if (!start.motion?.poses.length || !start.mask) throw Error("Motion hook or prepared mask is missing");
  const stem = "rank-" + start.mask.cutoffs.length;
  await page.evaluate(() => window.exportRank());
  await waitFile(stem + ".bin");
  const rank = await fs.readFile(path.join(dataDir, stem + ".bin"));
  assert.equal(rank.length, start.motion.reference.splats);
  assert.equal(createHash("sha256").update(rank).digest("hex"), start.mask.sha256);
  await fs.writeFile(path.join(dataDir, stem + ".json"), JSON.stringify(start.mask));
  const report = {
    motion: start.motion, mask: start.mask, cutoffs,
    method: refit
      ? "Visibility is recomputed at this recorded pose against the original reference union. Every variant uses its stock sort and the recorded eye projections and dimensions."
      : "The reference covers the union of the recorded stereo frusta. Compact source indices are selected at the first pose, then held fixed. Stock CPU sorting is recalculated at each recorded pose for every variant. Each capture uses the original eye projections and dimensions.",
    captures: [],
  };
  const reportPath = path.join(results, "replay.json");
  async function saveReport() {
    await fs.writeFile(reportPath, JSON.stringify(report, null, 2));
  }
  await saveReport();
  for (const value of ["off", ...cutoffs]) {
    for (const [i, pose] of report.motion.poses.entries()) {
      const capture = await page.evaluate(([i, value]) => window.compareMotion(i, value, true), [i, value]);
      assert.equal(capture.pose, pose.frame);
      await Promise.all([0, 1].map((eye) => waitFile(`motion-f${pose.frame}-${value}-eye${eye}.png`)));
      report.captures.push(capture);
      await saveReport();
      console.log(value, capture.pose, capture.submitted,
        capture.eyes.map(({ max, over8Fraction }) => ({ max, over8Fraction })));
    }
  }
  report.restored = await page.evaluate(() => window.compareMotion(0, "off", false));
  assert(report.restored.eyes.every(({ max, alphaChanged }) => max === 0 && alphaChanged === 0));
  assert.deepEqual((await page.evaluate(() => window.benchmark.errors)), []);
  await saveReport();
} finally {
  await browser.close();
}
