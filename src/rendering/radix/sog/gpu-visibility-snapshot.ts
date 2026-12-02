import {Matrix4, Vector3, type Camera} from 'three';

export interface GpuLeafEvidence {
  frontScore: number;
  centerScore: number;
  frontTiles: number;
  validTiles: number;
  reliableTiles: number;
  testedTiles: number;
  occluded: boolean;
}

interface CapturedEye {
  world: Matrix4;
  view: Matrix4;
  lens: Matrix4;
}

interface Footprint {
  left: number;
  right: number;
  bottom: number;
  top: number;
  near: number;
  far: number;
}

interface FrontWitness {
  eye: number;
  depth: number;
  ray: Vector3;
  weight: number;
  point: Vector3;
  margin: Vector3;
}

export function captureVisibilityEyes(eyes: readonly Camera[]): CapturedEye[] | undefined {
  if (eyes.length < 1 || eyes.length > 2) return;
  const views = [];
  for (const eye of eyes) {
    const lens = eye.projectionMatrix;
    if (lens.elements[11] !== -1 || lens.elements[15] !== 0) return;
    const world = eye.matrixWorld.clone();
    if (!world.elements.every(Number.isFinite) || !lens.elements.every(Number.isFinite)) return;
    views.push({world, view: world.clone().invert(), lens: lens.clone()});
  }
  return views;
}

function withinPose(live: Camera, captured: CapturedEye, maxTravel: number, minCos: number) {
  const a = live.matrixWorld.elements;
  const b = captured.world.elements;
  if (live.projectionMatrix.elements.some((v, i) => !(Math.abs(v - captured.lens.elements[i]) <= 1e-7))) return false;
  if (!(Math.hypot(a[12] - b[12], a[13] - b[13], a[14] - b[14]) <= maxTravel)) return false;
  let trace = 0;
  for (let i = 0; i < 12; i += 4) {
    const scaleA = Math.hypot(a[i], a[i+1], a[i+2]);
    const scaleB = Math.hypot(b[i], b[i+1], b[i+2]);
    if (!(scaleA > 0 && scaleB > 0 && Math.abs(scaleA / scaleB - 1) <= 1e-6)) return false;
    trace += (a[i]*b[i] + a[i+1]*b[i+1] + a[i+2]*b[i+2]) / (scaleA * scaleB);
  }
  return (trace - 1) / 2 >= minCos - 1e-12;
}

const bits = new DataView(new ArrayBuffer(4));
function unpackDepth(code: number) {
  if (code === 0) return 0;
  bits.setUint32(0, (113 << 23) + ((code - 1) << 12));
  return bits.getFloat32(0);
}

export class GpuVisibilitySnapshot {
  private readonly eyes: readonly CapturedEye[];
  readonly scope: object;
  readonly sampledAt: number;
  readonly width: number;
  readonly height: number;
  private readonly front: Float32Array;
  private readonly reliable: Float32Array;
  private readonly weights: Float32Array;
  private readonly centerWeights: Float32Array;
  private readonly asset = new Matrix4();
  private readonly assetInverse = new Matrix4();
  private readonly toEyes: Matrix4[];
  private readonly toClips: Matrix4[];
  private readonly fromEyes: Matrix4[];
  private readonly witnesses: FrontWitness[];
  private readonly footprint: Footprint = {left: 0, right: 0, bottom: 0, top: 0, near: 0, far: 0};
  private assetSet = false;
  private assetInvertible = false;

