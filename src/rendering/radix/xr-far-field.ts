import * as THREE from 'three';
import {NodeMaterial, type IndirectStorageBufferAttribute, type WebGPURenderer} from 'three/webgpu';
import {cameraIndex, float, positionGeometry, texture, uv, vec2, vec4} from 'three/tsl';
import {GpuSortKeys, TSL, WgpuBuffer, WgpuCompute, type SplatRenderer} from './vendor/radix.module.js';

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
type Sorter = {values: any; count: any; keys: {load(name: string, index: unknown): any}};
// Radix stores each eye's view depth as the float's bits, offset and
// shortened to 20 bits, so the codes order as the depths do and equal steps
// in code are equal ratios in depth: 32768 codes to a doubling.
const DEPTH = new Float32Array(1), DEPTH_BITS = new Uint32Array(DEPTH.buffer);
const DEPTH_LOW = 113 << 23, DEPTH_HIGH = (145 << 23) - 1, DEPTH_MASK = 0xfffff;
function depthCode(depth: number) {
  DEPTH[0] = depth;
  return Math.min(DEPTH_MASK, (Math.min(Math.max(DEPTH_BITS[0], DEPTH_LOW), DEPTH_HIGH) - DEPTH_LOW + 128) >>> 8);
}
// Four bins to a doubling of depth.
const DEPTH_BITS_PER_BIN = 13, BINS = (DEPTH_MASK + 1) >> DEPTH_BITS_PER_BIN;
const QUARTER_FURTHER = Math.round(32768 * Math.log2(1.25));
// Centres within this many clip-space units of the forward axis count as on
// it: about five degrees in a headset eye.
const FACED_RADIUS = .1, CENTRE_SCALE = 65535 / 4;
// Alpha is stored in 255ths; this is a few opaque splats' worth.
const FACED_OPACITY = 255 * 6;

export class XRFarField {
  /** Belongs in the scene that holds the splat renderer. Visible only for a frame whose far image was drawn. */
  readonly quad: THREE.Mesh;
  /**
   * The scene's full-detail distance in the eye's own units. The split
   * follows what the head is facing: it sits just behind the nearest surface
   * on the forward axis, between `reach[0]` and `reach[1]` times this distance.
   */
  distance = 4;
  reach: readonly [number, number] = [.5, 3];
  /** Far image size relative to one eye of the headset layer. */
  scale = .5;
  /** Eyes for Radix while the far image is drawn: the tracked eyes, reporting the headset eye size. */
  readonly farEyes = [new THREE.PerspectiveCamera(), new THREE.PerspectiveCamera()];
  /** Indirect draw arguments: the far image's instances, then the main pass's. Then the split depth code in use and the surface bin found. */
  private readonly ranges: WgpuBuffer<'uint32'>;
  /** Opacity met along the forward axis, by depth. */
  private readonly faced: WgpuBuffer<'uint32'>;
  private readonly nearCode = TSL.uniform(0, 'uint');
  private readonly farCode = TSL.uniform(0, 'uint');
  private readonly axis = TSL.uniform(new THREE.Vector2());
  private look?: WgpuCompute;
  private readonly sortBits = TSL.uniform(24, 'uint');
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
    this.ranges = new WgpuBuffer({renderer, format: 'uint32', count: 12, indirect: true, label: 'xr_farFieldDrawArgs'});
    this.faced = new WgpuBuffer({renderer, format: 'uint32', count: BINS, atomic: true, label: 'xr_farFieldFaced'});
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
  partition(node: SplatRenderer, leftEye: THREE.Camera) {
    // Runtime-private to the vendored Radix revision.
    const radix = node as unknown as {sorter?: Sorter; drawState?: {projected?: {load(name: string, index: unknown): any}}; projected?: {eyes: number; arrays: {count: number}}};
    const sorter = radix.sorter, words = radix.drawState?.projected, total = radix.projected?.arrays.count ?? 0;
    if (!sorter?.values || !sorter.count || !sorter.keys?.load || !words?.load || radix.projected?.eyes !== 2 || total < 1) return false;
    this.sortBits.value = node.settingsOf(node.view).sortBits;
    if (this.splitFor?.sorter !== sorter || this.splitFor.words !== words) {
      this.split?.dispose();
      this.look?.dispose();
      this.look = this.face(sorter, words);
      this.split = this.divide(sorter);
      this.splitFor = {sorter, words};
    }
    this.nearCode.value = depthCode(this.distance * this.reach[0]);
    this.farCode.value = depthCode(this.distance * this.reach[1]);
    // Where the eye's forward axis meets its image, as Radix stores centres:
    // 16 bits across four units of clip space.
    const e = leftEye.projectionMatrix.elements;
    this.axis.value.set((2 - e[8]) * CENTRE_SCALE, (2 - e[9]) * CENTRE_SCALE);
    this.look!.dispatch(this.renderer, total);
    this.split!.dispatch(this.renderer, [1]);
    return true;
  }

