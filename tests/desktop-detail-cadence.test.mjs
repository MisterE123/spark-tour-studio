import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix4, PerspectiveCamera } from 'three';
import { DesktopDetail } from '../src/rendering/radix/desktop-detail.ts';

test('an isolated long callback pauses painting while sustained slower frames relinquish the detail', async () => {
  const detail=new DesktopDetail(), camera=new PerspectiveCamera(), asset={}, transform=new Matrix4();
  const queue={onSubmittedWorkDone:()=>Promise.resolve()};
  let now=0;
  const tick=async dt=>{
    const result=detail.update(camera,now+=dt,asset,transform,800,600,425000);
    detail.fence(queue);
    await Promise.resolve();
    return result;
  };
  for(let frame=0;frame<70;frame++)await tick(16);
  assert.equal((await tick(300))?.advance,false);
  for(let frame=0;frame<60;frame++)assert.ok(await tick(16),'stationary picture survives one delayed callback');
  let withdrawn=false;
  for(let frame=0;frame<14;frame++)if(!await tick(40))withdrawn=true;
  assert.ok(withdrawn,'sustained lower cadence withdraws the extra work');
  camera.position.x=1;camera.updateMatrixWorld();
  assert.equal(await tick(16),undefined,'first moving frame is always handed back');
});
