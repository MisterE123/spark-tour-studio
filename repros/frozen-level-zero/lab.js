import { analyze, captureAnchorImages, compareAnchorImages, createAnchorCamera, OPACITY_CUTOFFS, timeOffscreenStereo } from "./contribution.js";
import { digest } from "./compact.js";

async function checked(url) {
  const result = await fetch(url, {cache: "no-store"});
  if (!result.ok) throw Error(result.status + " loading " + url);
  return result;
}
function cutoffIndex(value) {
  const i = OPACITY_CUTOFFS.findIndex(c => Math.abs(Number(value) - c * 100) < 1e-8);
  if (i < 0) throw Error("Unknown opacity cutoff: " + value);
  return i;
}
async function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // Chromium may consume the URL asynchronously when downloads are intercepted.
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
async function png(eye) {
  const canvas = new OffscreenCanvas(eye.width, eye.height);
  const rgba = new Uint8ClampedArray(eye.pixels);
  canvas.getContext("2d").putImageData(new ImageData(rgba, eye.width, eye.height), 0, 0);
  return canvas.convertToBlob({type:"image/png"});
}

export async function setupLab({backend, anchor, inputs, name, query, state}) {
  const {node, renderer} = backend;
  let rank, meta;
  async function loadRank() {
    if (rank) return;
    meta = await (await checked("./" + name + "/rank-" + OPACITY_CUTOFFS.length + ".json")).json();
    if (meta.signature !== inputs.signature ||
        JSON.stringify(meta.cutoffs) !== JSON.stringify(OPACITY_CUTOFFS))
      throw Error("Mask belongs to another pose, file layout, or cutoff grid");
    const bytes = new Uint8Array(await (await checked("./" + name + "/rank-" + OPACITY_CUTOFFS.length + ".bin")).arrayBuffer());
    if (bytes.length !== inputs.original.count || await digest(bytes) !== meta.sha256)
      throw Error("Rank payload verification failed");
    rank = bytes;
  }
  async function activate(value) {
    const start = performance.now();
    let expected = inputs.original.count, collection = inputs.original;
    if (value !== "off") {
      await loadRank();
      const all = value === "identity";
      const i = all ? -1 : cutoffIndex(value);
      if (!all) expected = meta.summary.earlyTermination[i].requiredSplats;
      collection = inputs.build(all ? new Uint8Array(rank.length).fill(1) : rank, all ? 1 : i + 1);
    }
    if (collection.count !== expected) throw Error("Radix compact count mismatch");
    node.collection = collection;
    state.compact = {cutoff:value, expected, actual:collection.count, original:inputs.original.count,
      signature:inputs.signature, buildAndAssignMs:performance.now()-start};
  }
  if (query.has("prepare")) {
    state.phase = "preparing mask";
    const result = await analyze(backend, anchor, {compactPrep:true});
    rank = result.rank;
    meta = {signature:inputs.signature, cutoffs:OPACITY_CUTOFFS, sha256:await digest(rank), summary:result.summary};
    window.exportRank = () => saveBlob(new Blob([rank]), "rank-" + OPACITY_CUTOFFS.length + ".bin");
    state.mask = meta;
  }
  if (query.has("images")) {
    const head = createAnchorCamera(anchor);
    const referenceCutoff = query.get("imageRef") ?? "off";
    if (referenceCutoff !== "off") cutoffIndex(referenceCutoff);
    let reference;
    async function sortCompact(value) {
      await activate(value);
      const order = await node.view.sort(head);
      if (order.collection !== node.collection || !node.view.apply(order) || !order.visible)
        throw Error("Actual compact sort failed");
      node.view.sortRequested = false;
      return order;
    }
    window.timeCompact = async value => {
      await sortCompact(value);
      return { value, ...await timeOffscreenStereo(backend,anchor) };
    };
    window.compareCompact = async (value, saveEyes = false) => {
      const order = await sortCompact(value);
      const pair = await captureAnchorImages(backend, anchor);
      if (node.projected.arrays.count !== node.collection.count)
        throw Error("Image comparison did not project the compact input");
      if (!reference) {
        if (value !== referenceCutoff) throw Error("Capture the declared reference first: " + referenceCutoff);
        reference = pair;
      }
      if (saveEyes)
        for (const [i, eye] of pair.entries())
          await saveBlob(await png(eye), name + "-" + value + "-eye" + i + ".png");
      return {value, referenceCutoff, submitted:node.collection.count, visible:order.visible,
        eyes:compareAnchorImages(reference, pair, {
          restored:value === referenceCutoff || (referenceCutoff === "off" && value === "identity")
        })};
    };
  }
  if (query.has("sweep") && query.get("sweep").split(",").some(v => v !== "off")) await loadRank();
  await activate(query.get("sweep")?.split(",")[0] ?? query.get("compact") ?? "off");
  if (query.has("motion")) {
    const {setupMotion} = await import("./motion.js");
    await setupMotion({backend, anchor, inputs, name, state, activate});
  }
  await renderer.backend.device.queue.onSubmittedWorkDone();
  return activate;
}
