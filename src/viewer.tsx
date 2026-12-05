import {problemText} from './problem-text';
import {watchUnfilledText} from './unfilled-text';
import {LoadingLine} from './loading-line';
import {ViewpointStory} from './viewpoint-story';
import {LinkedDescription} from './linked-description';
import {TourIdentity,TourFooter,useTourDocumentBranding} from './tour-branding';
import {ScenePicker} from './scene-picker';
import {ViewerPerformance} from './performance-editor';
import {scenePicture} from '../shared/viewpoints.mjs';
import {tourPerformanceSettings} from '../shared/performance.mjs';
import {glassVariables} from '../shared/appearance.mjs';
import {guideStorageKey} from '../shared/onboarding.mjs';
import React,{useState,useEffect,useLayoutEffect,useRef,useCallback} from 'react';
import {createRoot} from 'react-dom/client';
import type {TourRuntime,XRSessionIssue} from './runtime';import {SceneLoading,useSceneLoading} from './scene-loading';
import type {Project,Hosting,Mode,Page,TourDestination} from './model';
import {validateProject,ProjectSchema,HostingSchema} from '../shared/project.mjs';
import {Button,Field,Stage,ControlsHelp,TouchPad,ContentModal,useMobileControls,MobileControlSetting} from './ui';
import {Icon,IconButton,InspectorSection} from './icons';
import {TourDirectory} from './tour-directory';
import {ViewerGuide,NavigationCoach} from './viewer-guide';
import {MobileTourControls,useCompactViewer} from './mobile-tour-controls';
import {NavigationDock} from './navigation-dock';
import {useFullScreen} from './viewer-fullscreen';
import {modeName,tourSections} from './tour-navigation';
import {setVisitorViewSetting,subscribeVisitorViewSettings} from './wrist-settings';
import {liveDetailLabel,loadLiveDetail,saveLiveDetail,loadStationaryDetail,loadXrComfortShield,saveStationaryDetail,saveXrComfortShield,stationaryDetailLabel,xrComfortShieldLabel} from '../shared/visitor-preferences.mjs';
import './style.css';

const homeHosting:Hosting={assetBaseUrl:'./',sceneUrls:{}};
function useImmersiveVR(){
 const [supported,setSupported]=useState(false);
 useEffect(()=>{
  const xr=window.isSecureContext?navigator.xr:undefined;
  if(!xr)return;
  let query=0;
  const check=async()=>{
   const request=++query;
   let available=false;
   try{available=await xr.isSessionSupported('immersive-vr');}catch{/* The browser may deny the capability query. */}
   if(request===query)setSupported(available);
  };
  void check();
  xr.addEventListener('devicechange',check);
  return()=>{++query;xr.removeEventListener('devicechange',check);};
 },[]);
 return supported;
}

