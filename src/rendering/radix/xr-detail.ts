import {Matrix4, Quaternion, Vector3, type ArrayCamera, type Object3D} from 'three';
import type {StationaryDetail} from './desktop-detail';

// The anchor controls optional geometry admissions only. It is never a render camera.
const DWELL_MS = 550;
const STEP_MS = 500;
const COS_HALF_ANGLE = Math.cos(5 * Math.PI / 360);

export class XrDetail {
 private session?: XRSession;
 private asset?: Object3D;
 private readonly model = new Matrix4();
 private readonly rig = new Matrix4();
 private readonly anchor = new Vector3();
 private readonly position = new Vector3();
 private readonly rotation = new Quaternion();
 private readonly anchorRotation = new Quaternion();
 private readonly basis = new Matrix4();
 private last = -Infinity;
 private next = Infinity;
 private interval = 0;
 private generation = 0;
 private pending = false;
 private probe = false;
 private timely = false;
 private pressured = false;
 private lastLate = -Infinity;
 private slowSince = Infinity;
 private nextExchange = Infinity;
 private period = 1000 / 72;

 interrupt() {
  this.session = undefined;
  this.probe = false;
  this.timely = false;
 }

 update(session: XRSession, time: number, view: ArrayCamera, rig: Object3D, asset: Object3D, maxBudget: number): StationaryDetail | undefined {
  this.probe = false;
  const elapsed = time - this.last;
  this.last = time;
  const rate = session.frameRate;
  this.period = rate && rate > 0 ? 1000 / rate : 1000 / 72;
  this.position.setFromMatrixPosition(view.matrixWorld);
  this.rotation.setFromRotationMatrix(this.basis.extractRotation(view.matrixWorld));
  const headTravel = .03 * rig.matrixWorld.getMaxScaleOnAxis();
  if (this.session !== session || this.asset !== asset || !this.rig.equals(rig.matrixWorld)
    || !this.model.equals(asset.matrixWorld) || Math.abs(this.rotation.dot(this.anchorRotation)) < COS_HALF_ANGLE
    || this.position.distanceToSquared(this.anchor) > headTravel * headTravel
    || elapsed <= 0 || elapsed > Math.max(120, 3 * this.period)) {
   this.session = session;
   this.asset = asset;
   this.rig.copy(rig.matrixWorld);
   this.model.copy(asset.matrixWorld);
   this.anchor.copy(this.position);
   this.anchorRotation.copy(this.rotation);
   this.lastLate = -Infinity; this.slowSince = Infinity; this.nextExchange = Infinity;
   this.interval = this.period;
   this.next = time + DWELL_MS;
   this.timely = false;
   this.pressured = false;
   this.generation++;
   return;
  }
  this.interval += .15 * (elapsed - this.interval);
  if (elapsed > 3*this.period || this.interval > this.period*1.35) this.lastLate=time;
  if (time-this.lastLate < DWELL_MS) {
   if (!Number.isFinite(this.slowSince)) {
    this.slowSince=time;
    this.nextExchange=time+1000;
   }
   this.timely = false;
   this.next = time + DWELL_MS;
   const advance=time>=this.nextExchange;
   if(advance)this.nextExchange=time+1000;
   return {maxBudget,maxExtra:0,stepSplats:0,advance,exchangeOnly:true};
  }
  this.slowSince=Infinity;
  let advance = false;
  if (time >= this.next && !this.pending) {
   // Probe after the stereo draw. A successful previous probe permits one admission.
   advance = this.timely;
   this.probe = true;
   this.timely = false;
   this.next = time + (advance || this.pressured ? STEP_MS : this.period);
  }
  return this.pressured ? undefined : {maxBudget, maxExtra:65_536, advance, stepSplats:4096};
 }

 afterRender(queue: GPUQueue) {
  if (!this.probe || this.pending) return;
  this.probe = false;
  this.pending = true;
  const started = performance.now(), limit = this.period, generation = this.generation;
  const settled = (success:boolean) => {
   this.pending = false;
   if (this.session && generation === this.generation) {
    this.timely = success && performance.now() - started <= limit;
    this.pressured = !this.timely;
   }
  };
  void queue.onSubmittedWorkDone().then(() => settled(true), () => settled(false));
 }
}
