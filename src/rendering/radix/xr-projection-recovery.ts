import type {WebGPURenderer} from 'three/webgpu';

interface ProjectionLayer extends XRLayer {
 readonly textureWidth:number;
 readonly textureHeight:number;
}

interface XRProjectionManager {
 _glProjLayer:ProjectionLayer|null;
 _xrRenderTarget:{width:number;height:number;viewport:{set:(x:number,y:number,width:number,height:number)=>unknown}}|null;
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
  // Three records layered stereo draws into render bundles. The executing
  // pass (and its intermediate color target) takes the render target's
  // viewport, even though each eye camera has the compositor's viewport.
  const target=xr._xrRenderTarget,first=data.viewports[0];
  if(target&&first){
   const {x,y,width,height}=first;
   const shared=data.viewports.every(view=>view.x===x&&view.y===y&&view.width===width&&view.height===height);
   const usable=shared&&width>0&&height>0&&x>=0&&y>=0&&x+width<=target.width&&y+height<=target.height;
   supported=usable&&views.length===2&&views.every(view=>typeof view.requestViewportScale==='function');
   if(usable){
    target.viewport.set(x,y,width,height);
   }else{
    // This backend supports one viewport across the layers. Never carry a
    // reduced rectangle from the preceding frame into an incompatible layout.
    target.viewport.set(0,0,target.width,target.height);
   }
  }else supported=false;
  acquired=views.length>0;
  return data;
 };
 xr._onAnimationFrame=(time,xrFrame)=>{
  const current=xr.getSession();
  if(current!==session){session=current;failures=0;attempts=0;retryAfter=0;healthySince=undefined;ending=false;scale=1;ownsScale=false;supported=false;}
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
