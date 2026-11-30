import assert from 'node:assert/strict';
import test from 'node:test';
import {findPreMotionReturns} from '../scripts/quest-pre-motion.mjs';

test('finds multi-frame and one-eye returns to a pre-turn view despite small color changes',()=>{
 const samples=[
  [0,10,10],[0,10,10],[0,10,10],
  [40,110,120],[40,110,120],[40,110,120],
  [80,220,230],[83,109,123],[85,108,230],[85,220,230],
  [40,111,120],[40,110,120]
 ];
 const rgb=[],rows=samples.map(([degrees,left,right],index)=>{
  const half=degrees*Math.PI/360;
  for(const value of [left,right])rgb.push(value,value,value);
  return {scene:'a',frame:index+1,timeMs:index*150,status:'sampled',
   worldPose:{position:[0,0,0],quaternion:[0,Math.sin(half),0,Math.cos(half)]}};
 });
 const result=findPreMotionReturns({rows,sampledRgb:Buffer.from(rgb).toString('base64'),columns:1,rowsPerEye:1});
 assert.deepEqual(result.map(hit=>[hit.frame,hit.eyes.map(eye=>eye?.referenceFrame??null)]),[
  [8,[6,6]],[9,[6,null]]
 ]);
});
