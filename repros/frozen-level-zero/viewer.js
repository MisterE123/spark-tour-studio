import * as THREE from "three";
import { createRadixBackend } from "../../src/rendering/radix/index.ts";
import { rigidXRViews } from "../../shared/xr-scale.mjs";
import { compactInputs, digest } from "./compact.js";

const query = new URL(location.href).searchParams;
const name = query.get("scene") || "north";
if (!/^[a-z0-9-]+$/.test(name)) throw Error("Unknown benchmark scene");
const anchor = await fetch("./" + name + "/anchor.json").then((r) => r.json());
const text = document.querySelector("#status"),
  button = document.querySelector("button");
const state = (window.benchmark = {
  scene: anchor.scene,
  phase: "init",
  errors: [],
  runs: [],
  sorts: 0,
  frame: 0,
});
const info = (message) => {
  text.textContent = message;
  state.message = message;
};
function fail(err) {
  state.phase = "failed";
  state.errors.push(String(err?.message || err));
  info(state.errors.at(-1));
  queueMicrotask(() => { try { report(); } catch {} });
}
addEventListener("unhandledrejection", (e) => fail(e.reason));
const settings = { ...anchor.params, sortMode: "cpu" };
const backend = await createRadixBackend({backend:"webgpu", xr:true, settings});
const lens = anchor.eyes[0].proj;
const { renderer, node } = backend,
  scene = new THREE.Scene(),
  camera = new THREE.PerspectiveCamera(
    70,
    1,
    lens[14] / lens[10],
    lens[14] / (1 + lens[10]),
  );
const rig = new THREE.Group();
scene.add(rig);
rig.add(camera);
scene.add(node);
renderer.xr.enabled = true;
renderer.xr.cameraAutoUpdate = false;
renderer.xr.setReferenceSpaceType("local-floor");
renderer.xr.setFramebufferScaleFactor(Number(query.get("fb") ?? 1));
// ?xrformat=rgba8unorm-srgb asks for an sRGB XR projection texture, so a direct
// draw blends in linear light (as Studio's intermediate target does) and the GPU
// encodes on write.
const xrFormat = query.get("xrformat");
if (xrFormat) {
  const getBinding = renderer.xr.getWebGPUBinding.bind(renderer.xr), wrapped = new WeakSet();
  renderer.xr.getWebGPUBinding = () => {
    const binding = getBinding();
    if (binding && !wrapped.has(binding)) {
      const create = binding.createProjectionLayer.bind(binding);
      binding.createProjectionLayer = (init) => create({ ...init, colorFormat: xrFormat });
      binding.getPreferredColorFormat = () => xrFormat;
      wrapped.add(binding);
    }
    return binding;
  };
}
renderer.setClearColor(0x16212b);
const deviceLimits = renderer.backend.device.limits;
state.device = {storageBindingBytes: deviceLimits.maxStorageBufferBindingSize, bufferBytes: deviceLimits.maxBufferSize};
document.body.append(renderer.domElement);
renderer.backend.device.addEventListener("uncapturederror", (e) =>
  fail(e.error),
);
renderer.backend.device.lost.then((e) => fail("GPU device lost: " + e.message));
const asset = backend.createAsset(
  new URL("./" + name + "/lod-meta.json", location.href).href,
);
asset.matrixAutoUpdate = false;
asset.matrix.fromArray(anchor.asset);
scene.add(asset);
scene.updateMatrixWorld(true);
node.visible = false;
node.autoSort = false;
node.view.autoSort = false;
let initialized = false,
  calibrate = true,
  press = false,
  last = 0,
  scheduled = false;
