import {bubbleIcons} from './bubble-icons';
import {colorChannels,pulseColor,pulseOpacity} from '../shared/appearance.mjs';
import type {BubbleStyle} from './model';
import {materialSymbols,type IconName} from './material-symbols';
import * as THREE from 'three';
export function releaseUI(object:THREE.Object3D){object.traverse(c=>{if(c instanceof THREE.Mesh||c instanceof THREE.Line){c.geometry.dispose();for(const m of Array.isArray(c.material)?c.material:[c.material]){(m as THREE.MeshBasicMaterial).map?.dispose();m.dispose();}}});object.removeFromParent();}
export function textTexture(text:string,width=768,height=128,bg='rgba(0,0,0,.22)',font=34,icon?:IconName){const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const c=canvas.getContext('2d')!;c.fillStyle=bg;c.beginPath();c.roundRect(0,0,width,height,Math.min(26,height/5));c.fill();c.fillStyle='#f5f5f5';c.shadowColor='rgba(0,0,0,.85)';c.shadowBlur=4;const iconSize=Math.min(font*1.1,width-48,height-40),startX=icon&&text?48+iconSize:24;if(icon){c.save();c.translate(text?24:(width-iconSize)/2,text?24:(height-iconSize)/2);c.scale(iconSize/960,iconSize/960);c.translate(0,960);c.fill(new Path2D(materialSymbols[icon]));c.restore();}c.font=`500 ${font}px system-ui`;c.textBaseline='top';let y=24;for(const paragraph of text.split('\n')){let line='';for(const word of paragraph.split(/\s+/)){if(c.measureText(line+word).width>width-startX-24){c.fillText(line,startX,y);line='';y+=font*1.35;}line+=word+' ';}c.fillText(line,startX,y);y+=font*1.35;}const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;return texture;}
function glassGradient(context:CanvasRenderingContext2D,opacity:number,tint?:string){
 const gradient=context.createLinearGradient(0,0,150,256),rgb=colorChannels(tint);
 gradient.addColorStop(0,`rgba(${rgb.map(n=>Math.round(n+(255-n)*34/255)).join(',')},${opacity})`);
 gradient.addColorStop(1,`rgba(${rgb.join(',')},${opacity})`);return gradient;
}
export function bubbleTexture(symbol:string,active=false,tone:'content'|'viewpoint'='content',glassOpacity=.16){const canvas=document.createElement('canvas');canvas.width=canvas.height=256;const c=canvas.getContext('2d')!;c.fillStyle=glassGradient(c,glassOpacity);c.beginPath();c.arc(128,128,117,0,Math.PI*2);c.fill();c.lineWidth=active?7:3;c.strokeStyle=active?'#678da3':'rgba(255,255,255,.6)';c.stroke();c.fillStyle='#f5f5f5';c.shadowColor='rgba(0,0,0,.7)';c.shadowBlur=3;const path=bubbleIcons[symbol]||(symbol in materialSymbols?materialSymbols[symbol as IconName]:undefined);if(path){c.save();c.translate(66,66);c.scale(124/960,124/960);c.translate(0,960);c.fill(new Path2D(path));c.restore();}else{c.font='500 100px system-ui';c.textAlign='center';c.textBaseline='middle';c.fillText(symbol,128,135);}const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;return texture;}
// Keep the symbol and caption legible when a glass tint changes.
export function bubbleGlass(glassOpacity:number,tint?:string){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
 const c=canvas.getContext('2d')!;
 c.fillStyle=glassGradient(c,glassOpacity,tint);c.beginPath();c.arc(128,128,117,0,Math.PI*2);c.fill();
 const t=new THREE.CanvasTexture(canvas);t.colorSpace=THREE.SRGBColorSpace;return t;
}