  // Add each splat that lies on the forward axis to its depth bin.
  private face(sorter: Sorter, words: {load(name: string, index: unknown): any}) {
    const {uint, float, If, vec2, length, atomicAdd} = TSL, faced = this.faced, axis = this.axis;
    return new WgpuCompute({label: 'xr_farFieldFaced', workgroupSize: [64], body: ({index}: {index: any}) => {
      If(index.lessThan(sorter.count), () => {
        const word = words.load('w0', sorter.values.element(index)).toVar();
        const alpha = word.w.bitAnd(uint(255)).toVar(), depth = word.y.bitAnd(uint(DEPTH_MASK)).toVar();
        const centre = vec2(float(word.x.bitAnd(uint(65535))), float(word.x.shiftRight(uint(16))));
        If(alpha.greaterThan(uint(0)).and(depth.lessThan(uint(DEPTH_MASK))).and(length(centre.sub(axis)).lessThan(float(FACED_RADIUS * CENTRE_SCALE))), () => {
          atomicAdd(faced.element(depth.shiftRight(uint(DEPTH_BITS_PER_BIN))), alpha);
        });
      });
    }});
  }

  private divide(sorter: Sorter) {
    const {uint, int, Loop, If, select, min, max, atomicLoad, atomicStore, uintBitsToFloat} = TSL, ranges = this.ranges, faced = this.faced;
    return new WgpuCompute({label: 'xr_farFieldDrawArgs', workgroupSize: [1], body: () => {
      // The nearest depth at which the forward axis has met a surface's worth
      // of opacity, taken a quarter further so that surface is wholly inside.
      const met = uint(0).toVar(), surface = uint(BINS).toVar();
      Loop({start: uint(0), end: uint(BINS), type: 'uint', condition: '<'}, ({i}: {i: any}) => {
        met.addAssign(atomicLoad(faced.element(i)));
        atomicStore(faced.element(i), uint(0));
        If(surface.equal(uint(BINS)).and(met.greaterThanEqual(uint(FACED_OPACITY))), () => { surface.assign(i); });
      });
      const wanted = min(this.farCode, max(this.nearCode, surface.add(uint(1)).shiftLeft(uint(DEPTH_BITS_PER_BIN)).add(uint(QUARTER_FURTHER)))).toVar();
      // Depth codes are logarithmic, so an eighth of the difference each frame
      // eases the split over a fraction of a second without stepping.
      const before = ranges.element(uint(10)).toVar();
      const code = select(before.equal(uint(0)), wanted, uint(int(before).add(int(wanted).sub(int(before)).div(int(8))))).toVar();
      ranges.element(uint(10)).assign(select(code.equal(before), wanted, code));
      ranges.element(uint(11)).assign(surface);
      // Radix sorts by distance from the head, farthest first, on keys that
      // rise as distance falls. The split is a depth along the eye's axis;
      // taken as a distance it falls on the same surface where the head is
      // facing. Find the first splat of the order within it. (Eye depth is
      // not monotonic along this order, so it cannot be searched.)
      const within = GpuSortKeys.compute(uintBitsToFloat(code.shiftLeft(uint(8)).add(uint(DEPTH_LOW))) as any, this.sortBits as any).toVar();
      const count = sorter.count.toVar(), from = uint(0).toVar(), to = count.toVar();
      Loop(24, () => {
        If(from.lessThan(to), () => {
          const middle = from.add(to).shiftRight(uint(1)).toVar();
          const key = GpuSortKeys.unpack(sorter.keys.load('key', sorter.values.element(middle)));
          If(key.lessThan(within), () => { from.assign(middle.add(uint(1))); }).Else(() => { to.assign(middle); });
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
    this.look?.dispose();
    this.ranges.dispose();
    this.faced.dispose();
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
