import assert from 'node:assert/strict';

export async function checkXrComfortShield(page){
 const outcome=await page.evaluate(async()=>{
  const r=test.runtime,shield=r.overlay.getObjectByName('xr-comfort-shield');
  const read=async()=>{
   const eyes=r.renderer.backend.isWebGPUBackend?await test.readNative(true):test.read();
   return eyes.map(({width,height,pixels})=>[.5,.83,.93,.985].map(x=>{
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
  test.tick(3);
  const clear=await read(),position=r.rig.position.clone();
  const left=test.controls[0].gamepad.axes,right=test.controls[1].gamepad.axes;
  left[3]=-1;test.tick(4);const defaultMotion=visible()&&position.distanceTo(r.rig.position)>.05;
  r.xrComfortShield=false;
  position.copy(r.rig.position);test.tick(4);
  const optedOutMotion=!visible()&&position.distanceTo(r.rig.position)>.05,optedOutPixels=await read();
  r.xrComfortShield=true;
  test.tick(8);await new Promise(resolve=>setTimeout(resolve,150));test.tick(8);
  const during=visible(),moving=await read();
  test.head.x+=.2;test.orientation.set(0,.3826834,0,.9238795);test.tick(2);
  const movingWithNewPose=await read();
  left[3]=0;test.tick();const released=!visible(),releasedPixels=await read();
  test.head.x+=.2;test.orientation.set(0,.7071068,0,.7071068);test.tick();const physicalPoseOnly=!visible();
  right[2]=1;test.tick();const snap=!visible();
  r.snap=false;test.tick();const smooth=visible();
  test.visibility('visible-blurred');const paused=!visible();test.tick();
  test.visibility('visible');test.tick();const releasedAfterPause=!visible();
  right[2]=0;test.tick();right[2]=1;test.tick();const resumed=visible();
  test.event('squeezestart');test.tick();const menu=r.menuOpen&&!visible();
  r.toggleMenu();right[2]=0;test.tick();left[3]=-1;test.tick(2);
  const approachedTeleport=visible();test.event('selectstart','right');
  const teleport=!!r.teleportController&&!visible();test.event('selectend','right');
  test.tick(2);r.jump(r.active.entry,false);test.tick();const instantJump=!visible()&&r.fade.visible;
  r.fadeUntil=0;test.tick(2);const movedBeforeExit=visible();await r.renderer.xr.getSession().end();
  return{clear,moving,movingWithNewPose,optedOutPixels,releasedPixels,defaultOn,defaultMotion,optedOutMotion,during,released,physicalPoseOnly,snap,smooth,paused,releasedAfterPause,resumed,menu,approachedTeleport,teleport,instantJump,movedBeforeExit,ended:!visible()};
 });
 const {clear,moving,movingWithNewPose,optedOutPixels,releasedPixels,...checks}=outcome;
 for(const [check,passed] of Object.entries(checks))assert.ok(passed,check);
 for(let eye=0;eye<2;eye++){
  assert.ok(clear[eye][0]>200,'bright background establishes a visible pixel baseline');
  assert.deepEqual(optedOutPixels[eye],clear[eye],'opting out clears the eye even while moving');
  assert.deepEqual(releasedPixels[eye],clear[eye],'release clears the eye immediately');
  assert.deepEqual(movingWithNewPose[eye],moving[eye],'the shield is centered in the current eye viewport during head motion');
  const [center,inner,outer,edge]=moving[eye];
  assert.equal(center,clear[eye][0],'center stays completely clear');
  assert.ok(center>inner&&inner>outer&&outer>edge,'darkening increases smoothly at the periphery: '+moving[eye]);
 }
 return outcome;
}
