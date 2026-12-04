import React,{useEffect,useMemo,useRef,useState} from 'react';
import {PublishPanel} from './publish-panel';
import {Button} from './ui';
import {publishProblems} from './publish-wording';
import type {EditorBridge,Hosting,Project} from './model';
import type {PublishBridge,PublishProblem,PublishStatus,PublishProgress,PublishStep,PublishDestinationId,PublishSetupByDestination,PublishSetupCheckByDestination} from './publish-model';

type DesktopStatus=Omit<PublishStatus,'destinations'>;
type DesktopResult={state:'in-sync'|'failed'|'stopped';problems?:PublishProblem[]};
type DesktopProgress={step:'checking'|'building'|'uploading'|'confirming'|'finished';canStop:boolean};
type PublishDesktop=EditorBridge & {
  getPublishStatus(p:Project,h:Hosting,options:{online:boolean;destination?:'github'}):Promise<DesktopStatus>;
  checkPublishSetup(input:{destination:'github';setup:{name:string;private:boolean;webPage:boolean}}):Promise<{availability?:'free'|'empty'|'this-tour';private?:boolean;problems?:PublishProblem[]}>;
  publishNow(p:Project,h:Hosting,input:Parameters<PublishBridge['publishNow']>[2]):Promise<DesktopResult>;
  stopPublishing():Promise<boolean>;
  onPublishProgress(callback:(p:DesktopProgress)=>void):()=>void;
};
const destinations:PublishStatus['destinations']={
 local:{name:'A folder on this computer',sentence:'Keep a copy you can open or host.',available:false,needs:[],limits:{}},
 github:{name:'GitHub',sentence:'Keep a versioned copy on GitHub.',available:true,needs:[],limits:{maxFileBytes:104857600}},
 cloudflare:{name:'Cloudflare',sentence:'Publish to a web address.',available:false,needs:[],limits:{}},
};
const steps:Record<DesktopProgress['step'],PublishStep>={checking:'checking',building:'building',uploading:'sending',confirming:'verifying',finished:'verifying'};
const unsupported=async():Promise<never>=>{throw Error('This action is not available in this publishing preview.');};
const generic=(code:PublishProblem['code']='no-answer'):PublishProblem=>({code,values:{}});
const issue=(problem?:PublishProblem):PublishProblem=>problem&&Object.hasOwn(publishProblems,problem.code)?{...problem,values:problem.values??{}}:{...generic(),technical:problem?.technical};

