import React,{useEffect,useMemo,useRef,useState} from 'react';
import {PublishPanel} from './publish-panel';
import {EditorSceneHosting} from './editor-scene-hosting';
import {Button} from './ui';
import {publishProblems} from './publish-wording';
import {localFolderCheck,githubNameState,type DesktopSetupCheck} from './editor-publish-map';
import {splatReference,collisionReference} from '../shared/project.mjs';
import type {EditorBridge,Hosting,Project} from './model';
import type {PublishBridge,PublishProblem,PublishStatus,PublishProgress,PublishStep,PublishDestinationId,PublishSetupByDestination,PublishSetupCheckByDestination,FindPublishFolderResult,FoundPublishedTour,PublishMovePlan} from './publish-model';

type ActiveDestination='local'|'github';
type DesktopStatus=Omit<PublishStatus,'destinations'>;
type DesktopResult={state:'in-sync'|'failed'|'stopped'|'updated-elsewhere';remoteHead?:string;updatedAt?:string;problems?:PublishProblem[];webPage?:NonNullable<PublishStatus['webPage']>['state'];webAddress?:string;message?:string};
type DesktopProgress={step:'checking'|'building'|'uploading'|'confirming'|'waiting'|'finished';canStop:boolean};
type DesktopCheck=DesktopSetupCheck;
type PublishDesktop=EditorBridge & {
  getPublishStatus(p:Project,h:Hosting,options:{online:boolean;destination?:ActiveDestination}):Promise<DesktopStatus>;
  checkPublishSetup(input:{destination:ActiveDestination;setup:PublishSetupByDestination[ActiveDestination]}):Promise<DesktopCheck>;
  publishNow(p:Project,h:Hosting,input:Parameters<PublishBridge['publishNow']>[2]):Promise<DesktopResult>;
  setPublishWebPage(on:boolean,options:Parameters<PublishBridge['setWebPage']>[1]):Promise<DesktopResult>;
  publishWebPageAvailable(p:Project,h:Hosting,setup:PublishSetupByDestination['github']):Promise<{available:boolean;reason?:string}>;
  stopPublishing():Promise<boolean>;
  onPublishProgress(callback:(p:DesktopProgress)=>void):()=>void;
  openLocalPublishFolder():Promise<void>;
  detachPublishCopy():Promise<void>;
  findPublishFolder(destination:ActiveDestination):Promise<FindPublishFolderResult>;
  usePublishFolder(destination:ActiveDestination,folder:string):Promise<void>;
  attachPublished(address:string,connect:boolean):Promise<{ok:boolean;code?:string;message?:string;title?:string;publishedAt?:string;versions?:number;sameTour?:boolean;hasProjectIdentity?:boolean;private?:boolean;webPage?:boolean;webAddress?:string;estimateBytes?:number}>;
  planMovePublishFolder():Promise<PublishMovePlan|null>;
  movePublishFolder(target:string):Promise<{from:string;to:string}>;
  openGithubPublishFolder():Promise<void>;
};
const destinations:PublishStatus['destinations']={
 local:{name:'A folder on this computer',sentence:'Keep a copy you can open or host.',available:true,needs:[],limits:{}},
 github:{name:'GitHub',sentence:'Keep a versioned copy on GitHub.',available:true,needs:[],limits:{maxFileBytes:104857600}},
 cloudflare:{name:'Cloudflare',sentence:'Publish to a web address.',available:false,needs:[],limits:{}},
};
const isActive=(id:PublishDestinationId|null|undefined):id is ActiveDestination=>id==='github'||id==='local';
const steps:Record<DesktopProgress['step'],PublishStep>={checking:'checking',building:'building',uploading:'sending',confirming:'verifying',waiting:'waiting-for-web-page',finished:'verifying'};
const unsupported=async():Promise<never>=>{throw Error('This action is not available in this publishing preview.');};
const generic=(code:PublishProblem['code']='no-answer'):PublishProblem=>({code,values:{}});
const issue=(problem?:PublishProblem):PublishProblem=>problem&&Object.hasOwn(publishProblems,problem.code)?{...problem,values:problem.values??{}}:{...generic(),technical:problem?.technical};

