import test from 'node:test';
import assert from 'node:assert/strict';
import {AdaptiveDetailController} from '../shared/adaptive-detail.mjs';
import {guardedXrFocusBudget} from '../shared/radix-performance.mjs';
import {PerformanceSettingsSchema,PerformancePresetSchema,presetFile} from '../shared/performance.mjs';

function harness(){const controller=new AdaptiveDetailController();let time=0;const trace=[];return {controller,trace,drive(duration,{fps=60,targetFps=60,eligible=true,context='scene:desktop',immersive=false,minimumScale=0,paused=false,shownSplats}={}){const end=time+duration;while(time<end){const before=controller.scale,step=1000/(typeof fps==='function'?fps(before):fps);controller.sample({time,frameMs:step,targetFps,eligible,context,immersive,minimumScale,paused,shownSplats});if(before!==controller.scale)trace.push({time,scale:controller.scale});time+=step;}return controller.scale;},stall(ms){time+=ms;return controller.sample({time,frameMs:ms,targetFps:60,eligible:true,context:'scene:desktop'});}};}

test('automatic detail is opt-in and survives old and new named preset round trips',()=>{
 const old=PerformanceSettingsSchema.parse({});assert.equal('adaptiveDetail' in old,false);assert.equal('adaptiveTargetFps' in old,false);
 const preset=presetFile({name:'Laptop',settings:{adaptiveDetail:true,adaptiveTargetFps:45,lodSplatScale:.7}});assert.deepEqual(PerformancePresetSchema.parse(JSON.parse(JSON.stringify(preset))),preset);
 for(const invalid of [{adaptiveDetail:'true'},{adaptiveTargetFps:29},{adaptiveTargetFps:61},{adaptiveTargetFps:Infinity}])assert.equal(PerformanceSettingsSchema.safeParse(invalid).success,false);
});

test('empty/loading/inactive time never counts toward a slow-device judgment',()=>{
 const h=harness();h.drive(30000,{fps:10,eligible:false});assert.equal(h.controller.scale,1);h.drive(3900,{fps:10});assert.equal(h.controller.scale,1);h.drive(1900,{fps:10});assert.equal(h.controller.scale,1);h.drive(500,{fps:10});assert.equal(h.controller.scale,.75);
});

const responsiveFps=baseline=>scale=>baseline/scale**.65;

test('sustained XR overload stops at the original Aerial geometry floor',()=>{
 const c=new AdaptiveDetailController(),floor=699824/4000000;
 c.reset(.1875);
 for(let time=0;time<60000;time+=100)c.sample({time,frameMs:100,targetFps:90,eligible:true,immersive:true,minimumScale:floor});
 assert.equal(c.scale,floor);
});

test('tracked stereo admits bounded focus detail and releases it under persistent long frames',()=>{
 const c=new AdaptiveDetailController(),authored=4000000,floor=55298/authored;
 const focus=guardedXrFocusBudget(authored,55298)/authored;
 assert.equal(guardedXrFocusBudget(authored,55298),165894);
 assert.equal(guardedXrFocusBudget(authored,435207),585207);
 assert.equal(guardedXrFocusBudget(50000,43000),50000);
 assert.equal(guardedXrFocusBudget(authored,810000),810000);
 c.reset(floor);let time=0;
 function drive(frames,ms,eligible=true,context='aerial'){
  for(let i=0;i<frames;i++){time+=ms;c.sample({time,frameMs:ms,targetFps:90,eligible,immersive:true,minimumScale:floor,focusScale:focus,context});}
 }
 drive(150,30,false);assert.equal(c.scale,floor,'hidden frames cannot fund an upgrade');
 drive(25,30);assert.equal(c.scale,floor,'fresh entry waits for tracked timing');
 drive(140,30);assert.equal(c.scale,focus,'moderate load retains some detail around the head direction');
 drive(1,600);drive(70,30);assert.equal(c.scale,focus,'an isolated stall is insufficient to shed the focus detail');
 drive(100,100);assert.equal(c.scale,floor,'severe sustained stalls relinquish optional detail');
 drive(250,60);assert.equal(c.scale,floor,'marginal cadence does not cycle between the two budgets');
 drive(300,35);assert.equal(c.scale,focus,'focus detail returns after pressure passes even below display cadence');
 drive(1200,1000/90);assert.ok(c.scale>focus,'healthy cadence can refine beyond the allowance');
});

