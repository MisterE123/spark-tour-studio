// Plan CF9 and CF10: the recommendation card of README 5.5 and the estimate of README 5.6 and 10, table-driven.
import test from 'node:test';
import assert from 'node:assert/strict';
import {estimate, recommend} from '../src/cloudflare-recommend.ts';

const cf = {where: 'cloudflare', plan: 'paid'};
test('README 5.5: one card for each row of its table', () => {
  assert.equal(recommend({bytes: 1e9, files: 6480, largeFiles: 0}, cf).card, 'free');
  assert.equal(recommend({bytes: 1e9, files: 6480, largeFiles: 0}, cf).todo, 'nothing');
  assert.equal(recommend({bytes: 4e9, files: 6480, largeFiles: 2, largeBytes: 3e9}, cf).card, 'storage');
  assert.equal(recommend({bytes: 4e9, files: 6480, largeFiles: 2, largeBytes: 3e9}, cf).todo, 'storage');
  assert.equal(recommend({bytes: 9e9, files: 30_000}, cf).card, 'paid');
  assert.equal(recommend({bytes: 9e9, files: 30_000}, cf).todo, 'paid');
  assert.equal(recommend({bytes: 9e9, files: 120_000}, cf).card, 'too-many');
  const own = recommend({bytes: 1e9, files: 10}, {where: 'own-on-cloudflare', plan: 'paid'});
  assert.equal(own.card, 'free');
  assert.equal(own.ownAddress, true);
});

test('question 2 only over 20,000 files; "keep it free" there is not possible on Cloudflare', () => {
  assert.equal(recommend({bytes: 1, files: 20_000}, cf).askPlan, false);
  assert.equal(recommend({bytes: 1, files: 20_001}, cf).askPlan, true);
  assert.equal(recommend({bytes: 1, files: 20_001}, {where: 'cloudflare', plan: 'free'}).card, 'keep-free-impossible');
});

test('README 10: tours A and B are free, tour C needs the paid plan', () => {
  assert.equal(recommend({bytes: 0.5e9, files: 2000, largeFiles: 0}, cf).card, 'free');
  assert.equal(recommend({bytes: 3e9, files: 9000, largeFiles: 0}, cf).card, 'free');
  assert.equal(recommend({bytes: 20e9, files: 60_000, largeFiles: 2, largeBytes: 3e9}, cf).card, 'paid');
  assert.deepEqual(estimate([{name: 'a', files: 2000}, {name: 'b', files: 9000}], {count: 2}).total, 0);
  const c = estimate([{name: 'c', files: 60_000, storageBytes: 3e9}], {count: 1});
  assert.equal(c.total, 5);
  assert.deepEqual(c.needsPaid, ['c']);
  assert.equal(c.perTour.c, 0, 'storage inside the free 10 GB');
});

test('compare rows: the domain rows appear only for the answers that need them', () => {
  assert.deepEqual(recommend({bytes: 1, files: 10}, cf).compareRows, ['free', 'paid']);
  assert.deepEqual(recommend({bytes: 1, files: 10}, {where: 'own-on-cloudflare', plan: 'paid'}).compareRows, ['free', 'paid', 'own']);
  assert.deepEqual(recommend({bytes: 1, files: 10}, {where: 'elsewhere', plan: 'paid'}).compareRows, ['free', 'paid', 'own', 'elsewhere']);
});

test('estimate: storage beyond 10 GB at $0.015 a GB, the paid plan once for the account, more than 100 Workers', () => {
  const e = estimate([{name: 'x', files: 10, storageBytes: 30e9}], {count: 3});
  assert.equal(e.total, 0.3);
  assert.equal(e.perTour.x, 0.3);
  assert.equal(estimate([{name: 'x', files: 10}], {count: 101}).total, 5);
});
