// Offline analysis of the stock EWA projected words, at native pixel centers.
// Front-to-back remaining light gives the weight of each splat in the final blend.
import * as THREE from "three";
const delay = () => new Promise((resolve) => setTimeout(resolve, 0));
const LEGACY_TRANSMISSION = [0.01, 0.001, 0.0001];
const COMPACT_TRANSMISSION = [0.5, 0.4, 0.3, 0.2, 0.15, 0.1, 0.05, 0.025, 0.01, 0.005, 0.001];
export const OPACITY_CUTOFFS = Object.freeze(
  COMPACT_TRANSMISSION.map((remaining) => 1 - remaining),
);

export function createAnchorCamera(anchor) {
  if (anchor.eyes.length !== 2) throw Error("Expected two recorded eyes");
  const [, , width, height] = anchor.eyes[0].viewport;
  if (
    width <= 0 || height <= 0 ||
    width !== anchor.eyes[1].viewport[2] || height !== anchor.eyes[1].viewport[3]
  )
    throw Error("Radix stereo projection requires equal, nonempty eye dimensions");
  const eyes = anchor.eyes.map((spec) => {
    const e = new THREE.PerspectiveCamera();
    e.matrixAutoUpdate = false;
    e.matrixWorldAutoUpdate = false;
    e.matrix.fromArray(spec.world);
    e.matrixWorld.copy(e.matrix);
    e.matrixWorldInverse.copy(e.matrixWorld).invert();
    e.projectionMatrix.fromArray(spec.proj);
    e.projectionMatrixInverse.copy(e.projectionMatrix).invert();
    e.viewport = new THREE.Vector4(...spec.viewport);
    e.coordinateSystem = THREE.WebGPUCoordinateSystem;
    return e;
  });
  const cam = new THREE.ArrayCamera(eyes);
  cam.matrixAutoUpdate = false;
  cam.matrixWorldAutoUpdate = false;
  cam.matrix.fromArray(anchor.head);
  cam.matrixWorld.copy(cam.matrix);
  cam.matrixWorldInverse.copy(cam.matrix).invert();
  cam.projectionMatrix.copy(eyes[0].projectionMatrix);
  cam.projectionMatrixInverse.copy(eyes[0].projectionMatrixInverse);
  cam.coordinateSystem = THREE.WebGPUCoordinateSystem;
  return cam;
}

