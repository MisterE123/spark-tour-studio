import {orderedViews} from './view-order.mjs';
import {z} from 'zod';
import * as THREE from 'three';
import {isCapturedPreview,isOutdatedCapture} from './stereo-preview.mjs';
const n=z.number().finite(),vec=z.tuple([n,n,n]);
const range=z.tuple([n,n]).refine(([a,b])=>a<b,'Minimum must be less than maximum');
export const ViewControlsSchema=z.object({type:z.enum(['photosphere','orbit','slider']).optional(),autoAnimate:z.boolean().optional(),animationSpeed:n.min(.01).max(1).optional(),orbit:z.object({center:vec,radius:n.positive(),azimuthBounds:range.optional(),elevationBounds:range.refine(([a,b])=>a>=-89&&b<=89,'Elevation must be within -89 and 89 degrees').optional()}).optional(),slider:z.object({origin:vec,rotation:vec,bounds:z.tuple([n.positive(),n.positive()]).optional()}).optional()});
// View data lives under the scene transform. Convert dimensions at the editor
// boundary, including defaults and constraints, never on save or scene rescale.
export const minViewMeters=.05;
export const maxOrbitMeters=100000;
/** @returns {[number,number]} */
export function defaultPlaneBounds(scale=1){return [4/scale,2/scale];}
export function defaultViewControls(view,type,scale=1){
 if(type==='orbit'){
  const position=new THREE.Vector3(...view.position),q=new THREE.Quaternion().setFromEuler(new THREE.Euler(...view.rotation,'YXZ'));
  const radius=3/scale;
  return {type,orbit:{center:position.add(new THREE.Vector3(0,0,-radius).applyQuaternion(q)).toArray(),radius}};
 }
 if(type==='slider')return {type,slider:{origin:[...view.position],rotation:[...view.rotation],bounds:defaultPlaneBounds(scale)}};
 return {type:'photosphere'};
}
export function sceneThumbnail(scene){return scene.thumbnailMode==='custom'||(!scene.thumbnailMode&&scene.thumbnail)?scene.thumbnail:scene.viewpoints.find(v=>v.id===scene.entry)?.thumbnail||'';}
// Unlisted views remain valid entry points and link targets. Older tours list every view.
/** @template {{listed?:boolean,id?:string}} T
 * @param {{viewpoints:T[]}|null|undefined} scene
 * @returns {T[]}
 */
export function listedViewpoints(scene){return scene?orderedViews(scene).filter(view=>view.listed!==false):[];}
/**
 * The one picture visitors see for a scene (issue #44): the welcome page's scene list, the Scenes panel,
 * the VR home and wrist cards, the loading cover and the shared image all use it.
 * A custom picture (or an older tour's thumbnail without a mode), else the starting view's stored picture,
 * listed or not (the visitor arrives there), else the first listed view's picture, else none.
 * @param {{thumbnail?:string,thumbnailMode?:string,entry?:string,viewpoints?:{id:string,listed?:boolean,thumbnail?:string}[]}|null|undefined} scene
 * @returns {string}
 */
export function scenePicture(scene) {
 if (!scene) return '';
 const custom = scene.thumbnailMode === 'custom' || (!scene.thumbnailMode && scene.thumbnail);
 if (custom && scene.thumbnail) return scene.thumbnail;
 const views = scene.viewpoints || [];
 return views.find(view => view.id === scene.entry)?.thumbnail || views.find(view => view.listed !== false && view.thumbnail)?.thumbnail || '';
}
/** Older name of scenePicture. */
export const scenePreview = scenePicture;
/**
 * The address of a scene's picture, resolved against the tour's base (the folder of index.html), as every
 * visitor surface does; '' when there is none or it cannot be read as an address.
 * @param {Parameters<typeof scenePicture>[0]} scene
 * @param {string} base
 */
export function scenePictureUrl(scene, base) {
 const reference = scenePicture(scene);
 if (!reference) return '';
 try { return new URL(reference, base).href; } catch { return ''; }
}
/**
 * A scene's stereo preview (issue #21, specs/vr-home README section 6; plan T10 calls it sceneStereoThumbnail):
 * the side-by-side picture file only VR cards ask for (the home, the loading card, the wrist menu's gallery), else ''.
 * Every other surface (the welcome page, the Scenes panel, the Studio) keeps `scenePicture`; a VR card without a stereo
 * preview, or whose file fails or is not side by side (`isSideBySide` in shared/stereo-preview.mjs), shows
 * `scenePicture` instead.
 * A pair captured by the first build (`isOutdatedCapture`: `stereo-capture-<id>.jpg`, several times a visitor's depth)
 * is not shown: its VR cards show the flat picture until Studio captures the scene again (specs/vr-home README section 6).
 * @param {{stereoThumbnail?:string}|null|undefined} scene
 * @returns {string}
 */
