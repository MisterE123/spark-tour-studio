// Stereo preview cards (issue #21; specs/vr-home README section 6, plan T13). A card whose scene has a stereo
// preview stays one plane with one material: its texture holds the whole card twice, side by side, the left eye's
// picture in the left half, and the material picks its half by the eye being drawn. The eye is known in the vertex
// stage, as three's own camera nodes know it (nodes/accessors/Camera.js): `gl_ViewID_OVR` when the XR camera is a
// multiview camera (both eyes in one pass), the `cameraIndex` uniform otherwise (one pass per eye), and 0 outside a
// session, which is the left half: a correct flat picture. Per-eye layers are not used: under multiview the WebGL
// backend skips its per-eye layer test, so both planes would reach both eyes.
import * as THREE from 'three';
import {MeshBasicNodeMaterial} from 'three/webgpu';
import {Fn,cameraIndex,expression,float,mix,texture,uniform,uv,varying,vec2,vec4} from 'three/tsl';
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
 // times `material.color`, white unless a panel tints the card under the pointer (the wrist menu does)
 material.colorNode=mix(texture(flat,uv()),texture(pair,vec2(u,uv().y)),fade).mul(vec4(uniform(material.color),1));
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
export function stereoCardTexture(image:HTMLImageElement|ImageBitmap,card:{w:number;h:number;imageH:number;radius:number;/** the picture box when it is not the card's top `imageH` pixels (the wrist menu's cards) */box?:{x:number;y:number;w:number;h:number}},paint:(ctx:CanvasRenderingContext2D)=>void,overlay:(ctx:CanvasRenderingContext2D)=>void){
 const {w,h,imageH,radius}=card,box=card.box??{x:0,y:0,w,h:imageH},canvas=document.createElement('canvas');canvas.width=Math.ceil(w)*2;canvas.height=Math.ceil(h);
 const ctx=canvas.getContext('2d')!,half=Math.ceil(w),width=(image as HTMLImageElement).naturalWidth||image.width,height=(image as HTMLImageElement).naturalHeight||image.height;
 eyeCrops(width,height).forEach((crop,eye)=>{
  ctx.save();ctx.translate(eye*half,0);
  paint(ctx);
  const ratio=Math.max(box.w/crop.width,box.h/crop.height),sw=box.w/ratio,sh=box.h/ratio;
  ctx.save();ctx.beginPath();ctx.roundRect(box.x,box.y,box.w,box.h,radius);ctx.clip();
  ctx.drawImage(image,crop.x+(crop.width-sw)/2,crop.y+(crop.height-sh)/2,sw,sh,box.x,box.y,box.w,box.h);
  ctx.restore();overlay(ctx);ctx.restore();
 });
 const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;map.generateMipmaps=false;map.minFilter=THREE.LinearFilter;map.magFilter=THREE.LinearFilter;
 return {map,width:canvas.width};
}

/**
 * Whether a failed answer for a picture may be different next time: no answer at all (the network, an abort, a
 * refused cross-origin read), or a server that says "not now" (408, 425, 429, 5xx). A 404 or any other answer, a
 * file that does not decode, or a picture that is not a pair is the file as it is, and stays so for the session.
 */
export const transientStatus=(status:number)=>status===408||status===425||status===429||status>=500;

/**
 * Stereo pictures by address. A pair is fetched once a session. A file that is missing (404 and the like), does not
 * decode, or is not a side-by-side pair (2.6:1 to 4:1) answers null for the session, and the card keeps its flat
 * picture; the console hears of it once (README section 6: "without a message" to the visitor). A failure that may
 * pass (see `transientStatus`) also answers null but is not remembered: the next `get` for that address, which the
 * home makes when a page is shown again, fetches it again, so a passing network fault does not leave the card flat
 * for the rest of the visit, and a missing file is not asked for again and again.
 */
