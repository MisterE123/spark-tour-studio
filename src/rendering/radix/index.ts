import {installWebGPUXRProjectionRecovery} from './xr-projection-recovery';
import {renderRadixXRFrame} from './xr-frame-output';
import * as THREE from 'three';
import type {WebGPURenderer} from 'three/webgpu';
import {sRGBTransferOETF,vec4} from 'three/tsl';
import {selectionTextureData} from '../../../shared/collision-selection.mjs';
import {radixSourceIssue} from '../../../shared/radix-source.mjs';
import {radixRenderSettings} from '../../../shared/radix-performance.mjs';
import {SplatAssetGroup,type SplatAssetMetadata,type SplatAssetOptions,type SplatAssetStats,type SplatBackend,type SplatBackendStats,type RadixBackendOptions,type RadixRenderSettings,type WallEvidence} from '../backend';
import {createRenderer,getGpuCaps,SplatCollection,WorkerPool,type AnySplatObject} from './vendor/radix.module.js';
import {SplatRenderer} from './cpu-order-renderer.js';
import {openSogInput} from './sog/sog';
import {parseLod,defaultLodSettings,levelChains,type LodSettings} from './sog/lod';
import {SogLodStream} from './sog/lodStream';
import {SogUploadFence} from './sog/upload-fence';
import {decodeSogGpu} from './sog/gpuDecode';
import {sogObject,type SogArrays,type SogSelection} from './sog/sh';
import {Resident} from './sog/resident';
import {SurfaceProxy} from './surface-proxy';
import {DesktopDetail,type StationaryDetail} from './desktop-detail';
import {XrDetail} from './xr-detail';
import {GpuVisibility,type GpuVisibilitySnapshot} from './sog/gpu-visibility';
import {SOURCE_BLOCK_MAX_STD_DEV} from './sog/source-block-bounds';
import {lodMetaBounds,sogMetaBounds} from '../../../shared/scene-view.mjs';
import {XRFarField} from './xr-far-field';
import {START_LIMITS,immersiveVRSupported,noteStart,webgpuAdapterAvailable,within} from './renderer-start';

const DEFAULTS:RadixRenderSettings=radixRenderSettings({});
const asError=(error:unknown)=>error instanceof Error?error:new Error(String(error));
const canceled=()=>new DOMException('Scene loading was canceled.','AbortError');
const finite=(value:number,min:number,max:number,fallback:number)=>Number.isFinite(value)?THREE.MathUtils.clamp(value,min,max):fallback;

class RadixAsset extends SplatAssetGroup {
 readonly bounds=new THREE.Box3();
 readonly framingBounds=new THREE.Box3();
 readonly stats:SplatAssetStats={phase:'loading',selected:0,shown:0,residentSplats:0,residentFiles:0,loading:0,failed:0,error:'',get selectionFloor(){return this.coarseCoverageSplats;}};
 private completion!:Promise<SplatAssetMetadata>;
 private resolve!:(metadata:SplatAssetMetadata)=>void;
 private reject!:(error:unknown)=>void;
 private settled:'pending'|'ready'|'error'='pending';
 private published=false;
 private metadata?:SplatAssetMetadata;
 private readonly abort=new AbortController();
 private readonly unlink?:()=>void;
 private dead=false;
 private degree=3;
 private stream?:SogLodStream;
 private single?:{gpu:SogArrays;resident:Resident;object:AnySplatObject};
 private current=SplatCollection.EMPTY;
 private readonly proxy?:SurfaceProxy;
 private readonly selectionOwner:Resident;
 private readonly selection:SogSelection;
 private readonly lod: LodSettings;
 private lastScale=NaN;private heldLoads=false;
 private ownSettings:RadixRenderSettings;
 private readonly worldScale=new THREE.Vector3();

