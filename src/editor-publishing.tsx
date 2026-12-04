import React,{useEffect,useMemo,useRef,useState} from 'react';
import {PublishPanel} from './publish-panel';
import {EditorSceneHosting} from './editor-scene-hosting';
import {Button} from './ui';
import {cloudflareProblems,publishProblems} from './publish-wording';
import * as cfText from './cloudflare-panel-text';
import {progressFrom,setupCheckFrom,sizeFrom,versionsFrom,type DesktopCheck,type DesktopProgress,type DesktopProblem,type DesktopStorage,type DesktopVersions} from './editor-publish-map';
import {splatReference,collisionReference} from '../shared/project.mjs';
import type {EditorBridge,Hosting,Project} from './model';
import type {CloudflareBridge,PublishBridge,PublishProblem,PublishStatus,PublishDestinationId,PublishSetupByDestination,PublishSetupCheckByDestination} from './publish-model';

type ActiveDestination=PublishDestinationId;
type DesktopStatus=Omit<PublishStatus,'destinations'>;
type DesktopResult={state:'in-sync'|'failed'|'stopped'|'problem'|'earlier-published';problems?:DesktopProblem[];storage?:DesktopStorage;links?:PublishStatus['links']};
type PublishDesktop=EditorBridge & Required<Pick<CloudflareBridge,'connectCloudflare'|'getCloudflareConnection'|'checkCloudflareConnection'|'acknowledgeCloudflareNotice'|'disconnectCloudflare'|'getCloudflareTokenHelp'|'openCloudflareTokenPage'|'getCloudflareDashboardLinks'|'openCloudflareDashboard'|'getCloudflareNotice'|'openLicence'|'checkPublishedAgain'|'listCloudflareTours'|'changeCloudflareTour'>> & {
  getPublishStatus(p:Project,h:Hosting,options:{online:boolean;destination?:ActiveDestination}):Promise<DesktopStatus>;
  checkPublishSetup(input:{destination:ActiveDestination;setup:PublishSetupByDestination[ActiveDestination]}):Promise<DesktopCheck>;
  publishNow(p:Project,h:Hosting,input:Parameters<PublishBridge['publishNow']>[2]):Promise<DesktopResult>;
  stopPublishing():Promise<boolean>;
  onPublishProgress(callback:(p:DesktopProgress)=>void):()=>void;
  openLocalPublishFolder():Promise<void>;
  listPublishedVersions():Promise<DesktopVersions>;
  putBack(id:string):Promise<DesktopResult>;
  deleteEarlierVersions():Promise<DesktopResult>;
  attachPublished(input:{address:string;confirm?:'connect'}):Promise<unknown>;
  forgetPublishing(destination:ActiveDestination):Promise<boolean>;
  detachPublishCopy():Promise<void>;
};
const destinations:PublishStatus['destinations']={
 local:{name:'A folder on this computer',sentence:'Keep a copy you can open or host.',available:true,needs:[],limits:{}},
 github:{name:'GitHub',sentence:'Keep a versioned copy on GitHub.',available:true,needs:[],limits:{maxFileBytes:104857600}},
 cloudflare:{name:cfText.tile.name,sentence:cfText.tile.sentence,available:true,needs:[],limits:{maxFileBytes:26214400}},
};
const isActive=(id:PublishDestinationId|null|undefined):id is ActiveDestination=>id==='github'||id==='local'||id==='cloudflare';
const unsupported=async():Promise<never>=>{throw Error('This action is not available in this publishing preview.');};
const generic=(code:PublishProblem['code']='no-answer'):PublishProblem=>({code,values:{}});
const known=(code:string)=>Object.hasOwn(publishProblems,code)||Object.hasOwn(cloudflareProblems,code)||code==='storage-off';
const issue=(problem?:DesktopProblem):PublishProblem=>problem&&known(problem.code)?{...problem,code:problem.code as PublishProblem['code'],values:(problem.values??{}) as PublishProblem['values']}:{...generic(),technical:problem?.technical};

