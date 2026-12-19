import type {GitBridge} from './git-model';
import type {CheckedRecentProject} from '../shared/recent-projects.mjs';
import type {z} from 'zod';
import type {AppearanceSchema,BubbleStyleSchema,PulseSchema} from '../shared/appearance.mjs';
export type BubbleStyle=z.infer<typeof BubbleStyleSchema>;
export type Pulse=z.infer<typeof PulseSchema>;
import {PerformanceSettingsSchema,PerformanceLibrarySchema,PerformancePresetSchema,ScenePerformanceSettingsSchema,ViewpointPerformanceSettingsSchema} from '../shared/performance.mjs';
import {RadixPerformanceSettingsSchema} from '../shared/radix-performance.mjs';
export type ViewpointPerformanceSettings=z.infer<typeof ViewpointPerformanceSettingsSchema>;
export type ScenePerformanceSettings=z.infer<typeof ScenePerformanceSettingsSchema>;
export type PerformanceSettings=z.infer<typeof PerformanceSettingsSchema>;
export type RadixPerformanceSettings=z.infer<typeof RadixPerformanceSettingsSchema>;
export type PerformanceLibrary=z.infer<typeof PerformanceLibrarySchema>;
export type PerformancePresetFile=z.infer<typeof PerformancePresetSchema>;
export type Vec3=[number,number,number];
export type Mode='jumps'|'fly'|'explore';
export interface TourDestination {sceneId:string;kind:'scene'|'viewpoint'|'bubble';id:string}
export interface Transform {position:Vec3;rotation:Vec3;scale:number}
export interface CollisionVolume {id:string;type:'ball'|'box';operation:'add'|'remove';position:Vec3;rotation:Vec3;size:Vec3}
/** Voxel edge in tour metres, or 'auto' to size it from the authored area when generating. */
export type CollisionDetail='auto'|.05|.1|.2|.5;
export interface CollisionOptions {detail:CollisionDetail;sceneType:'open'|'room';opacityCutoff:number}
export interface CollisionAuthoring {scope?:'selected'|'entire';bounds?:CollisionVolume;volumes:CollisionVolume[];options:CollisionOptions}
export interface AudioTrack {source:string;loop:boolean;volume:number}
export interface SceneLink {id:string;label:string;sceneId:string;viewpointId?:string}
export interface ExtendedDescription {enabled:boolean;richText:RichTextDocument;links:SceneLink[]}
export interface Viewpoint {creationOrder?:number;performance?:ViewpointPerformanceSettings;vrScale?:number;extendedDescription?:ExtendedDescription;listed?:boolean;type?:'photosphere'|'orbit'|'slider';autoAnimate?:boolean;animationSpeed?:number;orbit?:{center:Vec3;radius:number;azimuthBounds?:[number,number];elevationBounds?:[number,number]};slider?:{origin:Vec3;rotation:Vec3;bounds?:[number,number]};description?:string;audio?:AudioTrack;thumbnail?:string;/** the view's side-by-side stereo preview for VR cards (issue #21), a file in media/ like the scene's */stereoThumbnail?:string;id:string;name:string;position:Vec3;rotation:Vec3}
export interface Hotspot extends BubbleStyle {createdAt?:number;size?:number;id:string;label:string;position:Vec3;kind:'page'|'scene'|'viewpoint';target:string;viewpoint?:string}
export interface RichTextNode {type:string;text?:string;attrs?:Record<string,unknown>;marks?:{type:string;attrs?:Record<string,unknown>}[];content?:RichTextNode[]}
export interface RichTextDocument {version:1;doc:RichTextNode}
export interface Block {type:'text'|'image'|'link'|'embed';text:string;url:string;richText?:RichTextDocument}
export interface Page {sceneLinks?:SceneLink[];id:string;title:string;html:string;blocks:Block[];objectSog?:string}
export type SceneBackground={type:"solid";color:string;topColor?:string;bottomColor?:string}|{type:"panorama";source:string;yawDegrees:number}|{type:"splat";source:string;transform:Transform};
export interface BubbleSettings extends BubbleStyle {occlusion?:boolean;translucency?:number;size?:number;distanceFade?:number;fadeDistance?:number|null}
export interface SceneBubbleSettings extends BubbleStyle {occlusion?:boolean;translucency?:number;sizeMultiplier?:number;fadeDistance?:number|null;fadeDistanceMultiplier?:number}
export interface TourBranding {name?:string;website?:string;logo?:string;favicon?:string;tabTitle?:string;metaDescription?:string;socialImage?:string;publicUrl?:string;footer?:string;themeColor?:string;showStudioCredit?:boolean}
export interface TourScene {performance?:ScenePerformanceSettings;bubbles?:SceneBubbleSettings;speedMultiplier?:number;vrScale?:number;collisionAuthoring?:CollisionAuthoring;background?:SceneBackground;walkHeight?:number;walkStepHeight?:number;thumbnailMode?:'starting-view'|'custom';/** The side-by-side stereo preview for VR cards (specs/vr-home README section 6): a file reference. */stereoThumbnail?:string;audio?:AudioTrack;id:string;name:string;source:string;thumbnail:string;transform:Transform;collider:string;colliderTransform:Transform;modes:Mode[];entry:string;walkStart:string;viewpoints:Viewpoint[];hotspots:Hotspot[]}
export interface Project {assetNames?:Record<string,string>;branding?:TourBranding;navigation?:{baseSpeed:number;walkHeight?:number;walkStepHeight?:number};appearance?:z.infer<typeof AppearanceSchema>;recentColors?:string[];bubbles?:BubbleSettings;performance?:PerformanceLibrary;version:1;title:string;description:string;cover:string;startScene:string;scenes:TourScene[];pages:Page[]}
export interface Hosting {assetBaseUrl:string;collisionBaseUrl?:string;sceneUrls:Record<string,string>}
export interface RecoverySnapshot {project:Project;hosting:Hosting}
export interface Snapshot {project:Project;hosting:Hosting;base:string;path:string;recovery?:RecoverySnapshot}
export type SceneImportKind = 'rad'|'sog'|'sogs'|'ply';
export type SogConversionFormat = 'streamed'|'single';
export interface SogsImportOptions {
 kind?:Exclude<SceneImportKind,'rad'>;format?:SogConversionFormat;method?:'quality'|'quick'|'adaptive'|'uniform';maxSh?:number;compute?:'auto'|'gpu'|'cpu';
 /** Total standard levels including the original finest level, 2–8. */
 levels?:number;
 headsetOverview?:boolean;
 /** splat-transform chunk size in Ki splats (×1024), 16–2048. */
 chunkCount?:number;chunkExtent?:number;iterations?:number;
}
export interface ObjectImportTarget {sceneId:string;bubbleId:string;pageId:string;expectedSource:string}
export interface ImportJob {objectTarget?:ObjectImportTarget;id:string;name:string;kind:SceneImportKind;replaceSceneId?:string;expectedSource?:string;options:SogsImportOptions;state:'queued'|'running'|'completed'|'failed'|'cancelled';progress:string;detail?:string;error?:string;result?:TourScene|{source:string};acknowledged:boolean}
export interface ImportQueueState {revision:number;paused:boolean;activeId:string|null;jobs:ImportJob[]}
export interface EditorBridge extends GitBridge {reimportScene(scene:{id:string;name:string;source:string},options:SogsImportOptions):Promise<ImportQueueState>;queueScenes(kind:SceneImportKind,options?:SogsImportOptions,objectTarget?:ObjectImportTarget):Promise<ImportQueueState>;getImportQueue():Promise<ImportQueueState>;importQueueAction(action:string,id?:string):Promise<ImportQueueState>;onImportQueue(fn:(queue:ImportQueueState)=>void):()=>void;importPerformancePreset():Promise<PerformancePresetFile|null>;exportPerformancePreset(preset:PerformancePresetFile):Promise<string|null>;importImageFile(file:File):Promise<string>;saveVoxelCollision(json:Uint8Array,bin:Uint8Array):Promise<string>;newProject():Promise<Snapshot|null>;openProject():Promise<Snapshot|null>;openRecentProject(folder:string):Promise<Snapshot|null>;listRecentProjects():Promise<CheckedRecentProject[]>;forgetRecentProject(folder:string):Promise<CheckedRecentProject[]>;revealProjectFolder():Promise<void>;save(project:Project,hosting:Hosting,saveAs:true):Promise<Snapshot|null>;save(project:Project,hosting:Hosting,saveAs?:false):Promise<Snapshot>;save(project:Project,hosting:Hosting,saveAs:boolean):Promise<Snapshot|null>;autosave(project:Project,hosting?:Hosting):Promise<void>;importPly(options:SogsImportOptions):Promise<string|null>;cancelConversion():Promise<void>;importAsset(kind:string):Promise<string|null>;exportTour(project:Project,hosting:Hosting,portable:boolean):Promise<string|null>;validateAssets(project:Project,hosting?:Hosting):Promise<string[]>;onProgress(fn:(text:string)=>void):()=>void;}
declare global {interface Window {studio?:EditorBridge}}
export interface EditorBridge {
 beginCollisionDiagnostics(summary:{sceneId:string;source:string;format:'voxel'|'paged'|'glb';scope:'selected'|'entire';volumeCount:number;hasBounds:boolean;options:Record<string,unknown>}):Promise<{id:string;path:string}>;
 appendCollisionDiagnostics(id:string,event:{type:'phase'|'success'|'cancelled'|'error';phase?:string;message?:string;ref?:string;completed?:number;total?:number;stats?:Record<string,number>}):Promise<boolean>;
}
// The asset manager's desktop side (specs/assets/plan.md T2, desktop/asset-files.cjs).
export type AssetWhere='project'|'linked'|'web';
/** What the disk says about one reference: bytes (a folder's sum; null on the web or when missing), missing, where; folder is the containing (or linked) folder;
 * largest is the biggest single file (GitHub's limit is per file); levels is a streamed SOG's detail levels. */