test('sustained low visible cadence adapts even if streaming continues, within a fixed authored ceiling',()=>{
 // Deliberately no pager-idle input: an orbit can stream continuously while
 // rendering is already slow. The integration test verifies that gate too.
 const h=harness();h.drive(7000,{fps:10});assert.equal(h.controller.scale,.75);h.drive(60000,{fps:responsiveFps(10)});assert.equal(h.controller.scale,.25);
 assert.ok(h.trace.every(entry=>entry.scale>=.25&&entry.scale<=1));for(let i=1;i<h.trace.length;i++)assert.ok(h.trace[i].time-h.trace[i-1].time>=5000);
 const authored=.4;assert.equal(authored*h.controller.scale,.1,'the effective multiplier may be below the manual range, never above its authored value');
});

test('sustained 2–3 FPS and varying long frame intervals still reduce detail',()=>{
 for(const fps of [2,3]){const h=harness();h.drive(10000,{fps});assert.ok(h.controller.scale<1,'must adapt at '+fps+' FPS');h.drive(60000,{fps:responsiveFps(fps)});assert.equal(h.controller.scale,.25);for(let i=1;i<h.trace.length;i++)assert.ok(h.trace[i].time-h.trace[i-1].time>=5000);}
 const controller=new AdaptiveDetailController();let time=0;for(let i=0;i<300;i++){const frameMs=[260,330,410][i%3]*controller.scale**.65;time+=frameMs;controller.sample({time,frameMs,targetFps:60,eligible:true});}assert.equal(controller.scale,.25,'cadence varying across 250 ms is still sustained slow viewing');
});

test('sustained visible sub-1-FPS cadence can recover from an excessive detail budget',()=>{
 for(const fps of [.75,.5,.25]){const h=harness();h.drive(30000,{fps:responsiveFps(fps)});assert.ok(h.controller.scale<1,'must adapt at '+fps+' FPS');h.drive(120000,{fps:responsiveFps(fps)});assert.equal(h.controller.scale,.25);for(let i=1;i<h.trace.length;i++)assert.ok(h.trace[i].time-h.trace[i-1].time>=5000,'slow frames retain the change cooldown');}
});

test('isolated multi-second gaps and interrupted slow samples cannot look like sustained device load',()=>{
 for(const ms of [1001,1500,3000,5000,7000]){const h=harness();h.drive(20000);h.stall(ms);h.drive(15000);assert.equal(h.controller.scale,1,'isolated '+ms+' ms gap stays excluded');assert.equal(h.trace.length,0);}
 const h=harness();h.drive(10000,{fps:.5,eligible:false});h.drive(9000,{fps:.5});assert.equal(h.controller.scale,1,'ineligible samples cannot complete the three-frame or observation windows');h.drive(4000,{fps:.5});assert.equal(h.controller.scale,.75);
 const controller=new AdaptiveDetailController();for(let time=0;time<100000;time+=7000)controller.sample({time,frameMs:7000,targetFps:60,eligible:true});assert.equal(controller.scale,1,'very large gaps remain ineligible even when repeated');
});

test('isolated screenshot-sized stalls cannot lower an otherwise healthy budget',()=>{
 for(const milliseconds of [300,500,900]){const h=harness();h.drive(20000);h.stall(milliseconds);h.drive(15000);assert.equal(h.controller.scale,1,'isolated '+milliseconds+' ms stall is excluded');assert.equal(h.trace.length,0);}
});

test('a long isolated stall, focus loss and timing discontinuities restart observation',()=>{
 const h=harness();h.drive(10000);h.stall(3000);h.drive(5000,{fps:10});assert.equal(h.controller.scale,1,'one stall plus a partial new window cannot reduce detail');h.drive(2000,{fps:10});assert.equal(h.controller.scale,.75);
 h.drive(20000,{fps:10,eligible:false});assert.equal(h.controller.scale,1,'an interrupted trial restores the verified budget');h.drive(5000,{fps:10});assert.equal(h.controller.scale,1);h.drive(2000,{fps:10});assert.equal(h.controller.scale,.75);
 const c=h.controller;for(const sample of [{time:NaN,frameMs:16,targetFps:60},{time:10,frameMs:0,targetFps:60},{time:11,frameMs:16,targetFps:NaN},{time:-100,frameMs:16,targetFps:60}])assert.equal(c.sample({...sample,eligible:true}),1);
});

