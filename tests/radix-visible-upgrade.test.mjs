import assert from 'node:assert/strict';
import test from 'node:test';
import {finishVisibleSurfaces} from '../src/rendering/radix/sog/visible-upgrade.ts';

function exchange(rows, starting, budget, {support, priority = [], allowed, previous, protectedDonors, rangeMin = 0}) {
  const ranges = rows.map(row => row.map((entry, band) => Array.isArray(entry) ? entry : [rangeMin + band, entry]));
  const span = ranges[0].length;
  const chains = {
    rangeMin, span,
    level: Int8Array.from(ranges.flatMap(row => row.map(([level]) => level))),
    count: Float64Array.from(ranges.flatMap(row => row.map(([, count]) => count))),
    finest: ranges.reduce((total, row) => total + row[0][1], 0),
    coarsest: ranges.reduce((total, row) => total + row[span-1][1], 0),
  };
  const countSelection = levels => levels.reduce((total, level, leaf) =>
    total + (level < 0 ? 0 : ranges[leaf].find(([candidate]) => candidate === level)[1]), 0);
  const out = Int8Array.from(starting);
  const count = finishVisibleSurfaces(chains, Float32Array.from(support), Float32Array.from(rows, (_, leaf) => priority[leaf] ?? 1),
    out, previous && Int8Array.from(previous), allowed && Uint8Array.from(allowed), budget, countSelection(out),
    protectedDonors && Uint8Array.from(protectedDonors));
  assert.equal(count, countSelection(out), 'the returned cost matches every actual representation');
  assert.ok(count <= budget);
  return {levels: [...out], count};
}

test('visible upgrades use spare budget and the least adequate payment from eligible donors', () => {
  const rows = [[41,26,17,9], [26,24,22,20], [22,18,10,6], [26,10,4,2], [24,18,8,2]];
  const starting = [1,0,0,0,-1];
  assert.deepEqual(exchange(rows, starting, 105, {support:[.7,0,0,.04,0], priority:[1,6,4,10,8]}),
    {levels:[0,3,1,0,-1], count:105});
});

test('failed payments leave the selection intact and a later candidate can use the same donors', () => {
  const rows = [[36,20], [28,20], [25,21], [33,30]];
  const starting = [1,1,0,0];
  assert.deepEqual(exchange(rows, starting, 100, {support:[.9,.015,0,0]}), {levels:starting, count:98});
  assert.deepEqual(exchange(rows, starting, 100, {support:[.9,.24,0,0]}), {levels:[1,0,1,1], count:99});
});

test('a broad range crossing the eye plane cannot fund a visible surface upgrade', () => {
  const rows = [[39,24,9],[60,45,30],[15,15,15]];
  assert.deepEqual(exchange(rows,[1,0,2],100,{support:[.8,0,0]}),{levels:[0,1,2],count:99});
  assert.deepEqual(exchange(rows,[1,0,2],100,{support:[.8,0,0],protectedDonors:[0,1,0]}),
    {levels:[1,0,2],count:99});
});

test('a sparse allowed band can resolve to the finest range while masked and unavailable targets stay put', () => {
  const rows = [[[2,28],[2,28],[4,15],[4,15]], [0,12,9,4], [26,14,12,7], [[-1,0],[-1,0],[-1,0],[-1,0]]];
  const starting = [4,3,3,-1];
  const result = exchange(rows, starting, 100, {rangeMin:1, support:[.5,1,1,1], allowed:[1,0,1,0]});
  assert.deepEqual(result, {levels:[2,3,3,-1], count:49});
});

test('donors keep coverage when the coarsest range is masked and when coarse is the only current range', () => {
  const rows = [[39,24,9], [60,55,0], [6,6,6]];
  const starting = [1,0,2];
  const support = [.8,0,0];
  assert.deepEqual(exchange(rows, starting, 99, {support}), {levels:starting, count:90});
  assert.deepEqual(exchange(rows, starting, 100, {support}), {levels:[0,1,2], count:100});
});

test('the best valid partial payment is retained across sparse or nonmonotone donor bands', () => {
  const rows = [[39,24,19,9], [60,0,52,55], [[0,10],[2,8],[2,8],[3,8]]];
  assert.deepEqual(exchange(rows, [1,0,0], 100, {support:[.8,0,0], priority:[1,4,2]}),
    {levels:[0,2,2], count:99});
});

test('free detail, retained candidates and per-plan limits obey the same selection rules', () => {
  assert.deepEqual(exchange([[6,6,1]], [1], 6, {support:[.8]}), {levels:[0], count:6});
  assert.deepEqual(exchange([[20,10],[19,10]], [1,1], 100, {support:[.8,.7]}), {levels:[0,1], count:30});
  assert.deepEqual(
    exchange(Array.from({length:5}, () => [20,19]), [1,1,1,1,1], 105,
      {support:[.3,.3,.3,.3,.3], previous:[1,1,1,1,0]}),
    {levels:[0,0,0,1,0], count:99});
});
