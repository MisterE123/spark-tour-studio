import {Matrix4, Vector3, type Camera} from 'three';
import type {StereoCoverage} from './stereo-coverage';

// Sample the head/camera direction and its immediate surroundings in world
// space. Bounds intersections are a priority hint, never an occlusion test.
const spread = Math.tan(9 * Math.PI / 180);
const directions = [[0,0],[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1],[-1,1],[1,1]];

function hitDepth(bounds: Float32Array, b: number, eye: Vector3, ray: Vector3, span: { exit: number }) {
  let enter = 0, exit = Infinity;
  for (let axis = 0; axis < 3; axis++) {
    const origin = eye.getComponent(axis), direction = ray.getComponent(axis);
    const lo = bounds[b + axis] - origin, hi = bounds[b + axis + 3] - origin;
    if (Math.abs(direction) < 1e-10) {
      if (lo > 0 || hi < 0) return Infinity;
    } else {
      const a = lo / direction, z = hi / direction;
      enter = Math.max(enter, Math.min(a,z)); exit = Math.min(exit, Math.max(a,z));
      if (exit < enter) return Infinity;
    }
  }
  span.exit = exit;
  return exit > 0 ? enter || exit : Infinity;
}

export class StationaryFocus {
  private readonly transform = new Matrix4();
  private readonly rays = directions.map(() => new Vector3());
  private readonly front = new Float64Array(directions.length);
  private readonly frontExit = new Float64Array(directions.length);
  private readonly span = {exit: 0};
  private bounds!: Float32Array;
  private readonly eye = new Vector3();
  private hits = new Float32Array(0);

  update(bounds: Float32Array, shown: Int8Array, eye: Vector3, camera: Camera, toObject: Matrix4, coverage: StereoCoverage) {
    this.transform.multiplyMatrices(toObject, camera.matrixWorld);
    this.bounds = bounds; this.eye.copy(eye);
    this.front.fill(Infinity);
    this.frontExit.fill(0);
    const count = shown.length * this.rays.length;
    if (this.hits.length !== count) this.hits = new Float32Array(count);
    this.hits.fill(Infinity);
    for (let j = 0; j < directions.length; j++) {
      const [x,y] = directions[j];
      this.rays[j].set(x * spread, y * spread, -1).transformDirection(this.transform);
    }
    for (let leaf = 0; leaf < shown.length; leaf++) {
      if (shown[leaf] < 0 || !coverage.visibleInAnyEye(bounds, leaf * 6)) continue;
      for (let j = 0; j < this.rays.length; j++) {
        const depth = hitDepth(bounds, leaf * 6, eye, this.rays[j], this.span);
        this.hits[leaf * this.rays.length + j] = depth;
        if (depth < this.front[j]) {
          this.front[j] = depth;
          this.frontExit[j] = this.span.exit;
        }
      }
    }
  }

  // First finish the surface at the center, then its neighbors. Once these
  // are exhausted the pager can still refine other visible surfaces.
  distance(leaf:number) {
    const offset=leaf*this.rays.length;
    let depth=Infinity;
    for(let j=0;j<this.rays.length;j++) depth=Math.min(depth,this.hits[offset+j]);
    return depth;
  }

  protectedFromDonation(leaf:number) {
    if(Number.isFinite(this.distance(leaf))) return true;
    const b=leaf*6, a=this.bounds;
    const x=(a[b]+a[b+3])*.5-this.eye.x, y=(a[b+1]+a[b+4])*.5-this.eye.y, z=(a[b+2]+a[b+5])*.5-this.eye.z;
    const radius=.5*Math.hypot(a[b+3]-a[b],a[b+4]-a[b+1],a[b+5]-a[b+2]);
    const ray=this.rays[0], axial=x*ray.x+y*ray.y+z*ray.z;
    const radial=Math.sqrt(Math.max(0,x*x+y*y+z*z-axial*axial));
    // A conservative 20-degree cone protects whole bounds, including regions
    // between the nine sample rays and those straddling the viewer.
    return axial+radius>=0 && radial*.93969262-axial*.34202014<=radius;
  }
  band(leaf: number) {
    const offset = leaf * this.rays.length;
    for (let j = 0; j < this.rays.length; j++) {
      const depth = this.hits[offset+j];
      if (Number.isFinite(depth) && depth <= this.front[j] * 1.25 + 1e-5) return j === 0 ? 0 : 1;
    }
    // Splats across one visible surface can live in overlapping leaf boxes.
    // An entry within the front box is still a plausible part of the surface.
    for (let j = 0; j < this.rays.length; j++) {
      const depth = this.hits[offset+j];
      if (depth <= Math.min(this.frontExit[j], 3 * this.front[j]) && Number.isFinite(depth)) return 2;
    }
    return 3;
  }
}
