import {continuousDrag,editorDragOwns,cancelEditorDrag} from './continuous-drag';
import {problemText} from './problem-text';
import type {BubbleSurface,pickBubble} from './surface-pick';
import {movementSpeed,vrWorldScale,walkingSettings,walkStepHeight,DEFAULT_WALK_STEP_HEIGHT} from '../shared/navigation-settings.mjs';
import {scaleTrackedRig,rigidXRViews} from '../shared/xr-scale.mjs';
import {richTextPlainText} from '../shared/rich-text.mjs';
import {moveViewGeometry,viewFromCamera} from '../shared/view-authoring.mjs';
import {viewForBounds} from '../shared/scene-view.mjs';
import {keyboardMotion,isJumpKey,lookRotation} from '../shared/navigation-input.mjs';
import {resolveBubbleStyle} from '../shared/appearance.mjs';
import {bubbleAppearance,resolveBubbleSettings,bubbleLabel,bubbleType,bubbleOcclusionLimit,pathYaw} from '../shared/bubbles.mjs';
import {BackgroundLayer,displayColor} from './background';
import {ObjectInspectionPass} from './object-inspection-pass';
import {SceneBackdrop} from './scene-backdrop';
import {PerformanceSettingsSchema,viewpointPerformanceSettings} from '../shared/performance.mjs';
import {AdaptiveDetailController} from '../shared/adaptive-detail.mjs';
import {AdaptiveXRRefreshController} from '../shared/adaptive-xr-refresh.mjs';
import {FramePerformanceTracker} from './frame-performance';
import type {PerformanceSettings} from './model';
import * as THREE from 'three';
import {createRadixBackend} from './rendering/radix';
import type {SplatBackend,SplatAssetGroup} from './rendering/backend';
import {radixRenderSettings,radixPerformanceSettings,radixAdaptiveXrEntryScale,guardedXrEntryBudget,guardedXrFocusBudget} from '../shared/radix-performance.mjs';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import type { Project,TourScene,Hosting,Mode,Viewpoint,Hotspot,Page,Transform,Vec3,TourDestination,CollisionVolume,SceneLink } from './model';
import {CollisionSelectionLayer} from './collision-selection';
import { sceneUrl } from '../shared/project.mjs';
import {radixSourceIssue} from '../shared/radix-source.mjs';
import {VoxelWalker} from '../shared/voxel/walker.mjs';
import {VoxelFlyer,findClearSphere,sphereFits} from '../shared/voxel/flyer.mjs';
import {capsuleFits} from '../shared/voxel/floor.mjs';
import {nearestStandable,clickRoute} from '../shared/voxel/placement.mjs';
import {traceTeleportArc,walkTeleportArc,flyTeleportArc,TELEPORT_ARC_POINTS} from '../shared/voxel/teleport-arc.mjs';
import type {VoxelCollision} from '../shared/voxel/collision.mjs';
import {isVoxelCollision} from '../shared/voxel-collision-files.mjs';
import {voxelCollisionUrls,loadVoxelCollision,sceneTransformMatches,STALE_COLLISION_MESSAGE,OLD_COLLISION_MESSAGE} from '../shared/voxel-collision-load.mjs';
import {frameArea} from '../shared/collision-outline.mjs';
import {VoxelCollisionView} from './voxel-collision-view';
import {xrMotion,stick,xrPinchTurn} from '../shared/xr-controls.mjs';
import {badge,updateBadge,badgeVisibility,panel,imagePanel,releaseUI} from './spatial-ui';
import {XRContent,XR_CONTENT_CARD} from './xr-content';
import {TourAudio} from './tour-audio';
import {ViewNavigation,defaultPlaneBounds,scenePicture,sceneStereoPicture} from '../shared/viewpoints.mjs';
import {depthRange,stereoBase,eyeShift,rayGrid,isOutdatedCapture,visitorMetre,STEREO_IPD,STEREO_SIZE,STEREO_QUALITY} from '../shared/stereo-preview.mjs';
import {ViewGeometry} from './view-geometry';
import {WalkRoute} from './walk-route';
import {CollisionHint,type ManualMotion} from './collision-hint';
import {CollisionHintMesh} from './collision-hint-mesh';
import {markerModes,modeName,orderedModes,returnView} from './tour-navigation';
import {createWristPanel} from './wrist-panel';
import {XRAttached,type XRHead} from './xr-attached';
import {XRLoadingCard,LOADING_CARD} from './xr-loading-card';
import {WristNavigation} from './wrist-navigation';
import {WristShortcuts} from './wrist-shortcuts';
import {highlightWristDock} from './wrist-dock';
import {loadLiveDetail,saveLiveDetail,loadStationaryDetail,loadXrComfortShield,saveStationaryDetail,saveXrComfortShield} from '../shared/visitor-preferences.mjs';
import {XrComfortShield} from './xr-comfort-shield';
import {XRShell} from './xr-shell';
import {XRHome,HOME_PANEL} from './xr-home';

export interface SceneLoadState {sceneId:string;name:string;cover:string;fallbackCover:string;/** the scene's stereo preview for the VR loading card (issue #21), when it has one */stereo?:string;phase:string;completed:number;total:number}
export interface SceneRenderIssue {sceneId:string;message:string;unsupported:boolean}
export interface XRSessionIssue {
 action:'enter'|'exit';
 phase:'support'|'request'|'initialize'|'exit'|'lost';
 message:string;
 name:string;
 code?:number|string;
 detail:string;
}
/**
 * Where the visitor was when the graphics device was lost (src/ui.tsx Stage replaces the runtime): the replacement
 * opens the same scene, in the same mode, at the same place. `pose` is set once the scene was showing and the visitor
 * moves freely (Walk, Free fly); in Viewpoints the viewpoint is the place.
 */
export interface RendererRecovery {
 project:Project|null;hosting:Hosting;base:string;
 sceneId?:string;viewpoint?:string;mode:Mode;preferredMode?:Mode;
 pose?:{rig:[number,number,number];yaw:number;pitch:number;feet?:[number,number,number]};
 /** A VR session was showing: it was ended, and the replacement says so. */
 xr:boolean;
}
type HudMount='hand'|'fallback';
/**
 * How the active scene's voxel collision stands. `none`: the scene has none (or
 * names collision from before voxels, which is ignored). `loading`: movement
 * waits for it. `ready`: in use. `stale`: loaded, but the scene has been moved
 * since it was generated, so it is not used. `failed`: it could not be loaded.
 */
export type CollisionState='none'|'loading'|'ready'|'stale'|'failed';
type Point3={x:number;y:number;z:number};
// The walking capsule is in world metres, whatever the scene's or the visitor's scale.
const WALK_RADIUS=.2;
// Kept between the eye and the capsule's top, so the view's near plane stays out of a ceiling the capsule touches.
const WALK_HEADROOM=.1;
// How far a crouch lowers the eye and the capsule, where the capsule has that much to give.
const CROUCH_DROP=.6;
// A wheel notch or a drag asks a walker for a displacement. It is taken as velocity, at this share per second.
const WALK_NUDGE_RATE=8;
// Splat picking visits every pick point for each ray, so an arc over splats is tested in chords of five steps.
const SPLAT_ARC_STRIDE=5;
const TELEPORT_VALID=0x9fffc8,TELEPORT_INVALID=0xff665e;
const BUBBLE_RELEASE_DIRECTION=Math.cos(THREE.MathUtils.degToRad(3));
const v=(a:Vec3)=>new THREE.Vector3(...a);
function apply(o:THREE.Object3D,t:Transform){o.position.fromArray(t.position);o.rotation.set(...t.rotation,'YXZ');o.scale.setScalar(t.scale);o.updateMatrixWorld(true);}
function release(o:THREE.Object3D){o.traverse(c=>{if(c instanceof THREE.Mesh){c.geometry.dispose();for(const m of Array.isArray(c.material)?c.material:[c.material]){(m as THREE.MeshBasicMaterial).map?.dispose();m.dispose();}}});o.removeFromParent();}
function label(text:string,width=768,height=128,bg='#16323a'){
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const c=canvas.getContext('2d')!;
 c.fillStyle=bg;c.fillRect(0,0,width,height);c.strokeStyle='#579e94';c.lineWidth=3;c.strokeRect(2,2,width-4,height-4);c.fillStyle='#ecf7f3';c.font='32px system-ui';
 const words=text.split(/\s+/);let line='',y=48;for(const w of words){if(c.measureText(line+w).width>width-40){c.fillText(line,20,y);line='';y+=42;}line+=w+' ';}c.fillText(line,20,y);
 const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;return tex;
}
interface TransparentRenderItem{object:THREE.Object3D|null;groupOrder:number|null;renderOrder:number|null;z:number|null;id:number|null}
/** An overlay root is a Scene attached beneath the scene being rendered. */
function inOverlay(object:THREE.Object3D|null){
 for(;object;object=object.parent)if((object as THREE.Scene).isScene)return object.parent!==null;
 return false;
}
/** Three's stable back-to-front order, with every overlay item after the scene's. */
function overlayLast(a:TransparentRenderItem,b:TransparentRenderItem){
 const rank=Number(inOverlay(a.object))-Number(inOverlay(b.object));
 return rank||(a.groupOrder??0)-(b.groupOrder??0)||(a.renderOrder??0)-(b.renderOrder??0)||(b.z??0)-(a.z??0)||(a.id??0)-(b.id??0);
}
function drawWithTransparentList(object:THREE.Object3D){
 const material=(object as THREE.Mesh).material;
 for(const item of Array.isArray(material)?material:material?[material]:[])if(!item.transparent){item.transparent=true;item.needsUpdate=true;}
}

