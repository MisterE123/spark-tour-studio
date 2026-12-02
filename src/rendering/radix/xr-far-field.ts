import * as THREE from 'three';
import {NodeMaterial, type IndirectStorageBufferAttribute, type WebGPURenderer} from 'three/webgpu';
import {cameraIndex, float, positionGeometry, texture, uv, vec2, vec4} from 'three/tsl';
import {TSL, WgpuBuffer, WgpuCompute, type SplatRenderer} from './vendor/radix.module.js';

// Distant splats are wide and smooth. They cover every headset pixel several
// times over, which is a large part of the fill cost at eye resolution, yet
// they hold no detail finer than a few pixels. Splats beyond `distance` are
// therefore drawn into a smaller stereo image, and that image is laid beneath
// the nearer splats inside the main pass.
//
// Radix projects and sorts once for the frame. Its order runs from the
// farthest splat to the nearest, so the far image is the first part of that
// order and the main pass is the rest: each splat is drawn, and its vertices
// are processed, exactly once, and back-to-front order is unchanged. A small
// compute pass finds where the order crosses the split distance and writes
// the two draws' instance ranges.
const QUADS = 1024;
const DEPTH = new Float32Array(1), DEPTH_BITS = new Uint32Array(DEPTH.buffer);
const DEPTH_LOW = 113 << 23, DEPTH_HIGH = (145 << 23) - 1, DEPTH_MASK = 0xfffff;

export class XRFarField {
  /** Belongs in the scene that holds the splat renderer. Visible only for a frame whose far image was drawn. */
  readonly quad: THREE.Mesh;
  /** Depth from each eye, in the eye's own units, beyond which splats use the smaller image. */
  distance = 4;
  /** Far image size relative to one eye of the headset layer. */
  scale = .5;
  /** Eyes for Radix while the far image is drawn: the tracked eyes, reporting the headset eye size. */
  readonly farEyes = [new THREE.PerspectiveCamera(), new THREE.PerspectiveCamera()];
  /** Indirect draw arguments: the far image's instances, then the main pass's. */
  private readonly ranges: WgpuBuffer<'uint32'>;
  private readonly splitCode = TSL.uniform(0, 'uint');
  private split?: WgpuCompute;
  private splitFor?: {sorter: object; words: object};
  private readonly scene = new THREE.Scene();
  private readonly targetEyes = [new THREE.PerspectiveCamera(), new THREE.PerspectiveCamera()];
  private readonly camera = new THREE.ArrayCamera(this.targetEyes);
  private readonly material = new NodeMaterial();
  private target?: THREE.RenderTarget;

  constructor(private readonly renderer: WebGPURenderer) {
    for (const item of [this.camera, ...this.targetEyes, ...this.farEyes]) { item.matrixAutoUpdate = false; item.matrixWorldAutoUpdate = false; }
    for (const eye of this.farEyes) eye.viewport = new THREE.Vector4();
    this.ranges = new WgpuBuffer({renderer, format: 'uint32', count: 10, indirect: true, label: 'xr_farFieldDrawArgs'});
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
      // frame, so the far draw reports that size rather than the far image's.
      this.copy(this.farEyes[i], eye);
      this.farEyes[i].viewport!.copy(eye.viewport!);
    });
    return true;
  }

  /** The indirect arguments and byte offset for the far image's draw or the main pass's. */
  drawRange(far: boolean) { return {attribute: this.ranges.attribute as unknown as IndirectStorageBufferAttribute, offset: far ? 0 : 20}; }

  /**
   * Divide the order Radix has just sorted at the split distance. Returns
   * false when this Radix build does not expose what the division reads; the
   * frame then needs one ordinary full-resolution draw.
   */
  partition(node: SplatRenderer) {
    // Runtime-private to the vendored Radix revision.
    const radix = node as unknown as {sorter?: {values: any; count: any}; drawState?: {projected?: {load(name: string, index: unknown): any}}; projected?: {eyes: number}};
    const sorter = radix.sorter, words = radix.drawState?.projected;
    if (!sorter?.values || !sorter.count || !words?.load || radix.projected?.eyes !== 2) return false;
    if (this.splitFor?.sorter !== sorter || this.splitFor.words !== words) {
      this.split?.dispose();
      this.split = this.divide(sorter, words);
      this.splitFor = {sorter, words};
    }
    // Radix stores each eye's view depth as the float's bits, offset and
    // shortened to 20 bits, so the codes order as the depths do.
    DEPTH[0] = this.distance;
    this.splitCode.value = Math.min(DEPTH_MASK, (Math.min(Math.max(DEPTH_BITS[0], DEPTH_LOW), DEPTH_HIGH) - DEPTH_LOW + 128) >>> 8);
    this.split!.dispatch(this.renderer, [1]);
    return true;
  }

  private divide(sorter: {values: any; count: any}, words: {load(name: string, index: unknown): any}) {
    const {uint, Loop, If, select, min} = TSL, ranges = this.ranges, code = this.splitCode;
    return new WgpuCompute({label: 'xr_farFieldDrawArgs', workgroupSize: [1], body: () => {
      const count = sorter.count.toVar(), from = uint(0).toVar(), to = count.toVar();
      // Depth falls along the order. Find the first splat no deeper than the split.
      Loop(24, () => {
        If(from.lessThan(to), () => {
          const middle = from.add(to).shiftRight(uint(1)).toVar();
          const index = sorter.values.element(middle).toVar();
          const left = words.load('w0', index).y.bitAnd(uint(DEPTH_MASK)).toVar();
          // An eye that does not see the splat stores no depth for it.
          const depth = select(left.equal(uint(DEPTH_MASK)), words.load('w1', index).y.bitAnd(uint(DEPTH_MASK)), left);
          If(depth.greaterThan(code), () => { from.assign(middle.add(uint(1))); }).Else(() => { to.assign(middle); });
        });
      });
      // Each instance draws QUADS splats, so the division lands on the nearest instance.
      const instances = count.add(uint(QUADS - 1)).div(uint(QUADS)).toVar();
      const far = min(instances, from.add(uint(QUADS / 2)).div(uint(QUADS))).toVar();
      const set = (at: number, value: unknown) => ranges.element(uint(at)).assign(value);
      set(0, uint(QUADS * 6)); set(1, far); set(2, uint(0)); set(3, uint(0)); set(4, uint(0));
      set(5, uint(QUADS * 6)); set(6, instances.sub(far)); set(7, uint(0)); set(8, uint(0)); set(9, far);
    }});
  }

  /** Draw the far image from the projection Radix prepared for this frame. Call after `follow` and `partition`, before the main render. */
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
    this.split?.dispose();
    this.ranges.dispose();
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
