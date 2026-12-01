import type {RenderTarget} from 'three';
import type {WebGPURenderer} from 'three/webgpu';
import {setAsymmetricWebGPUXRViewports} from './xr-frame-output';

interface ProjectionLayer extends XRLayer {
 readonly textureWidth:number;
 readonly textureHeight:number;
}

interface XRProjectionManager {
 _glProjLayer:ProjectionLayer|null;
 _xrRenderTarget:RenderTarget|null;
 _getWebGPUViewData:(views:readonly XRView[])=>{viewports:readonly XRViewport[]};
 _onAnimationFrame:(time:number,frame?:XRFrame)=>void;
 getSession:()=>XRSession|null;
 getWebGPUBinding:()=>{getPreferredColorFormat:()=>string;createProjectionLayer:(init:{colorFormat:string})=>ProjectionLayer}|null;
}

export function installWebGPUXRProjectionRecovery(renderer:WebGPURenderer){
 const xr=renderer.xr as unknown as XRProjectionManager;
 if(!xr.getWebGPUBinding||!xr._onAnimationFrame||!xr._getWebGPUViewData)return;
 const frame=xr._onAnimationFrame;
 const viewData=xr._getWebGPUViewData.bind(xr);
 let scale=1,ownsScale=false,supported=false;
 let session:XRSession|null=null,failures=0,attempts=0,retryAfter=0,healthySince:number|undefined,ending=false,acquired=false;
 xr._getWebGPUViewData=views=>{
  if(views.length>0&&(scale<1||ownsScale)){
   // Only the first subimage acquisition in a frame can apply a scale.
   // Restore 1 explicitly when releasing a previously owned viewport.
   for(const view of views)view.requestViewportScale?.(scale);
   ownsScale=scale<1;
  }
  const data=viewData(views);
  // Three's render bundles use the same target viewport for both eyes.
  // Share that viewport when possible, otherwise pass the rectangles to the
  // frame output adapter so it can set them on the executing eye passes.
  const target=xr._xrRenderTarget,first=data.viewports[0];
  if(target&&first){
   const {x,y,width,height}=first;
   const shared=data.viewports.every(view=>view.x===x&&view.y===y&&view.width===width&&view.height===height);
   const usable=data.viewports.every(rect=>rect.width>0&&rect.height>0&&rect.x>=0&&rect.y>=0&&rect.x+rect.width<=target.width&&rect.y+rect.height<=target.height);
   supported=usable&&shared&&views.length===2&&views.every(view=>typeof view.requestViewportScale==='function');
   if(usable&&shared){
    target.viewport.set(x,y,width,height);
   }else{
    target.viewport.set(0,0,target.width,target.height);
    if(usable&&data.viewports.length===2)setAsymmetricWebGPUXRViewports(target,data.viewports);
   }
  }else supported=false;
  acquired=views.length>0;
  return data;
 };
 xr._onAnimationFrame=(time,xrFrame)=>{
  const current=xr.getSession();
  if(current!==session){session=current;failures=0;attempts=0;retryAfter=0;healthySince=undefined;ending=false;scale=1;ownsScale=false;supported=false;}
  if(xr._xrRenderTarget)setAsymmetricWebGPUXRViewports(xr._xrRenderTarget);
  acquired=false;
  try{
   frame(time,xrFrame);
   failures=0;
   if(acquired&&current?.visibilityState==='visible'){
    healthySince??=time;
    if(time-healthySince>=2000){attempts=0;retryAfter=0;}
   }else healthySince=undefined;
  }catch(error){
   // Three requests the compositor texture before it invokes TourRuntime.
   // Other render errors still follow Three's normal exception handling.
   if(!current||!(error instanceof DOMException)||error.name!=='OperationError'||!error.message.includes('Unable to acquire the WebGPU projection layer texture'))throw error;
   healthySince=undefined;
   if(current.visibilityState!=='visible'){failures=0;return;}
   if(ending||++failures<3||time<retryAfter)return;
   if(attempts>=2){
    ending=true;
    void current.end().catch(endError=>console.warn('Could not end the failed WebGPU XR session:',endError));
    return;
   }
   attempts++;
   retryAfter=time+500;
   try{
    const previous=xr._glProjLayer,binding=xr.getWebGPUBinding(),layers=current.renderState.layers;
    if(!previous||!binding||!layers?.includes(previous))return;
    const replacement=binding.createProjectionLayer({colorFormat:binding.getPreferredColorFormat()});
    // Three caches the XR render target at the original layer dimensions.
    if(replacement.textureWidth!==previous.textureWidth||replacement.textureHeight!==previous.textureHeight)return;
    const next=layers.map(layer=>layer===previous?replacement:layer);
    current.updateRenderState({layers:next});
    xr._glProjLayer=replacement;
    failures=0;
   }catch(recoveryError){console.warn('Could not replace the WebGPU XR projection layer:',recoveryError);}
  }
 };
 return {
  get supported(){return supported;},
  setScale(value:number){scale=supported?value:1;}
 };
}
