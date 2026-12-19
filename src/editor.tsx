import {WorkspaceLinks,useWorkspaceHistory,Jump,type Destination} from './workspace-history';
import {ConfirmFirstView} from './view-order';
import {placeView,orderedViews} from '../shared/view-order.mjs';
import {ViewportControls} from './viewport-controls';
import {useNumberDrag,numberEditGroup} from './number-drag';
import {MeasureTool,useMeasureSettings} from './measure-tool';
import {pickBubble} from './surface-pick';
import {watchUnfilledText} from './unfilled-text';
import {modeOrder,orderedModes} from './tour-navigation';
import {BrandEditor} from './brand-editor';
import {isRadReference,isSogsReference,splatSourceLabel} from '../shared/splat-format.mjs';
import {walkingSettings} from '../shared/navigation-settings.mjs';
import {InterfaceGlass,BubbleStyleEditor,withBubbleStyle} from './bubble-style';
import {rememberColor} from '../shared/project-colors.mjs';
import {ProjectBubbleSettings,SceneBubbleSettingsEditor} from './bubble-settings';
import {BaseSpeedSettings,SceneNavigationSettings} from './navigation-settings';
import {ViewpointStory} from './viewpoint-story';
import {CollisionEditor,duplicateShape} from './collision-editor';
import {CollisionJob} from './collision-job';
import {CollisionAuthoringSchema} from '../shared/collision-selection.mjs';
import {GitPanel} from './git-panel';
import {EditorPublishing,readSavedPublishStatus} from './editor-publishing';

import {HostedSceneForm,NewSceneDialog} from './new-scene-dialog';
import {BackgroundEditor} from './background-editor';
import {PerformanceEditor,type PerformanceEditorSession} from './performance-editor';
import {SceneRadixPerformanceControls} from './radix-performance-editor';
import {FramePerformancePanel} from './frame-performance-panel';
import {sceneThumbnail} from '../shared/viewpoints.mjs';
import {tourPerformanceSettings} from '../shared/performance.mjs';
import {glassVariables} from '../shared/appearance.mjs';
import React,{useState,useEffect,useRef,useSyncExternalStore,useCallback} from 'react';import {createRoot} from 'react-dom/client';
import type {TourRuntime} from './runtime';import {SceneLoading,useSceneLoading,useSceneRenderIssue} from './scene-loading';import {SceneUnavailable} from './scene-unavailable';import {radixSourceIssue} from '../shared/radix-source.mjs';import type {ImportJob,ImportQueueState,ObjectImportTarget,Project,Hosting,TourScene,Mode,Page,RecoverySnapshot,SceneImportKind,SogConversionFormat,Snapshot,SogsImportOptions,Transform,Vec3,Viewpoint} from './model';import {uid,emptyTransform} from './model';
import {blankProject,newScene,validateProject,renderPage,ProjectSchema,HostingSchema} from '../shared/project.mjs';
import './style.css';
import {StatusLogDialog,type StatusHistorySelection} from './status-log-dialog';
import {createStatusLog} from '../shared/status-log.mjs';
import {createImportStatusLogs} from './editor-imports';
import './editor-workflow.css';
import './inspector.css';
import './editor-navigation.css';
import {Icon,IconButton,InspectorSection,InspectorAction,InspectorHelp} from './icons';
import {EditorMenus} from './editor-menus';
import {ProjectFolderLine,RecentProjectsList,recentMenuItems,recentText,useRecentProjects,useWindowTitle} from './recent-projects';
import {EditorHelp,type HelpTopic} from './editor-help';
import {appVersion} from './version';
import {studioBuild} from './studio-build';
import {ObjectBrowser} from './object-browser';
import {DeleteSceneDialog,SceneFilesLine,focusSceneRow,replacePercent,useSceneFiles,type SceneActions} from './scene-list';
import {assetText} from './asset-text';
import {LoadingLine,LoadingRing} from './loading-line';
import {problemText} from './problem-text';
import {moveScene} from '../shared/authoring.mjs';
import {useAssetManager,flashAssetPlace} from './asset-manager';
import type {AssetPlace} from '../shared/assets.mjs';
import {AssetsTabContent} from './asset-list';
import {useEditorLayout} from './editor-layout';
import {RichTextEditor} from './rich-text-editor';
import {AssetField,AssetFieldContext} from './asset-field';
import {StereoPreviewField,ViewStereoField,sceneIn,sideBySidePicture,takesCapture,viewTakesCapture,type StereoNote} from './stereo-preview-field';
import {isCapturedPreview} from '../shared/stereo-preview.mjs';
import {bubbleLabel,bubbleType} from '../shared/bubbles.mjs';