test('a large desktop budget cut with negligible FPS gain rolls back and stays blocked',()=>{
 for(const trialFps of [20,21]){
  const h=harness();
  h.drive(7000,{fps:20,shownSplats:100000});assert.equal(h.controller.scale,.75);
  h.drive(4000,{fps:trialFps,shownSplats:75000});assert.equal(h.controller.scale,.75,'a trial gets a full observation');
  h.drive(2000,{fps:trialFps,shownSplats:75000});assert.equal(h.controller.scale,1);
  h.drive(90000,{fps:20,shownSplats:100000});assert.deepEqual(h.trace.map(({scale})=>scale),[.75,1]);
 }
});

test('an unhelpful second cut restores the last beneficial scale',()=>{
 const h=harness();
 h.drive(7000,{fps:20});assert.equal(h.controller.scale,.75);
 // The first cut gained 8.3 ms for a quarter of the budget, and 60 FPS is
 // far beyond that rate of gain, so the second cut goes to the floor.
 h.drive(9000,{fps:24});assert.equal(h.controller.scale,.25);assert.equal(h.controller.settledScale,.75,'a trial has not earned its cut');
 h.drive(60000,{fps:24});assert.equal(h.controller.scale,.75);
 assert.deepEqual(h.trace.map(({scale})=>scale),[.75,.25,.75]);
});

test('later desktop cuts are sized from the gain the first cut measured',()=>{
 // Frame time is a fixed 28 ms plus 20 ms per quarter of the budget.
 const fps=scale=>1000/(28+80*scale);
 const far=harness();
 far.drive(40000,{fps,targetFps:60});
 assert.deepEqual(far.trace.map(({scale})=>scale),[.75,.25],'a device far from its target reaches the floor in two decisions');
 assert.ok(far.trace[1].time<16000);
 // A device close to its target keeps the standard step: 36.7 ms is wanted
 // from 42 ms and each quarter of the budget buys 10 ms.
 const near=harness(),nearFps=scale=>1000/(12+40*scale);
 near.drive(16000,{fps:nearFps,targetFps:30});
 assert.deepEqual(near.trace.map(({scale})=>scale),[.75,.5625]);
 near.drive(60000,{fps:nearFps,targetFps:30});
 assert.ok(near.controller.scale>=.5625&&near.controller.scale<.75,'detail is not cut beyond what the target needs');
});

// 28 ms fixed and 20 ms per million drawn, in a scene that streams toward its
// four-million budget while frames are graded.
function streamingScene(rate){
 const controller=new AdaptiveDetailController(),trace=[];
 let shown=1_000_000,time=0;
 while(time<90000){
  const frameMs=28+20*shown/1e6,before=controller.scale,budget=controller.scale*4_000_000;
  controller.sample({time,frameMs,targetFps:60,eligible:true,context:'scene:desktop',shownSplats:shown,budgetSplats:budget});
  if(controller.scale!==before)trace.push({time,scale:controller.scale,shown});
  const now=controller.scale*4_000_000;
  shown=shown<now?Math.min(now,shown+rate(shown)*frameMs):Math.max(now,shown-600*frameMs);
  time+=frameMs;
 }
 return {controller,trace};
}

test('a scene that is still streaming in cannot make a useful cut look useless',()=>{
 const {controller,trace}=streamingScene(()=>150);
 assert.ok(trace[0].shown>=3_800_000,'no cut is tried while each window draws more than the last');
 assert.equal(controller.scale,.25,'the loaded scene still reaches a budget the device sustains');
 assert.equal(controller.rejectedDesktopTrial,undefined);
});

test('a cut tried before the scene has reached its budget is taken from what is drawn',()=>{
 // The last quarter of the budget arrives slowly enough to look steady.
 const {controller,trace}=streamingScene(shown=>shown<3_000_000?150:30);
 assert.ok(trace[0].shown>3_000_000&&trace[0].shown<3_500_000);
 assert.ok(Math.abs(trace[0].scale-.75*trace[0].shown/4_000_000)<1e-9,'the first cut removes a quarter of the drawn count');
 assert.deepEqual(trace.map(({scale})=>scale).slice(1),[.25],'the measured gain sizes the second cut');
 assert.equal(controller.rejectedDesktopTrial,undefined);
});