let calibratedPose, stablePose, stableSince = 0, stableFrames = 0;
function poseDelta(a, b) {
  const p = a.position, q = b.position, u = a.orientation, v = b.orientation;
  const cosine = Math.abs(u.x*v.x + u.y*v.y + u.z*v.z + u.w*v.w) /
    (Math.hypot(u.x,u.y,u.z,u.w) * Math.hypot(v.x,v.y,v.z,v.w));
  return { meters:Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z), degrees:2*Math.acos(Math.min(1,cosine))*180/Math.PI };
}
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const expectedLeaves = anchor.ranges.reduce((sum, r) => sum + r.count, 0);
const expected = expectedLeaves + (anchor.environmentCount ?? 0);
let activeCount = expected;
const sweep = query.get("sweep")?.split(",") ?? [];
let activate, trialIndex = 0, sortsBefore = 0;
// Output-path comparison on one frozen input: ?variants=inter,direct,direct:std2.2
// Each token runs blank / frozen / frozen. "inter" is Studio's XR path (Three's
// linear frame-buffer target plus an output pass); "direct" draws straight into
// the XR projection texture as stock Radix does. stdN overrides maxStdDev, maN
// minAlpha (in 1/255 steps), prN maxPixelRadius, blurN blurAmount and fovN the
// XR layer's fixedFoveation (0..1). ?fb=N sets the XR framebuffer scale.
// With ?far=<scene>, a second frozen set is drawn beneath the main one: farfull in the
// main pass at native resolution, farN (such as far0.5) through a reduced target.
const outputDefaults = { colorSpace: renderer.outputColorSpace, toneMapping: renderer.toneMapping };
const variants = (query.get("variants")?.split(",").filter(Boolean) ?? []).map((label) => {
  const parts = label.split(":");
  const value = (prefix, fallback, scale = 1) => {
    const part = parts.find((item) => item.startsWith(prefix) && item.length > prefix.length && !isNaN(item.slice(prefix.length)));
    return part ? Number(part.slice(prefix.length)) * scale : fallback;
  };
  return { label, direct: parts.includes("direct"),
    maxStdDev: value("std", anchor.params.maxStdDev), minAlpha: value("ma", anchor.params.minAlpha, 1 / 255),
    maxPixelRadius: value("pr", anchor.params.maxPixelRadius), blurAmount: value("blur", anchor.params.blurAmount),
    foveation: value("fov", null),
    far: parts.includes("farfull") ? "full" : value("far", null) ?? "off" };
});
let variant, farLayer;
async function prepareFar() {
  const farName = query.get("far");
  if (!farName) return;
  if (!/^[a-z0-9-]+$/.test(farName)) throw Error("Unknown far scene");
  const farAnchor = await fetch("./" + farName + "/anchor.json").then((r) => r.json());
  const farAsset = backend.createAsset(new URL("./" + farName + "/lod-meta.json", location.href).href);
  farAsset.matrixAutoUpdate = false;
  farAsset.matrix.fromArray(farAnchor.asset);
  scene.add(farAsset);
  scene.updateMatrixWorld(true);
  while (!farAsset.stream) {
    if (farAsset.stats.phase === "error") throw Error(farAsset.stats.error);
    await sleep(25);
  }
  const far = farAsset.stream, want = farAnchor.ranges.reduce((sum, r) => sum + r.count, 0), start = performance.now();
  far.settings.freeze = true;
  far.desired.fill(0);
  far.changed = true;
  while (far.stats.shown !== want || far.jobs.size || !far.baseReady) {
    if (performance.now() - start > 270000 || far.stats.failed) throw Error("Incomplete far input: " + JSON.stringify(far.stats));
    if (far.update(performance.now())) farAsset.current = far.collection;
    await sleep(16);
  }
  far.paused = true;
  const { createFarLayer } = await import("./far-layer.js");
  farLayer = createFarLayer({ renderer, scene, near: node, collection: far.collection });
  state.far = { scene: farName, splats: far.collection.count };
}
function applyVariant(v) {
  variant = v;
  renderer.outputColorSpace = v.direct ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace;
  renderer.toneMapping = v.direct ? THREE.NoToneMapping : outputDefaults.toneMapping;
  node.params.maxStdDev = v.maxStdDev;
  node.params.minAlpha = v.minAlpha;
  node.objectParams.maxPixelRadius = v.maxPixelRadius;
  node.objectParams.blurAmount = v.blurAmount;
  if (v.foveation !== null) renderer.xr.setFoveation(v.foveation);
  if (farLayer) {
    Object.assign(farLayer.node.params, node.params);
    Object.assign(farLayer.node.objectParams, node.objectParams);
    farLayer.setMode(v.far);
    if (v.far !== "off" && renderer.xr.isPresenting) farLayer.sort(renderer.xr.getCamera()).catch(fail);
  }
}
const outputState = () => ({
  frameBufferTarget: renderer.needsFrameBufferTarget,
  colorSpace: renderer.outputColorSpace,
  bufferType: renderer._outputBufferType,
  xrFormat: renderer.xr.getWebGPUBinding?.()?.getPreferredColorFormat?.() ?? null,
  maxStdDev: node.params.maxStdDev,
  minAlpha: node.params.minAlpha,
  maxPixelRadius: node.objectParams.maxPixelRadius,
  blurAmount: node.objectParams.blurAmount,
  foveation: renderer.xr.getFoveation(),
  layerFoveation: renderer.xr._glProjLayer?.fixedFoveation ?? null,
  far: farLayer ? { mode: farLayer.mode, size: farLayer.size, splats: farLayer.node.collection.count } : null,
});
const stageMs = Number(query.get("stage") ?? 8) * 1000;
// ?loose accepts a headset without positional tracking (a dark room) and ignores drift.
// Use it for picture checks and rough timing, not for matched-pose comparisons.
const loose = query.has("loose");
const sink = query.get("sink"), runId = query.get("run") || String(Date.now());
function report() {
  if (!sink) return;
  fetch(sink + "/" + name + "-" + runId + ".json", { method: "POST", body: JSON.stringify(state) }).catch(() => {});
}
function summary(xs) {
  const v = xs.slice().sort((a, b) => a - b);
  const p = (q) => v[Math.min(v.length - 1, Math.floor(v.length * q))];
  return {
    n: v.length,
    median: p(0.5),
    p90: p(0.9),
    p99: p(0.99),
    max: v.at(-1),
  };
}
const stages = [];
let current, order, stream;
let projects = 0;
node.phase = (tag, fn) => {
  if (tag === "project") projects++;
  return fn();
};
const beforeDraw = node.onBeforeRender;
node.onBeforeRender = function (...args) {
  beforeDraw.apply(this, args);
  if (current?.kind === "project only") this.geometry.instanceCount = 0;
};
const originalSort = node.view.sort.bind(node.view);
node.view.sort = (...args) => {
  state.sorts++;
  return originalSort(...args);
};
async function prepare() {
  state.phase = "loading";
  info("Loading the captured level-0 ranges for " + anchor.scene);
  // The staged manifest contains the original level-0 ranges as its only level.
  while (!asset.stream) {
    if (asset.stats.phase === "error") throw Error(asset.stats.error);
    await sleep(25);
  }
  stream = asset.stream;
  stream.settings.freeze = true;
  stream.desired.fill(0);
  stream.changed = true;
  const start = performance.now();
  while (
    stream.stats.shown !== expectedLeaves ||
    (stream.environment && stream.environment.state !== "resident") ||
    stream.jobs.size ||
    !stream.baseReady
  ) {
    if (
      performance.now() - start > 270000 ||
      stream.stats.failed ||
      state.errors.length
    )
      throw Error("Incomplete input: " + JSON.stringify(stream.stats));
    if (stream.update(performance.now())) asset.current = stream.collection;
    state.loaded = stream.stats.loaded;
    state.shown = stream.stats.shown;
    await sleep(16);
  }
  if (
    !stream.shown.every((v) => v === 0) ||
    stream.collection.count !== expected
  )
    throw Error("LOD coverage mismatch");
  stream.paused = true;
  node.collection = stream.collection;
  state.input = {
    expected,
    actual: stream.collection.count,
    leaves: stream.shown.length,
    files: stream.stats.loaded,
    loading: stream.jobs.size,
  };
  if (sweep.length || query.has("compact") || query.has("prepare") || query.has("images")) {
    // Keep the resident ranges and SH palettes alive while the timed view
    // switches collections. Radix releases objects when their last view retires.
    node.viewFor("reference-owner").collection = stream.collection;
    const inputs = await compactInputs(renderer, stream, anchor);
    const { setupLab } = await import("./lab.js");
    activate = await setupLab({ backend, anchor, inputs, name, query, state });
    activeCount = node.collection.count;
    state.input.actual = activeCount;
  }
  await prepareFar();
  initialized = true;
  info(anchor.scene + " is ready. Leave the headset stationary for timing. " +
    activeCount.toLocaleString() + " splats in the starting collection.");
  button.disabled = false;
  state.phase = "ready";
}
button.onclick = async () => {
  try {
    const session = await navigator.xr.requestSession("immersive-vr", {
      requiredFeatures: ["webgpu", "local-floor"],
    });
    calibrate = true;
    await renderer.xr.setSession(session);
    info("Measuring in immersive VR");
    state.phase = "calibrating";
    session.addEventListener(
      "end",
      () => {
        node.visible = false;
        if (state.phase !== "done" && state.phase !== "failed")
          fail("XR session ended early");
      },
      { once: true },
    );
  } catch (e) {
    fail(e);
  }
};
async function sortAtAnchor() {
  try {
    state.phase = "sorting";
    const eyes = renderer.xr.getCamera();
    const pose = backend.physicalCamera(eyes);
    order = await node.view.sort(pose);
    if (farLayer) await farLayer.sort(eyes);
    if (state.phase === "failed" || !renderer.xr.isPresenting) return;
    if (!node.view.apply(order) || order.visible <= 0 || order.collection !== node.collection)
      throw Error("No visible sorted input");
    node.view.sortRequested = false;
    await renderer.backend.device.queue.onSubmittedWorkDone();
    state.order = {
      visible: order.visible,
      version: order.version,
      keysMs: order.keysMs,
      sortMs: order.sortMs,
      submitted: order.collection.count,
    };
    // Blank / actual draw / blank / actual draw. No more selection, downloads or sorting.
    if (variants.length) for (const v of variants) stages.push({ kind: "blank", variant: v }, { kind: "frozen", variant: v }, { kind: "frozen", variant: v });
    else stages.push("blank", "frozen", "blank", "frozen", "project only", "blank");
    startPhase();
  } catch (e) {
    fail(e);
  }
}
function startPhase() {
  if (!stages.length) {
    if (sweep.length) {
      (state.trials ??= []).push({
        phase: "done", errors: [...state.errors], input: {...state.input}, compact: {...state.compact},
        order: {...state.order}, sorts:state.sorts - sortsBefore, anchorEyes:state.anchorEyes,
        rate:state.rate, eyes:state.eyes, runs:state.runs,
      });
      if (++trialIndex < sweep.length) {
        node.visible = false;
        state.phase = "switching input";
        state.runs = [];
        sortsBefore = state.sorts;
        activate(sweep[trialIndex]).then(async () => {
          activeCount = node.collection.count;
          state.input.actual = activeCount;
          const fence = performance.now();
          await renderer.backend.device.queue.onSubmittedWorkDone();
          state.compact.uploadFenceMs = performance.now() - fence;
          await sortAtAnchor();
        }).catch(fail);
        return;
      }
    }
    state.phase = "done";
    node.visible = false;
    info("Comparison complete.");
    report();
    button.disabled = true;
    void renderer.xr.getSession()?.end().catch(fail);
    return;
  }
  const stage = stages.shift(), kind = stage.kind ?? stage;
  if (stage.variant) applyVariant(stage.variant);
  current = {
    kind,
    visible: kind === "frozen",
    intervals: [],
    draws: 0,
    start: performance.now(),
    warm: 0,
    projections: projects,
    fenceSamples: [],
    done: [],
    pose0: null,
    maxHeadTravel: 0,
    maxAnchorTranslationM: 0,
    maxAnchorRotationDeg: 0,
  };
  state.phase = kind;
  node.visible = kind !== "blank";
  last = 0;
}
renderer.setAnimationLoop((time, frame) => {
  if (!frame || !initialized || state.phase === "failed") return;
  const session = frame.session,
    viewer = frame.getViewerPose(renderer.xr.getReferenceSpace());
  if (!viewer || session.visibilityState !== "visible") {
    if (current) current.invalid = true;
    return;
  }
  if (calibrate) {
    // Quest can initially report the head in a provisional reference space,
    // then relocate by meters when room tracking locks. Wait before aligning.
    const delta = stablePose && poseDelta(viewer.transform,stablePose);
    if (!loose && (!delta || delta.meters > .004 || delta.degrees > .6 || viewer.emulatedPosition)) {
      stablePose = viewer.transform;
      stableSince = time;
      stableFrames = 0;
    }
    if (!loose && (++stableFrames < 45 || time-stableSince < 1800)) {
      backend.renderFrame(() => renderer.render(scene,camera));
      return;
    }
    calibratedPose = viewer.transform;
    const devicePose = new THREE.Matrix4().fromArray(viewer.transform.matrix);
    const separation = (matrices) =>
      new THREE.Vector3()
        .fromArray(matrices[0], 12)
        .distanceTo(new THREE.Vector3().fromArray(matrices[1], 12));
    const native = separation(viewer.views.map((e) => e.transform.matrix));
    const scale = separation(anchor.eyes.map((e) => e.world)) / native;
    rig.matrixAutoUpdate = false;
    rig.matrix
      .fromArray(anchor.head)
      .multiply(new THREE.Matrix4().makeScale(scale, scale, scale))
      .multiply(devicePose.invert());
    rig.matrixWorldNeedsUpdate = true;
    calibrate = false;
    state.rigScale = scale;
  }
  const movement = poseDelta(viewer.transform, calibratedPose);
  state.emulatedPosition = viewer.emulatedPosition;
  if (!loose && (viewer.emulatedPosition || movement.meters > .01 || movement.degrees > 1)) {
    fail("Headset tracking moved away from the comparison anchor: " + JSON.stringify(movement));
    void session.end().catch(() => {});
    return;
  }
  scene.updateMatrixWorld(true);
  renderer.xr.updateCamera(camera);
  rigidXRViews(renderer.xr.getCamera());
  const eyes = renderer.xr.getCamera().cameras;
  if (!state.anchorEyes)
    state.anchorEyes = eyes.map((e, i) => ({
      world: e.matrixWorld.toArray(),
      positionErrorM: e
        .getWorldPosition(new THREE.Vector3())
        .distanceTo(new THREE.Vector3().fromArray(anchor.eyes[i].world, 12)),
      axisError: e.matrixWorld.elements
        .slice(0, 12)
        .reduce(
          (m, v, k) => Math.max(m, Math.abs(v - anchor.eyes[i].world[k])),
          0,
        ),
    }));
  const dimensions = eyes.map((e) => e.viewport.toArray());
  if (state.eyes && dimensions.some((rect,i)=>rect.some((v,k)=>v!==state.eyes[i]?.[k]))) {
    fail("Native eye viewport changed during comparison");
    return;
  }
  state.eyes = dimensions;
  state.rate = session.frameRate;
  state.frame++;
  const draws = backend.completedDraw,
    begin = performance.now();
  farLayer?.render(renderer.xr.getCamera());
  backend.renderFrame(() => renderer.render(scene, camera));
  if (!scheduled) {
    scheduled = true;
    setTimeout(sortAtAnchor, 0);
    return;
  }
  if (!current) return;
  const c = current;
  const pos = viewer.transform.position;
  c.maxAnchorRotationDeg = Math.max(c.maxAnchorRotationDeg, movement.degrees);
  c.maxAnchorTranslationM = Math.max(c.maxAnchorTranslationM, movement.meters);
  c.pose0 ??= [pos.x, pos.y, pos.z];
  c.maxHeadTravel = Math.max(
    c.maxHeadTravel,
    Math.hypot(pos.x - c.pose0[0], pos.y - c.pose0[1], pos.z - c.pose0[2]),
  );
  if (c.warm++ > 3) {
    if (last > 0) c.intervals.push(time - last);
    c.draws += backend.completedDraw - draws;
    if (variants.length) {
      renderer.backend.device.queue.onSubmittedWorkDone().then(() => {
        const now = performance.now();
        c.fenceSamples.push(now - begin);
        c.done.push(now);
      });
    } else if (c.intervals.length % 5 === 1 && !press) {
      press = true;
      renderer.backend.device.queue.onSubmittedWorkDone().then(() => {
        c.fenceSamples.push(performance.now() - begin);
        press = false;
      });
    }
  }
  last = time;
  const elapsed = performance.now() - c.start;
  // A blank variant stage also waits for the previous stage's GPU backlog to drain.
  const drained = c.kind !== "blank" || (c.fenceSamples.length > 8 && c.fenceSamples.slice(-6).every((ms) => ms < 40));
  if (variants.length ? (elapsed > stageMs && drained) || elapsed > stageMs * 4 :
    c.intervals.length >= 24 ||
    (c.intervals.length >= 4 && elapsed > 4500)
  ) {
    const gaps = c.done.slice(1).map((t, i) => t - c.done[i]);
    state.runs.push({
      kind: c.kind,
      visible: c.visible,
      variant: variant?.label ?? null,
      output: outputState(),
      intervalMs: summary(c.intervals),
      fenceMs: summary(c.fenceSamples),
      // Second half only: the backlog has formed by then.
      gpuGapMs: gaps.length > 7 ? summary(gaps.slice(gaps.length >> 1)) : null,
      fenceEndMs: c.fenceSamples.at(-1) ?? null,
      seconds: elapsed / 1000,
      gaps,
      intervals: c.intervals,
      draws: c.draws,
      projections: projects - c.projections,
      sorts: state.sorts - sortsBefore,
      orderStable: node.view.order === order,
      fullSet: node.collection.count === expected,
      submitted: node.collection.count,
      projected: c.kind !== "blank" ? node.projected.arrays.count : null,
      inputStable: node.collection.count === activeCount && order.collection === node.collection,
      hidden: !!c.invalid,
      headTravel: c.maxHeadTravel,
      maxAnchorTranslationM: c.maxAnchorTranslationM,
      maxAnchorRotationDeg: c.maxAnchorRotationDeg,
    });
    current = null;
    report();
    startPhase();
  }
});
prepare()
  .then(async () => {
    if (query.has("stills")) {
      state.phase = "stills";
      const { captureStills } = await import("./stills.js");
      await captureStills({ backend, anchor, name, state, sink, runId,
        values: query.get("stills").split(",").map(Number).filter((v) => v > 0) });
      state.phase = "stills done";
      report();
    }
    if (new URL(location.href).searchParams.has("analysis")) {
      state.phase = "analysis";
      const { analyze } = await import("./contribution.js");
      state.contributions = await analyze(backend, anchor);
      state.phase = "analyzed";
    }
  })
  .catch(fail);