  constructor(
    eyes: readonly CapturedEye[],
    scope: object,
    sampledAt: number,
    width: number,
    height: number,
    packed: Uint32Array,
  ) {
    this.eyes = eyes;
    this.scope = scope;
    this.sampledAt = sampledAt;
    this.width = width;
    this.height = height;
    const cellCount = width * height;
    this.front = new Float32Array(packed.length);
    this.reliable = new Float32Array(packed.length);
    this.weights = new Float32Array(cellCount);
    this.centerWeights = new Float32Array(cellCount);
    this.toEyes = eyes.map(() => new Matrix4());
    this.toClips = eyes.map(() => new Matrix4());
    this.fromEyes = eyes.map(() => new Matrix4());
    for (let i = 0; i < packed.length; i++) {
      this.front[i] = unpackDepth(packed[i] & 65535);
      this.reliable[i] = unpackDepth(packed[i] >>> 16);
    }
    for (let i = 0; i < cellCount; i++) {
      const x = 2 * (i % width + .5) / width - 1;
      const y = 2 * (Math.floor(i / width) + .5) / height - 1;
      const distance2 = x*x + y*y;
      this.weights[i] = 1 / (1 + 3 * distance2);
      this.centerWeights[i] = Math.max(0, 1 - distance2 / (.24 * .24));
    }
    this.witnesses = this.makeWitnesses();
  }

  get eyeCount() { return this.eyes.length; }

  matches(eyes: readonly Camera[], scope: object, maxTravel: number, maxAngleDegrees: number) {
    if (scope !== this.scope || eyes.length !== this.eyes.length) return false;
    const minCos = Math.cos(maxAngleDegrees * Math.PI / 180);
    return this.eyes.every((eye, i) => withinPose(eyes[i], eye, maxTravel, minCos));
  }

  evidence(bounds: ArrayLike<number>, offset: number, assetWorld: Matrix4, out: Partial<GpuLeafEvidence> = {}): GpuLeafEvidence {
    const evidence = out as GpuLeafEvidence;
    evidence.frontScore = evidence.centerScore = evidence.frontTiles = evidence.validTiles = evidence.reliableTiles = evidence.testedTiles = 0;
    evidence.occluded = false;
    this.setAsset(assetWorld);

    let fullyOccluded = true, missingFootprint = false;
    let weightedFront = 0;
    let centerSupport = 0, centerConfidence = 0;
    const width = this.width, height = this.height;
    const cellCount = width * height;
    for (let eye = 0; eye < this.eyes.length; eye++) {
      if (!this.project(bounds, offset, eye)) { fullyOccluded = false; missingFootprint = true; continue; }
      if (fullyOccluded && !this.shadowed(eye)) fullyOccluded = false;
      const {left, right, bottom, top, near, far} = this.footprint;
      const margin = Math.max(.015, .025 * near);
      for (let y = bottom; y <= top; y++) {
        for (let x = left; x <= right; x++) {
          const cell = y * width + x, index = eye * cellCount + cell;
          evidence.testedTiles++;
          if (this.reliable[index] > 0) evidence.reliableTiles++;
          const front = this.front[index];
          if (!(front > 0)) continue;
          evidence.validTiles++;
          if (front < near - margin || front > far + margin) continue;
          evidence.frontTiles++;
          weightedFront += this.weights[cell];
          const weight = this.centerWeights[cell];
          if (weight > 0) {
            // A thin surface or a shell earns more than a block whose long
            // depth interval coincidentally contains the observed surface.
            const extent = Math.max(0, (far - near) / front - .08);
            centerSupport += weight;
            centerConfidence += weight / (1 + 4 * extent);
          }
        }
      }
    }
    evidence.frontScore = weightedFront / (evidence.testedTiles || 1);
    evidence.centerScore = centerConfidence / (centerSupport + 4);
    if (missingFootprint) evidence.centerScore = Math.max(evidence.centerScore, this.centerSupport(bounds, offset, assetWorld));
    evidence.occluded = fullyOccluded && evidence.testedTiles > 0;
    return evidence;
  }

  classifyLeaf(bounds: ArrayLike<number>, offset: number, assetWorld: Matrix4) {
    const evidence = this.evidence(bounds, offset, assetWorld);
    return evidence.occluded ? 'occluded' : evidence.frontTiles > 0 || evidence.centerScore > 0 ? 'visible' : 'unknown';
  }

