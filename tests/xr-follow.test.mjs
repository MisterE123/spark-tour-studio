import test from 'node:test';
import assert from 'node:assert/strict';
import { createAnchor, wrapDegrees, ANCHOR_DEFAULTS } from '../shared/xr-follow.mjs';

const DT = 1 / 60;
const home = () => ({ x: 0, y: 1.65, z: 0, yaw: 0 });
const make = (extra = {}) => createAnchor({ distance: 1.5, drop: 0.26, followYaw: true, ...extra });
// Runs `seconds` of frames with head(t) and returns the last result and the largest yaw rate seen.
function run(a, head, seconds, dt = DT, fromT = 0) {
 let r = null, maxRate = 0, prev = null;
 const n = Math.round(seconds / dt);
 for (let i = 1; i <= n; i++) {
  r = a.update(head(fromT + i * dt), dt);
  if (prev) maxRate = Math.max(maxRate, Math.abs(wrapDegrees(r.yaw - prev.yaw)) / dt);
  prev = r;
 }
 return { r, maxRate };
}
const at = (yaw, over = {}) => () => ({ ...home(), yaw, ...over });
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b}`);

test('wrapDegrees keeps angles in (-180, 180]', () => {
 assert.equal(wrapDegrees(190), -170);
 assert.equal(wrapDegrees(-190), 170);
 assert.equal(wrapDegrees(540), 180);
 assert.equal(wrapDegrees(-180), 180);
 assert.equal(wrapDegrees(NaN), 0);
});

test('defaults match the design and bad options are refused', () => {
 assert.deepEqual({ ...ANCHOR_DEFAULTS }, { yawLimit: 30, yawDelay: 0.3, stepLimit: 0.35, heightLimit: 0.25, heightDelay: 0.5, timeConstant: 0.12, maxRate: 120 });
 assert.throws(() => createAnchor({}), RangeError);
 assert.throws(() => createAnchor({ distance: 1.5 }), RangeError);
 assert.throws(() => createAnchor({ distance: 1.5, drop: 0.2, timeConstant: 0 }), RangeError);
 assert.throws(() => make().reset({ x: 0, y: NaN, z: 0, yaw: 0 }), TypeError);
});

test('reset puts the panel in front of the head: distance ahead, drop below the eyes', () => {
 const a = make();
 const r = a.reset({ x: 1, y: 1.65, z: 2, yaw: 0 });
 near(r.x, 1, 1e-9); near(r.z, 2 - 1.5, 1e-9); near(r.y, 1.65 - 0.26, 1e-9); assert.equal(r.yaw, 0);
 const l = make().reset({ x: 0, y: 1.65, z: 0, yaw: 90 }); // turned left: looks along -x
 near(l.x, -1.5, 1e-9); near(l.z, 0, 1e-9); assert.equal(l.yaw, 90);
 assert.equal(make().reset({ x: 0, y: 1, z: 0, yaw: 270 }).yaw, -90);
});

test('update before any reset starts from the head', () => {
 const a = make();
 const r = a.update({ x: 3, y: 1.5, z: 3, yaw: 40 }, DT);
 assert.deepEqual(r, make().reset({ x: 3, y: 1.5, z: 3, yaw: 40 }));
});

test('10 s of small head motion (±10°, ±0.1 m) moves nothing', () => {
 for (const followYaw of [true, false]) {
  const a = make({ followYaw });
  const start = a.reset(home());
  const head = (t) => ({ x: 0.1 * Math.sin(t * 2.1), y: 1.65 + 0.1 * Math.sin(t * 1.3 + 1), z: 0.1 * Math.cos(t * 1.7), yaw: 10 * Math.sin(t * 2.9) });
  let seen = 0;
  for (let i = 1; i <= 600; i++) { assert.deepEqual(a.update(head(i * DT), DT), start); seen++; }
  assert.equal(seen, 600);
 }
});

test('a 45° turn held 0.2 s then returned moves nothing', () => {
 const a = make();
 const start = a.reset(home());
 const { r } = run(a, at(45), 0.2);
 assert.deepEqual(r, start);
 assert.deepEqual(run(a, at(0), 1, DT, 0.2).r, start);
 // and again, to be sure the timer was cleared and not merely paused
 assert.deepEqual(run(a, at(45), 0.25, DT, 1.2).r, start);
});

test('a 45° turn held does nothing before 0.3 s, moves after, and is within 2° 0.6 s later', () => {
 const a = make();
 a.reset(home());
 assert.equal(run(a, at(45), 0.28).r.yaw, 0);
 const after = run(a, at(45), 0.07, DT, 0.28).r; // 0.35 s in
 assert.ok(after.yaw > 0, `moved: ${after.yaw}`);
 const settled = run(a, at(45), 0.6, DT, 0.35).r;
 near(settled.yaw, 45, 2);
});

test('the panel faces the head after a turn: its centre is in front of the new heading', () => {
 const a = make();
 a.reset(home());
 const r = run(a, at(90), 2).r;
 near(r.yaw, 90, 0.6); near(r.x, -1.5, 0.02); near(r.z, 0, 0.02);
});

test('a 170° turn never exceeds 120°/s and never overshoots', () => {
 for (const dt of [1 / 30, 1 / 60, 1 / 90, 1 / 120]) {
  const a = make();
  a.reset(home());
  let maxRate = 0, peak = 0, prev = 0;
  for (let i = 1; i <= Math.round(5 / dt); i++) {
   const r = a.update({ ...home(), yaw: 170 }, dt);
   maxRate = Math.max(maxRate, Math.abs(r.yaw - prev) / dt); prev = r.yaw; peak = Math.max(peak, r.yaw);
  }
  assert.ok(maxRate <= 120 + 1e-6, `rate ${maxRate} at dt ${dt}`);
  assert.ok(peak <= 170 + 1e-9, `overshoot ${peak}`);
  near(prev, 170, 0.6);
 }
});

test('a turn across ±180° takes the short way', () => {
 const a = make();
 a.reset({ ...home(), yaw: 150 });
 let prev = 150, moved = 0;
 for (let i = 1; i <= 240; i++) {
  const r = a.update({ ...home(), yaw: -150 }, DT);
  const d = wrapDegrees(r.yaw - prev);
  assert.ok(d >= -1e-9, 'never backwards through 0');
  moved += d; prev = r.yaw;
 }
 near(moved, 60, 0.6); // 60° the short way, not 300°
 near(wrapDegrees(prev - -150), 0, 0.6);
});

test('followYaw false never turns but still follows a 0.5 m step and a 0.3 m height change held 0.5 s', () => {
 const a = make({ followYaw: false });
 a.reset(home());
 assert.equal(run(a, at(120), 3).r.yaw, 0);
 const b = make({ followYaw: false });
 b.reset(home());
 const r = run(b, () => ({ x: 0.5, y: 1.65 + 0.3, z: 0, yaw: 90 }), 1.5).r;
 assert.equal(r.yaw, 0);
 near(r.x, 0.5, 0.02); near(r.y, 1.95 - 0.26, 0.02); near(r.z, -1.5, 1e-9);
});

test('a step inside the limit does nothing; beyond it the standing point follows', () => {
 const a = make();
 const start = a.reset(home());
 assert.deepEqual(run(a, () => ({ ...home(), x: 0.34 }), 2).r, start);
 const r = run(a, () => ({ ...home(), x: 0.5 }), 1.5, DT, 2).r;
 near(r.x, 0.5, 0.02);
});

test('a height change held 0.3 s moves nothing; held 0.5 s it follows', () => {
 const a = make();
 const start = a.reset(home());
 assert.deepEqual(run(a, () => ({ ...home(), y: 1.95 }), 0.3).r, start);
 assert.deepEqual(run(a, () => home(), 1, DT, 0.3).r, start); // back before 0.5 s
 const b = make();
 b.reset(home());
 assert.equal(run(b, () => ({ ...home(), y: 1.95 }), 0.45).r.y, start.y);
 const r = run(b, () => ({ ...home(), y: 1.95 }), 1.2, DT, 0.45).r;
 near(r.y, 1.95 - 0.26, 0.02);
 // a change inside the limit is ignored however long it is held
 const c = make();
 const s = c.reset(home());
 assert.deepEqual(run(c, () => ({ ...home(), y: 1.65 + 0.24 }), 5).r, s);
});

test('reset moves everything at once and clears a pending turn', () => {
 const a = make();
 a.reset(home());
 run(a, at(45), 0.2); // delay timer is running
 const there = { x: 2, y: 1.2, z: -3, yaw: -60 };
 const r = a.reset(there);
 near(r.x, 2 + Math.sin(60 * Math.PI / 180) * 1.5, 1e-9); near(r.y, 1.2 - 0.26, 1e-9); assert.equal(r.yaw, -60);
 // 0.25 s of a 45° turn would cross 0.3 s in all if the timer had survived
 assert.deepEqual(run(a, () => ({ ...there, yaw: -15 }), 0.25, DT, 1).r, r);
 // reset also stops a turn in progress
 const b = make();
 b.reset(home());
 run(b, at(90), 0.5);
 const fixed = b.reset({ ...home(), yaw: 10 });
 assert.deepEqual(b.update({ ...home(), yaw: 10 }, DT), fixed);
});

test('frozen: update returns the last result however the head moves, and resumes after', () => {
 const a = make();
 const start = a.reset(home());
 a.frozen = true;
 assert.equal(a.frozen, true);
 assert.deepEqual(run(a, () => ({ x: 4, y: 3, z: 4, yaw: 120 }), 2).r, start);
 a.frozen = false;
 const r = run(a, at(90), 1).r;
 assert.ok(r.yaw > 80);
});

test('frozen time does not count towards a delay', () => {
 const a = make();
 const start = a.reset(home());
 run(a, at(45), 0.2);
 a.frozen = true;
 run(a, at(45), 1, DT, 0.2);
 a.frozen = false;
 assert.deepEqual(run(a, at(45), 0.05, DT, 1.2).r, start); // 0.25 s counted in all, still under 0.3
});

test('a single dt of 2 s counts as 0.1 s', () => {
 const a = make();
 const start = a.reset(home());
 assert.deepEqual(a.update({ ...home(), yaw: 90 }, 2), start); // 0.1 s of the 0.3 s delay
 const b = make();
 b.reset(home());
 const r = b.update({ ...home(), x: 1 }, 2);
 near(r.x, 1 * (1 - Math.exp(-0.1 / 0.12)), 1e-9); // eased by 0.1 s, not jumped
 assert.deepEqual(a.update({ ...home(), yaw: 90 }, NaN), start);
 assert.deepEqual(a.update({ ...home(), yaw: 90 }, -1), start);
});

test('results are copies and the head is never modified', () => {
 const a = make();
 const head = home();
 const r = a.reset(head);
 r.x = 99;
 assert.notEqual(a.update(head, DT).x, 99);
 assert.deepEqual(head, home());
});

test('options override the defaults', () => {
 const a = make({ yawLimit: 10, yawDelay: 0.1 });
 a.reset(home());
 assert.ok(run(a, at(20), 0.3).r.yaw > 0);
});