export function EditorPublishing({project,hosting,onClose,onLegacy}:{project:Project;hosting:Hosting;onClose:()=>void;onLegacy:()=>void}){
 const desktop=window.studio as PublishDesktop;
 const current=useRef(false),last=useRef<PublishStatus|null>(null);
 const [device,setDevice]=useState<{code:string}|null>(null),[signing,setSigning]=useState(false),[signInError,setSignInError]=useState(false);
 useEffect(()=>desktop.onGithubDevice(setDevice),[desktop]);
 const bridge=useMemo<PublishBridge>(()=>{
   const load=async(p:Project,h:Hosting,online:boolean):Promise<PublishStatus>=>{
    try{
     const raw=await desktop.getPublishStatus(p,h,{online,...current.current?{destination:'github' as const}:{}});
     const hasGithub=raw.current==='github';
     const auth=current.current?await desktop.getGithubState().catch(()=>null):null;
     const state=hasGithub?raw.state:'never';
     const result:PublishStatus={...(hasGithub?raw:{links:[]}),current:current.current?'github':null,state,destinations};
     if(auth?.authenticated)result.account=auth.login;
     if(current.current&&hasGithub&&(raw.copyOf||raw.webPage&&raw.webPage.state!=='off')){
       last.current=result;
       return {...result,state:'problem',problem:{...generic('no-answer'),technical:raw.copyOf?'This is a copy of another published tour. Use the existing publishing tools to choose its destination.':'This site uses GitHub Pages. Use the existing publishing tools for it until Pages is ready in the new panel.'}};
     }
     last.current=result;return result;
    }catch{return {current:current.current?'github':null,state:current.current?'problem':'never',links:[],destinations,problem:generic()};}
   };
   return {
    getPublishStatus:(p,h,{online})=>load(p,h,online),
    showDestination:async()=>{current.current=true;return load(project,hosting,true);},
    checkPublishSetup:async <D extends PublishDestinationId>(id:D,values:PublishSetupByDestination[D]):Promise<PublishSetupCheckByDestination[D]>=>{
      if(id!=='github')return unsupported();
      const checked=await desktop.checkPublishSetup({destination:'github',setup:values as Parameters<PublishDesktop['checkPublishSetup']>[0]['setup']});
      const state=checked.availability==='this-tour'?'holds-this-tour':checked.availability?'free':checked.problems?.[0]?.code==='file-in-the-way'?'holds-something-else':'not-allowed';
      return {state,private:checked.private} as PublishSetupCheckByDestination[D];
    },
    publishNow:async(p,h,request)=>{
      const before=last.current;
      if(request.destination!=='github'||!before||before.copyOf||before.webPage&&before.webPage.state!=='off')return before??{current:'github',state:'problem',links:[],destinations,problem:generic()};
      const existing=before?.links.find(link=>link.kind==='repository')?.address;
      try{
       const result=await desktop.publishNow(p,h,{...request,setup:{...request.setup,name:existing?new URL(existing).pathname.slice(1):request.setup.name,webPage:false}});
       if(result.state==='in-sync')return load(p,h,false);
       return {...before,current:'github',links:before?.links??[],destinations,state:'problem',problem:issue(result.problems?.[0])};
      }catch{return {...before,current:'github',links:before?.links??[],destinations,state:'problem',problem:generic()};}
    },
    stopPublish:async()=>{await desktop.stopPublishing();},
    onPublishProgress:callback=>desktop.onPublishProgress(p=>{
      const step=steps[p.step];if(!step)return;
      const progress:PublishProgress={step,index:Object.keys(steps).indexOf(p.step)+1,of:5,canStop:p.canStop};
      callback(progress);
    }),
    listPublishedVersions:async()=>({kept:false}),putBack:unsupported,setWebPage:unsupported,
    findPublishFolder:unsupported,usePublishFolder:unsupported,attachPublished:unsupported,planMovePublishFolder:unsupported,movePublishFolder:unsupported,
    openPublishFolder:unsupported,setSceneFilesHost:unsupported,checkSceneFilesHost:unsupported,forgetPublishing:unsupported,
   };
 },[desktop,project,hosting]);
 const signIn=async()=>{
  setSigning(true);setSignInError(false);
  try{setSignInError(!(await desktop.loginGithub()).authenticated);}
  catch{setSignInError(true);}
  finally{setDevice(null);setSigning(false);}
 };
 return <>
   <PublishPanel bridge={bridge} project={project} hosting={hosting} githubPreview onLegacy={onLegacy} onClose={signing?()=>{}:onClose} signIn={signIn}/>
   {signing&&<div className="modal-shade"><section className="dialog" role="dialog" aria-modal="true" aria-label="GitHub browser sign-in"><h2>GitHub browser sign-in</h2><p>{device?'Enter this code in your browser:':'Requesting the sign-in code…'}</p>{device&&<><strong>{device.code}</strong><div className="actions"><Button onClick={()=>void desktop.copyGithubCode()}>Copy sign-in code</Button><Button onClick={()=>void desktop.openGithubDevice()}>Open GitHub sign-in</Button></div></>}<Button onClick={()=>void desktop.cancelGithubLogin()}>Cancel sign-in</Button></section></div>}
   {signInError&&!signing&&<div className="modal-shade"><section className="dialog" role="alertdialog" aria-modal="true" aria-label="GitHub sign-in did not complete"><p>GitHub sign-in did not complete. You can try again or close Publish.</p><Button onClick={()=>setSignInError(false)}>Back to Publish</Button></section></div>}
 </>;
}
