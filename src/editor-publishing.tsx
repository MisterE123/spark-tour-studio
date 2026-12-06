import React,{useEffect,useMemo,useRef,useState} from 'react';
import {PublishPanel} from './publish-panel';
import {EditorSceneHosting} from './editor-scene-hosting';
import {Button} from './ui';
import {cloudflareProblems,fill,publishLogLines,publishProblems} from './publish-wording';
import * as panelText from './publish-panel-text';
import * as cfText from './cloudflare-panel-text';
import {createPublishLog,scrub,took} from './publish-log';
import {progressFrom,setupCheckFrom,sizeFrom,versionsFrom,type DesktopCheck,type DesktopProgress,type DesktopProblem,type DesktopStorage,type DesktopVersions} from './editor-publish-map';
import {splatReference,collisionReference} from '../shared/project.mjs';
import type {EditorBridge,Hosting,Project,Snapshot} from './model';
import type {GithubState} from './git-model';
import {attachError,noEmail,signInLine,signInProblem} from './github-sign-in';
import type {AttachChoice,SceneReadinessLine,CloudflareBridge,PublishBridge,PublishProblem,PublishStatus,PublishDestinationId,PublishSetupByDestination,PublishSetupCheckByDestination,FindPublishFolderResult,FoundPublishedTour,PublishMovePlan} from './publish-model';