export class StereoPictures {
 private readonly cache=new Map<string,Promise<HTMLImageElement|null>>();
 /** Every address fetched, in order, for the checks. */
 readonly requested:string[]=[];
 get(url:string){
  let entry=this.cache.get(url);
  if(!entry){
   this.requested.push(url);
   const forget=()=>{if(this.cache.get(url)===entry)this.cache.delete(url);};
   entry=load(url).then(answer=>{
    if(answer.image)return answer.image;
    if(answer.again){forget();console.warn(`3D preview ${url} could not be loaded (${answer.why}): the card stays flat until it is shown again.`);}
    else console.warn(`3D preview ${url} ${answer.why}: the card stays flat.`);
    return null;
   });
   this.cache.set(url,entry);
  }
  return entry;
 }
}

/** One fetch of a pair: the picture, or why not and whether trying again could help. */
async function load(url:string):Promise<{image:HTMLImageElement;again?:undefined;why?:undefined}|{image?:undefined;again:boolean;why:string}>{
 let blob:Blob;
 try{
  const response=await fetch(url,{credentials:'same-origin'});
  if(!response.ok)return {again:transientStatus(response.status),why:response.status===404?'is missing (404)':`answered ${response.status}`};
  blob=await response.blob();
 }catch(error){return {again:true,why:String((error as Error)?.message||error)};}
 const address=URL.createObjectURL(blob);
 try{
  const image=new Image();image.decoding='async';image.src=address;
  try{await image.decode();}catch{return {again:false,why:'could not be read as a picture'};}
  if(!isSideBySide(image.naturalWidth,image.naturalHeight))return {again:false,why:`is ${image.naturalWidth} × ${image.naturalHeight}, not a side-by-side pair`};
  return {image};
 }finally{URL.revokeObjectURL(address);}
}

/** Brings a stereo card's pair in over STEREO_FADE_MS; true while it is still fading. */
export function fadeStereo(mesh:THREE.Object3D,now:number){
 const material=(mesh as THREE.Mesh).material as THREE.Material|undefined,fade=material?.userData?.fade as {value:number}|undefined;
 if(!fade||fade.value>=1)return false;
 const start=(mesh.userData.stereoSince??=now) as number;
 fade.value=Math.min(1,(now-start)/STEREO_FADE_MS);
 return fade.value<1;
}

/** One cache for the home's cards, the loading card and the wrist menu, so a pair is fetched once a session. */
export const stereoPictures=new StereoPictures();

/**
 * Make a card mesh stereo when its pair arrives, as the home's cards do: the card drawn twice by `paint` (the picture
 * in `card.box`, then `overlay`), the eye-aware material over `flat` (the texture shown until then, released with the
 * material), a 0.15 s fade advanced as the mesh is drawn. Nothing when the pair fails, is not a pair, or the mesh has
 * left its parent or `alive()` is false by then. `mesh.userData.loadStereo` asks again (a pair that failed in passing).
 * For panels without a tick of their own (the wrist menu and its dock).
 */
export function showStereoCard(mesh:THREE.Mesh,url:string,card:Parameters<typeof stereoCardTexture>[1],paint:(ctx:CanvasRenderingContext2D)=>void,overlay:(ctx:CanvasRenderingContext2D)=>void,flat:THREE.Texture,alive:()=>boolean=()=>true){
 const load=()=>{
  mesh.userData.stereoPending=true;
  void stereoPictures.get(url).then(image=>{
   mesh.userData.stereoPending=false;
   if(!image||!mesh.parent||mesh.userData.stereo||!alive())return;
   const pair=stereoCardTexture(image,card,paint,overlay),old=mesh.material as THREE.MeshBasicMaterial;
   mesh.material=stereoCardMaterial(flat,pair.map,pair.width);mesh.userData.stereo=url;
   if(old.map===flat)old.map=null;old.dispose();
   mesh.onBeforeRender=()=>{if(!fadeStereo(mesh,performance.now()))mesh.onBeforeRender=()=>{};};
  });
 };
 mesh.userData.loadStereo=load;load();
}
