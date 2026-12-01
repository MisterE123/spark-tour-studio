import assert from 'node:assert/strict';

export async function checkXrComfortShield(page){
 const outcome=await page.evaluate(async()=>{
  const r=test.runtime,shield=r.overlay.getObjectByName('xr-comfort-shield');
  const read=async()=>{
   const eyes=r.renderer.backend.isWebGPUBackend?await test.readNative(true):test.read();
   return eyes.map(({width,height,pixels})=>[.5,.72,.80,.90,.985].map(x=>{
    const index=4*(width*Math.floor(.5*height)+Math.floor(x*width));
    return pixels[index]+pixels[index+1]+pixels[index+2];
   }));
  };
  const visible=()=>shield.visible;
  await r.enterXR();test.tick(3);test.attach();
  const defaultOn=r.xrComfortShield;
  r.setMode('fly',true,false,true);r.fadeUntil=0;
  // Keep the background uniform so readback measures only the shield.
  r.backend.node.visible=false;r.scene.background.set(0x99aabb);r.bubbles.visible=false;r.xrIndicators.visible=false;
  // Keep the synthetic 72 Hz timestamps steady through asynchronous GPU reads.
  r.last=test.time=Math.max(test.time,performance.now()+60000);
  test.tick(3);
  const clear=await read(),position=r.rig.position.clone();
  const left=test.controls[0].gamepad.axes,right=test.controls[1].gamepad.axes;
  left[3]=-1;test.tick(4);const defaultMotion=visible()&&position.distanceTo(r.rig.position)>.05;
  r.xrComfortShield=false;
  position.copy(r.rig.position);test.tick(4);
  const optedOutMotion=!visible()&&position.distanceTo(r.rig.position)>.05,optedOutPixels=await read();
  r.xrComfortShield=true;
  test.tick(5);const fadingIn=await read();
  test.tick(18);
  const during=visible(),moving=await read();
  test.head.x+=.2;test.orientation.set(0,.3826834,0,.9238795);test.tick(2);
  const movingWithNewPose=await read();
  left[3]=-.25;test.tick(8);const lowSpeedHeld=await read();
  left[3]=0;test.tick();const heldThroughRelease=visible();
  test.tick(10);const fadingOut=await read();
  test.tick(28);const released=!visible(),releasedPixels=await read();
  position.copy(r.rig.position);
  let restJitter=true;
  for(let n=0;n<16;n++){left[3]=n%2?-.22:-.25;test.tick();restJitter&&=!visible();}
  const jitterMoved=position.distanceTo(r.rig.position)>0;
  left[3]=-1;test.tick();const briefSpike=!visible();
  left[3]=0;test.tick(4);const spikeCleared=!visible();
  test.head.x+=.2;test.orientation.set(0,.7071068,0,.7071068);test.tick();const physicalPoseOnly=!visible();
  right[2]=1;test.tick();const snap=!visible();
  r.snap=false;test.tick(6);const smooth=visible();
  test.visibility('visible-blurred');const paused=!visible();test.tick();
  test.visibility('visible');test.tick();const releasedAfterPause=!visible();
  right[2]=0;test.tick();right[2]=1;test.tick(6);const resumed=visible();
  test.event('squeezestart');test.tick();const menu=r.menuOpen&&!visible();
  r.toggleMenu();right[2]=0;test.tick();left[3]=-1;test.tick(6);
  const approachedTeleport=visible();test.event('selectstart','right');
  const teleport=!!r.teleportController&&!visible();test.event('selectend','right');
  test.tick(2);r.jump(r.active.entry,false);test.tick();const instantJump=!visible()&&r.fade.visible;
  r.fadeUntil=0;test.tick(6);const movedBeforeExit=visible();await r.renderer.xr.getSession().end();
  return{clear,moving,movingWithNewPose,lowSpeedHeld,optedOutPixels,releasedPixels,fadingIn,fadingOut,defaultOn,defaultMotion,optedOutMotion,during,heldThroughRelease,released,restJitter,jitterMoved,briefSpike,spikeCleared,physicalPoseOnly,snap,smooth,paused,releasedAfterPause,resumed,menu,approachedTeleport,teleport,instantJump,movedBeforeExit,ended:!visible()};
 });
 const {clear,moving,movingWithNewPose,lowSpeedHeld,optedOutPixels,releasedPixels,fadingIn,fadingOut,...checks}=outcome;
 for(const [check,passed] of Object.entries(checks))assert.ok(passed,check);
 for(let eye=0;eye<2;eye++){
  assert.ok(clear[eye][0]>200,'bright background establishes a visible pixel baseline');
  assert.deepEqual(optedOutPixels[eye],clear[eye],'opting out clears the eye even while moving');
  assert.deepEqual(releasedPixels[eye],clear[eye],'both eyes are clear after the release fade');
  assert.deepEqual(movingWithNewPose[eye],moving[eye],'the shield is centered in the current eye viewport during head motion');
  assert.deepEqual(lowSpeedHeld[eye],moving[eye],'motion between the thresholds holds a stable shield');
  const [center,clearZone,inner,outer,edge]=moving[eye];
  assert.equal(center,clear[eye][0],'center stays completely clear');
  assert.equal(clearZone,clear[eye][1],'the clear zone extends around the center');
  assert.ok(center>inner&&inner>outer&&outer>edge,'darkening increases smoothly at the periphery: '+moving[eye]);
  assert.ok(edge<clear[eye].at(-1)*.45,'the far periphery should dim substantially');
  for(const fade of [fadingIn,fadingOut]){
   assert.equal(fade[eye][0],center);
   assert.ok(fade[eye].at(-1)>edge&&fade[eye].at(-1)<clear[eye].at(-1),'each fade has an intermediate strength');
  }
 }
 return outcome;
}