test('a cut that removed little is asked for a proportionally small gain',()=>{
 // Coverage keeps most of the scene drawn: a quarter less budget removes 8%.
 const drive=(gainMs)=>{const c=new AdaptiveDetailController();let time=0,shown=100000;
  const run=(duration,frameMs)=>{for(const end=time+duration;time<end;time+=frameMs)c.sample({time,frameMs,targetFps:60,eligible:true,shownSplats:shown,budgetSplats:c.scale*100000});};
  run(7000,50);assert.equal(c.scale,.75);shown=92000;run(7000,50-gainMs);return c.scale;};
 assert.equal(drive(1.9),1,'under 2 ms is within noise');
 assert.ok(drive(2.5)<=.75,'3.2% of the frame time is that cut\'s share');
});

test('desktop feedback waits for queued work to settle before comparing frame times',()=>{
 // The first three seconds can still show the old collection, or the cost
 // of rebuilding a sort. Only delivery after the settling period is graded.
 for(const [earlyFps,settledFps,expected] of [[20,24,.75],[24,20,1]]){
  const h=harness();
  h.drive(6100,{fps:20});assert.equal(h.controller.scale,.75);
  h.drive(3000,{fps:earlyFps});h.drive(3600,{fps:settledFps});
  assert.equal(h.controller.scale,expected);
 }
});

test('rejected desktop trials can retry after a sustained workload change or new scene',()=>{
 for(const changed of [{fps:13},{shownSplats:140000},{context:'other-scene:desktop'}]){
  const h=harness(),initial={fps:20,shownSplats:100000};
  h.drive(20000,initial);assert.equal(h.controller.scale,1);
  h.drive(20000,{...initial,eligible:false});h.drive(15000,initial);
  h.drive(900,{fps:15,shownSplats:150000});h.drive(7000,initial);
  assert.equal(h.trace.length,2,'resuming the same view is not evidence of a workload change');
  h.drive(1000,{...initial,...changed});assert.equal(h.controller.scale,1);
  h.drive(6000,{...initial,...changed});assert.equal(h.controller.scale,.75);
 }
});

test('recovery is cautious, has hysteresis and cannot exceed the authored target',()=>{
 const h=harness();h.drive(7000,{fps:10});assert.equal(h.controller.scale,.75);h.drive(5000,{fps:60});assert.equal(h.controller.scale,.75);h.drive(10000,{fps:60});assert.ok(h.controller.scale>.75&&h.controller.scale<=.95);h.drive(60000,{fps:60});assert.equal(h.controller.scale,1);
 const before=h.trace.length;h.drive(20000,{fps:54});assert.equal(h.controller.scale,1);assert.equal(h.trace.length,before,'small cadence variance does not oscillate quality');
});

test('a healthy new scene recovers its full budget within a minute with bounded recovery steps',()=>{
 const h=harness();h.drive(60000,{fps:responsiveFps(10)});assert.equal(h.controller.scale,.25);const start=h.trace.length;h.drive(55000,{fps:60,context:'new-scene:desktop'});assert.equal(h.controller.scale,1);const recovery=h.trace.slice(start);assert.ok(recovery.length>0);let previous=.25;for(let i=0;i<recovery.length;i++){assert.ok(recovery[i].scale>previous&&recovery[i].scale-previous<=.100001);assert.ok(recovery[i].scale<=1);if(i)assert.ok(recovery[i].time-recovery[i-1].time>=6000);previous=recovery[i].scale;}
 const changes=h.trace.length;for(let i=0;i<40;i++)h.drive(1000,{fps:1000/(i%2?19:21),context:'new-scene:desktop'});assert.equal(h.controller.scale,1);assert.equal(h.trace.length,changes,'cadence around the slow threshold cannot cause quality oscillation');
});

