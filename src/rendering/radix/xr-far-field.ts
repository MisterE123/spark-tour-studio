import * as THREE from 'three';
import {NodeMaterial, type IndirectStorageBufferAttribute, type WebGPURenderer} from 'three/webgpu';
import {cameraIndex, float, positionGeometry, texture, uniform, uniformArray, uv, vec2, vec3, vec4} from 'three/tsl';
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
//
// Farther still, the two eyes see the same picture to within about a pixel,
// and so does a head that has moved less than half the distance between them.
// That range is drawn once, for both eyes and for many frames, into a wider
// image around the head, and each frame only re-projects it for the head's
// rotation. Its splats then cost no vertex or fill time in an ordinary frame.
const QUADS = 1024;
// Farther than any splat.
const NOWHERE = 1e30;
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
// The kept image: tolerated error in far-image pixels, the turn it allows to
// either side before it is drawn again, how much nearer than its distance it
// starts, and how long the head and scene must hold still first.
const KEPT_PIXELS = 1.5, KEPT_TURN = 10 * Math.PI / 180, KEPT_OVERLAP = .95, KEPT_SETTLE_FRAMES = 12;
// Frames between redraws while the head travels or the scene loads, and the
// longest a picture of a changing scene stays up.
const KEPT_GAP_FRAMES = 6, KEPT_STALE_FRAMES = 45;
const HEAD = new THREE.Vector3(), OTHER = new THREE.Vector3(), EYE = new THREE.Vector3(), SCALE = new THREE.Vector3(), HEAD_SCALE = new THREE.Vector3();
const ROTATION = new THREE.Matrix4(), INVERSE = new THREE.Matrix4(), WORLD = new THREE.Matrix4(), UNPROJECT = new THREE.Matrix3();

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
  /** Indirect draw arguments: the far image's instances, the main pass's, then the kept image's. Then the split depth code in use and the surface bin found. */
  private readonly ranges: WgpuBuffer<'uint32'>;
  /** Opacity met along the forward axis, by depth. */
  private readonly faced: WgpuBuffer<'uint32'>;
  private readonly nearCode = TSL.uniform(0, 'uint');
  private readonly farCode = TSL.uniform(0, 'uint');
  private readonly axis = TSL.uniform(new THREE.Vector2());
  private look?: WgpuCompute;
  /** Laid beneath the far image: the range drawn once for both eyes and reused while the head stays put. */
  readonly kept: THREE.Mesh;
  private readonly keptMaterial = new NodeMaterial();
  private readonly keptHalves = [new THREE.PerspectiveCamera(), new THREE.PerspectiveCamera()];
  private readonly keptCamera = new THREE.ArrayCamera(this.keptHalves);
  private keptTarget?: THREE.RenderTarget;
  private keptDivide?: WgpuCompute;
  // Each eye's clip position to a direction in the kept image's frame, the
  // tangent of half that image's field, and each eye's sideways offset.
  private readonly toKept = uniformArray([new THREE.Matrix3(), new THREE.Matrix3()], 'mat3');
  private readonly keptField = uniform(new THREE.Vector2(1, 1));
  private readonly keptEye = uniformArray([new THREE.Vector3(), new THREE.Vector3()], 'vec3');
  private readonly keptDepth = uniform(1);
  /** Kept image detail relative to one eye of the headset layer. It is drawn rarely, so it can afford the eye's own resolution. */
  keptScale = 1;
  /** Distance from the head beyond which the kept image stands in for fresh drawing, and from which it was itself drawn. */
  private readonly keptFrom = TSL.uniform(NOWHERE);
  private readonly keptDrawFrom = TSL.uniform(NOWHERE);
  private readonly sortBits = TSL.uniform(24, 'uint');
  private keptView?: {position: THREE.Vector3; rotation: THREE.Matrix4; field: THREE.Vector2; distance: number; drawnAt: number};
  private frame = 0;
  private changedAt = 0;
  private lastCollection?: object;
  private lastCount = 0;
  private split?: WgpuCompute;
  private splitFor?: {sorter: object; words: object};
  private keptFor?: {sorter: object; words: object};
  private readonly scene = new THREE.Scene();
  private readonly targetEyes = [new THREE.PerspectiveCamera(), new THREE.PerspectiveCamera()];
  private readonly camera = new THREE.ArrayCamera(this.targetEyes);
  private readonly material = new NodeMaterial();
  private target?: THREE.RenderTarget;

  constructor(private readonly renderer: WebGPURenderer) {
    for (const item of [this.camera, ...this.targetEyes, ...this.farEyes, this.keptCamera, ...this.keptHalves]) { item.matrixAutoUpdate = false; item.matrixWorldAutoUpdate = false; }
    for (const eye of this.farEyes) eye.viewport = new THREE.Vector4();
    this.ranges = new WgpuBuffer({renderer, format: 'uint32', count: 18, indirect: true, label: 'xr_farFieldDrawArgs'});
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
    const kept = this.keptMaterial;
    kept.name = 'xr-far-field-kept';
    kept.transparent = true;
    kept.blending = THREE.CustomBlending;
    kept.blendSrc = kept.blendSrcAlpha = THREE.OneFactor;
    kept.blendDst = kept.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    kept.depthTest = kept.depthWrite = false;
    kept.fog = false;
    kept.vertexNode = vec4(positionGeometry.xy, 0, 1);
    this.kept = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), kept);
    this.kept.name = 'xr-far-field-kept';
    this.kept.frustumCulled = false;
    this.kept.renderOrder = -3;
    this.kept.visible = false;
  }

  get size() { return this.target ? [this.target.width, this.target.height] : undefined; }

  /** Which of the frame's draws Three is asking the splat renderer for. */
  passOf(camera: THREE.Camera): 'kept' | 'far' | 'main' { return camera === this.keptCamera ? 'kept' : camera === this.camera ? 'far' : 'main'; }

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
  drawRange(pass: 'kept' | 'far' | 'main') { return {attribute: this.ranges.attribute as unknown as IndirectStorageBufferAttribute, offset: pass === 'far' ? 0 : pass === 'main' ? 20 : 40}; }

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
      const before = ranges.element(uint(15)).toVar();
      const code = select(before.equal(uint(0)), wanted, uint(int(before).add(int(wanted).sub(int(before)).div(int(8))))).toVar();
      ranges.element(uint(15)).assign(select(code.equal(before), wanted, code));
      ranges.element(uint(16)).assign(surface);
      const count = sorter.count.toVar();
      // Each instance draws QUADS splats, so a division lands on the nearest instance.
      const instances = count.add(uint(QUADS - 1)).div(uint(QUADS)).toVar();
      const instanceAt = (distance: unknown) => min(instances, this.firstWithin(sorter, count, distance).add(uint(QUADS / 2)).div(uint(QUADS)));
      // The split is a depth along the eye's axis; taken as a distance it
      // falls on the same surface where the head is facing. The kept image
      // already holds what lies beyond its own distance.
      const split = uintBitsToFloat(code.shiftLeft(uint(8)).add(uint(DEPTH_LOW)));
      const kept = instanceAt(this.keptFrom).toVar(), far = max(kept, instanceAt(split)).toVar();
      const set = (at: number, value: unknown) => ranges.element(uint(at)).assign(value);
      set(0, uint(QUADS * 6)); set(1, far.sub(kept)); set(2, uint(0)); set(3, uint(0)); set(4, kept);
      set(5, uint(QUADS * 6)); set(6, instances.sub(far)); set(7, uint(0)); set(8, uint(0)); set(9, far);
      set(17, kept);
    }});
  }

  // Radix sorts by distance from the head, farthest first, on keys that rise
  // as distance falls. The first splat of that order within `distance`.
  private firstWithin(sorter: Sorter, count: any, distance: unknown) {
    const {uint, Loop, If} = TSL;
    const within = GpuSortKeys.compute(distance as any, this.sortBits as any).toVar();
    const from = uint(0).toVar(), to = uint(count).toVar();
    Loop(24, () => {
      If(from.lessThan(to), () => {
        const middle = from.add(to).shiftRight(uint(1)).toVar();
        const key = GpuSortKeys.unpack(sorter.keys.load('key', sorter.values.element(middle)));
        If(key.lessThan(within), () => { from.assign(middle.add(uint(1))); }).Else(() => { to.assign(middle); });
      });
    });
    return from;
  }

  // The kept image's own division: everything beyond its distance, from the
  // order Radix sorted for the kept image's camera.
  private divideKept(sorter: Sorter) {
    const {uint, min} = TSL, ranges = this.ranges;
    return new WgpuCompute({label: 'xr_farFieldKeptArgs', workgroupSize: [1], body: () => {
      const count = sorter.count.toVar(), instances = count.add(uint(QUADS - 1)).div(uint(QUADS)).toVar();
      const kept = min(instances, this.firstWithin(sorter, count, this.keptDrawFrom).add(uint(QUADS / 2)).div(uint(QUADS)));
      const set = (at: number, value: unknown) => ranges.element(uint(at)).assign(value);
      set(10, uint(QUADS * 6)); set(11, kept); set(12, uint(0)); set(13, uint(0)); set(14, uint(0));
    }});
  }

  /**
   * Decide whether this frame draws the kept image anew for the head's
   * present position (the caller then prepares Radix for `keptEyes` and calls
   * `drawKept`) or reuses the one in hand. Call after `follow`.
   */
  planKept(stereo: THREE.ArrayCamera, collection: {count: number}): 'draw' | 'reuse' {
    this.frame += 1;
    const [left, right] = stereo.cameras;
    const scale = HEAD.setFromMatrixColumn(left.matrixWorld, 0).length() || 1;
    HEAD.setFromMatrixPosition(left.matrixWorld).add(OTHER.setFromMatrixPosition(right.matrixWorld)).multiplyScalar(.5);
    const apart = OTHER.distanceTo(EYE.setFromMatrixPosition(left.matrixWorld)) / scale;
    // One kept-image pixel, as an angle at the centre of the eye.
    const pixel = 2 / (Math.abs(left.projectionMatrix.elements[0]) * left.viewport!.z * this.keptScale);
    // Beyond this depth one picture serves both eyes: against a sphere at
    // twice the depth, their views differ by less than KEPT_PIXELS.
    const distance = apart / (2 * KEPT_PIXELS * pixel);
    if (collection !== this.lastCollection || collection.count !== this.lastCount) { this.lastCollection = collection; this.lastCount = collection.count; this.changedAt = this.frame; }
    const view = this.keptView;
    // The same error allows the head as much travel as the eyes are apart,
    // and the picture shows the scene as it was when drawn.
    const placed = view && HEAD.distanceTo(view.position) / scale <= apart && Math.abs(distance / view.distance - 1) < .15 && this.keptCovers(stereo, view);
    const current = view && (this.changedAt <= view.drawnAt || this.frame - this.changedAt < KEPT_SETTLE_FRAMES && this.frame - view.drawnAt < KEPT_STALE_FRAMES);
    // While the head travels or the scene loads, the picture in hand stays
    // up and is redrawn only every few frames.
    const draw = !view || !(placed && current) && this.frame - view.drawnAt >= KEPT_GAP_FRAMES;
    if (draw) this.aimKept(stereo, HEAD, distance);
    const now = this.keptView!;
    // Draw fresh everything nearer than the kept image's distance; the kept
    // image itself starts a little nearer, so a small change of viewpoint
    // overlaps instead of leaving a gap.
    this.keptFrom.value = now.distance;
    this.keptDrawFrom.value = now.distance * KEPT_OVERLAP;
    INVERSE.copy(now.rotation).invert();
    stereo.cameras.forEach((eye, i) => {
      // Eye clip position -> eye direction -> kept image direction.
      const e = eye.projectionMatrix.elements;
      ROTATION.extractRotation(eye.matrixWorld).premultiply(INVERSE);
      (this.toKept.array[i] as THREE.Matrix3).setFromMatrix4(ROTATION).multiply(UNPROJECT.set(1 / e[0], 0, e[8] / e[0], 0, 1 / e[5], e[9] / e[5], 0, 0, -1));
      // Where this eye now stands in the kept image's frame. The picture is
      // read as a sphere at the reference depth around where it was drawn,
      // which accounts for the eyes' separation and the head's travel alike.
      (this.keptEye.array[i] as THREE.Vector3).setFromMatrixPosition(eye.matrixWorld).sub(now.position).divideScalar(scale).applyMatrix4(INVERSE);
    });
    this.keptField.value.copy(now.field);
    this.keptDepth.value = 2 * now.distance;
    return draw ? 'draw' : 'reuse';
  }

  /** The cameras Radix projects for when the kept image is drawn: its left and right halves. */
  get keptEyes() { return this.keptCamera; }

  // Whether every corner of both eyes' views still falls inside the kept image.
  private keptCovers(stereo: THREE.ArrayCamera, view: NonNullable<XRFarField['keptView']>) {
    INVERSE.copy(view.rotation).invert();
    for (const eye of stereo.cameras) {
      const e = eye.projectionMatrix.elements;
      ROTATION.extractRotation(eye.matrixWorld).premultiply(INVERSE);
      for (const x of [-1, 1]) for (const y of [-1, 1]) {
        EYE.set((x + e[8]) / e[0], (y + e[9]) / e[5], -1).applyMatrix4(ROTATION);
        if (!(EYE.z < 0) || Math.abs(EYE.x / EYE.z) > view.field.x || Math.abs(EYE.y / EYE.z) > view.field.y) return false;
      }
    }
    return true;
  }

  // Centre the kept image on the head's present view, wide enough for both
  // eyes and a turn of KEPT_TURN to either side.
  private aimKept(stereo: THREE.ArrayCamera, head: THREE.Vector3, distance: number) {
    const [left] = stereo.cameras, field = new THREE.Vector2();
    for (const eye of stereo.cameras) {
      const e = eye.projectionMatrix.elements;
      field.x = Math.max(field.x, Math.abs((-1 + e[8]) / e[0]), Math.abs((1 + e[8]) / e[0]));
      field.y = Math.max(field.y, Math.abs((-1 + e[9]) / e[5]), Math.abs((1 + e[9]) / e[5]));
    }
    field.set(Math.tan(Math.min(1.45, Math.atan(field.x) + KEPT_TURN)), Math.tan(Math.min(1.45, Math.atan(field.y) + KEPT_TURN)));
    const rotation = new THREE.Matrix4().extractRotation(left.matrixWorld);
    this.keptView = {position: head.clone(), rotation, field, distance, drawnAt: this.frame};
    const perTangent = Math.abs(left.projectionMatrix.elements[0]) * left.viewport!.z * this.keptScale / 2;
    const w = Math.max(1, Math.round(field.x * perTangent)), h = Math.max(1, Math.round(2 * field.y * perTangent));
    if (this.keptTarget?.width !== w * 2 || this.keptTarget.height !== h) {
      this.keptTarget?.dispose();
      this.keptTarget = new THREE.RenderTarget(w * 2, h, {format: THREE.RGBAFormat, type: THREE.UnsignedByteType,
        colorSpace: THREE.NoColorSpace, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false});
      // Follow this eye's ray from where the eye stands to the reference
      // sphere, and look up the direction of that point from the centre.
      const ray = (this.toKept.element(cameraIndex) as any).mul(vec3(uv().mul(2).sub(1), 1)).normalize();
      const from = this.keptEye.element(cameraIndex) as any, along = from.dot(ray);
      const reach = along.negate().add(along.mul(along).sub(from.dot(from)).add(this.keptDepth.mul(this.keptDepth)).sqrt());
      const direction = from.add(ray.mul(reach));
      const tangent = direction.xy.div(direction.z.negate());
      const u = tangent.x.div(this.keptField.x.mul(2)).add(.5);
      const v = tangent.y.div(this.keptField.y.mul(2)).add(.5);
      this.keptMaterial.fragmentNode = texture(this.keptTarget.texture, vec2(u, v.oneMinus()));
      this.keptMaterial.needsUpdate = true;
      this.keptHalves[0].viewport = new THREE.Vector4(0, 0, w, h);
      this.keptHalves[1].viewport = new THREE.Vector4(w, 0, w, h);
    }
    // Two cameras share the head's position and facing, each seeing one half
    // of the field, so Radix's two-eye path draws one continuous image and
    // each splat falls in one half.
    const e = left.projectionMatrix.elements;
    WORLD.copy(rotation).setPosition(head).scale(SCALE.setScalar(HEAD_SCALE.setFromMatrixColumn(left.matrixWorld, 0).length() || 1));
    this.keptHalves.forEach((half, i) => {
      half.matrixWorld.copy(WORLD);
      half.matrixWorldInverse.copy(WORLD).invert();
      half.projectionMatrix.set(2 / field.x, 0, i === 0 ? -1 : 1, 0, 0, 1 / field.y, 0, 0, 0, 0, e[10], e[14], 0, 0, -1, 0);
      half.projectionMatrixInverse.copy(half.projectionMatrix).invert();
      half.coordinateSystem = this.renderer.coordinateSystem;
    });
    this.keptCamera.matrixWorld.copy(WORLD);
    this.keptCamera.matrixWorldInverse.copy(WORLD).invert();
    this.keptCamera.projectionMatrix.copy(this.keptHalves[0].projectionMatrix);
    this.keptCamera.projectionMatrixInverse.copy(this.keptHalves[0].projectionMatrixInverse);
    this.keptCamera.coordinateSystem = this.renderer.coordinateSystem;
  }

  /** Draw the kept image from the projection Radix has just prepared for `keptEyes`. Returns false if this Radix build cannot be divided. */
  drawKept(node: SplatRenderer) {
    const radix = node as unknown as {sorter?: Sorter; drawState?: {projected?: object}; projected?: {eyes: number}};
    const sorter = radix.sorter, words = radix.drawState?.projected;
    if (!sorter?.values || !sorter.count || !sorter.keys?.load || !words || radix.projected?.eyes !== 2 || !this.keptTarget) { this.keptView = undefined; this.keptFrom.value = NOWHERE; return false; }
    this.sortBits.value = node.settingsOf(node.view).sortBits;
    if (this.keptFor?.sorter !== sorter || this.keptFor.words !== words) {
      this.keptDivide?.dispose();
      this.keptDivide = this.divideKept(sorter);
      this.keptFor = {sorter, words};
    }
    this.keptDivide!.dispatch(this.renderer, [1]);
    this.draw(node, this.keptTarget, this.keptCamera);
    this.kept.visible = true;
    return true;
  }

  /** Draw the far image from the projection Radix prepared for this frame. Call after `follow` and `partition`, before the main render. */
  render(node: SplatRenderer) {
    this.draw(node, this.target!, this.camera);
    this.quad.visible = true;
  }

  private draw(node: SplatRenderer, target: THREE.RenderTarget, camera: THREE.Camera) {
    // Three walks `children` to collect draws. The renderer keeps its own
    // parent, and with it the transform it is drawn with in the main pass.
    this.scene.children[0] = node;
    const renderer = this.renderer, previous = renderer.getRenderTarget(), alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(target);
    renderer.setClearAlpha(0);
    try { renderer.render(this.scene, camera); }
    finally {
      renderer.setClearAlpha(alpha);
      renderer.setRenderTarget(previous);
      this.scene.children.length = 0;
    }
  }

  /** Go without the kept image: its range is drawn fresh with the far image. */
  dropKept() { this.kept.visible = false; this.keptView = undefined; this.keptFrom.value = NOWHERE; }

  /** The next frame draws every splat at full resolution unless a far image is drawn for it. */
  release() { this.quad.visible = false; this.kept.visible = false; this.keptView = undefined; this.keptFrom.value = NOWHERE; }

  dispose() {
    this.quad.visible = false;
    this.quad.removeFromParent();
    this.kept.removeFromParent();
    this.keptTarget?.dispose();
    this.keptMaterial.dispose();
    this.kept.geometry.dispose();
    this.keptDivide?.dispose();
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
