import {Matrix4, Vector3} from 'three';
import type {Camera} from 'three';

export const XR_GUARD_ANGLE = 12;
const rotationPadding = Math.sin(XR_GUARD_ANGLE * Math.PI / 180);
const rotationPaddingSq = rotationPadding * rotationPadding;

function outsidePlane(n: Vector3, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, travel: number, padding: number) {
  const maximum = n.x * (n.x >= 0 ? x1 : x0) + n.y * (n.y >= 0 ? y1 : y0) + n.z * (n.z >= 0 ? z1 : z0);
  if (maximum >= -travel) return false;
  if (maximum < -padding) return true;
  // A long box may have its farthest corner nowhere near this plane. Check
  // each corner with its own angular margin. Signed distance plus a multiple
  // of distance to the eye is convex, so its maximum is attained at a corner.
  for (let corner = 0; corner < 8; corner++) {
    const x = corner & 1 ? x1 : x0, y = corner & 2 ? y1 : y0, z = corner & 4 ? z1 : z0;
    const signed = x * n.x + y * n.y + z * n.z + travel; // negative by the support test above
    if (signed * signed <= rotationPaddingSq * (x*x + y*y + z*z)) return false;
  }
  return true;
}

// Inward side planes, in the same coordinates as the SOG leaf bounds.
// Only the sides matter here. Geometry near the eyes and distant geometry
// in view must retain coarse coverage regardless of the clip distances.
export class StereoCoverage {
  private readonly eyes = [new Vector3(), new Vector3()];
  private readonly planes = Array.from({length: 8}, () => new Vector3());
  private readonly selectedEyes = this.eyes.map(eye => eye.clone());
  private readonly selectedPlanes = this.planes.map(plane => plane.clone());
  private readonly clip = new Matrix4();
  private readonly inverseAsset = new Matrix4();
  private eyeCount = 0;
  private selectedEyeCount = 0;

  get active() { return this.eyeCount === 2; }
  get mono() { return this.eyeCount === 1; }

  update(cameras: readonly Camera[] | undefined, assetWorld: Matrix4) {
    this.eyeCount = 0;
    if (!cameras || (cameras.length !== 1 && cameras.length !== 2)) return;
    const count = cameras.length;
    this.inverseAsset.copy(assetWorld).invert();
    for (let i = 0; i < count; i++) {
      const camera = cameras[i];
      const projection = camera.projectionMatrix.elements;
      if (projection[11] !== -1 || projection[15] !== 0) return;
      this.eyes[i].setFromMatrixPosition(camera.matrixWorld).applyMatrix4(this.inverseAsset);
      this.clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(assetWorld);
      const m = this.clip.elements;
      for (let side = 0; side < 4; side++) {
        const row = side >> 1, sign = side % 2 === 0 ? 1 : -1;
        const normal = this.planes[4 * i + side].set(m[3] + sign * m[row],
          m[7] + sign * m[row + 4], m[11] + sign * m[row + 8]);
        const length = normal.length();
        if (!(length > 0 && Number.isFinite(length))) return;
        normal.divideScalar(length);
      }
    }
    this.eyeCount = count;
  }

  remember() {
    this.selectedEyeCount = this.eyeCount;
    for (let i = 0; i < this.eyeCount; i++) {
      this.selectedEyes[i].copy(this.eyes[i]);
      for (let side = 0; side < 4; side++) this.selectedPlanes[4*i+side].copy(this.planes[4*i+side]);
    }
  }

  changed(degrees: number, travel: number) {
    if (this.eyeCount !== this.selectedEyeCount) return true;
    const cos = Math.cos(degrees * Math.PI / 180);
    for (let i = 0; i < this.eyeCount; i++) {
      if (this.eyes[i].distanceToSquared(this.selectedEyes[i]) > travel * travel) return true;
      for (let side = 0; side < 4; side++) {
        const p = 4*i+side;
        if (this.planes[p].dot(this.selectedPlanes[p]) < cos - 1e-10) return true;
      }
    }
    return false;
  }

  // The mono viewport can prioritize nearby ranges but never culls them.
  // Use the current side planes without the stereo head-motion guard.
  visibleInMono(bounds: Float32Array, b: number) {
    if (!this.mono) return false;
    return this.visibleInEye(bounds,b,0);
  }

  visibleInAnyEye(bounds: Float32Array, b: number) {
    return this.eyeCount > 0 && (this.visibleInEye(bounds,b,0) || (this.active && this.visibleInEye(bounds,b,1)));
  }

  private visibleInEye(bounds: Float32Array,b:number,index:number) {
    const eye = this.eyes[index];
    for (let side = 0; side < 4; side++) {
      const n = this.planes[index*4+side];
      const x = bounds[b+(n.x >= 0 ? 3 : 0)] - eye.x;
      const y = bounds[b+(n.y >= 0 ? 4 : 1)] - eye.y;
      const z = bounds[b+(n.z >= 0 ? 5 : 2)] - eye.z;
      if (n.x*x + n.y*y + n.z*z < 0) return false;
    }
    return true;
  }

  outside(bounds: Float32Array, b: number, travel: number) {
    if (!this.active) return false;
    return this.outsideGuard(bounds, b, travel);
  }

  /** For footprint-expanded source blocks. A single real viewport is sufficient on desktop. */
  outsideGuard(bounds: Float32Array, b: number, travel: number) {
    if (!this.eyeCount) return false;
    for (let eye = 0; eye < this.eyeCount; eye++) {
      const origin = this.eyes[eye];
      const x0 = bounds[b] - origin.x, x1 = bounds[b+3] - origin.x;
      const y0 = bounds[b+1] - origin.y, y1 = bounds[b+4] - origin.y;
      const z0 = bounds[b+2] - origin.z, z1 = bounds[b+5] - origin.z;
      const farthest = Math.sqrt(Math.max(x0*x0, x1*x1) + Math.max(y0*y0, y1*y1) + Math.max(z0*z0, z1*z1));
      const padding = travel + farthest * rotationPadding;
      let excluded = false;
      for (let side = 0; side < 4; side++) {
        const n = this.planes[4*eye+side];
        if (outsidePlane(n, x0, y0, z0, x1, y1, z1, travel, padding)) { excluded = true; break; }
      }
      if (!excluded) return false;
    }
    return true;
  }
}
