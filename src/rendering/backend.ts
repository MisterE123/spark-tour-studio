import * as THREE from 'three';
import type {WebGPURenderer} from 'three/webgpu';
import type {RadixCoveragePolicy} from '../../shared/radix-performance.mjs';

export interface RadixRenderSettings {
 method:'ewa'|'3dgut'|'htgs'|'raygs';sortBits:16|24|32;sortMode:'auto'|'gpu'|'cpu';autoSortDistance:number;autoSortAngle:number;
 selectedSplatBudget:number;residentSplatBudget:number;
 coverage:RadixCoveragePolicy;
 discountXrEntryRear?:boolean;
 preferNearbySurfaces?:boolean;
 lodBaseDistance:number;lodMultiplier:number;lodBehindPenalty:number;lodUnderfill:number;
 lodRangeMin:number;lodRangeMax:number;lodBudgetMode:'limit'|'target';lodUpdateDistance:number;lodUpdateAngle:number;viewPriority:boolean;
 maxShDegree:number;minAlpha:number;maxStdDev:number;minPixelRadius:number;maxPixelRadius:number;minContribution:number;blurAmount:number;preBlurAmount:number;sortGuard:number;
 pixelRatio:number;xrResolutionScale:number;
}
export interface SplatAssetMetadata {format:'sog'|'sogs'|'sog-lod';lod:boolean;splatCount:number;levels:number;bounds:THREE.Box3}
export interface SplatAssetStats {
 phase:'loading'|'streaming'|'ready'|'error'|'disposed';selected:number;shown:number;residentSplats:number;residentFiles:number;loading:number;failed:number;error:string;
 stationaryDetailSplats?:number;
 liveLevelZero?:number;liveCulled?:number;livePlans?:number;liveFrontLeaves?:number;
 /** Cost of drawing one coarse range for every leaf at the authored LoD range. */
 coarseCoverageSplats?:number;
 guardedCoverageSplats?:number;
 /** @deprecated Use coarseCoverageSplats. */
 readonly selectionFloor?:number;
}
export interface SplatAssetOptions {
 signal?:AbortSignal;maxSh?:number;surfacePicking?:boolean;requireArchive?:boolean;
 /** Returning false pauses new picking reads while keeping queued sources and samples. */
 prepareSurfacePicking?:()=>boolean;
 onProgress?:(fraction:number,stage:string)=>void;onError?:(error:Error)=>void;
}
export type WallEvidence='visible'|'clear'|'sparse';

/** A renderer-independent authored transform and bounded surface-picking target. */
export abstract class SplatAssetGroup extends THREE.Group {
 abstract readonly initialized:Promise<SplatAssetMetadata>;
 abstract readonly bounds:THREE.Box3;
 /** The box to frame the scene by: its bounds without far outliers where the metadata tells them apart (issue #43). Empty until loaded. */
 abstract readonly framingBounds:THREE.Box3;
 abstract readonly stats:SplatAssetStats;
 abstract get maxSh():number;
 abstract set maxSh(value:number);
 abstract setMaxSh(degree:number):void;
 abstract invalidateTransform():void;
 /** Coarse foreground evidence near a collision face, in world metres. Unknown while sampling. */
 wallEvidence?(center:THREE.Vector3,normal:THREE.Vector3,halfHeight:number,tolerance:number):WallEvidence|undefined;
 /** Give the line to something the visitor is waiting for: while held, detail downloads in progress are dropped and none start. The view keeps what it has. */
 holdDetailLoads(_hold:boolean):void{}
 abstract setSelection(volumes:unknown[]):void;
 abstract dispose():void;
 abstract retry():void;
}
export interface SplatBackendStats {
 backend:'webgpu'|'webgpu-gl';selected:number;shown:number;visible:number;residentSplats:number;loading:number;failed:number;frames:number;
 /** Smallest whole-scene coarse count among attached visible LoD assets. */
 coarseCoverageSplats?:number;
 guardedCoverageSplats?:number;
 /** @deprecated Use coarseCoverageSplats. */
 readonly selectionFloor?:number;
}
export interface SplatBackend {
 readonly renderer:WebGPURenderer;
 readonly node:THREE.Object3D;
 readonly stats:SplatBackendStats;
 readonly xrViewport?:{readonly supported:boolean;setScale:(scale:number)=>void};
 /** Independent scene/ordering on the same graphics device and animation loop. */
 createInspectionPass(onInvalidate:()=>void):SplatBackend;
 invalidateOrder():void;
 createAsset(url:string,options?:SplatAssetOptions):SplatAssetGroup;
 update(camera:THREE.Camera,time?:number,detail?:{asset:SplatAssetGroup;maxBudget:number;rig?:THREE.Object3D},
   visibility?:{asset:SplatAssetGroup;cutoff:number}):void;
 /** Draw the scene and overlay. A coalesced stationary desktop frame returns false. `camera` is the one `draw` renders the splat scene with. */
 renderFrame(draw:()=>void,camera?:THREE.Camera):boolean;
 applySettings(settings:Partial<RadixRenderSettings>):void;
 hasPresented(asset:SplatAssetGroup):boolean;
 markRendered():void;
 /**
  * Called once if the graphics device is lost (WebGPU `device.lost`, WebGL `webglcontextlost`) while this backend is
  * in use: the renderer cannot draw again and has to be replaced. Not called for a loss this backend caused by
  * disposing itself, nor for an inspection pass (it shares the main backend's device).
  */
 onLost?:(message:string)=>void;
 /** The device was lost (see onLost). */
 readonly lost?:boolean;
 dispose():void;
}
export interface RadixBackendOptions {canvas?:HTMLCanvasElement;backend?:'auto'|'webgpu'|'webgpu-gl';xr?:boolean;multiview?:boolean;settings?:Partial<RadixRenderSettings>}