 constructor(private readonly owner:RadixBackend,readonly url:string,private readonly options:SplatAssetOptions={}){
  super();this.name='radix-sog-asset';
  if(options.surfacePicking!==false){this.proxy=new SurfaceProxy();this.userData.surfacePicking='approximate-coarse-sog';}
  this.degree=finite(options.maxSh??3,0,3,3);
  const texture=new THREE.DataTexture(new Float32Array(5*128*4),5,128,THREE.RGBAFormat,THREE.FloatType);
  texture.minFilter=texture.magFilter=THREE.NearestFilter;texture.generateMipmaps=false;texture.needsUpdate=true;
  this.selectionOwner=new Resident(()=>texture.dispose());
  this.selection={texture,count:0,retain:()=>this.selectionOwner.hold()};
  this.ownSettings={...owner.settings};this.lod=defaultLodSettings(owner.node.sortMode==='cpu');
  if(options.signal){const abort=()=>this.dispose();options.signal.addEventListener('abort',abort,{once:true});this.unlink=()=>options.signal?.removeEventListener('abort',abort);}
  this.resetCompletion();
  if(options.signal?.aborted)this.dispose();else void this.load();
 }
 get initialized(){return this.completion;}
 get maxSh(){return this.degree;}
 set maxSh(value:number){this.setMaxSh(value);}
 setMaxSh(value:number){this.degree=finite(value,0,3,3);this.stream?.setDegree(Math.min(this.degree,this.ownSettings.maxShDegree));if(this.single)this.single.object.params={...this.single.object.params,maxShDegree:Math.min(this.degree,this.ownSettings.maxShDegree,this.single.gpu.degree)};}
 invalidateTransform(){this.lastScale=NaN;this.stream?.invalidate();}
 holdDetailLoads(hold:boolean){this.heldLoads=hold;this.stream?.holdLoads(hold);}
 setSelection(volumes:unknown[]){
  if(this.dead)return;
  (this.selection.texture.image as unknown as {data:Float32Array}).data=selectionTextureData(volumes);
  this.selection.count=volumes.length;this.selection.texture.needsUpdate=true;
 }
 private resetCompletion(){this.settled='pending';this.completion=new Promise((resolve,reject)=>{this.resolve=resolve;this.reject=reject;});void this.completion.catch(()=>{});}
 private fail(error:unknown,fatal=false){
  if(this.dead||this.abort.signal.aborted)return;
  const failure=asError(error);this.stats.error=failure.message;this.stats.failed=Math.max(1,this.stats.failed);
  if(this.settled==='pending'&&(fatal||!this.stream||this.stream.baseFailed)){this.stats.phase='error';this.settled='error';this.reject(failure);}
  else if(this.settled==='ready')this.options.onError?.(failure);
 }
 private finish(){if(this.settled!=='pending'||!this.metadata||this.dead)return;this.settled='ready';this.stats.phase='ready';this.resolve(this.metadata);this.options.onProgress?.(1,'Scene ready');}
 private setFraming(box?:{min:number[];max:number[]}){if(box)this.framingBounds.set(new THREE.Vector3().fromArray(box.min),new THREE.Vector3().fromArray(box.max));else this.framingBounds.copy(this.bounds);}
 private async load(){
  try{
   const parsed=new URL(this.url,location.href);
   const issue=radixSourceIssue(parsed.href);if(issue)throw new Error(issue);
   const opened=await openSogInput(parsed.href,{signal:this.abort.signal,onProgress:this.options.onProgress,requireArchive:this.options.requireArchive});
   this.abort.signal.throwIfAborted();
   if(opened.kind==='lod'){
    const tree=parseLod(opened.json,opened.url);this.bounds.set(new THREE.Vector3(...tree.min),new THREE.Vector3(...tree.max));this.setFraming(lodMetaBounds(opened.json));
    this.metadata={format:'sog-lod',lod:true,splatCount:tree.levelTotals[0]||Math.max(...tree.levelTotals),levels:tree.levels,bounds:this.bounds};
    this.stream=new SogLodStream({renderer:this.owner.renderer,tree,camera:this.owner.head,matrixWorld:this.matrixWorld,settings:this.lod,degree:Math.min(this.degree,this.ownSettings.maxShDegree),signal:this.abort.signal,onError:error=>this.fail(error),onBaseResident:this.proxy?.enqueue,selection:this.selection});if(this.heldLoads)this.stream.holdLoads(true);
    this.stats.phase='streaming';this.applySettings(this.ownSettings);this.options.onProgress?.(0,'Loading initial LoD coverage');
   }else{
    const gpu=await decodeSogGpu(this.owner.renderer,opened.source,{onProgress:this.options.onProgress});
    if(this.dead||this.abort.signal.aborted){gpu.arrays.dispose();gpu.palette?.dispose();return;}
    const resident=new Resident(()=>{gpu.arrays.dispose();gpu.palette?.dispose();});
    const object=sogObject(gpu,{degree:Math.min(this.degree,this.ownSettings.maxShDegree),matrixWorld:this.matrixWorld,release:resident.hold(),selection:this.selection});
    this.single={gpu,resident,object};this.current=new SplatCollection([object]);
    this.proxy?.enqueue({key:this.url,arrays:gpu.arrays,retain:()=>resident.hold()});
    const unlog=(value:number)=>Math.sign(value)*Math.expm1(Math.abs(value)),meta=opened.source.meta;
    this.bounds.set(new THREE.Vector3(...meta.means.mins.map(unlog)),new THREE.Vector3(...meta.means.maxs.map(unlog)));this.setFraming(sogMetaBounds(meta));
    this.metadata={format:meta.version===1?'sogs':'sog',lod:false,splatCount:meta.count,levels:1,bounds:this.bounds};
    Object.assign(this.stats,{selected:meta.count,shown:meta.count,residentSplats:meta.count,residentFiles:1});this.finish();
   }
  }catch(error){if(!this.dead&&!this.abort.signal.aborted){this.stats.phase='error';this.settled='error';this.stats.error=asError(error).message;this.reject(error);}}
 }
 applySettings(settings:RadixRenderSettings){
  const coverageChanged=this.lod.coverage.mode!==settings.coverage.mode||this.lod.rangeMin!==settings.lodRangeMin||this.lod.rangeMax!==settings.lodRangeMax;
  this.ownSettings={...settings};this.updateDistances();
  this.lod.discountXrEntryRear=settings.discountXrEntryRear;
  this.lod.preferNearbySurfaces=settings.preferNearbySurfaces;
  Object.assign(this.lod,{splatBudget:settings.selectedSplatBudget,coverage:settings.coverage,viewPriority:settings.viewPriority,residentBudget:settings.residentSplatBudget,multiplier:settings.lodMultiplier,behindPenalty:settings.lodBehindPenalty,underfillLimit:settings.lodUnderfill,rangeMin:settings.lodRangeMin,rangeMax:settings.lodRangeMax,budgetMode:settings.lodBudgetMode,updateAngle:settings.lodUpdateAngle});
  if(this.stream){
   const tree=this.stream.tree;
   // Match selectLevels, including sparse-level fallback. This cached chain
   // calculation runs on metadata/settings changes, never per-frame per leaf.
   // A change to the requested budget leaves the guarded coarse cost intact.
   // Retain that value while a worker order or the next selection is pending.
   if(coverageChanged){
    this.stats.guardedCoverageSplats=undefined;
    this.stream.stats.guardedCoverageSplats=undefined;
   }
   this.stats.coarseCoverageSplats=levelChains(tree,this.lod.rangeMin,this.lod.rangeMax).coarsest;
  }
  this.setMaxSh(this.degree);this.stream?.invalidate();
 }
 private updateDistances(){
  this.getWorldScale(this.worldScale);const scale=Math.max(1e-9,Math.abs(this.worldScale.x));
  if(scale!==this.lastScale){this.lastScale=scale;this.stream?.invalidate();}
  this.lod.baseDistance=this.ownSettings.lodBaseDistance/scale;this.lod.updateDistance=this.ownSettings.lodUpdateDistance/scale;
 }
 get collection(){return this.current;}
 // The stream may include a distant environment in front of the leaf ranges.
 foregroundObjects(){return this.current.objects.filter(entry=>entry.object!==this.stream?.environmentObject).map(entry=>entry.object);}
 get supportsStationaryDetail(){return this.stream!==undefined;}
 /** Its initial coarse coverage is resident: any collection composed from it from now on shows the whole asset at least coarsely. */
 get coverageReady(){return this.settled==='ready';}
 get readyOutsideView(){return this.settled==='ready'&&this.stats.guardedCoverageSplats===0&&this.stats.selected===0;}
 notePublished(){this.published=true;}
 reportError(error:unknown){this.fail(error,true);}
 update(now:number,eyes?:readonly THREE.Camera[],deferUpload=false,stationary?:StationaryDetail,
     live?:{feedback?:GpuVisibilitySnapshot;scope:object}){
  if(this.dead)return;
  this.updateWorldMatrix(true,false);this.updateDistances();
  if(this.stream){
   // Streaming uses asset-local units. Keep both tracked eyes inside the
   // near guard even for tours with a custom scene or headset scale.
   if(this.stream.update(now,this.owner.rearCoverageMargin/this.lastScale,eyes,deferUpload,stationary,
       live && {...live,worldMargin:.35/this.lastScale}))this.current=this.stream.collection;
   const s=this.stream.stats;Object.assign(this.stats,{guardedCoverageSplats:s.guardedCoverageSplats,selected:s.selected,shown:s.shown,residentSplats:s.residentSplats,residentFiles:s.residentFiles,loading:s.loading,failed:s.failed,stationaryDetailSplats:s.stationaryDetailSplats});
   this.stats.liveLevelZero=s.liveLevelZero;this.stats.liveCulled=s.liveCulled;this.stats.livePlans=s.livePlans;this.stats.liveFrontLeaves=s.liveFrontLeaves;
   if(this.settled==='pending'&&this.stream.baseReady)this.finish();
  }
  if(this.proxy&&this.options.prepareSurfacePicking?.()!==false)this.proxy.update(this.stream?.baseResidentCount);
  if(this.settled==='ready')this.stats.phase=this.stats.loading?'streaming':'ready';
 }
 uploadAfterRender(){return this.stream?.uploadAfterRender()??false;}
 override raycast(raycaster:THREE.Raycaster,intersects:THREE.Intersection[]){this.proxy?.intersect(raycaster,this,intersects);}
 override wallEvidence(center:THREE.Vector3,normal:THREE.Vector3,halfHeight:number,tolerance:number):WallEvidence|undefined{
  if(!this.proxy||!this.metadata||this.settled!=='ready')return;
  const hit=this.proxy.hasWallSplats(this,center,normal,halfHeight,tolerance);
  if(hit===undefined)return;
  if(hit)return 'visible';
  // A few windows in a spatially sorted file may miss an entire building.
  return this.metadata.levels>1||this.proxy.count<this.metadata.splatCount?'sparse':'clear';
 }
 retry(){
  if(this.dead)return;
  this.stats.error='';this.stats.failed=0;
  if(this.stream){if(this.settled==='error')this.resetCompletion();this.stats.phase='streaming';this.stream.retry();}
  else if(this.settled==='error'){this.resetCompletion();this.stats.phase='loading';void this.load();}
 }
 dispose(){
  if(this.dead)return;this.dead=true;this.abort.abort();this.unlink?.();
  if(this.settled==='pending')this.reject(canceled());
  this.stream?.dispose();if(this.single&&!this.published)this.single.object.release?.();this.single?.resident.drop();this.selectionOwner.drop();this.proxy?.dispose();
  this.current=SplatCollection.EMPTY;this.stats.phase='disposed';this.stats.coarseCoverageSplats=undefined;this.stats.guardedCoverageSplats=undefined;this.removeFromParent();this.owner.forget(this);
 }
}