export function sceneStereoPicture(scene) {
 return typeof scene?.stereoThumbnail === 'string' && !isOutdatedCapture(scene.stereoThumbnail) ? scene.stereoThumbnail : '';
}
/**
 * A view's stereo preview for its VR cards (the wrist dock's saved views): its own, else, for the scene's starting
 * view, the scene's captured one (captured from that view), else ''. A pair captured by the first build is not shown
 * (as `sceneStereoPicture`).
 * @param {{entry?:string,stereoThumbnail?:string}|null|undefined} scene
 * @param {{id:string,stereoThumbnail?:string}|null|undefined} view
 */
export function viewStereoPicture(scene, view) {
 if (typeof view?.stereoThumbnail === 'string' && view.stereoThumbnail) return isOutdatedCapture(view.stereoThumbnail) ? '' : view.stereoThumbnail;
 return view && scene?.entry === view.id && isCapturedPreview(scene?.stereoThumbnail) && !isOutdatedCapture(scene?.stereoThumbnail) ? scene.stereoThumbnail : '';
}
/** `viewStereoPicture` as an address against the tour's base; '' when there is none. */
export function viewStereoPictureUrl(scene, view, base) {
 const reference = viewStereoPicture(scene, view);
 if (!reference) return '';
 try { return new URL(reference, base).href; } catch { return ''; }
}
/**
 * The address of a scene's stereo preview, resolved against the tour's base as `scenePictureUrl` does; '' when
 * there is none or it cannot be read as an address.
 * @param {Parameters<typeof sceneStereoPicture>[0]} scene
 * @param {string} base
 */