export async function analyze(backend, anchor, { compactPrep = false } = {}) {
  const start = performance.now();
  const { node } = backend;
  const collection = node.collection;
  const n = collection.count;
  const cam = createAnchorCamera(anchor);
  const eyes = cam.cameras;
  const order = await node.view.sort(cam);
  if (order.collection !== collection || !node.view.apply(order))
    throw Error("Sort was not applied to the reference collection");
  node.view.sortRequested = false;
  const afterSort = performance.now();
  node.prepare(cam);
  await backend.renderer.backend.device.queue.onSubmittedWorkDone();
  if (node.projected.eyes !== 2 || node.projected.arrays.count !== n)
    throw Error("Stereo reference missing");
  const data = await node.projected.arrays.read({ bundles: ["projected"] });
  const afterReadback = performance.now();
  const words = data.bundles.projected.channels;
  // Both eyes update the same rank at the original collection index. The first
  // cutoff that needs an index also needs it at every stricter cutoff.
  const rank = compactPrep ? new Uint8Array(n) : undefined;
  const flags = compactPrep ? undefined : new Uint8Array(n);
  const peaks = compactPrep
    ? undefined
    : [new Float32Array(n), new Float32Array(n)];
  const maxStd = anchor.params.maxStdDev,
    minAlpha = anchor.params.minAlpha;
  const scales = Float64Array.from(
    { length: 4096 },
    (_, k) => 2 ** (-4 + ((k - 1) * 16) / 4094),
  );
  const transmission = [];
  const cutoffs = compactPrep ? COMPACT_TRANSMISSION : LEGACY_TRANSMISSION;
  // Mark an otherwise discarded pixel-center hit until the summary counts it.
  const hitWithoutRank = cutoffs.length + 1;
  const fragments = cutoffs.map(() => 0),
    cutPixels = cutoffs.map(() => 0),
    needed = compactPrep ? undefined : cutoffs.map(() => new Uint8Array(n));
  let allFragments = 0;
  for (let eye = 0; eye < 2; eye++) {
    const w = words["w" + eye].data,
      [, , width, height] = anchor.eyes[eye].viewport;
    const T = new Float64Array(width * height).fill(1);
    for (let k = order.visible - 1; k >= 0; k--) {
      const id = order.ordering[k],
        off = id * 4,
        packed = w[off + 3],
        alpha = (packed & 255) / 128;
      if (!alpha) continue;
      if (alpha > 1)
        throw Error("Reference only supports ordinary level-0 alpha");
      const xy = w[off],
        cx = ((((xy & 65535) * 4) / 65535 - 1) * width) / 2,
        cy = ((((xy >>> 16) * 4) / 65535 - 1) * height) / 2;
      const angle = ((w[off + 1] >>> 20) * Math.PI) / 4096,
        co = Math.cos(angle),
        si = Math.sin(angle);
      const sx = scales[(packed >>> 8) & 4095] / maxStd,
        sy = scales[packed >>> 20] / maxStd;
      const cut2 = Math.min(
        maxStd * maxStd,
        2 * Math.log(Math.max(alpha, minAlpha) / minAlpha),
      );
      const rx = Math.sqrt(cut2 * (sx * sx * co * co + sy * sy * si * si)),
        ry = Math.sqrt(cut2 * (sx * sx * si * si + sy * sy * co * co));
      const x0 = Math.max(0, Math.ceil(cx - rx - 0.5)),
        x1 = Math.min(width - 1, Math.floor(cx + rx - 0.5));
      const y0 = Math.max(0, Math.ceil(cy - ry - 0.5)),
        y1 = Math.min(height - 1, Math.floor(cy + ry - 0.5));
      if (x0 > x1 || y0 > y1) continue;
      const xx = (co * co) / (sx * sx) + (si * si) / (sy * sy),
        yy = (si * si) / (sx * sx) + (co * co) / (sy * sy),
        xy2 = 2 * co * si * (1 / (sx * sx) - 1 / (sy * sy));
      let peak = 0,
        intrinsic = 0,
        maxTransmission = -1;
      for (let y = y0; y <= y1; y++) {
        const dy = y + 0.5 - cy,
          linear = xy2 * dy,
          constant = yy * dy * dy;
        for (let x = x0; x <= x1; x++) {
          const dx = x + 0.5 - cx,
            z2 = xx * dx * dx + linear * dx + constant;
          if (z2 > cut2) continue;
          const a = alpha * Math.exp(-0.5 * Math.max(0, z2));
          if (a < minAlpha) continue;
          const p = y * width + x,
            before = T[p];
          maxTransmission = Math.max(maxTransmission, before);
          T[p] = before * (1 - a);
          if (!compactPrep) {
            allFragments++;
            if (before <= 0.01) fragments[0]++;
            if (before <= 0.001) fragments[1]++;
            if (before <= 0.0001) fragments[2]++;
            intrinsic = Math.max(intrinsic, a);
            peak = Math.max(peak, before * a);
          }
        }
      }
      if (rank && maxTransmission >= 0) {
        const previous = rank[id] || hitWithoutRank;
        rank[id] = previous;
        for (let j = 0; j < previous - 1; j++) {
          if (maxTransmission > cutoffs[j]) {
            rank[id] = j + 1;
            break;
          }
        }
      } else if (intrinsic) {
        flags[id] = 1;
        peaks[0][id] = Math.max(peaks[0][id], intrinsic);
        peaks[1][id] = Math.max(peaks[1][id], peak);
        for (let j = 0; j < cutoffs.length; j++)
          if (maxTransmission > cutoffs[j]) needed[j][id] = 1;
      }
      if (k % 250000 === 0) await delay();
    }
    let opaque = 0;
    for (const t of T) {
      if (t < 0.01) opaque++;
      for (let j = 0; j < cutoffs.length; j++)
        if (t <= cutoffs[j]) cutPixels[j]++;
    }
    transmission.push(opaque / T.length);
  }
  if (rank) {
    const counts = new Uint32Array(hitWithoutRank);
    let hit = 0;
    for (let i = 0; i < rank.length; i++) {
      const value = rank[i];
      if (value === 0) continue;
      hit++;
      if (value === hitWithoutRank) rank[i] = 0;
      else counts[value]++;
    }
    let kept = 0;
    const earlyTermination = cutoffs.map((remaining, j) => {
      kept += counts[j + 1];
      return {
        opacity: OPACITY_CUTOFFS[j],
        remaining,
        coveredPixels: cutPixels[j],
        requiredSplats: kept,
      };
    });
    const end = performance.now();
    return {
      rank,
      summary: {
        scene: anchor.scene,
        candidates: n,
        pixelCenterHitsEitherEye: hit,
        missedBoth: n - hit,
        earlyTermination,
        nearOpaquePixelFraction: transmission,
        order: order.visible,
        eyeSize: anchor.eyes.map((e) => e.viewport),
        timingMs: {
          sort: afterSort - start,
          projectionReadback: afterReadback - afterSort,
          visibility: end - afterReadback,
          total: end - start,
        },
      },
    };
  }
  const hit = flags.reduce((a, b) => a + b, 0);
  const imageChecks = await compareDrawOrders(
    backend,
    cam,
    eyes,
    order,
    needed,
    cutoffs,
  );
  return {
    scene: anchor.scene,
    candidates: n,
    pixelCenterHitsEitherEye: hit,
    missedBoth: n - hit,
    thresholds: [1 / 255, 0.01, 0.05].map((threshold) => {
      let intrinsic = 0,
        weighted = 0;
      for (let i = 0; i < n; i++) {
        if (peaks[0][i] >= threshold) intrinsic++;
        if (peaks[1][i] >= threshold) weighted++;
      }
      return {
        threshold,
        intrinsic,
        weighted,
        suppressedByNearer: intrinsic - weighted,
      };
    }),
    imageChecks,
    allFragments,
    earlyTermination: cutoffs.map((remaining, j) => ({
      remaining,
      alreadyFilledFragments: fragments[j],
      fraction: fragments[j] / allFragments,
      coveredPixels: cutPixels[j],
      requiredSplats: needed[j].reduce((a, b) => a + b, 0),
    })),
    nearOpaquePixelFraction: transmission,
    order: order.visible,
    eyeSize: anchor.eyes.map((e) => e.viewport),
  };
}