test('switching from desktop to immersive and back uses each mode’s observation and refresh policy',()=>{
 const h=harness();
 const desktop={fps:30,targetFps:30,context:'scene:desktop:30'};
 const immersive={fps:30,targetFps:90,context:'scene:xr:90',immersive:true};
 h.drive(7000,desktop);assert.equal(h.controller.scale,1);
 h.controller.reset(.1875);
 h.drive(1100,immersive);assert.equal(h.controller.scale,.1875,'entry needs new headset evidence');
 h.drive(650,immersive);assert.equal(h.controller.scale,.09375,'30 FPS falls short of the 90 Hz headset target');
 h.controller.reset();
 h.drive(7000,desktop);assert.equal(h.controller.scale,1,'30 FPS satisfies the desktop target again');
 h.drive(7000,{...desktop,fps:10});assert.equal(h.controller.scale,.75);
 h.drive(5000,{...desktop,fps:10,context:'next:desktop:30'});assert.equal(h.controller.scale,1,'changing scenes rolls back an unfinished desktop trial');
});

test('800 ms of missing headset poses cannot complete a healthy observation window',()=>{
 const c=new AdaptiveDetailController(),seed=.1875;
 const tracked=time=>c.sample({time,frameMs:10,targetFps:90,eligible:true,immersive:true,context:'scene:xr:90'});
 c.reset(seed);
 for(let time=10;time<=8400;time+=10)tracked(time);
 assert.ok(c.fastMs>=7300&&c.fastMs<8000,'the gap would have completed the healthy window');
 for(let time=8410;time<=9200;time+=10)c.interrupt();
 assert.equal(tracked(9210),seed);assert.equal(c.fastMs,0);
 for(let time=9220;time<=17100;time+=10)tracked(time);
 assert.equal(c.scale,seed,'reacquired tracking must earn a new observation');
 for(let time=17110;time<=18500;time+=10)tracked(time);
 assert.equal(c.scale,.2375,'sustained healthy rendering can still recover detail');
});

test('interrupting a desktop trial restores the previous selection before sampling resumes',()=>{
 const h=harness();
 h.drive(7000,{fps:20});assert.equal(h.controller.scale,.75);
 h.controller.interrupt();assert.equal(h.controller.scale,1);
 h.drive(5000,{fps:20});assert.equal(h.controller.scale,1);
 h.drive(2000,{fps:20});assert.equal(h.controller.scale,.75);
});

test('immersive overload sheds a desktop-sized ceiling promptly and can pass the old quarter-budget floor',()=>{
 for(const fps of [20,36]){
  const h=harness(),options={fps,targetFps:72,immersive:true,context:'scene:xr:72'};
  h.drive(1700,options);assert.equal(h.controller.scale,.5,'a sustained overloaded headset should reduce within two seconds');
  h.drive(3500,options);assert.ok(h.controller.scale<=.125,'High detail should reach source-coverage-sized budgets within five seconds');
  h.drive(12000,options);assert.equal(h.controller.scale,.01,'the old .25 floor must not retain a million-splat desktop request');
  assert.ok(h.trace.every(entry=>entry.scale>=.01&&entry.scale<=1));
  for(let i=1;i<h.trace.length;i++)assert.ok(h.trace[i].time-h.trace[i-1].time>=1500-1e-6,'headset changes retain a bounded cooldown');
 }
 const desktop=harness();desktop.drive(1700,{fps:20,targetFps:72});assert.equal(desktop.controller.scale,1,'the existing desktop observation period is unchanged');
});

test('immersive feedback detects missed 72/90 Hz delivery instead of accepting a 60 FPS desktop goal',()=>{
 for(const targetFps of [72,90]){const h=harness();h.drive(2000,{fps:60,targetFps,immersive:true,context:'headset'});assert.ok(h.controller.scale<1,'60 FPS misses '+targetFps+' Hz and should adapt');}
 const h=harness();h.drive(30000,{fps:72,targetFps:72,immersive:true,context:'headset'});assert.equal(h.controller.scale,1,'stable delivery at the headset refresh retains authored detail');
});

test('repeated severe immersive stalls still drive recovery after comparable-frame confirmation',()=>{
 for(const fps of [2,.5]){const h=harness();h.drive(22000,{fps,targetFps:72,immersive:true,context:'headset'});assert.ok(h.controller.scale<.25,'repeated '+fps+' FPS headset delivery must not remain at the old floor');assert.ok(h.controller.scale>=.01);}
 const controller=new AdaptiveDetailController();let time=0;for(let i=0;i<100;i++){const frameMs=[1100,1700,2200][i%3];time+=frameMs;controller.sample({time,frameMs,targetFps:72,eligible:true,immersive:true,context:'quest:xr:72'});}assert.equal(controller.scale,.01,'consistent varying slow headset intervals also adapt');
});