export interface AssetFact {bytes:number|null;missing:boolean;where:AssetWhere;folder?:string;largest?:number;levels?:number}
/** A file Studio put in the project or linked that no reference uses. `unit` is what Delete moves (a file, or a folder such as assets/sogs/{id}); a linked one without a recorded file name has ref === unit (its imports/{id} prefix). */
export interface UnusedAssetFile extends AssetFact {ref:string;unit:string;where:'project'|'linked';kind?:string}
export interface AssetFacts {refs:Record<string,AssetFact>;notUsed:UnusedAssetFile[]}
export type AssetAddKind='image'|'sound'|'video'|'object'|'background'|'page'|'document';
/** A file added to the project; name is its original file name without the extension (a SOG folder's meta.json: the folder's name). */
export interface AddedAsset {ref:string;name:string}
export type AssetAddResult=AddedAsset|{name:string;error:string};
/** deleted: moved to the Recycle Bin or (also listed in forgotten) a linked folder taken off the list; kept: Undo can still use them; failed: nothing happened to them, with the sentence why. */
export interface AssetTrashResult {deleted:string[];forgotten:string[];kept:string[];failed:{ref:string;error:string}[];bytes:number}
export interface AssetFindResult {ref:string;same:boolean;fact:AssetFact}
export interface EditorBridge {
 /** Sizes, missing and where for every reference of the tour (plus `refs`), and the not-used list. Reads no file contents. */
 assetFacts(project:Project,hosting:Hosting,refs?:string[]):Promise<AssetFacts>;
 /** Show in folder: Explorer with the file selected. Rejects web references and missing files. */
 revealAsset(ref:string):Promise<void>;
 /** Delete…: Recycle Bin for project files, linked folders only forgotten. `keep`: every ref the Undo/Redo history and the recovery copy still use. */
 trashAssets(project:Project,hosting:Hosting,refs:string[],keep:string[]):Promise<AssetTrashResult>;
 /** Find file…: null when the dialog is cancelled. No tour change. */
 findAsset(ref:string):Promise<AssetFindResult|null>;
 /** Add files…: every kind Studio accepts, or only `kinds`. Pictures are copied into media/, the rest linked. */
 addAssets(kinds?:AssetAddKind[]):Promise<AssetAddResult[]>;
 importImageFile(file:File,named:true):Promise<AddedAsset>;
 /** asset:preview-save (issue #21): a stereo preview's JPEG data address written into media/; `captured` when Studio took it from the starting view. */
 savePreview?(data:string,captured:boolean):Promise<{ref:string}>;
 importAsset(kind:string,named:true):Promise<AddedAsset|null>;
}
export const uid=()=>crypto.randomUUID();
export const emptyTransform=():Transform=>({position:[0,0,0],rotation:[0,0,0],scale:1});
