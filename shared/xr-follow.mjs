// The room anchor rule (specs/vr-home README section 7, plan T2).
// Pure: numbers in, numbers out. No Three, no DOM, no runtime.
//
// Conventions. Positions are metres in the headset's floor space. Angles are
// degrees. Yaw 0 looks along -z and a positive yaw turns left (counter-clockwise
// seen from above), as Three's rotation.y does. A panel stands `distance`
// metres in front of the standing point, along the heading, `drop` metres
// below the eye height it keeps.

export const ANCHOR_DEFAULTS = Object.freeze({
 yawLimit: 30,
 yawDelay: 0.3,
 stepLimit: 0.35,
 heightLimit: 0.25,
 heightDelay: 0.5,
 timeConstant: 0.12,
 maxRate: 120
});

export const MAX_DT = 0.1;
const SETTLE_ANGLE = 0.5; // degrees: a turn that has come this close stops following
const SETTLE_DISTANCE = 0.01; // metres, for steps and height
const EPS = 1e-9;

export function wrapDegrees(angle) {
 if (!Number.isFinite(angle)) return 0;
 let a = angle % 360;
 if (a > 180) a -= 360;
 else if (a <= -180) a += 360;
 return a;
}

function positive(name, value, fallback) {
 const v = value === undefined ? fallback : value;
 if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) throw new RangeError(`${name} must be a positive number`);
 return v;
}

function readHead(head) {
 if (!head || ![head.x, head.y, head.z, head.yaw].every(Number.isFinite)) throw new TypeError('head must be {x, y, z, yaw} with finite numbers');
 return { x: head.x, y: head.y, z: head.z, yaw: wrapDegrees(head.yaw) };
}

export function createAnchor(options = {}) {
 const o = options || {};
 if (typeof o.distance !== 'number' || !Number.isFinite(o.distance) || o.distance < 0) throw new RangeError('distance must be a number of metres, 0 or more');
 if (typeof o.drop !== 'number' || !Number.isFinite(o.drop)) throw new RangeError('drop must be a number of metres');
 const distance = o.distance, drop = o.drop, followYaw = o.followYaw === true;
 const yawLimit = positive('yawLimit', o.yawLimit, ANCHOR_DEFAULTS.yawLimit);
 const yawDelay = positive('yawDelay', o.yawDelay, ANCHOR_DEFAULTS.yawDelay);
 const stepLimit = positive('stepLimit', o.stepLimit, ANCHOR_DEFAULTS.stepLimit);
 const heightLimit = positive('heightLimit', o.heightLimit, ANCHOR_DEFAULTS.heightLimit);
 const heightDelay = positive('heightDelay', o.heightDelay, ANCHOR_DEFAULTS.heightDelay);
 const timeConstant = positive('timeConstant', o.timeConstant, ANCHOR_DEFAULTS.timeConstant);
 const maxRate = positive('maxRate', o.maxRate, ANCHOR_DEFAULTS.maxRate);

 // standing point (sx, sz), eye height sy, heading in degrees
 let sx = 0, sy = 0, sz = 0, heading = 0;
 let yawTimer = 0, heightTimer = 0, turning = false, stepping = false, rising = false;
 let ready = false, frozen = false, last = null;

 function result() {
  const rad = heading * Math.PI / 180;
  return { x: sx - Math.sin(rad) * distance, y: sy - drop, z: sz - Math.cos(rad) * distance, yaw: wrapDegrees(heading) };
 }

 const anchor = {
  reset(head) {
   const h = readHead(head);
   sx = h.x; sy = h.y; sz = h.z; heading = h.yaw;
   yawTimer = 0; heightTimer = 0; turning = false; stepping = false; rising = false;
   ready = true;
   last = result();
   return { ...last };
  },
  update(head, dt) {
   const h = readHead(head);
   if (!ready) return anchor.reset(h);
   if (frozen) return { ...last };
   let t = Number.isFinite(dt) ? dt : 0;
   if (t < 0) t = 0;
   if (t > MAX_DT) t = MAX_DT;
   const k = 1 - Math.exp(-t / timeConstant);

   if (followYaw) {
    const off = Math.abs(wrapDegrees(h.yaw - heading));
    if (turning) {
     if (off < SETTLE_ANGLE) turning = false;
    } else if (off > yawLimit) {
     yawTimer += t;
     if (yawTimer >= yawDelay - EPS) { turning = true; yawTimer = 0; }
    } else yawTimer = 0;
    if (turning) {
     const delta = wrapDegrees(h.yaw - heading);
     const cap = maxRate * t;
     let step = delta * k;
     if (step > cap) step = cap; else if (step < -cap) step = -cap;
     heading = wrapDegrees(heading + step);
    }
   }

   const dx = h.x - sx, dz = h.z - sz, dist = Math.hypot(dx, dz);
   if (stepping) { if (dist < SETTLE_DISTANCE) stepping = false; }
   else if (dist > stepLimit) stepping = true;
   if (stepping) { sx += dx * k; sz += dz * k; }

   const dy = h.y - sy;
   if (rising) { if (Math.abs(dy) < SETTLE_DISTANCE) rising = false; }
   else if (Math.abs(dy) > heightLimit) {
    heightTimer += t;
    if (heightTimer >= heightDelay - EPS) { rising = true; heightTimer = 0; }
   } else heightTimer = 0;
   if (rising) sy += dy * k;

   last = result();
   return { ...last };
  }
 };
 Object.defineProperty(anchor, 'frozen', { get: () => frozen, set: (v) => { frozen = !!v; }, enumerable: true });
 return anchor;
}