export class RadixBackend implements SplatBackend {
 readonly stats:SplatBackendStats;
 readonly node:SplatRenderer;
 readonly head=new THREE.PerspectiveCamera();
 rearCoverageMargin=.35;
 settings:RadixRenderSettings={...DEFAULTS};
 private readonly assets=new Set<RadixAsset>();
 private readonly sortPool:WorkerPool;
 private dead=false;
 private members=new Set<RadixAsset>();
 private presented=new Set<RadixAsset>();
 // For each composed collection, the assets it shows with their initial coverage. On the CPU-sort path the frame draws
 // the collection of the newest applied order, which is often one step behind the composed one while detail streams in.
 private coverage=new WeakMap<SplatCollection,ReadonlySet<RadixAsset>>();
 private composed:AnySplatObject[]=[];
 private beforeDrawCalls=0;
 private completedDraw=0;
 private markedDraw=0;
 private drawnCollection=SplatCollection.EMPTY;
 private emptyCollection?:SplatCollection;
 private countRead=false;
 private countedAt=-Infinity;
 private readonly uploadFence=new SogUploadFence();
 private readonly desktopDetail=new DesktopDetail();
 private readonly xrDetail=new XrDetail();
 private visibility?:GpuVisibility;
 private liveAsset?:RadixAsset;
 private liveScope:object={};
 private liveSession:XRSession|null=null;
 private readonly liveTransform=new THREE.Matrix4();
 private liveEyes:readonly THREE.Camera[]=[];
 private liveCutoff=.9;
 private liveTime=0;
 private desktopIdle=false;
 private readonly uploadAssets:RadixAsset[]=[];
 private readonly outsideAssets:RadixAsset[]=[];
 private uploadQueue?:GPUQueue;
 private lastUploadAsset?:RadixAsset;
 private readonly physicalView=new THREE.ArrayCamera();
 /** In a headset, splats behind the surface the head is facing are drawn at `scale` of the eye resolution; the split stays between `reach` multiples of the scene's full-detail distance. Unset draws every splat at full resolution. */
 farField?:{reach:readonly [number,number];scale:number}={reach:[.5,3],scale:.5};
 private far?:XRFarField;
 private farDrawn=false;
 private readonly eyePosition=new THREE.Vector3();
 private readonly midpoint=new THREE.Vector3();
 private readonly headForward=new THREE.Vector3();
 constructor(readonly renderer:WebGPURenderer,settings:Partial<RadixRenderSettings>={},private readonly sharedPool?:WorkerPool,readonly xrViewport?:SplatBackend['xrViewport']){
  const backend=getGpuCaps(renderer).backend;
  this.stats={backend,selected:0,shown:0,visible:0,residentSplats:0,loading:0,failed:0,frames:0,get selectionFloor(){return this.coarseCoverageSplats;}};
  this.sortPool=sharedPool??new WorkerPool({size:Math.max(1,Math.min(4,navigator.hardwareConcurrency||2))});
  this.node=new SplatRenderer({renderer,sortWorker:this.sortPool,autoSort:{distance:.05,angle:THREE.MathUtils.degToRad(5)}});
  this.node.name='radix-tour-splats';this.node.view=this.node.viewFor('tour-head');this.node.renderOrder=-1;
  const prepare=this.node.onBeforeRender.bind(this.node);
  this.node.onBeforeRender=(renderer,scene,camera)=>{
   const view=this.physicalCamera(camera);
   if(this.farDrawn&&this.far){
    // This frame is already projected and sorted for the whole view. Each of
    // its two draws takes its own part of that order.
    const far=this.far.isFarCamera(camera),range=this.far.drawRange(far);
    if(far)(view as THREE.ArrayCamera).cameras=this.far.farEyes;
    (this.node as unknown as {preparedAt:number}).preparedAt=this.renderer.info.render.calls-1;
    prepare(renderer,scene,view);
    this.node.geometry.setIndirect(range.attribute,range.offset);
   }else prepare(renderer,scene,view);
   this.beforeDrawCalls=this.renderer.info.render.drawCalls;
  };
  this.node.onAfterRender=()=>{
   const {collection,geometry,sortMode,view}=this.node,order=view?.order;
   // Three calls onAfterRender even while an asynchronous pipeline is still
   // compiling. Only a real backend draw advances the render-call counter.
   if(geometry.instanceCount>0&&this.renderer.info.render.drawCalls>this.beforeDrawCalls){this.completedDraw++;this.drawnCollection=sortMode==='gpu'?collection:order?.collection??SplatCollection.EMPTY;}
   // A completed CPU sort for the current collection may intentionally submit
   // no instances. A pending or stale sort with zero instances is still pending.
   if(sortMode==='cpu'&&geometry.instanceCount===0&&collection.count>0&&order?.collection===collection&&order.visible===0)this.emptyCollection=collection;
  };
  this.head.matrixAutoUpdate=false;this.physicalView.matrixAutoUpdate=false;this.physicalView.matrixWorldAutoUpdate=false;this.applySettings(settings);
  if(!sharedPool)this.watchLoss();
 }
 onLost?:(message:string)=>void;
 private lostMessage?:string;
 get lost(){return this.lostMessage!==undefined;}
 // A lost device or context never comes back for this renderer (three.js marks it lost and stops drawing), so the
 // loss is reported once and the owner replaces the renderer. The listeners only wait: nothing here runs per frame.
 // A WebGPU device destroyed by anyone but this backend's own dispose() counts as lost too (three ignores that reason).
 private watchLoss(){
  const report=(message:string)=>{if(this.dead||this.lostMessage!==undefined)return;this.lostMessage=message;console.warn('The graphics device was lost:',message);this.onLost?.(message);};
  const backend=this.renderer.backend as unknown as {isWebGPUBackend?:boolean;device?:GPUDevice;gl?:WebGL2RenderingContext};
  if(backend.isWebGPUBackend)void backend.device?.lost?.then(info=>report(info.message||info.reason||'WebGPU device lost'),()=>{});
  else{
   this.renderer.domElement?.addEventListener?.('webglcontextlost',event=>report((event as WebGLContextEvent).statusMessage||'WebGL context lost'),{once:true});
   // Lost while the renderer was starting, before this listener: report it as soon as someone can hear it.
   if(backend.gl?.isContextLost?.())queueMicrotask(()=>report('WebGL context lost'));
  }
 }
 createAsset(url:string,options:SplatAssetOptions={}){if(this.dead)throw new Error('The splat renderer is closed.');options.signal?.throwIfAborted();const asset=new RadixAsset(this,url,options);this.assets.add(asset);return asset;}
 createInspectionPass(onInvalidate:()=>void){
  const pass=new RadixBackend(this.renderer,this.settings,this.sortPool);
  pass.node.onInvalidate=onInvalidate;
  return pass;
 }
 invalidateOrder(){if(this.node.sortMode==='cpu')this.node.requestSort();}
 renderFrame(draw:()=>void,camera?:THREE.Camera){
  // While the desktop pose is exact, do not pile the same full-frame draw
  // onto a busy GPU. Runtime/stream updates still run. A moving frame skips
  // this gate and immediately submits its newly projected moving selection.
  if(this.desktopIdle&&!this.renderer.xr.isPresenting&&this.desktopDetail.waitingForGpu)return false;
  this.drawFarField(camera);
  try{renderRadixXRFrame(this.renderer,draw);}finally{this.farDrawn=false;}
  return true;
 }
 private drawFarField(camera?:THREE.Camera){
  const xr=this.renderer.xr,parent=this.node.parent;
  if(!camera||!this.farField||!parent||!xr.isPresenting||this.stats.backend!=='webgpu'||this.node.sortMode!=='gpu'||this.settings.method!=='ewa'||this.node.collection.count===0){this.far?.release();return;}
  const far=this.far??=new XRFarField(this.renderer);
  far.scale=this.farField.scale;
  if(far.quad.parent!==parent)parent.add(far.quad);
  // The main render applies this frame's rig motion to the tracked eyes. The
  // far image needs the same eyes first.
  if(xr.cameraAutoUpdate)xr.updateCamera(camera as THREE.PerspectiveCamera);
  const stereo=xr.getCamera();
  // The scene's LoD base distance is where its finest level stops being
  // selected, in the scene's own units. Express it in the eye's units, which
  // carry the rig's scale.
  let sceneScale=1;for(const asset of this.assets){sceneScale=asset.matrixWorld.getMaxScaleOnAxis();break;}
  const eyeScale=this.eyePosition.setFromMatrixColumn(((stereo as THREE.ArrayCamera).cameras?.[0]??stereo).matrixWorld,0).length()||1;
  far.distance=this.settings.lodBaseDistance*sceneScale/eyeScale;far.reach=this.farField.reach;
  if(!far.follow(stereo))return;
  this.node.prepare(this.physicalCamera(stereo));
  if(!far.partition(this.node,(stereo as THREE.ArrayCamera).cameras[0])){far.release();return;}
  this.farDrawn=true;
  far.render(this.node);
 }
 forget(asset:RadixAsset){this.assets.delete(asset);this.presented.delete(asset);if(this.lastUploadAsset===asset)this.lastUploadAsset=undefined;this.refreshCoarseCoverage();}
 private attached(asset:RadixAsset){let root:THREE.Object3D=asset;for(;;){if(!root.visible)return false;if(!root.parent)break;root=root.parent;}let scene:THREE.Object3D=this.node;while(scene.parent)scene=scene.parent;return asset.parent!==null&&root===scene;}
 private includeCoarseCoverage(asset:RadixAsset){
  const candidate=asset.stats.coarseCoverageSplats;
  if(candidate===undefined)return;
  this.stats.coarseCoverageSplats=Math.min(this.stats.coarseCoverageSplats??Infinity,candidate);
  const guarded=asset.stats.guardedCoverageSplats??candidate;
  // Each asset gets the requested budget. An entirely omitted asset uses
  // none and must not mask the floor of another asset that is drawing.
  if(guarded>0)this.stats.guardedCoverageSplats=Math.min(this.stats.guardedCoverageSplats||Infinity,guarded);
  else this.stats.guardedCoverageSplats??=0;
 }
 private refreshCoarseCoverage(){
  this.stats.guardedCoverageSplats=undefined;
  this.stats.coarseCoverageSplats=undefined;
  for(const asset of this.assets)if(this.attached(asset))this.includeCoarseCoverage(asset);
 }
 private physicalCamera(camera:THREE.Camera):THREE.Camera{
  const array=camera as THREE.ArrayCamera;
  if(!array.isArrayCamera||array.cameras.length<2)return camera;
  // Three's union-frustum camera sits behind the eyes. Radix defines this
  // matrix as the physical head for LoD, projection and the shared sort.
  // Use a persistent private camera; never alter tracked eyes or Three's rig.
  this.midpoint.set(0,0,0);for(const eye of array.cameras)this.midpoint.add(this.eyePosition.setFromMatrixPosition(eye.matrixWorld));this.midpoint.multiplyScalar(1/array.cameras.length);
  const view=this.physicalView;view.cameras=array.cameras;view.matrixWorld.copy(array.matrixWorld).setPosition(this.midpoint);view.matrix.copy(view.matrixWorld);view.matrixWorldInverse.copy(view.matrixWorld).invert();view.projectionMatrix.copy(array.projectionMatrix);view.projectionMatrixInverse.copy(array.projectionMatrixInverse);view.coordinateSystem=array.coordinateSystem;view.layers.mask=array.layers.mask;
  return view;
 }
 private coverageMargin(view:THREE.ArrayCamera){
  let margin=.35;
  if(this.settings.coverage.mode!=='guarded-view')return margin;
  if(!view.isArrayCamera||view.cameras.length<2)return Infinity;
  this.headForward.setFromMatrixColumn(view.matrixWorld,2).normalize().negate();
  for(const eye of view.cameras){
   // A perspective eye's cone is bounded by its four corner rays. A canted
   // or asymmetric eye can see behind the shared head plane. In that case
   // an infinite guard keeps the entire asset eligible.
   const projection=eye.projectionMatrix.elements;
   if(projection[11]!==-1||projection[15]!==0)return Infinity;
   for(let x=-1;x<=1;x+=2)for(let y=-1;y<=1;y+=2){
    const ray=this.eyePosition.set(x,y,.5).applyMatrix4(eye.projectionMatrixInverse).transformDirection(eye.matrixWorld);
    if(!(ray.dot(this.headForward)>1e-6))return Infinity;
   }
   margin=Math.max(margin,this.eyePosition.setFromMatrixPosition(eye.matrixWorld).distanceTo(this.midpoint));
  }
  return margin;
 }
 update(camera:THREE.Camera,time=performance.now(),detail?:{asset:SplatAssetGroup;maxBudget:number;rig?:THREE.Object3D},
     visibility?:{asset:SplatAssetGroup;cutoff:number}){
  if(this.dead)return;
  this.emptyCollection=undefined;
  this.uploadAssets.length=0;
  this.outsideAssets.length=0;
  const xr=this.renderer.xr.isPresenting;
  const queue=this.stats.backend==='webgpu'?(this.renderer.backend as {device?:GPUDevice}).device?.queue:undefined;
  camera=xr?this.renderer.xr.getCamera():camera;
  camera.updateMatrixWorld();camera=this.physicalCamera(camera);this.head.matrix.copy(camera.matrixWorld);this.head.matrixWorld.copy(camera.matrixWorld);this.head.matrixWorldInverse.copy(camera.matrixWorld).invert();
  let stationary:StationaryDetail|undefined;
  const view=camera as THREE.ArrayCamera,eye=view.isArrayCamera?view.cameras[0]:camera;
  const eligible=detail?.asset instanceof RadixAsset&&detail.asset.supportsStationaryDetail&&this.node.sortMode==='gpu'&&typeof queue?.onSubmittedWorkDone==='function';
  if(eligible&&!xr){
   const {asset,maxBudget}=detail,{width,height}=this.renderer.domElement;
   asset.updateWorldMatrix(true,false);
   stationary=this.desktopDetail.update(camera,time,asset,asset.matrixWorld,width,height,maxBudget);
  }else this.desktopDetail.interrupt();
  this.desktopIdle=!xr&&stationary!==undefined;
  const session=xr?this.renderer.xr.getSession():null;
  if(eligible&&session&&detail.rig&&view.isArrayCamera&&view.cameras.length===2){
   detail.asset.updateWorldMatrix(true,false);
   stationary=this.xrDetail.update(session,time,view,detail.rig,detail.asset,detail.maxBudget);
  }else this.xrDetail.interrupt();
  this.uploadQueue=(xr||stationary)&&typeof queue?.onSubmittedWorkDone==='function'?queue:undefined;
  const views=view.isArrayCamera?view.cameras:[camera];
  const live=visibility?.asset instanceof RadixAsset && visibility.asset.supportsStationaryDetail &&
    this.stats.backend==='webgpu' && this.node.sortMode==='gpu' && this.settings.method==='ewa' && this.settings.maxStdDev<=SOURCE_BLOCK_MAX_STD_DEV &&
    (!xr || views.length===2) ? visibility.asset : undefined;
  if(live)live.updateWorldMatrix(true,false);
  const cutoff=visibility?.cutoff??.9;
  if(live!==this.liveAsset || session!==this.liveSession || cutoff>this.liveCutoff || live&&!this.liveTransform.equals(live.matrixWorld)){
   this.visibility?.invalidate();this.liveScope={};this.liveAsset=live;this.liveSession=session;
   if(live)this.liveTransform.copy(live.matrixWorld);
  }
  this.liveEyes=views;this.liveTime=time;this.liveCutoff=cutoff;
  // Reuse recent surface evidence for ranking while a new view is sampled.
  // Dropping hidden source blocks has a separate, much tighter pose check.
  if(live&&!this.visibility)this.visibility=GpuVisibility.create(this.renderer,{maxTravel:.20,maxAngleDegrees:8});
  const feedback=live?this.visibility?.current(views,this.liveScope):undefined;
  this.rearCoverageMargin=this.coverageMargin(view);
  this.head.fov=THREE.MathUtils.radToDeg(2*Math.atan(1/Math.max(1e-9,Math.abs(eye?.projectionMatrix.elements[5]||1))));
  this.head.aspect=Math.abs((eye?.projectionMatrix.elements[5]||1)/(eye?.projectionMatrix.elements[0]||1));
  const applied=this.node.sortMode==='gpu'||this.node.collection.count===0||this.node.view?.order?.collection===this.node.collection;
  const objects:AnySplatObject[]=[],members=new Set<RadixAsset>();
  Object.assign(this.stats,{selected:0,shown:0,residentSplats:0,loading:0,failed:0,guardedCoverageSplats:undefined,coarseCoverageSplats:undefined});
  for(const asset of this.assets){
   if(!this.attached(asset))continue;
   if(applied)try{asset.update(time,views,!!this.uploadQueue,detail?.asset===asset?stationary:undefined,
       asset===live?{feedback,scope:this.liveScope}:undefined);if(this.uploadQueue)this.uploadAssets.push(asset);}catch(error){asset.reportError(error);}
   objects.push(...asset.collection.objects.map(entry=>entry.object));if(asset.collection.count)members.add(asset);
   if(asset.readyOutsideView)this.outsideAssets.push(asset);
   this.stats.selected+=asset.stats.selected;this.stats.shown+=asset.stats.shown;this.stats.residentSplats+=asset.stats.residentSplats;this.stats.loading+=asset.stats.loading;this.stats.failed+=asset.stats.failed;
   this.includeCoarseCoverage(asset);
  }
  if(objects.length!==this.composed.length||objects.some((object,i)=>object!==this.composed[i])){this.composed=objects;this.node.collection=objects.length?new SplatCollection(objects):SplatCollection.EMPTY;this.members=members;this.coverage.set(this.node.collection,new Set([...members].filter(asset=>asset.coverageReady&&asset.stats.shown>0)));for(const asset of members)asset.notePublished();this.presented.clear();}
 }
 markRendered(){
  if(this.dead)return;this.stats.frames++;
  if(this.uploadQueue)this.uploadFence.tryUpload(this.uploadQueue,()=>{
   const assets=this.uploadAssets,count=assets.length;
   const start=this.lastUploadAsset?assets.indexOf(this.lastUploadAsset)+1:0;
   for(let offset=0;offset<count;offset++){
    const asset=assets[(start+offset)%count];
    try{if(!asset.uploadAfterRender())continue;}catch(error){asset.reportError(error);}
    this.lastUploadAsset=asset;
    return true;
   }
   return false;
  });
  if(this.desktopIdle&&this.uploadQueue)this.desktopDetail.fence(this.uploadQueue);
  if(this.uploadQueue&&this.renderer.xr.isPresenting)this.xrDetail.afterRender(this.uploadQueue);
  this.uploadAssets.length=0;
  const collection=this.node.collection,drew=this.completedDraw>this.markedDraw,drewCurrent=drew&&this.drawnCollection===collection;
  if(drewCurrent&&this.liveAsset&&this.members.size===1&&this.members.has(this.liveAsset)){
   this.visibility?.request(this.node,this.liveEyes,this.liveScope,this.liveTime,this.liveCutoff);
  }
  if(drewCurrent||this.emptyCollection===collection){for(const member of this.members)if(member.stats.shown>0)this.presented.add(member);}
  // While detail streams in, each applied CPU order lets the stream publish the next collection before that order is
  // drawn, so the drawn collection can trail the composed one for as long as loading lasts (minutes for a large scene
  // on a slow device). A drawn collection that already held an asset's coverage has presented that asset: the visitor
  // sees the scene, at the detail sorted so far. Presenting never waits for the stream or the sort to catch up.
  else if(drew)for(const member of this.coverage.get(this.drawnCollection)??[])if(this.members.has(member)&&member.stats.shown>0)this.presented.add(member);
  // A deliberately empty stereo view is a valid first frame once the coarse
  // files are ready. A nonempty replacement still needs an applied draw.
  if(!collection.count||drew||this.emptyCollection===collection)for(const asset of this.outsideAssets)if(asset.readyOutsideView)this.presented.add(asset);
  this.outsideAssets.length=0;
  this.emptyCollection=undefined;
  this.markedDraw=this.completedDraw;
  if(this.node.sortMode==='cpu')this.stats.visible=this.node.view?.order?.visible??0;
  else if(this.completedDraw>0&&!this.countRead&&performance.now()-this.countedAt>1000){
   this.countRead=true;this.countedAt=performance.now();
   void this.node.readSortedCount().then(count=>{if(!this.dead&&this.node.collection===collection)this.stats.visible=count;}).catch(()=>{}).finally(()=>{this.countRead=false;});
  }
 }
 hasPresented(asset:SplatAssetGroup){return this.presented.has(asset as RadixAsset)&&asset.stats.phase!=='error'&&asset.stats.phase!=='disposed';}
 applySettings(values:Partial<RadixRenderSettings>){
  if(this.dead)return;
  const previous=this.settings;this.settings={...previous,...values};const s=this.settings;
  // Opacity measured with a different footprint, lens resolution or filtering
  // cannot justify hiding a block in the next view.
  if(previous.minAlpha!==s.minAlpha || previous.maxStdDev!==s.maxStdDev ||
     previous.minPixelRadius!==s.minPixelRadius || previous.maxPixelRadius!==s.maxPixelRadius ||
     previous.minContribution!==s.minContribution || previous.blurAmount!==s.blurAmount ||
     previous.preBlurAmount!==s.preBlurAmount || previous.pixelRatio!==s.pixelRatio){
   this.visibility?.invalidate();this.liveScope={};
  }
  s.selectedSplatBudget=Math.round(finite(s.selectedSplatBudget,1,32_000_000,DEFAULTS.selectedSplatBudget));s.residentSplatBudget=Math.round(finite(s.residentSplatBudget,1000,64_000_000,DEFAULTS.residentSplatBudget));
  this.node.method=s.method;this.node.sortBits=s.sortBits;this.node.sortMode=s.sortMode==='cpu'?'cpu':this.stats.backend==='webgpu'?'gpu':'cpu';
  this.node.autoSort={distance:s.autoSortDistance,angle:THREE.MathUtils.degToRad(s.autoSortAngle)};
  Object.assign(this.node.params,{minAlpha:s.minAlpha,maxStdDev:s.maxStdDev});
  // The screen-space filter is not a setting: each SOG object carries the
  // one its scene was trained with (sog/sh.ts screenFilter).
  Object.assign(this.node.objectParams,{minPixelRadius:s.minPixelRadius,maxPixelRadius:s.maxPixelRadius,minContribution:s.minContribution,sortGuard:s.sortGuard,maxShDegree:s.maxShDegree});
  if(this.node.sortMode==='cpu'&&(previous.minAlpha!==s.minAlpha||previous.sortGuard!==s.sortGuard))this.node.requestSort();
  if(!this.sharedPool&&!this.renderer.xr.isPresenting)this.renderer.setPixelRatio(Math.min(devicePixelRatio,s.pixelRatio));
  for(const asset of this.assets)asset.applySettings(s);
  this.refreshCoarseCoverage();
 }
 dispose(){
  if(this.dead)return;this.dead=true;
  this.visibility?.dispose();this.far?.dispose();
  for(const asset of [...this.assets])asset.dispose();
  this.node.dispose();this.node.removeFromParent();this.members.clear();this.presented.clear();this.composed=[];
  if(!this.sharedPool){this.renderer.setAnimationLoop(null);this.sortPool.dispose();this.renderer.dispose();this.renderer.domElement.remove();}
 }
}