// An sRGB target blends in linear light and encodes on write, like Studio's
// intermediate XR path. THREE.NoColorSpace blends the splats' display-encoded
// colours directly, like a direct draw into the XR projection texture.
function makeImageTarget(width, height, colorSpace = THREE.SRGBColorSpace) {
  return new THREE.RenderTarget(width, height, {
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    colorSpace,
  });
}

async function readRenderedTarget(backend, camera, target) {
  const { renderer, node } = backend;
  const collection = node.collection, order = node.view.order;
  renderer.setRenderTarget(target);
  // A pending shortcut from prepare() belongs to its own projection target.
  node.preparedAt = -1;
  const before = backend.completedDraw;
  for (
    let attempt = 0;
    attempt < 20 && (attempt < 3 || before === backend.completedDraw);
    attempt++
  ) {
    renderer.render(node.parent, camera);
    await renderer.backend.device.queue.onSubmittedWorkDone();
    await delay();
  }
  if (
    before === backend.completedDraw || backend.drawnCollection !== collection ||
    node.collection !== collection || node.view.order !== order
  )
    throw Error("Image did not draw the active collection");
  return renderer.readRenderTargetPixelsAsync(
    target, 0, 0, target.width, target.height,
  );
}

function imageRegion(raw, targetWidth, x, width, height) {
  const stride = Math.ceil((targetWidth * 4) / 256) * 256;
  const pixels = new Uint8Array(4 * width * height);
  for (let y = 0; y < height; y++) {
    const start = y * stride + x * 4;
    pixels.set(raw.subarray(start, start + width * 4), y * width * 4);
  }
  if (!pixels.some((v, i) => i % 4 === 0 && Math.abs(v - pixels[0]) > 24))
    throw Error("Image has no scene contrast");
  return { width, height, pixels };
}

// Render the stock stereo path into side-by-side native eye viewports. Keep
// the recorded head as the shared origin for sorting and spherical harmonics.
function stereoTarget(anchor, colorSpace) {
  const camera = createAnchorCamera(anchor);
  const [left, right] = camera.cameras;
  const { z: width, w: height } = left.viewport;
  left.viewport.set(0, 0, width, height);
  right.viewport.set(width, 0, width, height);
  return {camera,width,height,target:makeImageTarget(width * 2, height, colorSpace)};
}

export async function captureAnchorImages(backend, anchor, colorSpace) {
  const {renderer,node} = backend;
  if (renderer.xr.isPresenting)
    throw Error("Fixed-pose capture needs a non-XR render target");
  if (node.view.order?.collection !== node.collection || !node.view.order.visible)
    throw Error("Image capture needs the active collection's applied sort");
  const {camera,width,height,target} = stereoTarget(anchor, colorSpace);
  const previousTarget = renderer.getRenderTarget();
  const previousVisible = node.visible;
  node.visible = true;
  try {
    const raw = await readRenderedTarget(backend, camera, target);
    return [0, width].map((x) => imageRegion(raw, target.width, x, width, height));
  } finally {
    node.visible = previousVisible;
    renderer.setRenderTarget(previousTarget);
    target.dispose();
  }
}

