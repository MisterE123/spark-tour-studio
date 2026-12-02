import test from "node:test";
import assert from "node:assert/strict";
import {sourceIndices} from "./compact.js";

test("convert global ranks to source file indices across disjoint leaf ranges", () => {
  const ranks = Uint8Array.of(11,11,1,3,0,2,4,1,11);
  const mapped = {offset:2, object:{count:6}};
  const ranges = Uint32Array.of(0,6,2,11,4,23);
  assert.deepEqual([...sourceIndices(ranks, 3, mapped, ranges, 32)], [6,7,12,24]);
  assert.deepEqual([...sourceIndices(ranks, 1, mapped, ranges, 32)], [6,24]);
  assert.deepEqual([...sourceIndices(ranks, 11, mapped, ranges, 32)], [6,7,12,23,24]);
  assert.throws(() => sourceIndices(ranks, 3, mapped, ranges, 24), /exceeds/);
  assert.throws(() => sourceIndices(ranks, 3, mapped, [1,0], 32), /Invalid/);
});

test("whole environment object and an entirely hidden object", () => {
  const mapped = {offset:0, object:{count:4}};
  assert.deepEqual([...sourceIndices(Uint8Array.of(0,1,0,2), 2, mapped, [0,0], 4)], [1,3]);
  assert.equal(sourceIndices(new Uint8Array(4), 11, mapped, [0,0], 4).length, 0);
});
