// Stereo preview cards (issue #21; specs/vr-home README section 6, plan T13). A card whose scene has a stereo
// preview stays one plane with one material: its texture holds the whole card twice, side by side, the left eye's
// picture in the left half, and the material picks its half by the eye being drawn. The eye is known in the vertex
// stage, as three's own camera nodes know it (nodes/accessors/Camera.js): `gl_ViewID_OVR` when the XR camera is a
// multiview camera (both eyes in one pass), the `cameraIndex` uniform otherwise (one pass per eye), and 0 outside a
// session, which is the left half: a correct flat picture. Per-eye layers are not used: under multiview the WebGL
// backend skips its per-eye layer test, so both planes would reach both eyes.
import * as THREE from 'three';
import {MeshBasicNodeMaterial} from 'three/webgpu';
import {Fn,cameraIndex,expression,float,mix,texture,uniform,uv,varying,vec2} from 'three/tsl';
import {eyeCrops,isSideBySide} from '../shared/stereo-preview.mjs';

/** The cross-fade from the flat card to the stereo one, in milliseconds (README section 5: "a 0.15 s fade"). */
export const STEREO_FADE_MS=150;

/** 0 for the left eye, 1 for the right, computed in the vertex stage and handed to the fragment stage. */
const eyeIndex=Fn(({camera}:{camera?:THREE.Camera&{isMultiViewCamera?:boolean}})=>camera?.isMultiViewCamera?expression('float( gl_ViewID_OVR )','float'):float(cameraIndex)) as unknown as ()=>ReturnType<typeof float>;

/**
 * The material of a stereo card: `pair` is the card twice side by side (`pairWidth` pixels wide in all), `flat` the
 * card as it was, shown until `fade` (0 to 1, in `material.userData.fade`) brings the pair in. Each half is sampled
 * half a texel inside its edge so that the other eye's picture never filters in at the seam.
 */
export function stereoCardMaterial(flat:THREE.Texture,pair:THREE.Texture,pairWidth:number){
 const inset=.5/pairWidth,eye=varying(eyeIndex(),'v_stereoEye') as unknown as ReturnType<typeof float>,fade=uniform(0);
 const u=uv().x.mul(.5-2*inset).add(eye.mul(.5)).add(inset);
 const material=new MeshBasicNodeMaterial({transparent:true,depthTest:false,depthWrite:false,toneMapped:false});
 material.colorNode=mix(texture(flat,uv()),texture(pair,vec2(u,uv().y)),fade);
 // releaseUI disposes `map`; the flat card's texture goes with the material.
 material.map=pair;material.addEventListener('dispose',()=>flat.dispose());
 material.userData.fade=fade;material.userData.flat=flat;material.userData.stereo=true;
 return material;
}

/**
 * The card's canvas drawn twice: each half is the card as `paint` draws it, with that eye's picture (the half of the
 * side-by-side `image`, cropped to 16:9 about its middle by `eyeCrops`) in the picture box, then `overlay` (the tag),
 * which sits on the card's surface in both eyes.
 */
export function stereoCardTexture(image:HTMLImageElement|ImageBitmap,card:{w:number;h:number;imageH:number;radius:number},paint:(ctx:CanvasRenderingContext2D)=>void,overlay:(ctx:CanvasRenderingContext2D)=>void){
 const {w,h,imageH,radius}=card,canvas=document.createElement('canvas');canvas.width=Math.ceil(w)*2;canvas.height=Math.ceil(h);
 const ctx=canvas.getContext('2d')!,half=Math.ceil(w),width=(image as HTMLImageElement).naturalWidth||image.width,height=(image as HTMLImageElement).naturalHeight||image.height;
 eyeCrops(width,height).forEach((crop,eye)=>{
  ctx.save();ctx.translate(eye*half,0);
  paint(ctx);
  const ratio=Math.max(w/crop.width,imageH/crop.height),sw=w/ratio,sh=imageH/ratio;
  ctx.save();ctx.beginPath();ctx.roundRect(0,0,w,imageH,radius);ctx.clip();
  ctx.drawImage(image,crop.x+(crop.width-sw)/2,crop.y+(crop.height-sh)/2,sw,sh,0,0,w,imageH);
  ctx.restore();overlay(ctx);ctx.restore();
 });
 const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;map.generateMipmaps=false;map.minFilter=THREE.LinearFilter;map.magFilter=THREE.LinearFilter;
 return {map,width:canvas.width};
}

/**
 * Stereo pictures by address, fetched once each. A failed file, or one that is not a side-by-side pair (2.6:1 to
 * 4:1), answers null, and the card keeps its flat picture; the console hears of it once (README section 6: "without
 * a message" to the visitor).
 */
export class StereoPictures {
 private readonly cache=new Map<string,Promise<HTMLImageElement|null>>();
 /** Every address asked for, in order, for the checks. */
 readonly requested:string[]=[];
 get(url:string){
  let entry=this.cache.get(url);
  if(!entry){
   this.requested.push(url);
   entry=new Promise<HTMLImageElement|null>(resolve=>{
    const image=new Image();image.crossOrigin='anonymous';image.decoding='async';
    image.onload=()=>{if(isSideBySide(image.naturalWidth,image.naturalHeight))resolve(image);else{console.warn(`3D preview ${url} is ${image.naturalWidth} × ${image.naturalHeight}, not a side-by-side pair: the card stays flat.`);resolve(null);}};
    image.onerror=()=>{console.warn(`3D preview ${url} could not be loaded: the card stays flat.`);resolve(null);};
    image.src=url;
   });
   this.cache.set(url,entry);
  }
  return entry;
 }
}

/** Brings a stereo card's pair in over STEREO_FADE_MS; true while it is still fading. */
export function fadeStereo(mesh:THREE.Object3D,now:number){
 const material=(mesh as THREE.Mesh).material as THREE.Material|undefined,fade=material?.userData?.fade as {value:number}|undefined;
 if(!fade||fade.value>=1)return false;
 const start=(mesh.userData.stereoSince??=now) as number;
 fade.value=Math.min(1,(now-start)/STEREO_FADE_MS);
 return fade.value<1;
}

/** One cache for the home's cards and the loading card, so a scene's pair is fetched once a session. */
export const stereoPictures=new StereoPictures();
