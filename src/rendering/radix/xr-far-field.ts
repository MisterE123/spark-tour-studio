import * as THREE from 'three';
import {NodeMaterial, type WebGPURenderer} from 'three/webgpu';
import {cameraIndex, float, positionGeometry, texture, uv, vec2, vec4} from 'three/tsl';
import type {SplatRenderer} from './vendor/radix.module.js';

// Distant splats are wide and smooth. They cover every headset pixel several
// times over, which is a large part of the fill cost at eye resolution, yet
// they hold no detail finer than a few pixels. Splats beyond `distance` are
// therefore drawn into a smaller stereo image, and that image is laid beneath
// the nearer splats inside the main pass.
//
// Radix projects and sorts once for the frame. The two draws differ only in
// the clip planes of the eyes handed to Radix: the far image keeps what lies
// beyond the split plane and the main pass keeps what lies in front of it, so
// each splat is drawn exactly once and back-to-front order is unchanged.
export class XRFarField {
  /** Belongs in the scene that holds the splat renderer. Visible only for a frame whose far image was drawn. */
  readonly quad: THREE.Mesh;
  /** Depth from each eye, in the eye's own units, beyond which splats use the smaller image. */
  distance = 4;
  /** Far image size relative to one eye of the headset layer. */
  scale = .5;
  /** Eyes for Radix while the far image is drawn: the tracked eyes with the near plane at the split. */
  readonly farEyes = [new THREE.PerspectiveCamera(), new THREE.PerspectiveCamera()];
  /** Eyes for Radix in the main pass: the tracked eyes with the far plane at the split. */
  readonly nearEyes = [new THREE.PerspectiveCamera(), new THREE.PerspectiveCamera()];
  private readonly scene = new THREE.Scene();
  private readonly targetEyes = [new THREE.PerspectiveCamera(), new THREE.PerspectiveCamera()];
  private readonly camera = new THREE.ArrayCamera(this.targetEyes);
  private readonly material = new NodeMaterial();
  private target?: THREE.RenderTarget;

  constructor(private readonly renderer: WebGPURenderer) {
    for (const item of [this.camera, ...this.targetEyes, ...this.farEyes, ...this.nearEyes]) { item.matrixAutoUpdate = false; item.matrixWorldAutoUpdate = false; }
    for (const eye of [...this.farEyes, ...this.nearEyes]) eye.viewport = new THREE.Vector4();
    this.scene.matrixWorldAutoUpdate = false;
    // The image is already display-encoded and premultiplied. A fragment node
    // is written unchanged, as Radix's own material is.
    const material = this.material;
    material.name = 'xr-far-field';
    material.transparent = true;
    material.blending = THREE.CustomBlending;
    material.blendSrc = material.blendSrcAlpha = THREE.OneFactor;
    material.blendDst = material.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    material.depthTest = material.depthWrite = false;
    material.fog = false;
    material.vertexNode = vec4(positionGeometry.xy, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    this.quad.name = 'xr-far-field';
    this.quad.frustumCulled = false;
    this.quad.renderOrder = -2;
    this.quad.visible = false;
  }

  get size() { return this.target ? [this.target.width, this.target.height] : undefined; }

  /** The camera Three hands to the splat renderer while the far image is drawn. */
  isFarCamera(camera: THREE.Camera) { return camera === this.camera; }

  /**
   * Set this frame's split eyes from the tracked stereo camera. Returns false
   * when the view is not a two-eye headset view; the frame then needs one
   * ordinary full-resolution draw.
   */
  follow(stereo: THREE.Camera) {
    const array = stereo as THREE.ArrayCamera;
    if (!array.isArrayCamera || array.cameras.length !== 2 || !array.cameras[0].viewport || !(this.distance > 0) || !(this.scale > 0)) {
      this.quad.visible = false;
      return false;
    }
    const view = array.cameras[0].viewport!;
    this.resize(view.z, view.w);
    this.copy(this.camera, array);
    array.cameras.forEach((eye, i) => {
      this.copy(this.targetEyes[i], eye);
      // Radix sized each footprint for the headset eye when it projected the
      // frame, so both draws report that size rather than the far image's.
      for (const [to, far] of [[this.farEyes[i], true], [this.nearEyes[i], false]] as const) {
        this.copy(to, eye);
        to.viewport!.copy(eye.viewport!);
        this.clip(to.projectionMatrix, far);
      }
    });
    return true;
  }

  /** Draw the far image from the projection Radix prepared for this frame. Call after `follow`, before the main render. */
  render(node: SplatRenderer) {
    // Three walks `children` to collect draws. The renderer keeps its own
    // parent, and with it the transform it is drawn with in the main pass.
    this.scene.children[0] = node;
    const renderer = this.renderer, previous = renderer.getRenderTarget(), alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(this.target!);
    renderer.setClearAlpha(0);
    try { renderer.render(this.scene, this.camera); }
    finally {
      renderer.setClearAlpha(alpha);
      renderer.setRenderTarget(previous);
      this.scene.children.length = 0;
    }
    this.quad.visible = true;
  }

  /** The next frame draws every splat at full resolution unless a far image is drawn for it. */
  release() { this.quad.visible = false; }

  dispose() {
    this.quad.visible = false;
    this.quad.removeFromParent();
    this.target?.dispose();
    this.target = undefined;
    this.material.dispose();
    this.quad.geometry.dispose();
  }

  // WebGPU keeps clip depths from 0 to w. Rewrite the depth row so that range
  // spans the eye's near plane to the split, or the split to its far plane.
  private clip(projection: THREE.Matrix4, far: boolean) {
    const e = projection.elements, a = e[10], b = e[14], split = this.distance;
    const near = b / a, end = b / (1 + a);
    const from = far ? split : near, to = far ? end : split;
    if (!(from > 0)) return;
    if (Number.isFinite(to) && to > from) {
      e[10] = -to / (to - from);
      e[14] = -from * to / (to - from);
    } else {
      e[10] = -1;
      e[14] = -from;
    }
  }

  private resize(width: number, height: number) {
    const w = Math.max(1, Math.round(width * this.scale)), h = Math.max(1, Math.round(height * this.scale));
    if (this.target?.width === w * 2 && this.target.height === h) return;
    this.target?.dispose();
    this.target = new THREE.RenderTarget(w * 2, h, {format: THREE.RGBAFormat, type: THREE.UnsignedByteType,
      colorSpace: THREE.NoColorSpace, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false});
    // Each eye has half the image. Stay half a texel inside it so one eye
    // never filters into the other.
    const inset = .5 / (w * 2);
    const u = uv().x.mul(.5 - 2 * inset).add(float(cameraIndex).mul(.5)).add(inset);
    this.material.fragmentNode = texture(this.target.texture, vec2(u, uv().y.oneMinus()));
    this.material.needsUpdate = true;
    this.targetEyes[0].viewport = new THREE.Vector4(0, 0, w, h);
    this.targetEyes[1].viewport = new THREE.Vector4(w, 0, w, h);
  }

  private copy(to: THREE.Camera, from: THREE.Camera) {
    to.matrixWorld.copy(from.matrixWorld);
    to.matrixWorldInverse.copy(from.matrixWorldInverse);
    to.projectionMatrix.copy(from.projectionMatrix);
    to.projectionMatrixInverse.copy(from.projectionMatrixInverse);
    // Three rebuilds a projection from the field of view when a camera's
    // convention differs from the renderer's, discarding the headset's matrix.
    to.coordinateSystem = this.renderer.coordinateSystem;
  }
}
