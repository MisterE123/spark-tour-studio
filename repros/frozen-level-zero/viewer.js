import * as THREE from "three";
import { createRadixBackend } from "../../src/rendering/radix/index.ts";
import { rigidXRViews } from "../../shared/xr-scale.mjs";
import { compactInputs, digest } from "./compact.js";

const query = new URL(location.href).searchParams;
const name = query.get("scene") || "north";
if (!["north", "aerial", "roman"].includes(name)) throw Error("Unknown benchmark scene");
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
renderer.xr.setFramebufferScaleFactor(1);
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
    stages.push("blank", "frozen", "blank", "frozen", "project only", "blank");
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
    button.disabled = true;
    void renderer.xr.getSession()?.end().catch(fail);
    return;
  }
  const kind = stages.shift();
  current = {
    kind,
    visible: kind === "frozen",
    intervals: [],
    draws: 0,
    start: performance.now(),
    warm: 0,
    projections: projects,
    fenceSamples: [],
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
    if (!delta || delta.meters > .004 || delta.degrees > .6 || viewer.emulatedPosition) {
      stablePose = viewer.transform;
      stableSince = time;
      stableFrames = 0;
    }
    if (++stableFrames < 45 || time-stableSince < 1800) {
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
  if (viewer.emulatedPosition || movement.meters > .01 || movement.degrees > 1) {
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
    if (c.intervals.length % 5 === 1 && !press) {
      press = true;
      renderer.backend.device.queue.onSubmittedWorkDone().then(() => {
        c.fenceSamples.push(performance.now() - begin);
        press = false;
      });
    }
  }
  last = time;
  if (
    c.intervals.length >= 24 ||
    (c.intervals.length >= 4 && performance.now() - c.start > 4500)
  ) {
    state.runs.push({
      kind: c.kind,
      visible: c.visible,
      intervalMs: summary(c.intervals),
      fenceMs: summary(c.fenceSamples),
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
    startPhase();
  }
});
prepare()
  .then(async () => {
    if (new URL(location.href).searchParams.has("analysis")) {
      state.phase = "analysis";
      const { analyze } = await import("./contribution.js");
      state.contributions = await analyze(backend, anchor);
      state.phase = "analyzed";
    }
  })
  .catch(fail);
