import type {WebGPURenderer} from 'three/webgpu';

interface ProjectionLayer extends XRLayer {
 readonly textureWidth:number;
 readonly textureHeight:number;
}

interface XRProjectionManager {
 _glProjLayer:ProjectionLayer|null;
 _getWebGPUViewData:(views:readonly XRView[])=>unknown;
 _onAnimationFrame:(time:number,frame?:XRFrame)=>void;
 getSession:()=>XRSession|null;
 getWebGPUBinding:()=>{getPreferredColorFormat:()=>string;createProjectionLayer:(init:{colorFormat:string})=>ProjectionLayer}|null;
}

export function installWebGPUXRProjectionRecovery(renderer:WebGPURenderer){
 const xr=renderer.xr as unknown as XRProjectionManager;
 if(!xr.getWebGPUBinding||!xr._onAnimationFrame||!xr._getWebGPUViewData)return;
 const frame=xr._onAnimationFrame;
 const viewData=xr._getWebGPUViewData.bind(xr);
 let session:XRSession|null=null,failures=0,attempts=0,retryAfter=0,healthySince:number|undefined,ending=false,acquired=false;
 xr._getWebGPUViewData=views=>{
  const data=viewData(views);
  acquired=views.length>0;
  return data;
 };
 xr._onAnimationFrame=(time,xrFrame)=>{
  const current=xr.getSession();
  if(current!==session){session=current;failures=0;attempts=0;retryAfter=0;healthySince=undefined;ending=false;}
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
}