test('immersive safety exclusions and cautious recovery preserve a seeded device-local ceiling',()=>{
 const h=harness();assert.equal(h.controller.reset(.15),.15);h.drive(30000,{fps:20,targetFps:72,immersive:true,eligible:false});assert.equal(h.controller.scale,.15);
 h.drive(1000,{fps:20,targetFps:72,immersive:true});assert.equal(h.controller.scale,.15,'suspended time cannot complete the new observation window');
 h.drive(2000,{fps:20,targetFps:72,immersive:true});assert.ok(h.controller.scale<.15);
 h.drive(20000,{fps:20,targetFps:72,immersive:true});assert.equal(h.controller.scale,.01);
 const recoveryStart=h.trace.length;h.drive(40000,{fps:72,targetFps:72,immersive:true});
 const recovery=h.trace.slice(recoveryStart);assert.ok(recovery.length>=2);let previous=.01;
 for(let i=0;i<recovery.length;i++){assert.ok(recovery[i].scale>previous&&recovery[i].scale-previous<=.050001);if(i)assert.ok(recovery[i].time-recovery[i-1].time>=10000-1e-6);previous=recovery[i].scale;}
 assert.ok(h.controller.scale<.3,'recovery must not immediately return a headset to an excessive detail request');
 const c=new AdaptiveDetailController();c.reset(.005);for(let time=0;time<10000;time+=50)c.sample({time,frameMs:50,targetFps:72,eligible:true,immersive:true});assert.equal(c.scale,.005,'an already lower explicit seed cannot be increased by a slow-frame floor clamp');
 assert.equal(c.reset(),1);for(const value of [0,-1,1.1,NaN,Infinity])assert.throws(()=>c.reset(value),/Initial automatic detail/);
});

test('a sustained lower XR refresh holds the quality that made it feasible',()=>{
 const controller=new AdaptiveDetailController();
 controller.reset(.2);
 let time=0;
 function drive(seconds,holdRecovery){
  const end=time+seconds*1000,frameMs=1000/72;
  while(time<end){time+=frameMs;controller.sample({time,frameMs,targetFps:72,eligible:true,immersive:true,context:'aerial',minimumScale:.2,holdRecovery});}
 }
 drive(30,true);
 assert.equal(controller.scale,.2);
 drive(15,false);
 assert.ok(controller.scale>.2);
});

test('an isolated immersive screenshot-sized stall does not cut detail',()=>{
 const c=new AdaptiveDetailController();let time=0;for(let i=0;i<400;i++){const ms=i===100?500:1000/72;time+=ms;c.sample({time,frameMs:ms,targetFps:72,eligible:true,immersive:true});}assert.equal(c.scale,1);
});

test('immersive overload keeps whole-scene coarse coverage as the recovery baseline',()=>{
 const minimumScale=748652/4000000,h=harness(),options={fps:20,targetFps:90,immersive:true,minimumScale,context:'source:xr'};
 h.drive(30000,options);assert.equal(h.controller.scale,minimumScale);assert.equal(h.controller.scale*4000000,748652);assert.ok(h.trace.some(change=>change.scale<1),'budgets above the coarse baseline remain reducible');assert.ok(h.trace.every(change=>change.scale>=minimumScale));
 h.drive(12000,{...options,fps:90});assert.ok(h.controller.scale>minimumScale,'healthy recovery starts from real coverage, not an ineffective 1% request');
 const belowFloor=harness();belowFloor.controller.reset(.15);belowFloor.drive(10000,{...options,minimumScale:748652/500000});assert.equal(belowFloor.controller.scale,1,'source coverage above the authored ceiling cannot authorize detail above that ceiling');
 const desktop=harness();desktop.drive(7000,{fps:10,minimumScale:2});assert.equal(desktop.controller.scale,.75,'the headset recovery baseline does not change desktop policy');
});