// Splats are drawn straight into the canvas or XR layer with their stored display
// colours, as stock Radix does. That skips Three's half-float frame-buffer target and
// output pass, and it is the only path on which the headset applies fixed foveation
// to the splat draw. Every other material still shades in linear light, so its result
// is encoded here on the way out. Radix's own material supplies a fragment node and
// is not routed through this hook.
function installDisplayOutput(renderer:WebGPURenderer){
 const context=(renderer as unknown as {contextNode:{value:Record<string,unknown>}}).contextNode.value;
 context.getOutput=(output:any,builder:{material?:{premultipliedAlpha?:boolean}})=>{
  const encode=(rgb:any):any=>sRGBTransferOETF(rgb);
  if(builder.material?.premultipliedAlpha!==true)return vec4(encode(output.rgb),output.a);
  return vec4(encode(output.rgb.div(output.a.max(1e-5))).mul(output.a),output.a);
 };
}

// Three's WebGL backend selects a render target's draw buffers before it binds
// that target's framebuffer. Drawing straight into a headset layer leaves the
// canvas bound at that point, and WebGL rejects a colour attachment there.
function bindBeforeDrawBuffers(renderer:WebGPURenderer){
 const backend=renderer.backend as unknown as {isWebGPUBackend?:boolean;gl?:WebGL2RenderingContext;state?:{drawBuffers(context:{textures:unknown},framebuffer:WebGLFramebuffer|null):void;bindFramebuffer(target:number,framebuffer:WebGLFramebuffer|null):unknown}};
 const gl=backend.gl,state=backend.state;
 if(backend.isWebGPUBackend||!gl||!state)return;
 const drawBuffers=state.drawBuffers.bind(state);
 state.drawBuffers=(context,framebuffer)=>{
  if(framebuffer&&context.textures!==null)state.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);
  drawBuffers(context,framebuffer);
 };
}

