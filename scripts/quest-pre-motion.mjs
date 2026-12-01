function readSamples(burst,rows) {
 const bytes=Buffer.from(burst.sampledRgb??'','base64');
 const eyeBytes=burst.columns*burst.rowsPerEye*3;
 if(bytes.length!==rows.length*2*eyeBytes)throw Error('Incomplete stereo color samples');
 function difference(a,b,eye) {
  let sum=0;
  const left=(2*a+eye)*eyeBytes,right=(2*b+eye)*eyeBytes;
  for(let i=0;i<eyeBytes;i++)sum+=(bytes[left+i]-bytes[right+i])**2;
  return Math.sqrt(sum/eyeBytes);
 }
 function spatialContrast(row,eye) {
  const start=(2*row+eye)*eyeBytes,points=eyeBytes/3;
  let variance=0;
  for(let channel=0;channel<3;channel++){
   let sum=0,squares=0;
   for(let i=channel;i<eyeBytes;i+=3){const value=bytes[start+i];sum+=value;squares+=value*value;}
   variance+=squares/points-(sum/points)**2;
  }
  return Math.sqrt(Math.max(0,variance/3));
 }
 return {difference,spatialContrast};
}

// Work on the desktop after capture. Compare sparse RGB samples per eye.
// A match is evidence to inspect, not proof of what the wearer saw.
export function findPreMotionReturns(burst) {
 const rows=burst.rows.filter(row=>row.status==='sampled');
 const {difference}=readSamples(burst,rows);
 function near(a,b,angle,dist) {
  const p=rows[a].worldPose,q=rows[b].worldPose;
  const dot=Math.abs(p.quaternion.reduce((n,x,i)=>n+x*q.quaternion[i],0));
  return dot>=Math.cos(angle*Math.PI/360)&&Math.hypot(...p.position.map((v,i)=>v-q.position[i]))<=dist;
 }
 const matches=[];
 let anchors=[];
 for(let i=0;i<rows.length;i++){
  const row=rows[i];
  if(i===0||row.scene!==rows[i-1].scene||row.frame!==rows[i-1].frame+1){anchors=[];continue;}
  anchors=anchors.filter(a=>row.timeMs-rows[a.index].timeMs<=15000);
  const hits=[null,null];
  for(const anchor of anchors){
   if(near(i,anchor.index,8,.15))continue;
   for(let eye=0;eye<2;eye++){
    const delta=difference(i,anchor.index,eye);
    if(anchor.departed[eye]&&delta<=7&&(!hits[eye]||delta<hits[eye].rms)){
     hits[eye]={referenceFrame:rows[anchor.index].frame,rms:delta};
    }
    if(delta>=22)anchor.departed[eye]=true;
   }
  }
  if(hits.some(Boolean))matches.push({frame:row.frame,timeMs:row.timeMs,eyes:hits});
  // A reference can come from anywhere in the scene, before any movement.
  // Keep distinct stable views, with at most five references per second.
  if(i<2||row.frame!==rows[i-2].frame+2||row.scene!==rows[i-2].scene)continue;
  if(anchors.length&&row.timeMs-rows[anchors.at(-1).index].timeMs<200)continue;
  if([i-1,i-2].every(j=>near(i,j,3,.06)&&[0,1].every(eye=>difference(i,j,eye)<=7))){
   anchors.push({index:i,departed:[false,false]});
  }
 }
 return matches;
}

const MAX_FRAME_GAP_MS=250;
const RECENT_WINDOW_MS=650;
const RECENT_WINDOW_FRAMES=6;

function validPose({poseStatus,worldPose}) {
 return (poseStatus===undefined||poseStatus==='sampled')&&worldPose?.position?.length===3&&worldPose?.quaternion?.length===4&&
  worldPose.position.every(Number.isFinite)&&worldPose.quaternion.every(Number.isFinite)&&Math.hypot(...worldPose.quaternion)>0;
}

