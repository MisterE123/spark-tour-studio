import test from 'node:test';
import assert from 'node:assert/strict';
import {halvingChain,planLevelReuse,sogsTargetCount} from '../scripts/sogs-reduction.mjs';

test('the halving chain follows next = n - floor(n / 2) and stops above the deepest target',()=>{
 assert.deepEqual(halvingChain(14_973_026,748_652),[7_486_513,3_743_257,1_871_629,935_815]);
 assert.deepEqual(halvingChain(9,1),[5,3,2]);
 assert.deepEqual(halvingChain(10,6),[]);
});

test('levels that end on a whole halving are taken from the walk, the rest start from the nearest earlier generation',()=>{
 const count=14_973_026,targets=[.5,.25,.1,.05].map(ratio=>sogsTargetCount(count,ratio));
 const planned=planLevelReuse(count,targets);
 assert.equal(planned.deepest,748_652);
 assert.deepEqual(planned.plan.get(7_486_513),{via:'generation',generation:1});
 assert.deepEqual(planned.plan.get(3_743_257),{via:'generation',generation:2});
 assert.deepEqual(planned.plan.get(1_497_303),{via:'ancestor',generation:3});
});

test('a first level above half the splats restarts from the source and a single level needs no plan',()=>{
 const planned=planLevelReuse(1000,[700,200]);
 assert.deepEqual(planned.plan.get(700),{via:'source'});
 assert.equal(planLevelReuse(1000,[500]),null);
 assert.equal(planLevelReuse(1000,[200,300]),null);
 assert.equal(planLevelReuse(1000,[1000,500]),null);
});