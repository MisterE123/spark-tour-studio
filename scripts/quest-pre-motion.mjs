// Work on the desktop after capture. Compare sparse RGB samples per eye.
// A match is evidence to inspect, not proof of what the wearer saw.
export function findPreMotionReturns(burst) {
 const rows=burst.rows.filter(row=>row.status==='sampled');
 const bytes=Buffer.from(burst.sampledRgb,'base64');
 const eyeBytes=burst.columns*burst.rowsPerEye*3;
 if(bytes.length!==rows.length*2*eyeBytes)throw Error('Incomplete stereo color samples');
 function difference(a,b,eye) {
  let sum=0;
  const left=(2*a+eye)*eyeBytes,right=(2*b+eye)*eyeBytes;
  for(let i=0;i<eyeBytes;i++)sum+=(bytes[left+i]-bytes[right+i])**2;
  return Math.sqrt(sum/eyeBytes);
 }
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
