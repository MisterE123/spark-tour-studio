/**
 * Conservative, device-local detail feedback. Frame cadence is deliberately
 * sampled only while a scene is visible; network duration is never an input.
 */
export class AdaptiveDetailController {
 constructor(){this.scale=1;this.context='';this.resetHistory();}
 reset(initialScale=1){if(!Number.isFinite(initialScale)||initialScale<=0||initialScale>1)throw Error('Initial automatic detail scale must be greater than zero and at most one.');this.context='';this.resetHistory();this.scale=initialScale;return this.scale;}
 resetHistory(){this.lastChange=-Infinity;this.rejectedDesktopTrial=undefined;this.desktopGain=undefined;this.xrFocusShare=1;this.xrFocusRetries=0;this.xrFocusRaisedAt=-Infinity;this.interrupt();}
 /** Whether any of the headset's focus detail is being withheld. */
 get xrFocusReleased(){return this.xrFocusShare<1;}
 /** The scale a headset holds: the coverage floor plus the share of the focus detail still allowed. */
 xrRetainedScale(floor,focusFloor){return floor+Math.max(0,focusFloor-floor)*this.xrFocusShare;}
 /** The scale last confirmed by measurement: a trial in progress has not earned its cut yet. */
 get settledScale(){return this.desktopTrial?.scale??this.scale;}
 /** Break frame continuity while preserving accepted detail and prior trial results. */
 interrupt(){this.lastTime=undefined;this.clearObservation();}
 clearObservation(){
  this.restartSettling();
  this.recentFrames=[];
  this.pauseMs=0;this.wasPaused=false;this.pauseExpired=false;
 }
 restartSettling(){
  this.cancelDesktopTrial();
  this.settledSince=undefined;this.average=undefined;
  this.slowMs=0;this.fastMs=0;
  this.focusPressureMs=0;this.focusRecoveryMs=0;
  this.resetDesktopWindow();
 }
 cancelDesktopTrial(){
  if(!this.desktopTrial)return;
  this.scale=this.desktopTrial.scale;
  this.desktopTrial=undefined;
 }
 /** `eligible` excludes hidden/loading/tracking loss. `paused` only holds a
  * short visible comfort fade; its intervals are not performance evidence.
  * @param {{time:number,frameMs:number,targetFps:number,eligible:boolean,context?:string,immersive?:boolean,minimumScale?:number,focusScale?:number,paused?:boolean,shownSplats?:number,budgetSplats?:number,holdRecovery?:boolean,holdFocus?:boolean}} sample
  * `budgetSplats` is the count the current scale allows; `shownSplats` may still be streaming toward it.
  * `holdFocus` marks frames drawn while the stream catches up after a jump: they do not count towards giving up a headset's focus detail. */
 sample({time,frameMs,targetFps,eligible,context='',immersive=false,minimumScale=0,focusScale=minimumScale,paused=false,shownSplats,budgetSplats,holdRecovery=false,holdFocus=false}){
  if(context!==this.context){this.context=context;this.resetHistory();}
  const elapsed=this.lastTime===undefined?0:time-this.lastTime;this.lastTime=time;
  // A hidden/ineligible view, breakpoint-sized gap or invalid clock restarts
  // observation. Repeated visible frames up to five seconds can be genuine
  // low-end rendering; rejecting every interval over one second prevented
  // those devices from ever reducing their detail.
  if(![time,frameMs,targetFps,elapsed,minimumScale,focusScale].every(Number.isFinite)||targetFps<1||frameMs<=0||frameMs>5000||elapsed<0||elapsed>5000||minimumScale<0){this.interrupt();return this.scale;}
  // The selector supplies the minimum geometry for the current coverage policy.
  const floor=immersive?Math.min(1,minimumScale):0;
  if(this.scale<floor){this.scale=floor;this.clearObservation();}
  if(!eligible){this.interrupt();return this.scale;}
  // A frame duration can begin while tracking, visibility or loading excluded
  // the scene. The first eligible timestamp only establishes the new clock.
  if(elapsed===0)return this.scale;
  if(paused||this.wasPaused){
   this.pauseMs+=elapsed;
   // Retain evidence only for a brief fade. A persistent cover is ordinary
   // ineligibility and must earn a fresh observation window after it ends.
   if(this.pauseExpired||this.pauseMs>500){this.clearObservation();this.wasPaused=paused;this.pauseExpired=paused;return this.scale;}
   if(this.settledSince!==undefined)this.settledSince+=elapsed;
   if(Number.isFinite(this.lastChange))this.lastChange+=elapsed;
   this.wasPaused=paused;if(!paused)this.pauseMs=0;
   return this.scale;
  }
  this.recentFrames.push(frameMs);if(this.recentFrames.length>3)this.recentFrames.shift();
  // A single screenshot/readback stall is not low steady cadence. Three
  // comparable slow intervals establish real low cadence, including sub-1-FPS
  // operation and variable intervals on either side of the 250 ms threshold.
  const minimum=Math.min(...this.recentFrames),maximum=Math.max(...this.recentFrames),slowCadence=this.recentFrames.length===3&&minimum>=150&&maximum/minimum<=2.5;
  if((frameMs>250||elapsed>1000)&&!slowCadence){this.restartSettling();return this.scale;}
  if(this.settledSince===undefined){this.settledSince=time;this.average=frameMs;return this.scale;}
  this.average+=(frameMs-this.average)*(1-Math.exp(-Math.min(elapsed,250)/500));
  // A headset must shed sustained overload promptly: waiting six seconds per
  // decision and stopping at a quarter of a desktop budget can leave millions
  // of splats at a persistently uncomfortable cadence. Tracking loss and
  // isolated long gaps still reset observation.
  if(time-this.settledSince<(immersive?1000:4000))return this.scale;
  const budget=1000/targetFps;
  // Even a confirmed very slow frame contributes at most one second. A single
  // interval must not satisfy the whole decision window by itself.
  const observed=Math.min(elapsed,1000);
  return immersive
   ?this.sampleImmersive(time,frameMs,observed,budget,floor,Math.max(floor,Math.min(1,focusScale)),holdRecovery,holdFocus)
   :this.sampleDesktop(time,frameMs,observed,budget,shownSplats,budgetSplats);
 }
 sampleImmersive(time,frameMs,observed,budget,floor,focusFloor,holdRecovery,holdFocus){
  const healthy=this.average<budget*1.02;
  if(this.average>budget*1.1){this.slowMs+=observed;this.fastMs=0;}
  else if(healthy){this.fastMs+=observed;this.slowMs=0;}
  // One missed headset refresh can briefly move the average into the hold
  // band. Decay earlier healthy evidence there instead of requiring eight
  // uninterrupted seconds; sustained hold cadence still drains that credit.
  else{this.slowMs=0;this.fastMs=Math.max(0,this.fastMs-observed);}
  let next=this.scale;
  // Persistent long intervals give up focus detail a step at a time: half of
  // what is held, then the rest. Dropping all of it at once and taking all
  // of it back once frames were short again made a scene whose coverage
  // floor is far below its focus budget swing between a bare overview and
  // full detail every few seconds. A single slow upload must not drain the
  // reserve. Once the long intervals pass, half the range returns per
  // decision, even on a headset below display cadence.
  const limit=Math.max(70,5*budget),longFrames=this.average>limit;
  if(focusFloor>floor){
   this.focusPressureMs=!holdFocus&&longFrames&&frameMs>limit?this.focusPressureMs+observed:0;
   this.focusRecoveryMs=this.xrFocusShare<1&&this.average<limit*.75&&frameMs<limit
    ?this.focusRecoveryMs+observed:0;
   if(this.focusPressureMs>=1000){
    // Detail that had just been given back and could not be kept waits
    // twice as long before the next try, up to about a minute.
    if(time-this.xrFocusRaisedAt<20000)this.xrFocusRetries=Math.min(4,this.xrFocusRetries+1);
    this.xrFocusShare=this.xrFocusShare>.3?this.xrFocusShare/2:0;
    this.focusPressureMs=0;this.focusRecoveryMs=0;
   }else if(this.focusRecoveryMs>=3500*2**this.xrFocusRetries){
    this.xrFocusShare=Math.min(1,this.xrFocusShare+.5);
    this.xrFocusRaisedAt=time;this.focusRecoveryMs=0;
   }else if(this.xrFocusRetries>0&&this.xrFocusShare===1&&time-this.xrFocusRaisedAt>=60000){
    // Full detail that has held for a minute earns back a shorter wait.
    this.xrFocusRetries--;this.xrFocusRaisedAt=time;
   }
  }
  const retained=this.xrRetainedScale(floor,focusFloor);
  if(!holdRecovery&&!longFrames&&this.scale<retained&&time-this.lastChange>=1500){
   // A scene with costly whole-scene coverage may enter at its coarse floor.
   // Admit focus detail over two decisions once tracked timing is available.
   next=Math.min(retained,this.scale+(retained-floor)/2);
  }else if(this.slowMs>=500&&time-this.lastChange>=1500){
   const lower=Math.max(retained,.01,this.scale*(this.average>budget*1.75?.5:.75));
   next=Math.min(this.scale,lower);
  }
  else if(!holdRecovery&&healthy&&this.fastMs>=8000&&time-this.lastChange>=10000)next=Math.min(1,this.scale+.05);
  if(next!==this.scale){const reduced=next<this.scale;this.scale=next;this.lastChange=time;this.slowMs=0;this.fastMs=0;if(reduced)this.settledSince=time;}
  return this.scale;
 }
 sampleDesktop(time,frameMs,observed,budget,shownSplats,budgetSplats){
  const trial=this.desktopTrial,rejected=this.rejectedDesktopTrial;
  const slow=this.average>budget*1.2,healthy=this.average<budget*1.05;
  const changed=!rejected||Math.abs(this.average-rejected.frameMs)>=Math.max(rejected.frameMs*.2,2)||
   (shownSplats!==undefined&&rejected.shownSplats!==undefined&&Math.abs(shownSplats-rejected.shownSplats)>=Math.max(rejected.shownSplats*.25,1));
  this.fastMs=!trial&&healthy?this.fastMs+observed:0;
  if(trial||(slow&&changed&&this.scale>.25)){
   if(this.desktopFrames===0)this.desktopShownStart=shownSplats;
   this.desktopFrameSum+=frameMs;
   this.desktopFrames++;
   this.desktopObservedMs+=observed;
  }else this.resetDesktopWindow();
  if(this.desktopObservedMs>=2000&&time-this.lastChange>=5000){
   const mean=this.desktopFrameSum/this.desktopFrames,start=this.desktopShownStart;
   // Frame times before and after a cut compare one workload with a smaller
   // one only if nothing else changed it. While a scene is still streaming
   // in, every window draws more than the last, and a cut graded then looks
   // useless however much it would save. Wait for a steady count.
   if(shownSplats!==undefined&&start!==undefined&&Math.abs(shownSplats-start)>Math.max(start*.05,1)){this.resetDesktopWindow();return this.scale;}
   // What a cut is measured against is the count drawn, where it is known,
   // and otherwise the scale that asks for it.
   const drawn=shownSplats??this.scale;
   const removed=trial?(trial.drawn-drawn)/trial.drawn:0;
   if(trial&&removed<-.05){
    // More is drawn than before the cut, so the scene grew underneath the
    // trial. Withdraw it without a verdict and try again from this count.
    this.cancelDesktopTrial();
    this.lastChange=time;
    this.settledSince=time;
   }else if(trial){
    // A cut of a quarter should buy at least 10% and 2 ms in delivered
    // frame time, and a cut that removed less is asked for less.
    const gained=trial.frameMs-mean;
    if(gained<Math.max(trial.frameMs*Math.min(.1,.4*removed),2)){
     this.rejectedDesktopTrial=trial;
     this.desktopGain=undefined;
     this.cancelDesktopTrial();
     this.lastChange=time;
     this.settledSince=time;
    }else{
     // An accepted cut measures what detail costs on this device: frame
     // time gained for each splat no longer drawn.
     this.desktopGain={perDrawn:gained/(trial.drawn-drawn),counted:shownSplats!==undefined};
     this.desktopTrial=undefined;
    }
   }else{
    this.desktopTrial={scale:this.scale,frameMs:mean,shownSplats,drawn};
    this.rejectedDesktopTrial=undefined;
    // A scene smaller than its budget, or still streaming toward it, draws
    // less than the budget allows, and a cut that stays above what is drawn
    // removes nothing. Cut from the drawn count instead. Selection always
    // lands a little under its budget, which is not such a shortfall.
    const filled=shownSplats!==undefined&&budgetSplats>0?shownSplats/budgetSplats:1;
    const from=this.scale*(filled<.9?filled:1);
    // The first cut is a fixed step. Later cuts are sized from the measured
    // gain, so a device far from its target reaches a sustainable budget in
    // two decisions instead of spending most of a minute at a low frame rate.
    const gain=this.desktopGain,known=gain&&gain.perDrawn>0&&gain.counted===(shownSplats!==undefined);
    const needed=known?Math.min(1,Math.max(0,(mean-budget*1.1)/gain.perDrawn/drawn)):0;
    this.scale=Math.max(.25,from*Math.min(.75,1-needed));
    this.lastChange=time;
    this.settledSince=time;
   }
   this.resetDesktopWindow();
  }
  if(!trial&&healthy&&this.fastMs>=6000&&time-this.lastChange>=6000&&this.scale<1){
   this.scale=Math.min(1,this.scale+.1);
   this.rejectedDesktopTrial=undefined;
   this.lastChange=time;
   this.fastMs=0;
  }
  return this.scale;
 }
 resetDesktopWindow(){this.desktopFrameSum=0;this.desktopFrames=0;this.desktopObservedMs=0;this.desktopShownStart=undefined;}
}