test('90 Hz viewing recovers above its 750k seed despite recurring brief comfort fades',()=>{
 const c=new AdaptiveDetailController(),minimumScale=748652/4000000;c.reset(750000/4000000);
 const step=1000/90;for(let time=0;time<16000;time+=step){const paused=time>=5000&&time%5000<220;c.sample({time,frameMs:step,targetFps:90,eligible:true,immersive:true,minimumScale,paused,context:'walking:xr'});}
 assert.ok(c.scale*4000000>750000,'a 220 ms fade every five seconds must not erase all healthy recovery evidence');assert.ok(c.scale<=.287501,'recovery remains gradual');
});

test('brief pauses contribute neither frame durations nor healthy elapsed time',()=>{
 const c=new AdaptiveDetailController();c.reset(.2);let time=0;
 const sample=(duration,paused=false,frameMs=10)=>{const end=time+duration;for(;time<end;time+=10)c.sample({time,frameMs,targetFps:90,eligible:true,immersive:true,paused,context:'pause:xr'});};
 sample(8500);const fast=c.fastMs,average=c.average;assert.equal(c.scale,.2);
 sample(300,true,1000);assert.equal(c.fastMs,fast);assert.equal(c.average,average,'covered-frame intervals must not become overload evidence');
 sample(200);assert.equal(c.scale,.2,'the paused 300 ms must not complete the recovery decision window');assert.ok(c.fastMs-fast<=200,'only resumed visible intervals count');
 sample(500);assert.equal(c.scale,.25,'retained healthy evidence resumes normally');
});

test('sustained covers, ordinary ineligibility and context changes require fresh observation',()=>{
 const options={fps:90,targetFps:90,immersive:true,context:'source:xr'};
 for(const reason of ['long cover','hidden or loading','new context']){
  const h=harness();h.controller.reset(.2);h.drive(5000,options);
  h.drive(reason==='long cover'?700:220,{...options,paused:true,...(reason==='hidden or loading'?{eligible:false}:{}),...(reason==='new context'?{context:'next:xr'}:{})});
  assert.equal(h.controller.average,undefined,reason+' clears the prior observation');assert.equal(h.controller.fastMs,0);
  const resumed={...options,...(reason==='new context'?{context:'next:xr'}:{})};h.drive(8000,resumed);assert.equal(h.controller.scale,.2,reason+' cannot borrow its previous healthy window');h.drive(2000,resumed);assert.equal(h.controller.scale,.25);
 }
 const c=new AdaptiveDetailController();c.reset(.2);for(let time=0;time<5000;time+=10)c.sample({time,frameMs:10,targetFps:90,eligible:true,immersive:true});c.sample({time:NaN,frameMs:10,targetFps:90,eligible:true,immersive:true,paused:true});assert.equal(c.average,undefined,'invalid clock safety also applies during a requested pause');assert.equal(c.fastMs,0);
});

test('sporadic missed headset refreshes permit gradual recovery without requiring perfect cadence',()=>{
 for(const missPeriod of [2000,4000]){
  const c=new AdaptiveDetailController();c.reset(.1875);let time=0,nextMiss=missPeriod,frames=0;const changes=[];
  while(time<120000){let frameMs=1000/90;if(time>=nextMiss){frameMs*=2;nextMiss+=missPeriod;}time+=frameMs;const before=c.scale;c.sample({time,frameMs,targetFps:90,eligible:true,immersive:true,minimumScale:.175,context:'sporadic:xr'});if(c.scale!==before)changes.push({time,scale:c.scale});frames++;}
  const deliveredFps=frames*1000/time;assert.ok(deliveredFps>89.4&&deliveredFps<90,'the fixture is actual doubled refresh intervals, not an idealized constant average');
  assert.ok(changes.length>=2,'one missed refresh every '+missPeriod+' ms must not hold the entry ceiling indefinitely');assert.ok(changes[0].time<30000);assert.ok(c.scale>.1875&&c.scale<=1);
  let previous=.1875;for(let i=0;i<changes.length;i++){assert.ok(changes[i].scale>previous&&changes[i].scale-previous<=.050001);if(i)assert.ok(changes[i].time-changes[i-1].time>=10000-1e-6);previous=changes[i].scale;}
 }
});