import {AudioEditor} from './audio-editor';
import {createEditorOperations,EditorImportContext,EditorImportTargetContext,type EditorImportTransaction,type EditorImportTarget} from './editor-imports';
import {ViewpointEditor} from './viewpoint-editor';
import {deleteScene,deleteViewpoint,duplicateScene,duplicateViewpoint,duplicateBubble,addContentBubble,ensureBubbleContent,setBubbleType,copyBubbleContent,removeBubble,renameBubble,applyQueuedImport,setSceneSource} from '../shared/authoring.mjs';
import {Button,Field,Vector,TransformForm,Stage,ControlsHelp,TouchPad,ContentModal,useMobileControls,MobileControlSetting} from './ui';
const publishSignalDelay=1500;
const placeBubbleHint='Click a surface to place a bubble. Press Esc to cancel.';
// The import queue's rows (specs/state-audit.md): a state a person reads, and a line that is never empty while the job
// waits or starts, before the desktop's first progress report.
const importStateName:Record<string,string>={queued:'waiting',running:'importing',completed:'imported',failed:'failed',cancelled:'cancelled'};
const importLine=(job:ImportJob)=>job.error?problemText(job.error):job.progress||(job.state==='running'?'Starting the import…':job.state==='queued'?'Waits for the imports before it.':job.state==='cancelled'?'Cancelled.':'');
const homeHosting:Hosting={assetBaseUrl:'./',sceneUrls:{}};
const modeName:Record<Mode,string>={jumps:'Viewpoints',fly:'Free fly',explore:'Walk'};
const singleSogHelp='Best for compact scenes. One .sog contains all textures and is easy to move or share. Visitors load every splat before exploring. A lower detail budget cannot remove splats from a single-file scene. The file limit is 2 GB. Memory limits may be lower on phones and headsets.';
function Editor(){useNumberDrag();const mobile=useMobileControls(),panels=useEditorLayout();
 const [browserScope,setBrowserScope]=useState<'scenes'|'views'|'bubbles'|'assets'>('scenes'),[preferences,setPreferences]=useState(false),[help,setHelp]=useState<HelpTopic|null>(null);const [navMode,setNavMode]=useState<Mode>('jumps');
 const [project,setProject]=useState<Project>(blankProject() as Project),[hosting,setHostingState]=useState<Hosting>(homeHosting),[base,setBase]=useState(location.href),[path,setPath]=useState(''),[sceneId,setSceneId]=useState(''),[tab,setTab]=useState('scene'),[hotspotId,setHotspotId]=useState(''),[rt,setRt]=useState<TourRuntime|null>(null),[status,setStatusText]=useState('Create or open a project to begin.'),[operationBusy,setBusy]=useState(false),[preview,setPreview]=useState(false),[showWire,setShowWire]=useState(false),[modal,setModal]=useState<Page|null>(null),[validation,setValidation]=useState<string[]|null>(null),[dirty,setDirtyState]=useState(false),[recovery,setRecovery]=useState<RecoverySnapshot|null>(null);
 const [editorLog]=useState(()=>{const log=createStatusLog();log.append(status);return log;});
 const [importLogs]=useState(createImportStatusLogs),[statusHistory,setStatusHistory]=useState<StatusHistorySelection|null>(null);
 const statusRef=useRef(status);statusRef.current=status;
 // A failure the status bar still shows is replaced once the same work succeeds, so it never outlives its cause.
 const settled=(failure:string,success:string)=>{if(statusRef.current.startsWith(failure))setStatus(success);};
 const setStatus=useCallback((message:string)=>{editorLog.append(message);statusRef.current=message;setStatusText(message);},[editorLog]);
 const [newSceneOpen,setNewSceneOpen]=useState(false),newSceneButton=useRef<HTMLButtonElement>(null);const [plyOpen,setPlyOpen]=useState(false),[plyReplaceId,setPlyReplaceId]=useState(''),[converting,setConverting]=useState(false),[plyMethod,setPlyMethod]=useState<'adaptive'|'uniform'>('adaptive'),[plyCompute,setPlyCompute]=useState<'auto'|'gpu'|'cpu'>('auto'),[plySh,setPlySh]=useState(3),[plyLevels,setPlyLevels]=useState(4),[plyChunkCount,setPlyChunkCount]=useState(131072),[plyChunkExtent,setPlyChunkExtent]=useState(8),[plyStatus,setPlyStatus]=useState('Choose a Gaussian splat PLY. The original file is preserved.');
 const [plyObject,setPlyObject]=useState<ObjectImportTarget>();
 const [plyFormat,setPlyFormat]=useState<SogConversionFormat>('streamed');
 const [plyHeadsetOverview,setPlyHeadsetOverview]=useState(false);
 const [queue,setQueue]=useState<ImportQueueState>({revision:-1,paused:false,activeId:null,jobs:[]});const queueRevision=useRef(-1);
 const queueWork=!!queue.activeId||queue.jobs.some(j=>['queued','running'].includes(j.state)||(j.state==='completed'&&!j.acknowledged));
 const convertingRef=useRef(false);convertingRef.current=converting;
 const [historyOpen,setHistoryOpen]=useState(false),[publishOpen,setPublishOpen]=useState(false),[publishNotice,setPublishNotice]=useState("");
 const publishOpener=useRef<HTMLElement|null>(null);
 const [publishSignal,setPublishSignal]=useState<Awaited<ReturnType<typeof readSavedPublishStatus>>>();
 const [publishSaved,setPublishSaved]=useState(0);
 const publishBadge=publishSignal?.current?publishSignal.state==='in-sync'?'Up to date':'Needs attention':'';
 // The Publish button's ✓ says the tour as it is now is what was published: an edit takes it away at once, and the
 // comparison runs again once editing pauses, never claiming the result of an earlier comparison (specs/state-audit.md).
 useEffect(()=>{let valid=true;setPublishSignal(undefined);if(!path)return;const t=setTimeout(()=>{void readSavedPublishStatus(live.current,liveHosting.current).then(s=>{if(valid)setPublishSignal(s);},()=>{});},publishSignalDelay);return()=>{valid=false;clearTimeout(t);};},[path,publishSaved,project,hosting]);
 const openPublish=()=>{publishOpener.current=document.activeElement as HTMLElement;setPublishOpen(true);};
 const closePublish=useCallback(()=>{setPublishOpen(false);window.requestAnimationFrame(()=>publishOpener.current?.focus());},[]);
 const [projectRevision,setProjectRevision]=useState(0),[performanceSession,setPerformanceSession]=useState<PerformanceEditorSession|null>(null);
 const [viewpointId,setViewpointId]=useState(''),[deleteSceneId,setDeleteSceneId]=useState(''),[collisionSelectionId,setCollisionSelectionId]=useState(''),[collisionHint,setCollisionHint]=useState('');
 const undo=useRef<Project[]>([]),redo=useRef<Project[]>([]),live=useRef(project),busyRef=useRef(false),projectSession=useRef(0),applyingImport=useRef(false),previewRef=useRef(preview),liveHosting=useRef(hosting),dirtyRef=useRef(dirty),closingRef=useRef(false),hostHistory=useRef(new WeakMap<Project,Hosting>()),processedImports=useRef(new Map<string,'ack'|'discard'>());const [operations]=useState(createEditorOperations);live.current=project;previewRef.current=preview;
 // Close reads these immediately after an import applies, before React has
 // necessarily committed another render. Keep state and the snapshot in sync.
 const setDirty=(value:boolean)=>{dirtyRef.current=value;setDirtyState(value);};
 const setHosting=(value:Hosting)=>{liveHosting.current=value;setHostingState(value);};
 useEffect(()=>{if(!project.scenes.some(s=>s.id===sceneId))setSceneId(project.startScene||project.scenes[0]?.id||'');},[project.scenes,sceneId]);
 const scene=project.scenes.find(s=>s.id===sceneId),hotspot=scene?.hotspots.find(h=>h.id===hotspotId),page=hotspot?.kind==='page'?project.pages.find(p=>p.id===hotspot.target):undefined;
 const sourceLabel=splatSourceLabel(hosting.sceneUrls[sceneId]||scene?.source);
 const sceneFilesState=useSceneFiles(project,hosting,path);
 const sceneLoading=useSceneLoading(rt),renderIssue=useSceneRenderIssue(rt),renderReady=!!rt?.ready&&rt.active?.id===scene?.id&&!sceneLoading;
 const change=(fn:(p:Project)=>void)=>{
  const group=numberEditGroup();
  if(!group||group.last!==live.current){
   const prior=structuredClone(live.current),savedRedo=redo.current,wasDirty=dirtyRef.current;
   hostHistory.current.set(prior,structuredClone(liveHosting.current));
   undo.current.push(prior);
   const oldest=undo.current.length>100?undo.current.shift():undefined;
   redo.current=[];
   if(group)group.restore=()=>{
    if(group.last!==live.current||undo.current.at(-1)!==prior)return;
    undo.current.pop();if(oldest)undo.current.unshift(oldest);
    redo.current=savedRedo;live.current=prior;setProject(prior);setDirty(wasDirty);
   };
  }
  const next=structuredClone(live.current);fn(next);adoptAssetNames.current(next);
  if(group)group.last=next;
  live.current=next;setProject(next);setDirty(true);
 };
 // An added file keeps its original name once a field uses it (issue #42): the asset manager writes it in the same step.
 const adoptAssetNames=useRef<(p:Project)=>void>(()=>{});
 // Native job results commit through change; direct authoring also respects the
 // current lock when an asynchronous picker or an older callback completes.
 const authorChange=(fn:(p:Project)=>void)=>{if(applyingImport.current||!closingRef.current&&!busyRef.current&&!previewRef.current)change(fn);};
 const utilityChange=(fn:(p:Project)=>void)=>{if(applyingImport.current||!closingRef.current&&!busyRef.current)change(fn);};
 const editScene=(fn:(s:TourScene,p:Project)=>void)=>authorChange(p=>{const s=p.scenes.find(x=>x.id===sceneId);if(s)fn(s,p);});
 // The 3D preview for VR (issue #21, src/stereo-preview-field.tsx): a note per scene until its cause goes, and the scenes whose next capture Refresh starting screenshot asked for.
 const [stereoNotes,setStereoNotes]=useState<Record<string,StereoNote>>({}),stereoRefresh=useRef(new Set<string>());
 const stereoNote=(id:string,note?:StereoNote)=>setStereoNotes(notes=>{if(notes[id]===note)return notes;const next={...notes};if(note)next[id]=note;else delete next[id];return next;});
 useEffect(()=>{setStereoNotes(notes=>Object.values(notes).includes('refused')?Object.fromEntries(Object.entries(notes).filter(([,note])=>note!=='refused')):notes);},[sceneId]);
 // Refresh starting screenshot's line ("Taking the starting screenshot…") until the capture begins; gone when the visit to the starting view is (the author moved, or went elsewhere).
 const endRefreshing=(at:string)=>setStereoNotes(notes=>{const gone=Object.keys(notes).filter(id=>notes[id]==='refreshing'&&(rt?.active?.id!==id||sceneIn(live.current,id)?.entry!==at));if(!gone.length)return notes;const next={...notes};for(const id of gone)delete next[id];return next;});
 // A captured preview goes in as the starting view's thumbnail does: the tour's state, not a step of the author's, so no Undo step of its own.
 const adoptStereo=(id:string,edit:(s:TourScene)=>void)=>{const next=structuredClone(live.current),s=sceneIn(next,id);if(!s)return;edit(s);live.current=next;setProject(next);setDirty(true);};
 const captureStereo=async(id:string,data:Promise<string|null|undefined>)=>{
  // "Making the 3D preview…" from the first eye on, when the capture is to replace what the scene has (none, a captured pair, or one made by an earlier version).
  const prior=sceneIn(live.current,id),making=!!prior&&takesCapture(prior,stereoRefresh.current.has(id));if(making)stereoNote(id,'making');
  let url:string|null|undefined;try{url=await data;}catch(error){if(making)stereoNote(id);setStatus(problemText(error));return;}
  const scene=sceneIn(live.current,id);if(url===undefined||!scene){if(making)stereoNote(id);return;}
  const refresh=stereoRefresh.current.delete(id);
  // Nothing near enough to measure: no preview, and a captured one of the view before no longer matches the thumbnail.
  if(url===null){if(isCapturedPreview(scene.stereoThumbnail))adoptStereo(id,s=>{delete s.stereoThumbnail;});stereoNote(id,'no-depth');return;}
  const studio=window.studio;if(!takesCapture(scene,refresh)||!studio?.savePreview){if(making)stereoNote(id);return;}
  stereoNote(id,'making');
  try{const {ref}=await studio.savePreview(url,true);const now=sceneIn(live.current,id);if(now&&takesCapture(now,refresh))adoptStereo(id,s=>{s.stereoThumbnail=ref;});stereoNote(id);}
  catch(error){stereoNote(id);setStatus(problemText(error));}
 };
 // A view's own preview (issue #21): the same, kept on the view; its note is under `view:<scene>:<view>`.
 const viewIn=(p:Project,sceneId:string,viewId:string)=>sceneIn(p,sceneId)?.viewpoints.find(v=>v.id===viewId);
 const adoptViewStereo=(sceneId:string,viewId:string,edit:(v:Viewpoint)=>void)=>{const next=structuredClone(live.current),v=viewIn(next,sceneId,viewId);if(!v)return;edit(v);live.current=next;setProject(next);setDirty(true);};
 const captureViewStereo=async(sceneId:string,viewId:string,data:Promise<string|null|undefined>)=>{
  const key=`view:${sceneId}:${viewId}`;
  const prior=viewIn(live.current,sceneId,viewId),making=!!prior&&viewTakesCapture(prior);if(making)stereoNote(key,'making');
  let url:string|null|undefined;try{url=await data;}catch(error){if(making)stereoNote(key);setStatus(problemText(error));return;}
  const view=viewIn(live.current,sceneId,viewId);if(url===undefined||!view){if(making)stereoNote(key);return;}
  if(url===null){if(isCapturedPreview(view.stereoThumbnail))adoptViewStereo(sceneId,viewId,v=>{delete v.stereoThumbnail;});stereoNote(key,'no-depth');return;}
  const studio=window.studio;if(!viewTakesCapture(view)||!studio?.savePreview){if(making)stereoNote(key);return;}
  stereoNote(key,'making');
  try{const {ref}=await studio.savePreview(url,true);const now=viewIn(live.current,sceneId,viewId);if(now&&viewTakesCapture(now))adoptViewStereo(sceneId,viewId,v=>{v.stereoThumbnail=ref;});stereoNote(key);}
  catch(error){stereoNote(key);setStatus(problemText(error));}
 };
 const chooseViewStereo=async(sceneId:string,viewId:string,ref:string)=>{
  const key=`view:${sceneId}:${viewId}`;stereoNote(key,'making');
  try{
   const made=await sideBySidePicture(ref,base);
   if('issue' in made){stereoNote(key,'refused');return;}
   const studio=window.studio,chosen='ref' in made?made.ref:studio?.savePreview?(await studio.savePreview(made.data,false)).ref:'';
   if(!chosen)throw Error('Studio could not save the 3D preview.');
   stereoNote(key);authorChange(p=>{const v=viewIn(p,sceneId,viewId);if(v)v.stereoThumbnail=chosen;});
  }catch(error){stereoNote(key);setStatus(problemText(error));}
 };
 const chooseStereo=async(id:string,ref:string)=>{
  stereoNote(id,'making');
  try{
   const made=await sideBySidePicture(ref,base);
   if('issue' in made){stereoNote(id,'refused');return;}
   const studio=window.studio,chosen='ref' in made?made.ref:studio?.savePreview?(await studio.savePreview(made.data,false)).ref:'';
   if(!chosen)throw Error('Studio could not save the 3D preview.');
   stereoNote(id);authorChange(p=>{const s=sceneIn(p,id);if(s)s.stereoThumbnail=chosen;});
  }catch(error){stereoNote(id);setStatus(problemText(error));}
 };
 const [collisionJob]=useState(()=>new CollisionJob()),collisionState=useSyncExternalStore(collisionJob.subscribe,collisionJob.getSnapshot),busy=operationBusy||collisionState.working;busyRef.current=busy;
 collisionJob.configure({context:id=>{const target=live.current.scenes.find(s=>s.id===id);return target&&path?{root:path,scene:target,navigation:live.current.navigation,hosting:liveHosting.current,base}:undefined;},complete:async(id,ref)=>{change(p=>{const target=p.scenes.find(s=>s.id===id);if(target){target.collider=ref;target.colliderTransform=emptyTransform();}});const updated=live.current.scenes.find(s=>s.id===id);if(rt?.active?.id===id&&rt.ready&&updated){setShowWire(true);rt.showCollider(true);try{await rt.activateCollider(updated);}catch(error){if(rt.active?.id===id)throw error;}}},bounds:(id,bounds)=>{const added=uid();let kept=false;change(p=>{const target=p.scenes.find(s=>s.id===id);if(target){const authoring=CollisionAuthoringSchema.parse(target.collisionAuthoring||{}) as NonNullable<TourScene['collisionAuthoring']>;if(authoring.scope==='entire'){authoring.volumes=authoring.bounds?[{...authoring.bounds,id:uid()}]:[];delete authoring.bounds;authoring.scope='selected';}if(authoring.volumes.length<128){authoring.volumes.push({...bounds,id:added});kept=true;}target.collisionAuthoring=authoring;}});if(kept)rt?.onCollisionSelect(added);},status:setStatus});
 useEffect(()=>()=>collisionJob.dispose(),[collisionJob]);
 // `label` says what the work is while it runs (specs/state-audit.md): it is the status until the work ends, and
 // if nothing newer was said by then, the status goes back to what it was before, so it never claims work still runs.
 const run=async<T,>(fn:()=>Promise<T>,propagateError=false,label=''):Promise<T|undefined>=>{if(busyRef.current||closingRef.current)return;busyRef.current=true;setBusy(true);const before=statusRef.current;if(label)setStatus(label);return operations.track(async()=>{try{return await fn();}catch(e){setStatus(problemText(e));if(propagateError)throw e;}finally{busyRef.current=collisionJob.getSnapshot().working;setBusy(false);if(label&&statusRef.current===label)setStatusText(before);}});};
 const validImportTarget=(target?:EditorImportTarget)=>{const scene=target?.sceneId?live.current.scenes.find(s=>s.id===target.sceneId):undefined;if(target?.sceneId&&!scene)return false;if(target?.viewpointId&&!scene?.viewpoints.some(v=>v.id===target.viewpointId))return false;const bubble=target?.bubbleId?scene?.hotspots.find(h=>h.id===target.bubbleId):undefined;if(target?.bubbleId&&!bubble)return false;if(target?.pageId&&(!live.current.pages.some(p=>p.id===target.pageId)||bubble&&(bubble.kind!=='page'||bubble.target!==target.pageId)))return false;return true;};
 const importResource:EditorImportTransaction=async(read,apply,target,label)=>{if(closingRef.current||target?.sceneId&&previewRef.current||!validImportTarget(target))return false;return operations.track(async()=>{const session=projectSession.current,value=await run(read,true,label);if(value==null||session!==projectSession.current||!validImportTarget(target))return false;
  // This is the captured, validated result of an already-authorized import.
  // Apply synchronously after releasing the lock, including if Preview opened.
  applyingImport.current=true;try{apply(value);return true;}finally{applyingImport.current=false;}});
 };
 useEffect(()=>()=>{projectSession.current++;},[]);
 const accept=(s:Snapshot|null)=>{if(!s)return;projectSession.current++;previewRef.current=false;setPreview(false);setPerformanceSession(null);setProjectRevision(n=>n+1);const normalized=ProjectSchema.parse(s.project) as Project;live.current=normalized;liveHosting.current=s.hosting;setProject(normalized);setHosting(s.hosting);setBase(s.base);setPath(s.path);setSceneId(s.project.startScene||s.project.scenes[0]?.id||'');setHotspotId('');setViewpointId('');setBrowserScope('scenes');setTab('scene');setRecovery(s.recovery||null);undo.current=[];redo.current=[];hostHistory.current=new WeakMap();processedImports.current.clear();setDirty(false);setStatus('Project ready.');};
 const importRef=async(kind:string,fn:(ref:string)=>void)=>{const ref=await window.studio?.importAsset(kind);if(ref)fn(ref);};
 const save=()=>run(async()=>{const saving=live.current,saved=await window.studio!.save(saving,hosting);setPath(saved.path);setBase(saved.base);if(live.current===saving)setDirty(false);setPublishSaved(n=>n+1);setStatus('Project saved.');},false,'Saving the project…');
 useEffect(()=>{
  const studio=window.studio;if(!studio)return;
  const receive=(state:ImportQueueState)=>{
   if(state.revision<=queueRevision.current)return;
   queueRevision.current=state.revision;importLogs.update(state.jobs);setQueue(state);
   const done=state.jobs.filter(job=>job.state==='completed'&&!job.acknowledged&&job.result);
   const candidate=structuredClone(live.current),fresh:ImportJob[]=[];
   for(const job of done){
    if(processedImports.current.has(job.id))continue;
    processedImports.current.set(job.id,'ack');
    const result=applyQueuedImport(candidate,job);
    if(['added','replaced','object'].includes(result.status))fresh.push(job);
    else if(result.message){processedImports.current.set(job.id,'discard');setStatus(result.message);}
   }
   if(fresh.length){
    const next=structuredClone(liveHosting.current),previousUrls=next.sceneUrls;
    let replaced=false;
    change(project=>{
     for(const job of fresh){
      const applied=applyQueuedImport(project,job);
      if(applied.status==='added')setSceneSource(project,next,applied.sceneId,job.result!.source,true);
      else if(applied.status==='replaced'){next.sceneUrls={...next.sceneUrls,[applied.sceneId]:applied.source};replaced=true;}
     }
    });
    if(next.sceneUrls!==previousUrls)setHosting(next);
    if(replaced)setStatus('Scene re-imported. Annotations preserved.');
   }
   for(const job of done)void studio.importQueueAction(processedImports.current.get(job.id)||'ack',job.id).catch(e=>setStatus(problemText(e)));
  };
  const off=studio.onImportQueue(receive);void studio.getImportQueue().then(receive).catch(e=>setStatus(problemText(e)));return off;
 },[]);
 const queueAction=(action:string,id?:string)=>{void window.studio!.importQueueAction(action,id).catch(e=>setStatus(problemText(e)));};
 const plyOptions=():SogsImportOptions=>{
  const settings={kind:'ply' as const,format:plyFormat,compute:plyCompute,maxSh:plySh};
  return plyFormat==='single'?settings:{...settings,method:plyMethod,levels:plyLevels+1,chunkCount:plyChunkCount/1024,chunkExtent:plyChunkExtent,...(plyHeadsetOverview&&plyLevels<7&&{headsetOverview:true})};
 };
 const enqueue=async(kind:SceneImportKind)=>{await window.studio!.queueScenes(kind,kind==='ply'?plyOptions():undefined);setTab('imports');};
 const closePly=()=>{setPlyOpen(false);setPlyReplaceId('');setPlyObject(undefined);};
 const replaceSplat=async(options:SogsImportOptions)=>{
  const target=live.current.scenes.find(scene=>scene.id===plyReplaceId);
  if(!target)throw Error('The scene is no longer available.');
  await window.studio!.reimportScene({id:target.id,name:target.name,source:target.source},options);
  setTab('imports');closePly();
 };
 const openPly=(replaceId='',objectTarget?:ObjectImportTarget)=>{setPlyObject(objectTarget);setPlyReplaceId(replaceId);setPlyOpen(true);};
 // The scene list (issue #42, src/scene-list.tsx): every tour change below is one undoable step.
 const replacingScenes=Object.fromEntries(queue.jobs.filter(j=>j.replaceSceneId&&['queued','running'].includes(j.state)).map(j=>[j.replaceSceneId!,j.state==='running'?replacePercent(j.progress):null]));
 const sceneName=(id:string)=>live.current.scenes.find(s=>s.id===id)?.name||'';
 const selectScene=(id:string)=>{setSceneId(id);setHotspotId('');setViewpointId('');openPanel('scene');};
 const sceneActions:SceneActions={
  select:selectScene,
  move:(id,to)=>{let moved=false;authorChange(p=>{moved=moveScene(p,id,to);});if(moved)setStatus(assetText.scenes.moved(sceneName(id),to+1,live.current.scenes.length));},
  rename:(id,name)=>{let renamed=false;authorChange(p=>{const s=p.scenes.find(x=>x.id===id);if(s){s.name=name;renamed=true;}});if(renamed)setStatus(assetText.messages.renamed(name));},
  setStart:id=>{if(live.current.startScene===id)return;let started=false;authorChange(p=>{p.startScene=id;started=true;});if(started)setStatus(assetText.scenes.started(sceneName(id)));},
  duplicate:id=>{const at=live.current.scenes.findIndex(s=>s.id===id),copy=uid();if(at<0)return;let made=false;authorChange(p=>{made=!!duplicateScene(p,id,copy,uid);if(made)moveScene(p,copy,at+1);});if(!made)return;selectScene(copy);setStatus(assetText.scenes.duplicated(sceneName(id)));return copy;},
  replace:id=>{setSceneId(id);openPly(id);},
  find:(id,file)=>{const ref=file||sceneFilesState.files[id]?.ref,studio=window.studio;if(!ref||!studio)return;void run(async()=>{const found=await studio.findAsset(ref);if(!found)return;sceneFilesState.refresh();void assets.refresh();setStatus(found.same?assetText.messages.sameFile:assetText.messages.found(sceneName(id)));const target=live.current.scenes.find(s=>s.id===id);if(target&&!found.same&&rt?.active?.id===id)void rt.load(live.current,liveHosting.current,base,id);});},
  reveal:typeof window.studio?.revealAsset==='function'?id=>{const file=sceneFilesState.files[id];if(file&&!file.web)void window.studio!.revealAsset(file.ref).catch(e=>setStatus(problemText(e)));}:undefined,
  remove:id=>setDeleteSceneId(id),
 };
 const queuePly=async()=>{
  if(plyObject){
   await window.studio!.queueScenes('ply',{format:'single',compute:plyCompute,maxSh:plySh},plyObject);
   setTab('imports');closePly();return;
  }
  if(plyReplaceId)await replaceSplat(plyOptions());else {await enqueue('ply');closePly();}
 };
 useEffect(()=>window.studio?.onProgress(text=>{if(busyRef.current||convertingRef.current)setStatus(text);if(convertingRef.current)setPlyStatus(text);}),[]);
 useEffect(()=>{if(!path||!dirty)return;const t=setTimeout(()=>{void window.studio?.autosave(project,hosting).then(()=>settled('Autosave failed: ','Autosaved.'),e=>setStatus(`Autosave failed: ${problemText(e)}`));},1500);return()=>clearTimeout(t);},[project,hosting,path,dirty]);
 useEffect(()=>{const closeWindow=window as any;const lock=(value:boolean)=>{closingRef.current=value;const studio=document.querySelector<HTMLElement>('.studio');if(studio)studio.inert=value;};closeWindow.__studioPrepareClose=()=>lock(true);closeWindow.__studioCloseState=()=>({project:live.current,hosting:liveHosting.current,dirty:dirtyRef.current,pending:operations.pending});closeWindow.__studioWaitForOperations=()=>operations.wait();closeWindow.__studioCancelOperations=()=>{projectSession.current++;};closeWindow.__studioResumeEditing=()=>lock(false);return()=>{for(const name of ['__studioPrepareClose','__studioCloseState','__studioWaitForOperations','__studioCancelOperations','__studioResumeEditing'])delete closeWindow[name];};},[operations]);
 useEffect(()=>{if(!rt)return;rt.setEditing(!preview);rt.onStatus=s=>setStatus(s||'Scene ready.');rt.onSceneStereoThumbnail=(id,data)=>{void captureStereo(id,data);};rt.onViewStereoThumbnail=(sceneId,viewId,data)=>{void captureViewStereo(sceneId,viewId,data);};rt.onViewpointThumbnail=(id,data)=>{const sceneId=rt.active?.id;if(!sceneId||live.current.scenes.find(s=>s.id===sceneId)?.viewpoints.find(v=>v.id===id)?.thumbnail)return;const next=structuredClone(live.current),view=next.scenes.find(s=>s.id===sceneId)?.viewpoints.find(v=>v.id===id);if(view){view.thumbnail=data;live.current=next;setProject(next);setDirty(true);}};rt.onViewGeometry=(id,patch)=>{if(busyRef.current||previewRef.current)return;const sceneId=rt.active?.id;change(p=>{const view=p.scenes.find(s=>s.id===sceneId)?.viewpoints.find(v=>v.id===id);if(view){Object.assign(view,patch);delete view.thumbnail;}});};rt.onScene=setSceneId;rt.onMode=setNavMode;rt.onPage=setModal;rt.onViewpoint=id=>{if(id)setViewpointId(id);endRefreshing(id);};rt.onSelect=id=>{if(busyRef.current||previewRef.current)return;setHotspotId(id);setBrowserScope('bubbles');panels.show('inspector');setTab('bubble');};
 rt.onPick=(point,source)=>{
  if(busyRef.current||previewRef.current||!rt.active)return;
  const id=uid(),sceneId=rt.active.id;
  change(p=>{addContentBubble(p,sceneId,id,point);});
  setHotspotId(id);setBrowserScope('bubbles');panels.show('inspector');setTab('bubble');
  if(statusRef.current===placeBubbleHint)setStatus(source==='empty'?'No surface found. Bubble placed 0.5 m away.':
   source==='approximate'?'Approximate surface. Drag the gizmo to refine the bubble’s position.':'Bubble placed. Drag its gizmo to move it.');
 };rt.onMove=(id,point)=>authorChange(p=>{const h=p.scenes.find(s=>s.id===rt.active?.id)?.hotspots.find(h=>h.id===id);if(h)h.position=point;});},[rt,preview]);
 const defaultSettings=tourPerformanceSettings(project.performance);
 useEffect(()=>{rt?.applyPerformance(defaultSettings);},[rt,path,projectRevision,JSON.stringify(defaultSettings)]);
 const measureSettings=useMeasureSettings();
 const [rulerDock,setRulerDock]=useState<HTMLDivElement|null>(null);
 const [ruler,setRuler]=useState<{key:string;calibrate:boolean;previous:string}>();
 const calibratedSteps=useRef(new WeakMap<Project,string>());
 const sceneLoadContext=useRef('');
 const sceneKey=JSON.stringify(scene&&[scene.id,scene.source,base,hosting,projectRevision]);
 const measuring=!!ruler&&ruler.key===sceneKey&&tab==='scene'&&renderReady&&!preview;
 useEffect(()=>{if(ruler&&!measuring)setRuler(undefined);},[ruler,measuring]);
 const closeRuler=()=>{if(measuring)setTab(ruler!.previous);setRuler(undefined);};
 const startRuler=(calibrate=false)=>{
  if(!renderReady||busy||preview||!scene||!rt||rt.gizmo.dragging)return;
  setRuler({key:sceneKey,calibrate,previous:ruler?.previous??tab});setTab('scene');
 };
 const applyScale=(value:number)=>{
  if(!measuring||!rt||busyRef.current||previewRef.current||closingRef.current||rt.active?.id!==sceneId)return;
  rt.followScale(sceneId,value);
  editScene(s=>{s.transform.scale=value;});
  calibratedSteps.current.set(undo.current.at(-1)!,sceneId);
  setStatus('Scene scale updated.'+(scene?.collider?' Check collision before using Walk.':''));
 };
 useEffect(()=>{if(rt&&scene&&path){rt.setEditing(!preview);const context=JSON.stringify([base,hosting,projectRevision,path]);if(sceneLoadContext.current===context&&rt.active?.id===scene.id&&rt.active.source===scene.source)return;sceneLoadContext.current=context;void rt.load(project,hosting,base,scene.id,!preview&&tab==='views'&&scene.viewpoints.some(v=>v.id===viewpointId)?viewpointId:undefined);}else{sceneLoadContext.current='';rt?.unload();}},[rt,sceneKey,path]);
 useEffect(()=>{if(rt&&scene&&path&&!radixSourceIssue(hosting.sceneUrls?.[scene.id]||scene.source))void rt.setBackground(scene.background).then(()=>settled('Background: ','Background ready.'),error=>setStatus('Background: '+problemText(error)));},[rt,path,scene?.id,base,hosting.assetBaseUrl,JSON.stringify(scene?.background),scene?.source,hosting.sceneUrls?.[scene?.id||'']]);
 useEffect(()=>{if(!rt)return;rt.project=project;rt.hosting=hosting;if(scene)rt.updateScene(scene);const walking=walkingSettings(project,scene);rt.setViewHeight(walking.height);rt.setStepHeight(walking.stepHeight);rt.setEditing(!preview);rt.syncHotspots();},[project,rt]);
 useEffect(()=>{rt?.setEditing(!preview);if(!preview&&!busy&&tab==='bubble')rt?.selectHotspot(hotspotId);else if(tab!=='collision'&&tab!=='views')rt?.selectHotspot('');},[rt,preview,busy,hotspotId,tab,measuring]);
 useEffect(()=>{rt?.showCollider(showWire);},[rt,showWire]);
 useEffect(()=>{rt?.showViewGeometry(renderReady&&!preview&&!busy&&tab==='views'?scene?.viewpoints.find(v=>v.id===(viewpointId||scene.entry)):undefined);},[rt,preview,busy,tab,scene,viewpointId,renderReady]);
 const addScene=(source:string,note?:string)=>{if(busyRef.current||previewRef.current)return false;source=source.trim();try{const url=new URL(source);if(!['http:','https:'].includes(url.protocol)||url.username||url.password||!isSogsReference(source))throw Error();}catch{setStatus('Use a complete HTTPS address ending in .sog, meta.json or lod-meta.json.');return false;}const id=uid();change(p=>{p.scenes.push(newScene(id,`Scene ${p.scenes.length+1}`,source) as unknown as TourScene);if(!p.startScene)p.startScene=id;});setSceneId(id);setTab('scene');setStatus(note?`Scene on the web added. ${note}`:'Scene on the web added. Nothing was copied into the project; it loads from its address.');return true;};
 const refocusNewScene=useRef(false);const closeNewScene=()=>{refocusNewScene.current=true;setNewSceneOpen(false);};useEffect(()=>{if(!newSceneOpen&&refocusNewScene.current){refocusNewScene.current=false;newSceneButton.current?.focus();}},[newSceneOpen]);
 const chooseNewScene=(kind:'sog'|'sogs'|'ply')=>{setNewSceneOpen(false);if(kind==='ply')openPly();else void run(()=>enqueue(kind));};

 const utility=['tour','performance','imports'].includes(tab);
 const inspectorTab=useRef('scene');useEffect(()=>{if(!utility)inspectorTab.current=tab;},[utility,tab]);
 const selectedView=scene?.viewpoints.find(view=>view.id===(viewpointId||scene.entry));
 const selectedVolume=scene?.collisionAuthoring?.scope==='entire'?scene.collisionAuthoring.bounds:scene?.collisionAuthoring?.volumes.find(volume=>volume.id===collisionSelectionId);
 const hasSelection=tab==='scene'?!!scene:tab==='bubble'?!!hotspot:tab==='views'?!!selectedView:tab==='collision'?!!selectedVolume:false;
 const assets=useAssetManager({project,hosting,path,base,revision:projectRevision,publishTo:publishSignal?.current,undo,redo,hostingOf:p=>hostHistory.current.get(p),recovery:recovery?.project,live,liveHosting,change:authorChange,transaction:(read,apply,label)=>importResource(read,apply,undefined,label),run:(fn,label)=>run(fn,false,label),locked:preview||busy,busy,setStatus,scope:browserScope,setScope:setBrowserScope,showBrowser:()=>panels.show('browser'),openInspector:()=>openPanel('asset'),jump:place=>jumpToPlace(place),openObject:(ref,name)=>setModal({id:'asset:'+ref,title:name,html:'',blocks:[],objectSog:ref}),
  scenes:{replace:id=>sceneActions.replace(id),find:(id,ref)=>sceneActions.find(id,ref),replacing:id=>id in replacingScenes}});
 adoptAssetNames.current=assets.adoptNames;
 const authoringLocked=preview||busy;
 const [promote,setPromote]=useState('');
 const candidate=scene?.viewpoints.find(view=>view.id===promote);
 const orderView=(id:string,index:number,confirmed=false)=>{
  if(authoringLocked||!scene||index<0||index>=scene.viewpoints.length)return;
  const from=orderedViews(scene).findIndex(v=>v.id===id);
  if(from<=0||from===index)return;
  if(index===0&&!confirmed){setPromote(id);return;}
  editScene(s=>placeView(s,id,index));
  setStatus(index===0?'Starting view updated.':'View order updated.');
 };

 const historyLocked=authoringLocked||!!candidate||!!(modal||preferences||help||recovery||validation||plyOpen||newSceneOpen||deleteSceneId||historyOpen||assets.dialogOpen);
 const historyLockedRef=useRef(historyLocked);historyLockedRef.current=historyLocked;
 const selectionLocked=measuring||authoringLocked||!hasSelection;
 // Edit › Duplicate/Delete selected follow the Assets tab when it is active (specs/assets/README.md 5).
 const assetsActive=browserScope==='assets'||tab==='asset',selectedAsset=assetsActive?assets.items.find(i=>i.ref===assets.selected):undefined;
 const canDuplicate=!assetsActive&&!selectionLocked&&!(tab==='collision'&&(scene?.collisionAuthoring?.scope==='entire'||(scene?.collisionAuthoring?.volumes.length||0)>=128));
 const canDelete=assetsActive?!measuring&&!!selectedAsset&&!authoringLocked:!selectionLocked&&!(tab==='collision'&&scene?.collisionAuthoring?.scope==='entire')&&!(tab==='views'&&(scene?.viewpoints.length||0)<2);
 const canFrame=renderReady&&!selectionLocked;
 const importWaiting=queue.jobs.filter(job=>job.state==='queued').length,imported=queue.jobs.filter(job=>job.state==='completed'&&job.acknowledged).length,importAttention=queue.jobs.filter(job=>['failed','cancelled'].includes(job.state)).length;
 const importSummary=[queue.paused?'Paused':queue.activeId?'Importing':'Ready',importWaiting?`${importWaiting} waiting`:'',imported?`${imported} imported`:'',importAttention?`${importAttention} to review`:''].filter(Boolean).join(' · ');
 const clearableImports=queue.jobs.some(job=>queue.activeId!==job.id&&(['failed','cancelled'].includes(job.state)||job.state==='completed'&&job.acknowledged));
 const openPanel=(value:string)=>{panels.show('inspector');setTab(value);};
 const locationId=tab==='views'?selectedView?.id||'':tab==='bubble'?hotspot?.id||'':tab==='asset'?assets.selected||'':'';
 const locationName=tab==='views'?'View · '+(selectedView?.name||scene?.name||''):
  tab==='bubble'?'Bubble · '+(hotspot?bubbleLabel(hotspot,project,scene):scene?.name||''):
  tab==='asset'?'Asset · '+(assets.items.find(a=>a.ref===locationId)?.name||'Files'):
  tab==='tour'?'Tour settings':tab==='performance'?'Performance':(tab==='collision'?'Collision':'Scene')+' · '+(scene?.name||'');
 const navigate=({tab:next,sceneId:target=sceneId,id,section}:Destination)=>{
  const dest=project.scenes.find(s=>s.id===target);
  if(next!=='tour'&&next!=='performance'&&!dest)return;
  if(target!==sceneId){setSceneId(target);setViewpointId('');setHotspotId('');setCollisionSelectionId('');}
  if(next==='views'){setViewpointId(id||dest?.entry||'');setBrowserScope('views');}
  if(next==='scene')setBrowserScope('scenes');
  if(next==='bubble'){setHotspotId(id||'');setBrowserScope('bubbles');}
  if(next==='collision')setBrowserScope('scenes');
  trail.section(section);
  openPanel(next);
 };
 const trail=useWorkspaceHistory({
  location:{tab,id:locationId,sceneId,name:locationName,scope:browserScope,volume:collisionSelectionId},
  revision:projectRevision,enabled:!!path&&!preview&&!measuring&&tab!=='imports',locked:historyLocked||publishOpen||!!statusHistory,
  valid(place){
   const target=project.scenes.find(s=>s.id===place.sceneId);
   if(place.sceneId&&!target)return false;
   if(!place.id)return true;
   if(place.tab==='asset')return assets.items.some(a=>a.ref===place.id);
   if(place.tab==='views')return !!target?.viewpoints.some(v=>v.id===place.id);
   if(place.tab==='bubble')return !!target?.hotspots.some(h=>h.id===place.id);
   return true;
  },
  select(place){
   setSceneId(place.sceneId);setBrowserScope(place.scope);
   if(place.sceneId!==sceneId){setHotspotId('');setViewpointId('');}
   if(place.tab==='views')setViewpointId(place.id);
   if(place.tab==='bubble')setHotspotId(place.id);
   if(place.tab==='asset')assets.select(place.id);
   if(place.tab==='collision')setCollisionSelectionId(place.volume);
   openPanel(place.tab);
  }
 });
 const openInspectorTab=(next:'scene'|'views')=>navigate(next==='views'?{tab:'views',id:scene?.walkStart}:{tab:'scene',section:'navigation'});
 const closeUtility=()=>{if(tab==='imports'||!trail.close())setTab(inspectorTab.current);};
 // Used in → a place (specs/assets/README.md 4.6): select what it names, open its inspector, flash its field.
 const jumpToPlace=(place:AssetPlace)=>{
  if(place.kind==='branding'||place.kind==='cover')openPanel('tour');
  else if(place.sceneId&&live.current.scenes.some(s=>s.id===place.sceneId)){
   setSceneId(place.sceneId);
   if(place.bubbleId){setHotspotId(place.bubbleId);setBrowserScope('bubbles');openPanel('bubble');}
   else if(place.viewpointId){setHotspotId('');setViewpointId(place.viewpointId);setBrowserScope('views');openPanel('views');}
   else{setHotspotId('');setBrowserScope('scenes');openPanel('scene');}
  }else return;
  flashAssetPlace(place.key);
 };
 const history=(direction:'undo'|'redo')=>{if(closingRef.current||historyLockedRef.current)return;const from=direction==='undo'?undo:redo,to=direction==='undo'?redo:undo,p=from.current.pop();if(p){
  const id=calibratedSteps.current.get(p),target=id&&p.scenes.find(s=>s.id===id);
  if(target){
   rt?.followScale(target.id,target.transform.scale);
   calibratedSteps.current.delete(p);calibratedSteps.current.set(live.current,target.id);
  }
  hostHistory.current.set(live.current,structuredClone(liveHosting.current));to.current.push(live.current);live.current=p;setProject(p);const previousHosting=hostHistory.current.get(p);if(previousHosting){liveHosting.current=structuredClone(previousHosting);setHosting(liveHosting.current);}setDirty(true);}};
 const newProject=()=>run(async()=>{if(dirty&&!confirm('Open another project and keep current changes only in autosave?'))return;accept(await window.studio!.newProject());});
 const openProject=()=>run(async()=>{if(dirty&&!confirm('Open another project and keep current changes only in autosave?'))return;accept(await window.studio!.openProject());});
 // Issue #40: recent projects open through the same steps as Open project; the title and File menu show where the project is.
 const recent=useRecentProjects(`${projectRevision}:${publishSaved}`);useWindowTitle(project.title,path);
 const openRecent=(folder:string)=>run(async()=>{if(dirty&&!confirm('Open another project and keep current changes only in autosave?'))return;try{accept(await window.studio!.openRecentProject(folder));}finally{void recent.refresh();}});
 const revealFolder=()=>void window.studio?.revealProjectFolder().catch(error=>setStatus(problemText(error)));
 const saveAs=()=>run(async()=>accept(await window.studio!.save(project,hosting,true)),false,'Saving a copy of the project…');
 const setVisitor=(value:boolean)=>{previewRef.current=value;setPreview(value);rt?.setEditing(!value);if(value)rt?.audio.unlock();};
 const captureView=()=>{if(!rt||!renderReady||closingRef.current||busyRef.current||previewRef.current)return;const vp=rt.capture();if(vp&&scene){vp.name='View '+(scene.viewpoints.length+1);editScene(s=>s.viewpoints.push(vp));setViewpointId(vp.id);setBrowserScope('views');openPanel('views');}};
 const addBubble=(kind:'page'|'object'|'scene'|'viewpoint'='page')=>{if(!rt||!renderReady||!scene||closingRef.current||busyRef.current||previewRef.current)return;rt.cancelBubblePick();const id=uid(),position=rt.pointInFront();change(p=>{if(kind==='page'||kind==='object'){addContentBubble(p,scene.id,id,position);if(kind==='object'){setBubbleType(p,scene.id,id,'object');renameBubble(p,scene.id,id,'New object');}}else{const target=kind==='scene'?(p.scenes.find(s=>s.id!==scene.id)||scene).id:scene.entry;p.scenes.find(s=>s.id===scene.id)!.hotspots.push({id,position,kind,target,label:'',createdAt:Date.now()});}});setHotspotId(id);setBrowserScope('bubbles');openPanel('bubble');};
 const duplicate=()=>{if(!canDuplicate||busyRef.current||previewRef.current)return;const id=uid();if(tab==='collision'){const selected=rt?.getSelectedCollisionVolume();if(selected&&scene&&(scene.collisionAuthoring?.volumes.length||0)<128){editScene(s=>{s.collisionAuthoring?.volumes.push(duplicateShape(selected,s.transform,rt,id));});rt?.onCollisionSelect(id);}return;}if(tab==='bubble'){if(hotspot){change(p=>duplicateBubble(p,sceneId,hotspotId,id));setHotspotId(id);}return;}if(tab==='views'){if(scene&&selectedView){change(p=>duplicateViewpoint(p,sceneId,selectedView.id,id));setViewpointId(id);}return;}if(tab==='scene'&&scene)sceneActions.duplicate(sceneId);};
 const removeSelected=()=>{if(!canDelete||busyRef.current||previewRef.current)return;if(assetsActive){if(selectedAsset)assets.removeOrDelete(selectedAsset);return;}if(tab==='collision'){const selected=rt?.getSelectedCollisionVolume();if(selected)editScene(s=>{if(s.collisionAuthoring)s.collisionAuthoring.volumes=s.collisionAuthoring.volumes.filter(volume=>volume.id!==selected.id);});return;}if(tab==='bubble'){if(hotspot){change(p=>removeBubble(p,sceneId,hotspotId));setHotspotId('');}return;}if(tab==='views'){if(scene&&selectedView){change(p=>deleteViewpoint(p,sceneId,selectedView.id));setViewpointId('');}return;}if(tab==='scene'&&scene)sceneActions.remove(sceneId);};
 const placeBubble=()=>{if(measuring)setRuler(undefined);if(!rt||!renderReady||!scene||closingRef.current||busyRef.current||previewRef.current)return;rt.pickNext(pickBubble);setStatus(placeBubbleHint);};
 const frameSelected=()=>{if(!rt||!canFrame||closingRef.current)return;if(tab==='collision'){rt?.frameCollisionSelection();return;}if(tab==='scene'){if(!rt.frameScene())setStatus('The scene has no bounds to frame yet.');return;}if(tab==='bubble'&&hotspot)rt?.frameHotspot(hotspotId);else if(tab==='views')rt?.frameViewGeometry();};
 // Validate project: the per-file missing lines become one line with Show in Assets (A51).
 const missingAssetLine='Missing or invalid asset: ';
 const validate=()=>run(async()=>setValidation(await window.studio!.validateAssets(project,hosting)),false,'Checking the project’s scenes, links and files…');
 // Why a menu entry is off (specs/state-audit.md): the first reason that holds, shown as the entry's tooltip.
 const off=(...checks:[boolean,string][])=>checks.find(([holds])=>holds)?.[1];
 const W:Record<'project'|'busy'|'queue'|'edit'|'scene'|'loaded',[boolean,string]>={project:[!path,'Create or open a project first.'],busy:[busy,'Wait until the current work finishes.'],queue:[queueWork,'Wait until the import queue has finished.'],edit:[preview,'Return to Edit first.'],scene:[!scene,'Select or add a scene first.'],loaded:[!renderReady,'Wait until the scene has loaded.']};
 const menus={
  File:[{label:'New project',icon:'add' as const,disabled:busy||queueWork,why:off(W.busy,W.queue),run:newProject},{label:'Open project',icon:'folder_open' as const,shortcut:'Ctrl+O',disabled:busy||queueWork,why:off(W.busy,W.queue),run:openProject},{label:recentText.openRecent,icon:'schedule' as const,disabled:busy||queueWork,why:off(W.busy,W.queue),items:recentMenuItems(recent.entries,openRecent,recent.forget)},{label:recentText.openProjectFolder,icon:'folder_open' as const,disabled:!path,why:off(W.project),run:revealFolder},{label:'Save',icon:'save' as const,shortcut:'Ctrl+S',disabled:!path||busy,why:off(W.project,W.busy),run:save},{label:'Save as',disabled:!path||busy||queueWork,why:off(W.project,W.busy,W.queue),run:saveAs},{label:'Publish tour…',icon:'ios_share' as const,disabled:!path||busy||queueWork,why:off(W.project,W.busy,W.queue),run:openPublish},{label:'Exit',run:()=>window.close()}],
  Edit:[{label:'Undo',icon:'undo' as const,shortcut:'Ctrl+Z',disabled:historyLocked||!undo.current.length,why:off(W.busy,W.edit,[historyLocked,'Close the open window first.'],[true,'Nothing to undo yet.']),run:()=>history('undo')},{label:'Redo',icon:'redo' as const,shortcut:'Ctrl+Y',disabled:historyLocked||!redo.current.length,why:off(W.busy,W.edit,[historyLocked,'Close the open window first.'],[true,'Nothing to redo.']),run:()=>history('redo')},{label:'Duplicate selected',icon:'content_copy' as const,disabled:!canDuplicate,why:off(W.busy,W.edit,[assetsActive,'Assets are added with Add files, not duplicated.'],[!hasSelection,'Select something first.'],[true,'This scene already has the most collision shapes it can hold.']),run:duplicate},{label:'Delete selected',icon:'delete' as const,disabled:!canDelete,why:off(W.busy,W.edit,[assetsActive,'Select an asset first.'],[!hasSelection,'Select something first.'],[tab==='views','A scene keeps at least one view.'],[true,'The whole scene is the collision area; there is no shape to delete.']),run:removeSelected},{label:'Preferences',icon:'settings' as const,run:()=>setPreferences(true)}],
  Add:[{label:'New scene…',icon:'add' as const,disabled:!path||authoringLocked,why:off(W.project,W.busy,W.edit),run:()=>setNewSceneOpen(true)},{label:'Capture viewpoint',icon:'photo_camera' as const,disabled:!renderReady||!scene||authoringLocked,why:off(W.scene,W.busy,W.edit,W.loaded),run:captureView},{label:'Information bubble',icon:'chat_info' as const,disabled:!renderReady||!scene||authoringLocked,why:off(W.scene,W.busy,W.edit,W.loaded),run:()=>addBubble()},{label:'Object inspector bubble',icon:'view_in_ar' as const,disabled:!renderReady||!scene||authoringLocked,why:off(W.scene,W.busy,W.edit,W.loaded),run:()=>addBubble('object')},{label:'Scene link bubble',icon:'image_arrow_up' as const,disabled:!renderReady||!scene||authoringLocked,why:off(W.scene,W.busy,W.edit,W.loaded),run:()=>addBubble('scene')},{label:'View link bubble',icon:'photo' as const,disabled:!renderReady||!scene||authoringLocked,why:off(W.scene,W.busy,W.edit,W.loaded),run:()=>addBubble('viewpoint')}],
  View:[{label:'Visitor preview',checked:preview,run:()=>setVisitor(!preview)},{label:'Frame selected',icon:'center_focus_strong' as const,disabled:!canFrame,why:off(W.scene,W.loaded,W.busy,W.edit,[true,'Select something first.']),run:frameSelected},{label:'Browser panel',checked:panels.layout.browser,run:()=>panels.toggle('browser')},{label:'Inspector panel',checked:panels.layout.inspector,run:()=>panels.toggle('inspector')},{label:'Reset panel layout',run:panels.reset},{label:'Show collision',checked:showWire,disabled:!scene?.collider,why:off(W.scene,[true,'This scene has no collision yet. Set it up with Tools › Set up collision.']),run:()=>setShowWire(!showWire)}],
  Tools:[{label:'Measure & Scale',icon:'ruler' as const,checked:measuring,disabled:!renderReady||busy||preview,why:off(W.scene,W.loaded,W.busy,W.edit),run:()=>measuring?closeRuler():startRuler()},{label:'Tour history',icon:'schedule' as const,disabled:!path||busy||queueWork,why:off(W.project,W.busy,W.queue),run:()=>setHistoryOpen(true)},{label:'Tour settings',icon:'settings' as const,run:()=>openPanel('tour')},{label:'Performance presets',icon:'tune' as const,run:()=>openPanel('performance')},{label:'Import queue',icon:'schedule' as const,run:()=>openPanel('imports')},{label:assetText.scenes.replaceFiles,icon:'refresh' as const,disabled:!scene||!path||busy||queue.jobs.some(j=>j.replaceSceneId===sceneId&&['queued','running'].includes(j.state)),why:off(W.scene,W.project,W.busy,[true,assetText.scenes.reasons.replacing]),run:()=>openPly(sceneId)},{label:'Set up collision',icon:'view_in_ar' as const,disabled:!scene||operationBusy||queueWork,why:off(W.scene,[operationBusy,'Wait until the current work finishes.'],W.queue),run:()=>openPanel('collision')},{label:'Validate project',icon:'check_circle' as const,disabled:!path||busy,why:off(W.project,W.busy),run:validate}],
  Help:[{label:'Controls help',icon:'help' as const,run:()=>setHelp('controls')},{label:'Distribution instructions',icon:'ios_share' as const,run:()=>setHelp('distribution')},{label:'About & licenses',run:()=>setHelp('about')},{label:`Version ${appVersion}`,disabled:true,run:()=>{}}]
 };
 useEffect(()=>{const key=(event:KeyboardEvent)=>{if(closingRef.current||publishOpen||candidate)return;const target=event.target as HTMLElement,typing=target.matches('input,textarea,select')||target.isContentEditable;if(!(event.ctrlKey||event.metaKey))return;const value=event.key.toLowerCase();if(typing&&value!=='s'&&value!=='o')return;if(value==='s'){event.preventDefault();if(path&&!busy){if(event.shiftKey){if(!queueWork)void saveAs();}else void save();}}else if(value==='o'){event.preventDefault();if(!busy&&!queueWork)void openProject();}else if(value==='z'){event.preventDefault();history(event.shiftKey?'redo':'undo');}else if(value==='y'){event.preventDefault();history('redo');}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[project,hosting,path,busy,queueWork,publishOpen,candidate]);

 useEffect(()=>{if(rt)rt.blocked=!!(candidate||modal||utility||preferences||help||recovery||validation||publishOpen||plyOpen||newSceneOpen||deleteSceneId||assets.dialogOpen);},[rt,candidate,modal,utility,preferences,help,recovery,validation,publishOpen,plyOpen,newSceneOpen,deleteSceneId,assets.dialogOpen]);
 // Placing, drawing and framing need the scene in view: while it is not, the tabs that offer them say why, once, at the top.
 const sceneWait=scene&&path&&!preview&&!renderReady&&['collision','views','bubble'].includes(tab)?renderIssue?.sceneId===sceneId?<p className="muted inspector-wait" role="status">The scene can’t be shown, so placing, drawing and framing are off. Retry it or replace its files from the viewport.</p>:<LoadingLine className="muted inspector-wait" label="Loading the scene. Placing, drawing and framing turn on when it is in view."/>:null;
 const inspectorContent=<>{sceneWait}
 {tab==='tour'&&<><div className="inspector-row"><h2>Tour settings</h2><InspectorHelp label="Tour settings help" hint={'Each scene can override movement and bubble defaults. '+assetText.scenes.startNote}/></div>{path&&<ProjectFolderLine path={path} onOpen={revealFolder}/>}<InspectorSection section="movement" title="Movement defaults" icon="directions_walk" defaultOpen><BaseSpeedSettings project={project} change={utilityChange}/></InspectorSection><Field label="Title"><input value={project.title} onChange={e=>utilityChange(p=>{p.title=e.target.value;})}/></Field><Field label="Description"><textarea value={project.description} onChange={e=>utilityChange(p=>{p.description=e.target.value;})}/></Field><BrandEditor project={project} base={base} disabled={busy||!path} change={utilityChange}/><InspectorSection title="Interface glass" icon="tune" defaultOpen><InterfaceGlass project={project} change={utilityChange}/></InspectorSection><InspectorSection section="bubbles" title="Bubble defaults" icon="chat_info" defaultOpen><ProjectBubbleSettings project={project} change={utilityChange}/></InspectorSection><AssetField label={assetText.field.labels.cover} groups={['images']} place="cover" web disabled={busy||!path} value={project.cover} onChange={ref=>utilityChange(p=>{p.cover=ref;})}/></>}
 {tab==='scene'&&(scene?<EditorImportTargetContext.Provider value={{sceneId:scene.id}}>
  <fieldset className="authoring-fields" disabled={authoringLocked}>
   <div className="inspector-row"><div className="eyebrow">SCENE PROPERTIES</div><div className="actions"><Jump icon="settings" label="Tour movement defaults" caption="Defaults" to={{tab:'tour',section:'movement'}}/><InspectorHelp label="Scene properties help" hint={assetText.scenes.inspectorNote}/></div></div>
   <Field label="Name"><input value={scene.name} onChange={e=>editScene(s=>{s.name=e.target.value;})}/></Field>
   <details><summary>Splat transform</summary><TransformForm value={scene.transform} onChange={t=>editScene(s=>{s.transform=t;})}/><IconButton icon="ruler" label="Set scale from two points" hint="Measure between two points and enter their real distance." disabled={!renderReady} onClick={()=>startRuler(true)}>Set scale</IconButton></details>
   <InspectorSection section="navigation" title="Navigation & starts" icon="directions_walk" defaultOpen>
    <div className="inspector-modes" role="group" aria-label="Visitor navigation">{modeOrder.map(m=><label className="check" key={m}><input type="checkbox" checked={scene.modes.includes(m)} onChange={e=>editScene(s=>{s.modes=e.target.checked?[...s.modes,m]:s.modes.filter(x=>x!==m);})}/>{modeName[m]}</label>)}</div>
    <div className="inspector-row">
     <h3>Starting positions</h3>
     <div className="actions">
      <Jump icon="photo" label="Manage viewpoints" caption="Views" hint="Edit the starting view." to={{tab:'views',id:scene.entry}}/>
      <Jump icon="directions_walk" label="Edit walking start" caption="Walk start" hint="Open the walking start in View." to={{tab:'views',id:scene.walkStart}}/>
      <Jump icon="view_in_ar" label="Edit collision area" caption="Collision" hint="Set up and test walking boundaries." to={{tab:'collision'}}/>
     </div>
    </div>
    <Field label="Starting view"><select value={scene.entry} onChange={e=>editScene(s=>{placeView(s,e.target.value,0);})}>{orderedViews(scene).map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
    <Field label="Walking start"><select value={scene.walkStart} onChange={e=>editScene(s=>{s.walkStart=e.target.value;})}>{orderedViews(scene).map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
    <SceneNavigationSettings project={project} scene={scene} onChange={patch=>editScene(s=>Object.assign(s,patch))}/>
   </InspectorSection>
   <InspectorSection title={assetText.scenes.filesHeading} icon="folder_open" defaultOpen><SceneFilesLine file={sceneFilesState.files[sceneId]} kind={sourceLabel} reading={sceneFilesState.reading} place={`scene:${sceneId}:source`} scene={scene.name}/><div className="actions">{sceneFilesState.files[sceneId]?.fact?.missing&&<Button disabled={!path||busy} onClick={()=>sceneActions.find(sceneId)}>{assetText.scenes.menu.findFiles}</Button>}<IconButton icon="refresh" label={assetText.scenes.replaceFiles} title={sceneId in replacingScenes?assetText.scenes.reasons.replacing:undefined} disabled={!path||busy||sceneId in replacingScenes} onClick={()=>openPly(sceneId)}>{assetText.scenes.replaceFiles}</IconButton></div>{isRadReference(scene.source)&&<p className="muted">RAD data is retained. Replace this scene with SOGS or convert its original PLY to SOGS; views, stories, links, alignment and collision stay with the scene.</p>}</InspectorSection>
   <BackgroundEditor project={project} value={scene.background} place={`scene:${scene.id}:background`} disabled={authoringLocked||!path} onChange={(background,color)=>editScene((s,p)=>{s.background=background;rememberColor(p,color);})}/>
   <details><summary>Scene thumbnail</summary><Field label="Thumbnail source"><select aria-label="Thumbnail source" value={scene.thumbnailMode||(scene.thumbnail?'custom':'starting-view')} onChange={e=>editScene(s=>{s.thumbnailMode=e.target.value as 'starting-view'|'custom';if(s.thumbnailMode==='starting-view')s.thumbnail='';})}><option value="starting-view">Starting viewpoint screenshot</option><option value="custom">Custom image</option></select></Field>{sceneThumbnail(scene)&&<img className="scene-thumbnail-preview" src={new URL(sceneThumbnail(scene),base).href} alt="Scene thumbnail"/>}{(scene.thumbnailMode==='custom'||(!scene.thumbnailMode&&scene.thumbnail))&&<AssetField label={assetText.field.labels.scenePicture} groups={['images']} place={`scene:${scene.id}:picture`} web disabled={authoringLocked||!path} value={scene.thumbnail} onChange={ref=>editScene(s=>{s.thumbnail=ref;})}/>}{scene.thumbnailMode!=='custom'&&!scene.thumbnail&&<Button disabled={!renderReady} onClick={()=>{if(!rt||!renderReady)return;stereoRefresh.current.add(scene.id);stereoNote(scene.id,'refreshing');editScene(s=>{const view=s.viewpoints.find(v=>v.id===s.entry);if(view)delete view.thumbnail;});rt.jump(scene.entry);}}>Refresh starting screenshot</Button>}<StereoPreviewField scene={scene} note={stereoNotes[scene.id]} disabled={authoringLocked||!path} onChoose={ref=>{void chooseStereo(scene.id,ref);}} onClear={()=>{stereoNote(scene.id);editScene(s=>{delete s.stereoThumbnail;});}}/></details>
   <InspectorSection section="overrides" title="Bubble overrides" icon="chat_info"><SceneBubbleSettingsEditor project={project} scene={scene} onChange={(bubbles,color)=>editScene((s,p)=>{s.bubbles=bubbles;rememberColor(p,color);})}/></InspectorSection>
   <AudioEditor label="Scene audio" place={`scene:${scene.id}:sound`} disabled={!path} value={scene.audio} onChange={audio=>editScene(s=>{s.audio=audio;})}/>
  </fieldset>
  <FramePerformancePanel runtime={rt} sceneId={scene.id}/>
  <fieldset className="authoring-fields" disabled={authoringLocked}>
   <SceneRadixPerformanceControls project={project} scene={scene} onChange={performance=>editScene(s=>{if(performance)s.performance=performance;else delete s.performance;})}/>
  </fieldset>
 </EditorImportTargetContext.Provider>:<p className="muted">Select or add a scene.</p>)}
 {tab==='collision'&&(scene?(!preview?<CollisionEditor key={scene.id} scene={scene} runtime={renderReady?rt:null} navigation={project.navigation} disabled={!path||authoringLocked||queueWork} noProject={!path} importing={queueWork} onChange={collisionAuthoring=>editScene(s=>{s.collisionAuthoring=collisionAuthoring;})} job={collisionJob} onStatus={setStatus} onSelection={setCollisionSelectionId} initialSelection={collisionSelectionId} showWire={showWire} setShowWire={setShowWire} onOpenTab={openInspectorTab} onHint={setCollisionHint}/>:<p className="muted">Return to Edit to change the collision area.</p>):<p className="muted">Select a scene to set up collision.</p>)}
 {tab==='views'&&(scene?<EditorImportTargetContext.Provider value={{sceneId:scene.id,viewpointId:selectedView?.id}}><ViewpointEditor documentKey={String(projectRevision)} showList={false} scene={scene} selected={viewpointId||scene.entry} onSelect={setViewpointId} onOrder={orderView} readOnly={authoringLocked} change={authorChange} runtime={renderReady?rt:null} project={project} base={base} stereo={view=>view.id===scene.entry?null:<ViewStereoField sceneId={scene.id} view={view} note={stereoNotes[`view:${scene.id}:${view.id}`]} disabled={authoringLocked||!path} onChoose={ref=>{void chooseViewStereo(scene.id,view.id,ref);}} onClear={()=>{stereoNote(`view:${scene.id}:${view.id}`);authorChange(p=>{const v=viewIn(p,scene.id,view.id);if(v)delete v.stereoThumbnail;});}}/>}/></EditorImportTargetContext.Provider>:<p className="muted">Select a scene to manage its viewpoints.</p>)}
 {tab==='bubble'&&<><div className="inspector-row">
   <div className="eyebrow">FLOATING BUBBLES</div>
   {hotspot&&<div className="actions">
    <InspectorAction icon="center_focus_strong" label="Frame selected bubble" caption="Frame" hint="Center the editor camera on this bubble." disabled={authoringLocked||!canFrame} onClick={frameSelected}/>
    <InspectorAction icon="content_copy" label="Duplicate bubble" caption="Duplicate" disabled={authoringLocked||!canDuplicate} onClick={duplicate}/>
    <InspectorHelp label="Bubble placement help" hint="Place bubbles from the viewport toolbar. Select a bubble and drag its arrows to move it in 3D."/>
   </div>}
  </div><h2>{hotspot?bubbleLabel(hotspot,project,scene):'Select a bubble'}</h2>{!hotspot&&<><p className="muted">Select a bubble in the browser or add information at your current view.</p><div className="actions"><IconButton icon="chat_info" label="Add information bubble" disabled={!renderReady||!scene||busy||preview} onClick={()=>addBubble()}>Add information bubble</IconButton></div></>}{hotspot&&<EditorImportTargetContext.Provider value={{sceneId:scene?.id,bubbleId:hotspot.id,pageId:page?.id}}><fieldset className="authoring-fields" disabled={authoringLocked}>
   <Field label="Bubble type"><select aria-label="Bubble type" value={bubbleType(hotspot,project)} onChange={e=>authorChange(p=>setBubbleType(p,sceneId,hotspotId,e.target.value as 'page'|'object'|'scene'|'viewpoint'))}><option value="page">Content</option><option value="object">Object inspector</option><option value="scene">Change scene</option><option value="viewpoint">Go to viewpoint</option></select></Field>
   {hotspot.kind!=='page'&&<Field label="Destination"><select value={hotspot.target} onChange={e=>editScene(s=>{s.hotspots.find(h=>h.id===hotspotId)!.target=e.target.value;})}><option value="">Choose destination</option>{(hotspot.kind==='scene'?project.scenes:scene!.viewpoints).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>}
   {hotspot.kind==='scene'&&<Field label="Destination viewpoint"><select value={hotspot.viewpoint||''} onChange={e=>editScene(s=>{s.hotspots.find(h=>h.id===hotspotId)!.viewpoint=e.target.value||undefined;})}><option value="">Scene entry</option>{orderedViews(project.scenes.find(s=>s.id===hotspot.target)??{viewpoints:[]}).map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>}
   {hotspot.kind==='page'&&<Field label="Label"><input value={hotspot.label} onChange={e=>authorChange(p=>renameBubble(p,sceneId,hotspotId,e.target.value))}/></Field>}
   {hotspot.kind==='scene'&&project.scenes.some(s=>s.id===hotspot.target)&&<div className="inspector-row">
    <span>Open destination</span><div className="actions">
     <Jump icon="image_arrow_up" label="Inspect destination scene" caption="Scene" to={{tab:'scene',sceneId:hotspot.target}}/>
     <Jump icon="photo" label="Inspect arrival viewpoint" caption="View" to={{tab:'views',sceneId:hotspot.target,id:hotspot.viewpoint}}/>
    </div>
   </div>}
   {hotspot.kind==='viewpoint'&&scene?.viewpoints.some(v=>v.id===hotspot.target)&&<div className="inspector-row">
    <span>Open destination</span><Jump icon="photo" label="Inspect destination viewpoint" caption="View" to={{tab:'views',id:hotspot.target}}/>
   </div>}
   <InspectorSection title="Appearance & position" icon="open_with"><div className="inspector-row">Bubble settings<div className="actions"><Jump icon="image_arrow_up" label="Scene bubble overrides" caption="Scene" to={{tab:'scene',section:'overrides'}}/><Jump icon="settings" label="Tour bubble defaults" caption="Tour" to={{tab:'tour',section:'bubbles'}}/></div></div>
    <BubbleStyleEditor key={hotspot.id} scope="bubble" project={project} scene={scene} hotspot={hotspot} onChange={(style,color)=>editScene((s,p)=>{
     const index=s.hotspots.findIndex(h=>h.id===hotspotId);
     if(index<0)return;
     s.hotspots[index]=withBubbleStyle(s.hotspots[index],style);rememberColor(p,color);
    })}/>
    <Field label={`Size · ${hotspot.size||"Inherited"}`} help="At 0 the bubble inherits the scene size. Set 1 to double it or 2 to triple it."><input aria-label="Bubble size" type="range" min="0" max="4" step=".1" value={hotspot.size??0} onChange={e=>editScene(s=>{s.hotspots.find(h=>h.id===hotspotId)!.size=+e.target.value;})}/></Field><Vector label="Position" value={hotspot.position} onChange={p=>editScene(s=>{s.hotspots.find(h=>h.id===hotspotId)!.position=p;})}/></InspectorSection>
   {hotspot.kind==='page'&&<section className="bubble-content">
    <div className="inspector-row">
     <h3>Content</h3>
     {page&&<InspectorAction icon="visibility" label="Preview content" caption="Preview" hint="Open this bubble as a visitor would see it." onClick={()=>setModal({...page,title:hotspot.label})}/>}
    </div>{page?<>{page.objectSog!==undefined&&<AssetField key={page.id} label={assetText.field.labels.object} groups={['objects']} place={`page:${page.id}:object`} disabled={!path||authoringLocked} value={page.objectSog} onConvert={()=>openPly('',{sceneId,bubbleId:hotspot.id,pageId:page.id,expectedSource:page.objectSog!})} onChange={value=>authorChange(p=>{const content=p.pages.find(x=>x.id===page.id);if(content?.objectSog!==undefined)content.objectSog=value;})}/>}<details><summary>Advanced content</summary><IconButton icon="code" label="Import custom HTML" onClick={()=>run(()=>importRef('html',ref=>change(p=>{p.pages.find(x=>x.id===page.id)!.html=ref;})))}>Import HTML</IconButton></details>{page.html?<div className="notice">Custom HTML: {page.html}<Button onClick={()=>authorChange(p=>{p.pages.find(x=>x.id===page.id)!.html='';})}>Use blocks instead</Button></div>:<>{page.blocks.map((block,i)=><section className="block" key={i}><header><select aria-label="Block type" value={block.type} onChange={e=>authorChange(p=>{p.pages.find(x=>x.id===page.id)!.blocks[i].type=e.target.value as typeof block.type;})}>{['text','image','link','embed'].map(t=><option key={t}>{t}</option>)}</select><IconButton icon="delete" label="Remove content block" onClick={()=>authorChange(p=>{p.pages.find(x=>x.id===page.id)!.blocks.splice(i,1);})}/></header>{block.type==='text'?<RichTextEditor documentKey={JSON.stringify([projectRevision,page.id,i])} value={block.richText} text={block.text} base={base} disabled={authoringLocked} importImage={file=>window.studio!.importImageFile(file,true).then(added=>{assets.fieldEnv.remember(added.ref,added.name,'images');return added.ref;})} onChange={(richText,text)=>authorChange(p=>{const target=p.pages.find(x=>x.id===page.id)!.blocks[i];target.richText=richText;target.text=text;})}/>:<textarea aria-label="Block text or caption" placeholder="Caption" value={block.text} onChange={e=>authorChange(p=>{p.pages.find(x=>x.id===page.id)!.blocks[i].text=e.target.value;})}/> }{block.type!=='text'&&block.type!=='image'&&<AssetField label={/\.(?:mp4|webm|m4v|mov|ogv)(?:[?#]|$)/i.test(block.url)?assetText.field.labels.video:assetText.field.labels.link} groups={['docs','videos','sounds','images']} kinds={['document','page','video','sound','image']} place={`page:${page.id}:block:${i}`} web disabled={authoringLocked||!path} value={block.url} onChange={ref=>authorChange(p=>{p.pages.find(x=>x.id===page.id)!.blocks[i].url=ref;})}/>}{block.type==='image'&&<AssetField label={assetText.field.labels.image} groups={['images']} place={`page:${page.id}:block:${i}`} web disabled={authoringLocked||!path} value={block.url} onChange={ref=>authorChange(p=>{p.pages.find(x=>x.id===page.id)!.blocks[i].url=ref;})}/>}{i>0&&<Button onClick={()=>authorChange(p=>{const b=p.pages.find(x=>x.id===page.id)!.blocks;[b[i-1],b[i]]=[b[i],b[i-1]];})}>Move up</Button>}</section>)}<Button onClick={()=>authorChange(p=>p.pages.find(x=>x.id===page.id)!.blocks.push({type:'text',text:'',url:''}))}>＋ Add block</Button></>}</>:<Button onClick={()=>authorChange(p=>ensureBubbleContent(p,sceneId,hotspotId))}>Add content</Button>}{project.pages.some(p=>p.id!==hotspot.target)&&<details><summary>Copy existing content</summary><select aria-label="Copy existing content" value="" onChange={e=>{if(e.target.value)authorChange(p=>copyBubbleContent(p,sceneId,hotspotId,e.target.value));}}><option value="">Choose content to copy</option>{project.pages.filter(p=>p.id!==hotspot.target).map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select></details>}</section>}
   <div className="actions">
    <IconButton icon="delete" label="Delete bubble" disabled={!canDelete} onClick={removeSelected}>Delete</IconButton>
   </div>
  </fieldset></EditorImportTargetContext.Provider>}</>}

 {tab==='imports'&&<><p className="muted">Import one scene at a time. Close this window to keep editing while files import.</p><p className="import-queue-summary" role="status">{importSummary}</p><div className="import-queue-tools"><div className="actions"><IconButton icon="add" label="Add single-file SOG scenes" title="Queue standalone .sog files" disabled={!path||busy} onClick={()=>run(()=>enqueue('sog'))}>Add .sog</IconButton><IconButton icon="add" label="Add SOGS files to queue" disabled={!path||busy} onClick={()=>run(()=>enqueue('sogs'))}>Add SOGS</IconButton><IconButton icon="add" label="Add PLY files to queue" disabled={!path||busy} onClick={()=>openPly()}>Add PLY</IconButton></div><div className="actions"><Button onClick={()=>queueAction(queue.paused?'resume':'pause')}>{queue.paused?'Resume queue':'Pause after current'}</Button><Button disabled={!clearableImports} onClick={()=>queueAction('clear')}>Clear finished</Button></div></div>{queue.paused&&<p className="muted">{queue.activeId?'The current import will finish; queued files will wait.':'New files will wait until you resume the queue.'}</p>}<div className="import-jobs">{queue.jobs.map(job=><section className="import-job" key={job.id} data-state={job.state}><div className="import-job-heading"><strong>{job.name}</strong><span>{job.objectTarget?'BUBBLE OBJECT':job.replaceSceneId?'RE-IMPORT':job.kind==='sog'?'SINGLE-FILE SOG':job.kind.toUpperCase()} · {importStateName[job.state]||job.state}</span></div>{job.kind==='ply'&&<small>{job.options.format==='single'?'Single-file SOG':'Streamed SOG · '+job.options.method} · SH {job.options.maxSh}</small>}<div className="status-history-summary"><IconButton icon="schedule" className="status-history-trigger" label={'Show import history for '+job.name} onClick={event=>{const log=importLogs.get(job.id);if(log)setStatusHistory({title:job.name,log,opener:event.currentTarget});}}/><p className="import-progress" role="status">{job.state==='running'&&!job.error&&<LoadingRing small/>}{importLine(job)}</p></div>{job.detail&&!job.error&&<small className="import-result-detail">{job.detail}</small>}{job.state==='completed'&&job.objectTarget&&job.result?.source&&<button type="button" onClick={()=>{closeUtility();assets.show(job.result!.source!);}}>{assetText.field.showInAssets}</button>}<div className="actions">{['queued','running'].includes(job.state)&&<Button onClick={()=>queueAction('cancel',job.id)}>Cancel</Button>}{['failed','cancelled'].includes(job.state)&&queue.activeId!==job.id&&<><Button onClick={()=>queueAction('retry',job.id)}>Retry</Button><Button onClick={()=>queueAction('dismiss',job.id)}>Dismiss</Button></>}</div></section>)}</div>{!queue.jobs.length&&<p className="muted">Choose standalone .sog files, SOG metadata folders, or PLY files to convert. You can select multiple files to queue a batch.</p>}</>}
 {tab==='asset'&&assets.inspector}
 {tab==='performance' &&<PerformanceEditor key={projectRevision} project={project} change={utilityChange} runtime={rt} session={performanceSession} setSession={setPerformanceSession}/>}
 
  </>;

 if(!window.studio)return <div className="browser-editor"><div className="eyebrow">3DGS Perspectives Studio</div><h1>Built for your desktop.</h1><p>Author tours in the Windows app to access large local files and export complete folders.</p><code>npm run build<br/>npm run launcher<br/>npm run editor</code><p>The exported viewer runs in any compatible browser.</p><a href="index.html">Open viewer →</a></div>;
 return <WorkspaceLinks.Provider value={navigate}><EditorImportContext.Provider value={importResource}><AssetFieldContext.Provider value={assets.fieldEnv}><main className="studio" style={{...panels.style,...glassVariables(project.appearance)} as React.CSSProperties}><header className="studio-header"><div className="brand" role="img" aria-label="3DGS Perspectives Studio"><div><span className="brand-heading">3DGS <b>Perspectives</b></span><small>Studio</small></div></div>{studioBuild.experimental&&<span className="studio-build-badge" title={`${studioBuild.branch||'Experimental build'} · ${studioBuild.shortCommit||'unknown commit'}${studioBuild.dirty?' · includes local changes':''}`}>Experimental</span>}<EditorMenus groups={menus}/><div className="project-name">{project.title}<span>{dirty?'Unsaved changes':path?'Saved project':'No project open'}</span></div><div className="actions"><Button disabled={!path||busy} title={off(W.project,W.busy)||"Save project (Ctrl+S)"} onClick={save}><Icon name="save"/>Save</Button><Button disabled={!scene} title={off(W.scene)||"Preview visitor experience"} onClick={()=>setVisitor(!preview)}>{preview?'Edit':'Preview'}</Button><Button primary disabled={!path||busy||queueWork} onClick={openPublish} title={off(W.project,W.busy,W.queue)||publishBadge||'Publish tour'}><Icon name="ios_share"/>Publish{publishBadge&&<span aria-hidden="true" className={publishBadge==='Up to date'?'publish-current-check':'dot'}>{publishBadge==='Up to date'?'✓':''}</span>}</Button></div></header>
 {panels.layout.browser&&<aside className="scene-sidebar"><AssetsTabContent.Provider value={assets.list}><ObjectBrowser key={projectRevision} project={project} scene={scene} base={base} runtime={rt} scope={browserScope} onScope={setBrowserScope} selected={browserScope==='scenes'?sceneId:browserScope==='views'?(viewpointId||scene?.entry||''):hotspotId} onOrder={orderView} onView={id=>{setViewpointId(id);openPanel('views');}} onBubble={id=>{setHotspotId(id);openPanel('bubble');}} readOnly={authoringLocked} sceneActions={sceneActions} sceneFiles={sceneFilesState.files} sceneReplacing={replacingScenes} replaceDisabled={!path||busy} onClose={()=>panels.toggle('browser')}>
 <div className="browser-add actions">{browserScope==='scenes'?<><IconButton ref={newSceneButton} icon="add" label="New scene" title="Add a scene from a file, a folder, a PLY or the web" disabled={!path||authoringLocked} onClick={()=>setNewSceneOpen(true)}>New scene</IconButton></>:browserScope==='views'?<IconButton icon="photo_camera" label="Capture viewpoint" disabled={!renderReady||!scene||authoringLocked} onClick={captureView}>Capture view</IconButton>:browserScope==='assets'?assets.footer:<IconButton icon="add" label="Place information bubble" disabled={!renderReady||!scene||authoringLocked} onClick={placeBubble}>Place bubble</IconButton>}</div>
 <div className="sidebar-footer"><IconButton icon="settings" label="Tour settings" onClick={()=>openPanel('tour')}>Tour settings</IconButton><IconButton icon="schedule" label="Import queue" onClick={()=>openPanel('imports')}>Import queue {queue.jobs.filter(j=>['queued','running'].includes(j.state)).length||''}</IconButton></div></ObjectBrowser></AssetsTabContent.Provider></aside>}
 <section className="workspace">{collisionHint&&tab==='collision'&&<div className="collision-hint" role="status">{collisionHint}</div>}<div className="workspace-toolbar">{!panels.layout.browser&&<IconButton icon="menu" label="Show browser panel" onClick={()=>panels.show('browser')}/>}{!preview&&!utility&&trail.buttons}<small className="workspace-state">{preview?'Visitor preview':'Edit scene'}</small><span>{scene?.name||'Your next destination'}</span>{preview&&<div className="mobile-setting"><MobileControlSetting value={mobile.choice} onChange={mobile.setChoice}/></div>}<div className="actions"><IconButton icon="undo" label="Undo" disabled={historyLocked||!undo.current.length} onClick={()=>history('undo')}/><IconButton icon="redo" label="Redo" disabled={historyLocked||!redo.current.length} onClick={()=>history('redo')}/>{!panels.layout.inspector&&<IconButton icon="tune" label="Show inspector panel" onClick={()=>panels.show('inspector')}/>}</div></div><div className="canvas-wrap"><Stage onReady={setRt}/>{renderReady&&rt&&!preview&&navMode!=='explore'&&<ViewportControls rt={rt}/>}{measuring&&scene&&rt&&<MeasureTool dock={rulerDock} rt={rt} scene={scene} settings={measureSettings} calibrate={ruler!.calibrate} apply={applyScale} close={closeRuler} collision={()=>{setRuler(undefined);openPanel("collision");}}/>}<SceneLoading runtime={rt}/><SceneUnavailable issue={renderIssue?.sceneId===sceneId?renderIssue:null} disabled={busy||queue.jobs.some(j=>j.replaceSceneId===sceneId&&['queued','running'].includes(j.state))} onReplace={()=>{setVisitor(false);openPly(sceneId);}} onRetry={()=>{if(scene)void rt?.load(project,hosting,base,scene.id);}}/>{!scene&&<div className="empty-state"><div className="eyebrow">YOUR WORLD, CONNECTED</div><h1>{path?'Add your first scene.':<>Every place<br/>has a story.</>}</h1><p>{path?'Add a compact single-file SOG scene, a streamed SOG folder, or convert a Gaussian splat PLY file. Your originals stay untouched.':'Create a project or open an existing tour to continue its story.'}</p><div className="actions">{path?<><IconButton icon="add" label="Add single-file SOG scenes" disabled={busy} onClick={()=>run(()=>enqueue('sog'))}>Add .sog</IconButton><IconButton icon="add" label="Add SOGS scenes" disabled={busy} onClick={()=>run(()=>enqueue('sogs'))}>Add SOGS scenes</IconButton><IconButton icon="add" label="Import PLY scenes" disabled={busy} onClick={()=>openPly()}>Import PLY scenes</IconButton></>:<><IconButton icon="add" label="New project" disabled={busy||queueWork} onClick={newProject}>New project</IconButton><IconButton icon="folder_open" label="Open project" disabled={busy||queueWork} onClick={openProject}>Open project</IconButton></>}</div>{!path&&<RecentProjectsList entries={recent.entries} disabled={busy||queueWork} onOpen={openRecent} onForget={recent.forget}/>}</div>}{scene&&<><div className="canvas-badge"><span className="dot"/>{preview?'Visitor preview':'Scene workspace'} · {scene.source||hosting.sceneUrls[scene.id]?sourceLabel+' / RADIX':'NO SOURCE'}</div>{!preview&&<div className="canvas-tools"><IconButton icon="ruler" label="Measure & Scale" aria-pressed={measuring} disabled={!renderReady||busy} onClick={()=>measuring?closeRuler():startRuler()}/><IconButton icon="photo_camera" label="Capture viewpoint" disabled={!renderReady||busy} onClick={captureView}/><IconButton icon="add" label="Place bubble on scene" disabled={!renderReady||busy} onClick={placeBubble}/><IconButton icon="chat_info" label="Add bubble ahead" disabled={!renderReady||busy} onClick={()=>addBubble()}/><IconButton icon="center_focus_strong" label="Frame selected object" disabled={!canFrame} onClick={frameSelected}/></div>}<div className="editor-modes">{orderedModes(scene.modes).map(m=><button key={m} className={navMode===m?'active':''} disabled={!renderReady} title={off(W.loaded)} onClick={()=>rt?.setMode(m)}><Icon name={m==='explore'?'directions_walk':m==='fly'?'drone':'photo'}/>{modeName[m]}</button>)}</div></>}{preview&&<ViewpointStory project={project} scene={scene} view={scene?.viewpoints.find(v=>v.id===rt?.currentViewpoint)} runtime={rt} base={base}/>} {preview&&renderReady&&<TouchPad runtime={rt} enabled={mobile.enabled} mode={navMode}/>}</div><footer className="statusbar"><div className="status-history-summary"><IconButton icon="schedule" className="status-history-trigger" label="Show status history" onClick={event=>setStatusHistory({title:'Editor status',log:editorLog,opener:event.currentTarget})}/><span role="status" aria-busy={busy||undefined}>{busy&&<LoadingRing small/>}{collisionState.working?<button className="collision-job-status" onClick={()=>{setSceneId(collisionState.sceneId);setPreview(false);openPanel('collision');}}>{collisionState.sceneName} · {collisionState.progress?.phase||'Generating collision…'} · View progress</button>:status}</span></div><small>Y-UP · METERS · RADIX PREVIEW</small></footer></section>
 {panels.layout.inspector&&<aside className="inspector"><div className="inspector-tabs">{['scene','collision','views','bubble','asset'].map(t=><button className={tab===t?'active':''} key={t} onClick={()=>{if(measuring)setRuler(undefined);setTab(t);}}>{t==='asset'?assetText.inspectorTab:t==='views'?'View':t==='bubble'?'Bubble':t==='collision'?'Collision':'Scene'}</button>)}<IconButton icon="close" label="Hide inspector panel" onClick={()=>panels.toggle('inspector')}/></div><div className="inspector-body" data-panel={measuring?undefined:tab}>{measuring?<div className="ruler-dock" ref={setRulerDock}/>:!utility&&inspectorContent}</div></aside>}
 {panels.layout.browser&&panels.separator('browser')}{panels.layout.inspector&&panels.separator('inspector')}
 {utility&&!plyOpen&&<div className="modal-shade"><section className="dialog tour-settings-dialog" role="dialog" aria-modal="true" aria-label={tab==='imports'?'Import queue':'Tour settings'}><header>{tab==='imports'?<div className="utility-dialog-heading"><Icon name="schedule"/><h2>Import queue</h2></div>:<div className="settings-tabs">{trail.buttons}{['tour','performance'].map(value=><button key={value} className={tab===value?'active':''} onClick={()=>setTab(value)}>{value==='tour'?'Tour':'Performance'}</button>)}</div>}
   {tab==='tour'&&<div className="settings-jumps">
    <Jump icon="directions_walk" label="Movement defaults" caption="Movement" to={{tab:'tour',section:'movement'}}/>
    <Jump icon="photo" label="Tour branding" caption="Brand" to={{tab:'tour',section:'branding'}}/>
    <Jump icon="chat_info" label="Bubble defaults" caption="Bubbles" to={{tab:'tour',section:'bubbles'}}/>
   </div>}<IconButton icon="close" label="Close settings" onClick={closeUtility}/></header>
   <div className="tour-settings-body">
    {tab==='imports'?inspectorContent:<fieldset className="authoring-fields" disabled={busy}>{inspectorContent}</fieldset>}
   </div>
  </section></div>}
 {candidate&&<ConfirmFirstView name={candidate.name} decide={slot=>{setPromote('');if(slot!==null)orderView(candidate.id,slot,true);}}/>}
 {preferences&&<div className="modal-shade"><section className="dialog" role="dialog" aria-modal="true" aria-label="Editor preferences"><header><h2>Editor preferences</h2><IconButton icon="close" label="Close preferences" onClick={()=>setPreferences(false)}/></header><p className="muted">These choices stay on this computer.</p><h3>Panels</h3><label className="check"><input type="checkbox" checked={panels.layout.browser} onChange={()=>panels.toggle('browser')}/>Show browser</label><label className="check"><input type="checkbox" checked={panels.layout.inspector} onChange={()=>panels.toggle('inspector')}/>Show inspector</label><Button onClick={panels.reset}>Reset panel layout</Button><h3>Preview controls</h3><MobileControlSetting value={mobile.choice} onChange={mobile.setChoice}/></section></div>}
 {statusHistory&&<StatusLogDialog history={statusHistory} onClose={()=>setStatusHistory(null)}/>}
 {publishOpen&&<EditorPublishing key={projectRevision} project={project} hosting={hosting} notice={publishNotice} onOpenProject={(snapshot,words)=>{accept(snapshot);setPublishNotice(words);}} confirmLeave={()=>!dirty||confirm('Open another project and keep current changes only in autosave?')} onClose={()=>{setPublishNotice('');closePublish();}} onShowScene={id=>{closePublish();setSceneId(id);setTab('scene');}} onStatus={setPublishSignal} onLog={line=>editorLog.append(line)} onHosting={value=>{if(closingRef.current||busyRef.current)return;change(()=>{});setHosting(value);setPublishSaved(n=>n+1);}}/>}
 {historyOpen&&<GitPanel project={project} hosting={hosting} onBusy={value=>{busyRef.current=value;setBusy(value);}} onSaved={(s,created)=>{if(live.current===project){live.current=s.project;setProject(s.project);setDirty(false);}else{const latest=structuredClone(live.current);live.current=latest;setProject(latest);setDirty(true);}setStatus(created?'Tour version saved.':'No tour changes to save.');}} onRestored={s=>{accept(s);setStatus('Tour restored from Git history.');}} onClose={()=>setHistoryOpen(false)}/>}
 {help&&<EditorHelp topic={help} onClose={()=>setHelp(null)}/>}
 {assets.dialogs}
 {modal&&<ContentModal page={modal} base={base} runtime={rt} onClose={()=>setModal(null)}/>}
 {recovery&&<div className="modal-shade"><section className="dialog"><h2>Recover unsaved changes?</h2><p>A recovery copy exists for this project.</p><div className="actions"><Button primary onClick={()=>run(async()=>{const restored=ProjectSchema.parse(recovery.project) as Project,restoredHosting=HostingSchema.parse(recovery.hosting) as Hosting;live.current=restored;liveHosting.current=restoredHosting;setProject(restored);setHosting(restoredHosting);setDirty(true);setRecovery(null);})}>Recover</Button><Button onClick={()=>setRecovery(null)}>Use saved version</Button></div></section></div>}
 {validation&&<div className="modal-shade"><section className="dialog"><h2>{validation.length?'Project needs attention':'Project validated'}</h2>{validation.length?<ul>{validation.filter(e=>!e.startsWith(missingAssetLine)).map((e,i)=><li key={i}>{e}</li>)}{validation.some(e=>e.startsWith(missingAssetLine))&&<li>{assetText.messages.missing(validation.filter(e=>e.startsWith(missingAssetLine)).length)} <Button onClick={()=>{setValidation(null);assets.showMissing();}}>{assetText.messages.showInAssets}</Button></li>}</ul>:<p>Scene links and local asset references are valid. Remote sources are checked when loaded.</p>}<Button onClick={()=>setValidation(null)}>Close</Button></section></div>}
 {deleteSceneId&&<DeleteSceneDialog project={project} sceneId={deleteSceneId} replacing={deleteSceneId in replacingScenes} disabled={authoringLocked} linkLabel={(bubble,from)=>bubbleLabel(bubble,project,from)}
  onKeep={()=>{const id=deleteSceneId;setDeleteSceneId('');focusSceneRow(id);}}
  onDelete={()=>{if(busyRef.current||previewRef.current)return;const id=deleteSceneId,name=sceneName(id),at=live.current.scenes.findIndex(s=>s.id===id);for(const job of queue.jobs)if(job.replaceSceneId===id&&['queued','running'].includes(job.state))queueAction('cancel',job.id);change(p=>deleteScene(p,id));setDeleteSceneId('');const next=live.current.scenes[Math.min(at,live.current.scenes.length-1)]?.id;if(next){selectScene(next);focusSceneRow(next);}setStatus(assetText.deleteScene.deleted(name));}}/>}
 {newSceneOpen&&<NewSceneDialog localDisabled={!path||busy} webDisabled={!path||authoringLocked} onClose={closeNewScene} onChoose={chooseNewScene} onAddHosted={(url,note)=>{if(addScene(url,note))setNewSceneOpen(false);}}/>}
 {plyOpen&&<div className="modal-shade"><section className="dialog" role="dialog" aria-modal="true" aria-label={plyObject?'Convert a bubble object':plyReplaceId?assetText.scenes.replaceFiles.replace('…',''):'Import PLY scenes'}>
  <h2>{plyObject?'Convert a bubble object':plyReplaceId?assetText.scenes.replaceFiles.replace('…',''):'Convert PLY scenes'}</h2>
  <p>{plyObject?'The converter creates one .sog and attaches it to this bubble. You can keep editing its story while conversion runs.':plyReplaceId?'Choose a replacement in the same coordinate system. Views, stories, links, alignment, audio and colliders are preserved. The old source stays active until import succeeds.':'The bundled converter uses your GPU when available, with a CPU fallback. Original files are preserved.'}</p>
  {plyReplaceId&&<InspectorSection title="Use an existing SOG scene" icon="folder_open" defaultOpen>
   <p>Choose a standalone .sog, select meta.json or lod-meta.json from a SOG folder, or choose the .zip a SOG scene was downloaded as.</p>
   <div className="actions"><Button disabled={busy} onClick={()=>run(()=>replaceSplat({kind:'sog'}))}>Choose .sog &amp; replace</Button>
   <Button disabled={busy} onClick={()=>run(()=>replaceSplat({kind:'sogs'}))}>Choose SOGS &amp; replace</Button></div>
  </InspectorSection>}
  {plyReplaceId&&<InspectorSection title="Use a scene on the web" icon="link"><HostedSceneForm autoFocus={false} submitLabel="Check & replace" disabled={busy} onAccept={(url,note)=>{const id=plyReplaceId,nextHosting=structuredClone(liveHosting.current);change(p=>setSceneSource(p,nextHosting,id,url,false));liveHosting.current=nextHosting;setHosting(nextHosting);closePly();setStatus(note?`Scene source replaced. ${note}`:'Scene source replaced by its address on the web. Views, bubbles and collision are kept.');}}/></InspectorSection>}
  <InspectorSection title="Convert a PLY file" icon="add" defaultOpen>
   {!plyObject&&<><Field label="Output format"><select value={plyFormat} onChange={e=>setPlyFormat(e.target.value as SogConversionFormat)}>
    <option value="streamed">Streamed SOG (LoD)</option><option value="single">Single-file SOG (.sog)</option>
   </select></Field>
   <p className="muted">{plyFormat==='single'?singleSogHelp:'Best for large scenes. Reduced levels load an overview first and finer detail streams as visitors move. Keep lod-meta.json and its companion files together.'}</p></>}
   <Field label="Processing"><select value={plyCompute} onChange={e=>setPlyCompute(e.target.value as 'auto'|'gpu'|'cpu')}><option value="auto">Automatic · GPU preferred</option><option value="gpu">GPU only</option><option value="cpu">CPU only</option></select></Field>
   <Field label="Maximum SH degree"><select value={plySh} onChange={e=>setPlySh(Number(e.target.value))}>{[3,2,1,0].map(n=><option key={n} value={n}>{n}{n===3?' · full view-dependent color':n===0?' · smallest output':''}</option>)}</select></Field>
   {!plyObject&&plyFormat==='streamed'&&<>
    <Field label="LoD reduction method"><select value={plyMethod} onChange={e=>setPlyMethod(e.target.value as 'adaptive'|'uniform')}><option value="adaptive">Adaptive · preserve visual detail</option><option value="uniform">Uniform · faster conversion</option></select></Field>
    <Field label="Reduced LoD levels"><input type="number" min="1" max="7" value={plyLevels} onChange={e=>setPlyLevels(Math.max(1,Math.min(7,Number(e.target.value))))}/></Field>
    <label className="check"><input type="checkbox" checked={plyHeadsetOverview&&plyLevels<7} disabled={plyLevels>=7} aria-describedby="ply-headset-overview-help" onChange={e=>setPlyHeadsetOverview(e.target.checked)}/>Add headset overview</label>
    <p className="muted" id="ply-headset-overview-help">{plyLevels>=7?'Choose six or fewer reduced levels to leave room for a headset overview.':'Adds lower-cost 210,000- and 90,000-splat tiers when there is room and they cut the splat count by at least 25%. Keeps your finer tiers and takes extra conversion time.'}</p>
    <details><summary>Streaming chunks</summary>
     <Field label="Splats per chunk"><input type="number" min="16384" max="2097152" step="1024" value={plyChunkCount} onChange={e=>setPlyChunkCount(Math.max(16384,Math.min(2097152,Number(e.target.value))))}/></Field>
     <Field label="Chunk extent · meters"><input type="number" min="1" max="1024" step="1" value={plyChunkExtent} onChange={e=>setPlyChunkExtent(Math.max(1,Math.min(1024,Number(e.target.value))))}/></Field>
    </details>
    <p className="muted">Large streamed scenes use uniform reduction if GPU acceleration is unavailable.</p>
   </>}
   <p className="muted">Color and position compression are lossy.</p>
   <Button primary disabled={busy} onClick={()=>run(queuePly)}>Choose PLY &amp; queue</Button>
  </InspectorSection>
  <div className="actions"><Button disabled={busy} onClick={closePly}>Close</Button></div>
 </section></div>}
 </main></AssetFieldContext.Provider></EditorImportContext.Provider></WorkspaceLinks.Provider>;
}


// Development builds (and so every browser check) fail on a {placeholder}, undefined or NaN reaching the screen.
if(import.meta.env.DEV)watchUnfilledText();
createRoot(document.getElementById('root')!).render(<Editor/>);