const badgeMaterial={side:THREE.FrontSide,transparent:true,depthTest:false,depthWrite:false,toneMapped:false};
// The glass disc ends at .16 * 117 / 128. Start the halo at that rim, leaving
// the interior clear. Only material opacity changes while the pulse runs.
function makeHalo(){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
 const ctx=canvas.getContext('2d')!,gradient=ctx.createRadialGradient(64,64,0,64,64,64);
 for(const [radius,alpha] of [[0,0],[.5,0],[.53,1],[.6,.65],[.74,.22],[1,0]])gradient.addColorStop(radius,`rgba(255,255,255,${alpha})`);
 ctx.fillStyle=gradient;ctx.fillRect(0,0,128,128);
 const halo=new THREE.Mesh(new THREE.PlaneGeometry(.56,.56),new THREE.MeshBasicMaterial({...badgeMaterial,map:new THREE.CanvasTexture(canvas)}));
 halo.renderOrder=18;halo.raycast=()=>{};return halo;
}
function syncHalo(root:THREE.Mesh,{pulse,tint}:BubbleStyle){
 const existing=root.children.find(child=>child.userData.pulse) as ReturnType<typeof makeHalo>|undefined;
 if(!pulse){if(existing)releaseUI(existing);return;}
 const halo=existing??makeHalo();
 halo.material.color.set(pulseColor(tint,pulse));
 halo.userData.pulse=pulse;
 if(!existing)root.add(halo);
}
export function badge(symbol:string,title:string,active=false,tone:'content'|'viewpoint'='content',glassOpacity?:number,style:BubbleStyle={}){
 const root=new THREE.Mesh(new THREE.CircleGeometry(.16,48),new THREE.MeshBasicMaterial({...badgeMaterial,map:bubbleTexture(symbol,active,tone,glassOpacity===undefined?.16:0)}));
 root.renderOrder=20;
 Object.assign(root.userData,{badgeSymbol:symbol,badgeTitle:title,glassOpacity,tint:style.tint});
 if(glassOpacity!==undefined){
  const glass=new THREE.Mesh(new THREE.CircleGeometry(.16,48),new THREE.MeshBasicMaterial({...badgeMaterial,map:bubbleGlass(glassOpacity,style.tint)}));
  glass.renderOrder=19;glass.userData.glass=true;root.add(glass);
 }
 const caption=new THREE.Mesh(new THREE.PlaneGeometry(1.1,.16),new THREE.MeshBasicMaterial({...badgeMaterial,map:textTexture(title,768,112)}));
 caption.position.set(0,-.26,.01);caption.visible=false;caption.renderOrder=21;caption.userData.caption=true;root.add(caption);
 syncHalo(root,style);
 return root;
}
export function updateBadge(root:THREE.Mesh,symbol:string,title:string,glassOpacity:number,style:BubbleStyle={}){
 if(root.userData.badgeSymbol!==symbol){const material=root.material as THREE.MeshBasicMaterial;material.map?.dispose();material.map=bubbleTexture(symbol,false,'content',0);root.userData.badgeSymbol=symbol;}
 for(const child of root.children){
  const material=(child as THREE.Mesh).material as THREE.MeshBasicMaterial;
  if(child.userData.caption&&root.userData.badgeTitle!==title){material.map?.dispose();material.map=textTexture(title,768,112);}
  if(child.userData.glass&&(root.userData.glassOpacity!==glassOpacity||root.userData.tint!==style.tint)){
   material.map?.dispose();material.map=bubbleGlass(glassOpacity,style.tint);
  }
 }
 Object.assign(root.userData,{badgeTitle:title,glassOpacity,tint:style.tint});
 syncHalo(root,style);
}
export function badgeVisibility(root:THREE.Object3D,visibility:number,time=0,reducedMotion=false){
 root.visible=visibility>0;root.userData.interactive=visibility>=.05;
 root.traverse(child=>{
  if(child instanceof THREE.Mesh){
   const material=child.material as THREE.MeshBasicMaterial,pulse=child.userData.pulse;
   material.opacity=pulse?visibility*pulseOpacity(pulse,time,reducedMotion):visibility;
  }
 });
}
export function panel(text:string,width:number,height:number,bg='rgba(0,0,0,.22)',icon?:IconName){const mesh=new THREE.Mesh(new THREE.PlaneGeometry(width,height),new THREE.MeshBasicMaterial({map:textTexture(text,768,Math.max(32,Math.round(768*height/width)),bg,Math.round(34*1.65/width),icon),side:THREE.FrontSide,transparent:true,depthTest:false,depthWrite:false,toneMapped:false}));mesh.renderOrder=100;return mesh;}
// Fit the image plane itself. Assigning a photograph to a fixed menu rectangle
// stretches it, and leaves its caption inaccessible when replacing a text map.
export function imagePanel(url:string,width:number,height:number,valid:()=>boolean=()=>true,onReady?:(mesh:THREE.Mesh<THREE.PlaneGeometry,THREE.MeshBasicMaterial>)=>void,defer=false,maxTextureSize=2048){
 const mesh=panel('Loading image…',width,height,'rgba(0,0,0,.12)','image_arrow_up');mesh.userData.imageState='idle';
 const fail=()=>{if(!valid()||!mesh.parent)return;const material=mesh.material;material.map?.dispose();material.map=textTexture('Image unavailable',768,Math.round(768*height/width),'rgba(0,0,0,.12)',34,'error');material.needsUpdate=true;mesh.userData.imageState='error';};
 const load=()=>{if(mesh.userData.imageState!=='idle')return;mesh.userData.imageState='loading';if(!url){queueMicrotask(fail);return;}new THREE.TextureLoader().load(url,texture=>{
  if(!valid()||!mesh.parent){texture.dispose();return;}
  const image=texture.image as HTMLImageElement,w=image.naturalWidth||image.width,h=image.naturalHeight||image.height;if(!w||!h){texture.dispose();fail();return;}
  // Tour photographs can be many megapixels. Keep panel uploads bounded on
  // standalone headsets; image inspection gets its own larger surface.
  if(Math.max(w,h)>maxTextureSize){const canvas=document.createElement('canvas'),scale=maxTextureSize/Math.max(w,h);canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));canvas.getContext('2d')!.drawImage(image,0,0,canvas.width,canvas.height);(texture as THREE.Texture).image=canvas;texture.needsUpdate=true;}
  const fit=Math.min(width/w,height/h);mesh.geometry.dispose();mesh.geometry=new THREE.PlaneGeometry(w*fit,h*fit);texture.colorSpace=THREE.SRGBColorSpace;mesh.material.map?.dispose();mesh.material.map=texture;mesh.material.needsUpdate=true;mesh.userData.imageState='ready';mesh.userData.imageAspect=w/h;onReady?.(mesh);
 },undefined,fail);};
 mesh.userData.loadImage=load;mesh.userData.unloadImage=()=>{if(mesh.userData.imageState!=='ready')return;mesh.material.map?.dispose();mesh.material.map=textTexture('Loading image…',768,Math.round(768*height/width),'rgba(0,0,0,.12)',34,'image_arrow_up');mesh.material.needsUpdate=true;mesh.userData.imageState='idle';};if(!defer)load();return mesh;
}