  // A measured front point can lie inside a box that crosses the eye plane,
  // where projecting its corners would not provide a valid footprint.
  centerSupport(bounds: ArrayLike<number>, offset: number, assetWorld: Matrix4) {
    this.setAsset(assetWorld);
    if (!this.assetInvertible) return 0;
    const x0 = bounds[offset], y0 = bounds[offset+1], z0 = bounds[offset+2];
    const x1 = bounds[offset+3], y1 = bounds[offset+4], z1 = bounds[offset+5];
    const dx = (x1 - x0) * .5, dy = (y1 - y0) * .5, dz = (z1 - z0) * .5;
    const x = x0 + dx, y = y0 + dy, z = z0 + dz;
    let weight = 0, confidence = 0;
    for (const {eye, depth, point, margin, weight: sampleWeight} of this.witnesses) {
      const ox = Math.max(0, x0 - point.x, point.x - x1);
      const oy = Math.max(0, y0 - point.y, point.y - y1);
      const oz = Math.max(0, z0 - point.z, point.z - z1);
      if (!(ox <= margin.x && oy <= margin.y && oz <= margin.z)) continue;
      const view = this.toEyes[eye].elements;
      const middle = -(view[2]*x + view[6]*y + view[10]*z + view[14]);
      const radius = Math.abs(view[2])*dx + Math.abs(view[6])*dy + Math.abs(view[10])*dz;
      const near = Math.max(0, middle-radius), far = middle+radius;
      const depthSlack = Math.max(.015, .04 * depth);
      if (!(far > 0 && depth >= near - depthSlack && depth <= far + depthSlack)) continue;
      const span = Math.max(0, (far-near) / depth - .08);
      const outside = Math.max(ox / margin.x, oy / margin.y, oz / margin.z);
      weight += sampleWeight;
      confidence += sampleWeight * (1 - .5*outside) / (1 + 2*span);
    }
    return confidence / (weight + 4);
  }

  isOccluded(bounds: ArrayLike<number>, offset: number, assetWorld: Matrix4) {
    this.setAsset(assetWorld);
    for (let eye = 0; eye < this.eyes.length; eye++) {
      if (!this.project(bounds, offset, eye) || !this.shadowed(eye)) return false;
    }
    return this.eyes.length > 0;
  }

  crossesEyePlane(bounds: ArrayLike<number>, offset: number, assetWorld: Matrix4) {
    this.setAsset(assetWorld);
    const x0=bounds[offset], y0=bounds[offset+1], z0=bounds[offset+2];
    const x1=bounds[offset+3], y1=bounds[offset+4], z1=bounds[offset+5];
    for(const transform of this.toEyes){
      const m=transform.elements;
      const middle=-(m[2]*(x0+x1)+m[6]*(y0+y1)+m[10]*(z0+z1))*.5-m[14];
      const radius=(Math.abs(m[2])*(x1-x0)+Math.abs(m[6])*(y1-y0)+Math.abs(m[10])*(z1-z0))*.5;
      if(middle-radius<=0 && middle+radius>=0)return true;
    }
    return false;
  }

  private setAsset(assetWorld: Matrix4) {
    if (this.assetSet && this.asset.equals(assetWorld)) return;
    this.asset.copy(assetWorld);
    this.assetSet = true;
    const det = assetWorld.determinant();
    this.assetInvertible = Number.isFinite(det) && det !== 0;
    this.assetInverse.copy(assetWorld).invert();
    for (let i = 0; i < this.eyes.length; i++) {
      this.toEyes[i].multiplyMatrices(this.eyes[i].view, assetWorld);
      this.toClips[i].multiplyMatrices(this.eyes[i].lens, this.toEyes[i]);
      this.fromEyes[i].multiplyMatrices(this.assetInverse, this.eyes[i].world);
    }
    for (const {eye, depth, ray, point, margin} of this.witnesses) {
      const transform = this.fromEyes[eye];
      const lens = this.eyes[eye].lens.elements, m = transform.elements;
      const padX = depth / (this.width * Math.abs(lens[0]));
      const padY = depth / (this.height * Math.abs(lens[5]));
      const slack = Math.max(.015, .04 * depth);
      point.copy(ray).multiplyScalar(depth).applyMatrix4(transform);
      for (let i = 0; i < 3; i++) {
        const stride = Math.abs(m[i]*ray.x + m[i+4]*ray.y - m[i+8]);
        margin.setComponent(i, Math.max(1e-10, Math.abs(m[i])*padX + Math.abs(m[i+4])*padY + stride*slack));
      }
    }
  }

