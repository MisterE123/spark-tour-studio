import { captureAnchorImages, compareAnchorImages, createAnchorCamera } from "./contribution.js";

async function saveEye({ width, height, pixels }, filename) {
  const canvas = new OffscreenCanvas(width, height);
  const rgba = new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.length);
  canvas.getContext("2d").putImageData(new ImageData(rgba, width, height), 0, 0);
  const blob = await canvas.convertToBlob({ type: "image/png" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export async function setupMotion({ backend, anchor, inputs, name, state, activate }) {
  const { node } = backend;
  const response = await fetch(`./${name}/motion.json`, { cache: "no-store" });
  if (!response.ok) throw Error("Missing recorded motion fixture");
  const motion = await response.json();
  const first = motion.poses[0];
  if (motion.scene !== anchor.scene || motion.reference.splats !== inputs.original.count ||
      JSON.stringify(first.head) !== JSON.stringify(anchor.head) ||
      JSON.stringify(first.eyes) !== JSON.stringify(anchor.eyes))
    throw Error("Motion data must start at the exact mask anchor with the full recorded-frustum union");
  state.motion = motion;
  const references = new Map();
  let currentValue, collection;
  window.compareMotion = async (frameIndex, value, saveEyes = false) => {
    const pose = motion.poses[frameIndex];
    if (!pose) throw Error("No recorded pose at sample index " + frameIndex);
    if (currentValue !== value) {
      await activate(value);
      currentValue = value;
      collection = node.collection;
    }
    if (node.collection !== collection) throw Error("Motion input changed during the sweep");
    // Refresh distance order at every recorded pose in every variant. The
    // cutoff's source indices are selected at the first pose and held fixed.
    const camera = createAnchorCamera(pose);
    const order = await node.view.sort(camera);
    if (order.collection !== collection || !node.view.apply(order) || !order.visible)
      throw Error("Stock sort failed at recorded frame " + pose.frame);
    node.view.sortRequested = false;
    const pair = await captureAnchorImages(backend, pose);
    if (node.projected.arrays.count !== collection.count)
      throw Error("Image draw projected the wrong number of source indices");
    if (!references.has(frameIndex)) {
      if (value !== "off") throw Error("Capture the level-0 motion reference first");
      references.set(frameIndex, pair);
    }
    if (saveEyes) {
      for (const [eye, image] of pair.entries())
        await saveEye(image, `motion-f${pose.frame}-${value}-eye${eye}.png`);
    }
    return { pose: pose.frame, timeMs: pose.timeMs, value, submitted: collection.count,
      visible: order.visible, eyes: compareAnchorImages(references.get(frameIndex), pair, { restored: value === "off" }) };
  };
}