// An independent physical-device control when no tracked session is available.
// One GPU fence per stereo frame. Keep separate from the native XR intervals.
export async function timeOffscreenStereo(backend, anchor) {
  const {node, renderer} = backend;
  if (renderer.xr.isPresenting) throw Error("This control requires a non-XR target");
  const collection = node.collection, order = node.view.order;
  if (order?.collection !== collection || !order.visible) throw Error("Missing compact order");
  const {camera,width,height,target} = stereoTarget(anchor);
  const previous = renderer.getRenderTarget(), visible = node.visible;
  const samplesMs = [];
  try {
    renderer.setRenderTarget(target);
    node.visible = true;
    node.preparedAt = -1;
    let warm = 0;
    for (let i = 0; samplesMs.length < 16 && i < 50; i++) {
      const draws = backend.completedDraw, start = performance.now();
      renderer.render(node.parent,camera);
      await renderer.backend.device.queue.onSubmittedWorkDone();
      const elapsed = performance.now()-start;
      if (backend.completedDraw === draws) {
        if (warm) throw Error("Offscreen draw stopped");
        await delay();
        continue;
      }
      if (node.projected.eyes !== 2 || node.projected.arrays.count !== collection.count ||
          backend.drawnCollection !== collection || node.view.order !== order)
        throw Error("Offscreen projection or order changed");
      if (++warm > 4) samplesMs.push(elapsed);
    }
    if (samplesMs.length !== 16) throw Error("Insufficient offscreen draws");
    return {method:"non-XR stereo render through GPU queue completion",samplesMs,width,height,
      projected:collection.count,visible:order.visible};
  } finally {
    renderer.setRenderTarget(previous);
    node.visible = visible;
    target.dispose();
  }
}

export function compareAnchorImages(reference, trial, { restored = false } = {}) {
  if (reference.length !== 2 || trial.length !== reference.length)
    throw Error("Image comparison needs two pairs of eyes");
  const metrics = trial.map(({ width, height, pixels }, eye) => {
    const original = reference[eye];
    const count = width * height;
    if (
      width <= 0 || height <= 0 ||
      width !== original.width || height !== original.height ||
      pixels.length !== count * 4 || original.pixels.length !== pixels.length
    )
      throw Error(`Image dimensions differ in eye ${eye}`);
    let sum = 0, changed = 0, over2 = 0, over8 = 0, max = 0, alphaChanged = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      let peak = 0;
      for (let c = 0; c < 3; c++) {
        const d = Math.abs(original.pixels[i + c] - pixels[i + c]);
        peak = Math.max(peak, d);
        sum += d;
      }
      changed += Number(peak > 0);
      over2 += Number(peak > 2);
      over8 += Number(peak > 8);
      max = Math.max(max, peak);
      alphaChanged += Number(original.pixels[i + 3] !== pixels[i + 3]);
    }
    return {
      pixelCount: count,
      meanChannelDifference: sum / (count * 3),
      changed,
      changedFraction: changed / count,
      over2,
      over2Fraction: over2 / count,
      over8,
      over8Fraction: over8 / count,
      max,
      alphaChanged,
    };
  });
  if (restored && metrics.some((metric) => metric.max || metric.alphaChanged))
    throw Error("Restored reference image changed: " + JSON.stringify(metrics));
  return metrics;
}

async function compareDrawOrders(backend, head, eyes, order, masks, cutoffs) {
  const { renderer, node } = backend;
  const width = eyes[0].viewport.z,
    height = eyes[0].viewport.w;
  const target = makeImageTarget(width, height);
  async function images() {
    const result = [];
    for (const eye of eyes) {
      const raw = await readRenderedTarget(backend, eye, target);
      result.push(imageRegion(raw, width, 0, width, height));
    }
    return result;
  }
  const checks = [];
  const original = node.sortKeys;
  node.visible = true;
  try {
    const reference = await images();
    for (const j of [0, 1, -1]) {
      const kept =
        j < 0
          ? order.ordering.subarray(0, order.visible)
          : order.ordering
              .subarray(0, order.visible)
              .filter((i) => masks[j][i]);
      // Reuse the original distance order, including ties. Only the mask changes.
      node.sortKeys = async () => ({ ordering: kept, visible: kept.length });
      const trial = await node.view.sort(head);
      if (!node.view.apply(trial))
        throw Error("Filtered draw order was rejected");
      node.view.sortRequested = false;
      const pair = await images();
      const metrics = compareAnchorImages(reference, pair).map(
        ({ meanChannelDifference, over2, over8, max }) => ({
          meanChannelDifference, over2, over8, max,
        }),
      );
      checks.push({
        remaining: j < 0 ? "restored" : cutoffs[j],
        kept: kept.length,
        eyes: metrics,
      });
      if (j < 0 && metrics.some((m) => m.max !== 0))
        throw Error(
          "Restored reference image changed: " + JSON.stringify(checks),
        );
    }
  } finally {
    node.sortKeys = original;
    node.visible = false;
    renderer.setRenderTarget(null);
    target.dispose();
  }
  return checks;
}
