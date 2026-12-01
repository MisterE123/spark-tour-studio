import assert from 'node:assert/strict';

// Use SPARK_XR_STATIONARY_DETAIL=1 with radix-xr-layers-check.mjs. Only the XR
// session/binding and its clock are synthetic. Use SPARK_XR_HARDWARE=1 for
// the positive 72-Hz admission check on a hardware runner. Software CI runs
// the deterministic late-callback path. Both submitted eye images are read
// directly from the acquired WebGPU array texture.
export async function checkXrStationaryDetail(browser,url,{overload=false}={}) {
 const page=await browser.newPage(), errors=[], requested=[];
 let unlock;
 const hold=new Promise(resolve=>{unlock=resolve;});
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/scan/0_0/meta.json',async route=>{
  requested.push(route.request().url());
  await hold;
  await route.continue().catch(()=>{});
 });
 try {
  await page.goto(url+'index.html?native&multiview=0&stationaryXR');
  await page.waitForFunction(()=>window.test?.ready&&test.runtime.ready);
  await page.evaluate(async()=>{
   const r=test.runtime,node=r.backend.node;
   if(!test.capabilities.nativeWebGPU)throw Error('Requires native WebGPU stereo rendering');
   r.renderer.backend.device.addEventListener('uncapturederror',e=>test.errors.push(e.error.message));
   const defaultEnabled=r.stationaryDetail;
   await r.enterXR();
   r.rig.rotation.set(0,0,0);r.rig.position.set(0,0,0);
   r.mesh.position.set(0,0,-2);r.mesh.updateMatrixWorld(true);r.overlay.visible=false;
   // Keep the tracked geometry unchanged through the comparison sequence. A pose
   // change is injected exclusively through the synthetic XR frame.
   test.head.set(0,1.6,0);test.orientation.identity();
   const after=node.onAfterRender;
   const probe=test.refinement={draws:[],frame:0,defaultEnabled,sort:node.sortMode};
   node.onAfterRender=function(...args){
    after.apply(this,args);
    if(node.geometry.instanceCount<=0 || r.renderer.info.render.drawCalls<=r.backend.beforeDrawCalls)return;
    const stream=r.mesh.stream;
    probe.draws.push({frame:probe.frame,detail:stream.stats.stationaryDetailSplats,levels:[...stream.shown],
     desired:[...stream.desired],selected:stream.stats.selected,shown:stream.stats.shown,count:node.collection.count,
     instances:node.geometry.instanceCount,matrices:r.renderer.xr.getCamera().cameras.map(c=>Array.from(c.matrixWorld.elements))});
   };
   probe.pose=(x,yaw)=>{
    test.head.x=x;
    const angle=yaw*Math.PI/360;
    test.orientation.set(0,Math.sin(angle),0,Math.cos(angle));
   };
   probe.tick=()=>{probe.frame++;test.tick();};
   probe.snapshot=()=>{
    const {stream}=r.mesh;
    return {frame:probe.frame,detail:stream.stats.stationaryDetailSplats,levels:[...stream.shown],desired:[...stream.desired],
     selections:stream.stats.selections,selected:stream.stats.selected,loading:stream.stats.loading,requestedLevel:stream.stationaryLevels?.get(0),
     ready:r.ready,eligible:r.canObserveScene(false),settings:stream.settings,mode:r.mode,sort:node.sortMode,enabled:r.stationaryDetail,draw:probe.draws.at(-1)};
   };
   probe.until=async(label,condition,{sway=true,limit=400}={})=>{
    for(let i=0;i<limit;i++){
     if(sway)probe.pose(Math.sin(i*.6)*.00025,Math.sin(i*.53)*.02);
     probe.tick();
     await r.renderer.backend.device.queue.onSubmittedWorkDone();
     if(condition(probe.snapshot()))return probe.snapshot();
     if(i%8===7)await new Promise(resolve=>setTimeout(resolve,1));
    }
    throw Error(label+' failed to reach its expected streamed draw: '+JSON.stringify(probe.snapshot()));
   };
   probe.sample=async(x,yaw)=>{
    probe.pose(x,yaw);probe.tick();
    const images=await test.readNative(true);
    const draws=probe.draws.filter(d=>d.frame===probe.frame);
    if(!draws.length)throw Error('XR callback '+probe.frame+' returned without drawing splats');
    return {images,draw:draws[0]};
   };
   probe.diff=(a,b)=>{
    let changed=0,sum=0,max=0;
    for(let i=0;i<a.pixels.length;i+=4) {
     let local=0;
     for(let j=0;j<4;j++){const d=Math.abs(a.pixels[i+j]-b.pixels[i+j]);sum+=d;local=Math.max(local,d);}
     if(local)changed++;max=Math.max(max,local);
    }
    return {changed,max,sum};
   };
   // Warm the moving selection with real XR frames. Oscillating headings prevent
   // accidental stationary admission before the base picture is captured.
   for(let n=0;n<24;n++){
    probe.pose(0,n%2?7:-7);probe.tick();await r.renderer.backend.device.queue.onSubmittedWorkDone();
   }
   probe.base=await probe.sample(0,0);
  });
  const initial=await page.evaluate(()=>({defaultEnabled:test.refinement.defaultEnabled,sort:test.refinement.sort,
   base:test.refinement.base.draw,snapshot:test.refinement.snapshot()}));
  assert.equal(initial.defaultEnabled,true,'fresh tour default enables geometry refinement');
  assert.equal(initial.sort,'gpu','default native WebGPU headset sort');
  assert.deepEqual(initial.base.levels,[2],'authored moving view draws the base SOG '+JSON.stringify(initial.snapshot));
  assert.deepEqual([initial.base.detail,initial.base.shown,initial.base.count],[0,64,64]);

  if(overload) {
   const underLoad=await page.evaluate(async()=>{
    const p=test.refinement,r=test.runtime,period=1000/72;
    const images=[];
    // Retain the requested 72-Hz display rate while callbacks arrive at 24 Hz.
    // The real queue still owns every fence and renders both eyes.
    for(let i=0;i<54;i++) {
     test.time+=2*period;p.pose(i%2*.00025,(i%2)*.02);p.tick();
     const draws=p.draws.filter(d=>d.frame===p.frame);
     if(!draws.length||draws.some(d=>d.detail!==0||d.count!==64))throw Error('Late XR frame lost live coarse geometry or added work');
     if(i>=52)images.push(await test.readNative(true));
     else await r.renderer.backend.device.queue.onSubmittedWorkDone();
    }
    const changed=images[1].map((v,i)=>p.diff(v,images[0][i]));
    await r.renderer.xr.getSession().end();r.dispose();
    return {frames:54,callbackMs:3*period,changed,errors:test.errors};
   });
   assert.ok(underLoad.changed.every(d=>d.changed>0),'coarse image tracks motion in both eyes while overloaded');
   assert.deepEqual([...errors,...underLoad.errors],[]);
   assert.equal(requested.length,0);
   return {initial,underLoad};
  }

  // Let deadlines advance at 72 Hz even when software WebGPU takes longer to
  // execute a draw. This test asserts geometry/pixel behavior, not headset timing.
  const partial=await page.evaluate(()=>test.refinement.until('partial refinement under continuous tracked sway',
   s=>s.detail===64&&s.levels[0]===1&&s.draw?.count===128));
  await page.evaluate(()=>test.refinement.until('second admission request while first is visible',
   s=>s.detail===64 && s.requestedLevel===0 && s.loading>0));
  assert.ok(requested.length>0,'the finest real SOG metadata request must be outstanding');
  const stereo=await page.evaluate(async()=>{
   const p=test.refinement,frames=[];
   for(const [label,x,yaw] of [['origin',0,0],['yaw',0,.02],['yaw-return',0,0],['shift',.00025,0],
       ['shift-return',0,0],['identical',0,0]]) {
    const sample=await p.sample(x,yaw);
    frames.push({label,...sample});
   }
   return frames.map((s,i)=>({label:s.label,draw:s.draw,opposite:p.diff(s.images[0],s.images[1]),
    vsOrigin:s.images.map((v,eye)=>p.diff(v,frames[0].images[eye])),
    vsCoarse:s.images.map((v,eye)=>p.diff(v,p.base.images[eye])),lastFrame:i?frames[i-1].draw.frame:null}));
  });
  for(const row of stereo) {
   assert.deepEqual([row.draw.detail,row.draw.shown,row.draw.count],[64,128,128],'draw only the chosen replacement range');
   assert.ok(row.opposite.changed>5,'left and right projection textures must contain distinct pixels');
   if(row.lastFrame!==null)assert.equal(row.draw.frame,row.lastFrame+1,'every submitted XR callback draws');
   for(let eye=0;eye<2;eye++){
    if(row.label==='yaw'||row.label==='shift'){
     assert.ok(row.vsOrigin[eye].changed>0,'first '+row.label+' frame must move eye '+eye);
     assert.notDeepEqual(row.draw.matrices[eye],stereo[0].draw.matrices[eye]);
    }else assert.equal(row.vsOrigin[eye].changed,0,'origin is exactly restored for eye '+eye);
   }
  }
  assert.ok(stereo[0].vsCoarse.every(d=>d.changed>20),'promoted SOG must change both rendered views');

  const pendingBurst=await page.evaluate(async()=>{
   const r=test.runtime,p=test.refinement,queue=r.renderer.backend.device.queue;
   const frames=[];
   let witnessedPending=false;
   for(let n=0;n<90;n++) {
    p.tick();
    if(r.backend.xrDetail.pending){witnessedPending=true;break;}
    await queue.onSubmittedWorkDone();
   }
   if(!witnessedPending)throw Error('No real outstanding XR detail fence during the burst');
   // Preserve the real unresolved Promise and queue another four XR frames
   // synchronously, before its settlement handler can run on the browser thread.
   for(let i=0;i<4;i++) {
    p.pose(i*.0001,i*.005);p.tick();
    const draws=p.draws.filter(d=>d.frame===p.frame);
    if(!draws.length)throw Error('XR callback coalesced while a real GPU probe was pending');
    frames.push({frame:p.frame,count:draws[0].count,level:draws[0].levels[0]});
   }
   await queue.onSubmittedWorkDone();
   return frames;
  });
  assert.ok(pendingBurst.every(draw=>draw.level===1&&draw.count===128),'a pending probe preserves the visible partial geometry');
  await page.evaluate(()=>test.refinement.until('partial detail after the pending-fence burst',s=>s.detail===64&&s.draw?.count===128));
  const interruptions=[];
  for(const [label,x,yaw] of [['head-turn',0,8],['travel',.12,0],['opt-out',0,0]]) {
   const pair=await page.evaluate(async({label,x,yaw})=>{
    const r=test.runtime,p=test.refinement;
    if(label==='opt-out')r.stationaryDetail=false;
    const first=await p.sample(x,yaw);
    r.stationaryDetail=false;
    const reference=await p.sample(x,yaw);
    const vsMovingReference=first.images.map((image,i)=>p.diff(image,reference.images[i]));
    // Keep the disabled run at a still pose long enough for a normal promotion.
    if(label==='opt-out')for(let n=0;n<120;n++){p.tick();await r.renderer.backend.device.queue.onSubmittedWorkDone();}
    const last=p.snapshot();
    if(label!=='opt-out')r.stationaryDetail=true;
    return {label,first:first.draw,reference:reference.draw,vsMovingReference,last};
   },{label,x,yaw});
   assert.deepEqual([pair.first.detail,pair.first.levels[0],pair.first.count],[0,2,64],label+' drops every extra splat on the first draw');
   assert.ok(pair.vsMovingReference.every(d=>!d.changed),label+' first image matches a live moving-only draw of the same pose in both eyes');
   assert.equal(pair.last.detail,0,label+' leaves moving geometry visible');
   interruptions.push(pair);
   if(label!=='opt-out')await page.evaluate(()=>test.refinement.until('re-entry after movement',
    s=>s.detail===64&&s.draw?.count===128));
  }
  unlock();
  const completed=await page.evaluate(async()=>{
   const p=test.refinement,r=test.runtime,queue=r.renderer.backend.device.queue;
   // A late fetch after the user opts out cannot reactivate hidden fine geometry.
   for(let i=0;i<24;i++){p.tick();await queue.onSubmittedWorkDone();if(p.draws.at(-1)?.detail!==0)throw Error('Disabled detail returned after network release');}
   r.stationaryDetail=true;p.pose(0,0);
   await p.until('all streamed detail when fully stationary',s=>s.detail===192&&s.draw?.levels[0]===0&&s.draw.count===256,{sway:false});
   const full=await p.sample(0,0);
   return {draw:full.draw,vsBase:full.images.map((v,i)=>p.diff(v,p.base.images[i]))};
  });
  assert.ok(completed.vsBase.every(d=>d.changed>20),'final streamed SOG changes both eye images');
  const gpuErrors=await page.evaluate(async()=>{const r=test.runtime;await r.renderer.xr.getSession().end();r.dispose();return test.errors;});
  assert.deepEqual([...errors,...gpuErrors],[]);
  return {initial,partial,stereo,pendingBurst,interruptions,completed,fineRequests:requested.length};
 }finally{
  unlock();await page.close();
 }
}
