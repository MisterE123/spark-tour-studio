// Issue #18 evidence: a Viewpoints-only scene, a wall, a scene-change bubble behind it and a viewpoint bubble in the doorway.
// Usage: node evidence-issue-18/shots.mjs <label>   (run from the worktree root after `npx vite build`)
import fs from 'node:fs/promises';
import path from 'node:path';
import {arena,writeCollider,tourScene,writeTour,openViewer,identity} from '../scripts/voxel-runtime-harness.mjs';
const label=process.argv[2]||'run',out=path.resolve('evidence-issue-18'),root=path.resolve('test-output','issue-18-'+label+'-'+Date.now());
await fs.mkdir(root,{recursive:true});
const reference=await writeCollider(root,'arena',arena(),identity());
const scene=tourScene('arena','Arena',{modes:['jumps']});scene.collider=reference;
const other=tourScene('other','Other room',{modes:['jumps']});
scene.hotspots=[{id:'hidden',label:'Other room',position:[-3.5,1.5,2],kind:'scene',target:'other'},{id:'seen',label:'Through the doorway',position:[-3.5,1.5,0],kind:'viewpoint',target:scene.entry}];
await writeTour(root,[scene,other],project=>{project.bubbles={occlusion:true};});
const viewer=await openViewer(root),{page}=viewer;
try{
 await page.evaluate(async()=>{const r=window.tourRuntime;r.renderer.setAnimationLoop((time,frame)=>r.frame(time,frame));});
 await page.evaluate(()=>window.tourRuntime.collisionLoad?.promise);
 await page.waitForTimeout(500);
 const state=await page.evaluate(()=>{const r=window.tourRuntime;r.rig.position.set(0,1.5,0);r.rig.rotation.set(0,Math.atan2(1,0),0);r.camera.rotation.set(0,0,0);r.rig.rotation.set(0,Math.PI/2,0);tourSteps.run(1.5);return {mode:r.mode,collisionLoaded:!!r.voxels,state:r.collisionState,visible:Object.fromEntries(r.bubbles.children.map(b=>[b.userData.id,b.visible]))};});
 await page.waitForTimeout(300);
 await page.screenshot({path:path.join(out,label+'.png')});
 await fs.writeFile(path.join(out,label+'.json'),JSON.stringify(state,null,2));
 console.log(label,JSON.stringify(state),JSON.stringify(viewer.errors));
}finally{await viewer.close();}