function Viewer(){
 const mobile=useMobileControls();
 const supportsVR=useImmersiveVR();
 const compact=useCompactViewer(),[tourControls,setTourControls]=useState(false);
 useEffect(()=>{if(!compact)setTourControls(false);},[compact]);
 const [viewpointId,setViewpointId]=useState('');
 const [resumeVR,setResumeVR]=useState(false),[enteringXR,setEnteringXR]=useState(false);
 const [xrIssue,setXRIssue]=useState<XRSessionIssue|null>(null);
 const [project,setProject]=useState<Project|null>(null),[hosting,setHosting]=useState(homeHosting);
 const [rt,setRt]=useState<TourRuntime|null>(null),[sceneId,setSceneId]=useState(''),[started,setStarted]=useState(false);
 const loading=useSceneLoading(rt),ready=!!rt?.ready&&!loading;
 const [startupError,setStartupError]=useState(''),[runtimeAttempt,setRuntimeAttempt]=useState(0);
 const [status,setStatus]=useState(''),[error,setError]=useState(false),[mode,setMode]=useState<Mode>('jumps'),[pending,setPending]=useState<{mode:Mode,fraction:number}|null>(null);
 const [settings,setSettings]=useState(false),[page,setPage]=useState<Page|null>(null),[loadError,setLoadError]=useState('');
 const settingsDialog=useRef<HTMLDialogElement>(null),settingsClose=useRef<HTMLButtonElement>(null),settingsOpener=useRef<HTMLButtonElement|null>(null),pressedOutside=useRef(false);
 const [requested,setRequested]=useState<TourDestination|null>(null);
 const [captured,setCaptured]=useState(false),[guide,setGuide]=useState(false),[guideStep,setGuideStep]=useState(0),[guideSeen,setGuideSeen]=useState(true);
 const [speed,setSpeed]=useState(1),[snap,setSnap]=useState(true),[swapSticks,setSwapSticks]=useState(false),[xrFly,setXrFly]=useState(false),[muted,setMuted]=useState(false);
 const [xrComfortShield,setXrComfortShield]=useState(loadXrComfortShield);
 const [stationaryDetail,setStationaryDetail]=useState(loadStationaryDetail);
 const [liveDetail,setLiveDetail]=useState(loadLiveDetail);
 const base=new URL('./',location.href).href;
 const viewerRoot=useRef<HTMLElement>(null);
 const inHeadset=useCallback(()=>!!rt?.renderer.xr.isPresenting,[rt]);
 const fullScreen=useFullScreen(viewerRoot,{blocked:inHeadset});
 useTourDocumentBranding(project,base);
 const [scenesOpen,setScenesOpen]=useState(false);
 useEffect(()=>{
  Promise.all([
   fetch(new URL('config/tour.json',base)).then(r=>{if(!r.ok)throw Error('No tour configuration found. Check that this website includes the tour files.');return r.json();}),
   fetch(new URL('config/hosting.json',base)).then(r=>r.ok?r.json():{})
  ]).then(([p,h])=>{const parsed=ProjectSchema.parse(p) as Project;const issues=validateProject(parsed);if(issues.length)throw Error(issues.join('\n'));setProject(parsed);setHosting(HostingSchema.parse(h));setSceneId(parsed.startScene);}).catch(e=>setLoadError(tourLoadProblem(e)));
 },[]);
 const [noticeKind,setNoticeKind]=useState<'scene'|'refusal'|undefined>(undefined);
 useEffect(()=>{
  if(!rt)return;
  let timer:ReturnType<typeof setTimeout>|undefined;
  const clearRefusal=()=>{if(timer!==undefined){clearTimeout(timer);timer=undefined;setStatus('');setNoticeKind(undefined);}};
  rt.onStatus=(text,error,notice)=>{
   clearRefusal();setStatus(notice?.text??text);setError(!!error);setNoticeKind(notice?.kind);
   if(notice?.kind==='refusal')timer=setTimeout(clearRefusal,6000);
  };
  rt.onMode=next=>{clearRefusal();setMode(next);};
  rt.onScene=id=>{setSceneId(id);setRequested(value=>value?.sceneId===id?value:null);};rt.onViewpoint=setViewpointId;rt.onSpeed=setSpeed;rt.onPendingMode=(mode,fraction)=>setPending(mode?{mode,fraction}:null);rt.onPage=setPage;rt.onPointerCapture=setCaptured;setCaptured(rt.pointerCaptured);return()=>{clearTimeout(timer);rt.onPointerCapture=()=>{};rt.onStatus=()=>{};};},[rt]);
 useEffect(()=>{
  if(!rt){setXRIssue(null);return;}
  const resumed=()=>setResumeVR(false);
  setXRIssue(rt.xrSessionIssue);
  rt.onXRSessionIssue=setXRIssue;
  rt.onXRInterrupted=()=>setResumeVR(true);
  rt.renderer.xr.addEventListener('sessionstart',resumed);
  return()=>{rt.onXRSessionIssue=()=>{};rt.onXRInterrupted=()=>{};rt.renderer.xr.removeEventListener('sessionstart',resumed);};
 },[rt]);
 useEffect(()=>{if(rt)rt.speedMultiplier=speed;},[rt,speed]);
 useEffect(()=>{if(!rt)return;rt.audio.setMuted(muted);return rt.audio.subscribeMuted(setMuted);},[rt]);
 useEffect(()=>{rt?.audio.setSuspended(!started);rt?.setHomeVisible(!started);},[rt,started]);
 useEffect(()=>{
  if(!rt)return;
  rt.snap=snap;rt.swapSticks=swapSticks;rt.xrFly=xrFly;rt.xrComfortShield=xrComfortShield;rt.stationaryDetail=stationaryDetail;
  rt.liveDetail=liveDetail;
  return subscribeVisitorViewSettings(rt,()=>{
   setSnap(rt.snap);setSwapSticks(rt.swapSticks);setXrFly(rt.xrFly);
   setXrComfortShield(rt.xrComfortShield);setStationaryDetail(rt.stationaryDetail);
   setLiveDetail(rt.liveDetail);
  });
 },[rt]);
 useEffect(()=>{if(rt&&project)rt.applyPerformance(tourPerformanceSettings(project.performance));},[rt,project]);
 useEffect(()=>{if(!rt)return;const syncBlocked=()=>{if(rt.renderer.xr.isPresenting)return;rt.blocked=!started||settings||!!page||tourControls||scenesOpen;if(rt.blocked)rt.releasePointer();};syncBlocked();rt.renderer.xr.addEventListener('sessionend',syncBlocked);return()=>rt.renderer.xr.removeEventListener('sessionend',syncBlocked);},[rt,started,settings,page,tourControls,scenesOpen]);
 useLayoutEffect(()=>{
  if(!settings||!settingsDialog.current)return;
  const dialog=settingsDialog.current,opener=settingsOpener.current;
  pressedOutside.current=false;
  dialog.showModal();
  settingsClose.current?.focus({preventScroll:true});
  return()=>{dialog.close();if(opener?.isConnected)opener.focus({preventScroll:true});};
 },[settings]);
 const guideKey=guideStorageKey(project?.title||'',location.pathname);
 useEffect(()=>{if(!project)return;try{setGuideSeen(localStorage.getItem(guideKey)==='done');}catch{setGuideSeen(false);}},[guideKey,project?.title]);
 const current=project?.scenes.find(s=>s.id===sceneId);
 const selectedView=current?.viewpoints.find(v=>v.id===viewpointId);
 const emptyState=!project&&!!loadError;
 const showWelcome=!started&&(!!project||emptyState);
 useLayoutEffect(()=>{const shell=document.getElementById('tour-welcome');if(!shell||!(project||emptyState))return;shell.style.pointerEvents='none';shell.hidden=true;shell.remove();},[project,emptyState]);
 const titleImage=project?.cover||scenePicture(current);
 const begin=(guided=false)=>{if(rt&&project){setRequested(null);setStarted(true);setSettings(false);setGuide(guided);if(guided)setGuideStep(0);rt.blocked=false;rt.audio.stop();rt.audio.setSuspended(false);rt.audio.unlock();void rt.load(project,hosting,base,sceneId);}};
 const visit=(destination:TourDestination)=>{if(!rt||!project)return;setRequested(destination);setPage(null);setStarted(true);setSettings(false);rt.blocked=false;rt.project=project;rt.hosting=hosting;rt.base=base;if(rt.active?.id!==destination.sceneId)rt.audio.stop();rt.audio.setSuspended(false);rt.audio.unlock();void rt.visit(destination);};
 const goHome=useCallback(()=>{setResumeVR(false);setStarted(false);setScenesOpen(false);setSettings(false);setTourControls(false);setGuide(false);setPage(null);if(rt){rt.setHomeVisible(true);rt.blocked=true;rt.audio.setSuspended(true);}},[rt]);
 useEffect(()=>{if(!rt)return;rt.onWristHome=goHome;return()=>{rt.onWristHome=undefined;};},[rt,goHome]);
useEffect(()=>{if(rt&&project)rt.setTour(project,hosting,base);},[rt,project,hosting,base]);
useEffect(()=>{if(!rt||!project)return;rt.onXRHomeEnter=(sceneId?:string)=>{setRequested(null);setStarted(true);setSettings(false);setGuide(false);rt.blocked=false;rt.audio.stop();rt.audio.setSuspended(false);rt.audio.unlock();void rt.load(project,hosting,base,sceneId||project.startScene);};return()=>{rt.onXRHomeEnter=undefined;};},[rt,project,hosting,base]);
 // A runtime that replaced one whose graphics device was lost (ui.tsx Stage) reopens the visitor's scene where they
 // were. Only such a runtime has a resumeSceneId. An open 3D object closes: its view belonged to the lost renderer.
 useEffect(()=>{if(!rt?.resumeSceneId)return;setPage(value=>value?.objectSog!==undefined?null:value);if(started)void rt.resumeTour();},[rt]);
 const closeGuide=()=>{setGuide(false);setGuideSeen(true);try{localStorage.setItem(guideKey,'done');}catch{}};
 const openGuide=()=>{rt?.releasePointer();setSettings(false);setGuideStep(0);setGuide(true);};
 const openSettings=(opener:HTMLButtonElement)=>{rt?.releasePointer();settingsOpener.current=opener;setSettings(true);};
 const [reel,setReel]=useState(false);
 useEffect(()=>setReel(false),[sceneId,started,settings,page,tourControls,scenesOpen,guide]);
 const [rowDown,setRowDown]=useState(false);
 useLayoutEffect(()=>{if(!compact||ready||guide)setRowDown(false);},[compact,sceneId,ready,guide]);
 const lowerRow=(pointerType:string)=>{
  if(!compact||guide||(pointerType!=='touch'&&pointerType!=='pen'))return;
  if(document.activeElement?.matches('#movement-and-views :focus-visible'))return;
  setRowDown(true);setReel(false);
 };
 const toggleRow=()=>{if(!guide){setReel(false);setRowDown(!rowDown);}};
 const scenePicker=project&&current&&<ScenePicker project={project} scene={current} base={base} compact={compact} open={scenesOpen} onOpenChange={setScenesOpen} onScene={id=>{setRequested(null);void rt?.selectScene(id);}}/>;
 return <main ref={viewerRoot} onPointerDownCapture={event=>{if(event.target===rt?.renderer.domElement)lowerRow(event.pointerType);}} className={'viewer '+(compact?'viewer-compact ':'')+(mobile.enabled?'viewer-touch ':'')+(captured?'cursor-captured':'cursor-free')} style={glassVariables(project?.appearance) as React.CSSProperties}><Stage onReady={value=>{value?.setHomeVisible(!started);setRt(value);}} onError={setStartupError} retryKey={runtimeAttempt} recoveryOverlay={started}/>{started&&<SceneLoading runtime={rt}/>}
  {showWelcome?<section className="title-screen">
   <div className="title-art title-backdrop" role="img" aria-label="Tour cover" style={titleImage?{backgroundImage:'url('+new URL(titleImage,base).href+')'}:undefined}>{!titleImage&&<><div className="orb orb-one"/><div className="orb orb-two"/><div className="orbit"/></>}</div>
   <div className="title-copy">{project&&<TourIdentity project={project} base={base}/>}<h1>{project?.title||(emptyState?'A new perspective.':'')}</h1><p className="lead"><LinkedDescription text={project?.description||(emptyState?'Explore places as if you were there.':'')}/></p>
    {loadError?<div className="notice error">{loadError}<p><button onClick={()=>location.reload()}>Retry loading tour</button></p></div>:<>
     <Field label="Start exploring"><select value={sceneId} onChange={e=>setSceneId(e.target.value)}>{project?.scenes.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
     <div className="actions"><button className="primary" disabled={!rt||!project} aria-describedby={startupError?'viewer-startup-error':undefined} onClick={()=>begin()}><Icon name="image_arrow_up"/>Enter tour</button><IconButton icon="settings" label="Settings" aria-haspopup="dialog" aria-expanded={settings} onClick={event=>openSettings(event.currentTarget)}>Settings</IconButton>{fullScreen.available&&<IconButton icon={fullScreen.icon} label={fullScreen.label} aria-pressed={fullScreen.active} onClick={fullScreen.toggle}>{fullScreen.label}</IconButton>}{supportsVR&&<button disabled={!rt||!project||enteringXR} title="Open this tour in your headset" onClick={()=>{if(!rt)return;setEnteringXR(true);void rt.enterXR().finally(()=>setEnteringXR(false));}}><Icon name="head_mounted_device"/>{enteringXR?'Starting VR…':'Enter VR'}</button>}</div>
     {!rt&&!startupError&&<LoadingLine className="viewer-startup-status" label="Preparing 3D viewer…"/>}
     {startupError&&<div className="viewer-startup-error" id="viewer-startup-error" role="alert"><Icon name="error" size={18}/><span>{/webgl|graphics context/i.test(startupError)?'WebGL is unavailable. Open this tour on a device and browser that support WebGL 2.':runtimeAttempt>0?'The viewer still could not load. Reload this tour to try again.':'The 3D viewer could not load. Retry to load it again.'}</span><Button onClick={()=>{if(runtimeAttempt>0)location.reload();else{setStartupError('');setRuntimeAttempt(value=>value+1);}}}>{runtimeAttempt>0?'Reload tour':'Retry 3D viewer'}</Button></div>}
     {!guideSeen&&<div className="guide-invitation"><Icon name="help" size={26}/><div><strong>New to exploring in 3D?</strong><p>A short guide will help you find your way.</p><button disabled={!rt||!project} onClick={()=>begin(true)}>Show me around<Icon name="chevron_right" size={18}/></button></div></div>}
    </>}
    <InspectorSection title="Controls help" icon="help"><ControlsHelp/></InspectorSection>{project&&<TourFooter project={project}/>}
   </div>
   <div className="title-side">{project&&!loadError&&<TourDirectory project={project} base={base} disabled={!rt} onVisit={visit}/>}</div>
  </section>:started?<>
   {resumeVR&&supportsVR&&!xrIssue&&<div className="xr-resume" role="group" aria-label="VR session ended">
    <button className="primary" onClick={()=>void rt?.enterXR()}><Icon name="head_mounted_device"/>Resume VR</button>
    <IconButton icon="close" label="Continue in browser" onClick={()=>setResumeVR(false)}/>
   </div>}
   {compact?project&&!page&&<MobileTourControls project={project} open={tourControls} onOpen={()=>{rt?.releasePointer();setTourControls(true);}} onClose={()=>setTourControls(false)} scenePicker={scenePicker} fullScreen={fullScreen.available?fullScreen:undefined} onHome={goHome} onHelp={openGuide} onSettings={openSettings} onXR={supportsVR?()=>void rt?.enterXR():undefined}/>:<>
   <header className="viewer-header">
    <nav className="scene-picker-nav" aria-label="Tour navigation">{scenePicker}</nav>
    <nav className="viewer-tools" aria-label="Tour tools">
     <IconButton icon="home" label="Home" onClick={goHome}/>
     <IconButton icon="settings" label={tourSections.options} data-guide="settings" aria-haspopup="dialog" aria-expanded={settings} onClick={event=>openSettings(event.currentTarget)}/>
     {fullScreen.available&&<IconButton icon={fullScreen.icon} label={fullScreen.label} aria-pressed={fullScreen.active} onClick={fullScreen.toggle}/>}
     {supportsVR&&<IconButton icon="head_mounted_device" label="Enter VR" onClick={()=>void rt?.enterXR()}>Enter VR</IconButton>}
    </nav>
   </header>
   </>}
   {current&&ready&&!page&&!tourControls&&(!compact||!scenesOpen)&&<NavigationDock scene={current} view={selectedView} mode={mode} pending={pending} base={base} compact={compact} down={compact&&rowDown} guide={guide} onToggle={toggleRow} reel={reel} onReel={setReel} onMode={m=>rt?.setMode(m)} onView={id=>rt?.jump(id)}/>}
   {project&&<ViewpointStory initiallyCollapsed={compact} hidden={settings||!!page||guide||tourControls||scenesOpen} project={project} scene={current} view={selectedView} runtime={rt} base={base}/>}
   <TouchPad onMoveStart={lowerRow} runtime={rt} enabled={mobile.enabled&&!settings&&!page&&!guide&&!tourControls&&!scenesOpen&&!reel} mode={mode}/>
   {!compact&&!settings&&!page&&!guide&&<NavigationCoach mode={mode} captured={captured} ready={ready} onCapture={()=>{void rt?.capturePointer();}} onGuide={openGuide}/>}
   {guide&&!settings&&!page&&ready&&<ViewerGuide mode={mode} touch={mobile.enabled} captured={captured} step={guideStep} onStep={setGuideStep} onCapture={()=>{void rt?.capturePointer();}} onClose={closeGuide}/>}
  </>:null}
  {!started&&xrIssue&&<div role="alert" className="status error title-xr-alert"><Icon name="error"/><span>{xrIssue.message}</span>
   <Button onClick={()=>void rt?.retryXRSession()}><Icon name="refresh"/>{xrIssue.action==='exit'?'Retry exit VR':'Retry VR'}</Button>
   <IconButton icon="close" label="Dismiss VR message" onClick={()=>{setResumeVR(false);rt?.dismissXRSessionIssue();}}/>
  </div>}
  {started&&!loading&&(xrIssue&&!(error&&status)?<div role="alert" className="status error"><Icon name="error"/><span>{xrIssue.message}</span>
   <Button onClick={()=>void rt?.retryXRSession()}><Icon name="refresh"/>{xrIssue.action==='exit'?'Retry exit VR':'Retry VR'}</Button>
   <IconButton icon="close" label="Dismiss VR message" onClick={()=>{setResumeVR(false);rt?.dismissXRSessionIssue();}}/>
  </div>:status?<div role={noticeKind==='scene'?'alert':'status'} className={'status '+(error?'error':'')} data-scene-failure={noticeKind==='scene'||undefined}><Icon name={error||noticeKind==='refusal'?'error':'schedule'}/><span>{status}</span>{noticeKind==='scene'&&<Button onClick={()=>requested?void rt?.visit(requested):void rt?.selectScene(sceneId)}><Icon name="refresh"/>Try again</Button>}</div>:pending&&<div role="status" className="status"><Icon name="schedule"/>{'Getting '+modeName[pending.mode]+' ready · '+Math.round(pending.fraction*100)+'%'}</div>)}
  {settings&&<dialog ref={settingsDialog} className="viewer-settings-dialog" aria-labelledby="viewer-settings-heading"
   onCancel={event=>{event.preventDefault();setSettings(false);}}
   onPointerDown={event=>{pressedOutside.current=event.button===0&&event.target===event.currentTarget;}}
   onClick={event=>{if(pressedOutside.current&&event.target===event.currentTarget)setSettings(false);pressedOutside.current=false;}}>
   <section className="settings floating"><header><h3 id="viewer-settings-heading"><Icon name="settings"/>Viewing settings</h3><IconButton ref={settingsClose} icon="close" label="Close settings" onClick={()=>setSettings(false)}/></header>
   <InspectorSection title={tourSections.move} icon="directions_walk" defaultOpen className="settings-group">
    <Field label={'Movement speed · '+speed+'×'}><input aria-label="Movement speed multiplier" type="range" min=".25" max="4" step=".25" value={speed} onChange={e=>{const n=Number(e.target.value);setSpeed(n);if(rt)rt.speedMultiplier=n;}}/></Field>
    <MobileControlSetting value={mobile.choice} onChange={mobile.setChoice}/>
   </InspectorSection>
   <InspectorSection title="Display" icon="tune" defaultOpen className="settings-group">
    <label className="check"><input type="checkbox" checked={liveDetail} onChange={e=>{const next=e.target.checked;if(rt)setVisitorViewSetting(rt,'liveDetail',next);else{saveLiveDetail(next);setLiveDetail(next);}}}/>{liveDetailLabel}</label>
    <label className="check"><input type="checkbox" checked={stationaryDetail} onChange={e=>{const next=e.target.checked;if(rt)setVisitorViewSetting(rt,'stationaryDetail',next);else{saveStationaryDetail(next);setStationaryDetail(next);}}}/>{stationaryDetailLabel}</label>
    <p className="muted">Lets detail increase while the view is still, on desktop and in VR.</p>
    <ViewerPerformance project={project} runtime={rt}/>
   </InspectorSection>
   <InspectorSection title="Audio" icon={muted?'volume_off':'volume_up'} className="settings-group"><label className="check"><input type="checkbox" checked={muted} onChange={e=>{setMuted(e.target.checked);rt?.audio.setMuted(e.target.checked);}}/>Mute audio</label></InspectorSection>
   {supportsVR&&<InspectorSection title="VR controls" icon="head_mounted_device" className="settings-group">
    <Field label="VR turning"><select value={snap?'snap':'smooth'} onChange={e=>{const next=e.target.value==='snap';if(rt)setVisitorViewSetting(rt,'snap',next);else setSnap(next);}}><option value="snap">Snap · 30°</option><option value="smooth">Smooth</option></select></Field>
    <label className="check"><input type="checkbox" checked={swapSticks} onChange={e=>{if(rt)setVisitorViewSetting(rt,'swapSticks',e.target.checked);else setSwapSticks(e.target.checked);}}/>Swap movement thumbsticks</label>
    <Field label="VR view transitions"><select value={xrFly?'fly':'fade'} onChange={e=>{const next=e.target.value==='fly';if(rt)setVisitorViewSetting(rt,'xrFly',next);else setXrFly(next);}}><option value="fade">Fade</option><option value="fly">Fly</option></select></Field>
    <label className="check"><input type="checkbox" checked={xrComfortShield} onChange={e=>{const next=e.target.checked;if(rt)setVisitorViewSetting(rt,'xrComfortShield',next);else{saveXrComfortShield(next);setXrComfortShield(next);}}}/>{xrComfortShieldLabel}</label>
    <p className="muted">Softly darkens the edges of your view during continuous movement in VR.</p>
    <p className="muted">Hold a trigger to aim, release to teleport. Grip, the wrist hamburger, or the left controller Menu button (when supported) toggles the tour menu. In Free fly mode, one stick moves and the other lifts and turns.</p>
   </InspectorSection>}
   <InspectorSection title="Controls help" icon="help" className="settings-group"><button onClick={()=>started?openGuide():begin(true)} disabled={!rt||!project}><Icon name="help"/>Show me around</button><ControlsHelp/></InspectorSection>
   </section>
  </dialog>}
  {page&&<ContentModal page={page} base={base} runtime={rt} onClose={()=>setPage(null)}/>}
 </main>;
}

/** Why the tour did not load, in words a visitor can act on: no raw "TypeError: Failed to fetch" or schema dump. */
function tourLoadProblem(error:unknown){
 if(error instanceof TypeError)return 'The tour could not load. Check your connection and try again.';
 if((error as {name?:string})?.name==='ZodError'||error instanceof SyntaxError)return 'This tour’s settings could not be read. Ask the tour’s author to publish it again.';
 return problemText(error,'The tour could not load. Check your connection and try again.');
}
// Development builds (and so every browser check) fail on a {placeholder}, undefined or NaN reaching the screen.
if(import.meta.env.DEV)watchUnfilledText();
createRoot(document.getElementById('root')!).render(<Viewer/>);
