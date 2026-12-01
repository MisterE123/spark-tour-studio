import assert from 'node:assert/strict';
import test from 'node:test';
import {findPreMotionReturns,findRecentMotionReturns} from '../scripts/quest-pre-motion.mjs';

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

const first=[45,180,53,210,71,193],second=[95,185,125,216,95,217],third=[141,160,151,137,49,246];
const nearFirst=first.map(value=>value+1);
function recentBurst(frames) {
 const rgb=[];
 const rows=frames.map(({angle,left,right=left,...overrides},index)=>{
  const half=angle*Math.PI/360;
  for(const gray of [...left,...right])rgb.push(gray,gray,gray);
  return {scene:'a',frame:index+1,timeMs:index*100,status:'sampled',poseStatus:'sampled',
   worldPose:{position:[0,0,0],quaternion:[0,Math.sin(half),0,Math.cos(half)]},...overrides};
 });
 return {rows,sampledRgb:Buffer.from(rgb).toString('base64'),columns:3,rowsPerEye:2};
}

test('finds a recent one-eye image return while both tracked eyes move less than one degree',()=>{
 const burst=recentBurst([
  {angle:0,left:first},
  {angle:.24,left:second},
  {angle:.48,left:nearFirst,right:third},
 ]);
 const {source,candidates}=findRecentMotionReturns(burst);
 assert.equal(source,'sparse-rgb');
 assert.equal(candidates.length,1);
 const [hit]=candidates;
 assert.equal(hit.frame,3);
 assert.equal(hit.eyes[0].referenceFrame,1);
 assert.equal(hit.eyes[0].interveningFrame,2);
 assert.equal(hit.eyes[0].rms,1);
 assert.equal(hit.eyes[1],null);
});

test('checks older nearby imagery through intervening motion in each eye',()=>{
 const burst=recentBurst([
  {angle:0,left:first},
  {angle:.26,left:second},
  {angle:.52,left:second},
  {angle:.78,left:third},
  {angle:1.04,left:nearFirst},
 ]);
 const {candidates}=findRecentMotionReturns(burst);
 assert.deepEqual(candidates.map(row=>[row.frame,...row.eyes.map(eye=>eye?.referenceFrame)]),[[5,1,1]]);
});

test('excludes tracked turn backs, frame gaps, tracking loss and stationary image flicker',()=>{
 const scenarios=[
  [{angle:0,left:first},{angle:.45,left:second},{angle:.22,left:first}],
  [{angle:.25,left:first},{angle:.25,left:second},{angle:.25,left:first}],
  [{angle:0,left:first},{angle:.24,left:second},{angle:.48,left:first,frame:4}],
  [{angle:0,left:first},{angle:.24,left:second},{angle:.48,left:first,timeMs:700}],
  [{angle:0,left:first},{angle:.24,left:second,poseStatus:'no-tracked-pose'},{angle:.48,left:first}],
  [{angle:0,left:first},{angle:.24,left:second},{angle:.48,left:first,scene:'b'}],
 ];
 for(const frames of scenarios)assert.deepEqual(findRecentMotionReturns(recentBurst(frames)).candidates,[]);
});

test('excludes featureless fields and clear gradual image motion',()=>{
 const skyOne=Array(6).fill(130),skyTwo=Array(6).fill(157);
 assert.deepEqual(findRecentMotionReturns(recentBurst([
  {angle:0,left:skyOne},{angle:.24,left:skyTwo},{angle:.48,left:skyOne},
 ])).candidates,[]);
 assert.deepEqual(findRecentMotionReturns(recentBurst([
  {angle:0,left:first},{angle:.24,left:second},{angle:.48,left:third},
 ])).candidates,[]);
});

test('checks contiguous historical RMS triples separately when color samples are unavailable',()=>{
 const {rows,columns,rowsPerEye}=recentBurst([
  {angle:0,left:first},
  {angle:.24,left:second,previousDelta:[30,25],nextDelta:[25,21],neighborDelta:[1,12]},
  {angle:.48,left:nearFirst,right:third},
 ]);
 const {source,candidates}=findRecentMotionReturns({rows,columns,rowsPerEye});
 assert.equal(source,'adjacent-rms-summary');
 assert.equal(candidates.length,1);
 assert.equal(candidates[0].eyes[0].rms,1);
 assert.equal(candidates[0].eyes[1],null);
 delete rows[1].neighborDelta;
 assert.deepEqual(findRecentMotionReturns({rows,columns,rowsPerEye}).candidates,[]);
});