export class TourRuntime {
 readonly collisionSelection=new CollisionSelectionLayer();private selectionRequest?:{sceneId:string;volumes:CollisionVolume[];selected:string;mode:'translate'|'rotate'|'scale'};private collisionPick?:{type:'ball'|'box';operation:'add'|'remove'};private lastSelectionTint=0;private gizmoDragged=false;private directWallAxis:'X'|'Y'|'Z'|undefined;private viewPick='';private geometryTool:'translate'|'rotate'='translate';readonly walker=new VoxelWalker(null);private readonly flyer=new VoxelFlyer(null);private readonly walkNudge=new THREE.Vector2();onViewPickCancel=()=>{};
 onCollisionVolume=(volume:CollisionVolume)=>{};onCollisionSelect=(id:string)=>{};onCollisionPlace=(point:Vec3,type:'ball'|'box',operation:'add'|'remove',distance:number)=>{};onCollisionPickCancel=()=>{};
 readonly viewGeometry=new ViewGeometry();private navigator?:ViewNavigation;private viewXROffset=new THREE.Vector3();/** A view's picture (and stereo preview) to take once it has been drawn; `pose` is where a jump without a flight put the camera, so that a scene opened in Free fly, which leaves the view behind (currentViewpoint ''), still counts as showing it while the camera stays there. */private thumbnailPending?:{id:string;after:number;pose?:string};onViewpointThumbnail=(id:string,data:string)=>{};/** A view the author went to while the scene was still opening (editing): the scene opens there instead of at its starting view, so the visit and its picture are not lost. */private arrivalView?:string;private stereoPending?:{sceneId:string;id:string;target:'scene'|'view';pose?:string};/** What the last stereo capture measured, for checks and diagnostics. */stereoMeasure?:{near:number;far:number;hfov:number;base:number;shift:number;cropWidth:number;unit:number};/** A new stereo preview of the active scene's starting view (issue #21): a JPEG data address, null when nothing was near enough to measure, undefined when the capture gave way to a move. */onSceneStereoThumbnail=(sceneId:string,data:Promise<string|null|undefined>)=>{};/** The same for a view other than the scene's captured starting view (issue #21): its own stereo preview, captured with its picture. */onViewStereoThumbnail=(sceneId:string,viewId:string,data:Promise<string|null|undefined>)=>{};onViewGeometry=(id:string,patch:Partial<Viewpoint>)=>{};
 readonly audio=new TourAudio();private flight?:{start?:number;duration:number;from:THREE.Vector3;to:THREE.Vector3;fromYaw:THREE.Quaternion;toYaw:THREE.Quaternion;pitch:number;targetPitch:number};private descriptionLabel?:THREE.Mesh;
 readonly overlay=new THREE.Scene();readonly viewMarkers=new THREE.Group();readonly routes=new WalkRoute(this.overlay);readonly renderer:SplatBackend['renderer'];readonly scene=new THREE.Scene();readonly camera=new THREE.PerspectiveCamera(65,1,.05,20000);readonly rig=new THREE.Group();readonly content=new THREE.Group();readonly bubbles=new THREE.Group();readonly hud=new THREE.Group();readonly gizmo:TransformControls;
 performanceTransition:Promise<void>=Promise.resolve();
 onPointerCapture=(captured:boolean)=>{};
 private readonly collisionHint=new CollisionHint();
 private hintMesh?:CollisionHintMesh;
 get pointerCaptured(){return document.pointerLockElement===this.renderer.domElement&&!editorDragOwns(this.renderer.domElement);}
 async capturePointer(){
  if(this.editing||this.blocked||this.renderer.xr.isPresenting||this.mode==='jumps'||!this.ready||this.collisionMovementBlocked)return false;
  this.audio.unlock();this.renderer.domElement.focus();
  try{await this.renderer.domElement.requestPointerLock();return this.pointerCaptured;}catch{return false;}
 }
 releasePointer(){if(this.pointerCaptured)document.exitPointerLock();}
 private performanceListeners=new Set<(settings:PerformanceSettings)=>void>();
 private performanceBase:PerformanceSettings=PerformanceSettingsSchema.parse({});
 /** Tour/preset and visitor adjustments, before sparse scene overrides. */
 get basePerformanceSettings(){return this.performanceBase;}
 private adaptiveDetail=new AdaptiveDetailController();
 private adaptiveRefresh=new AdaptiveXRRefreshController();
 readonly framePerformance=new FramePerformanceTracker();
 get adaptiveDetailScale(){return this.adaptiveDetail.scale;}
 subscribePerformance(listener:(settings:PerformanceSettings)=>void){this.performanceListeners.add(listener);return()=>{this.performanceListeners.delete(listener);};}
 private appliedAdaptiveScale=1;private adaptiveBaseBudget=4_000_000;private pendingDestination?:{id:string;viewpoint?:string};
 private discountXrEntryRear=false;
 private lastViewpoints=new Map<string,string>();private selectedViewpoint='';
 get currentViewpoint(){return this.selectedViewpoint;}
 set currentViewpoint(id:string){if(id===this.selectedViewpoint)return;this.selectedViewpoint=id;this.applyScenePerformance();}
 showViewpoints=false;swapSticks=false;xrFly=false;onViewpoint=(id:string)=>{};
 private readonly reducedMotion=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
 private bubbleOcclusion=new WeakMap<THREE.Object3D,{at:number;eye:THREE.Vector3;point:THREE.Vector3;hidden:boolean;blockedCount:number}>();private occlusionCursor=0;
 private preferredMode?:Mode;
 private movementMode:Mode='jumps';
 get mode(){return this.movementMode;}
 set mode(mode:Mode){
  if(mode===this.movementMode)return;
  const changesDetailPriority=(mode==='jumps')!==(this.movementMode==='jumps');
  this.movementMode=mode;
  if(changesDetailPriority&&this.renderer?.xr.isPresenting)this.syncAdaptiveSettings(true,true);
 }
 // The room's forward direction is independent of the authored tour heading.
 private xrLocalYaw?:number;
 private requestedXRExit=false;
 private enteringXR=false;
 private currentXRSessionIssue:XRSessionIssue|null=null;
 private latestXRSessionError:XRSessionIssue|null=null;
 get xrSessionIssue(){return this.currentXRSessionIssue;}
 get lastXRSessionError(){return this.latestXRSessionError;}
 onXRSessionIssue=(issue:XRSessionIssue|null)=>{};
 onXRInterrupted=()=>{};
 private xrArrivalOffset=0;
 private pendingXRHeading?:number;
 private leftPinchTurn?:{controller:THREE.XRTargetRaySpace;cos:number;sin:number;anchor:number};
 private readonly unarmedSticks=new WeakSet<XRInputSource>();
 private menuRecenterFrames=0;private menuOpen=false;private readonly wristNavigation=new WristNavigation();
 private menuReturnPage?:Page;private wristSelection=0;
 onWristHome?:()=>void;
 private held=new Map<THREE.Object3D,{target:THREE.Object3D|null;ray:THREE.Ray}>();private hudMount?:HudMount;
 private readingShade=new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.MeshBasicMaterial({color:0x000000,transparent:true,opacity:.55,depthTest:false,depthWrite:false,side:THREE.DoubleSide}));
 private readonly comfortShield=new XrComfortShield();
 // The VR home (specs/vr-home): the gradient shell and the title panel shown to a session that starts at the welcome screen.
 private readonly xrShell=new XRShell();private readonly xrHome=new XRHome();private readonly xrHomeAttached=new XRAttached(this.xrHome.group,{distance:HOME_PANEL.distance,drop:HOME_PANEL.drop,followYaw:false,stepLimit:.6,heightLimit:.25,heightDelay:1});private xrHomeLeft?:string;private xrVisited=false;private readonly cardSticksReady=new WeakMap<XRInputSource,boolean>();
 /** Enter tour was chosen at the VR home. The viewer starts the tour as its own Enter tour button does; without it the start scene loads here. */
 onXRHomeEnter?:(sceneId?:string)=>void;
 private readonly comfortPosition=new THREE.Vector3();
 private readonly comfortRotation=new THREE.Quaternion();
 private comfortShieldEnabled=loadXrComfortShield();
 get xrComfortShield(){return this.comfortShieldEnabled;}
 set xrComfortShield(enabled:boolean){
  this.comfortShieldEnabled=enabled;
  saveXrComfortShield(enabled);
  if(!enabled)this.comfortShield.reset();
 }
 private stationaryDetailEnabled=loadStationaryDetail();
 private liveDetailEnabled=loadLiveDetail();
 get liveDetail(){return this.liveDetailEnabled;}
 set liveDetail(enabled:boolean){this.liveDetailEnabled=enabled;saveLiveDetail(enabled);}
 get stationaryDetail(){return this.stationaryDetailEnabled;}
 set stationaryDetail(enabled:boolean){
  this.stationaryDetailEnabled=enabled;
  saveStationaryDetail(enabled);
 }
 private teleportController?:THREE.XRTargetRaySpace;private teleportPoint?:THREE.Vector3;private teleportHead?:THREE.Vector3;private aimTime=0;private hovered?:THREE.Object3D;private routeStall=0;private lastSafeHead?:THREE.Vector3;private readonly shortcuts=new WristShortcuts();private readonly wristDock=this.shortcuts.group;
 private dockHand?:THREE.XRTargetRaySpace;
 private readonly dockOffset=new THREE.Vector3();private readonly dockHead=new THREE.Vector3();private readonly dockRotation=new THREE.Quaternion();
 private readonly shortcutActions={menu:()=>this.toggleMenu(),mode:(mode:Mode)=>{void this.selectWristMode(mode);},view:(id:string)=>this.selectWristView(id)};
 private xrIndicators=new THREE.Group();private teleportRing=new THREE.Mesh(new THREE.RingGeometry(.17,.25,48),new THREE.MeshBasicMaterial({color:0x9fffc8,side:THREE.DoubleSide,depthTest:false,depthWrite:false}));
 // The teleport arc: a polyline the length of the longest arc, of which the traced part is drawn.
 private teleportLine=new THREE.Line(new THREE.BufferGeometry().setAttribute('position',new THREE.BufferAttribute(new Float32Array(TELEPORT_ARC_POINTS*3),3)),new THREE.LineBasicMaterial({color:TELEPORT_VALID,transparent:true,opacity:.9,depthTest:false,depthWrite:false}));
 project:Project|null=null;hosting:Hosting={assetBaseUrl:'./',sceneUrls:{}};base=location.href;active:TourScene|null=null;viewHeight=1.7;stepHeight=DEFAULT_WALK_STEP_HEIGHT;private visitorSpeed=1;onSpeed=(value:number)=>{};get speedMultiplier(){return this.visitorSpeed;}set speedMultiplier(value:number){if(!Number.isFinite(value)||value<.05||value>20)return;this.visitorSpeed=value;this.onSpeed(value);}private appliedXRScale=1;get speed(){return movementSpeed(this.project,this.active,this.speedMultiplier);}set speed(value:number){this.speedMultiplier=value/movementSpeed(this.project,this.active,1);}quality=1;performanceSettings:PerformanceSettings=PerformanceSettingsSchema.parse({});frameMs=16;snap=true;editing=false;blocked=false;
 private readonly inspection:ObjectInspectionPass;
 private readonly inspectionOverlay=new THREE.Scene();
 /** The still picture of the tour behind a desktop inspector (#41). */
 readonly inspectionBackdrop=new SceneBackdrop();
 private viewport:HTMLElement|null=null;
 private homeVisible=false;
 private gizmoBeforeInspection=true;
 private readonly inspectorRotation=new THREE.Quaternion();
 private firstDisplay?:{mesh:SplatAssetGroup};
 loading:SceneLoadState|null=null;onLoading=(state:SceneLoadState|null)=>{};
 /** The loading card of VR (plan T3): drawn by the card, kept in front of the visitor by the room anchor. */
 private readonly loadingCard=new XRLoadingCard();private readonly loadingAttached=new XRAttached(this.loadingCard.group,{distance:LOADING_CARD.distance,drop:LOADING_CARD.drop,followYaw:true});private xrHead?:XRHead;
 private loadingListeners=new Set<()=>void>();
 subscribeLoading=(listener:()=>void)=>{this.loadingListeners.add(listener);return()=>{this.loadingListeners.delete(listener);};};
 getLoadingSnapshot=()=>this.loading;
 renderIssue:SceneRenderIssue|null=null;
 getRenderIssueSnapshot=()=>this.renderIssue;
 onStatus=(text:string,error=false,notice?:{kind:'scene'|'refusal';text:string})=>{};onScene=(id:string)=>{};onMode=(mode:Mode)=>{};onPage=(page:Page)=>{};onPick=(point:Vec3,source:BubbleSurface)=>{};onSelect=(id:string)=>{};onMove=(id:string,point:Vec3)=>{};
 private backgroundLayer:BackgroundLayer;private mesh?:SplatAssetGroup;private voxels?:VoxelCollision;private loadedCollision?:{collision:VoxelCollision;sourceTransform?:Transform};private readonly collisionView=new VoxelCollisionView(this.overlay);private generation=0;private dead=false;private keys=new Set<string>();private observers:ResizeObserver;private cleanup:(()=>void)[]=[];private ray=new THREE.Raycaster();private touch=new THREE.Vector2();private pointerMove=new THREE.Vector3();private last=0;private crouched=false;private touchCrouch=false;private touchLift=0;private jumpRequested=false;private turnReady=true;private status='';private currentPage:Page|null=null;private selected?:THREE.Object3D;private fade:THREE.Mesh;private fadeUntil=0;private adaptiveSettleUntil=0;private adaptiveRelocated=false;private controllers:THREE.XRTargetRaySpace[]=[];
 private pendingPick?:{pick:typeof pickBubble;busy:boolean};
 private colliderSource='';private colliderVisible=false;private transformKey='';colliderTransition:Promise<void>=Promise.resolve();private xrContent=new XRContent();
 private collisionLoad?:{key:string;promise:Promise<void>};private sceneResourcesReady=false;private navigationFailure=false;private statusScope:'scene'|'navigation'='scene';
 /** How the active scene's collision stands, and what to tell the author when it is not in use. */
 collisionState:CollisionState='none';collisionMessage='';onCollisionState=(state:CollisionState,message:string)=>{};
 // Movement, pointer capture, teleport and bubble visits wait while declared collision loads, and stay off if it failed.
 private get collisionMovementBlocked(){return !this.editing&&this.mode!=='jumps'&&(this.collisionState==='loading'||this.collisionState==='failed');}
 private colliderAbort?:AbortController;private modeRequest=0;private preparingMode=false;private pendingMode?:Mode;private collisionProgress=0;private announcedPending='';private yieldingMesh?:SplatAssetGroup;
 /** The mode a visitor chose that is waiting for the scene's collision to download, with the share downloaded so far; null once it is entered or given up. */
 onPendingMode=(mode:Mode|null,fraction:number)=>{};private modeTransition:Promise<void>=Promise.resolve();
 private headSafetyTrackingCleanup?:()=>void;
 private authoringSurfacePicking=false;
 static async create(host:HTMLElement,signal?:AbortSignal){
  const preference=new URL(location.href).searchParams.get('radixBackend');
  const backend=await createRadixBackend({backend:preference==='webgpu'||preference==='webgpu-gl'?preference:'auto',xr:true});
  if(signal?.aborted||!host.isConnected){backend.dispose();throw new DOMException('Viewer preparation cancelled.','AbortError');}
  try{return new TourRuntime(host,backend);}catch(error){backend.dispose();throw error;}
 }
 constructor(readonly host:HTMLElement,readonly backend:SplatBackend){
  this.cleanup.push(()=>this.headSafetyTrackingCleanup?.());
  this.inspection=new ObjectInspectionPass(backend,()=>{if(this.renderer.xr.isPresenting)this.refreshHud();});
  this.renderer=backend.renderer;this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));this.renderer.xr.enabled=true;this.renderer.xr.cameraAutoUpdate=false;this.renderer.xr.setReferenceSpaceType('local-floor');this.renderer.setClearColor(displayColor('#0b151d'));this.renderer.setTransparentSort(overlayLast);this.renderer.domElement.tabIndex=0;host.appendChild(this.renderer.domElement);
  this.backgroundLayer=new BackgroundLayer(this.scene,message=>this.report(message,true),(url,options)=>this.backend.createAsset(url,options));
  this.applyPerformance(this.performanceSettings);this.scene.add(backend.node,this.content,this.rig);this.content.add(this.viewGeometry.group);this.overlay.add(this.bubbles,this.viewMarkers,this.hud,this.xrIndicators,this.teleportRing,this.teleportLine);this.xrIndicators.add(this.wristDock);
  this.hud.renderOrder=1;this.wristDock.visible=false;
  this.overlay.add(this.xrShell.group,this.xrHome.group);
  this.teleportRing.rotation.x=-Math.PI/2;this.teleportRing.visible=false;this.teleportLine.visible=false;this.teleportLine.frustumCulled=false;this.teleportLine.renderOrder=199;this.configureWalker();this.rig.rotation.order='YXZ';this.rig.add(this.camera);this.rig.position.set(0,1.7,3);
  const grid=new THREE.GridHelper(30,30,0x2d706e,0x18333c);grid.name='empty-grid';this.scene.add(grid);
  this.fade=new THREE.Mesh(new THREE.PlaneGeometry(100,100),new THREE.MeshBasicMaterial({color:0x000000,transparent:true,opacity:0,depthTest:false,depthWrite:false,side:THREE.DoubleSide}));this.fade.renderOrder=10000;this.overlay.add(this.fade);
  // World decorations and both head-relative overlays draw before the HUD and rays.
  this.readingShade.visible=false;this.readingShade.renderOrder=this.fade.renderOrder-1;this.overlay.add(this.readingShade);this.overlay.add(this.loadingCard.group);
  this.overlay.add(this.comfortShield.mesh);
  this.content.add(this.collisionSelection.group);this.collisionSelection.mountHandles(this.overlay);
  this.gizmo=new TransformControls(this.camera,this.renderer.domElement);this.scene.add(this.gizmo.getHelper());
  const hover=this.gizmo.pointerHover.bind(this.gizmo);
  this.gizmo.pointerHover=pointer=>{
   if(this.directWallAxis&&!this.gizmo.dragging){
    this.gizmo.axis=this.directWallAxis;this.gizmo.getHelper().updateMatrixWorld(true);
    return;
   }
   hover(pointer);
   if(!pointer||this.gizmo.axis||this.gizmo.dragging||!this.gizmo.enabled||this.gizmo.mode!=='translate'||!this.gizmo.object?.userData.collisionVolume)return;
   // Rays on a seam between triangles of a translation arrow can miss
   // its picker. Retry one CSS pixel either side, preserving the real
   // pointer for the initial drag plane and any directly hit face.
   const {clientWidth:w,clientHeight:h}=this.renderer.domElement;
   if(!w||!h)return;
   for(const [dx,dy] of [[0,1],[0,-1],[1,0],[-1,0]]){
    hover({...pointer,x:pointer.x+2*dx/w,y:pointer.y+2*dy/h});
    if(this.gizmo.axis)break;
   }
  };
  this.gizmo.addEventListener('mouseDown',()=>{this.directWallAxis=undefined;});
  this.gizmo.addEventListener('dragging-changed',e=>{this.blocked=!!e.value;if(e.value)this.gizmoDragged=true;});this.gizmo.addEventListener('mouseUp',()=>{if(this.rulerClick)return;if(this.selected?.userData.collisionVolume){const target=this.selected,volume=this.collisionSelection.patch(target);
   const before=target.userData.collisionVolume as CollisionVolume;
   if((['position','rotation','size'] as const).some(key=>volume[key].some((value,i)=>Math.abs(value-before[key][i])>1e-7)))this.onCollisionVolume(volume);
   if(target.userData.collisionFace)this.refreshCollisionSelection();
   return;}if(this.selected?.userData.geometryHandle&&this.viewGeometry.view){this.onViewGeometry(this.viewGeometry.view.id,this.viewGeometry.patch(this.selected));return;}if(this.selected)this.onMove(this.selected.userData.id,this.selected.position.toArray() as Vec3);});
  this.gizmo.addEventListener('objectChange',()=>{if(this.selected?.userData.geometryHandle)this.viewGeometry.preview(this.selected);if(this.selected?.userData.collisionVolume){const tint=performance.now()-this.lastSelectionTint>100;if(tint)this.lastSelectionTint=performance.now();this.collisionSelection.preview(this.selected,tint);}});
  const on=(target:EventTarget,name:string,fn:EventListener)=>{target.addEventListener(name,fn);this.cleanup.push(()=>target.removeEventListener(name,fn));};
  on(document,'visibilitychange',()=>{if(document.hidden)this.interruptFrameObservation();});
  const keyboardUI='input,textarea,select,[contenteditable],[role=menu],[aria-haspopup=menu],[role=tablist],[role=separator]';
  on(document,'focusin',((e:FocusEvent)=>{if((e.target as Element)?.closest(keyboardUI)){this.keys.clear();this.jumpRequested=false;}}) as EventListener);
  on(window,'keydown',((e:KeyboardEvent)=>{this.audio.unlock();if(this.inspection.active||this.blocked||e.defaultPrevented||(e.target as HTMLElement)?.closest(keyboardUI)||e.code==='Space'&&(e.target as HTMLElement)?.closest('button'))return;if(!e.repeat&&['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyQ','KeyE','Space'].includes(e.code))this.navigator?.takeControl();if(isJumpKey(e.code)&&!e.repeat)this.requestJump();this.keys.add(e.code);if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();if(e.code==='Escape'){++this.modeRequest;this.setPreparing();this.cancelCollisionShapePick();this.cancelViewGeometryPick();if(this.pendingPick)this.onStatus('Bubble placement canceled.');this.cancelBubblePick();this.gizmo.enabled=true;if(document.pointerLockElement===this.renderer.domElement)document.exitPointerLock();this.stopFlight();this.keys.clear();this.routes.cancel();this.currentPage=null;this.menuOpen=false;this.refreshHud();}}) as EventListener);
  on(window,'keyup',((e:KeyboardEvent)=>{this.keys.delete(e.code);}) as EventListener);on(window,'blur',()=>{this.keys.clear();this.setTouch(0,0);this.touchLift=0;this.touchCrouch=false;this.jumpRequested=false;});
  let start={x:0,y:0},down=false,moved=false,dragDistance=0,dragButton=0,dragPointer=-1;
  const endDrag=()=>{down=false;dragPointer=-1;};on(window,'blur',()=>{endDrag();this.pointerMove.set(0,0,0);this.clearCollisionHint();});on(window,'pointercancel',endDrag);
  on(this.renderer.domElement,'contextmenu',e=>e.preventDefault());
  const reticle=document.createElement('div');reticle.style.cssText='position:absolute;left:50%;top:50%;width:5px;height:5px;border:1px solid white;border-radius:50%;background:#0005;pointer-events:none;transform:translate(-50%,-50%);z-index:25;display:none';this.host.append(reticle);this.renderer.domElement.dataset.pointerMode='free';on(document,'pointerlockchange',()=>{const captured=this.pointerCaptured;reticle.style.display=captured?'block':'none';this.renderer.domElement.dataset.pointerMode=captured?'captured':'free';this.keys.clear();this.pointerMove.set(0,0,0);endDrag();this.onPointerCapture(captured);});this.cleanup.push(()=>reticle.remove());

  // Pick a face before TransformControls handles the press, so its square node
  // can be dragged directly instead of requiring a separate arrow selection.
  const startWall=(e:PointerEvent)=>{
   if(this.inspection.active||e.button!==0||!this.editing||this.rulerClick||!this.gizmo.enabled||!this.selectionRequest||this.pendingPick||this.viewPick||this.collisionPick||this.renderer.xr.isPresenting)return;
   this.scene.updateMatrixWorld(true);this.collisionSelection.syncHandles();
   const {pointer,width,height}=this.collisionPointer(e),handle=this.collisionSelection.pickHandle(this.camera,pointer,width,height);
   if(!handle)return;
   const axis=handle.userData.collisionFace.axis;
   this.attachGizmo(handle,'translate',axis);this.directWallAxis=(['X','Y','Z'] as const)[axis];this.gizmo.axis=this.directWallAxis;this.scene.updateMatrixWorld(true);
   this.collisionSelection.setHover(handle.userData.collisionVolume.id,handle);
  };this.renderer.domElement.addEventListener('pointerdown',startWall,true);this.cleanup.push(()=>this.renderer.domElement.removeEventListener('pointerdown',startWall,true));
  on(this.renderer.domElement,'pointermove',((e:PointerEvent)=>{
   if(!this.editing||!this.selectionRequest||this.inspection.active||this.gizmo.dragging||this.renderer.xr.isPresenting)return;
   this.pointerRay(e);const {pointer,width,height}=this.collisionPointer(e),layer=this.collisionSelection,handle=layer.pickHandle(this.camera,pointer,width,height);
   layer.setHover(handle?.userData.collisionVolume.id??layer.pickArea(this.camera,this.ray.ray,pointer,width,height)??'',handle);
  }) as EventListener);
  on(this.renderer.domElement,'pointerleave',()=>{if(!this.gizmo.dragging)this.setCollisionHover('');});
  on(this.renderer.domElement,'pointerdown',((e:PointerEvent)=>{
   if(this.inspection.active||down)return;
   if(this.editing&&this.ready&&!this.blocked&&!this.gizmo.dragging&&!this.renderer.xr.isPresenting&&e.pointerType==='mouse'&&e.isPrimary&&e.button>=0&&e.button<=2){
    this.startEditorCameraDrag(e);return;
   }
   if(e.button!==0&&e.button!==2)return;if(e.button===2)e.preventDefault();this.audio.unlock();this.renderer.domElement.focus();start={x:e.clientX,y:e.clientY};down=true;moved=false;this.gizmoDragged=this.gizmo.dragging;dragDistance=0;dragButton=e.button;dragPointer=e.pointerId;}) as EventListener);
  on(window,'pointermove',((e:PointerEvent)=>{if(this.inspection.active)return;if(document.pointerLockElement===this.renderer.domElement){if(this.blocked||this.renderer.xr.isPresenting||this.editing)return;this.pointerRay(e);this.highlight(this.hitUI());if(e.buttons&2){const scale=2*this.speed/Math.max(1,this.host.clientHeight);this.pointerMove.add(new THREE.Vector3(-e.movementX,e.movementY,0).applyQuaternion(this.camera.getWorldQuaternion(new THREE.Quaternion())).multiplyScalar(scale));}else{if(this.mode==='explore')this.routes.look(e.movementX,e.movementY);const look=lookRotation(this.rig.rotation.y,this.camera.rotation.x,e.movementX,e.movementY,true);this.rig.rotation.y=look.yaw;this.camera.rotation.x=look.pitch;}return;}if(e.target===this.renderer.domElement&&!this.renderer.xr.isPresenting){this.pointerRay(e);this.highlight(this.hitUI());}if(!down||e.pointerId!==dragPointer||this.blocked||this.renderer.xr.isPresenting||this.gizmo.dragging)return;if(!(e.buttons&(dragButton===2?2:1))){endDrag();return;}const dx=e.clientX-start.x,dy=e.clientY-start.y;dragDistance+=Math.hypot(dx,dy);if(dragDistance>2){moved=true;if(!(this.mode==='jumps'&&!this.editing&&this.navigator))this.stopFlight();}start={x:e.clientX,y:e.clientY};if(this.mode==='jumps'&&!this.editing&&this.navigator){this.steerView(this.navigator.drag(dx,dy));return;}if(dragButton===2){const scale=2*this.speed/Math.max(1,this.host.clientHeight);this.pointerMove.add(new THREE.Vector3(-dx,dy,0).applyQuaternion(this.camera.getWorldQuaternion(new THREE.Quaternion())).multiplyScalar(scale));}else{if(this.mode==='explore')this.routes.look(dx,dy);const look=lookRotation(this.rig.rotation.y,this.camera.rotation.x,dx,dy,false);this.rig.rotation.y=look.yaw;this.camera.rotation.x=look.pitch;}}) as EventListener);
  on(window,'pointerup',((e:PointerEvent)=>{if(!down||e.pointerId!==dragPointer||e.button!==dragButton)return;if(dragButton===0&&!moved&&!this.gizmoDragged&&!this.gizmo.dragging&&e.target===this.renderer.domElement)this.click(e);endDrag();}) as EventListener);
  const wheel=(e:WheelEvent)=>{e.preventDefault();if(this.blocked||this.gizmo.dragging||this.renderer.xr.isPresenting)return;this.audio.unlock();this.navigator?.takeControl();if(this.mode==='jumps'&&!this.editing)return;const pixels=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?this.host.clientHeight:1),travel=-THREE.MathUtils.clamp(pixels,-300,300)*this.speed*.002;if(this.editing&&this.editorRadius!==undefined)this.editorRadius=this.editorRadius-travel>.06?this.editorRadius-travel:undefined;this.pointerMove.add(this.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(travel));};this.renderer.domElement.addEventListener('wheel',wheel,{passive:false});this.cleanup.push(()=>this.renderer.domElement.removeEventListener('wheel',wheel));
  for(let i=0;i<2;i++){const controller=this.renderer.xr.getController(i);this.rig.add(controller);this.controllers.push(controller);controller.addEventListener('disconnected',()=>{if(this.leftPinchTurn?.controller===controller)this.leftPinchTurn=undefined;});const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3(0,0,-12)]),new THREE.LineBasicMaterial({color:0xa8e6d4,transparent:true,opacity:.65,depthTest:false,depthWrite:false}));this.xrIndicators.add(line);line.visible=false;controller.userData.rayLine=line;const tip=new THREE.Mesh(new THREE.SphereGeometry(.008,12,8),new THREE.MeshBasicMaterial({color:0x669ab5,transparent:true,depthTest:false,depthWrite:false}));tip.renderOrder=200;tip.visible=false;controller.userData.tip=tip;this.xrIndicators.add(tip);controller.addEventListener('connected',event=>{controller.userData.handedness=event.data.handedness;controller.userData.inputSource=event.data;});controller.addEventListener('squeezestart',()=>this.gripMenu(controller));controller.addEventListener('selectstart',()=>this.triggerStart(controller));controller.addEventListener('selectend',()=>this.triggerEnd(controller));}
  this.renderer.xr.addEventListener('sessionstart',()=>{this.stopObjectInspection();this.requestedXRExit=false;this.xrLocalYaw=undefined;this.xrArrivalOffset=0;this.pendingXRHeading=this.rig.rotation.y;this.leftPinchTurn=undefined;this.renderer.xr.setFoveation(this.performanceSettings.xrFoveation);this.navigator?.takeControl();this.viewXROffset.set(0,0,0);this.stopFlight();this.keys.clear();this.blocked=false;this.routes.cancel();this.watchHeadSafetyTracking();this.fadeUntil=0;this.camera.position.set(0,0,0);this.camera.rotation.set(0,0,0);this.syncXRScale();this.uncrouch();/* The rig's origin is the headset's floor: the walker's feet when walking. */if(this.mode==='explore'&&this.voxels)this.rig.position.y=this.walker.position.y;else this.rig.position.y-=this.xrEyeHeight;this.currentPage=null;this.menuOpen=false;this.menuRecenterFrames=2;this.xrHomeAttached.restart();this.resetWristNavigation();this.refreshHud(true);this.onMode(this.mode);});
  let enteredXR=false;
  // A partially initialized session can end before entering immersive mode.
  // Three restores rendering in that case, and the tour keeps its 2D pose.
  this.renderer.xr.addEventListener('sessionend',()=>{if(!enteredXR)return;this.loadingCard.hide();this.xrHead=undefined;this.leftPinchTurn=undefined;this.stopObjectInspection();this.xrLocalYaw=undefined;this.pendingXRHeading=undefined;this.renderer.setPixelRatio(Math.min(devicePixelRatio,this.performanceSettings.pixelRatio));this.stopFlight();const head=this.camera;const pos=head.getWorldPosition(new THREE.Vector3()),e=new THREE.Euler().setFromQuaternion(head.getWorldQuaternion(new THREE.Quaternion()),'YXZ');this.rig.scale.setScalar(1);this.appliedXRScale=1;this.camera.near=.05;this.camera.updateProjectionMatrix();this.rig.position.copy(pos);this.rig.rotation.set(0,e.y,0);this.camera.position.set(0,0,0);this.camera.rotation.set(e.x,0,0);this.menuOpen=false;this.currentPage=null;this.resetWristNavigation();this.refreshHud();this.wristDock.visible=false;this.cancelTeleport();this.held.clear();this.routes.cancel();/* Back on the desktop the eye is over the feet again: stand where the head was, at walking height. */if(this.mode==='explore'&&this.voxels){const feetY=this.walker.position.y;this.placeFeet(this.standingPlace({x:pos.x,y:feetY+.5,z:pos.z},1.5,1)||new THREE.Vector3(pos.x,feetY,pos.z));}else this.syncWalker();});
  this.renderer.xr.addEventListener('sessionstart',()=>{enteredXR=true;this.dismissXRSessionIssue();this.resetAdaptivePerformance(true,true);});
  this.renderer.xr.addEventListener('sessionend',()=>{if(!enteredXR)return;enteredXR=false;this.dismissXRSessionIssue();this.resetAdaptivePerformance(false);if(!this.dead&&!this.requestedXRExit)this.onXRInterrupted();});
  this.observers=new ResizeObserver(()=>this.resizeViewport());this.observers.observe(host);
  this.renderer.setAnimationLoop((t,frame)=>this.frame(t,frame));
  if(new URLSearchParams(location.search).has('diagnostics'))(window as unknown as {tourRuntime:TourRuntime}).tourRuntime=this;
  backend.onLost=()=>void this.loseRenderer();if(backend.lost)void this.loseRenderer();
 }
 /** Called once when the graphics device is lost and this runtime can draw no more; `rendererLoss` holds the same. */
 onRendererLost=(state:RendererRecovery)=>{};
 /** Set once a lost device has been handled: where the visitor was. The owner disposes this runtime and starts another. */
 rendererLoss?:RendererRecovery;
 private losingRenderer=false;
 private resume?:RendererRecovery;
 private async loseRenderer(){
  if(this.dead||this.losingRenderer)return;this.losingRenderer=true;
  const xr=this.renderer.xr.isPresenting,session=this.renderer.xr.getSession();
  void this.renderer.setAnimationLoop(null);
  if(document.pointerLockElement===this.renderer.domElement)document.exitPointerLock();
  // A headset cannot keep showing a renderer that cannot draw: end the session (bounded), so the visitor is back on the page.
  if(xr&&session){this.requestedXRExit=true;await Promise.race([session.end().catch(()=>{}),new Promise(done=>setTimeout(done,2000))]);}
  if(this.dead)return;
  const scene=this.active,walker=this.walker.position,pose=scene&&this.sceneResourcesReady&&this.mode!=='jumps'?{rig:this.rig.position.toArray() as [number,number,number],yaw:this.rig.rotation.y,pitch:this.camera.rotation.x,feet:this.mode==='explore'?[walker.x,walker.y,walker.z] as [number,number,number]:undefined}:undefined;
  this.rendererLoss={project:this.project,hosting:this.hosting,base:this.base,sceneId:scene?.id??this.pendingDestination?.id,viewpoint:this.currentViewpoint||this.pendingDestination?.viewpoint,mode:this.mode,preferredMode:this.preferredMode,pose,xr};
  this.onRendererLost(this.rendererLoss);
 }
 /** Take over from a runtime whose device was lost: the tour, the mode, and (for resumeTour or the owner's next load of that scene) the place. */
 resumeFrom(state:RendererRecovery){
  this.project=state.project;this.hosting=state.hosting;this.base=state.base;this.preferredMode=state.preferredMode;
  this.resume=state.sceneId?state:undefined;
  if(state.xr)this.currentXRSessionIssue=this.latestXRSessionError={action:'enter',phase:'lost',message:'VR ended because the graphics device stopped. The tour continues here; you can enter VR again.',name:'DeviceLost',detail:'The graphics device was lost.'};
 }
 /** The scene a replacement runtime is to reopen, until it has. */
 get resumeSceneId(){return this.resume?.sceneId;}
 /** Reopen the scene the lost runtime showed, at its viewpoint (and, once open, at the visitor's place). */
 async resumeTour(){const state=this.resume;if(!state?.sceneId||!this.project||this.dead)return;this.setHomeVisible(false);await this.selectScene(state.sceneId,state.viewpoint||undefined);}
 /** Put the visitor back where they stood or flew. In Viewpoints the viewpoint already is the place. */
 private restorePose(state:RendererRecovery){
  const pose=state.pose;if(!pose||this.mode!==state.mode||this.renderer.xr.isPresenting)return;
  if(this.mode==='explore'&&pose.feet&&this.voxels){const feet=this.standingPlace({x:pose.feet[0],y:pose.feet[1]+.5,z:pose.feet[2]},1.5,1);if(!feet)return;this.placeFeet(feet);}
  else if(this.mode==='fly'){this.rig.position.fromArray(pose.rig);this.syncWalker();}
  else return;
  this.rig.rotation.y=pose.yaw;this.camera.rotation.x=pose.pitch;
 }
 /** The landing screen has its own authored cover. Keep the prepared tour for
  * directory visits without spending frames drawing a scene it covers. */
 setHomeVisible(visible:boolean){
  if(this.homeVisible===visible)return;
  this.homeVisible=visible;
  this.interruptFrameObservation();
  if(visible){
   this.keys.clear();this.pointerMove.set(0,0,0);this.jumpRequested=false;
   this.releasePointer();this.stopFlight();this.routes.cancel();this.cancelTeleport();
  }
 }
 /** The tour the VR home shows before a scene is entered. Stores the three and loads nothing. */
 setTour(project:Project,hosting:Hosting,base:string){this.project=project;this.hosting=hosting;this.base=base;}
 /** The VR home: in a session, at the welcome screen. It ends when `load` or `visit` clear `homeVisible`, or the session ends. */
 get atXRHome(){return this.homeVisible&&this.renderer.xr.isPresenting;}
 async load(project:Project,hosting:Hosting,base:string,sceneId?:string,editorView?:string){this.setHomeVisible(false);this.project=project;this.hosting=hosting;this.base=base;await this.selectScene(sceneId||project.startScene,this.editing?editorView:undefined);}
 async visit(destination:TourDestination){
  this.setHomeVisible(false);
  const scene=this.project?.scenes.find(s=>s.id===destination.sceneId);if(!scene)return false;
  const view=destination.kind==='viewpoint'?scene.viewpoints.find(v=>v.id===destination.id):undefined;
  if(destination.kind==='viewpoint'&&!view)return false;
  if(destination.kind==='bubble'&&!scene.hotspots.some(h=>h.id===destination.id))return false;
  this.stopObjectInspection();this.currentPage=null;this.menuOpen=false;this.refreshHud();
  this.audio.unlock();if(document.pointerLockElement===this.renderer.domElement)document.exitPointerLock();
  const opening=this.active?.id!==scene.id||!this.resourcesAvailable;
  if(opening){const loading=this.selectScene(scene.id,destination.kind==='viewpoint'?destination.id:undefined),generation=this.generation;await loading;if(this.dead||generation!==this.generation||!this.resourcesAvailable)return false;}
  if(destination.kind==='scene')return true;
  if(view){
   if(!this.editing&&view.listed===false)return opening||this.visitMarker(view);
   if(scene.modes.includes('jumps'))this.setMode('jumps');
   this.jump(destination.id,false);
   // A scene without Viewpoints still needs a valid body/camera placement.
   if(this.mode!=='jumps')this.setMode(this.mode,true,false);
   this.fadeUntil=performance.now()+220;this.adaptiveRelocated=true;return !this.status;
  }
  return this.visitBubble(destination.id);
 }
 private async visitBubble(id:string){
  const bubble=this.active?.hotspots.find(h=>h.id===id);if(!bubble||this.collisionMovementBlocked)return false;
  this.scene.updateMatrixWorld(true);
  const target=this.content.localToWorld(v(bubble.position)),eye=this.trackedHeadPosition(),xr=this.renderer.xr.isPresenting,voxels=this.voxels;
  const away=eye.clone().sub(target);away.y=0;if(away.lengthSq()<.001)away.set(0,0,1);away.normalize();
  // Six spots 2.5 m around the bubble, the one facing the visitor first.
  const candidates=[0,Math.PI/4,-Math.PI/4,Math.PI/2,-Math.PI/2,Math.PI].map(angle=>target.clone().add(away.clone().applyAxisAngle(new THREE.Vector3(0,1,0),angle).multiplyScalar(2.5)).add(new THREE.Vector3(0,.9,0)));
  const height=xr?Math.max(.5,eye.y-this.rig.position.y):this.viewHeight;
  let position:THREE.Vector3|undefined,feet:THREE.Vector3|undefined;
  for(const candidate of candidates){
   if((this.mode==='explore'||xr)&&voxels){
    // A walking visitor, and anyone in a headset, arrives standing: floor is looked for within a metre of the spot.
    const found=this.standingPlace(candidate,1);if(!found)continue;
    const next=found.clone().add(new THREE.Vector3(0,height,0));
    if(this.checkBubbleOcclusion(target,next))continue;
    position=next;feet=found;break;
   }
   const found=voxels?findClearSphere(voxels,candidate.x,candidate.y,candidate.z,this.flyRadius):candidate;
   if(!found)continue;
   const next=new THREE.Vector3(found.x,found.y,found.z);
   if(this.checkBubbleOcclusion(target,next))continue;
   position=next;break;
  }
  if(!position){this.onStatus('No clear position near this bubble.',false);return false;}
  this.stopFlight();this.routes.cancel();this.cancelTeleport();this.pointerMove.set(0,0,0);this.navigator=undefined;this.thumbnailPending=undefined;this.uncrouch();
  if(feet)this.placeFeet(feet);else{this.rig.position.add(position.clone().sub(eye));this.syncWalker();}
  this.facePoint(target);
  this.leaveViewpoint();this.fadeUntil=performance.now()+220;this.adaptiveRelocated=true;
  const object=this.bubbles.children.find(o=>o.userData.id===id);if(object)this.bubbleOcclusion.delete(object);
  // Directory visits to a link bubble take the visitor to that marker. Its
  // destination activates only when the visitor subsequently selects it.
  if(bubble.kind==='page'){const page=this.project?.pages.find(p=>p.id===bubble.target);if(page)this.openContent({...page,title:bubble.label});}
  return true;
 }
 unload(){this.pendingDestination=undefined;++this.generation;this.clearScene();this.active=null;this.applyScenePerformance();this.status='';this.scene.getObjectByName('empty-grid')!.visible=true;}
 private setLoading(value:SceneLoadState|null){if(value)this.interruptFrameObservation();this.loading=value;this.onLoading(value);for(const listener of this.loadingListeners)listener();if(this.renderer.xr.isPresenting){this.syncLoadingCard();this.refreshHud();}}
 /** The card follows the loading state: built for a scene's first state, changed in place after that, gone with it. */
 /** Home in the wrist menu (issue #29): leave the scene, keep the session, and go to the VR home at once. */
 returnToXRHome(){this.dismissWristMenu();this.cancelLoading();}
 /** Cancel on the loading card: forget the load in flight, leave no scene, and go to the VR home. The session goes on. */
 cancelLoading(){
  this.unload();
  this.xrHomeAttached.restart();
  this.setHomeVisible(true);
  this.onWristHome?.();
 }
 private syncLoadingCard(){
  const state=this.loading,issue=this.renderIssue;
  // A failed scene load in a session (plan T4): the failure card takes the loading card's place on its anchor, and the wrist menu stays shut.
  if(!state&&issue&&this.statusScope==='scene'&&this.renderer.xr.isPresenting){
   if(!this.loadingCard.failure||this.loadingCard.sceneId!==issue.sceneId){
    const placed=this.loadingCard.lastSceneId===issue.sceneId,name=this.project?.scenes.find(scene=>scene.id===issue.sceneId)?.name??issue.sceneId;
    this.loadingCard.showFailure({sceneId:issue.sceneId,name,unsupported:!!issue.unsupported},{retry:()=>{const destination=this.pendingDestination;if(destination)void this.selectScene(destination.id,destination.viewpoint);},home:()=>this.cancelLoading()});
    if(!placed)this.loadingAttached.restart();
   }
   return;
  }
  if(!state||!this.renderer.xr.isPresenting){if(this.loadingCard.shown){this.loadingCard.hide();if(this.renderer.xr.isPresenting)this.fadeUntil=performance.now()+220;}return;}
  if(!this.loadingCard.shown||this.loadingCard.sceneId!==state.sceneId){this.loadingCard.onCancel=()=>this.cancelLoading();this.loadingCard.show(state);this.loadingAttached.restart();this.fadeUntil=performance.now()+220;}else this.loadingCard.update(state);
 }
 private noteXRHead(pose:XRViewerPose){
  const p=pose.transform?.position,o=pose.transform?.orientation;if(!p||!o)return;
  // the heading is that of the headset's axis projected on the floor, as in sampleXRHeading
  const side=2*(o.x*o.z+o.w*o.y),forward=1-2*(o.x*o.x+o.y*o.y);
  this.xrHead={x:p.x,y:p.y,z:p.z,yaw:Math.hypot(side,forward)>1e-4?Math.atan2(side,forward)*180/Math.PI:this.xrHead?.yaw??0};
 }
 private updateLoadingCard(dt:number,suspended:boolean){
  this.syncLoadingCard();
  if(!this.loadingCard.shown)return;
  this.loadingCard.tick(performance.now());
  this.loadingAttached.place(this.rig,this.xrHead,dt,suspended);
 }
 private report(text:string,error=false,scope:'scene'|'navigation'='scene',visitorText?:string){
  this.statusScope=scope;
  const notice=visitorText&&!this.editing?{kind:scope==='navigation'?'refusal' as const:'scene' as const,text:visitorText}:undefined;
  if(scope==='navigation'){
   this.navigationFailure=error;
   if(this.wristNavigation.pending)this.wristNavigation.problem=text;
   this.onStatus(text,false,notice);
   if(this.renderer.xr.isPresenting)this.refreshHud();
   return;
  }
  if(error){this.firstDisplay=undefined;this.setLoading(null);}
  this.status=text;this.onStatus(text,error,notice);
  if(this.renderer.xr.isPresenting){if(error&&!this.renderIssue)this.menuOpen=true;this.refreshHud(error);}
 }
 private clearScene(){this.editorRadius=undefined;if(editorDragOwns(this.renderer.domElement))cancelEditorDrag();if(this.rulerClick){this.selectRulerPoint();this.rulerClick=undefined;}this.resetWristNavigation();this.stopObjectInspection();this.inspectionBackdrop.release();this.currentPage=null;this.interruptFrameObservation();this.cancelBubblePick();this.firstDisplay=undefined;this.sceneResourcesReady=false;this.renderIssue=null;this.releasePointer();this.keys.clear();this.collisionPick=undefined;this.cancelViewGeometryPick();this.collisionSelection.clear();this.setLoading(null);this.backgroundLayer.clear();this.navigator=undefined;this.thumbnailPending=undefined;this.arrivalView=undefined;this.viewGeometry.clear();this.crouched=false;this.jumpRequested=false;this.touchCrouch=false;this.touchLift=0;this.setTouch(0,0);this.pointerMove.set(0,0,0);this.flight=undefined;this.fadeUntil=0;this.audio.stop();this.descriptionLabel&&releaseUI(this.descriptionLabel);this.descriptionLabel=undefined;this.lastSafeHead=undefined;this.clearCollider();this.transformKey='';this.cancelTeleport();this.held.clear();this.currentViewpoint='';this.onViewpoint('');for(const c of [...this.viewMarkers.children])releaseUI(c);this.gizmo.detach();this.selected=undefined;if(this.mesh){this.mesh.removeFromParent();this.mesh.dispose();this.mesh=undefined;}for(const c of [...this.bubbles.children])release(c);}
 /** Prepare destination resources; ready also waits for its first rendered view. */
 async selectScene(id:string,viewpoint?:string,preservePrecision=false){
  this.pendingDestination={id,viewpoint};
  if(this.resume&&this.resume.sceneId!==id)this.resume=undefined;
  const s=this.project?.scenes.find(x=>x.id===id);if(!s){this.report('Choose a scene to begin.',true);return;}
  const resume=this.resume,wanted=resume?resume.mode:this.preferredMode;
  const requested=s.viewpoints.find(view=>view.id===(viewpoint||s.entry));
  const marker=!this.editing&&requested?.listed===false?requested:undefined;
  // Decide before streaming so a marker waits for its collision and never
  // announces a temporary switch to Viewpoints or activates a view override.
  const available=marker?markerModes(s.modes,resume?.mode??this.mode,wanted):orderedModes(s.modes);
  const mode=!marker&&wanted&&available.includes(wanted)?wanted:available[0],token=++this.generation;
  this.clearScene();this.active=s;this.xrVisited=true;this.applyScenePerformance();this.mode=mode||'fly';this.onMode(this.mode);this.currentPage=null;this.report(`Loading ${s.name}…`);this.onScene(id);const total=2+(s.background?.type&&s.background.type!=='solid'?1:0)+(isVoxelCollision(s.collider)?1:0);
  const cover=(reference:string)=>{try{return reference?new URL(reference,this.base).href:'';}catch{return '';}};
  const fallbackCover=cover(this.project?.cover||''),sceneCover=cover(scenePicture(s))||fallbackCover;
  let completed=0,priorPhase='',priorCompleted=-1;
  const progress=(phase:string)=>{
   if(token!==this.generation||this.dead||phase===priorPhase&&completed===priorCompleted)return;
   priorPhase=phase;priorCompleted=completed;
   this.setLoading({sceneId:id,name:s.name,cover:sceneCover,fallbackCover,stereo:cover(sceneStereoPicture(s)),phase,completed,total});
  };
  const splatProgress=(fraction:number,stage:string)=>{
   if(stage==='downloading'){
    const percent=Math.min(100,Math.floor(fraction*10)*10);
    progress(percent>0?`Downloading scene · ${percent}%`:'Downloading scene…');
   }else progress(stage.startsWith('downloading ')?'Loading splat textures…':stage);
  };
  progress('Reading scene…');this.scene.getObjectByName('empty-grid')!.visible=false;apply(this.content,s.transform);this.bubbles.position.copy(this.content.position);this.bubbles.quaternion.copy(this.content.quaternion);this.bubbles.scale.copy(this.content.scale);this.viewMarkers.position.copy(this.content.position);this.viewMarkers.quaternion.copy(this.content.quaternion);this.viewMarkers.scale.copy(this.content.scale);
  let unsupported=false;
  try{
   // Opening a project never requires every retained source to be renderable.
   // Reject before allocating assets, starting background/collider I/O or
   // applying a camera; the authored scene remains selected and replaceable.
   const issue=radixSourceIssue(this.hosting.sceneUrls?.[s.id]||s.source);
   if(issue){unsupported=true;throw new Error(issue);}
   const walkingDefaults=walkingSettings(this.project,s);this.setViewHeight(walkingDefaults.height);this.setStepHeight(walkingDefaults.stepHeight);
   // LoD selection starts at the authored camera, with the asset attached while
   // coarsest coverage streams. Resolve its policy before creating the pager.
   if(marker)this.moveCamera(marker,false,'');
   else this.jump(viewpoint||s.entry,false,true,true);
   this.thumbnailPending=undefined;
   const mesh=this.backend.createAsset(sceneUrl(s,this.hosting,this.base),{maxSh:this.performanceSettings.maxSh,prepareSurfacePicking:()=>this.shouldPrepareSurfacePicking(),onProgress:splatProgress,onError:error=>{if(token===this.generation&&!this.dead)this.onStatus('SOGS detail: '+error.message,true);}});this.mesh=mesh;this.content.add(mesh);
   // Fetch/decode an ordinary panorama while SOGS metadata is being read. Keep
   // splat backgrounds sequential so they do not compete with the destination
   // pager. Observe rejection now, even if metadata fails or this load is retired.
   const initialBackground=s.background,panorama=initialBackground?.type==='panorama'?this.setBackground(initialBackground).then(()=>({ok:true as const}),error=>({ok:false as const,error})):undefined;
   await mesh.initialized;if(token!==this.generation||this.dead)return;completed++;progress('Preparing background…');
   const background=this.active?.id===s.id?this.active.background:s.background;
   if(panorama&&background===initialBackground){const result=await panorama;if(!result.ok)throw result.error;}
   else await this.setBackground(background);
   if(token!==this.generation||this.dead)return;
   if(s.background?.type&&s.background.type!=='solid')completed++;if(this.editing||this.mode!=='jumps')await this.loadCollision(progress);if(isVoxelCollision(s.collider))completed++;if(token!==this.generation||this.dead)return;progress('Opening scene…');
   this.rebuildHotspots();if(!this.editing)this.audio.setScene(s.audio,this.base);
   // Where the scene opens: where the author went while it was opening, else the requested view or the starting view.
   const arrival=this.arrivalView&&s.viewpoints.some(view=>view.id===this.arrivalView)?this.arrivalView:viewpoint||s.entry;
   if(!marker)this.jump(arrival,false,true);
   this.report('');
   if(marker){
    // Opening a scene normally in Walk still respects its separate walking start.
    const walkStart=!viewpoint?s.viewpoints.find(view=>view.id===s.walkStart):undefined;
    if(!this.placeMarker(marker,available,walkStart))throw new Error('No enabled movement mode can reach this destination.');
   }else if(mode==='jumps'){this.mode=mode;this.onMode(mode);this.refreshHud();}
   else if(mode){
    // Place the visitor even when the mode name is unchanged. Explicit scene-link
    // entry points ground locally; ordinary Walk arrivals use the walking start.
    this.setMode(mode,true,!viewpoint&&arrival===s.entry);
    await this.modeTransition;
    if(token!==this.generation||this.dead)return;
    // A mode that cannot be entered here (Walk without collision, Free fly from inside
    // geometry, collision that did not load) gives way to the next one the scene offers.
    for(const fallback of available){
     if(!this.navigationFailure)break;
     if(fallback===mode)continue;
     if(fallback==='jumps'){this.mode=fallback;this.onMode(fallback);this.jump(arrival,false,true);this.report('');this.refreshHud();break;}
     this.setMode(fallback,true);await this.modeTransition;
     if(token!==this.generation||this.dead)return;
    }
   }else throw new Error('No usable navigation mode for this scene.');
   // An author hears of collision that failed even from Viewpoints, where nothing else would say so.
   if(this.editing&&this.collisionState==='failed'&&!this.navigationFailure)this.report('Navigation area: '+this.collisionMessage,true,'navigation');
   if(resume&&this.resume===resume){this.resume=undefined;this.restorePose(resume);}
   this.sceneResourcesReady=true;this.updateScene(this.active!);this.refreshCollisionSelection();if(this.editing)this.setLoading(null);else{completed=total-1;progress('Preparing first view…');this.firstDisplay={mesh};}
  }catch(e){if(token===this.generation&&!this.dead){this.clearScene();const message=hostedSceneFailure(e,sceneUrl(s,this.hosting,this.base));this.renderIssue={sceneId:id,message,unsupported};this.scene.getObjectByName('empty-grid')!.visible=this.editing;console.info('Scene '+s.id+' failed to open:',sceneUrl(s,this.hosting,this.base),e);this.report(`${s.name}: ${message}`,true,'scene',`Couldn’t open ${s.name}.`);}}
 }
 get vrScale(){return vrWorldScale(this.active,this.active?.viewpoints.find(view=>view.id===this.currentViewpoint));}
 private get xrUnit(){return this.rig.scale.x;}
 private get xrInputSuspended(){const state=this.renderer.xr.getSession()?.visibilityState;return this.renderer.xr.isPresenting&&!!state&&state!=='visible';}
 private suspendXRSticks(){
  for(const source of this.renderer.xr.getSession()?.inputSources||[])if(source.gamepad)this.unarmedSticks.add(source);
 }
 private activeXRSticks(){
  const active:XRInputSource[]=[];
  for(const source of this.renderer.xr.getSession()?.inputSources||[]){
   if(!source.gamepad)continue;
   if(source.targetRayMode==='tracked-pointer'&&!this.controllers.some(controller=>controller.visible&&controller.userData.inputSource===source)){
    this.unarmedSticks.add(source);
    continue;
   }
   if(this.unarmedSticks.has(source)){
    const [x,y]=stick(source.gamepad.axes);
    if(x||y)continue;
    this.unarmedSticks.delete(source);
   }
   active.push(source);
  }
  return active;
 }
 private sampleXRHeading(pose:XRViewerPose){
  const orientation=pose.transform?.orientation;
  if(!orientation)return;
  const {x,y,z,w}=orientation;
  // Project the headset's forward axis onto the floor. Looking straight up
  // has no horizontal heading; retain the last usable sample.
  const side=2*(x*z+w*y),forward=1-2*(x*x+y*y);
  if(!(Math.hypot(side,forward)>=1e-4))return;
  this.xrLocalYaw=Math.atan2(side,forward);
  if(this.pendingXRHeading===undefined)return;
  this.xrArrivalOffset=this.xrLocalYaw;
  this.turnXR(this.pendingXRHeading-this.xrLocalYaw-this.rig.rotation.y);
  this.pendingXRHeading=undefined;
 }
 private get xrHeadRadius(){return .1*this.xrUnit;}
 private get flyRadius(){return this.renderer.xr.isPresenting?Math.max(.2,this.xrHeadRadius+.015):.2;}
 /** XR's user camera is a culling-frustum proxy, behind the physical eyes. */
 private trackedHeadPosition(){
  const views=this.renderer.xr.isPresenting?this.renderer.xr.getCamera().cameras:undefined;
  if(!views?.length)return this.camera.getWorldPosition(new THREE.Vector3());
  this.rig.updateWorldMatrix(true,false);const point=new THREE.Vector3(),eye=new THREE.Vector3();
  for(const view of views)point.add(eye.setFromMatrixPosition(view.matrix).applyMatrix4(this.rig.matrixWorld));
  return point.multiplyScalar(1/views.length);
 }
 private get xrEyeHeight(){return 1.7*this.xrUnit;}
 private enterFromXRHome(sceneId?:string){
  const project=this.project;if(!project)return;
  if(this.onXRHomeEnter)this.onXRHomeEnter(sceneId);else void this.load(project,this.hosting,this.base,sceneId||project.startScene);
 }
 /** The shell and the title panel while a session is at the home; both are hidden otherwise. */
 private updateXRHome(dt:number){
  // The waiting place (T3b): while a scene loads in a session the shell is all there is, with the loading card. The arriving scene stays visible to the backend (an invisible Radix asset is neither composed nor presented, so `firstDisplay` could not be met); the shell is drawn over it.
  const home=this.atXRHome;
  // The VR home has none of a scene's interactive parts (issue #29): a scene left behind by the 2D page's Home does not come into the headset with its collision, bubbles or teleport.
  if(home&&(this.active||this.mesh||this.voxels))this.unload();
  const waiting=!home&&this.renderer.xr.isPresenting&&(!!this.loading||this.loadingCard.shown);
  this.xrShell.group.visible=home||waiting;
  if(!home){this.xrHome.group.visible=false;if(!waiting)return;}
  const grid=this.scene.getObjectByName('empty-grid');if(grid)grid.visible=false;
  const unit=this.xrUnit,head=this.trackedHeadPosition();
  this.rig.updateWorldMatrix(true,false);
  this.xrShell.update(head,this.rig.getWorldPosition(new THREE.Vector3()).y,unit);
  // The rays and their tips draw after the panel, as they do after the wrist menu.
  this.xrIndicators.renderOrder=2;
  if(!home)return;
  const built=this.xrHome.sync(this.project,{enter:()=>this.enterFromXRHome(),exit:()=>{void this.exitXR();},scene:id=>this.enterFromXRHome(id)},{diagnostics:new URLSearchParams(location.search).has('diagnostics'),base:this.base,left:this.xrHomeLeft,visited:this.xrVisited});
  if(!built){this.xrHome.group.visible=false;return;}
  // The panel stands on the room anchor (plan T5): it stays where it was put while the visitor turns or leans, and comes in front again on request, a step of 0.6 m, or a lasting change of eye height.
  this.xrHomeAttached.place(this.rig,this.xrHead,dt,this.xrInputSuspended);
  this.xrHome.tick(performance.now());
 }
 /** At the home the sticks do not move the visitor; the turning stick still turns. */
 /** At the home the sticks do not move the visitor. A stick pushed sideways with its ray on the cards turns the page (once per push); any other turns the view. */
 private stepXRHome(dt:number,sticks:XRInputSource[]){
  const turning:XRInputSource[]=[];
  for(const source of sticks){
   const controller=this.controllers.find(item=>item.userData.inputSource===source);
   let onCards=false,onText=false;
   if(controller?.visible&&this.xrHome.group.visible){this.controllerRay(controller);const hit=this.hitUI(controller);onCards=XRHome.onCards(hit);onText=XRHome.onDescription(hit)&&this.xrHome.scrolls;}
   const ready=this.cardSticksReady.get(source)!==false;
   // a push that has paged the cards stays a paging push until the stick is let go: the next page may have nothing under the ray
   if(!onCards&&!onText&&ready){turning.push(source);continue;}
   const x=source.gamepad?.axes[2]??0,y=source.gamepad?.axes[3]??0;
   // sideways on the cards pages the cards; up or down on a description that scrolls scrolls it smoothly, faster the further the stick is pushed (Back and More do a window at a time for a hand)
   if(ready&&onCards&&Math.abs(x)>.6){this.xrHome.turnPage(x>0?1:-1);this.cardSticksReady.set(source,false);}
   else if(ready&&onText&&Math.abs(y)>.2)this.xrHome.scrollWith(Math.sign(y)*(Math.abs(y)-.2)/.8*8,dt);
   if(Math.abs(x)<.2&&Math.abs(y)<.2)this.cardSticksReady.set(source,true);
  }
  const {turn}=xrMotion(turning,this.mode,this.swapSticks);
  if(this.snap){if(Math.abs(turn)>.6&&this.turnReady){this.turnXR(-Math.sign(turn)*Math.PI/6);this.turnReady=false;}if(Math.abs(turn)<.2)this.turnReady=true;}
  else this.turnXR(-turn*1.5*dt);
 }
 private syncXRScale(viewId=this.currentViewpoint){const scale=this.renderer.xr.isPresenting?vrWorldScale(this.active,this.active?.viewpoints.find(view=>view.id===viewId)):1;if(scale===this.appliedXRScale)return;scaleTrackedRig(this.rig,this.camera,scale,()=>this.trackedHeadPosition());this.appliedXRScale=scale;this.camera.near=.05/scale;this.lastSafeHead=undefined;this.viewXROffset.copy(this.trackedHeadPosition().sub(this.rig.position)).applyQuaternion(this.rig.quaternion.clone().invert());this.viewXROffset.y=0;if(this.renderer.xr.isPresenting){this.fadeUntil=performance.now()+220;this.adaptiveRelocated=true;this.refreshHud(true);}}
 followSceneLink(link:SceneLink){const scene=this.project?.scenes.find(scene=>scene.id===link.sceneId);if(!scene||link.viewpointId&&!scene.viewpoints.some(view=>view.id===link.viewpointId))return;this.currentPage=null;this.menuOpen=false;void this.selectScene(scene.id,link.viewpointId);}
 openViewDetails(){const view=this.active?.viewpoints.find(view=>view.id===this.currentViewpoint),details=view?.extendedDescription;if(!view)return;this.openContent(details?.enabled?{id:'view-details-'+view.id,title:view.name,html:'',blocks:[{type:'text',text:richTextPlainText(details.richText),richText:details.richText,url:''}],sceneLinks:details.links}:{id:'view-description',title:view.name,html:'',blocks:[{type:'text',text:view.description||'',url:''}]});}
 get objectInspection(){return this.inspection.controls;}
 get objectInspectionError(){return this.inspection.error;}
 getObjectInspectionStatus(){return this.inspection.getStatus();}
 subscribeObjectInspection=(listener:()=>void)=>this.inspection.subscribe(listener);
 retryObjectInspection(){this.inspection.retry();}
 /** A desktop inspector borrows the actual canvas so its aperture works in the
  * editor layout as well as the full-page viewer. Keep the animation loop alive. */
 setObjectViewport(element:HTMLElement|null){
  if(this.viewport===element||this.renderer.xr.isPresenting&&element)return;
  if(this.viewport)this.observers.unobserve(this.viewport);
  this.viewport=element;this.renderer.domElement.tabIndex=element?-1:0;
  if(element){this.inspectionBackdrop.showAt(this.renderer.domElement);element.append(this.renderer.domElement);this.observers.observe(element);}
  else this.host.prepend(this.renderer.domElement);
  this.resizeViewport();
 }
 private resizeViewport(){
  const surface=this.viewport??this.host,w=surface.clientWidth,h=surface.clientHeight;
  if(!w||!h||this.renderer.xr.isPresenting)return;
  this.renderer.setSize(w,h);
  if(this.viewport)this.inspection.invalidate();
  else{this.camera.aspect=w/h;this.camera.updateProjectionMatrix();}
 }
 inspectContent(page:Page){
  if(page.objectSog===undefined||this.dead)return;
  if(!this.inspection.active){
   this.releasePointer();this.stopFlight();this.routes.cancel();this.cancelTeleport();
   this.keys.clear();this.pointerMove.set(0,0,0);this.setTouch(0,0);this.touchLift=0;this.jumpRequested=false;
   this.interruptFrameObservation();this.gizmoBeforeInspection=this.gizmo.enabled;this.gizmo.enabled=false;
   if(this.renderer.xr.isPresenting)this.inspectionOverlay.add(this.hud,this.xrIndicators);
   else this.captureBackdrop();
  }
  this.currentPage=page;this.inspection.open(page,this.base);
  if(this.renderer.xr.isPresenting)this.inspection.surround(true);
 }
 private stopObjectInspection(){
  if(!this.inspection.active)return;
  this.inspection.close();this.setObjectViewport(null);
  // The picture covers the returned canvas until the tour draws again (frame), so neither change shows the empty stage.
  if(this.renderer.xr.isPresenting||this.dead)this.inspectionBackdrop.release();else this.inspectionBackdrop.releaseAfter(2000);
  if(this.hud.parent===this.inspectionOverlay)this.overlay.add(this.hud,this.xrIndicators);
  this.gizmo.enabled=this.gizmoBeforeInspection;
  this.suspendXRSticks();this.interruptFrameObservation();
 }
 /** The tour as the visitor sees it, drawn once more and copied small in the same task: the
  * canvas keeps no drawing buffer between frames. Without a picture the stage stays as before. */
 private captureBackdrop(){
  const canvas=this.renderer.domElement;
  if(!canvas.isConnected||this.dead)return;
  this.inspectionBackdrop.capture(canvas,()=>{
   this.scene.updateMatrixWorld(true);
   this.withOverlay(this.scene,this.overlay,()=>{this.renderer.autoClear=true;this.renderer.render(this.scene,this.camera);});
  });
 }
 private openContent(page:Page){
  this.clearCollisionHint();
  if(page.objectSog!==undefined)this.inspectContent(page);else this.stopObjectInspection();
  this.currentPage=page;
  if(!this.renderer.xr.isPresenting){this.onPage(page);return;}
  this.resetWristNavigation();this.menuOpen=true;this.held.clear();this.stopFlight();this.routes.cancel();this.cancelTeleport();this.refreshHud(true);
 }
 // ---- Collision: one voxel octree per scene, loaded whole (shared/voxel) ----
 /** The walking capsule, in world metres. Its height follows the walking eye height; its hover is the step height. */
 private walkCapsule(crouched=this.crouched){return {height:this.viewHeight+WALK_HEADROOM-(crouched?this.crouchDrop:0),radius:WALK_RADIUS,hover:this.stepHeight};}
 /** How far a crouch lowers the eye: 0.6 m, or less for a short visitor whose capsule has less to give. */
 private get crouchDrop(){return Math.max(0,Math.min(CROUCH_DROP,this.viewHeight+WALK_HEADROOM-2*WALK_RADIUS-this.stepHeight));}
 private configureWalker(){this.walker.configure({...this.walkCapsule(),eyeHeight:this.walkEyeHeight,gravity:9.81,jumpSpeed:4.8});}
 /** Stop the walker's own horizontal motion, for when the visitor's input is set aside. */
 private haltWalker(){const velocity=this.walker.velocity;velocity.x=0;velocity.z=0;this.walkNudge.set(0,0);}
 /**
  * Put the walker under the view after something other than walking moved the view
  * (a viewpoint, a flight, the editor's camera). The walker does not look for a floor:
  * above one it falls to it, and where it does not fit it walks level until it does.
  */
 private syncWalker(){
  this.clearCollisionHint();
  if(this.renderer.xr.isPresenting){const head=this.trackedHeadPosition();this.walker.teleport(head.x,this.rig.position.y,head.z);}
  else{const eye=this.camera.getWorldPosition(new THREE.Vector3());this.walker.teleport(eye.x,eye.y-this.walkEyeHeight,eye.z);}
  this.walkNudge.set(0,0);
 }
 /**
  * The place to stand nearest to a point: on the floor under it, or the nearest around it.
  * In a headset the tracked head, which may be taller than the walking capsule, has to fit too.
  */
 private standingPlace(point:Point3,radius=3,maxDrop=5){
  const voxels=this.voxels;if(!voxels)return null;
  const headHeight=this.renderer.xr.isPresenting?this.trackedHeadPosition().y-this.rig.position.y:0,headRadius=this.xrHeadRadius;
  const feet=nearestStandable(voxels,point,this.walkCapsule(false),{radius,maxDrop,accept:headHeight>0?place=>sphereFits(voxels,place.x,place.y+headHeight,place.z,headRadius):undefined});
  return feet&&new THREE.Vector3(feet.x,feet.y,feet.z);
 }
 private setCollisionState(state:CollisionState,message=''){
  if(state===this.collisionState&&message===this.collisionMessage)return;
  this.collisionState=state;this.collisionMessage=message;this.yieldToCollision();this.onCollisionState(state,message);
 }
 /** Put a collision into use, or take the one in use away. Everything that queries collision reads `voxels`. */
 private useCollision(collision?:VoxelCollision){
  if(collision===this.voxels)return;
  this.clearCollisionHint();
  this.voxels=collision;this.walker.collision=collision||null;this.flyer.collision=collision||null;
  this.routes.cancel();this.cancelTeleport();this.clearBubbleOcclusion();this.lastSafeHead=undefined;
  this.collisionView.setCollision(collision);
 }
 private collisionKey(scene:TourScene){return this.generation+'|'+scene.id+'|'+(scene.collider||'');}
 /** Whether the active scene's collision has been asked for and has settled, whatever the outcome. */
 private get collisionSettled(){const scene=this.active;return !!scene&&this.collisionLoad?.key===this.collisionKey(scene)&&this.collisionState!=='loading';}
 private loadedInfo?:{voxelSize:number;bytes:{json:number;bin:number};studio?:Record<string,any>};
 /**
  * What is known of the collision that was loaded for the active scene, in use or not: its voxel size in
  * meters, the sizes in bytes of both files, and the Studio's record of what it was made from.
  */
 get collisionInfo(){return this.loadedInfo;}
 private unloadCollision(){
  this.colliderAbort?.abort();this.colliderAbort=undefined;this.collisionLoad=undefined;this.loadedCollision=undefined;this.loadedInfo=undefined;this.colliderSource='';
  this.useCollision(undefined);this.setCollisionState('none');
 }
 private clearCollider(){++this.modeRequest;this.setPreparing();this.unloadCollision();this.lastSafeHead=undefined;}
 /**
  * Load the active scene's collision, or join the load under way. The promise resolves
  * when the load has settled, whatever the outcome: read `collisionState` afterwards.
  * A scene whose collider is not a `.voxel.json` has no collision.
  */
 private loadCollision(progress:(phase:string)=>void=()=>{}):Promise<void>{
  const scene=this.active;if(!scene)return Promise.resolve();
  const key=this.collisionKey(scene);
  if(this.collisionLoad?.key===key)return this.collisionLoad.promise;
  this.unloadCollision();
  const reference=scene.collider||'',load={key,promise:Promise.resolve()};
  this.collisionLoad=load;this.colliderSource=reference;
  if(!reference)return load.promise;
  if(!isVoxelCollision(reference)){
   // A mesh or paged tiles from before voxel collision. The scene has none until its author generates it again.
   console.warn(`${scene.name}: ${OLD_COLLISION_MESSAGE}`);
   this.setCollisionState('none',OLD_COLLISION_MESSAGE);
   return load.promise;
  }
  const abort=this.colliderAbort=new AbortController();
  this.collisionProgress=0;this.setCollisionState('loading');progress('Loading collision…');
  load.promise=(async()=>{
   try{
    const loaded=await loadVoxelCollision(voxelCollisionUrls(scene,this.hosting,this.base),{signal:abort.signal,progress:fraction=>{this.collisionProgress=fraction;this.announcePending();progress('Loading collision · '+Math.round(fraction*100)+'%');}});
    if(this.collisionLoad!==load||this.dead)return;
    this.loadedCollision={collision:loaded.collision,sourceTransform:loaded.sourceTransform};
    this.loadedInfo={voxelSize:loaded.metadata.voxelResolution,bytes:loaded.bytes,studio:loaded.studio};
    this.syncCollisionFrame();
   }catch(error){
    if(this.collisionLoad!==load||this.dead)return;
    const message=error instanceof Error?error.message:String(error);
    console.warn(`${scene.name}: collision could not be loaded. ${message}`);
    this.setCollisionState('failed',message);
   }
  })();
  return load.promise;
 }
 /**
  * Use the loaded collision if it is in the scene's present frame. The voxels are in the
  * world frame the scene had when they were generated, so a scene that has been moved,
  * turned or scaled since has stale collision: it is set aside until the transform is
  * back or the collision is generated again.
  */
 private syncCollisionFrame(){
  const loaded=this.loadedCollision,scene=this.active;if(!loaded||!scene)return;
  const stale=!!loaded.sourceTransform&&!sceneTransformMatches(loaded.sourceTransform,scene.transform);
  if(stale&&this.collisionState!=='stale')console.warn(`${scene.name}: ${STALE_COLLISION_MESSAGE}`);
  this.useCollision(stale?undefined:loaded.collision);
  this.setCollisionState(stale?'stale':'ready',stale?STALE_COLLISION_MESSAGE:'');
 }
 updateScene(scene:TourScene){
  if(this.active?.id!==scene.id)return;this.active=scene;this.applyScenePerformance();
  const transform=JSON.stringify(scene.transform);
  if(transform!==this.transformKey){
   this.mesh?.invalidateTransform();apply(this.content,scene.transform);
   if(this.navigator)this.navigator.orbitFrame.copy(this.orbitFrame());
   if(this.navigator?.type==='slider')this.navigator.scale=scene.transform.scale;
   for(const group of [this.bubbles,this.viewMarkers]){group.position.copy(this.content.position);group.quaternion.copy(this.content.quaternion);group.scale.copy(this.content.scale);}
   this.transformKey=transform;this.mesh?.invalidateTransform();
   // `colliderTransform` is no longer applied: voxel collision is in the world frame.
   this.syncCollisionFrame();
  }
  if(this.sceneResourcesReady&&(this.editing||this.mode!=='jumps'||this.collisionWanted)&&(scene.collider||'')!==this.colliderSource)this.replaceCollider();
 }
 /** The scene names other collision than the one loaded (the editor generated, imported or removed it): load that. */
 private replaceCollider(){
  const loading=this.loadCollision(),load=this.collisionLoad,current=()=>load===this.collisionLoad&&!this.dead;
  this.colliderTransition=(async()=>{
   await loading;if(!current())return;
   if(this.collisionState==='failed'){this.report('Collision: '+this.collisionMessage,true,'navigation');return;}
   if(this.statusScope==='navigation')this.report('');
   if(this.mode==='explore'&&!this.status){
    // Stand on the new collision, or leave Walk if there is none to stand on any more.
    if(this.voxels){this.setMode('explore',true,false);await this.modeTransition;}
    else{const mode=orderedModes(this.active?.modes).find(mode=>mode!=='explore');if(mode)this.setMode(mode,true);}
   }
  })();
 }
 /** For the editor after generating: resolves once the scene's collision is loaded and in use, and rejects with the reason if it is not. */
 async activateCollider(scene:TourScene){
  this.updateScene(scene);await this.colliderTransition;
  if(this.active?.id!==scene.id||!this.sceneResourcesReady||this.colliderSource!==(scene.collider||'')||this.collisionState!=='ready')throw Error('Collision saved, but could not be activated: '+(this.collisionMessage||'the scene is not ready. Retry loading the scene.'));
 }
 setBackground(value:TourScene['background']){if(this.renderIssue)return Promise.resolve();return this.backgroundLayer.load(value,this.base,this.hosting,this.performanceSettings.maxSh);}
 /** The editor's collision display: the voxel surface near the camera and the edges of the grid. */
 showCollider(show:boolean){this.colliderVisible=show;this.collisionView.setVisible(show);}
 private facePoint(target:THREE.Vector3){
  const eye=this.camera.getWorldPosition(new THREE.Vector3()),rotation=new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().lookAt(eye,target,new THREE.Vector3(0,1,0)),'YXZ');
  if(this.renderer.xr.isPresenting){const yaw=new THREE.Euler().setFromQuaternion(this.camera.getWorldQuaternion(new THREE.Quaternion()),'YXZ').y,angle=rotation.y-yaw,offset=eye.clone().sub(this.rig.position);this.rig.position.add(offset.clone().sub(offset.applyAxisAngle(new THREE.Vector3(0,1,0),angle)));this.rig.rotation.y+=angle;}
  else{this.rig.rotation.set(0,rotation.y,0);this.camera.position.set(0,0,0);this.camera.rotation.set(rotation.x,0,0,'YXZ');}
  this.lastSafeHead=undefined;
 }
 getRenderStats(){return this.backend.stats;}
 applyPerformance(value:PerformanceSettings){
  this.performanceBase=PerformanceSettingsSchema.parse(value);this.quality=1;this.applyScenePerformance(true);
 }
 private applyScenePerformance(force=false){
  const s=viewpointPerformanceSettings(this.performanceBase,this.active,this.active?.viewpoints.find(view=>view.id===this.currentViewpoint));
  if(!force&&JSON.stringify(s)===JSON.stringify(this.performanceSettings))return;
  this.performanceSettings=s;this.resetAdaptivePerformance(this.renderer.xr.isPresenting);
  if(!this.renderer.xr.isPresenting)this.renderer.setPixelRatio(Math.min(devicePixelRatio,s.pixelRatio));this.renderer.xr.setFoveation(s.xrFoveation);this.mesh?.setMaxSh(s.maxSh);this.backgroundLayer.performance(s.maxSh);
  for(const listener of this.performanceListeners)listener(s);
 }
 private resetAdaptivePerformance(immersive:boolean,entering=false){
  this.adaptiveRefresh.configure(immersive?this.renderer.xr.getSession():null,!!this.performanceSettings.adaptiveDetail);
  this.adaptiveRefresh.interrupt();
  // Frame time follows the splats a device draws, whichever scene they belong
  // to. A device that settled below a scene's budget starts the next scene at
  // the budget it sustained, and regains detail there if frames come quickly.
  if(this.adaptiveDesktop){
   // Full scale says the device is quick enough only up to this scene's
   // budget, so a higher budget it failed to sustain earlier still stands.
   const settled=this.adaptiveDetail.settledScale,earlier=this.desktopSustainedBudget;
   this.desktopSustainedBudget=settled<1?settled*this.adaptiveBaseBudget:earlier!==undefined&&earlier>=this.adaptiveBaseBudget?earlier:undefined;
  }
  this.adaptiveDesktop=!immersive&&!!this.performanceSettings.adaptiveDetail;
  this.adaptiveBaseBudget=radixPerformanceSettings(this.performanceSettings).selectedSplatBudget;
  const sustained=this.adaptiveDesktop&&this.desktopSustainedBudget!==undefined?Math.min(1,Math.max(.25,this.desktopSustainedBudget/this.adaptiveBaseBudget)):1;
  this.adaptiveDetail.reset(immersive?radixAdaptiveXrEntryScale(this.performanceSettings):sustained);
  this.discountXrEntryRear=entering&&!!this.performanceSettings.adaptiveDetail;
  this.syncAdaptiveSettings(immersive,true);
 }
 private lastDesktopDraw?:number;
 private adaptiveDesktop=false;
 private desktopSustainedBudget?:number;
 private interruptFrameObservation(){
  this.clearCollisionHint();
  this.lastDesktopDraw=undefined;
  this.adaptiveRefresh.interrupt();
  this.framePerformance.pause();
  this.adaptiveDetail.interrupt();
  this.syncAdaptiveSettings();
 }
 private syncAdaptiveSettings(immersive=this.renderer.xr.isPresenting,settingsChanged=false){
  const scale=this.adaptiveDetail.scale;
  if(settingsChanged||scale!==this.appliedAdaptiveScale){
   const settings=radixRenderSettings(this.performanceSettings,scale,immersive,this.backend.stats.backend==='webgpu');
   if(settings.coverage.mode!=='guarded-view')this.discountXrEntryRear=false;
   const preferNearbySurfaces=immersive&&(this.mode==='fly'||this.mode==='explore');
   this.backend.applySettings({...settings,discountXrEntryRear:this.discountXrEntryRear,preferNearbySurfaces});
   this.appliedAdaptiveScale=scale;
  }
 }
 private canObserveScene(suspended:boolean){
  return this.ready&&!this.loading&&this.backend.stats.shown>0&&!document.hidden&&!suspended;
 }
 private liveOpacityCutoff(xr:boolean){
  if(!this.performanceSettings.adaptiveDetail)return .90;
  const refresh=(this.renderer.xr.getSession() as (XRSession&{frameRate?:number})|null)?.frameRate;
  const target=xr?(refresh||72):(this.performanceSettings.adaptiveTargetFps??60);
  const pressure=this.frameMs*target/1000;
  // The selector captures this value when requesting a new visibility map.
  // Quantized steps keep a small change in frame time from changing every leaf.
  return pressure>2.4?.6:pressure>1.6?.7:pressure>1.2?.8:.9;
 }
 private updateAdaptivePerformance(time:number,frameMs:number,xr:boolean,suspended:boolean,opacity:number){
  if(!this.performanceSettings.adaptiveDetail)return;
  if(this.discountXrEntryRear){
   // Wait for real guarded foreground coverage. Looking away on entry must
   // not initialize the controller from an entirely invisible asset.
   const foreground=this.mesh?.stats;
   const whole=foreground?.coarseCoverageSplats,guarded=foreground?.guardedCoverageSplats;
   if(whole===undefined&&foreground?.phase==='ready'){
    // A standalone SOG has a fixed collection and no selection floor.
    this.discountXrEntryRear=false;
    this.syncAdaptiveSettings(xr,true);
   }else if(whole!==undefined&&guarded!==undefined&&guarded>0){
    const budget=Math.floor(this.adaptiveDetail.scale*this.adaptiveBaseBudget);
    const opening=guardedXrEntryBudget(budget,whole,guarded);
    this.discountXrEntryRear=false;
    if(opening<budget)this.adaptiveDetail.reset(opening/this.adaptiveBaseBudget);
    this.syncAdaptiveSettings(xr,true);
   }
  }
  const refresh=(this.renderer.xr.getSession() as (XRSession&{frameRate?:number})|null)?.frameRate,targetFps=xr?(refresh||72):(this.performanceSettings.adaptiveTargetFps??60);
  const observable=this.canObserveScene(suspended)&&!!this.active&&!this.editing&&!this.blocked&&!this.flight&&!this.preparingMode&&!(this.collisionState==='loading'&&this.mode!=='jumps')&&(xr||!this.menuOpen&&!this.currentPage);
  const stats=this.backend.stats,coverage=stats.guardedCoverageSplats??stats.coarseCoverageSplats??0;
  // A teleport or a visit puts the visitor somewhere else at once. Until the
  // stream has caught up, the detail for the old place and for the new one
  // are both drawn, which can double the work for a couple of seconds. Those
  // frames say nothing about whether the headset can afford its focus
  // detail, so they do not count towards giving it up. Ordinary tuning goes on.
  // The window is kept on the frame clock the tuner is given.
  if(this.adaptiveRelocated){this.adaptiveRelocated=false;this.adaptiveSettleUntil=time+3000;}
  const settling=xr&&time<this.adaptiveSettleUntil&&(time<this.adaptiveSettleUntil-2500||stats.loading>0||stats.shown>stats.selected*1.1);
  const eligible=observable&&(xr||opacity===0),paused=xr&&observable&&opacity>0;
  const minimumScale=xr?Math.min(1,coverage/this.adaptiveBaseBudget):0;
  // Coverage alone shows every region at its coarsest level; what lies above
  // it brings the regions in view to full detail. A headset frame is mostly
  // spent on the surfaces in view, so cutting below the budget the headset
  // entered with gives up that look for a few frames per second. The tuner
  // holds the entry budget as its focus detail, which it releases only under
  // persistently long frames.
  const focusBudget=xr&&stats.backend==='webgpu'&&coverage>0
   ?Math.max(guardedXrFocusBudget(this.adaptiveBaseBudget,coverage),radixAdaptiveXrEntryScale(this.performanceSettings)*this.adaptiveBaseBudget):0;
  const focusScale=Math.max(minimumScale,Math.min(1,focusBudget/this.adaptiveBaseBudget));
  // Changing the display cadence in this session must keep the eye size
  // and geometry that made that cadence sustainable.
  const context=this.generation+':'+(xr?'xr':'desktop:'+targetFps+':'+this.currentViewpoint);
  this.adaptiveDetail.sample({time,frameMs,targetFps,eligible,paused,minimumScale,focusScale,immersive:xr,context,shownSplats:xr?undefined:stats.shown-(this.mesh?.stats.stationaryDetailSplats??0),budgetSplats:xr?undefined:this.adaptiveDetail.scale*this.adaptiveBaseBudget,holdRecovery:xr&&this.adaptiveRefresh.reduced,holdFocus:settling});
  if(xr){
   const atFloor=minimumScale>0&&this.adaptiveDetail.scale<=this.adaptiveDetail.xrRetainedScale(minimumScale,focusScale)+1e-6;
   this.adaptiveRefresh.sample({time,frameMs,context,eligible:eligible&&!paused&&this.backend.stats.loading===0,atFloor});
  }
  this.syncAdaptiveSettings();
 }
 setQuality(q:number){const settings=radixPerformanceSettings(this.performanceBase),factor=THREE.MathUtils.clamp(q,.25,2);this.applyPerformance({...this.performanceBase,radix:{...settings,selectedSplatBudget:Math.max(50000,Math.min(settings.residentSplatBudget,Math.round(settings.selectedSplatBudget*factor/this.quality)))}});this.quality=factor;}
 setTouch(x:number,y:number){if(Math.abs(x)+Math.abs(y)>.01)this.navigator?.takeControl();this.touch.set(THREE.MathUtils.clamp(x,-1,1),THREE.MathUtils.clamp(y,-1,1));}
 private get walkEyeHeight(){return this.viewHeight-(this.crouched?this.crouchDrop:0);}
 setViewHeight(value:number){
  if(!Number.isFinite(value))return;
  const before=this.walkEyeHeight;this.viewHeight=THREE.MathUtils.clamp(value,1,2.4);this.configureWalker();
  if(!this.renderIssue&&this.mode==='explore'&&!this.renderer.xr.isPresenting)this.rig.position.y+=this.walkEyeHeight-before;
 }
 setStepHeight(value?:number){
  const height=walkStepHeight(value);if(height===this.stepHeight)return;
  this.stepHeight=height;this.configureWalker();this.routes.cancel();
 }
 setTouchLift(value:number){this.touchLift=value;}
 setTouchCrouch(value:boolean){this.touchCrouch=value;}
 requestJump(){if(this.mode==='explore'&&!this.blocked){this.jumpRequested=true;this.routes.cancel();}}
 private updateCrouch(wanted:boolean,force=false){
  if(wanted===this.crouched)return;
  // Standing up needs room for the whole capsule.
  if(!wanted&&!force&&this.voxels){const feet=this.walker.position;if(!capsuleFits(this.voxels,feet.x,feet.y,feet.z,this.walkCapsule(false)))return;}
  const drop=this.crouchDrop;this.crouched=wanted;this.configureWalker();
  this.rig.position.y+=wanted?-drop:drop;
 }
 /** Stand up without moving the view: for leaving walking, where the view is placed afresh or no longer follows the feet. */
 private uncrouch(){if(this.crouched){this.crouched=false;this.configureWalker();}}

 private shouldPrepareSurfacePicking(){
  // Drone and Walk can start immediately from a visitor's Viewpoints mode.
  return this.authoringSurfacePicking||this.editing||this.mode!=='jumps'||this.active?.modes.some(mode=>mode!=='jumps')===true;
 }
 setEditing(editing:boolean){
  // Studio can return from Visitor preview to placement without reloading.
  this.authoringSurfacePicking=true;
  if(this.editing===editing){this.audio.setSuspended(editing);return;}
  if(!editing){if(editorDragOwns(this.renderer.domElement))cancelEditorDrag();this.cancelBubblePick();this.cancelCollisionShapePick();this.cancelViewGeometryPick();}
  this.stopFlight();
  if(!editing&&this.navigator){
   const pose=this.navigator.pose(),point=this.content.localToWorld(new THREE.Vector3(...pose.position));
   const rotation=this.content.getWorldQuaternion(new THREE.Quaternion()).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(pose.rotation[0],pose.rotation[1],pose.rotation[2],'YXZ')));
   if(point.distanceTo(this.camera.getWorldPosition(new THREE.Vector3()))>.03||rotation.angleTo(this.camera.getWorldQuaternion(new THREE.Quaternion()))>.03)this.leaveViewpoint();
  }
  this.editing=editing;
  if(!editing&&this.active&&this.resourcesAvailable){
   this.audio.setScene(this.active.audio,this.base);
   const view=this.active.viewpoints.find(view=>view.id===this.currentViewpoint);
   if(view?.listed===false){
    // Preview a selected marker as a visitor would arrive. A camera moved
    // away from its saved pose stays where the author left it.
    const atMarker=!!this.navigator;
    this.leaveViewpoint();
    if(atMarker)this.jump(view.id,false);
   }else this.audio.setViewpoint(view?.audio,this.base);
  }
  this.audio.setSuspended(editing);
 }
 setMode(mode:Mode,reset=false,walkingStart=reset,prepared=false,anyMode=false){
  this.clearCollisionHint();
  if(!this.active||!anyMode&&!this.active.modes.includes(mode)){this.report('This navigation mode is disabled for this scene.',true,'navigation',modeName[mode]+' isn’t available in this scene.');return;}
  this.navigationFailure=false;
  // Collision is usually here already: it is fetched with a scene that opens in Walk or Free fly, and
  // behind the first view of one that opens in Viewpoints. A visitor who is quicker than the download
  // waits for it, and is shown that. A scene without collision settles at once, and the switch goes on in this call.
  if(mode!=='jumps'&&!prepared&&!this.collisionSettled){
   const loading=this.loadCollision();
   if(!this.collisionSettled){this.modeTransition=this.prepareColliderMode(mode,reset,walkingStart,loading);return;}
  }
  if(mode==='jumps'){++this.modeRequest;this.setPreparing();}
  if(mode===this.mode&&!reset){this.preferredMode=mode;this.report('');this.refreshHud();return;}
  if(mode!=='jumps'&&!this.editing&&this.collisionState==='failed'){this.report('Navigation area: '+(this.collisionMessage||'Collision data is unavailable.'),true,'navigation',modeName[mode]+' isn’t available in this scene.');return;}
  if(document.pointerLockElement===this.renderer.domElement)document.exitPointerLock();
  this.pointerMove.set(0,0,0);this.stopFlight();this.haltWalker();this.routes.cancel();this.cancelTeleport();this.jumpRequested=false;this.navigator?.takeControl();
  const previousView=this.currentViewpoint;
  if(mode==='explore'){
   // Why there is nothing to walk on (stale, or from before voxels) is the author's to act on; a visitor is told only that Walk is off.
   if(!this.voxels){this.report(!this.collisionMessage?'Walk needs collision, and this scene has none.':this.editing?'Walk is unavailable. '+this.collisionMessage:'Walk is unavailable in this scene.',true,'navigation','Walk isn’t available in this scene.');return;}
   this.syncXRScale('');
   // Stand near the head, or at the walking start when arriving in the scene; the walking
   // start also serves when there is nowhere to stand near the head.
   const start=this.active.viewpoints.find(p=>p.id===this.active!.walkStart),fallback=start?this.content.localToWorld(v(start.position)):undefined;
   const eye=this.trackedHeadPosition();
   let feet=this.standingPlace(walkingStart&&fallback?fallback:eye);
   if(!feet&&fallback)feet=this.standingPlace(fallback);
   if(!feet){this.syncXRScale(previousView);this.report('No valid walking position nearby or at the walking start.',true,'navigation','There’s no room to stand here. Choose a view, then try Walk again.');return;}
   this.uncrouch();this.placeFeet(feet);this.currentViewpoint='';this.onViewpoint('');
  }else if(mode==='fly'){
   this.syncXRScale('');
   const eye=this.trackedHeadPosition();this.uncrouch();this.lastSafeHead=undefined;
   // A visitor's camera has to be clear of collision; one that clips a surface is moved off it.
   // An author flies anywhere.
   const voxels=this.editing?undefined:this.voxels,destination=voxels?findClearSphere(voxels,eye.x,eye.y,eye.z,this.flyRadius):eye;
   if(!destination){this.syncXRScale(previousView);this.report('Choose a view inside the navigable area before entering Free fly.',true,'navigation','There’s no room to fly from here. Choose a view, then try Free fly again.');return;}
   this.rig.position.add(new THREE.Vector3(destination.x-eye.x,destination.y-eye.y,destination.z-eye.z));
   this.navigator=undefined;this.currentViewpoint='';this.onViewpoint('');
  }else{this.uncrouch();this.lastSafeHead=undefined;}
  if(!reset)this.preferredMode=mode;
  this.mode=mode;this.onMode(mode);this.report('');
  if(mode==='jumps'){
   const target=returnView(this.active,this.lastViewpoints.get(this.active.id),this.editing);
   if(target)this.jump(target.id);
  }
  this.refreshHud();
 }
 /**
  * Fetch the collision of a scene that opened in Viewpoints once its first view is on screen, if the
  * scene offers Walk or Free fly: the visitor who then chooses one moves at once, instead of waiting
  * for a download that starts with the click. It follows the first view so as not to delay it.
  */
 private fetchCollisionAhead(){if(!this.editing&&this.mode==='jumps'&&this.collisionWanted)void this.loadCollision();}
  /** The scene offers Walk or Free fly, or it has bubbles that hide behind its collision geometry (also in Viewpoints). */
  private get collisionWanted(){const scene=this.active;return !!scene&&(scene.modes.some(mode=>mode!=='jumps')||(!!scene.collider&&scene.hotspots.length>0&&resolveBubbleSettings(this.project,scene).occlusion));}
 /** Enter a mode once the scene's collision has settled. */
 private async prepareColliderMode(mode:Mode,reset:boolean,walkingStart:boolean,loading:Promise<void>){
  const generation=this.generation,request=++this.modeRequest;this.setPreparing(mode);
  try{
   await loading;
   if(generation!==this.generation||request!==this.modeRequest||this.dead)return;
   this.setPreparing();
   // The scene may name other collision by now (an author replaced it): setMode waits for that one in turn.
   this.setMode(mode,reset,walkingStart,this.collisionSettled);
   if(this.preparingMode)await this.modeTransition;
  }
  finally{if(generation===this.generation&&request===this.modeRequest)this.setPreparing();}
 }
 /** Note the mode that waits for collision, or that none does, and tell the page. */
 private setPreparing(mode?:Mode){this.preparingMode=!!mode;this.pendingMode=mode;this.announcePending();this.yieldToCollision();}
 /**
  * While a visitor waits for a mode, the collision download has the line: the scene's detail
  * stream, which otherwise takes most of a slow connection with its parallel downloads, gives way
  * until the collision is in. A visitor who has asked for nothing keeps getting detail first.
  */
 private yieldToCollision(){
  const mesh=this.preparingMode&&this.collisionState==='loading'?this.mesh:undefined;
  if(mesh===this.yieldingMesh)return;
  this.yieldingMesh?.holdDetailLoads(false);this.yieldingMesh=mesh;mesh?.holdDetailLoads(true);
 }
 /** Tell the page when the waiting mode or the whole percent downloaded changes: a download reports far more often than that. */
 private announcePending(){
  const mode=this.preparingMode?this.pendingMode:undefined,fraction=!mode?0:this.collisionState==='loading'?this.collisionProgress:1,key=mode?mode+Math.round(fraction*100):'';
  if(key===this.announcedPending)return;
  this.announcedPending=key;this.onPendingMode(mode||null,fraction);
 }
 private editorRadius?:number;
 private editorFocusDistance(){
  if(this.editorRadius!==undefined)return this.editorRadius;
  const eye=this.camera.getWorldPosition(new THREE.Vector3());
  const forward=this.camera.getWorldDirection(new THREE.Vector3());
  const box=this.mesh?.framingBounds;
  const depth=(point:THREE.Vector3)=>point.sub(eye).dot(forward);
  // Use the selected object’s depth when it is in front of us. The pivot
  // stays on the optical axis, so the first orbit never shifts the framing.
  let distance=this.selected?depth(this.selected.getWorldPosition(new THREE.Vector3())):0;
  if(distance<.1&&box&&!box.isEmpty())distance=depth(this.content.localToWorld(box.getCenter(new THREE.Vector3())));
  return this.editorRadius=distance>.1?distance:Math.max(1,this.speed*2);
 }
 private editorOrbitTarget(){
  return this.camera.getWorldPosition(new THREE.Vector3()).addScaledVector(this.camera.getWorldDirection(new THREE.Vector3()),this.editorFocusDistance());
 }
 private setEditorOrbit(target:THREE.Vector3,yaw:number,pitch:number,radius:number){
  this.editorRadius=radius;
  this.rig.rotation.set(0,yaw,0);
  this.camera.rotation.set(pitch,0,0,'YXZ');
  this.camera.position.set(0,0,0);
  this.rig.position.copy(target).addScaledVector(this.camera.getWorldDirection(new THREE.Vector3()),-radius);
  this.rig.updateMatrixWorld(true);
 }
 private takeEditorCamera(walkingLook=false){
  if(!this.editing||this.blocked||this.gizmo.dragging||this.renderer.xr.isPresenting||!this.ready||this.inspection.active)return false;
  this.stopFlight();this.navigator=undefined;this.thumbnailPending=undefined;
  if(!walkingLook){this.routes.cancel();this.cancelTeleport();}
  if(this.currentViewpoint){this.currentViewpoint='';this.onViewpoint('');}
  return true;
 }
 alignEditorCamera(axis:number,sign:number){
  if(this.mode==='explore'||!this.takeEditorCamera())return;
  const yaw=axis===0?sign*Math.PI/2:axis===2&&sign<0?Math.PI:0;
  const pitch=axis===1?-sign*(Math.PI/2-1e-6):0;
  this.setEditorOrbit(this.editorOrbitTarget(),yaw,pitch,this.editorFocusDistance());
 }
 navigateEditor(tool:'pan'|'orbit'|'zoom'|'look'|'slide',dx:number,dy:number){
  const walkingLook=tool==='look'&&this.mode==='explore';
  if(!this.takeEditorCamera(walkingLook))return;
  if(tool==='look'){
   if(walkingLook)this.routes.look(dx,dy);
   const look=lookRotation(this.rig.rotation.y,this.camera.rotation.x,dx,dy,false);
   this.rig.rotation.y=look.yaw;this.camera.rotation.x=look.pitch;
   this.editorRadius=undefined;
   return;
  }
  if(tool==='slide'||tool==='pan'){
   const span=tool==='slide'?this.speed:this.editorFocusDistance()*Math.tan(THREE.MathUtils.degToRad(this.camera.getEffectiveFOV()/2));
   const offset=new THREE.Vector3(-dx,dy,0).applyQuaternion(this.camera.getWorldQuaternion(new THREE.Quaternion())).multiplyScalar(2*span/Math.max(1,this.host.clientHeight));
   if(this.mode==='explore')this.pointerMove.add(offset);
   else this.rig.position.add(offset);
   return;
  }
  if(this.mode==='explore')return;
  const target=this.editorOrbitTarget(),radius=this.editorFocusDistance();
  const zoom=tool==='zoom';
  const yaw=this.rig.rotation.y-(zoom?0:dx*.006);
  const pitch=THREE.MathUtils.clamp(this.camera.rotation.x-(zoom?0:dy*.006),-Math.PI/2+1e-6,Math.PI/2-1e-6);
  this.setEditorOrbit(target,yaw,pitch,zoom?THREE.MathUtils.clamp(radius*Math.exp(dy*.008),.06,1e6):radius);
 }
 private startEditorCameraDrag(e:PointerEvent){
  const canvas=this.renderer.domElement;
  const tool=e.button===1?(e.shiftKey?'pan':e.ctrlKey?'zoom':'orbit'):e.button===2?'slide':'look';
  if(e.button!==0)e.preventDefault();
  this.audio.unlock();canvas.focus({preventScroll:true});
  continuousDrag(e,canvas,{
   bounds:canvas,
   move:(dx,dy)=>this.navigateEditor(tool,dx,dy),
   end:(moved,cancelled,up)=>{
    if(!moved&&!cancelled&&up&&up.button===0&&up.target===canvas&&this.editing&&!this.gizmo.dragging&&!this.blocked)this.click(up);
   }
  });
 }
 private stopFlight(){if(!this.flight)return;this.flight=undefined;this.navigator=undefined;this.thumbnailPending=undefined;this.syncWalker();}
 /** Stand the visitor at a place: the feet there, the eye above them (or, in a headset, the head over them). */
 private placeFeet(point:Point3){
  this.clearCollisionHint();
  this.stopFlight();this.navigator=undefined;this.lastSafeHead=undefined;
  this.walker.teleport(point.x,point.y,point.z);this.walkNudge.set(0,0);
  // where the walker stands after freeing itself of anything it clipped
  const feet=this.walker.position,xr=this.renderer.xr.isPresenting,offset=xr?this.trackedHeadPosition().sub(this.rig.position):new THREE.Vector3();
  this.rig.position.set(feet.x-(xr?offset.x:0),feet.y+(xr?0:this.walkEyeHeight),feet.z-(xr?offset.z:0));
 }
 jump(id:string,animate=true,coverageReady=false,silent=false){
  const saved=this.active?.viewpoints.find(x=>x.id===id);
  if(this.editing&&saved)this.editorRadius=saved.type==='orbit'&&saved.orbit?saved.orbit.radius*this.content.scale.x:undefined;
  if(!saved||this.collisionMovementBlocked&&!coverageReady)return;
  if(!this.editing&&saved.listed===false){
   this.modeTransition=this.visitMarker(saved).then(()=>{});
   return;
  }
  if(!coverageReady&&this.preparingMode){++this.modeRequest;this.setPreparing();}
  if(this.voxels&&!this.editing&&this.resourcesAvailable&&this.mode!=='jumps'&&!coverageReady){this.jumpInMovement(id);return;}
  if(!coverageReady&&this.editing&&!this.sceneResourcesReady)this.arrivalView=id;
  this.navigator=(this.mode==='jumps'&&this.active?.modes.includes('jumps')||this.editing)?new ViewNavigation(saved,this.orbitFrame(),this.content.scale.x):undefined;
  if(this.renderer.xr.isPresenting)this.navigator?.takeControl();
  const p={...saved,...this.navigator?.pose()} as Viewpoint;
  this.thumbnailPending=this.editing?{id,after:performance.now()+1100}:undefined;
  this.moveCamera(p,animate,id);
  this.currentViewpoint=id;
  if(this.thumbnailPending&&!this.flight&&!this.renderer.xr.isPresenting)this.thumbnailPending.pose=this.poseKey();
  if(this.active)this.lastViewpoints.set(this.active.id,id);
  this.onViewpoint(id);
  if(this.descriptionLabel)releaseUI(this.descriptionLabel);
  const text=p.extendedDescription?.enabled?'About this view · '+p.name:p.description;
  this.descriptionLabel=text?panel(!p.extendedDescription?.enabled&&text.length>180?text.slice(0,160)+'… · Read more':text,1.8,.4):undefined;
  if(this.descriptionLabel){
   this.descriptionLabel.renderOrder=110;this.descriptionLabel.userData.action=()=>this.openViewDetails();
   this.overlay.add(this.descriptionLabel);
  }
  if(!this.editing&&!silent)this.audio.setViewpoint(p.audio,this.base);
 }

 /** Position the rig using the full scene transform, independently of whether
  * the visitor is selecting a saved view or just using its coordinates. */
 private moveCamera(p:Viewpoint,animate:boolean,viewId:string){
  this.lastSafeHead=undefined;this.uncrouch();this.routes.cancel();this.cancelTeleport();this.syncXRScale(viewId);
  const to=this.content.localToWorld(v(p.position));
  const q=this.content.getWorldQuaternion(new THREE.Quaternion()).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...p.rotation,'YXZ')));
  const e=new THREE.Euler().setFromQuaternion(q,'YXZ'),xr=this.renderer.xr.isPresenting;
  if(xr){
   if(this.xrLocalYaw===undefined)this.pendingXRHeading=e.y;
   this.xrArrivalOffset=this.xrLocalYaw??0;
   e.y-=this.xrArrivalOffset;
   const offset=this.trackedHeadPosition().sub(this.rig.position);
   this.viewXROffset.copy(offset).applyQuaternion(this.rig.quaternion.clone().invert());this.viewXROffset.y=0;
   const anchor=this.viewXROffset.clone().applyAxisAngle(new THREE.Vector3(0,1,0),e.y);
   to.x-=anchor.x;to.z-=anchor.z;to.y-=this.xrEyeHeight;
   animate=animate&&this.xrFly;
   if(!animate)this.fadeUntil=performance.now()+220;
  }
  this.adaptiveRelocated=true;
  const toYaw=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),e.y);
  this.flight=animate?{
   duration:THREE.MathUtils.clamp(this.rig.position.distanceTo(to)*100,850,2600),
   from:this.rig.position.clone(),to,fromYaw:this.rig.quaternion.clone(),toYaw,pitch:this.camera.rotation.x,targetPitch:e.x
  }:undefined;
  if(!animate){
   this.rig.position.copy(to);this.rig.quaternion.copy(toYaw);
   if(!xr){this.camera.position.set(0,0,0);this.camera.rotation.set(e.x,0,0,'YXZ');}
   this.syncWalker();
  }
 }

 private leaveViewpoint(){
  this.navigator=undefined;this.thumbnailPending=undefined;
  this.currentViewpoint='';this.onViewpoint('');
  if(this.descriptionLabel)releaseUI(this.descriptionLabel);
  this.descriptionLabel=undefined;this.audio.setViewpoint(undefined,this.base);
 }

 /** A link within the current scene may arrive before the background collision download. */
 private async visitMarker(view:Viewpoint){
  const scene=this.active;if(!scene)return false;
  const modes=markerModes(scene.modes,this.mode,this.preferredMode),request=++this.modeRequest;
  if(modes[0]!=='jumps'&&!this.collisionSettled){
   const loading=this.loadCollision();
   if(!this.collisionSettled){
    this.setPreparing(modes[0]);
    await loading;
    if(request!==this.modeRequest||this.dead)return false;
   }
  }
  this.setPreparing();
  if(this.editing)return false;
  if(this.placeMarker(view,modes))return true;
  this.report('No enabled movement mode can reach this destination.',true,'navigation','There’s no room to move here.');
  return false;
 }

 /** Unlisted views supply only the initial pose. Do not snap to a distant walking
  * start or remember the marker as the visitor's last selected viewpoint. */
 private placeMarker(view:Viewpoint,modes:Mode[],walkStart?:Viewpoint){
  this.syncXRScale('');
  const eye=this.content.localToWorld(v(view.position));
  for(const mode of modes){
   const at=mode==='explore'&&walkStart?this.content.localToWorld(v(walkStart.position)):eye;
   const position=this.movementPosition(mode,at);
   if(!position)continue;
   this.releasePointer();this.haltWalker();this.pointerMove.set(0,0,0);this.jumpRequested=false;
   this.leaveViewpoint();
   this.moveCamera(view,false,'');
   this.placeInMode(mode,position);
   this.mode=mode;this.navigationFailure=false;this.onMode(mode);this.report('');this.refreshHud();
   return true;
  }
  this.syncXRScale();
  return false;
 }

 /** Walk needs a floor. Free fly needs clearance. Fixed look needs only the authored eye. */
 private movementPosition(mode:Mode,eye:THREE.Vector3){
  if(mode==='jumps')return eye;
  if(this.collisionState==='failed')return null;
  if(mode==='explore')return this.standingPlace(eye);
  return this.voxels?findClearSphere(this.voxels,eye.x,eye.y,eye.z,this.flyRadius):eye;
 }
 private placeInMode(mode:Mode,position:Point3){
  if(mode==='explore')this.placeFeet(position);
  else if(mode==='fly'){
   const current=this.trackedHeadPosition();
   this.rig.position.add(new THREE.Vector3(position.x-current.x,position.y-current.y,position.z-current.z));
   this.syncWalker();
  }
 }

 /** Go to a viewpoint while walking or flying with collision: to the nearest place there that the mode allows. */
 private jumpInMovement(id:string){
  const saved=this.active?.viewpoints.find(view=>view.id===id),voxels=this.voxels;if(!saved||!voxels)return;
  const mode=this.mode;this.routes.cancel();this.stopFlight();
  const pose=new ViewNavigation(saved,this.orbitFrame(),this.content.scale.x).pose(),eye=this.content.localToWorld(new THREE.Vector3(...pose.position));
  const position=this.movementPosition(mode,eye);
  if(!position)return;
  this.jump(id,false,true);
  this.placeInMode(mode,position);
  this.fadeUntil=performance.now()+220;this.adaptiveRelocated=true;
 }
 private orbitFrame(){return this.content.getWorldQuaternion(new THREE.Quaternion()).invert();}
 private steerView(pose:{position:number[];rotation:number[]}){if(!this.flight){this.applyViewPose(pose);return;}const point=this.content.localToWorld(new THREE.Vector3(...pose.position)),q=this.content.getWorldQuaternion(new THREE.Quaternion()).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(pose.rotation[0],pose.rotation[1],pose.rotation[2],'YXZ'))),e=new THREE.Euler().setFromQuaternion(q,'YXZ');if(this.renderer.xr.isPresenting){e.y-=this.xrArrivalOffset;const offset=this.viewXROffset.clone().applyAxisAngle(new THREE.Vector3(0,1,0),e.y);point.x-=offset.x;point.z-=offset.z;point.y-=this.xrEyeHeight;}this.flight.to.copy(point);this.flight.toYaw.setFromAxisAngle(new THREE.Vector3(0,1,0),e.y);this.flight.targetPitch=e.x;}
 private applyViewPose(pose:{position:number[];rotation:number[]}){const position=this.content.localToWorld(new THREE.Vector3(...pose.position)),q=this.content.getWorldQuaternion(new THREE.Quaternion()).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(pose.rotation[0],pose.rotation[1],pose.rotation[2],'YXZ'))),e=new THREE.Euler().setFromQuaternion(q,'YXZ');if(this.renderer.xr.isPresenting){const offset=this.viewXROffset.clone().applyAxisAngle(new THREE.Vector3(0,1,0),this.rig.rotation.y);this.rig.position.set(position.x-offset.x,position.y-this.xrEyeHeight,position.z-offset.z);}else{this.rig.position.copy(position);this.rig.rotation.set(0,e.y,0);this.camera.position.set(0,0,0);this.camera.rotation.set(e.x,0,0,'YXZ');}}
 // Resource restoration and destination preparation finish before the first paint.
 private get resourcesAvailable(){return !this.status&&!!this.mesh?.parent;}
 get ready(){return this.sceneResourcesReady&&this.resourcesAvailable&&!this.loading&&!this.firstDisplay;}
 /** Show the whole loaded scene from the side its starting view faces by default, as a new scene's first view is chosen (issue #43). */
 frameScene(){const mesh=this.mesh;if(!mesh||!this.resourcesAvailable)return false;const box=mesh.framingBounds.isEmpty()?mesh.bounds:mesh.framingBounds;const view=box.isEmpty()?undefined:viewForBounds({min:box.min.toArray(),max:box.max.toArray()},{fov:this.camera.fov,aspect:this.camera.aspect});if(!view)return false;this.stopFlight();this.navigator=undefined;this.thumbnailPending=undefined;this.routes.cancel();this.cancelTeleport();this.applyViewPose(view);this.editorRadius=undefined;this.lastSafeHead=undefined;this.currentViewpoint='';this.onViewpoint('');return true;}
 frameViewGeometry(){const view=this.viewGeometry.view;if(!view)return;this.stopFlight();this.navigator=undefined;this.thumbnailPending=undefined;const center=view.type==='orbit'&&view.orbit?view.orbit.center:view.type==='slider'&&view.slider?view.slider.origin:view.position;const scale=this.content.scale.x;const size=view.type==='orbit'&&view.orbit?view.orbit.radius:view.type==='slider'&&view.slider?Math.max(...(view.slider.bounds||defaultPlaneBounds(scale))):1/scale;const offset=new THREE.Vector3(.85,.6,1.5).multiplyScalar(size*1.5);if(view.type==='orbit')offset.applyQuaternion(this.orbitFrame());const target=this.content.localToWorld(new THREE.Vector3(...center)),position=this.content.localToWorld(new THREE.Vector3(...center).add(offset)),matrix=new THREE.Matrix4().lookAt(position,target,new THREE.Vector3(0,1,0)),e=new THREE.Euler().setFromRotationMatrix(matrix,'YXZ');this.editorRadius=position.distanceTo(target);this.rig.position.copy(position);this.rig.rotation.set(0,e.y,0);this.camera.position.set(0,0,0);this.camera.rotation.set(e.x,0,0,'YXZ');this.currentViewpoint='';this.onViewpoint('');}
 showViewGeometry(view?:Viewpoint){if(this.rulerClick)return;const previous=this.viewGeometry.view?.id,selected=this.selected?.userData.geometryHandle;this.viewGeometry.rebuild(view,this.orbitFrame(),this.content.scale.x);this.viewGeometry.group.visible=!!view&&this.editing;if(!view){if(this.selected?.userData.geometryHandle){this.gizmo.detach();this.selected=undefined;}this.cancelViewGeometryPick();return;}if(!this.editing)return;if(previous!==view.id)this.geometryTool='translate';const handle=(previous===view.id&&selected?this.viewGeometry.handles().find(h=>h.name===selected):undefined)||this.viewGeometry.primary();if(handle)this.attachGizmo(handle,handle.name==='plane'||handle.name==='position'?this.geometryTool:'translate');}
 setGeometryTool(mode:'translate'|'rotate'){this.geometryTool=mode;const primary=this.viewGeometry.primary();if(primary)this.attachGizmo(primary,mode);}
 private turnXR(angle:number){this.navigator?.takeControl();const head=this.trackedHeadPosition();const offset=head.clone().sub(this.rig.position);const delta=offset.clone().sub(offset.clone().applyAxisAngle(new THREE.Vector3(0,1,0),angle));this.rig.position.add(delta);this.rig.rotation.y+=angle;this.rig.updateMatrixWorld(true);/* Turning around the tracked head leaves the world-space feet unchanged. */}
 capture():Viewpoint{this.scene.updateMatrixWorld(true);const p=this.content.worldToLocal(this.camera.getWorldPosition(new THREE.Vector3()));const q=this.content.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(this.camera.getWorldQuaternion(new THREE.Quaternion()));const e=new THREE.Euler().setFromQuaternion(q,'YXZ');return {thumbnail:this.thumbnail(),id:crypto.randomUUID(),name:'New viewpoint',position:p.toArray() as Vec3,rotation:[e.x,e.y,e.z]};}
 thumbnail(){if(!this.renderer.xr.isPresenting){const helper=this.gizmo.getHelper(),geo=this.viewGeometry.group,collision=this.collisionView.group,states=[helper.visible,geo.visible,collision.visible];helper.visible=false;geo.visible=false;collision.visible=false;this.renderer.autoClear=true;this.renderer.render(this.scene,this.camera);helper.visible=states[0]!;geo.visible=states[1]!;collision.visible=states[2]!;}const source=this.renderer.domElement,canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;const context=canvas.getContext('2d')!;const scale=Math.max(320/source.width,180/source.height);context.drawImage(source,(320-source.width*scale)/2,(180-source.height*scale)/2,source.width*scale,source.height*scale);return canvas.toDataURL('image/jpeg',.7);}
 /**
  * The stereo preview of the view as it stands (issue #21, specs/vr-home README section 6, plan T12): the depth of the
  * view from 7 × 5 rays against the splats' pick proxy (depth along the view axis), the stereo base (one interpupillary
  * distance in the visitor's metres, `1 / vrScale` world units each) and eye shift of
  * shared/stereo-preview.mjs, then each eye rendered as `thumbnail()` renders (editor helpers hidden), the camera moved
  * half the base along its own right, the picture shifted so the nearest thing sits on the card's surface. The two
  * eyes are rendered on two frames so no frame carries more than the thumbnail's one extra render; the camera is
  * put back exactly after each. The JPEG is encoded off the frame. null: fewer than six rays hit anything. undefined:
  * the scene was closed or left before the second eye, so there is nothing to keep.
  */
 async stereoThumbnail(viewId=this.currentViewpoint):Promise<string|null|undefined>{
  const mesh=this.mesh;if(this.renderer.xr.isPresenting||!this.editing||!mesh)return undefined;
  const camera=this.camera,source=this.renderer.domElement,width=source.width,height=source.height,aspect=STEREO_SIZE.width/2/STEREO_SIZE.height;
  // The 16:9 middle of the picture, as thumbnail() crops it.
  const cropWidth=Math.min(width,height*aspect),cropHeight=cropWidth/aspect,cropX=(width-cropWidth)/2,cropY=(height-cropHeight)/2;
  camera.updateMatrixWorld();
  const eye=camera.getWorldPosition(new THREE.Vector3()),turn=camera.getWorldQuaternion(new THREE.Quaternion()),forward=new THREE.Vector3(0,0,-1).applyQuaternion(turn),right=new THREE.Vector3(1,0,0).applyQuaternion(turn);
  const tanHalf=Math.tan(THREE.MathUtils.degToRad(camera.fov)/2)*cropHeight/height,hfov=2*Math.atan(tanHalf*aspect);
  const depths:number[]=[];
  for(const [x,y] of rayGrid()){this.ray.setFromCamera(new THREE.Vector2(x*cropWidth/width,y*cropHeight/height),camera);const hit=this.ray.intersectObject(mesh)[0];if(hit)depths.push(hit.point.clone().sub(eye).dot(forward));}
  const range=depthRange(depths);if(!range)return null;
  // One interpupillary distance in the visitor's metres at this view, under the comfort ceiling (shared/stereo-preview.mjs): VR scale s makes the world feel s times as large, so the visitor's metre is 1/s world units (issue #50).
  const unit=visitorMetre(vrWorldScale(this.active,this.active?.viewpoints.find(view=>view.id===viewId))),base=stereoBase({near:range.near,far:range.far,hfov,ipd:STEREO_IPD,unit}),shift=eyeShift({base,near:range.near,hfov,width:cropWidth});this.stereoMeasure={near:range.near,far:range.far,hfov,base,shift,cropWidth,unit};
  const canvas=document.createElement('canvas');canvas.width=STEREO_SIZE.width;canvas.height=STEREO_SIZE.height;const context=canvas.getContext('2d')!;
  const half=STEREO_SIZE.width/2,scale=new THREE.Vector3(),local=new THREE.Matrix4();
  for(const side of [-1,1]){
   // The second eye is drawn on the next frame, from the same pose as the first even if the editor's view has moved on since.
   if(side>0){await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));if(this.dead||this.mesh!==mesh||!this.editing||this.renderer.xr.isPresenting)return undefined;}
   const position=camera.position.clone(),quaternion=camera.quaternion.clone(),size=camera.scale.clone(),view=camera.view?.enabled?{...camera.view}:null,helper=this.gizmo.getHelper(),geo=this.viewGeometry.group,collision=this.collisionView.group,states=[helper.visible,geo.visible,collision.visible];
   try{
    helper.visible=false;geo.visible=false;collision.visible=false;
    camera.parent?.updateMatrixWorld();
    local.compose(eye.clone().addScaledVector(right,side*base/2),turn,camera.getWorldScale(scale));if(camera.parent)local.premultiply(camera.parent.matrixWorld.clone().invert());
    local.decompose(camera.position,camera.quaternion,camera.scale);
    // The left eye (moved left) sees the near point right of the middle: its picture moves right by `shift`.
    camera.setViewOffset(width,height,-side*shift,0,width,height);camera.updateMatrixWorld();
    this.renderer.autoClear=true;this.renderer.render(this.scene,camera);
    context.drawImage(source,cropX,cropY,cropWidth,cropHeight,side<0?0:half,0,half,STEREO_SIZE.height);
   }finally{
    helper.visible=states[0]!;geo.visible=states[1]!;collision.visible=states[2]!;
    camera.position.copy(position);camera.quaternion.copy(quaternion);camera.scale.copy(size);
    if(view)camera.setViewOffset(view.fullWidth,view.fullHeight,view.offsetX,view.offsetY,view.width,view.height);else camera.clearViewOffset();camera.updateMatrixWorld();
   }
  }
  const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',STEREO_QUALITY));if(!blob)return undefined;
  return await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);});
 }
 // Editor tools own their transient objects. Never forward their drags to bubble authoring.
 private rulerClick?:(event:PointerEvent)=>void;
 get rulerSurface(){return this.mesh;}
 beginRuler(click:(event:PointerEvent)=>void){
  this.stopFlight();this.routes.cancel();this.cancelBubblePick();
  this.cancelViewGeometryPick();this.cancelCollisionShapePick();
  this.clearCollisionSelection();this.showViewGeometry();this.selectHotspot('');
  this.rulerClick=click;
  return ()=>{
   this.selectRulerPoint();
   this.rulerClick=undefined;
  };
 }
 selectRulerPoint(object?:THREE.Object3D){
  if(!this.rulerClick)return;
  if(this.gizmo.dragging){this.gizmo.reset();this.gizmo.dragging=false;}
  if(object)this.attachGizmo(object,'translate');
  else{this.gizmo.detach();this.selected=undefined;}
 }
 // Calibration keeps the live eye in local coordinates. Manual transforms
 // continue to keep the eye in world coordinates.
 followScale(sceneId:string,next:number){
  if(!this.editing||this.active?.id!==sceneId||this.renderer.xr.isPresenting)return;
  this.stopFlight();this.navigator=undefined;this.routes.cancel();this.haltWalker();
  const eye=this.camera.getWorldPosition(new THREE.Vector3());
  const origin=this.content.getWorldPosition(new THREE.Vector3());
  if(this.editorRadius!==undefined)this.editorRadius*=next/this.content.scale.x;
  this.rig.position.addScaledVector(eye.sub(origin),next/this.content.scale.x-1);
  this.rig.updateMatrixWorld(true);this.syncWalker();
 }
 private attachGizmo(object:THREE.Object3D,mode:'translate'|'rotate'|'scale',axis?:number){this.selected=object;this.gizmo.setSpace(axis!==undefined||mode==='rotate'?'local':'world');this.gizmo.showX=axis===undefined||axis===0;this.gizmo.showY=axis===undefined||axis===1;this.gizmo.showZ=axis===undefined||axis===2;this.gizmo.setMode(mode);this.gizmo.attach(object);}
 pickViewGeometry(id:string){this.cancelCollisionShapePick();this.cancelBubblePick();this.viewPick=id;this.gizmo.enabled=false;}
 cancelViewGeometryPick(){this.viewPick='';this.gizmo.enabled=!this.collisionPick&&!this.pendingPick;this.onViewPickCancel();}
 /** Whose stereo preview a capture at this view is: the scene's for its starting view (none while the scene's thumbnail is a custom image), else the view's own. */
 private stereoTarget(scene:TourScene,id:string):'scene'|'view'|undefined{return id!==scene.entry?'view':scene.thumbnailMode==='custom'||(!scene.thumbnailMode&&scene.thumbnail)?undefined:'scene';}
 private cameraKey(){this.camera.updateMatrixWorld();return this.camera.matrixWorld.elements.map(v=>v.toFixed(5)).join();}
 /** cameraKey with the rig's own matrix brought up to date first: right after a jump has moved the rig, before the frame draws. */
 private poseKey(){this.camera.updateWorldMatrix(true,false);return this.cameraKey();}
 updateViewFromCamera(view:Viewpoint):Partial<Viewpoint>{this.stopFlight();const camera=this.capture();
  // The view's new picture brings a new stereo preview, from this pose, a frame later (only while the camera stays put).
  const scene=this.active,target=scene&&this.stereoTarget(scene,view.id);if(scene&&target&&this.editing&&this.mesh)this.stereoPending={sceneId:scene.id,id:view.id,target,pose:this.cameraKey()};this.navigator=undefined;this.thumbnailPending=undefined;this.currentViewpoint='';this.onViewpoint('');return viewFromCamera(view,camera,this.orbitFrame()) as Partial<Viewpoint>;}
 pointInFront():Vec3{const p=this.camera.getWorldPosition(new THREE.Vector3()).add(this.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(3));return this.content.worldToLocal(p).toArray() as Vec3;}
 setCollisionSelection(sceneId:string,volumes:CollisionVolume[],selected:string,mode:'translate'|'rotate'|'scale'='translate'){if(this.selectionRequest?.mode!==mode&&this.selected?.userData.collisionFace){this.gizmo.detach();this.selected=undefined;}this.selectionRequest={sceneId,volumes,selected,mode};this.refreshCollisionSelection();}
 getSelectedCollisionVolume():CollisionVolume|undefined{return this.selected?.userData.collisionVolume;}
 frameCollisionSelection(){const volume=this.getSelectedCollisionVolume();if(!volume)return;this.stopFlight();this.navigator=undefined;this.thumbnailPending=undefined;this.routes.cancel();const target=this.content.localToWorld(new THREE.Vector3(...volume.position)),offset=this.camera.getWorldPosition(new THREE.Vector3()).sub(target),size=(volume.type==='ball'?volume.size[0]:Math.max(...volume.size)*.5)*this.content.scale.x;if(offset.lengthSq()<.001)offset.copy(this.camera.getWorldDirection(new THREE.Vector3())).negate();const position=target.clone().add(offset.normalize().multiplyScalar(Math.max(2,size*3))),matrix=new THREE.Matrix4().lookAt(position,target,new THREE.Vector3(0,1,0)),euler=new THREE.Euler().setFromRotationMatrix(matrix,'YXZ');this.editorRadius=position.distanceTo(target);this.rig.position.copy(position);this.rig.rotation.set(0,euler.y,0);this.camera.position.set(0,0,0);this.camera.rotation.set(euler.x,0,0,'YXZ');this.currentViewpoint='';this.onViewpoint('');}
 private walkTestFrom?:Mode;
 /**
  * In the editor, walk from the walking start to check the collision, whether or not the scene offers Walk to
  * visitors. A refusal is reported in the runtime's own words. The scene's `modes` are not touched; a visitor is
  * refused Walk where the scene does not offer it, as ever. Resolves with whether the walker is standing.
  */
 async walkTest():Promise<boolean>{
  if(!this.editing||!this.active||this.dead)return false;
  const from=this.mode;await this.loadCollision();if(this.dead||!this.editing)return false;
  if(from!=='explore')this.walkTestFrom=from;
  this.setMode('explore',true,true,true,true);
  if(this.mode!=='explore')this.walkTestFrom=undefined;
  return this.mode==='explore';
 }
 /** Leave a walk test for the mode it started from. */
 stopWalkTest(){
  const back=this.walkTestFrom;this.walkTestFrom=undefined;
  if(this.mode==='explore'&&back)this.setMode(back,true,false,true,true);
 }
 /** With collision in use: whether a visitor could stand within half a meter of the walking start. Undefined without collision. */
 canStandAtWalkingStart():boolean|undefined{
  const scene=this.active;if(!this.voxels||!scene)return undefined;
  const start=scene.viewpoints.find(p=>p.id===scene.walkStart);if(!start)return undefined;
  return !!this.standingPlace(this.content.localToWorld(v(start.position)),.5);
 }
 /** Put the camera where it sees every shape of the area: straight above, or from where it is looking now. */
 frameCollisionArea({above=false}:{above?:boolean}={}){
  const scene=this.active,authoring=scene?.collisionAuthoring;if(!scene||!authoring)return;
  const volumes=authoring.scope==='entire'?(authoring.bounds?[authoring.bounds]:[]):authoring.volumes;if(!volumes.length)return;
  const looking=this.camera.getWorldDirection(new THREE.Vector3());
  const framing=frameArea(volumes,scene.transform,{fov:THREE.MathUtils.degToRad(this.camera.fov),aspect:this.camera.aspect,direction:looking.toArray(),above});
  this.stopFlight();this.navigator=undefined;this.thumbnailPending=undefined;this.routes.cancel();
  const position=new THREE.Vector3(...framing.position),target=new THREE.Vector3(...framing.target);
  let yaw=this.rig.rotation.y,pitch=-Math.PI/2;
  if(!above){const euler=new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().lookAt(position,target,new THREE.Vector3(0,1,0)),'YXZ');yaw=euler.y;pitch=euler.x;}
  this.editorRadius=position.distanceTo(target);this.rig.position.copy(position);this.rig.rotation.set(0,yaw,0);this.camera.position.set(0,0,0);this.camera.rotation.set(pitch,0,0,'YXZ');
  this.currentViewpoint='';this.onViewpoint('');
 }
 clearCollisionSelection(){this.selectionRequest=undefined;this.collisionPick=undefined;if(this.selected?.userData.collisionVolume){this.gizmo.detach();this.gizmo.setMode('translate');this.selected=undefined;}this.collisionSelection.clear();}
 pickCollisionShape(type:'ball'|'box',operation:'add'|'remove'){this.cancelViewGeometryPick();this.cancelBubblePick();this.collisionPick={type,operation};this.gizmo.enabled=false;}
 cancelCollisionShapePick(){this.collisionPick=undefined;this.gizmo.enabled=!this.viewPick&&!this.pendingPick;this.onCollisionPickCancel();}
 setCollisionHover(id:string){this.collisionSelection.setHover(id);}
 private collisionPointer(e:PointerEvent){
  const {left,top,width,height}=this.renderer.domElement.getBoundingClientRect();
  return {width,height,pointer:new THREE.Vector2((e.clientX-left)/Math.max(1,width)*2-1,1-(e.clientY-top)/Math.max(1,height)*2)};
 }
 private refreshCollisionSelection(){
  const request=this.selectionRequest;
  if(!this.editing||!request||request.sceneId!==this.active?.id){this.collisionSelection.clear();return;}
  const object=this.collisionSelection.rebuild(request.volumes,this.mesh,request.selected,true);
  this.collisionSelection.group.visible=true;
  if(object)this.attachGizmo(object,request.mode==='rotate'&&object.userData.collisionVolume.type==='box'?'rotate':'translate');
  else if(this.selected?.userData.collisionVolume){this.gizmo.detach();this.selected=undefined;}
 }
 pickNext(pick:typeof pickBubble){
  this.cancelViewGeometryPick();this.cancelCollisionShapePick();
  this.pendingPick={pick,busy:false};this.gizmo.enabled=false;this.updateCursor();
 }
 cancelBubblePick(){
  if(!this.pendingPick)return;
  this.pendingPick=undefined;this.gizmo.enabled=!this.viewPick&&!this.collisionPick;
  this.updateCursor();
 }
 private updateCursor(){
  this.renderer.domElement.style.cursor=this.pendingPick?'crosshair':this.hovered?'pointer':this.mode==='explore'?'crosshair':'grab';
 }
 private async placeBubble(e:PointerEvent){
  const request=this.pendingPick,surface=this.mesh,transform=this.transformKey;
  if(!request||request.busy||!surface||this.blocked)return;
  request.busy=true;
  const hit=await request.pick(this.backend,surface,this.camera,this.pointerNdc(e),this.voxels).catch(()=>undefined);
  // Escape, another tool, a new scene or a second placement invalidates the read.
  if(this.pendingPick!==request||this.dead||!this.editing)return;
  this.cancelBubblePick();
  if(this.blocked||this.mesh!==surface||this.transformKey!==transform)return;
  if(!hit){this.onStatus('Could not place the bubble. Try again.',true);return;}
  this.onPick(this.content.worldToLocal(hit.point).toArray(),hit.source);
 }
 selectHotspot(id:string){if(this.rulerClick)return;this.selected=this.bubbles.children.find(c=>c.userData.id===id);if(this.selected&&this.editing)this.attachGizmo(this.selected,'translate');else this.gizmo.detach();}
 syncHotspots(){
  if(this.renderIssue)return;
  const settings=resolveBubbleSettings(this.project,this.active);
  const existing=new Map(this.bubbles.children.map(object=>[object.userData.id,object]));
  for(const hotspot of this.active?.hotspots||[]){
   const style=resolveBubbleStyle(this.project,this.active,hotspot),appearance=bubbleAppearance(settings,hotspot.size);
   const symbol=bubbleType(hotspot,this.project)==='object'?'view_in_ar':hotspot.kind==='page'?'info':hotspot.kind,title=bubbleLabel(hotspot,this.project,this.active);
   let object=existing.get(hotspot.id) as THREE.Mesh|undefined;
   if(object)updateBadge(object,symbol,title,appearance.glassOpacity,style);else{object=badge(symbol,title,false,'content',appearance.glassOpacity,style);this.bubbles.add(object);}
   object.position.fromArray(hotspot.position);object.userData.id=hotspot.id;object.userData.hotspot=hotspot;existing.delete(hotspot.id);
  }
  for(const object of existing.values()){if(this.selected===object){this.gizmo.detach();this.selected=undefined;}if(this.hovered===object)this.hovered=undefined;releaseUI(object);}
 }
 rebuildHotspots(){this.syncHotspots();this.rebuildMarkers();}
 frameHotspot(id:string){const object=this.bubbles.children.find(child=>child.userData.id===id);if(!object)return;this.stopFlight();this.navigator=undefined;this.thumbnailPending=undefined;this.routes.cancel();this.scene.updateMatrixWorld(true);this.overlay.updateMatrixWorld(true);const target=object.getWorldPosition(new THREE.Vector3()),offset=this.camera.getWorldPosition(new THREE.Vector3()).sub(target);if(offset.lengthSq()<.001)offset.copy(this.camera.getWorldDirection(new THREE.Vector3())).negate();const position=target.clone().add(offset.normalize().multiplyScalar(3)),matrix=new THREE.Matrix4().lookAt(position,target,new THREE.Vector3(0,1,0)),rotation=new THREE.Euler().setFromRotationMatrix(matrix,'YXZ');this.editorRadius=position.distanceTo(target);this.rig.position.copy(position);this.rig.rotation.set(0,rotation.y,0);this.camera.position.set(0,0,0);this.camera.rotation.set(rotation.x,0,0,'YXZ');this.syncWalker();this.currentViewpoint='';this.onViewpoint('');}
 rebuildMarkers(){for(const o of [...this.viewMarkers.children])releaseUI(o);this.viewMarkers.visible=false;}
 private pointerNdc(e:PointerEvent){
  if(document.pointerLockElement===this.renderer.domElement)return new THREE.Vector2();
  const b=this.renderer.domElement.getBoundingClientRect();
  return new THREE.Vector2((e.clientX-b.left)/b.width*2-1,1-(e.clientY-b.top)/b.height*2);
 }
 private pointerRay(e:PointerEvent){
  this.ray.near=0;this.ray.far=Infinity;this.ray.setFromCamera(this.pointerNdc(e),this.camera);
 }
 private controllerRay(controller:THREE.Object3D){this.ray.set(controller.getWorldPosition(new THREE.Vector3()),new THREE.Vector3(0,0,-1).applyQuaternion(controller.getWorldQuaternion(new THREE.Quaternion())));this.ray.near=0;this.ray.far=30;}
 private clearBubbleOcclusion(){this.bubbleOcclusion=new WeakMap();this.occlusionCursor=0;}
 // Every mode hides a bubble behind collision geometry, Viewpoints included: bubble
 // visibility must not depend on the mode or on how the visitor got there. A scene that
 // opened in Viewpoints fetches its collision behind the first view (`fetchCollisionAhead`).
 private get occlusionCollision(){return this.voxels;}
 private updateBubbleVisibility(object:THREE.Object3D,cameraPosition:THREE.Vector3){
  const position=object.getWorldPosition(new THREE.Vector3()),distance=position.distanceTo(cameraPosition);
  const reveal=this.editing&&object===this.selected,settings=resolveBubbleSettings(this.project,this.active);
  const appearance=bubbleAppearance(settings,object.userData.hotspot?.size,distance,reveal);
  const occlusion=settings.occlusion&&this.occlusionCollision?this.bubbleOcclusion.get(object):undefined;
  if(!reveal&&occlusion?.hidden&&occlusion.point.distanceToSquared(position)<.0001&&occlusion.eye.distanceToSquared(cameraPosition)<.25){appearance.visibility=0;appearance.interactive=false;}
  badgeVisibility(object,appearance.visibility,this.last,this.reducedMotion?.matches);return {appearance,distance};
 }
 private checkBubbleOcclusion(point:THREE.Vector3,eye:THREE.Vector3,collision=this.voxels){
  if(!collision||!this.occlusionRayBlocked(point,eye,collision))return false;
  // A marker is partially visible if any of its small surrounding probes clears
  // rough ground or an edge. Keep the extra work bounded and cached below.
  const radius=THREE.MathUtils.clamp(point.distanceTo(eye)*.02,.22,.55),side=point.clone().sub(eye).cross(new THREE.Vector3(0,1,0)).normalize().multiplyScalar(radius);
  for(const offset of [new THREE.Vector3(0,radius,0),side,side.clone().negate()])if(!this.occlusionRayBlocked(point.clone().add(offset),eye,collision))return false;
  return true;
 }
 private occlusionRayBlocked(point:THREE.Vector3,eye:THREE.Vector3,collision:VoxelCollision){
  const distance=point.distanceTo(eye),limit=bubbleOcclusionLimit(distance);if(limit<=.15)return false;
  const direction=point.clone().sub(eye).normalize(),from=eye.clone().addScaledVector(direction,.1);
  return !!collision.queryRay(from.x,from.y,from.z,direction.x,direction.y,direction.z,limit-.1);
 }
 private updateBubbleOcclusion(eye:THREE.Vector3,time:number){
  const settings=resolveBubbleSettings(this.project,this.active),collision=this.occlusionCollision;
  if(!settings.occlusion||!this.bubbles.children.length||!collision)return;
  const objects=this.bubbles.children,forward=this.camera.getWorldDirection(new THREE.Vector3()),started=performance.now();let checks=0;
  for(let scanned=0;scanned<objects.length&&checks<2&&performance.now()-started<2;scanned++){
   const object=objects[this.occlusionCursor++%objects.length];if(this.editing&&object===this.selected)continue;
   const point=object.getWorldPosition(new THREE.Vector3()),offset=point.clone().sub(eye),distance=offset.length();if(offset.dot(forward)<=0||bubbleAppearance(settings,object.userData.hotspot?.size,distance).visibility===0)continue;
   const previous=this.bubbleOcclusion.get(object);if(previous&&time-previous.at<180&&previous.eye.distanceToSquared(eye)<.0004&&previous.point.distanceToSquared(point)<.000004)continue;
   const blocked=this.checkBubbleOcclusion(point,eye,collision),same=previous&&previous.eye.distanceToSquared(eye)<.25&&previous.point.distanceToSquared(point)<.0001,blockedCount=blocked?Math.min(2,(same?previous.blockedCount:0)+1):0;
   this.bubbleOcclusion.set(object,{at:time,eye:eye.clone(),point,hidden:blockedCount>=2,blockedCount});checks++;
  }
 }
 private hitUI(controller?:THREE.XRTargetRaySpace){
  if(this.inspection.active)this.hud.updateWorldMatrix(true,true);else this.overlay.updateMatrixWorld(true);
  if(this.loadingCard.shown)return this.loadingCard.group.visible?this.ray.intersectObjects(this.loadingCard.group.children,false).find(hit=>hit.object.visible)?.object:undefined;
  if(this.atXRHome)return this.xrHome.group.visible?this.ray.intersectObjects(this.xrHome.group.children,false).find(hit=>hit.object.visible)?.object:undefined;
  const dock=this.wristDock;
  const dockHit=dock.visible&&(!this.dockHand||controller!==this.dockHand)?this.ray.intersectObjects(dock.children,false).find(hit=>hit.object.visible):undefined;
  if(this.hud.visible){
   const panelHit=this.ray.intersectObjects(this.hud.children,false).find(h=>h.object.visible&&this.xrContent.accepts(h));
   if(dockHit&&(!panelHit||dockHit.distance<panelHit.distance))return dockHit.object;
   return panelHit?.object;
  }
  if(dockHit)return dockHit.object;
  const cameraPosition=this.camera.getWorldPosition(new THREE.Vector3()),bubbles=this.bubbles.children.filter(object=>this.updateBubbleVisibility(object,cameraPosition).appearance.interactive),objects=[...bubbles,...(this.viewMarkers.visible?this.viewMarkers.children:[]),...(this.descriptionLabel?.visible?[this.descriptionLabel]:[])];
  // A bubble that is shown and interactive can be selected from wherever it
  // is seen, as with a mouse. The controller ray's 30-unit reach suits menus
  // and surfaces to stand on; a scene viewed at a larger scale, or from above,
  // has its bubbles well beyond it.
  const reach=this.ray.far;this.ray.far=Infinity;
  try{return this.ray.intersectObjects(objects,false).find(h=>h.object.visible)?.object;}finally{this.ray.far=reach;}
 }
 private highlight(object?:THREE.Object3D){this.xrHome.highlight(object);this.loadingCard.highlight(object);highlightWristDock(this.wristDock,object);for(const child of this.hud.children)if(child instanceof THREE.Mesh&&child.userData.action)(child.material as THREE.MeshBasicMaterial).color.set(child===object?(this.currentPage?'#e4e4e4':'#bfdaed'):'#ffffff');if(this.hovered!==object){this.hovered=object;this.updateCursor();}for(const root of [...this.bubbles.children,...this.viewMarkers.children])for(const c of root.children)if(c.userData.caption)c.visible=root===object||(this.editing&&root===this.selected);}
 private activate(object:THREE.Object3D){if(document.pointerLockElement===this.renderer.domElement)document.exitPointerLock();const data=object.userData;if(data.action){data.action();return;}if(data.viewpoint){this.jump(data.viewpoint);return;}const h=data.hotspot as Hotspot|undefined;if(!h)return;this.routes.cancel();if(this.editing){this.selectHotspot(h.id);this.onSelect(h.id);}else if(h.kind==='scene')void this.selectScene(h.target,h.viewpoint);else if(h.kind==='viewpoint')this.jump(h.target);else{const page=this.project?.pages.find(p=>p.id===h.target);if(page)this.openContent({...page,title:h.label});}}
 private click(e:PointerEvent){
  if(this.editing&&this.rulerClick){this.rulerClick(e);return;}
  if(this.editing&&this.pendingPick){void this.placeBubble(e);return;}
  this.pointerRay(e);
  if(this.editing&&this.viewPick){const view=this.active?.viewpoints.find(v=>v.id===this.viewPick),hit=this.mesh?this.ray.intersectObject(this.mesh)[0]:undefined;if(view&&hit){const point=this.content.worldToLocal(hit.point).toArray();this.onViewGeometry(view.id,moveViewGeometry(view,point) as Partial<Viewpoint>);this.cancelViewGeometryPick();this.onStatus('View geometry placed.');}return;}if(this.editing&&this.collisionPick){const pick=this.collisionPick;this.collisionPick=undefined;this.gizmo.enabled=true;const hit=this.mesh?this.ray.intersectObject(this.mesh)[0]:undefined;const distance=hit?this.ray.ray.origin.distanceTo(hit.point):3;this.onCollisionPlace(hit?this.content.worldToLocal(hit.point).toArray() as Vec3:this.pointInFront(),pick.type,pick.operation,distance);return;}if(this.editing&&this.selectionRequest&&!this.renderer.xr.isPresenting){
   const {pointer,width,height}=this.collisionPointer(e),layer=this.collisionSelection;
   const handle=layer.pickHandle(this.camera,pointer,width,height);
   if(handle){this.onCollisionSelect(handle.userData.collisionVolume.id);return;}
   const id=layer.pickArea(this.camera,this.ray.ray,pointer,width,height);
   if(id){this.onCollisionSelect(id);return;}
  }if(this.editing&&this.viewGeometry.group.visible){const geometryHit=this.ray.intersectObjects(this.viewGeometry.handles(),false)[0];if(geometryHit){this.attachGizmo(geometryHit.object,'translate');return;}}const hit=this.hitUI();if(hit){this.activate(hit);return;}if(this.mode==='explore'&&!this.blocked&&!this.status)this.walkTo(this.ray.ray);}
 /** Walk to what a ray points at: the route there is found at once and followed until it ends or the visitor steers. */
 walkTo(ray:THREE.Ray){
  const voxels=this.voxels;if(this.mode!=='explore'||!voxels)return;
  this.routes.cancel();this.routeStall=0;
  const feet=this.walker.position,click=clickRoute(voxels,ray.origin,ray.direction,{x:feet.x,y:feet.y,z:feet.z},this.walkCapsule());
  if(click.path)this.routes.follow(click.path);
  // a spot with nowhere to stand, or no way to it, is marked so that the click is seen to have been heard
  else if(click.point)this.routes.refuse(click.point,this.last);
 }
 private isLeftTrackedHand(controller:THREE.XRTargetRaySpace){return controller.userData.handedness==='left'&&!!(controller.userData.inputSource as XRInputSource|undefined)?.hand;}
 private canPointXR(controller:THREE.XRTargetRaySpace){return controller.visible&&(this.hudMount!=='hand'||controller.userData.handedness==='right'||this.isLeftTrackedHand(controller));}
 private stepLeftPinchTurn(){
  const drag=this.leftPinchTurn;if(!drag)return 0;
  if(!drag.controller.visible||this.teleportController||this.menuOpen||this.currentPage){this.leftPinchTurn=undefined;return 0;}
  const {x,z}=drag.controller.position,result=xrPinchTurn(drag.cos*x-drag.sin*z-drag.anchor,this.snap);
  if(result.angle){drag.anchor+=result.consumed;this.turnXR(result.angle);}
  return result.angle;
 }
 private triggerStart(controller:THREE.XRTargetRaySpace){
  if(this.xrInputSuspended)return;
  this.positionHud();this.positionWristDock();if(!this.canPointXR(controller))return;
  this.audio.unlock();this.navigator?.takeControl();this.controllerRay(controller);
  const hit=this.hitUI(controller);
  if(this.isLeftTrackedHand(controller)&&!hit){
   if(!this.menuOpen&&!this.currentPage&&!this.loading&&!this.status&&!this.blocked&&!this.preparingMode&&!this.collisionMovementBlocked&&!this.teleportController){
    const yaw=this.xrLocalYaw??0,cos=Math.cos(yaw),sin=Math.sin(yaw),{x,z}=controller.position;
    this.leftPinchTurn={controller,cos,sin,anchor:cos*x-sin*z};
   }
   return;
  }
  this.held.set(controller,{target:hit||null,ray:this.ray.ray.clone()});
  if(!hit&&!this.atXRHome&&!this.menuOpen&&this.mode!=='jumps'&&!this.loading&&!this.status&&!this.blocked&&!this.collisionMovementBlocked){if(this.teleportController&&this.teleportController!==controller)this.cancelTeleport();this.teleportController=controller;this.comfortShield.reset();this.updateTeleport();}
 }
 private triggerEnd(controller:THREE.XRTargetRaySpace){
  if(this.leftPinchTurn?.controller===controller)this.leftPinchTurn=undefined;
  this.positionHud();this.positionWristDock();
  const press=this.held.get(controller);this.held.delete(controller);
  if(!this.xrInputSuspended&&this.canPointXR(controller)&&press){
   this.controllerRay(controller);const target=press.target,hit=this.hitUI(controller);
   if(target&&(target===hit||!hit&&this.releasedNearPageBubble(target,press.ray)))this.activate(target);
   else if(!target&&this.teleportController===controller&&!this.status){
    this.updateTeleport();
    const feet=this.teleportPoint,head=this.teleportHead;
    if(feet||head){
     this.routes.cancel();
     if(feet)this.placeFeet(feet);
     else{this.stopFlight();this.navigator=undefined;this.lastSafeHead=undefined;this.rig.position.add(head!.clone().sub(this.trackedHeadPosition()));this.syncWalker();}
     this.currentViewpoint='';this.onViewpoint('');this.fadeUntil=performance.now()+220;this.adaptiveRelocated=true;
    }
   }
  }
  if(this.teleportController===controller)this.cancelTeleport();
 }
 private releasedNearPageBubble(target:THREE.Object3D,press:THREE.Ray){
  if(this.hud.visible||target.parent!==this.bubbles||target.userData.hotspot?.kind!=='page')return false;
  const ray=this.ray.ray;
  if(press.direction.dot(ray.direction)<BUBBLE_RELEASE_DIRECTION||press.origin.distanceToSquared(ray.origin)>(.1*this.xrUnit)**2)return false;
  return this.updateBubbleVisibility(target,this.trackedHeadPosition()).appearance.interactive;
 }
 /**
  * Aim the teleport from the controller whose trigger is held, and show where it lands.
  * The pointer is a thrown arc, which comes down onto the floor wherever it is aimed.
  * Walking lands on a place to stand; Free fly lands the head clear of the surface.
  */
 private updateTeleport(time=performance.now()){
  const controller=this.teleportController;
  if(!controller||this.mode==='jumps')return;
  if(!controller.visible){this.held.delete(controller);this.cancelTeleport();return;}
  this.controllerRay(controller);
  if(this.xrInputSuspended||this.blocked||this.loading||this.status||this.menuOpen||this.collisionMovementBlocked||this.hitUI(controller)){this.hideTeleport();return;}
  const origin=this.ray.ray.origin,direction=this.ray.ray.direction,unit=this.xrUnit,voxels=this.voxels;
  const headHeight=this.trackedHeadPosition().y-this.rig.position.y;
  if(this.mode==='explore'){
   if(!voxels){this.hideTeleport();return;}
   const arc=walkTeleportArc(voxels,origin,direction,this.walkCapsule(false),unit);
   // the tracked head may stand taller than the walking capsule
   const valid=arc.valid&&sphereFits(voxels,arc.target.x,arc.target.y+headHeight,arc.target.z,this.xrHeadRadius);
   this.showTeleport(arc.points,arc.count,arc.hit?(valid?arc.target:arc.surface):undefined,valid);
   this.teleportPoint=valid?new THREE.Vector3(arc.target.x,arc.target.y,arc.target.z):undefined;this.teleportHead=undefined;
   return;
  }
  if(voxels){
   const arc=flyTeleportArc(voxels,origin,direction,{radius:this.flyRadius,height:headHeight},unit);
   this.showTeleport(arc.points,arc.count,arc.hit?arc.surface:undefined,arc.valid);
   this.teleportHead=arc.valid?new THREE.Vector3(arc.target.x,arc.target.y,arc.target.z):undefined;this.teleportPoint=undefined;
   return;
  }
  // Free fly in a scene without collision: the splats are the only surface there is. Their
  // ray test visits every pick point, so the arc is tested in longer chords, a few times a
  // second, and what it found is kept in between.
  const mesh=this.mesh;if(!mesh){this.hideTeleport();return;}
  if(time-this.aimTime<60&&this.teleportLine.visible)return;
  this.aimTime=time;
  const from=origin.clone(),aim=direction.clone(),ray=this.ray;
  const arc=traceTeleportArc((start,along,length)=>{ray.ray.origin.set(start.x,start.y,start.z);ray.ray.direction.set(along.x,along.y,along.z);ray.near=0;ray.far=length;return ray.intersectObject(mesh)[0]?.point;},from,aim,unit,SPLAT_ARC_STRIDE);
  this.controllerRay(controller);
  this.showTeleport(arc.points,arc.count,arc.hit||undefined,!!arc.hit);
  // as if standing on the spot, at the height the head is tracked at
  this.teleportHead=arc.hit?new THREE.Vector3(arc.hit.x,arc.hit.y+headHeight,arc.hit.z):undefined;this.teleportPoint=undefined;
 }
 /** Draw the arc and, where it met a surface, the ring: green where the visitor can go, red where not. */
 private showTeleport(points:Float32Array,count:number,ring:Point3|undefined,valid:boolean){
  const line=this.teleportLine,position=line.geometry.getAttribute('position') as THREE.BufferAttribute,colour=valid?TELEPORT_VALID:TELEPORT_INVALID,unit=this.xrUnit;
  (position.array as Float32Array).set(points.subarray(0,count*3));position.needsUpdate=true;line.geometry.setDrawRange(0,count);
  (line.material as THREE.LineBasicMaterial).color.set(colour);line.visible=count>1;
  this.teleportRing.visible=!!ring;
  if(ring){this.teleportRing.position.set(ring.x,ring.y+.04*unit,ring.z);this.teleportRing.scale.setScalar(unit);(this.teleportRing.material as THREE.MeshBasicMaterial).color.set(colour);}
 }
 private hideTeleport(){this.teleportPoint=undefined;this.teleportHead=undefined;this.teleportRing.visible=false;this.teleportLine.visible=false;}
 private cancelTeleport(){this.teleportController=undefined;this.hideTeleport();}
 private setXRSessionIssue(issue:XRSessionIssue|null){
  if(this.dead||issue===this.currentXRSessionIssue)return;
  this.currentXRSessionIssue=issue;
  if(issue)this.latestXRSessionError=issue;
  this.onXRSessionIssue(issue);
  if(this.renderer.xr.isPresenting){if(issue)this.menuOpen=true;this.refreshHud(!!issue);}
 }
 private reportXRSessionError(phase:XRSessionIssue['phase'],error:unknown){
  const original=error as {name?:unknown;code?:unknown}|null|undefined;
  const name=typeof original?.name==='string'?original.name:'Error';
  const code=typeof original?.code==='number'||typeof original?.code==='string'?original.code:undefined;
  let message='The browser couldn’t start VR. Try again or continue the tour in your browser.';
  if(phase==='exit')message='VR didn’t close. Try exiting VR again.';
  else if(phase==='request'&&name==='NotSupportedError')message='The browser couldn’t start VR. Check room tracking on your headset and make sure your browser supports immersive VR.';
  else if(phase==='support')message='Immersive VR is unavailable with the current browser or graphics setup.';
  this.setXRSessionIssue({action:phase==='exit'?'exit':'enter',phase,message,name,code,detail:String(error)});
 }
 dismissXRSessionIssue(){this.setXRSessionIssue(null);}
 retryXRSession(){return this.currentXRSessionIssue?.action==='exit'?this.exitXR():this.enterXR();}
 private async exitXR(){
  const session=this.renderer.xr.getSession();
  if(this.dead||this.requestedXRExit)return false;
  if(!session){if(this.currentXRSessionIssue?.action==='exit')this.dismissXRSessionIssue();return false;}
  this.requestedXRExit=true;
  try{await session.end();this.dismissXRSessionIssue();return true;}
  catch(error){this.requestedXRExit=false;this.wristNavigation.reset();this.reportXRSessionError('exit',error);return false;}
 }
 async enterXR(){
  if(this.dead||this.enteringXR||this.renderer.xr.isPresenting)return false;
  this.enteringXR=true;
  let phase:XRSessionIssue['phase']='support';
  try{
   const xr=navigator.xr;
   if(!xr||!await xr.isSessionSupported('immersive-vr'))throw new Error('WebXR immersive VR is unavailable in this browser.');
   if(this.dead)return false;
   const gpu=this.backend.stats.backend==='webgpu';
   if(gpu&&!('XRGPUBinding' in globalThis))throw new Error('This browser does not expose XRGPUBinding for the WebGPU renderer.');
   this.renderer.xr.setFramebufferScaleFactor(radixPerformanceSettings(this.performanceSettings).xrResolutionScale);
   phase='request';
   const session=await xr.requestSession('immersive-vr',gpu?{requiredFeatures:['webgpu','local-floor'],optionalFeatures:['hand-tracking']}:{optionalFeatures:['local-floor','hand-tracking']});
   if(this.dead){await session.end().catch(()=>{});return false;}
   phase='initialize';
   try{await this.renderer.xr.setSession(session);}
   catch(error){await session.end().catch(()=>{});throw error;}
   return true;
  }catch(error){this.reportXRSessionError(phase,error);return false;}
  finally{this.enteringXR=false;}
 }
 private heldMenuButtons=new WeakSet<XRInputSource>();
 private pollMenuButton(allowToggle:boolean){
  for(const source of this.renderer.xr.getSession()?.inputSources||[]){
   const buttons=source.gamepad?.buttons;
   // Quest Touch Plus exposes the physical left Menu button here; shorter gamepads do not.
   if(source.handedness!=='left'||source.hand||source.targetRayMode!=='tracked-pointer'||!buttons||buttons.length<=12||!buttons[12]?.pressed){
    this.heldMenuButtons.delete(source);continue;
   }
   if(this.heldMenuButtons.has(source))continue;
   this.heldMenuButtons.add(source);
   if(allowToggle)this.toggleMenu();
  }
 }
 private gripMenu(controller:THREE.XRTargetRaySpace){
  if(controller.visible)this.toggleMenu();
 }
 private resetWristNavigation(){
  ++this.wristSelection;
  this.wristNavigation.reset();this.menuReturnPage=undefined;
 }
 private dismissWristMenu(){
  this.resetWristNavigation();this.menuOpen=false;
  this.held.clear();this.suspendXRSticks();this.refreshHud();
 }
 toggleMenu(){
  // At the home the grip and the menu button bring the panel in front of the visitor (plan T5).
  if(this.atXRHome&&!this.xrInputSuspended&&!this.loading){this.xrHomeAttached.restart();return;}
  if(this.xrInputSuspended||this.loading||this.atXRHome)return;
  if(this.menuOpen&&!this.currentPage){this.dismissWristMenu();return;}
  this.openWristMenu();
 }
 private openWristMenu(){
  if(this.xrInputSuspended||this.loading||this.atXRHome)return;
  const page=this.currentPage,resume=page||this.menuReturnPage;
  this.resetWristNavigation();this.menuReturnPage=resume;
  if(page){this.stopObjectInspection();this.xrContent.detach();this.currentPage=null;}
  this.menuOpen=true;this.leftPinchTurn=undefined;this.held.clear();this.cancelTeleport();this.routes.cancel();this.refreshHud(true);
 }
 closeContent(id?:string){if(id&&this.currentPage?.id!==id)return;this.stopObjectInspection();this.currentPage=null;this.dismissWristMenu();}
 private selectWristView(id:string){
  if(this.mode==='jumps')this.jump(id);
  else if(this.active?.modes.includes('jumps')){
   // The normal mode switch reads the remembered view. Set the clicked destination
   // first so no intermediate camera move or audio track plays on the way there.
   this.lastViewpoints.set(this.active.id,id);
   this.setMode('jumps');
  }
  this.closeContent();
 }
 private async selectWristMode(mode:Mode){
  const selection=++this.wristSelection,menu=this.wristNavigation;
  menu.pending=mode;menu.problem='';
  try{
   this.setMode(mode);
   if(this.preparingMode){this.refreshHud();await this.modeTransition;}
   if(this.wristSelection!==selection)return;
   menu.pending=undefined;
   if(this.mode===mode&&!this.navigationFailure){this.closeContent();return;}
  }catch(error){
   if(this.wristSelection!==selection)return;
   menu.pending=undefined;menu.problem=String(error);
  }
  this.refreshHud();
 }
 private showWristNavigation(){
  const resume=this.menuReturnPage;
  const model=this.wristNavigation.model(this,this.status||this.currentXRSessionIssue?.message||'',{
   refresh:()=>this.refreshHud(),close:()=>this.dismissWristMenu(),
   selectScene:id=>{this.dismissWristMenu();void this.selectScene(id);},
   retryScene:()=>{const dest=this.pendingDestination;if(dest){this.dismissWristMenu();void this.selectScene(dest.id,dest.viewpoint);}},
   resume:resume?()=>this.openContent(resume):undefined,
   home:()=>this.returnToXRHome(),
    exit:async()=>{await this.exitXR();}
  },!this.status&&this.currentXRSessionIssue?'xr':this.statusScope);
  createWristPanel(this.hud,model);
 }
 private positionHud(reposition=false){
  const left=this.controllers.find(hand=>hand.visible&&hand.userData.handedness==='left');
  const right=this.controllers.find(hand=>hand.visible&&hand.userData.handedness==='right');
  const mount:HudMount|undefined=!this.hud.visible?undefined:left&&right?'hand':'fallback';
  const changed=mount!==this.hudMount;
  if(changed){this.held.clear();this.hudMount=mount;}
  this.xrIndicators.renderOrder=mount?2:0;
  if(!mount)return;
  const content=!!this.currentPage;
  const unit=this.xrUnit;
  if(mount==='hand'){
   this.hud.scale.setScalar((content?XR_CONTENT_CARD.scale:.18)*unit);
   // positionWristDock places both surfaces together after the content is measured.
  }else{
   this.hud.scale.setScalar((content?.42:.6)*unit);
   if(!reposition&&!changed)return;
   const head=this.camera,direction=head.getWorldDirection(new THREE.Vector3());
   if(content){
    // A tracked controller can point at the fallback when the wrist mount
    // cannot be used, including while the visitor is looking up or down.
    this.hud.position.copy(this.trackedHeadPosition()).addScaledVector(direction,unit);
    if(this.inspection.active)this.hud.position.addScaledVector(new THREE.Vector3(1,0,0).applyQuaternion(head.getWorldQuaternion(new THREE.Quaternion())),-.43*unit);
    this.hud.quaternion.copy(head.getWorldQuaternion(new THREE.Quaternion()));
   }else{
    const position=this.trackedHeadPosition();
    direction.y=0;if(direction.lengthSq()<.01)direction.set(0,0,-1);direction.normalize();
    this.hud.position.copy(position).addScaledVector(direction,1.75*unit);this.hud.position.y-=.12*unit;
    this.hud.lookAt(position.x,this.hud.position.y,position.z);
   }
  }
  this.hud.updateWorldMatrix(true,true);
 }
 refreshHud(reposition=false){
  for(const c of [...this.hud.children])releaseUI(c);
  if(!this.currentPage&&!this.menuReturnPage)this.xrContent.reset();
  this.hud.visible=this.renderer.xr.isPresenting&&this.menuOpen&&!this.loading;
  this.readingShade.visible=this.hud.visible&&!!this.currentPage&&!this.loading;
  this.positionHud(reposition);
  if(!this.hud.visible){this.positionWristDock();return;}

  if(this.currentPage&&!this.loading){
   this.xrContent.render(this.hud,this.currentPage,this.base,()=>this.refreshHud(),{close:()=>this.closeContent(),menu:()=>this.toggleMenu(),openScene:link=>this.followSceneLink(link)},this.project?.appearance?.glassShade,this.inspection.active?{controls:this.objectInspection,status:this.getObjectInspectionStatus(),retry:()=>this.retryObjectInspection()}:undefined,this.project?.appearance?.glassTint);
   this.positionWristDock();return;
  }
   this.showWristNavigation();this.positionWristDock();

 }
 private positionWristDock(){
  const dock=this.wristDock;
  const left=this.controllers.find(c=>c.visible&&c.userData.handedness==='left');
  const right=this.controllers.find(c=>c.visible&&c.userData.handedness==='right');
  const mountHand=left&&right?left:undefined;
  if(this.dockHand!==mountHand){this.dockHand=mountHand;this.held.clear();}
  dock.visible=this.renderer.xr.isPresenting&&!this.xrInputSuspended&&!this.loading&&!this.atXRHome&&!!(left||right);
  if(!dock.visible)return;
  this.shortcuts.sync(this,this.menuOpen&&!this.currentPage,this.wristNavigation.pending,this.wristNavigation.problem,!!(this.status||this.currentXRSessionIssue),this.shortcutActions);
  const unit=this.xrUnit,head=this.camera.getWorldPosition(this.dockHead);
  if(this.hud.visible&&!this.dockHand){
   // Lay out the dock below the actual reader, including expanded portrait photos.
   const backing=this.hud.children.find(c=>c.userData.blocks) as THREE.Mesh<THREE.PlaneGeometry>|undefined;
   const bottom=backing?backing.position.y-backing.geometry.parameters.height/2:-1.1;
   dock.scale.setScalar(this.hud.scale.x*.79);
   dock.position.copy(this.hud.position).add(this.dockOffset.set(0,bottom*this.hud.scale.y-this.shortcuts.height*dock.scale.y/2-.012*unit,0).applyQuaternion(this.hud.quaternion));
   dock.quaternion.copy(this.hud.quaternion);
  }else{
   const rotation=this.camera.getWorldQuaternion(this.dockRotation);
   dock.scale.setScalar(.135*unit);
   if(this.dockHand){
    // Use the reader's original comfortable reference point for the whole wrist.
    // The selector has a fixed offset from that point even as its view list pages.
    this.dockHand.getWorldPosition(dock.position);
    dock.position.add(this.dockOffset.set(.095,.16,-.04).multiplyScalar(unit).applyQuaternion(rotation));
    const delta=this.dockOffset.copy(dock.position).sub(head);
    if(delta.lengthSq()<(.35*unit)**2){
     if(delta.lengthSq()<1e-8)delta.set(0,0,-1).applyQuaternion(rotation);
     dock.position.copy(head).addScaledVector(delta.normalize(),.35*unit);
    }
    dock.lookAt(head);
    const selectorY=dock.userData.selectorY as number;
    const drop=.265*unit+selectorY*dock.scale.y;
    if(this.hud.visible){
     const card=this.hud.children.find(c=>c.userData.blocks) as THREE.Mesh<THREE.PlaneGeometry>|undefined;
     const bottom=card?card.position.y-card.geometry.parameters.height/2:-1.1;
     const extraHeight=Math.max(0,this.shortcuts.height*dock.scale.y/2+.012*unit-bottom*this.hud.scale.y-drop);
     this.hud.quaternion.copy(dock.quaternion);
     this.hud.position.copy(dock.position).add(this.dockOffset.set(0,extraHeight,0).applyQuaternion(dock.quaternion));
     this.hud.updateWorldMatrix(true,true);
    }
    dock.position.add(this.dockOffset.set(0,-drop,0).applyQuaternion(dock.quaternion));
   }else{
    // A lone hand must be able to aim at the controls without moving their target.
    dock.position.copy(head).add(this.dockOffset.set(left ? .27 : -.27,-.20,-.65).multiplyScalar(unit).applyQuaternion(rotation));
    dock.lookAt(head);
   }
  }
  dock.updateWorldMatrix(true,true);
 }
 private updateXRIndicators(cameraPosition:THREE.Vector3,time:number){
  this.positionWristDock();
  let hover:THREE.Object3D|undefined;
  for(const controller of this.controllers){
   const line=controller.userData.rayLine as THREE.Line,tip=controller.userData.tip as THREE.Mesh;
   if(!this.canPointXR(controller)){line.visible=false;tip.visible=false;this.held.delete(controller);if(this.teleportController===controller)this.cancelTeleport();continue;}
   /* the arc stands in for the pointer while it is shown */line.visible=controller!==this.teleportController||!this.teleportLine.visible;line.position.copy(controller.getWorldPosition(new THREE.Vector3()));line.quaternion.copy(controller.getWorldQuaternion(new THREE.Quaternion()));
   this.controllerRay(controller);const target=this.hitUI(controller),hit=target?this.ray.intersectObject(target,false)[0]:undefined;
   tip.visible=!!hit;if(hit){tip.position.copy(hit.point);tip.scale.setScalar(Math.max(.6*this.xrUnit,hit.distance*.45));}
   line.scale.z=(hit?.distance||3*this.xrUnit)/12;
   (line.material as THREE.LineBasicMaterial).color.set(target?.userData.action||target?.userData.hotspot?'#80b7d4':'#bdcbd1');hover=target||hover;
  }
  this.highlight(hover);if(this.teleportController)this.updateTeleport(time);
 }
 private updateXRContentScroll(dt:number){
  if(!this.currentPage||this.loading||!this.hud.visible||!this.xrContent.extent)return;
  const right=this.controllers.find(controller=>controller.userData.handedness==='right'&&this.canPointXR(controller));
  const source=right&&Array.from(this.renderer.xr.getSession()?.inputSources||[]).find(input=>input.handedness==='right'&&input.gamepad);
  const [,scroll]=stick(source?.gamepad?.axes||[]);
  if(right&&Math.abs(scroll)>.2){
   const card=this.hud.children.find(child=>child.userData.contentCard);
   this.controllerRay(right);
   if(card&&this.ray.intersectObject(card,false).length){this.xrContent.scroll(scroll*dt*1.7);return;}
  }
  for(const {target} of this.held.values())if(target?.parent===this.hud&&target.userData.contentScroll)this.xrContent.scroll(target.userData.contentScroll*dt*1.1);
 }
 private resetHeadSafety(){this.lastSafeHead=undefined;}
 private watchHeadSafetyTracking(){
  this.headSafetyTrackingCleanup?.();this.resetHeadSafety();const session=this.renderer.xr.getSession();if(!session||typeof session.addEventListener!=='function')return;
  const space=this.renderer.xr.getReferenceSpace(),reset=()=>{this.comfortShield.reset();this.resetHeadSafety();this.suspendXRSticks();this.interruptFrameObservation();};
  const cleanup=()=>{session.removeEventListener('visibilitychange',reset);session.removeEventListener('end',cleanup);space?.removeEventListener('reset',reset);this.comfortShield.reset();this.resetHeadSafety();if(this.headSafetyTrackingCleanup===cleanup)this.headSafetyTrackingCleanup=undefined;};
  session.addEventListener('visibilitychange',reset);session.addEventListener('end',cleanup,{once:true});space?.addEventListener('reset',reset);this.headSafetyTrackingCleanup=cleanup;
 }
 private headFadeOpacity(position:THREE.Vector3){
  const voxels=this.voxels;if(!voxels)return 0;
  const rig=this.rig;rig.updateWorldMatrix(true,false);
  // The head inside geometry (or outside the collision area, which is solid) blacks the view out.
  let blocked=!sphereFits(voxels,position.x,position.y,position.z,this.xrHeadRadius);
  // A head that has passed right through a thin surface is clear again but on the wrong side.
  // The sweep belongs to the current rig, never the historical world-space chord of a route,
  // turn, teleport or relocation: those forget the last safe position.
  if(!blocked&&this.lastSafeHead){
   const from=this.lastSafeHead.clone().applyMatrix4(rig.matrixWorld),delta=position.clone().sub(from),length=delta.length();
   if(length>1e-4)blocked=!!voxels.queryRay(from.x,from.y,from.z,delta.x/length,delta.y/length,delta.z/length,length);
  }
  // Retain a real physical crossing until the visitor retreats.
  if(!blocked)this.lastSafeHead=rig.worldToLocal(position.clone());return blocked?.95:0;
 }
 private clearCollisionHint(){
  this.collisionHint.reset();
  if(this.hintMesh)this.hintMesh.visible=false;
 }
 private updateCollisionHint(time:number,motion:ManualMotion|undefined,head:THREE.Vector3){
  const show=this.collisionHint.update(time,motion,this.voxels,this.mesh,this.loadedInfo?.studio?.options?.sceneType==='open');
  if(!show||!this.voxels){if(this.hintMesh)this.hintMesh.visible=false;return;}
  if(!this.hintMesh){this.hintMesh=new CollisionHintMesh();this.overlay.add(this.hintMesh);}
  this.hintMesh.show(this.collisionHint,this.voxels,head,this.mode==='explore');
 }
 private frame(time:number,xrFrame?:XRFrame){
  // Three's animation-loop bootstrap has no timestamp. Wait for its first
  // actual frame rather than poisoning timing after entering/leaving XR.
  if(!Number.isFinite(time)){this.interruptFrameObservation();return;}
  if(this.homeVisible&&!this.renderer.xr.isPresenting){this.last=time;return;}
  const sampleMs=time-this.last;
  const dt=Math.min(.05,(time-this.last)/1000||.016);this.frameMs=this.frameMs*.9+Math.max(1,time-this.last)*.1;this.last=time;const xr=this.renderer.xr.isPresenting,suspended=this.xrInputSuspended;if(suspended){this.leftPinchTurn=undefined;this.resetHeadSafety();this.keys.clear();this.pointerMove.set(0,0,0);this.jumpRequested=false;this.held.clear();this.routes.cancel();this.stopFlight();this.cancelTeleport();}
  if(xr&&xrFrame){
   const space=this.renderer.xr.getReferenceSpace();
   const pose=space?xrFrame.getViewerPose(space):null;
   if(space&&!pose){
    this.pollMenuButton(false);
    this.leftPinchTurn=undefined;
    this.comfortShield.reset();
    this.suspendXRSticks();
    this.interruptFrameObservation();
    this.resetHeadSafety();this.held.clear();if(this.teleportController)this.cancelTeleport();
    this.fade.visible=false;(this.fade.material as THREE.MeshBasicMaterial).opacity=0;
    return;
   }
   if(pose&&!suspended){this.sampleXRHeading(pose);this.noteXRHead(pose);}
  }
  if(xr)this.pollMenuButton(!suspended);
  if(this.inspection.active){
   if(!this.currentPage)this.stopObjectInspection();
   else{
   this.comfortShield.reset();
    if(xr){
     this.rig.updateMatrixWorld(true);this.renderer.xr.updateCamera(this.camera);
     const views=this.renderer.xr.getCamera();if(views.isArrayCamera)rigidXRViews(views);
     const head=this.trackedHeadPosition(),rotation=this.camera.getWorldQuaternion(this.inspectorRotation);
     this.positionHud(this.menuRecenterFrames>0&&--this.menuRecenterFrames===0);
     if(!suspended)this.updateXRContentScroll(dt);
     this.updateXRIndicators(head,time);
     this.backend.renderFrame(()=>this.withOverlay(this.inspection.scene,this.inspectionOverlay,()=>
      this.inspection.render(time,0,0,{camera:this.camera,head,rotation,unit:this.xrUnit})));
    }else if(this.viewport)this.inspection.render(time,this.viewport.clientWidth,this.viewport.clientHeight);
    return;
   }
  }
  const activeSticks=xr&&!suspended?this.activeXRSticks():[];
  this.syncXRScale();this.rig.updateMatrixWorld(true);if(xr){this.renderer.xr.updateCamera(this.camera);const views=this.renderer.xr.getCamera();if(views.isArrayCamera)rigidXRViews(views);}const cam=this.camera;
  const measureComfortMotion=xr&&this.xrComfortShield&&dt>0;
  let hintMotion:ManualMotion|undefined;
  let x=this.touch.x,z=this.touch.y,y=this.touchLift,turn=0,comfortSpeed=0,comfortAngularSpeed=0;
  if(!suspended&&!this.blocked&&!this.firstDisplay&&!this.loading&&!this.preparingMode&&!this.collisionMovementBlocked&&!this.gizmo.dragging&&!(xr&&this.menuOpen)&&!(xr&&this.atXRHome)){
   const keyboard=keyboardMotion(this.keys,this.mode);x+=keyboard.x;z+=keyboard.z;y+=keyboard.lift;
   if(xr){
    const handRotation=this.stepLeftPinchTurn();if(measureComfortMotion&&!this.snap)comfortAngularSpeed=Math.abs(handRotation/dt);
    const motion=xrMotion(activeSticks,this.mode,this.swapSticks);x+=motion.strafe;z+=motion.forward;y+=motion.lift;turn=motion.turn;
    if(this.snap){if(Math.abs(turn)>.6&&this.turnReady){this.turnXR(-Math.sign(turn)*Math.PI/6);this.turnReady=false;}if(Math.abs(turn)<.2)this.turnReady=true;}
    else{const rate=-turn*1.5;this.turnXR(rate*dt);if(measureComfortMotion)comfortAngularSpeed=Math.max(comfortAngularSpeed,Math.abs(rate));}
   }
   if(this.mode==='jumps'&&!this.editing&&!this.navigator&&!xr&&!this.flight&&(x||z||y)){
    // A fixed arrival in a Viewpoints-only scene still allows keyboard look.
    const look=lookRotation(this.rig.rotation.y,this.camera.rotation.x,-x*dt*180,-(z-y)*dt*180,false);
    this.rig.rotation.y=look.yaw;this.camera.rotation.x=look.pitch;
   }
   if(this.mode==='jumps'&&!this.editing&&this.navigator){
    if(Math.abs(x)+Math.abs(z)+Math.abs(y)>.01){
     if(measureComfortMotion)this.comfortPosition.copy(this.rig.position);
     this.steerView(this.navigator.drag(-x*dt*(xr?60:180),-(z-y)*dt*(xr?60:180)));
     if(measureComfortMotion)comfortSpeed=this.comfortTranslationSpeed(dt);
    }else if(!xr&&!this.currentPage&&!this.flight){const pose=this.navigator.animate(dt);if(pose)this.applyViewPose(pose);}
   }
   const manual=Math.abs(x)+Math.abs(z)+Math.abs(y)>.01||this.pointerMove.lengthSq()>0;if(manual){this.routes.cancel();if(!(this.mode==='jumps'&&!this.editing&&this.navigator))this.stopFlight();this.navigator?.takeControl();}
   if((this.mode!=='jumps'||this.editing)&&!this.status&&!this.flight){
    if(this.mode==='explore')this.updateCrouch(this.touchCrouch||keyboard.crouch);
    const orientation=cam.getWorldQuaternion(new THREE.Quaternion());
    const forward=new THREE.Vector3(0,0,-1).applyQuaternion(orientation),right=new THREE.Vector3(1,0,0).applyQuaternion(orientation);
    // Walking and headset locomotion stay level; desktop flight follows the view.
    if(this.mode==='explore'||xr){forward.y=0;right.y=0;forward.normalize();right.normalize();}
    const direction=right.multiplyScalar(x).addScaledVector(forward,-z).add(new THREE.Vector3(0,y,0));if(direction.length()>1)direction.normalize();
    const pace=this.speed*(this.mode==='explore'&&this.crouched?.55:1),move=direction.clone().multiplyScalar(pace*dt).add(this.pointerMove);
    // A route is followed only while the visitor does not steer.
    let routeVelocity:THREE.Vector3|undefined;
    if(this.mode==='explore'&&!manual){
     const feet=this.walker.position,toward=this.routes.direction(feet);
     if(toward){
      if(!xr&&this.routes.followView)this.rig.rotation.y=pathYaw(this.rig.rotation.y,toward.x,toward.z,dt);
      // full pace along the route, easing off over its last stretch so as to stop on the spot
      const ahead=this.routes.remaining(feet),arrival=Math.sqrt(2*Math.max(1,this.speed)*6*Math.max(0,ahead-.08));
      routeVelocity=toward.normalize().multiplyScalar(Math.min(pace,arrival));
     }
    }
    if((manual||routeVelocity||move.lengthSq()>.000001)&&this.currentViewpoint){
     // Leaving a viewpoint in a headset places the visitor for the mode first, which also ends any route.
     if(xr){const previous=this.currentViewpoint;this.setMode(this.mode,true,false,true);routeVelocity=undefined;if(this.currentViewpoint===previous){move.set(0,0,0);direction.set(0,0,0);}}
     else{this.currentViewpoint='';this.onViewpoint('');}
    }
    // Start after any viewpoint relocation or scale adjustment, and use actual rig motion after collision.
    if(measureComfortMotion)this.comfortPosition.copy(this.rig.position);
    if(this.mode!=='explore'){
     // Free fly stops at collision for a visitor. An author flies anywhere, to work on places outside the collision area.
     const voxels=this.mode==='fly'&&!this.editing?this.voxels:undefined;
     if(voxels&&move.lengthSq()>0){
      // The sphere is the camera, wherever head tracking has it this frame.
      const eye=this.trackedHeadPosition(),flyer=this.flyer;
      if(flyer.collision!==voxels)flyer.collision=voxels;
      flyer.radius=this.flyRadius;flyer.teleport(eye.x,eye.y,eye.z);
      const reached=flyer.move(move.x,move.y,move.z);
      if(!flyer.held&&direction.lengthSq()>0){
       const push=new THREE.Vector3().copy(reached).sub(eye).sub(move);
       hintMotion={direction,push,position:reached,radius:flyer.radius};
      }
      this.rig.position.x+=reached.x-eye.x;this.rig.position.y+=reached.y-eye.y;this.rig.position.z+=reached.z-eye.z;
     }else this.rig.position.add(move);
    }else{
     const walker=this.walker,nudge=this.walkNudge;
     // The walker takes a velocity. Keys and sticks give one; a wheel notch or a drag asks for a
     // displacement, which is handed over as velocity over about a third of a second.
     nudge.x+=this.pointerMove.x;nudge.y+=this.pointerMove.z;
     const rate=Math.min(1/dt,WALK_NUDGE_RATE);
     let wantX=direction.x*pace+nudge.x*rate,wantZ=direction.z*pace+nudge.y*rate;
     nudge.multiplyScalar(1-rate*dt);if(nudge.lengthSq()<1e-8)nudge.set(0,0);
     if(routeVelocity){wantX=routeVelocity.x;wantZ=routeVelocity.z;}
     const fromX=walker.position.x,fromY=walker.position.y,fromZ=walker.position.z;
     walker.update(dt,{moveX:wantX,moveZ:wantZ,jump:this.jumpRequested});this.jumpRequested=false;
     const feet=walker.position,stepX=feet.x-fromX,stepZ=feet.z-fromZ;
     // Only held keys or a deflected stick count. Coasting, wheel nudges
     // and automatic routes can still move the walker after input stops.
     const contact=walker.wallContact;
     if(!this.editing&&!routeVelocity&&walker.grounded&&!walker.held&&direction.lengthSq()>0&&(contact.nx||contact.nz)){
      const push=new THREE.Vector3(contact.nx,0,contact.nz);
      hintMotion={direction,push,position:contact,radius:walker.options.radius,height:walker.options.height};
     }
     this.rig.position.x+=stepX;this.rig.position.z+=stepZ;
     // On the desktop the eye rides the walker, whose spring already evens out steps and rough
     // floor. In a headset the rig's floor follows the feet and the head is where it is tracked.
     if(xr)this.rig.position.y+=feet.y-fromY;else this.rig.position.y=feet.y+this.walkEyeHeight;
     // A route that makes no headway for two seconds is given up.
     if(this.routes.active&&Math.hypot(wantX,wantZ)>.1&&Math.hypot(stepX,stepZ)<.03*dt)this.routeStall+=dt;else this.routeStall=0;
     if(this.routeStall>2)this.routes.cancel();
     // Below the collision area there is nothing to land on: start again from the walking start.
     if(!this.editing&&this.voxels&&feet.y<this.voxels.gridMinY-2&&this.active)this.setMode('explore',true);
    }
    if(measureComfortMotion)comfortSpeed=this.comfortTranslationSpeed(dt);
   }
  }
  if(xr&&!suspended&&this.atXRHome)this.stepXRHome(dt,activeSticks);
  if(this.mode!=='explore'||this.blocked||this.collisionMovementBlocked||this.gizmo.dragging||this.status||this.flight||xr&&this.menuOpen)this.haltWalker();
  if(this.pointerCaptured&&(this.blocked||this.editing||xr||this.mode==='jumps'))document.exitPointerLock();this.pointerMove.set(0,0,0);
  if(this.flight&&!this.blocked&&!this.collisionMovementBlocked){
   // A flight is timed on the clock the frames are given, from the first frame that moves it. Started
   // from performance.now() it would stand still or jump to its end whenever that clock is not the frames' own.
   const f=this.flight;f.start??=time;const t=THREE.MathUtils.clamp((time-f.start)/f.duration,0,1),ease=t*t*(3-2*t);
   if(measureComfortMotion){this.comfortPosition.copy(this.rig.position);this.comfortRotation.copy(this.rig.quaternion);}
   this.rig.position.lerpVectors(f.from,f.to,ease);this.rig.quaternion.slerpQuaternions(f.fromYaw,f.toYaw,ease);
   if(measureComfortMotion){
    comfortSpeed=this.comfortTranslationSpeed(dt);
    comfortAngularSpeed=Math.max(comfortAngularSpeed,this.comfortRotation.angleTo(this.rig.quaternion)/dt);
   }
   if(!xr)this.camera.rotation.x=THREE.MathUtils.lerp(f.pitch,f.targetPitch,ease);
   if(t===1){this.flight=undefined;this.lastSafeHead=undefined;this.syncWalker();}
  }
  this.scene.updateMatrixWorld(true);if(xr){this.renderer.xr.updateCamera(this.camera);const views=this.renderer.xr.getCamera();if(views.isArrayCamera)rigidXRViews(views);}if(this.pointerCaptured){this.ray.setFromCamera(new THREE.Vector2(),this.camera);this.highlight(this.hitUI());}const cameraPosition=cam.getWorldPosition(new THREE.Vector3()),cameraRotation=cam.getWorldQuaternion(new THREE.Quaternion());
  if(xr){
   const recenter=this.menuRecenterFrames>0&&--this.menuRecenterFrames===0;
   this.positionHud(recenter&&!this.currentPage);
   this.updateXRHome(dt);
   if(!suspended)this.updateXRContentScroll(dt);
   this.updateLoadingCard(dt,suspended);
  }
  if(this.editing&&this.viewGeometry.group.visible)for(const handle of this.viewGeometry.handles()){const distance=handle.getWorldPosition(new THREE.Vector3()).distanceTo(cameraPosition);handle.scale.setScalar(Math.max(.6,distance*.12)/(this.active?.transform.scale||1));}
  if(this.active&&this.selectionRequest)this.collisionSelection.syncArea(this.active,this.walkCapsule(false),this.colliderVisible,
   this.editing&&!xr&&this.selectionRequest?.sceneId===this.active.id);
  if(this.editing&&!xr)this.collisionSelection.sizeHandles(this.camera,this.host.clientHeight,this.gizmo.dragging);
  this.viewMarkers.visible=false;this.updateBubbleOcclusion(cameraPosition,time);
  for(const group of [this.bubbles,this.viewMarkers])for(const marker of group.children){const {appearance,distance}=this.updateBubbleVisibility(marker,cameraPosition);if(!marker.visible)continue;marker.lookAt(cameraPosition);marker.scale.setScalar((marker.userData.hotspot?appearance.size:1)*THREE.MathUtils.clamp(distance*.065,.38,1.4)*(marker===this.hovered?1.15:1)/(this.active?.transform.scale||1));for(const c of marker.children)if(c.userData.caption){const parentScale=marker.scale.x*(this.active?.transform.scale||1);const height=xr?distance*.07:2*Math.tan(THREE.MathUtils.degToRad(this.camera.fov)/2)*distance*46/Math.max(1,this.host.clientHeight);c.scale.setScalar(height/(.16*parentScale));c.position.y=-.2-.08*c.scale.y;c.visible=marker===this.hovered||(this.editing&&marker===this.selected);}}
  if(xr)this.updateXRIndicators(cameraPosition,time);
  else{this.wristDock.visible=false;for(const controller of this.controllers){(controller.userData.rayLine as THREE.Line).visible=false;(controller.userData.tip as THREE.Mesh).visible=false;}}
  if(this.descriptionLabel){this.descriptionLabel.visible=xr&&!!this.currentViewpoint&&!this.menuOpen;this.descriptionLabel.position.copy(cameraPosition).add(new THREE.Vector3(0,-.65,-2).multiplyScalar(this.xrUnit).applyQuaternion(cameraRotation));this.descriptionLabel.quaternion.copy(cameraRotation);this.descriptionLabel.scale.setScalar(this.xrUnit);}
  let opacity=performance.now()<this.fadeUntil?.95:0;
  if(xr&&!suspended&&!this.flight&&(this.mode==='explore'||this.mode==='fly')&&this.voxels)opacity=Math.max(opacity,this.headFadeOpacity(this.trackedHeadPosition()));else this.resetHeadSafety();
  this.fade.position.copy(xr?this.trackedHeadPosition():cameraPosition).add(cam.getWorldDirection(new THREE.Vector3()).multiplyScalar(.2*(xr?this.xrUnit:1)));this.fade.quaternion.copy(cameraRotation);(this.fade.material as THREE.MeshBasicMaterial).opacity=opacity;this.fade.visible=opacity>0;
  if(!xr||!this.xrComfortShield||suspended||this.blocked||this.loading||this.status||this.preparingMode||this.collisionMovementBlocked||this.menuOpen||this.currentPage||this.teleportController||opacity)this.comfortShield.reset();
  else this.comfortShield.update(comfortSpeed,comfortAngularSpeed,dt);
  if(this.readingShade.visible){this.readingShade.position.copy(this.fade.position);this.readingShade.quaternion.copy(cameraRotation);this.readingShade.scale.setScalar(this.xrUnit);}
  this.collisionView.update(cameraPosition);this.routes.update(time);
  const hideHint=opacity>0||this.currentPage||this.teleportController||!xr&&document.hidden;
  this.updateCollisionHint(time,hideHint?undefined:hintMotion,cameraPosition);
  const canRefine=!this.editing&&this.mesh&&this.canObserveScene(suspended)
   &&!this.blocked&&!this.flight&&!this.preparingMode&&!this.menuOpen&&!this.currentPage&&!this.teleportController&&opacity===0
   ?this.mesh:undefined;
  const detail=this.stationaryDetail&&canRefine?{asset:canRefine,maxBudget:this.adaptiveBaseBudget,rig:xr?this.rig:undefined}:undefined;
  const visibility=this.liveDetail && canRefine ? {asset:canRefine,cutoff:this.liveOpacityCutoff(xr)} : undefined;
  this.backend.update(cam,time,detail,visibility);
  const drawn=this.backend.renderFrame(()=>this.withOverlay(this.scene,this.overlay,()=>{
   this.renderer.autoClear=true;
   this.renderer.render(this.scene,this.camera);
  }),this.camera);
  if(drawn!==false){this.backend.markRendered();if(!this.inspection.active)this.inspectionBackdrop.release();}
  const first=this.firstDisplay;if(first&&(first.mesh!==this.mesh||this.backend.hasPresented(first.mesh))){this.firstDisplay=undefined;if(first.mesh===this.mesh){this.setLoading(null);this.refreshHud();this.fetchCollisionAhead();}}
  if(drawn!==false){
   const interval=xr||this.lastDesktopDraw===undefined?sampleMs:time-this.lastDesktopDraw;
   this.lastDesktopDraw=xr?undefined:time;
   this.framePerformance.sample(time,interval,this.canObserveScene(suspended)&&opacity===0,(this.active?.id||'')+':'+(xr?'xr':'desktop'));
   this.updateAdaptivePerformance(time,interval,xr,suspended,opacity);
  }
  // Free fly (and Walk) clear currentViewpoint when a scene opens: the starting view still counts as shown while the camera has not moved from it (issue #21: an old pair is captured again when its scene opens, in any mode).
  const shownAt=(pending:{id:string;pose?:string})=>this.currentViewpoint===pending.id||!this.currentViewpoint&&!!pending.pose&&pending.pose===this.poseKey();
  if(this.thumbnailPending&&!this.flight&&time>this.thumbnailPending.after&&this.editing&&!this.currentViewpoint&&!shownAt(this.thumbnailPending))this.thumbnailPending=undefined;
  if(this.thumbnailPending&&!this.flight&&time>this.thumbnailPending.after&&this.editing&&shownAt(this.thumbnailPending)){if(this.backend.stats.shown>0&&this.mesh&&this.backend.hasPresented(this.mesh)){const id=this.thumbnailPending.id,scene=this.active;this.thumbnailPending=undefined;
    // The stereo preview follows the starting view's new thumbnail (specs/vr-home README section 6), one frame later so the two renders do not land on one frame.
    // A view's own stereo preview follows its new thumbnail in the same way (or a captured one made with the old base): every view but a starting view whose scene pair is captured.
    const view=scene?.viewpoints.find(v=>v.id===id),target=scene?this.stereoTarget(scene,id):undefined;
    const fresh=!!scene&&!!target&&(!view?.thumbnail||isOutdatedCapture(target==='scene'?scene.stereoThumbnail:view?.stereoThumbnail));
    const pose=this.currentViewpoint?undefined:this.poseKey();this.onViewpointThumbnail(id,this.thumbnail());if(fresh)this.stereoPending={sceneId:scene!.id,id,target:target!,...(pose?{pose}:{})};}}
  else if(this.stereoPending){const pending=this.stereoPending;this.stereoPending=undefined;if(!this.flight&&this.editing&&this.mesh&&this.active?.id===pending.sceneId&&(pending.pose?pending.pose===this.cameraKey():this.currentViewpoint===pending.id)){const data=this.stereoThumbnail(pending.id);if(pending.target==='scene')this.onSceneStereoThumbnail(pending.sceneId,data);else this.onViewStereoThumbnail(pending.sceneId,pending.id,data);}}
 }
 private comfortTranslationSpeed(dt:number){return this.comfortPosition.distanceTo(this.rig.position)/(this.xrUnit*dt);}
 // The overlay is drawn in the scene's own render pass. With the direct output path a
 // second pass would have to load the headset's layer texture back, which Quest Browser
 // returns corrupted, and on a tile-based GPU it costs a full-frame store and reload.
 // Overlay materials ignore scene depth, so they only need to draw last: each one joins
 // the transparent list and overlayLast orders that list.
 private withOverlay(scene:THREE.Scene,overlay:THREE.Scene,draw:()=>void){
  overlay.traverseVisible(drawWithTransparentList);
  scene.add(overlay);
  try{draw();}finally{scene.remove(overlay);}
 }
 dispose(){if(document.pointerLockElement===this.renderer.domElement)document.exitPointerLock();this.viewGeometry.clear();this.dead=true;++this.generation;this.renderer.setAnimationLoop(null);this.clearScene();this.routes.dispose();this.collisionView.dispose();for(const child of [...this.overlay.children])releaseUI(child);this.gizmo.dispose();this.observers.disconnect();this.cleanup.forEach(f=>f());for(const c of [...this.hud.children])release(c);this.backend.dispose();this.renderer.domElement.remove();}
}

// A hosted scene whose address stops answering fails with the browser's bare
// "Failed to fetch". Say which address, and what to do, instead (#27).
function hostedSceneFailure(error:unknown,source:string){
 const raw=problemText(error,'The scene could not load.');
 // A web page where scene data should be: the address (or a missing file behind a server that answers every path with
 // its home page) gave HTML. The JSON parser's own words ("Unexpected token '<'") say nothing a person can act on.
 if(error instanceof SyntaxError&&/JSON|Unexpected token/i.test(raw))return 'The scene\u2019s address gave a web page instead of scene data. Check that the file is there, or use Replace scene files.';
 if(!(error instanceof TypeError)||!/fetch|network/i.test(raw))return raw;
 try{const url=new URL(source,location.href);if(url.origin===location.origin)return raw;return `The scene\u2019s address (${url.host}) does not answer, or does not let this page read it. Check the address and the connection, then retry. (${raw})`;}catch{return raw;}
}