  private makeWitnesses() {
    const witnesses: FrontWitness[] = [];
    const cells = this.width * this.height;
    this.eyes.forEach(({lens}, eye) => {
      const inverseLens = lens.clone().invert();
      const seen = new Set<number>();
      for (let gy = -2; gy <= 2; gy++) {
        for (let gx = -2; gx <= 2; gx++) {
          const x = Math.floor((.5 + gx*.04) * this.width), y = Math.floor((.5 + gy*.04) * this.height);
          const cell = y * this.width + x;
          const depth = this.front[eye * cells + cell];
          const weight = this.centerWeights[cell];
          if (!(depth > 0 && weight > 0) || seen.has(cell)) continue;
          const ray = new Vector3(2*(x+.5)/this.width - 1, 2*(y+.5)/this.height - 1, .5).applyMatrix4(inverseLens);
          if (!(ray.z < 0)) continue;
          ray.multiplyScalar(-1 / ray.z);
          seen.add(cell);
          witnesses.push({eye, depth, ray, weight, point: new Vector3(), margin: new Vector3()});
        }
      }
    });
    return witnesses;
  }

  private project(bounds: ArrayLike<number>, offset: number, eye: number) {
    const clip = this.toClips[eye].elements, view = this.toEyes[eye].elements;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    let near = Infinity, far = -Infinity;
    for (let corner = 0; corner < 8; corner++) {
      const x = bounds[offset + (corner & 1 ? 3 : 0)];
      const y = bounds[offset + (corner & 2 ? 4 : 1)];
      const z = bounds[offset + (corner & 4 ? 5 : 2)];
      const w = clip[3]*x + clip[7]*y + clip[11]*z + clip[15];
      const depth = -(view[2]*x + view[6]*y + view[10]*z + view[14]);
      if (!(w > 1e-5 && depth > 1e-5)) return false;
      const nx = (clip[0]*x + clip[4]*y + clip[8]*z + clip[12]) / w;
      const ny = (clip[1]*x + clip[5]*y + clip[9]*z + clip[13]) / w;
      x0 = Math.min(x0, nx); x1 = Math.max(x1, nx);
      y0 = Math.min(y0, ny); y1 = Math.max(y1, ny);
      near = Math.min(near, depth); far = Math.max(far, depth);
    }
    if (x1 < -1 || x0 >= 1 || y1 < -1 || y0 >= 1) return false;
    const area = this.footprint;
    area.left = Math.max(0, Math.floor((x0 + 1) * .5 * this.width));
    area.right = Math.min(this.width - 1, Math.floor((x1 + 1) * .5 * this.width));
    area.bottom = Math.max(0, Math.floor((y0 + 1) * .5 * this.height));
    area.top = Math.min(this.height - 1, Math.floor((y1 + 1) * .5 * this.height));
    area.near = near;
    area.far = far;
    return area.left <= area.right && area.bottom <= area.top;
  }

  private shadowed(eye: number) {
    // Include a full cell on each side. A footprint touching a view edge
    // cannot count as reliable coverage in this eye.
    const {left, right, bottom, top, near} = this.footprint;
    const width = this.width;
    if (left < 1 || right >= width-1 || bottom < 1 || top >= this.height-1) return false;
    const behind = near - Math.max(.025, .06 * near);
    const base = eye * width * this.height;
    for (let y = bottom-1; y <= top+1; y++) {
      for (let x = left-1; x <= right+1; x++) {
        const depth = this.reliable[base + y * width + x];
        if (!(depth > 0 && behind > depth)) return false;
      }
    }
    return true;
  }
}