type ActiveDestination=PublishDestinationId;
type DesktopStatus=Omit<PublishStatus,'destinations'>&{checked?:boolean;checkFailed?:boolean;checkReason?:'no-record'|'no-live'};
type DesktopResult={state:'in-sync'|'failed'|'stopped'|'problem'|'earlier-published'|'updated-elsewhere';verified?:boolean;remoteHead?:string;updatedAt?:string;problems?:DesktopProblem[];storage?:DesktopStorage;links?:PublishStatus['links'];webPage?:NonNullable<PublishStatus['webPage']>['state'];webAddress?:string;message?:string};
type PublishDesktop=EditorBridge & Required<Pick<CloudflareBridge,'connectCloudflare'|'getCloudflareConnection'|'checkCloudflareConnection'|'acknowledgeCloudflareNotice'|'disconnectCloudflare'|'getCloudflareTokenHelp'|'openCloudflareTokenPage'|'getCloudflareDashboardLinks'|'openCloudflareDashboard'|'getCloudflareNotice'|'openLicence'|'checkPublishedAgain'|'listCloudflareTours'|'changeCloudflareTour'>> & Pick<CloudflareBridge,'checkCloudflareLeftovers'|'removeCloudflareLeftovers'|'dismissCloudflareLeftover'|'getCloudflareVersionShape'|'setCloudflareOwnAddress'|'removeCloudflareOwnAddress'|'changeCloudflareOldSite'> & {
  getPublishStatus(p:Project,h:Hosting,options:{online:boolean;destination?:ActiveDestination;afterPublish?:boolean}):Promise<DesktopStatus>;
  checkPublishSetup(input:{destination:ActiveDestination;setup:PublishSetupByDestination[ActiveDestination]}):Promise<DesktopCheck>;
  publishNow(p:Project,h:Hosting,input:Parameters<PublishBridge['publishNow']>[2]):Promise<DesktopResult>;
  setPublishWebPage(on:boolean,options:Parameters<PublishBridge['setWebPage']>[1]):Promise<DesktopResult>;
  publishWebPageAvailable(p:Project,h:Hosting,setup:PublishSetupByDestination['github']):Promise<{available:boolean;reason?:string}>;
  stopPublishing():Promise<boolean>;
  onPublishProgress(callback:(p:DesktopProgress)=>void):()=>void;
  openLocalPublishFolder():Promise<void>;
  listPublishedVersions():Promise<DesktopVersions>;
  putBack(id:string):Promise<DesktopResult>;
  deleteEarlierVersions():Promise<DesktopResult>;
  forgetPublishing(destination:ActiveDestination):Promise<boolean>;
  detachPublishCopy():Promise<void>;
  findPublishFolder(destination:ActiveDestination):Promise<FindPublishFolderResult>;
  usePublishFolder(destination:ActiveDestination,folder:string):Promise<void>;
  attachPublished(address:string,connect:boolean,destination?:'cloudflare',options?:{project:Project;hosting:Hosting;how?:AttachChoice}):Promise<{ok:boolean;unreachable?:boolean;relation?:FoundPublishedTour['relation'];projectTitle?:string;snapshot?:Snapshot;projectRoot?:string;folder?:string;code?:string;message?:string;technical?:string;values?:Record<string,string>;title?:string;publishedAt?:string;versions?:number;sameTour?:boolean;hasProjectIdentity?:boolean;private?:boolean;webPage?:boolean;webAddress?:string;estimateBytes?:number}>;
  planMovePublishFolder():Promise<PublishMovePlan|null>;
  movePublishFolder(target:string):Promise<{from:string;to:string}>;
  openGithubPublishFolder():Promise<void>;
  checkPublishReadiness?(p:Project,h:Hosting):Promise<{lines:SceneReadinessLine[]}>;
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
// onOpenProject (issue #47): the recovered tour, now the open project, goes to the editor as Open project does; notice says
// where it was put and is shown in the panel that opens for it. confirmLeave asks before another project replaces unsaved work.
export function EditorPublishing({project,hosting,onClose,onStatus,onHosting,onLog,onShowScene,onOpenProject,confirmLeave,notice}:{project:Project;hosting:Hosting;onClose:()=>void;onStatus:(value:DesktopStatus)=>void;onHosting:(hosting:Hosting)=>void;onLog?:(line:string)=>void;onShowScene?:(sceneId:string)=>void;onOpenProject?:(snapshot:Snapshot,notice:string)=>void;confirmLeave?:()=>boolean;notice?:string}){
 const desktop=window.studio as PublishDesktop;
 // Read at the time of a failure, so a new function from the editor does not remake the bridge.
 const logTo=useRef(onLog);logTo.current=onLog;
 const [showHosting,setShowHosting]=useState(false);
 const [copyDecision,setCopyDecision]=useState(false);
 const keepCopyDestination=useRef(false);
 const current=useRef<ActiveDestination|undefined>(undefined),last=useRef<PublishStatus|null>(null),firstLoad=useRef(true);
 const oldFolder=useRef(''),signInMissing=useRef(false),finishedSignIn=useRef<GithubState|null>(null),loggedSignIn=useRef('');
 const estimate=useRef<{project:Project;hosting:Hosting;promise:ReturnType<EditorBridge['estimateWebsite']>}|null>(null);
 const [device,setDevice]=useState<{code:string}|null>(null),[signing,setSigning]=useState(false),[signInError,setSignInError]=useState(false);
 useEffect(()=>desktop.onGithubDevice(setDevice),[desktop]);
 const bridge=useMemo<PublishBridge>(()=>{
   // The tour's size for the Cloudflare guide (K41, K3a, K3b): estimated once per opening; a failed preflight's storage summary replaces the large-file part.
   let storage:DesktopStorage|null=null;
   const estimateOf=(p:Project,h:Hosting)=>{
    if(estimate.current?.project!==p||estimate.current.hosting!==h)estimate.current={project:p,hosting:h,promise:desktop.estimateWebsite(p,h)};
    return estimate.current.promise.catch(()=>null);
   };
   const sizeOf=async(p:Project,h:Hosting,recorded:PublishStatus['size'],never:boolean)=>{
    if(!never&&recorded)return recorded;
    return sizeFrom(await estimateOf(p,h),storage,recorded);
   };
   const load=async(p:Project,h:Hosting,online:boolean,afterPublish=false):Promise<PublishStatus>=>{
    try{
     const dest=current.current;
     const raw=await desktop.getPublishStatus(p,h,{online:online&&(dest==='github'||dest==='cloudflare'),...(dest?{destination:dest}:{}),...(afterPublish?{afterPublish:true}:{})});
     if(!current.current&&isActive(raw.current))current.current=raw.current;
     const selected=current.current??null;
     const hasRecord=!!selected&&raw.current===selected;
     const account=selected==='github'&&online&&!raw.account&&!signInMissing.current?await desktop.getGithubState().catch(()=>null):null;
     if(account&&account.available===false)signInMissing.current=true;
     const stamp=hasRecord?{state:raw.state,date:raw.last?.publishedAt,checked:raw.checked===true}:undefined;
     const places=selected&&stamp?{...destinations,[selected]:{...destinations[selected],standing:stamp}}:destinations;
     const result:PublishStatus={...(hasRecord?raw:{links:[]}),...(raw.sceneFiles?{sceneFiles:raw.sceneFiles}:{}),current:selected,state:hasRecord?raw.state:'never',destinations:places};
     if(account?.authenticated){result.account=account.login;finishedSignIn.current=null;loggedSignIn.current='';}
     // Issue #45: one clear state for a sign-in Studio cannot use (and the reason in the editor log, once per change).
     const unusable=selected==='github'&&(result.state==='never'||result.state==='sign-in-needed')?signInProblem(account,finishedSignIn.current):null;
     if(unusable){result.state='problem';result.problem=unusable;}
     const reported=selected==='github'&&result.state==='problem'&&result.problem&&/^sign-in-|^no-permission$/.test(result.problem.code)?result.problem:null;
     if(reported){const line=signInLine(reported);if(line!==loggedSignIn.current){loggedSignIn.current=line;logTo.current?.(line);}}
     // A build without the GitHub sign-in tool can't sign in: say so (as Tour history does) instead of offering a sign-in that fails.
     if(selected==='github'&&signInMissing.current&&!result.account&&(result.state==='never'||result.state==='sign-in-needed')){result.state='problem';result.problem=generic('no-github-support');}
     if(selected==='cloudflare'){const size=await sizeOf(p,h,hasRecord?raw.size:undefined,result.state==='never');if(size)result.size=size;}
     if(selected&&selected!=='cloudflare'&&result.state==='never'){
       const value=await estimateOf(p,h);
       if(value) {
         const hosted=new Set(p.scenes.flatMap(scene=>[splatReference(h.sceneUrls[scene.id]||scene.source,h,!!h.sceneUrls[scene.id]),scene.background?.type==='splat'?splatReference(scene.background.source,h):'',collisionReference(scene.collider,h)]).filter(ref=>/^https?:/i.test(ref)));
         // What the published tour loads from the internet: the desktop counts only scene files found where they are hosted (README 5.16).
         result.size={bytes:value.bytes,hostedFiles:raw.sceneFiles?raw.sceneFiles.hostedFiles:hosted.size,hostedBytes:0};
       }
     }
     // Issue #48: "up to date" only once the place's own newest version was read and matched. From the record alone the
     // panel says when it was last sent while it asks; asked without an answer, that Studio could not check.
     const asked=online&&(dest==='github'||dest==='cloudflare');
     delete result.check;delete (result as DesktopStatus).checked;delete (result as DesktopStatus).checkFailed;delete (result as DesktopStatus).checkReason;
     // The same for an earlier version put back: "An earlier version is on GitHub" only once GitHub's version was read.
     // Read, with nothing to compare (an old record, no version online): its own sentence (W11), not "could not check".
     if((selected==='github'||selected==='cloudflare')&&hasRecord&&(result.state==='in-sync'||result.state==='earlier-published')&&!raw.checked)result.check=raw.checkReason??(asked?'failed':'checking');
     if(keepCopyDestination.current)delete result.copyOf;
     last.current=result;return result;
    }catch{return {current:current.current??null,state:current.current?'problem':'never',links:[],destinations,problem:generic()};}
   };
   const after=async(p:Project,h:Hosting,result:DesktopResult,before:PublishStatus,quiet=false,published=false):Promise<PublishStatus>=>{
    // A publish whose last step read the place back (result.verified: GitHub's branch, the live Cloudflare version, the
    // folder's version file) has checked it: up to date without asking again. Anything else asks as on opening.
    if(result.state==='in-sync'||result.state==='earlier-published'){storage=null;const status=await load(p,h,false,published);if(result.state==='in-sync'&&result.verified&&status.state==='in-sync')delete status.check;onStatus(status);return status;}
    if(result.storage){storage=result.storage;}
    const status=result.state==='problem'?await load(p,h,false):before;
    const shown={...status,state:'problem' as const,problem:issue(result.problems?.[0])};
    if(result.links?.length)shown.links=result.links;
    // The failure and its Technical details go into the editor's status history too (a publish logs its own, publish-log.ts).
    const dest=current.current;
    const onLog=logTo.current;
    if(dest&&onLog&&!quiet){
     const words=dest==='cloudflare'?cfText.problem(shown.problem.code,shown.problem.values):panelText.problemText(shown.problem.code,shown.problem.values,dest);
     onLog(fill(publishLogLines.failed,{destination:destinations[dest].name,headline:words.headline||words.sentence,technical:result.problems?.[0]?.technical??''}).trim());
    }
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
    ...(desktop.getCloudflareVersionShape?{getCloudflareVersionShape:()=>desktop.getCloudflareVersionShape!()}:{}),
    // Own address and the old site after a new name (issue #51). Without these the panel never offers them.
    ...(desktop.setCloudflareOwnAddress?{setCloudflareOwnAddress:(o:{address:string;replace?:string})=>desktop.setCloudflareOwnAddress!(o)}:{}),
    ...(desktop.removeCloudflareOwnAddress?{removeCloudflareOwnAddress:(o:{address:string})=>desktop.removeCloudflareOwnAddress!(o)}:{}),
    ...(desktop.changeCloudflareOldSite?{changeCloudflareOldSite:(how:'move'|'keep'|'remove')=>desktop.changeCloudflareOldSite!(how)}:{}),
    ...(desktop.checkCloudflareLeftovers?{checkCloudflareLeftovers:(o?:{name?:string})=>desktop.checkCloudflareLeftovers!(o),removeCloudflareLeftovers:(o?:{name?:string})=>desktop.removeCloudflareLeftovers!(o),dismissCloudflareLeftover:(n:string)=>desktop.dismissCloudflareLeftover!(n)}:{}),
    deleteEarlierVersions:async()=>{
      const name=current.current?destinations[current.current].name:'',say=(line:string)=>logTo.current?.(scrub(line));
      say(fill(publishLogLines.deleteStart,{destination:name}));
      const result=await desktop.deleteEarlierVersions() as DesktopResult&{deleted?:unknown[];skipped?:unknown[]};
      if(result?.state==='failed'){say(fill(publishLogLines.failed,{destination:name,headline:cfText.deleteOutcome(0,0),technical:result.problems?.[0]?.technical??''}));throw Error(result.problems?.[0]?.technical||'Nothing was deleted.');}
      say(fill(publishLogLines.deleteDone,{destination:name,outcome:cfText.deleteOutcome(result?.deleted?.length??0,result?.skipped?.length??0)}));
      return result;
    },
   };
   const attach=async(options:{address:string;confirm?:AttachChoice}):Promise<PublishStatus|{found:FoundPublishedTour}>=>{
    if(current.current==='cloudflare'){
     // Cloudflare: connect this project to a tour found by its link (K39); the desktop checks Studio's marks.
     const r=await desktop.attachPublished(options.address,options.confirm==='connect','cloudflare');
     if(!r.ok)throw Error(r.message||'Studio could not connect that tour.');
     if(!options.confirm)return unsupported();
     const status=await load(project,hosting,true);onStatus(status);return status;
    }
    // A new project folder replaces the open project: ask first when it has unsaved changes.
    if(options.confirm==='open-new'&&confirmLeave&&!confirmLeave())return last.current??await load(project,hosting,false);
    const r=await desktop.attachPublished(options.address,!!options.confirm,undefined,{project,hosting,...(options.confirm?{how:options.confirm}:{})});
    if(!r.ok){
     const refusal=attachError(r);
     // The reason goes to the editor log too (issue #45), without token or e-mail.
     const line=r.code?.startsWith('sign-in-')?signInLine({code:r.code as PublishProblem['code'],values:r.values??{},technical:r.technical}):scrub(fill(publishLogLines.connect,{destination:'GitHub',headline:refusal.message,technical:noEmail(r.technical??'')}).trim());
     logTo.current?.(line);
     throw refusal;
    }
    if(options.confirm&&r.snapshot){
     // The published tour is now the open project (issue #47): the editor opens it; the panel opens again for it.
     const words=panelText.connect.opened(r.title||options.address,r.projectRoot||'',r.folder||'');
     logTo.current?.(words);onOpenProject?.(r.snapshot,words);
     current.current='github';return last.current??{current:'github',state:'never',links:[],destinations};
    }
    if(options.confirm){current.current='github';const status=await load(project,hosting,false);onStatus(status);return status;}
    return {found:{relation:r.relation,projectTitle:r.projectTitle,title:r.title||options.address,publishedAt:r.publishedAt||'',versions:r.versions??0,sameTour:r.sameTour===true,hasProjectIdentity:r.hasProjectIdentity,private:r.private===true,webPage:r.webPage?{state:'on',address:r.webAddress}:{state:'off'},bytes:r.estimateBytes??0}};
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
    ...cloudflare,
    // The warnings before publishing (issue #44): read from the same file list as Validate project.
    ...(desktop.checkPublishReadiness?{checkReadiness:(p:Project,h:Hosting)=>desktop.checkPublishReadiness!(p,h)}:{}),
    getPublishStatus:async(p,h,{online})=>{
      const start=firstLoad.current;firstLoad.current=false;
      const first=await load(p,h,online&&!start);
      // Cloudflare: the first look is from this computer only; then Cloudflare is asked at once, so a tour deleted
      // there (and its name reused) is not shown as online and up to date (R12).
      if(start&&online&&current.current==='cloudflare'&&first.state!=='never')return load(p,h,true);
      return first;
    },
    showDestination:async id=>{if(!isActive(id))return unsupported();current.current=id;return load(project,hosting,id!=='local');},
    checkPublishSetup:async <D extends PublishDestinationId>(id:D,values:PublishSetupByDestination[D]):Promise<PublishSetupCheckByDestination[D]>=>{
      if(!isActive(id))return unsupported();
      const checked=await desktop.checkPublishSetup({destination:id,setup:values});
      const shaped=setupCheckFrom(id,checked);
      if(id!=='github')return shaped as PublishSetupCheckByDestination[D];
      // GitHub: whether the web page can be switched on (main's P2).
      const state=(shaped as {state:string}).state;
      const webPage=state==='free'||state==='holds-this-tour'?await desktop.publishWebPageAvailable(project,hosting,values as PublishSetupByDestination['github']).catch(()=>null):null;
      return {...shaped,webPage:webPage??undefined} as PublishSetupCheckByDestination[D];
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
       // The editor's status history: this publish from start to result (publish-log.ts).
       const where=dest==='local'?(input.setup as PublishSetupByDestination['local']).folder:(input.setup as {name?:string}).name||before.links.find(link=>link.kind==='web'||link.kind==='repository')?.address||'';
       const emit=logTo.current;
       const log=emit?createPublishLog({destination:destinations[dest].name,where,emit}):null;
       const off=log?desktop.onPublishProgress(event=>log.progress(event)):()=>{};
       let result:DesktopResult;
       try{result=await desktop.publishNow(p,h,keepCopyDestination.current?{...input,confirm:[...input.confirm,'keep-copy-destination']}:input);}
       catch(error){off();log?.finish({state:'failed',problems:[{technical:error instanceof Error?error.message:''}]},{headline:generic().code});throw error;}
       off();
       if(result.state==='updated-elsewhere'){
        const status={...before,state:'updated-elsewhere' as const,remoteHead:result.remoteHead,updatedAt:result.updatedAt};last.current=status;return status;
       }
       if(result.state==='in-sync')keepCopyDestination.current=false;
       const status=await after(p,h,result,before,!!log,true);
       if(log){
        const problem=status.problem;
        const words=problem?(dest==='cloudflare'?cfText.problem(problem.code,problem.values):panelText.problemText(problem.code,problem.values,dest)):null;
        const address=status.links.find(link=>link.kind==='web')?.address||status.links.find(link=>link.kind==='repository'||link.kind==='folder')?.address;
        log.finish(result as DesktopResult&{unchanged?:boolean;commit?:string},{versionId:status.last?.id,address,headline:words?words.headline||words.sentence:'',sentence:words?.sentence||''});
       }
       return dest==='github'&&result.state==='in-sync'?withWebResult(status,result):status;
      }catch{return {...before,state:'problem',problem:generic()};}
    },
    stopPublish:async()=>{await desktop.stopPublishing();},
    onPublishProgress:callback=>desktop.onPublishProgress(event=>{
      const dest=current.current;if(!dest)return;
      const progress=progressFrom(dest,event);if(progress)callback(progress);
    }),
    listPublishedVersions:async()=>versionsFrom(await desktop.listPublishedVersions()),
    putBack:async id=>{
      const before=last.current;if(!before||!current.current)return unsupported();
      const name=destinations[current.current].name,started=Date.now(),say=(line:string)=>logTo.current?.(scrub(line));
      say(fill(publishLogLines.putBack,{destination:name,id}));
      try{
       const result=await desktop.putBack(id);
       const status=await after(project,hosting,result,before);
       if(result.state==='in-sync'||result.state==='earlier-published')say(fill(publishLogLines.putBackDone,{destination:name,id,took:took(Date.now()-started)}));
       return status;
      }catch(error){say(fill(publishLogLines.failed,{destination:name,headline:generic().code,technical:error instanceof Error?error.message:''}));return {...before,state:'problem',problem:generic()};}
    },
    forgetPublishing:async id=>{
      if(id!=='cloudflare')return unsupported();
      await desktop.forgetPublishing(id);current.current=undefined;
      const status=await load(project,hosting,false);onStatus(status);return status;
    },
    setWebPage:async(on,options)=>{
      const before=last.current;
      if(before?.current!=='github'||before.copyOf)return before??await load(project,hosting,false);
      try {
       const result=await desktop.setPublishWebPage(on,options);
       if(result.state==='in-sync')return withWebResult(await load(project,hosting,false),result);
       return {...before,state:'problem',problem:issue(result.problems?.[0])};
      }catch{return {...before,state:'problem',problem:generic()};}
    },
    findPublishFolder:async()=>{if(!current.current)return {ok:false,reason:'cancelled'};const result=await desktop.findPublishFolder(current.current);return result.ok?{...result,title:project.title}:result.message?{ok:false,reason:'unreadable',message:result.message,...(result.folder?{folder:result.folder}:{}),...(result.why?{why:result.why}:{})}:result;},
    usePublishFolder:async folder=>{if(!current.current)return unsupported();await desktop.usePublishFolder(current.current,folder);const status=await load(project,hosting,false);onStatus(status);return status;},
    attachPublished:attach as PublishBridge['attachPublished'],planMovePublishFolder:()=>desktop.planMovePublishFolder(),movePublishFolder:async target=>{const result=await desktop.movePublishFolder(target);oldFolder.current=result.from;return result;},
    openPublishFolder:async which=>{if(which==='old'&&oldFolder.current){await desktop.openPublicationFolder(oldFolder.current);return;}if(current.current==='github')await desktop.openGithubPublishFolder();else if(current.current==='local')await desktop.openLocalPublishFolder();},
    setSceneFilesHost:unsupported,checkSceneFilesHost:unsupported,
   };
 },[desktop,project,hosting,onStatus]);
 // Details' Sign out (it used to call sign-in): forgets this computer's GitHub sign-in.
 const signOut=async()=>{await desktop.logoutGithub();};
 const signIn=async()=>{
  const state=await desktop.getGithubState().catch(()=>null);
  if(state&&state.available===false){signInMissing.current=true;return;}
  setSigning(true);setSignInError(false);
  // A sign-in that finished is followed by the panel's own check, which says why if Studio still cannot use it.
  try{const result=await desktop.loginGithub();finishedSignIn.current=result.authenticated?null:{...result,signInFinished:true};}
  catch{setSignInError(true);}
  finally{setDevice(null);setSigning(false);}
 };
 const readStandings=async()=>{
  const places=await Promise.all((['local','github'] as const).map(async id=>[id,await desktop.getPublishStatus(project,hosting,{online:false,destination:id}).catch(()=>null)] as const));
  const out={...destinations};
  for(const [id,value] of places)if(value?.current===id)out[id]={...out[id],standing:{state:value.state,date:value.last?.publishedAt,checked:value.checked===true}};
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
   <PublishPanel bridge={bridge} notice={notice} onShowScene={onShowScene} project={project} hosting={hosting} githubPages forgetDestinations={['cloudflare']} signOut={signOut} onCopyDecision={resolveCopy} readStandings={readStandings} onSceneFiles={()=>setShowHosting(true)} chooseLocalFolder={desktop.choosePublicationFolder} onClose={signing?()=>{}:onClose} signIn={signIn}/>
   {signing&&<div className="modal-shade"><section className="dialog" role="dialog" aria-modal="true" aria-label="GitHub browser sign-in"><h2>GitHub browser sign-in</h2><p>{device?'Enter this code in your browser:':'Requesting the sign-in code…'}</p>{device&&<><strong>{device.code}</strong><div className="actions"><Button onClick={()=>void desktop.copyGithubCode()}>Copy sign-in code</Button><Button onClick={()=>void desktop.openGithubDevice()}>Open GitHub sign-in</Button></div></>}<Button onClick={()=>void desktop.cancelGithubLogin()}>Cancel sign-in</Button></section></div>}
   {signInError&&!signing&&<div className="modal-shade"><section className="dialog" role="alertdialog" aria-modal="true" aria-label="GitHub sign-in did not complete"><p>GitHub sign-in did not complete. You can try again or close Publish.</p><Button onClick={()=>setSignInError(false)}>Back to Publish</Button></section></div>}
 </>;
}