test('retained immersive recovery credit cannot increase quality during sustained hold or overload',()=>{
 const c=new AdaptiveDetailController();c.reset(.2);let time=0;
 const drive=(duration,fps)=>{const end=time+duration,frameMs=1000/fps;while(time<end){time+=frameMs;c.sample({time,frameMs,targetFps:90,eligible:true,immersive:true,minimumScale:.175,context:'hold:xr'});}};
 drive(9000,90);drive(9700,90);assert.equal(c.scale,.25);const credit=c.fastMs;assert.ok(credit>8000,'healthy evidence may wait for its recovery cooldown');
 drive(600,85);assert.ok(time-c.lastChange>10000,'the cooldown has elapsed while the average is in the hold band');assert.ok(c.average>1000/90*1.02&&c.average<1000/90*1.1);assert.ok(c.fastMs>8000&&c.fastMs<credit,'hold time decays earlier credit instead of counting as new healthy evidence');assert.equal(c.slowMs,0);assert.equal(c.scale,.25,'retained credit alone may not authorize an increase in the hold band');
 drive(30000,85);assert.equal(c.scale,.25);assert.equal(c.fastMs,0,'sustained 85 FPS against 90 Hz drains retained recovery evidence');
 drive(10000,80);assert.equal(c.scale,.175,'sustained overload still reduces detail to mandatory coverage');assert.equal(c.fastMs,0);
});

test('a headset whose focus detail costs too much backs off by steps and does not swing to the coverage floor and back',()=>{
 // Coverage far below the focus budget, as in a scene with small overview
 // tiers: 90,280 of 4,000,000 against a 750,000 focus.
 const floor=90280/4000000,focus=750000/4000000;
 // A device model: frame time grows with the detail held above coverage.
 function run(msAtFloor,msAtFocus,seconds){
  const c=new AdaptiveDetailController();c.reset(focus);
  let time=0,lowest=1,raises=0,previous=c.scale;const scales=[];
  while(time<seconds*1000){
   const ms=msAtFloor+(msAtFocus-msAtFloor)*(c.scale-floor)/(focus-floor);time+=ms;
   c.sample({time,frameMs:ms,targetFps:90,eligible:true,immersive:true,minimumScale:floor,focusScale:focus,context:'north'});
   if(c.scale>previous+1e-9)raises++;
   previous=c.scale;lowest=Math.min(lowest,c.scale);scales.push(c.scale);
  }
  return {c,lowest,raises,final:c.scale,scales};
 }
 const half=floor+(focus-floor)/2;
 // Full focus is too slow (100 ms) and half of it is neither long nor
 // comfortable (60 ms): the tuner settles at half and stays there.
 const steady=run(20,100,90);
 assert.ok(Math.abs(steady.final-half)<1e-9,'half the focus detail is kept');
 assert.ok(steady.lowest>floor+1e-9,'the bare coverage floor is never shown');
 assert.equal(steady.raises,0,'detail that cannot be afforded is not taken back');
 // Full focus is too slow (80 ms) but half is comfortable (45 ms): the tuner
 // tries full detail again, and waits twice as long after each failed try.
 const retrying=run(10,80,180);
 assert.ok(retrying.lowest>=half-1e-9,'a failed retry falls back one step, not to the floor');
 assert.ok(retrying.raises>=2&&retrying.raises<=12,`retries are spaced out (${retrying.raises} raises in three minutes)`);
 assert.equal(retrying.c.xrFocusRetries,4,'the wait between retries has reached its cap');
 // A device that affords the focus detail keeps all of it.
 const fine=run(15,40,60);
 assert.equal(fine.final,focus);assert.equal(fine.c.xrFocusShare,1);
});

test('long frames while the stream catches up after a jump do not cost a headset its focus detail',()=>{
 const floor=90280/4000000,focus=750000/4000000;
 function after(holdFocus){
  const c=new AdaptiveDetailController();c.reset(focus);let time=0;
  const drive=(frames,ms,hold=false)=>{for(let i=0;i<frames;i++){time+=ms;c.sample({time,frameMs:ms,targetFps:90,eligible:true,immersive:true,minimumScale:floor,focusScale:focus,context:'north',holdFocus:hold});}};
  drive(100,40);drive(25,90,holdFocus);drive(100,40);
  return c;
 }
 assert.equal(after(true).scale,focus,'two seconds of doubled work after a teleport keep the focus detail');
 assert.equal(after(true).xrFocusShare,1);
 assert.ok(after(false).xrFocusShare<1,'the same frames at a settled budget give up a step');
});
