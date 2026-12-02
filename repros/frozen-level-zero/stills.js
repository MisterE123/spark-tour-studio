// Fixed-pose stills for judging output changes by eye: ?stills=2.83,2.2&sink=/sink
// Renders both recorded eyes offscreen on this device's GPU for each maxStdDev, once
// blending in linear light (Studio's intermediate XR path) and once blending the
// display-encoded colours (a direct draw), and posts the PNGs to the sink.
import * as THREE from "three";
import { captureAnchorImages, compareAnchorImages, createAnchorCamera } from "./contribution.js";

async function png(eye) {
  const canvas = new OffscreenCanvas(eye.width, eye.height);
  canvas.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(eye.pixels), eye.width, eye.height), 0, 0);
  return canvas.convertToBlob({ type: "image/png" });
}

export async function captureStills({ backend, anchor, name, state, sink, runId, values }) {
  const { node } = backend;
  const order = await node.view.sort(createAnchorCamera(anchor));
  if (order.collection !== node.collection || !node.view.apply(order) || !order.visible) throw Error("Sort for stills failed");
  node.view.sortRequested = false;
  const original = node.params.maxStdDev, shots = [];
  let reference;
  try {
    for (const [look, colorSpace] of [["linear", THREE.SRGBColorSpace], ["display", THREE.NoColorSpace]]) {
      for (const std of values) {
        node.params.maxStdDev = std;
        const pair = await captureAnchorImages(backend, anchor, colorSpace);
        reference ??= pair;
        const key = look + "-std" + std;
        for (const [i, eye] of pair.entries()) {
          const reply = await fetch(sink + "/" + name + "-" + runId + "-" + key + "-eye" + i + ".png", { method: "POST", body: await png(eye) });
          if (!reply.ok) throw Error("Still upload failed: " + reply.status);
        }
        shots.push({ key, look, maxStdDev: std, submitted: node.collection.count, visible: order.visible,
          againstFirst: compareAnchorImages(reference, pair, { restored: pair === reference }) });
        state.stills = shots;
      }
    }
  } finally {
    node.params.maxStdDev = original;
  }
  return shots;
}
