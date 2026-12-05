// The 3D preview for VR under Scene → Scene thumbnail (issue #21; specs/vr-home README sections 6 and 9, plan T12).
// One asset field (Choose… and ✕ are the design's "Choose side-by-side image…" and "Clear") and one status line.
// Studio captures the preview with the starting view's thumbnail (src/runtime.ts stereoThumbnail); a chosen picture
// must be a side-by-side pair, is cropped to 16:9 per eye and saved at 1280 × 360 (asset:preview-save).
import React from 'react';
import {AssetField} from './asset-field';
import {assetText} from './asset-text';
import {LoadingLine} from './loading-line';
import type {Project,TourScene,Viewpoint} from './model';
import {STEREO_SIZE,STEREO_QUALITY,sideBySideIssue,eyeCrops,isCapturedPreview} from '../shared/stereo-preview.mjs';
import './stereo-preview-field.css';

/** What the row says besides the preview itself, per scene, until its cause goes: a refused picture, a view with nothing near enough to measure, or work in hand. */
export type StereoNote='refused'|'no-depth'|'making'|'refreshing';

const customPicture=(scene:TourScene)=>scene.thumbnailMode==='custom'||(!scene.thumbnailMode&&!!scene.thumbnail);

/** The status line of README section 9 for a scene, with its note. */
export function stereoStatus(scene:TourScene,note?:StereoNote):string{
 const t=assetText.field.stereo;
 if(note==='refused')return t.refused;
 const ref=scene.stereoThumbnail||'';
 if(ref)return isCapturedPreview(ref)?t.captured:t.custom;
 if(note==='no-depth'&&!customPicture(scene))return t.noDepth;
 return t.none;
}

/**
 * Whether a new capture of the starting view becomes the scene's preview (README section 6: "the capture follows the
 * thumbnail"): yes when it has none or a captured one; a chosen picture stays unless Refresh starting screenshot asked
 * for the capture. Never when the scene's thumbnail source is Custom image.
 */
export function takesCapture(scene:TourScene,refresh:boolean):boolean{
 if(customPicture(scene))return false;
 const ref=scene.stereoThumbnail||'';
 return !ref||isCapturedPreview(ref)||refresh;
}

/** Loads a picture the editor can draw from (the project is served from the editor's own origin). */
function picture(url:string):Promise<HTMLImageElement>{
 return new Promise((resolve,reject)=>{const image=new Image();image.decoding='async';image.onload=()=>resolve(image);image.onerror=()=>reject(Error('Studio could not open this picture.'));image.src=url;});
}

/**
 * A chosen picture as a saved preview: `{issue}` when it is not a side-by-side pair; `{ref}` when it already is one at
 * 1280 × 360 in JPEG (a preview chosen again); otherwise `{data}`, each half cropped to 16:9 about its middle and the
 * whole redrawn at 1280 × 360, to save through asset:preview-save.
 */
export async function sideBySidePicture(ref:string,base:string):Promise<{issue:string}|{ref:string}|{data:string}>{
 const image=await picture(new URL(ref,base).href),width=image.naturalWidth,height=image.naturalHeight;
 const issue=sideBySideIssue(width,height);if(issue)return {issue};
 if(width===STEREO_SIZE.width&&height===STEREO_SIZE.height&&/\.jpe?g$/i.test(ref.split(/[?#]/)[0]))return {ref};
 const canvas=document.createElement('canvas');canvas.width=STEREO_SIZE.width;canvas.height=STEREO_SIZE.height;
 const context=canvas.getContext('2d')!,half=STEREO_SIZE.width/2;
 eyeCrops(width,height).forEach((crop,i)=>context.drawImage(image,crop.x,crop.y,crop.width,crop.height,i*half,0,half,STEREO_SIZE.height));
 const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',STEREO_QUALITY));
 if(!blob)throw Error('Studio could not save the 3D preview.');
 return {data:await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);})};
}

/** The status line of a view's 3D preview (a view other than a starting view whose scene has the captured one). */
export function viewStereoStatus(view:Viewpoint,note?:StereoNote):string{
 const t=assetText.field.stereo;
 if(note==='refused')return t.refused;
 const ref=view.stereoThumbnail||'';
 if(ref)return isCapturedPreview(ref)?t.capturedView:t.custom;
 if(note==='no-depth')return t.noDepth;
 return t.none;
}
/** Whether a new capture of a view becomes its preview: yes unless the author chose a picture for it. */
export const viewTakesCapture=(view:Viewpoint)=>!view.stereoThumbnail||isCapturedPreview(view.stereoThumbnail);

/** A view's 3D preview for VR, in the viewpoint inspector: the same field and status line as the scene's. */
export function ViewStereoField({sceneId,view,note,disabled,onChoose,onClear}:{sceneId:string;view:Viewpoint;note?:StereoNote;disabled:boolean;onChoose:(ref:string)=>void;onClear:()=>void}){
 const t=assetText.field;
 return <div className="stereo-preview-field">
  <AssetField label={t.labels.stereo} groups={['images']} place={`view:${sceneId}:${view.id}:stereo`} disabled={disabled||note==='making'} value={view.stereoThumbnail||''} onChange={onChoose} onClear={onClear}/>
  {note==='making'?<LoadingLine label={t.stereo.making}/>:<p className={'muted stereo-preview-status'+(note==='refused'?' warning':'')} role={note==='refused'?'alert':'status'}>{viewStereoStatus(view,note)}</p>}
 </div>;
}

/** The scene with this id in a project, for the editor's patches. */
export const sceneIn=(project:Project,id:string)=>project.scenes.find(s=>s.id===id);

export function StereoPreviewField({scene,note,disabled,onChoose,onClear}:{scene:TourScene;note?:StereoNote;disabled:boolean;onChoose:(ref:string)=>void;onClear:()=>void}){
 const t=assetText.field;
 return <div className="stereo-preview-field">
  <AssetField label={t.labels.stereo} groups={['images']} place={`scene:${scene.id}:stereo`} disabled={disabled||note==='making'||note==='refreshing'} value={scene.stereoThumbnail||''} onChange={onChoose} onClear={onClear}/>
  {note==='making'||note==='refreshing'?<LoadingLine label={note==='refreshing'?t.stereo.refreshing:t.stereo.making}/>:<p className={'muted stereo-preview-status'+(note==='refused'?' warning':'')} role={note==='refused'?'alert':'status'}>{stereoStatus(scene,note)}</p>}
 </div>;
}
