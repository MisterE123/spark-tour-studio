import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { AdaptiveXRRefreshController } from '../shared/adaptive-xr-refresh.mjs';

function headset(frameRate = 90, rates = [72, 80, 90, 120]) {
  return {
    frameRate,
    supportedFrameRates: new Float32Array(rates),
    requests: [],
    async updateTargetFrameRate(rate) {
      this.requests.push(rate);
      this.frameRate = rate;
    },
  };
}

function observe(refresh) {
  let time = 0;
  let index = 0;
  return (intervals, duration, overrides = {}) => {
    const end = time + duration;
    while (time < end) {
      const frameMs = intervals[index++ % intervals.length];
      time += frameMs;
      refresh.sample({ time, frameMs, eligible: true, atFloor: true, context: 1, ...overrides });
    }
  };
}

const droppedAt90 = [1000 / 90, 1000 / 90, 1000 / 90, 1000 / 90, 2000 / 90];

test('sustained misses at the minimum detail choose the highest reachable headset rate', async () => {
  const session = headset(120, [72, 120, 80, 90]);
  const refresh = new AdaptiveXRRefreshController();
  const frames = observe(refresh);
  refresh.configure(session, true);
  frames([1000 / 98], 2200);
  await setImmediate();
  assert.deepEqual(session.requests, [90]);
  assert.equal(refresh.reduced, true);

  frames(droppedAt90, 2200);
  await setImmediate();
  assert.deepEqual(session.requests, [90, 72]);
  assert.equal(refresh.reduced, true);

  refresh.configure(session, false);
  await setImmediate();
  assert.deepEqual(session.requests, [90, 72, 120]);
  assert.equal(refresh.reduced, false);
});

test('loading, fades, spare detail and brief overload cannot trigger a rate change', async () => {
  const session = headset();
  const refresh = new AdaptiveXRRefreshController();
  const frames = observe(refresh);
  refresh.configure(session, false);
  frames(droppedAt90, 2200);
  refresh.configure(session, true);
  frames(droppedAt90, 2200, { atFloor: false });
  frames(droppedAt90, 1100);
  frames(droppedAt90, 2500, { eligible: false });
  frames(droppedAt90, 1100);
  refresh.interrupt();
  frames(droppedAt90, 1100);
  frames([1000 / 90], 2200);
  assert.deepEqual(session.requests, []);

  frames(droppedAt90, 2200);
  await setImmediate();
  assert.deepEqual(session.requests, [72]);
});

test('no supported rate is selected at 30 FPS or without a restorable original rate', () => {
  for (const [session, frameMs] of [
    [headset(90, [60, 72, 90]), 1000 / 30],
    [headset(90, [60, 72, 90]), 1000 / 61],
    [headset(90, [72, 80, 120]), 1000 / 76],
    [{ ...headset(), supportedFrameRates: null }, 1000 / 76],
    [{ ...headset(), updateTargetFrameRate: undefined }, 1000 / 76],
  ]) {
    const refresh = new AdaptiveXRRefreshController();
    refresh.configure(session, true);
    observe(refresh)([frameMs], 3200);
    refresh.configure(session, false);
    assert.deepEqual(session.requests, []);
    assert.equal(refresh.reduced, false);
  }
});

test('the first usable frame of a new scene restores the original rate', async () => {
  const session = headset();
  const refresh = new AdaptiveXRRefreshController();
  const frames = observe(refresh);
  refresh.configure(session, true);
  frames(droppedAt90, 2200);
  await setImmediate();

  frames(droppedAt90, 2500, { context: 2, eligible: false });
  assert.deepEqual(session.requests, [72]);
  frames([1000 / 72], 1, { context: 2, atFloor: false });
  await setImmediate();
  assert.deepEqual(session.requests, [72, 90]);
  assert.equal(refresh.reduced, false);
});

test('opt-out safely follows an outstanding change and restores before tuning again', async () => {
  const session = headset();
  const first = Promise.withResolvers();
  const second = Promise.withResolvers();
  session.updateTargetFrameRate = rate => {
    session.requests.push(rate);
    return rate === 72 ? first.promise : second.promise;
  };
  const refresh = new AdaptiveXRRefreshController();
  const frames = observe(refresh);
  refresh.configure(session, true);
  frames(droppedAt90, 3200);
  assert.deepEqual(session.requests, [72]);
  refresh.configure(session, false);
  assert.equal(refresh.reduced, false);
  assert.deepEqual(session.requests, [72]);

  // The browser can resolve while applying a frame-rate change asynchronously.
  first.resolve();
  await setImmediate();
  assert.deepEqual(session.requests, [72, 90]);
  assert.equal(refresh.reduced, false);
  session.frameRate = 72;
  assert.equal(refresh.reduced, true);
  session.frameRate = 90;
  second.resolve();
  await setImmediate();
  assert.equal(refresh.reduced, false);
});

test('a stale request or an external refresh change cannot restore on behalf of a new owner', async () => {
  const oldSession = headset();
  const nextSession = headset();
  const pending = Promise.withResolvers();
  oldSession.updateTargetFrameRate = rate => {
    oldSession.requests.push(rate);
    return pending.promise;
  };
  const refresh = new AdaptiveXRRefreshController();
  const frames = observe(refresh);
  refresh.configure(oldSession, true);
  frames(droppedAt90, 2200);
  refresh.configure(nextSession, true);
  oldSession.frameRate = 72;
  pending.resolve();
  await setImmediate();
  assert.deepEqual(oldSession.requests, [72]);
  assert.deepEqual(nextSession.requests, []);
  assert.equal(refresh.reduced, false);

  frames(droppedAt90, 2200);
  await setImmediate();
  assert.equal(refresh.reduced, true);
  nextSession.frameRate = 80;
  refresh.configure(nextSession, false);
  await setImmediate();
  assert.deepEqual(nextSession.requests, [72]);
  assert.equal(refresh.reduced, false);
});

test('a session does not repeat a rejected change or restoration', async () => {
  const refusesLower = headset();
  const refusesOriginal = headset();
  for (const [session, refuse] of [[refusesLower, 72], [refusesOriginal, 90]]) {
    const update = session.updateTargetFrameRate;
    session.updateTargetFrameRate = function (rate) {
      if (rate !== refuse) return update.call(this, rate);
      this.requests.push(rate);
      throw new Error('Rate unavailable');
    };
    const refresh = new AdaptiveXRRefreshController();
    const frames = observe(refresh);
    refresh.configure(session, true);
    frames(droppedAt90, 2200);
    await setImmediate();
    frames(droppedAt90, 3200);
    refresh.configure(session, false);
    await setImmediate();
    refresh.configure(session, true);
    frames(droppedAt90, 3200, { context: 2 });
    refresh.configure(session, false);
    assert.deepEqual(session.requests, refuse === 72 ? [72] : [72, 90]);
  }
});