export async function createRadixBackend(options:RadixBackendOptions={}):Promise<RadixBackend>{
 let backend=options.backend??'auto';
 const xrCompatible=options.xr??true;
 // Each awaited step below has a time limit and a fallback (src/rendering/radix/renderer-start.ts): the start ends in
 // a renderer or an error, never in a promise that stays pending.
 if(backend==='auto'&&options.xr!==false&&typeof navigator!=='undefined'&&navigator.xr&&!('XRGPUBinding' in globalThis)){
  noteStart('XR query asked');
  const vr=await immersiveVRSupported(navigator.xr);
  noteStart('XR query answered',String(vr));
  if(vr)backend='webgpu-gl';
 }
 // Ask for the adapter once. Without one, start WebGL directly: three.js would otherwise ask again inside init(), and
 // that second request is the one that never answered on Windows.
 if(backend!=='webgpu-gl'){
  noteStart('adapter requested');
  const adapter=await webgpuAdapterAvailable(typeof navigator!=='undefined'?navigator.gpu as never:undefined,xrCompatible);
  noteStart('adapter answered',adapter?'adapter':'none');
  if(!adapter){
   if(backend==='webgpu')console.warn('WebGPU unavailable, using the WebGL2 backend');
   backend='webgpu-gl';
  }
 }
 const start=(choice:typeof backend)=>{noteStart('renderer requested',choice==='webgpu-gl'?'WebGL 2':'WebGPU');return createRenderer({backend:choice,canvas:options.canvas,xr:xrCompatible,multiview:options.multiview??true,directCanvas:true,antialias:false});};
 let renderer:WebGPURenderer;
 if(backend==='webgpu-gl')renderer=await start(backend);
 else{
  try{renderer=await within(start(backend),START_LIMITS.webgpuRenderer,'The WebGPU renderer',late=>{late.dispose();late.domElement.remove();});}
  catch(error){
   // A renderer that did not start in time (or failed outside three's own fallback) gives way to WebGL 2.
   if(options.canvas)throw error;
   console.warn('WebGPU renderer did not start, using the WebGL2 backend:',error instanceof Error?error.message:error);
   noteStart('WebGPU renderer failed',error instanceof Error?error.message:String(error));
   renderer=await start('webgpu-gl');
  }
 }
 noteStart('renderer created',(renderer.backend as unknown as {isWebGPUBackend?:boolean}).isWebGPUBackend?'WebGPU':'WebGL 2');
 installDisplayOutput(renderer);
 bindBeforeDrawBuffers(renderer);
 // Three currently omits the requested eye-buffer scale from this binding.
 const xr=renderer.xr as unknown as {getWebGPUBinding?:()=>{createProjectionLayer:(init?:Record<string,unknown>)=>unknown}|null;getFramebufferScaleFactor:()=>number};
 if(xr.getWebGPUBinding){const get=xr.getWebGPUBinding.bind(xr),patched=new WeakSet<object>();xr.getWebGPUBinding=()=>{const binding=get();if(binding&&!patched.has(binding)){const create=binding.createProjectionLayer.bind(binding);binding.createProjectionLayer=init=>create({...init,scaleFactor:xr.getFramebufferScaleFactor()});patched.add(binding);}return binding;};}
 const viewport=installWebGPUXRProjectionRecovery(renderer);
 try{return new RadixBackend(renderer,options.settings,undefined,viewport);}catch(error){renderer.dispose();renderer.domElement.remove();throw error;}
}