export async function readSavedPublishStatus(project:Project,hosting:Hosting){
 return (window.studio as PublishDesktop|undefined)?.getPublishStatus(project,hosting,{online:false});
}
export function EditorPublishing({project,hosting,onClose,onLegacy,onStatus,onHosting}:{project:Project;hosting:Hosting;onClose:()=>void;onLegacy:()=>void;onStatus:(value:DesktopStatus)=>void;onHosting:(hosting:Hosting)=>void}){
 const desktop=window.studio as PublishDesktop;
 const [showHosting,setShowHosting]=useState(false);
 const [copyDecision,setCopyDecision]=useState(false);
 const keepCopyDestination=useRef(false);
 const current=useRef<ActiveDestination|undefined>(undefined),last=useRef<PublishStatus|null>(null),firstLoad=useRef(true);
 const estimate=useRef<{project:Project;hosting:Hosting;promise:ReturnType<EditorBridge['estimateWebsite']>}|null>(null);
 const [device,setDevice]=useState<{code:string}|null>(null),[signing,setSigning]=useState(false),[signInError,setSignInError]=useState(false);
 useEffect(()=>desktop.onGithubDevice(setDevice),[desktop]);
 const bridge=useMemo<PublishBridge>(()=>{
   // The tour's size for the Cloudflare guide (K41, K3a, K3b): estimated once per opening; a failed preflight's storage summary replaces the large-file part.
   let storage:DesktopStorage|null=null;
   const estimateOf=(p:Project,h:Hosting)=>{
    if(estimate.current?.project!==p||estimate.current.hosting!==h)estimate.current={project:p,hosting:h,promise:desktop.estimateWebsite(p,h,false)};
    return estimate.current.promise.catch(()=>null);
   };
   const sizeOf=async(p:Project,h:Hosting,recorded:PublishStatus['size'],never:boolean)=>{
    if(!never&&recorded)return recorded;
    return sizeFrom(await estimateOf(p,h),storage,recorded);
   };
   const load=async(p:Project,h:Hosting,online:boolean):Promise<PublishStatus>=>{
    try{
     const dest=current.current;
     const raw=await desktop.getPublishStatus(p,h,{online:online&&(dest==='github'||dest==='cloudflare'),...(dest?{destination:dest}:{})});
     if(!current.current&&isActive(raw.current))current.current=raw.current;
     const selected=current.current??null;
     const hasRecord=!!selected&&raw.current===selected;
     const account=selected==='github'&&online&&!raw.account?await desktop.getGithubState().catch(()=>null):null;
     const stamp=hasRecord?{state:raw.state,date:raw.last?.publishedAt}:undefined;
     const places=selected&&stamp?{...destinations,[selected]:{...destinations[selected],standing:stamp}}:destinations;
     const result:PublishStatus={...(hasRecord?raw:{links:[]}),current:selected,state:hasRecord?raw.state:'never',destinations:places};
     if(account?.authenticated)result.account=account.login;
     if(selected==='cloudflare'){const size=await sizeOf(p,h,hasRecord?raw.size:undefined,result.state==='never');if(size)result.size=size;}
     if(selected&&selected!=='cloudflare'&&result.state==='never'){
       const value=await estimateOf(p,h);
       if(value) {
         const hosted=new Set(p.scenes.flatMap(scene=>[splatReference(h.sceneUrls[scene.id]||scene.source,h,!!h.sceneUrls[scene.id]),scene.background?.type==='splat'?splatReference(scene.background.source,h):'',collisionReference(scene.collider,h)]).filter(ref=>/^https?:/i.test(ref)));
         result.size={bytes:value.bytes,hostedFiles:hosted.size,hostedBytes:0};
       }
     }
     if(keepCopyDestination.current)delete result.copyOf;
     if(hasRecord&&selected==='github'&&raw.webPage&&raw.webPage.state!=='off'){
       result.state='problem';
       result.problem={...generic('no-answer'),technical:'This site uses GitHub Pages. Use the existing publishing tools for it until Pages is ready in the new panel.'};
     }
     last.current=result;return result;
    }catch{return {current:current.current??null,state:current.current?'problem':'never',links:[],destinations,problem:generic()};}
   };
   const after=async(p:Project,h:Hosting,result:DesktopResult,before:PublishStatus):Promise<PublishStatus>=>{
    if(result.state==='in-sync'||result.state==='earlier-published'){storage=null;const status=await load(p,h,false);onStatus(status);return status;}
    if(result.storage){storage=result.storage;}
    const status=result.state==='problem'?await load(p,h,false):before;
    const shown={...status,state:'problem' as const,problem:issue(result.problems?.[0])};
    if(result.links?.length)shown.links=result.links;
    if(current.current==='cloudflare'&&storage){const size=await sizeOf(p,h,status.size,true);if(size)shown.size=size;}
    return shown;
   };
   const cloudflare:CloudflareBridge={
    connectCloudflare:(token,options)=>desktop.connectCloudflare(token,options),
    getCloudflareConnection:options=>desktop.getCloudflareConnection(options),
    checkCloudflareConnection:options=>desktop.checkCloudflareConnection(options),
    acknowledgeCloudflareNotice:()=>desktop.acknowledgeCloudflareNotice(),
    disconnectCloudflare:()=>desktop.disconnectCloudflare(),
    getCloudflareTokenHelp:()=>desktop.getCloudflareTokenHelp(),
    openCloudflareTokenPage:form=>desktop.openCloudflareTokenPage(form),
    getCloudflareDashboardLinks:(page,options)=>desktop.getCloudflareDashboardLinks(page,options),
    openCloudflareDashboard:(page,options)=>desktop.openCloudflareDashboard(page,options),
    getCloudflareNotice:()=>desktop.getCloudflareNotice(),
    openLicence:()=>desktop.openLicence(),
    checkPublishedAgain:()=>desktop.checkPublishedAgain(),
    listCloudflareTours:()=>desktop.listCloudflareTours(),
    changeCloudflareTour:(name,how,options)=>desktop.changeCloudflareTour(name,how,options),
    deleteEarlierVersions:async()=>{const result=await desktop.deleteEarlierVersions();if(result?.state==='failed')throw Error(result.problems?.[0]?.technical||'Nothing was deleted.');return result;},
   };
   return {
    ...cloudflare,
    getPublishStatus:(p,h,{online})=>{const start=firstLoad.current;firstLoad.current=false;return load(p,h,online&&!start);},
    showDestination:async id=>{if(!isActive(id))return unsupported();current.current=id;return load(project,hosting,id!=='local');},
    checkPublishSetup:async <D extends PublishDestinationId>(id:D,values:PublishSetupByDestination[D]):Promise<PublishSetupCheckByDestination[D]>=>{
      if(!isActive(id))return unsupported();
      const checked=await desktop.checkPublishSetup({destination:id,setup:values});
      return setupCheckFrom(id,checked) as PublishSetupCheckByDestination[D];
    },
    publishNow:async(p,h,request)=>{
      const before=last.current;
      const dest=request.destination;
      if(!isActive(dest)||!before||before.current!==dest||before.copyOf||before.webPage&&before.webPage.state!=='off')return before??{current:current.current??null,state:'problem',links:[],destinations,problem:generic()};
      try{
       let input=request;
       if(request.destination==='github'){
         const existing=before.links.find(link=>link.kind==='repository')?.address;
         input={...request,setup:{...request.setup,name:existing?new URL(existing).pathname.slice(1):request.setup.name,webPage:false}};
       }else if(request.destination==='local'){
         input={...request,setup:{...request.setup,folder:request.setup.folder||before.folder||''}};
       }
       const result=await desktop.publishNow(p,h,keepCopyDestination.current?{...input,confirm:[...input.confirm,'keep-copy-destination']}:input);
       if(result.state==='in-sync')keepCopyDestination.current=false;
       return await after(p,h,result,before);
      }catch{return {...before,state:'problem',problem:generic()};}
    },
    stopPublish:async()=>{await desktop.stopPublishing();},
    onPublishProgress:callback=>desktop.onPublishProgress(event=>{
      const dest=current.current;if(!dest)return;
      const progress=progressFrom(dest,event);if(progress)callback(progress);
    }),
    listPublishedVersions:async()=>versionsFrom(await desktop.listPublishedVersions()),
    putBack:async id=>{
      const before=last.current;if(!before||current.current!=='cloudflare')return unsupported();
      try{return await after(project,hosting,await desktop.putBack(id),before);}catch{return {...before,state:'problem',problem:generic()};}
    },
    attachPublished:(async(input:{address:string;confirm?:'connect'})=>{
      if(current.current!=='cloudflare'||input.confirm!=='connect')return unsupported();
      await desktop.attachPublished({address:input.address,confirm:'connect'});
      const status=await load(project,hosting,true);onStatus(status);return status;
    }) as unknown as PublishBridge['attachPublished'],
    forgetPublishing:async id=>{
      if(id!=='cloudflare')return unsupported();
      await desktop.forgetPublishing(id);current.current=undefined;
      const status=await load(project,hosting,false);onStatus(status);return status;
    },
    setWebPage:unsupported,findPublishFolder:unsupported,usePublishFolder:unsupported,planMovePublishFolder:unsupported,movePublishFolder:unsupported,
    openPublishFolder:async()=>{if(current.current!=='local')return unsupported();await desktop.openLocalPublishFolder();},
    setSceneFilesHost:unsupported,checkSceneFilesHost:unsupported,
   };
 },[desktop,project,hosting,onStatus]);
 const signIn=async()=>{
  setSigning(true);setSignInError(false);
  try{setSignInError(!(await desktop.loginGithub()).authenticated);}
  catch{setSignInError(true);}
  finally{setDevice(null);setSigning(false);}
 };
 const readStandings=async()=>{
  const places=await Promise.all((['local','github'] as const).map(async id=>[id,await desktop.getPublishStatus(project,hosting,{online:false,destination:id}).catch(()=>null)] as const));
  const out={...destinations};
  for(const [id,value] of places)if(value?.current===id)out[id]={...out[id],standing:{state:value.state,date:value.last?.publishedAt}};
  return out;
 };
 const resolveCopy=async(choice:'new'|'keep')=>{
  if(copyDecision)return;
  setCopyDecision(true);
  try{
   if(choice==='new'){await desktop.detachPublishCopy();current.current=undefined;keepCopyDestination.current=false;firstLoad.current=true;onStatus({current:null,state:'never',links:[]});}
   else keepCopyDestination.current=true;
  }finally{setCopyDecision(false);}
 };
 if(showHosting)return <EditorSceneHosting project={project} hosting={hosting} onApply={value=>{onHosting(value);setShowHosting(false);}} onClose={()=>setShowHosting(false)}/>;
 return <>
   <PublishPanel bridge={bridge} project={project} hosting={hosting} githubPreview onLegacy={onLegacy} onCopyDecision={resolveCopy} readStandings={readStandings} onSceneFiles={()=>setShowHosting(true)} chooseLocalFolder={desktop.choosePublicationFolder} onClose={signing?()=>{}:onClose} signIn={signIn}/>
   {signing&&<div className="modal-shade"><section className="dialog" role="dialog" aria-modal="true" aria-label="GitHub browser sign-in"><h2>GitHub browser sign-in</h2><p>{device?'Enter this code in your browser:':'Requesting the sign-in code…'}</p>{device&&<><strong>{device.code}</strong><div className="actions"><Button onClick={()=>void desktop.copyGithubCode()}>Copy sign-in code</Button><Button onClick={()=>void desktop.openGithubDevice()}>Open GitHub sign-in</Button></div></>}<Button onClick={()=>void desktop.cancelGithubLogin()}>Cancel sign-in</Button></section></div>}
   {signInError&&!signing&&<div className="modal-shade"><section className="dialog" role="alertdialog" aria-modal="true" aria-label="GitHub sign-in did not complete"><p>GitHub sign-in did not complete. You can try again or close Publish.</p><Button onClick={()=>setSignInError(false)}>Back to Publish</Button></section></div>}
 </>;
}