function poseSeparation(a,b) {
 const dot=Math.abs(a.quaternion.reduce((n,x,i)=>n+x*b.quaternion[i],0));
 const normalized=dot/(Math.hypot(...a.quaternion)*Math.hypot(...b.quaternion));
 const angleDeg=Math.acos(Math.min(1,normalized))*360/Math.PI;
 const distanceWorld=Math.hypot(...a.position.map((v,i)=>v-b.position[i]));
 return {angleDeg,distanceWorld,score:Math.max(angleDeg/.15,distanceWorld/.008)};
}

/** Find short A → B → A image returns while the tracked world view keeps moving.
 * The returned frame is C. Either B can be an outlier or C can be a replay.
 * Historical captures with only RMS summaries can check adjacent triples without spatial contrast.
 */
export function findRecentMotionReturns(burst,{startMs=-Infinity,endMs=Infinity}={}) {
 const rows=burst.rows.filter(row=>row.status==='sampled');
 const samples=typeof burst.sampledRgb==='string'?readSamples(burst,rows):undefined;
 const lookback=samples?RECENT_WINDOW_FRAMES:2;
 const matches=[];
 const coverage={contiguousFrames:0,trackedProgressFrames:0,distinctIntermediateFramesPerEye:[0,0]};
 let segmentStart=0;
 for(let i=0;i<rows.length;i++){
  const row=rows[i],prior=rows[i-1],elapsed=row.timeMs-prior?.timeMs;
  if(!prior||!validPose(row)||!validPose(prior)||row.scene!==prior.scene||row.frame!==prior.frame+1||!(elapsed>0&&elapsed<=MAX_FRAME_GAP_MS)){
   segmentStart=i;
   continue;
  }
  if(i-segmentStart<2||row.timeMs<startMs||row.timeMs>endMs)continue;
  coverage.contiguousFrames++;
  if(poseSeparation(prior.worldPose,row.worldPose).score<.5)continue;
  const hits=[null,null],contrastSeen=[false,false];
  let trackedProgress=false;
  for(let anchor=i-2;anchor>=Math.max(segmentStart,i-lookback);anchor--){
   const reference=rows[anchor];
   if(row.timeMs-reference.timeMs>RECENT_WINDOW_MS)break;
   const gap=poseSeparation(reference.worldPose,row.worldPose);
   const departure=poseSeparation(reference.worldPose,prior.worldPose);
   if(gap.score<1||departure.score<.5||gap.score-departure.score<.3)continue;
   trackedProgress=true;
   for(let eye=0;eye<2;eye++){
    const rms=samples?samples.difference(anchor,i,eye):prior.neighborDelta?.[eye];
    const departureRms=samples?samples.difference(anchor,i-1,eye):prior.previousDelta?.[eye];
    const previousRms=samples?samples.difference(i-1,i,eye):prior.nextDelta?.[eye];
    const contrast=Math.min(departureRms,previousRms);
    if(!Number.isFinite(rms)||!(contrast>=5))continue;
    if(samples&&Math.min(samples.spatialContrast(anchor,eye),samples.spatialContrast(i-1,eye))<12)continue;
    contrastSeen[eye]=true;
    if(rms>Math.min(4,contrast*.35)||hits[eye]&&hits[eye].rms<=rms)continue;
    hits[eye]={referenceFrame:reference.frame,interveningFrame:prior.frame,rms,departureRms,previousRms,
      angleDeg:gap.angleDeg,distanceWorld:gap.distanceWorld};
   }
  }
  if(trackedProgress)coverage.trackedProgressFrames++;
  for(let eye=0;eye<2;eye++)if(contrastSeen[eye])coverage.distinctIntermediateFramesPerEye[eye]++;
  if(hits.some(Boolean))matches.push({frame:row.frame,timeMs:row.timeMs,eyes:hits});
 }
 return {source:samples?'sparse-rgb':'adjacent-rms-summary',coverage,candidates:matches};
}