export async function readSavedPublishStatus(project:Project,hosting:Hosting){
 return (window.studio as PublishDesktop|undefined)?.getPublishStatus(project,hosting,{online:false});
}
export function EditorPublishing({project,hosting,onClose,onLegacy,onStatus,onHosting}:{project:Project;hosting:Hosting;onClose:()=>void;onLegacy:()=>void;onStatus:(value:DesktopStatus)=>void;onHosting:(hosting:Hosting)=>void}){
 const desktop=window.studio as PublishDesktop;
 const [showHosting,setShowHosting]=useState(false);
 const [copyDecision,setCopyDecision]=useState(false);
 const keepCopyDestination=useRef(false);
 const current=useRef<ActiveDestination|undefined>(undefined),last=useRef<PublishStatus|null>(null),firstLoad=useRef(true);
 const oldFolder=useRef(''),signInMissing=useRef(false);
 const estimate=useRef<{project:Project;hosting:Hosting;promise:ReturnType<EditorBridge['estimateWebsite']>}|null>(null);
 const [device,setDevice]=useState<{code:string}|null>(null),[signing,setSigning]=useState(false),[signInError,setSignInError]=useState(false);
 useEffect(()=>desktop.onGithubDevice(setDevice),[desktop]);
 const bridge=useMemo<PublishBridge>(()=>{
   const load=async(p:Project,h:Hosting,online:boolean):Promise<PublishStatus>=>{
    try{
     const dest=current.current;
     const raw=await desktop.getPublishStatus(p,h,{online:online&&dest==='github',...(dest?{destination:dest}:{})});
     if(!current.current&&isActive(raw.current))current.current=raw.current;
     const selected=current.current??null;
     const hasRecord=!!selected&&raw.current===selected;
     const account=selected==='github'&&online&&!raw.account&&!signInMissing.current?await desktop.getGithubState().catch(()=>null):null;
     if(account&&account.available===false)signInMissing.current=true;
     const stamp=hasRecord?{state:raw.state,date:raw.last?.publishedAt}:undefined;
     const places=selected&&stamp?{...destinations,[selected]:{...destinations[selected],standing:stamp}}:destinations;
     const result:PublishStatus={...(hasRecord?raw:{links:[]}),current:selected,state:hasRecord?raw.state:'never',destinations:places};
     if(account?.authenticated)result.account=account.login;
     // A build without the GitHub sign-in tool can't sign in: say so (as Tour history does) instead of offering a sign-in that fails.
     if(selected==='github'&&signInMissing.current&&!result.account&&(result.state==='never'||result.state==='sign-in-needed')){result.state='problem';result.problem=generic('no-github-support');}
     if(selected&&result.state==='never'){
       if(estimate.current?.project!==p||estimate.current.hosting!==h)estimate.current={project:p,hosting:h,promise:desktop.estimateWebsite(p,h,false)};
       const value=await estimate.current.promise.catch(()=>null);
       if(value) {
         const hosted=new Set(p.scenes.flatMap(scene=>[splatReference(h.sceneUrls[scene.id]||scene.source,h,!!h.sceneUrls[scene.id]),scene.background?.type==='splat'?splatReference(scene.background.source,h):'',collisionReference(scene.collider,h)]).filter(ref=>/^https?:/i.test(ref)));
         result.size={bytes:value.bytes,hostedFiles:hosted.size,hostedBytes:0};
       }
     }
     if(keepCopyDestination.current)delete result.copyOf;
     last.current=result;return result;
    }catch{return {current:current.current??null,state:current.current?'problem':'never',links:[],destinations,problem:generic()};}
   };
   const attach=async(options:{address:string;confirm?:'connect'}):Promise<PublishStatus|{found:FoundPublishedTour}>=>{
    const r=await desktop.attachPublished(options.address,options.confirm==='connect');
    if(!r.ok)throw Error(r.message||'Studio could not connect that website.');
    if(options.confirm){current.current='github';const status=await load(project,hosting,false);onStatus(status);return status;}
    return {found:{title:r.title||options.address,publishedAt:r.publishedAt||'',versions:r.versions??0,sameTour:r.sameTour===true,hasProjectIdentity:r.hasProjectIdentity,private:r.private===true,webPage:r.webPage?{state:'on',address:r.webAddress}:{state:'off'},bytes:r.estimateBytes??0}};
   };
   const withWebResult=(status:PublishStatus,result:DesktopResult):PublishStatus=>{
    if(!result.webPage)return status;
    const next={...status,webPage:{state:result.webPage,address:result.webAddress}};
    if(result.webPage==='refused'||result.webPage==='failed'){
     next.state='problem';
     next.problem={...generic(result.webPage==='refused'?'web-page-refused':'web-page-failed'),technical:result.message};
    }
    last.current=next;onStatus(next);return next;
   };
   return {
    getPublishStatus:(p,h,{online})=>{const start=firstLoad.current;firstLoad.current=false;return load(p,h,online&&!start);},
    showDestination:async id=>{if(!isActive(id))return unsupported();current.current=id;return load(project,hosting,id==='github');},
    checkPublishSetup:async <D extends PublishDestinationId>(id:D,values:PublishSetupByDestination[D]):Promise<PublishSetupCheckByDestination[D]>=>{
      if(!isActive(id))return unsupported();
      const checked=await desktop.checkPublishSetup({destination:id,setup:values as PublishSetupByDestination[ActiveDestination]});
      if(id==='local')return localFolderCheck(checked) as PublishSetupCheckByDestination[D];
      const state=githubNameState(checked);
      const webPage=state==='free'||state==='holds-this-tour'?await desktop.publishWebPageAvailable(project,hosting,values as PublishSetupByDestination['github']).catch(()=>null):null;
      return {state,private:checked.private,webPage:webPage??undefined} as PublishSetupCheckByDestination[D];
    },
    publishNow:async(p,h,request)=>{
      const before=last.current;
      const dest=request.destination;
      if(!isActive(dest)||!before||before.current!==dest||before.copyOf)return before??{current:current.current??null,state:'problem',links:[],destinations,problem:generic()};
      try{
       let input=request;
       if(request.destination==='github'){
         const existing=before.links.find(link=>link.kind==='repository')?.address;
         input={...request,setup:{...request.setup,name:existing?new URL(existing).pathname.slice(1):request.setup.name,webPage:existing?before.webPage?.state==='on'||before.webPage?.state==='behind'||before.webPage?.state==='failed':request.setup.webPage}};
       }else if(request.destination==='local'){
         input={...request,setup:{...request.setup,folder:request.setup.folder||before.folder||''}};
       }
       const result=await desktop.publishNow(p,h,keepCopyDestination.current?{...input,confirm:[...input.confirm,'keep-copy-destination']}:input);
       if(result.state==='in-sync'){keepCopyDestination.current=false;const status=await load(p,h,false);onStatus(status);return dest==='github'?withWebResult(status,result):status;}
       if(result.state==='updated-elsewhere'){
        const status={...before,state:'updated-elsewhere' as const,remoteHead:result.remoteHead,updatedAt:result.updatedAt};last.current=status;return status;
       }
       return {...before,state:'problem',problem:issue(result.problems?.[0])};
      }catch{return {...before,state:'problem',problem:generic()};}
    },
    stopPublish:async()=>{await desktop.stopPublishing();},
    onPublishProgress:callback=>desktop.onPublishProgress(p=>{
      const step=current.current==='local'&&p.step==='uploading'?'writing':steps[p.step];if(!step)return;
      const progress:PublishProgress={step,index:Object.keys(steps).indexOf(p.step)+1,of:Object.keys(steps).length,canStop:p.canStop};
      callback(progress);
    }),
    listPublishedVersions:async()=>({kept:false}),putBack:unsupported,
    setWebPage:async(on,options)=>{
      const before=last.current;
      if(before?.current!=='github'||before.copyOf)return before??await load(project,hosting,false);
      try {
       const result=await desktop.setPublishWebPage(on,options);
       if(result.state==='in-sync')return withWebResult(await load(project,hosting,false),result);
       return {...before,state:'problem',problem:issue(result.problems?.[0])};
      }catch{return {...before,state:'problem',problem:generic()};}
    },
    findPublishFolder:async()=>{if(!current.current)return {ok:false,reason:'cancelled'};const result=await desktop.findPublishFolder(current.current);return result.ok?{...result,title:project.title}:result.message?{ok:false,reason:'unreadable',message:result.message}:result;},
    usePublishFolder:async folder=>{if(!current.current)return unsupported();await desktop.usePublishFolder(current.current,folder);const status=await load(project,hosting,false);onStatus(status);return status;},
    attachPublished:attach as PublishBridge['attachPublished'],planMovePublishFolder:()=>desktop.planMovePublishFolder(),movePublishFolder:async target=>{const result=await desktop.movePublishFolder(target);oldFolder.current=result.from;return result;},
    openPublishFolder:async which=>{if(which==='old'&&oldFolder.current){await desktop.openPublicationFolder(oldFolder.current);return;}if(current.current==='github')await desktop.openGithubPublishFolder();else if(current.current==='local')await desktop.openLocalPublishFolder();},
    setSceneFilesHost:unsupported,checkSceneFilesHost:unsupported,forgetPublishing:unsupported,
   };
 },[desktop,project,hosting,onStatus]);
 const signIn=async()=>{
  const state=await desktop.getGithubState().catch(()=>null);
  if(state&&state.available===false){signInMissing.current=true;return;}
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
   <PublishPanel bridge={bridge} project={project} hosting={hosting} githubPreview githubPages folderRecovery onLegacy={onLegacy} onCopyDecision={resolveCopy} readStandings={readStandings} onSceneFiles={()=>setShowHosting(true)} chooseLocalFolder={desktop.choosePublicationFolder} onClose={signing?()=>{}:onClose} signIn={signIn}/>
   {signing&&<div className="modal-shade"><section className="dialog" role="dialog" aria-modal="true" aria-label="GitHub browser sign-in"><h2>GitHub browser sign-in</h2><p>{device?'Enter this code in your browser:':'Requesting the sign-in code…'}</p>{device&&<><strong>{device.code}</strong><div className="actions"><Button onClick={()=>void desktop.copyGithubCode()}>Copy sign-in code</Button><Button onClick={()=>void desktop.openGithubDevice()}>Open GitHub sign-in</Button></div></>}<Button onClick={()=>void desktop.cancelGithubLogin()}>Cancel sign-in</Button></section></div>}
   {signInError&&!signing&&<div className="modal-shade"><section className="dialog" role="alertdialog" aria-modal="true" aria-label="GitHub sign-in did not complete"><p>GitHub sign-in did not complete. You can try again or close Publish.</p><Button onClick={()=>setSignInError(false)}>Back to Publish</Button></section></div>}
 </>;
}