export function sceneStereoPictureUrl(scene, base) {
 const reference = sceneStereoPicture(scene);
 if (!reference) return '';
 try { return new URL(reference, base).href; } catch { return ''; }
}
const rad=THREE.MathUtils.degToRad,clamp=THREE.MathUtils.clamp;
export class ViewNavigation {
 constructor(view,orbitFrame=new THREE.Quaternion(),scale=1){this.scale=scale;this.orbitFrame=orbitFrame.clone();this.view=structuredClone(view);this.type=view.type||'photosphere';this.phase=0;this.automatic=!!view.autoAnimate;this.position=new THREE.Vector3(...view.position);this.rotation=[...view.rotation];this.yaw=view.rotation[1];this.pitch=view.rotation[0];this.u=0;this.v=0;
  // The scan can be sideways. Dragging and idle motion use world yaw and pitch.
  if(this.type==='photosphere'&&this.hasSceneRotation()){
   const local=new THREE.Quaternion().setFromEuler(new THREE.Euler(...view.rotation,'YXZ'));
   const world=new THREE.Euler().setFromQuaternion(this.orbitFrame.clone().invert().multiply(local),'YXZ');
   this.yaw=world.y;this.pitch=world.x;
  }
  if(this.type==='orbit'&&view.orbit){const delta=this.position.clone().sub(new THREE.Vector3(...view.orbit.center)).applyQuaternion(this.orbitFrame.clone().invert());this.yaw=Math.atan2(delta.x,delta.z);this.pitch=Math.asin(clamp(delta.y/(delta.length()||1),-1,1));const bounds=view.orbit.azimuthBounds;if(bounds){const middle=rad((bounds[0]+bounds[1])/2);this.yaw+=Math.round((middle-this.yaw)/(Math.PI*2))*Math.PI*2;}}if(this.type==='slider'&&view.slider){const delta=this.position.clone().sub(new THREE.Vector3(...view.slider.origin)).applyQuaternion(this.planeQuaternion().invert());this.u=delta.x;this.v=delta.y;}this.pose();this.startYaw=this.yaw;this.startPitch=this.pitch;const a=view.orbit?.azimuthBounds,b=view.orbit?.elevationBounds;this.yawPhase=a?Math.asin(clamp((this.yaw-rad((a[0]+a[1])/2))/rad((a[1]-a[0])/2),-1,1)):0;this.pitchPhase=b?Math.asin(clamp((this.pitch-rad((b[0]+b[1])/2))/rad((b[1]-b[0])/2),-1,1)):0;const bounds=view.slider?.bounds;this.uAmplitude=bounds?bounds[0]/2:Math.max(2/scale,Math.abs(this.u)+.5/scale);this.vAmplitude=bounds?bounds[1]/2:Math.max(1/scale,Math.abs(this.v)+.5/scale);this.uPhase=Math.asin(clamp(this.u/this.uAmplitude,-1,1));this.vPhase=Math.asin(clamp(this.v/this.vAmplitude,-1,1));}
 hasSceneRotation(){const {x,y,z}=this.orbitFrame;return x!==0||y!==0||z!==0;}
 planeQuaternion(){return new THREE.Quaternion().setFromEuler(new THREE.Euler(...this.view.slider.rotation,'YXZ'));}
 takeControl(){this.automatic=false;}
 drag(dx,dy){this.takeControl();if(this.type==='slider'&&this.view.slider){this.u-=dx*.01/this.scale;this.v+=dy*.01/this.scale;}else{this.yaw+=(this.type==='orbit'?-dx:dx)*.003;this.pitch+=dy*.003;}return this.pose();}
 animate(dt){if(!this.automatic)return null;this.phase+=dt*(this.view.animationSpeed||.08);if(this.type==='slider'&&this.view.slider){this.u=Math.sin(this.phase+this.uPhase)*this.uAmplitude;this.v=Math.sin(this.phase*.5+this.vPhase)*this.vAmplitude;}else if(this.type==='orbit'&&this.view.orbit){const a=this.view.orbit.azimuthBounds,b=this.view.orbit.elevationBounds;this.yaw=a?rad((a[0]+a[1])/2)+Math.sin(this.phase+this.yawPhase)*rad((a[1]-a[0])/2):this.startYaw+this.phase;this.pitch=b?rad((b[0]+b[1])/2)+Math.sin(this.phase*.35+this.pitchPhase)*rad((b[1]-b[0])/2):this.startPitch+Math.sin(this.phase*.5)*.08;}else{this.yaw=this.startYaw+this.phase;this.pitch=this.startPitch+Math.sin(this.phase*.5)*.08;}return this.pose();}
 pose(){let rotation=[...this.rotation],position=this.position.clone();if(this.type==='orbit'&&this.view.orbit){const o=this.view.orbit;this.pitch=clamp(this.pitch,rad(-89),rad(89));if(o.azimuthBounds)this.yaw=clamp(this.yaw,...o.azimuthBounds.map(rad));if(o.elevationBounds)this.pitch=clamp(this.pitch,...o.elevationBounds.map(rad));position.set(Math.sin(this.yaw)*Math.cos(this.pitch),Math.sin(this.pitch),Math.cos(this.yaw)*Math.cos(this.pitch)).multiplyScalar(o.radius).applyQuaternion(this.orbitFrame).add(new THREE.Vector3(...o.center));const matrix=new THREE.Matrix4().lookAt(position,new THREE.Vector3(...o.center),new THREE.Vector3(0,1,0).applyQuaternion(this.orbitFrame)),e=new THREE.Euler().setFromRotationMatrix(matrix,'YXZ');rotation=[e.x,e.y,e.z];}else if(this.type==='slider'&&this.view.slider){const s=this.view.slider;if(s.bounds){this.u=clamp(this.u,-s.bounds[0]/2,s.bounds[0]/2);this.v=clamp(this.v,-s.bounds[1]/2,s.bounds[1]/2);}position.set(this.u,this.v,0).applyQuaternion(this.planeQuaternion()).add(new THREE.Vector3(...s.origin));}else{
   this.pitch=clamp(this.pitch,-1.5,1.5);
   if(!this.hasSceneRotation())return {position:position.toArray(),rotation:[this.pitch,this.yaw,0]};
   const world=new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitch,this.yaw,0,'YXZ'));
   const local=new THREE.Euler().setFromQuaternion(this.orbitFrame.clone().multiply(world),'YXZ');
   rotation=[local.x,local.y,local.z];
  }
  return {position:position.toArray(),rotation};
 }
}
