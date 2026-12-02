// Two-resolution splat compositing for the bench.
//
// Coarse LoD levels are large, smooth splats that cover every pixel, so they dominate
// fill cost at native eye resolution while carrying no fine detail. This draws a second,
// "far" collection into a reduced-resolution stereo target and lays it under the main
// (near, fine) collection inside the main render pass. Far splats must all lie behind
// near splats: the two sets are split by distance.
import * as THREE from "three";
import { NodeMaterial } from "three/webgpu";
import { cameraIndex, float, positionGeometry, texture, uv, vec2, vec4 } from "three/tsl";
import { SplatRenderer } from "../../src/rendering/radix/cpu-order-renderer.js";

export function createFarLayer({ renderer, scene, near, collection }) {
  const node = new SplatRenderer({ renderer, collection, sortMode: "cpu", autoSort: false });
  node.view = node.viewFor("far-layer");
  node.view.autoSort = false;
  node.method = near.method;
  node.sortBits = near.sortBits;
  node.frustumCulled = false;
  const farScene = new THREE.Scene();
  const eyes = [new THREE.PerspectiveCamera(), new THREE.PerspectiveCamera()];
  const camera = new THREE.ArrayCamera(eyes);
  for (const item of [camera, ...eyes]) { item.matrixAutoUpdate = false; item.matrixWorldAutoUpdate = false; }
  let target, mode = "off", scale = 1, order;

  // The far image is already display-encoded and premultiplied, so this material writes
  // it unchanged (a fragment node bypasses the renderer's output encoding).
  const material = new NodeMaterial();
  material.name = "farLayerComposite";
  material.transparent = true;
  material.blending = THREE.CustomBlending;
  material.blendSrc = THREE.OneFactor;
  material.blendDst = THREE.OneMinusSrcAlphaFactor;
  material.blendSrcAlpha = THREE.OneFactor;
  material.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  material.depthTest = false;
  material.depthWrite = false;
  material.fog = false;
  material.vertexNode = vec4(positionGeometry.xy, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.name = "far-layer";
  quad.frustumCulled = false;
  quad.renderOrder = -1000;
  quad.visible = false;

  function resize(width, height) {
    const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
    if (target?.width === w * 2 && target.height === h) return;
    target?.dispose();
    target = new THREE.RenderTarget(w * 2, h, { format: THREE.RGBAFormat, type: THREE.UnsignedByteType,
      colorSpace: THREE.NoColorSpace, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    // Half the atlas per eye. Inset by half a texel so one eye never filters into the other.
    const inset = 0.5 / (w * 2);
    const u = uv().x.mul(0.5 - 2 * inset).add(float(cameraIndex).mul(0.5)).add(inset);
    material.fragmentNode = texture(target.texture, vec2(u, uv().y.oneMinus()));
    material.needsUpdate = true;
    eyes[0].viewport = new THREE.Vector4(0, 0, w, h);
    eyes[1].viewport = new THREE.Vector4(w, 0, w, h);
  }
  function copyCamera(to, from) {
    to.matrixWorld.copy(from.matrixWorld);
    to.matrixWorldInverse.copy(from.matrixWorldInverse);
    to.projectionMatrix.copy(from.projectionMatrix);
    to.projectionMatrixInverse.copy(from.projectionMatrixInverse);
    // Three recomputes a camera's projection from its fov when the coordinate system
    // differs from the renderer's, which would discard the headset's matrix.
    to.coordinateSystem = renderer.coordinateSystem;
  }
  function follow(stereo) {
    if (!stereo.isArrayCamera || stereo.cameras.length !== 2) return false;
    const view = stereo.cameras[0].viewport;
    resize(view.z, view.w);
    copyCamera(camera, stereo);
    stereo.cameras.forEach((eye, i) => copyCamera(eyes[i], eye));
    return true;
  }
  return {
    node,
    get mode() { return mode; },
    get size() { return target ? [target.width, target.height] : null; },
    /** "off", "full" (far splats drawn in the main pass at native resolution) or a scale such as 0.5. */
    setMode(next) {
      node.removeFromParent(); quad.removeFromParent(); quad.visible = false;
      mode = next;
      if (next === "off") return;
      if (next === "full") { node.renderOrder = -1000; scene.add(node); return; }
      scale = Number(next); node.renderOrder = 0; farScene.add(node); scene.add(quad); quad.visible = true;
    },
    /** Sort for the camera this layer draws with, so anything Radix keeps from the sort matches that draw. */
    async sort(stereo) {
      const own = mode !== "off" && mode !== "full" && follow(stereo);
      order = await node.view.sort(own ? camera : stereo);
      if (order.collection !== node.collection || !node.view.apply(order) || !order.visible) throw Error("Far layer sort failed");
      node.view.sortRequested = false;
      return order;
    },
    /** Call once per frame before the main render, with the stereo camera the main pass will use. */
    render(stereo) {
      if (mode === "off" || mode === "full" || !follow(stereo)) return;
      const previous = renderer.getRenderTarget(), alpha = renderer.getClearAlpha();
      renderer.setRenderTarget(target);
      renderer.setClearAlpha(0);
      try { renderer.render(farScene, camera); }
      finally { renderer.setClearAlpha(alpha); renderer.setRenderTarget(previous); }
    },
    dispose() { this.setMode("off"); target?.dispose(); material.dispose(); quad.geometry.dispose(); node.dispose(); },
  };
}
