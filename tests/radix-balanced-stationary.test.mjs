import assert from 'node:assert/strict';
import test from 'node:test';
import {planStationaryExchange} from '../src/rendering/radix/sog/stationary-exchange.ts';

function fixture(rows, shownLevels, bands, availability, protectedLeaves = [], distances = []) {
  const levels = rows[0].length, count = Uint32Array.from(rows.flat());
  const tree = {
    levels, leaves: rows.length, count,
    file: Int32Array.from(count, (splats, index) => splats > 0 ? index : -1)
  };
  const shown = Int8Array.from(shownLevels);
  const focus = {
    band: leaf => bands[leaf],
    protectedFromDonation: leaf => bands[leaf] <= 1 || protectedLeaves.includes(leaf),
    distance: leaf => distances[leaf] ?? leaf
  };
  const available = (leaf, level) => availability[leaf][level];
  const plan = (min = 0, max = levels - 1) => planStationaryExchange(tree, shown, focus, {min,max}, available);
  const splats = selection => selection.reduce((total, level, leaf) => total + (level < 0 ? 0 : rows[leaf][level]), 0);
  return {shown, focus, plan, splats, available};
}

test('pressure trades peripheral detail for the central level without increasing selected splats', () => {
  const {shown,focus,plan,splats,available} = fixture(
    [[14000,5000,2500],[6000,5000,1000],[10000,7000,2000],[15000,10000,1000]],
    [1,1,1,1], [0,3,3,2],
    [['loadable','resident'],[undefined,'resident','resident'],[undefined,'resident','resident'],[undefined,'resident','resident']],
    [3]
  );
  const exchange = plan();
  assert.ok(exchange);
  assert.deepEqual(exchange.target,{leaf:0,from:1,to:0});
  assert.deepEqual(exchange.donors.map(({leaf}) => leaf).sort(),[1,2]);
  const next = shown.slice();
  for (const {leaf,from,to} of exchange.donors) {
    assert.equal(shown[leaf],from);
    assert.ok(to > from);
    assert.ok(!focus.protectedFromDonation(leaf));
    assert.equal(available(leaf,to),'resident');
    next[leaf] = to;
  }
  next[exchange.target.leaf] = exchange.target.to;
  assert.ok(splats(next) <= splats(shown));
  assert.deepEqual([...shown],[1,1,1,1],'planning does not mutate the visible selection');
});

test('pressure waits when protected coverage and unavailable replacements leave too little to trade', () => {
  const {plan} = fixture(
    [[7000,3000,1000],[8000,7000,1000],[8000,7000,1000],[8000,7000,1000],[8000,7000,1000]],
    [1,1,1,1,1], [0,1,2,3,3],
    [['resident','resident'],[undefined,'resident','resident'],[undefined,'resident','resident'],[undefined,'resident','loadable'],[undefined,'resident']],
    [2]
  );
  assert.equal(plan(),undefined);
});

test('pressure only chooses upgrades and replacements within the asset level range', () => {
  const {plan} = fixture(
    [[10000,6000,4000,2000],[8000,6000,3500,1000]], [2,1], [1,3],
    [['resident','resident','resident'],[undefined,'resident','resident','resident']]
  );
  assert.deepEqual(plan(1,2),{
    target:{leaf:0,from:2,to:1},
    donors:[{leaf:1,from:1,to:2}]
  });
  assert.equal(plan(2,3),undefined,'the central leaf has no finer allowed level');
});

test('pressure ranks displayed targets by focus band before distance', () => {
  const {plan} = fixture(
    [[7000,4000,2000],[7000,4000,2000],[7000,4000,2000],[7000,4000,2000],[8000,7000,3000]],
    [-1,1,1,1,1], [0,1,0,0,3],
    [['resident'],['resident','resident'],['resident','resident'],['resident','resident'],[undefined,'resident','resident']],
    [], [0,1,5,3,10]
  );
  const exchange = plan();
  assert.ok(exchange);
  assert.deepEqual(exchange.target,{leaf:3,from:1,to:0});
});

test('pressure takes an affordable finer level when the finest exceeds the transfer cap', () => {
  const {plan} = fixture(
    [[22000,10000,5000],[13000,10000,2000]], [2,1], [0,3],
    [['resident','resident','resident'],[undefined,'resident','resident']]
  );
  assert.deepEqual(plan(),{
    target:{leaf:0,from:2,to:1},
    donors:[{leaf:1,from:1,to:2}]
  });
});

test('pressure skips a donor whose entire resident replacement exceeds the transfer cap', () => {
  const {plan} = fixture(
    [[12000,5000],[20000,2000]], [1,0], [0,3],
    [['resident','resident'],['resident','resident']]
  );
  assert.equal(plan(),undefined);
});

test('pressure combines smaller resident downgrades within the aggregate transfer cap', () => {
  const {plan} = fixture(
    [[19000,5000],[12000,2000],[9500,2000],[9500,2000]], [1,0,0,0], [0,3,3,3],
    Array.from({length:4}, () => ['resident','resident'])
  );
  const exchange = plan();
  assert.ok(exchange);
  assert.deepEqual(exchange.target,{leaf:0,from:1,to:0});
  assert.deepEqual(exchange.donors.map(({leaf}) => leaf).sort(),[2,3]);
});
