// The asset manager's state and actions (issue #42, specs/assets/README.md section 4, plan.md T5): the inventory (with
// the scenes' own files, whose actions are the scene's: Replace scene files…, Find scene files…, Go to scene), the
// Assets tab's view (kept while the author visits other tabs), the selection, rename in place, Replace, Remove from
// tour, Delete, Delete all not used, Find file, Show in folder, Add files, and their confirmations.
// Every change to the tour is one `change` (one Undo step). Files are deleted only by the desktop's asset:trash, after
// the confirmation, and never a file the Undo/Redo history or the recovery copy still uses (`keep`).
import {problemText} from './problem-text';
import React,{useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Icon} from './icons';
import type {AddedAsset,AssetAddKind,AssetAddResult,Hosting,Project} from './model';
import {assetText} from './asset-text';
import {AssetGlyph} from './asset-icons';
import {buildInventory,historyFiles,placeGlyph,placeText,removeLineKind,unusedGroup,useAssetFacts,type AssetItem,type PendingAsset} from './asset-inventory';
import {AssetList,initialAssetView,visibleAssets,assetCounts,effectiveFilter,type AssetView} from './asset-list';
import {AssetInspector,cantFind,type AssetActions} from './asset-inspector';
import type {RowMenuEntry} from './row-menu';
import type {AssetFieldEnv} from './asset-field';
import {assetGroup,assetPlaces,defaultAssetName,nameClash,removeReference,replaceReference,setAssetName,type AssetGroup,type AssetPlace} from '../shared/assets.mjs';

/** The file dialog's kinds for Replace and for an asset field's "Add a new … file…" (README 4.5: the same kind only). */
export const addKinds:Record<AssetGroup,AssetAddKind[]|undefined>={scenes:undefined,objects:['object'],images:['image'],sounds:['sound'],videos:['video'],docs:['page','document'],bgsplats:['background'],old:undefined};
/** Whether an added file can take the place of an asset of `group` (A44 otherwise). */
export function fitsGroup(group:AssetGroup,ref:string){
 if(group==='objects')return /\.sog$/i.test(ref);
 if(group==='bgsplats')return /\.sog$|(?:^|\/)(?:lod-meta|meta)\.json$/i.test(ref);
 return assetGroup(ref)===group;
}
const added=(result:AssetAddResult):result is AddedAsset=>'ref' in result&&!!result.ref;

/**
 * After a jump (README 4.6): the field that holds the place (`data-asset-place`, put on each asset field) is opened
 * if a closed section hides it, scrolled into view and flashes once. A place inside rich text flashes its block; a
 * scene's collision flashes the scene's Scene files line. The inspector renders after the jump, so this looks for
 * the field for a moment.
 */
export function flashAssetPlace(key:string){
 const keys=[key,key.replace(/:text:\d+$/,''),key.replace(/:collider$/,':source')];
 const started=performance.now();
 const look=()=>{
  const field=keys.map(k=>document.querySelector<HTMLElement>(`[data-asset-place="${CSS.escape(k)}"]`)).find(Boolean);
  if(!field){if(performance.now()-started<1500)window.setTimeout(look,50);return;}
  for(let at:HTMLElement|null=field;at;at=at.parentElement)if(at instanceof HTMLDetailsElement)at.open=true;
  field.scrollIntoView({block:'center'});
  field.classList.remove('asset-flash');void field.offsetWidth;field.classList.add('asset-flash');
  window.setTimeout(()=>field.classList.remove('asset-flash'),1500);
 };
 window.setTimeout(look,30);
}

type Dialog={kind:'remove';ref:string}|{kind:'delete';refs:string[]};
type Transaction=<T>(read:()=>Promise<T>,apply:(value:NonNullable<T>)=>void,label?:string)=>Promise<boolean>;
export interface AssetManagerOptions {
 project:Project;hosting:Hosting;path:string;base:string;revision:number;publishTo?:string|null;
 undo:React.RefObject<Project[]>;redo:React.RefObject<Project[]>;hostingOf:(project:Project)=>Hosting|undefined;recovery?:Project|null;
 live:React.RefObject<Project>;liveHosting:React.RefObject<Hosting>;
 /** One Undo step; refused while the tour is read-only. */
 change:(fn:(project:Project)=>void)=>void;
 /** Runs a desktop read, then applies its answer if the project is still the same (the editor's importResource). */
 transaction:Transaction;
 run:(fn:()=>Promise<void>,label?:string)=>Promise<unknown>;
 locked:boolean;busy:boolean;setStatus:(text:string)=>void;
 scope:string;setScope:(scope:'assets')=>void;showBrowser:()=>void;openInspector:()=>void;
 jump:(place:AssetPlace)=>void;openObject:(ref:string,name:string)=>void;
 /** The scene's own actions for its files (Scene files group): the editor's Replace scene files… and Find scene files…. */
 scenes:{replace:(sceneId:string)=>void;find:(sceneId:string,ref:string)=>void;replacing:(sceneId:string)=>boolean};
}

export function useAssetManager(o:AssetManagerOptions){
 const {project,hosting,path,base,revision,publishTo,locked,busy,setStatus}=o;
 const [view,setView]=useState<AssetView>(initialAssetView);
 const [selected,setSelected]=useState(''),[renaming,setRenaming]=useState(''),[dialog,setDialog]=useState<Dialog|null>(null);
 const [,setVersion]=useState(0),bump=()=>setVersion(v=>v+1);
 // Kept for the session of one project: names of added files (written into the tour when first used), groups
 // remembered from where a file was used, and files waiting for the disk to list them.
 const session=useRef({names:new Map<string,string>(),groups:new Map<string,AssetGroup>(),pending:new Map<string,PendingAsset>(),used:new Map<string,AssetGroup>()});
 useEffect(()=>{session.current={names:new Map(),groups:new Map(),pending:new Map(),used:new Map()};setView(initialAssetView());setSelected('');setRenaming('');setDialog(null);},[revision,path]);
 const facts=useAssetFacts({project,hosting,path});
 const opener=useRef<HTMLElement|null>(null);

 // Files that just left the tour stay listed (Not used) until the disk answers again.
 const s=session.current,usedNow=new Map<string,AssetGroup>();
 let entries:ReturnType<typeof assetPlaces>=[];try{entries=assetPlaces(project,hosting);}catch{}
 for(const entry of entries)usedNow.set(entry.ref,entry.group);
 for(const [ref,group] of s.used)if(!usedNow.has(ref)&&!s.pending.has(ref)){s.pending.set(ref,{group,since:facts.asked()});s.groups.set(ref,group);}
 s.used=usedNow;
 for(const [ref,item] of s.pending)if(facts.answered>item.since)s.pending.delete(ref);

 const history=historyFiles([...(o.undo.current||[]),...(o.redo.current||[]),o.recovery],o.hostingOf);
 const known=new Map([...history.groups,...s.groups]);
 const items=buildInventory({project,hosting,facts:facts.facts,pending:s.pending,known,keep:history.refs,names:s.names,publishTo});
 const loaded=!!facts.facts;
 const item=items.find(i=>i.ref===selected);
 const sceneReasons=assetText.sceneFiles.reasons;
 const empty=!items.length;

 const focusRow=(ref:string)=>window.requestAnimationFrame(()=>document.querySelector<HTMLElement>(`.asset-list [data-asset-ref="${CSS.escape(ref)}"]`)?.focus());
 const select=useCallback((ref:string)=>{setSelected(ref);o.openInspector();},[o.openInspector]);
 const keepList=()=>[...historyFiles([...(o.undo.current||[]),...(o.redo.current||[]),o.recovery],o.hostingOf).refs];
 const nameOf=(ref:string)=>items.find(i=>i.ref===ref)?.name||s.names.get(ref)||defaultAssetName(ref);

 const startRename=(ref:string)=>{
  if(locked)return;
  const target=items.find(i=>i.ref===ref);if(!target)return;
  if(target.group==='scenes'){setStatus(sceneReasons.rename);return;}
  o.showBrowser();o.setScope('assets');
  setView(v=>{const shown=visibleAssets(items,v).some(i=>i.ref===ref);return {...v,query:shown?v.query:'',filter:shown?v.filter:target.places.length?'all':'unused',collapsed:{...v.collapsed,[target.group]:false}};});
  setSelected(ref);setRenaming(ref);
 };
 // A42/A43; '' when the name is kept (or unchanged).
 const rename=(ref:string,value:string)=>{
  const target=items.find(i=>i.ref===ref);if(!target)return '';
  const name=value.trim();
  if(!name)return assetText.messages.emptyName;
  if(name===target.name)return '';
  const named={...project,assetNames:{...Object.fromEntries(s.names),...project.assetNames}};
  if(nameClash(named,ref,name,items))return assetText.messages.clash(assetText.groupKinds[target.group],name);
  if(locked)return '';
  o.change(p=>{setAssetName(p,ref,name);});
  setStatus(assetText.messages.renamed(name));
  return '';
 };
 const endRename=(focus:boolean)=>{const ref=renaming;setRenaming('');if(focus&&ref)focusRow(ref);};

 const reveal=(target:AssetItem)=>{
  const studio=window.studio;if(!studio?.revealAsset||target.web||target.missing)return;
  void studio.revealAsset(target.ref).catch(error=>setStatus(problemText(error)));
 };
 const find=(target:AssetItem)=>{
  const studio=window.studio;if(!studio?.findAsset)return;
  void o.transaction(()=>studio.findAsset(target.ref),result=>{
   setStatus(result.same?assetText.messages.sameFile:assetText.messages.found(target.name));
   void facts.refresh();
  });
 };
 const replace=(target:AssetItem)=>{
  const kinds=addKinds[target.group],studio=window.studio;if(!kinds||!studio?.addAssets||locked)return;
  void o.transaction(()=>studio.addAssets(kinds),results=>{
   const failed=results.find(r=>!added(r)) as {name:string;error:string}|undefined;
   const chosen=results.find(added);
   if(!chosen){if(failed)setStatus(failed.error);return;}
   s.names.set(chosen.ref,chosen.name);
   if(chosen.ref===target.ref){setStatus(assetText.messages.sameFile);return;}
   if(!fitsGroup(target.group,chosen.ref)){
    s.pending.set(chosen.ref,{group:unusedGroup(chosen.ref,undefined,new Map()),since:facts.asked()});
    setStatus(assetText.messages.wrongKind(assetText.groupKinds[target.group]));void facts.refresh();return;
   }
   const oldName=target.name,fileName=defaultAssetName(target.ref);
   let n=0;
   o.change(p=>{
    n=replaceReference(p,o.liveHosting.current||hosting,target.ref,chosen.ref);
    if(!p.assetNames?.[chosen.ref])setAssetName(p,chosen.ref,oldName);
    setAssetName(p,target.ref,assetText.messages.oldFile(fileName==='Picture'?oldName:fileName));
   });
   s.groups.set(chosen.ref,target.group);s.groups.set(target.ref,target.group);
   setStatus(assetText.messages.replaced(oldName,n));
   setSelected(chosen.ref);
   void facts.refresh();
  },assetText.reading.adding);
 };
 const askRemove=(target:AssetItem)=>{if(target.group==='scenes'){setStatus(sceneReasons.remove);return;}if(locked||!target.places.length)return;opener.current=document.activeElement as HTMLElement|null;setDialog({kind:'remove',ref:target.ref});};
 const askDelete=(targets:AssetItem[])=>{const list=targets.filter(t=>!t.places.length&&!t.web&&t.group!=='scenes');if(locked||busy||!loaded||!list.length||(list.length===1&&list[0].undoKeep))return;opener.current=document.activeElement as HTMLElement|null;setDialog({kind:'delete',refs:list.map(t=>t.ref)});};
 const removeOrDelete=(target:AssetItem)=>target.group==='scenes'?setStatus(sceneReasons.delete):target.places.length?askRemove(target):askDelete([target]);
 const closeDialog=(focusTo?:string)=>{
  setDialog(null);
  window.requestAnimationFrame(()=>{
   const row=focusTo&&document.querySelector<HTMLElement>(`.asset-list [data-asset-ref="${CSS.escape(focusTo)}"]`);
   if(row)row.focus();else if(opener.current?.isConnected)opener.current.focus();
   else document.querySelector<HTMLElement>('.asset-list [role="option"][tabindex="0"]')?.focus();
  });
 };
 const confirmRemove=(target:AssetItem)=>{
  if(locked)return;
  let places:AssetPlace[]=[];
  o.change(p=>{places=removeReference(p,target.ref,o.liveHosting.current||hosting);});
  s.groups.set(target.ref,target.group);
  setStatus(assetText.messages.removed(target.name,places.length||target.places.length));
  closeDialog(target.ref);
 };
 const confirmDelete=(targets:AssetItem[])=>{
  const studio=window.studio;if(!studio?.trashAssets)return;
  const refs=targets.filter(t=>!t.undoKeep&&!t.places.length).map(t=>t.ref);
  const names=new Map(targets.map(t=>[t.ref,t.name]));
  setDialog(null);
  void o.run(async()=>{
   const result=await studio.trashAssets(o.live.current||project,o.liveHosting.current||hosting,refs,keepList());
   for(const ref of result.deleted){s.pending.delete(ref);s.names.delete(ref);}
   if(result.deleted.includes(selected))setSelected('');
   const parts:string[]=[];
   if(result.deleted.length)parts.push(assetText.messages.deleted(result.deleted.length,result.bytes));
   for(const failure of result.failed.slice(0,3))parts.push(`${names.get(failure.ref)||defaultAssetName(failure.ref)}: ${failure.error}`);
   if(result.kept.length&&!result.deleted.length&&!result.failed.length)parts.push(assetText.del.kept(result.kept.length));
   if(parts.length)setStatus(parts.join(' '));
   await facts.refresh();
  },assetText.reading.deleting).finally(()=>closeDialog());
 };
 const addFiles=()=>{
  const studio=window.studio;if(!studio?.addAssets||busy)return;
  void o.transaction(()=>studio.addAssets(),results=>{
   const ok=results.filter(added),failed=results.filter(r=>!added(r)) as {name:string;error:string}[];
   for(const file of ok){s.names.set(file.ref,file.name);s.pending.set(file.ref,{group:unusedGroup(file.ref,undefined,new Map()),since:facts.asked()});}
   const parts=[ok.length?assetText.messages.added(ok.length):'',...failed.slice(0,3).map(f=>`${f.name}: ${f.error}`)].filter(Boolean);
   if(parts.length)setStatus(parts.join(' '));
   if(ok.length){setView(v=>({...v,filter:'unused',query:''}));select(ok[0].ref);focusRow(ok[0].ref);}
   bump();void facts.refresh();
  },assetText.reading.adding);
 };

 const sceneOf=(target:AssetItem)=>target.places[0]?.sceneId||'';
 const findScene=(target:AssetItem)=>o.scenes.find(sceneOf(target),target.ref);
 const replaceScene=(target:AssetItem)=>{if(!locked&&!busy)o.scenes.replace(sceneOf(target));};
 const goToScene=(target:AssetItem)=>{const place=target.places[0];if(place)o.jump(place);};
 const replaceSceneOff=(target:AssetItem)=>locked||busy||!path||o.scenes.replacing(sceneOf(target));
 const menuFor=(target:AssetItem):RowMenuEntry[]=>{
  const m=assetText.menu,n=target.places.length;
  // README 4.2: a scene's files are the scene's; Rename, Remove and Delete are off, each with its reason.
  if(target.group==='scenes')return [
   ...(target.missing?[{label:assetText.scenes.menu.findFiles,icon:'folder_open' as const,disabled:busy,run:()=>findScene(target)},{separator:true as const}]:[]),
   {label:assetText.scenes.replaceFiles,icon:'refresh',disabled:replaceSceneOff(target),reason:o.scenes.replacing(sceneOf(target))?assetText.scenes.reasons.replacing:undefined,run:()=>replaceScene(target)},
   {label:m.reveal,icon:'folder_open',disabled:target.web||target.missing||busy,reason:target.web?m.reasons.web:target.missing?cantFind:undefined,run:()=>reveal(target)},
   {label:assetText.sceneFiles.goTo,icon:'chevron_right',run:()=>goToScene(target)},
   {separator:true},
   {label:m.rename,icon:'edit',shortcut:m.shortcuts.rename,disabled:true,reason:sceneReasons.rename,run:()=>{}},
   {label:m.remove,icon:'delete',disabled:true,reason:sceneReasons.remove,run:()=>{}},
   {label:m.delete,icon:'delete',danger:true,disabled:true,reason:sceneReasons.delete,run:()=>{}},
  ];
  return [
   ...(target.missing?[{label:m.findFile,icon:'folder_open' as const,disabled:busy,run:()=>find(target)},{separator:true as const}]:[]),
   {label:m.rename,icon:'edit',shortcut:m.shortcuts.rename,disabled:locked,run:()=>startRename(target.ref)},
   ...(target.group==='old'?[]:[{label:m.replace,icon:'refresh' as const,disabled:locked||busy,run:()=>replace(target)}]),
   {label:m.showUses,icon:'search',disabled:!n,reason:assetText.uses(0),run:()=>{select(target.ref);window.requestAnimationFrame(()=>document.getElementById('asset-used-in')?.scrollIntoView({block:'start'}));}},
   {label:m.reveal,icon:'folder_open',disabled:target.web||target.missing||busy,reason:target.web?m.reasons.web:target.missing?cantFind:undefined,run:()=>reveal(target)},
   {separator:true},
   n?{label:m.remove,icon:'delete',shortcut:m.shortcuts.remove,danger:true,disabled:locked,run:()=>askRemove(target)}
    :{label:m.delete,icon:'delete',shortcut:m.shortcuts.delete,danger:true,disabled:locked||busy||target.undoKeep||target.web,reason:target.undoKeep?m.reasons.undo:undefined,run:()=>askDelete([target])},
  ];
 };
 const actions:AssetActions={replace,rename:t=>startRename(t.ref),reveal,find,remove:askRemove,del:t=>askDelete([t]),jump:o.jump,openObject:t=>o.openObject(t.ref,t.name),
  findScene,replaceScene,goToScene,replaceSceneOff,replacingScene:t=>o.scenes.replacing(sceneOf(t))};

 // Show in Assets (an asset field's name, a finished import): the tab, with the asset visible and selected.
 const show=(ref:string)=>{
  const target=items.find(i=>i.ref===ref);if(!target)return;
  o.showBrowser();o.setScope('assets');
  setView(v=>{const shown=visibleAssets(items,v,loaded).some(i=>i.ref===ref);return {...v,query:shown?v.query:'',filter:shown?v.filter:target.places.length?'all':'unused',collapsed:{...v.collapsed,[target.group]:false}};});
  select(ref);focusRow(ref);
 };
 // Validate project's Show in Assets (A51): the tab, on the Missing chip, with the files checked again.
 const showMissing=()=>{o.showBrowser();o.setScope('assets');setView(v=>({...v,query:'',filter:'missing'}));void facts.refresh();};
 const fieldEnv:AssetFieldEnv={items,base,loaded,find,show,setStatus,
  remember:(ref,name,group)=>{if(name&&!s.names.has(ref))s.names.set(ref,name);s.groups.set(ref,group);},
  refresh:()=>void facts.refresh()};
 /** Inside `change`: an added file a field now uses gets its original name in the tour, in the same Undo step. */
 const adoptNames=(p:Project)=>{
  if(!s.names.size)return;
  let used:Set<string>;try{used=new Set(assetPlaces(p,o.liveHosting.current||hosting).map(e=>e.ref));}catch{return;}
  for(const [ref,name] of s.names)if(used.has(ref)&&!p.assetNames?.[ref])setAssetName(p,ref,name);
 };

 const counts=assetCounts(items),filter=effectiveFilter(view.filter,counts,loaded);
 const deletable=visibleAssets(items,view,loaded).filter(i=>!i.places.length&&!i.web);
 const list=<AssetList items={items} view={view} setView={setView} selected={selected} renaming={renaming} base={base} loaded={loaded} empty={empty}
  reading={facts.reading} failed={facts.failed} retry={()=>void facts.refresh()}
  menuFor={menuFor} onSelect={select} onDelete={removeOrDelete} onRename={startRename} rename={rename} endRename={endRename}/>;
 const footer=filter==='unused'
  ?<button type="button" className="icon-button icon-with-label" disabled={locked||busy||!loaded||!deletable.some(i=>!i.undoKeep)} onClick={()=>askDelete(deletable)}><Icon name="delete"/>{assetText.deleteAllUnused}</button>
  :<button type="button" className="icon-button icon-with-label" title={assetText.addTip} disabled={!path||busy} onClick={addFiles}><Icon name="add"/>{assetText.add}</button>;
 const inspector=<AssetInspector item={item} project={project} base={base} publishTo={publishTo} locked={locked} busy={busy} actions={actions} reading={facts.reading}/>;
 let dialogs:React.ReactNode=null;
 if(dialog?.kind==='remove'){const target=items.find(i=>i.ref===dialog.ref);dialogs=target?<RemoveDialog item={target} project={project} disabled={locked} onConfirm={()=>confirmRemove(target)} onKeep={()=>closeDialog()}/>:null;}
 if(dialog?.kind==='delete'){const targets=dialog.refs.map(ref=>items.find(i=>i.ref===ref)).filter((i):i is AssetItem=>!!i);dialogs=targets.length?<DeleteDialog items={targets} disabled={busy} onConfirm={()=>confirmDelete(targets)} onKeep={()=>closeDialog()}/>:null;}
 useEffect(()=>{if(dialog&&!dialogs)setDialog(null);});
 return {items,list,footer,inspector,dialogs,dialogOpen:!!dialog,selected,select,show,showMissing,startRename,removeOrDelete,refresh:facts.refresh,facts:facts.facts,loaded,fieldEnv,adoptNames,
  /** For the asset fields: the session's names of added files, and remembering where a file was meant to go. */
  session:s,nameOf};
}

/** Focus the safe button when a confirmation opens; Esc keeps (README 9). */
function useConfirmation(onKeep:()=>void){
 const safe=useRef<HTMLButtonElement>(null),keep=useRef(onKeep);keep.current=onKeep;
 useLayoutEffect(()=>{safe.current?.focus();},[]);
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();keep.current();}};document.addEventListener('keydown',key,true);return()=>document.removeEventListener('keydown',key,true);},[]);
 return safe;
}

function RemoveDialog({item,project,disabled,onConfirm,onKeep}:{item:AssetItem;project:Project;disabled:boolean;onConfirm:()=>void;onKeep:()=>void}){
 const safe=useConfirmation(onKeep),r=assetText.remove,n=item.places.length;
 return <div className="modal-shade"><section className="dialog asset-dialog" role="dialog" aria-modal="true" aria-labelledby="asset-remove-title">
  <div className="eyebrow">{r.eyebrow}</div><h2 id="asset-remove-title">{r.headline(item.name)}</h2>
  <p>{r.sentence(n)}</p>
  <ul className="asset-place-list">{item.places.map(place=>{const text=placeText(project,place),line=r.line(removeLineKind(place),text);return <li key={place.key}><AssetGlyph name={placeGlyph(project,place)} size={16}/><span><b>{text}</b>{line.slice(text.length)}</span></li>;})}</ul>
  <p className="muted">{r.footer}</p>
  <div className="actions"><button type="button" className="danger" disabled={disabled} onClick={onConfirm}>{r.confirm}</button><button type="button" ref={safe} onClick={onKeep}>{r.keep}</button></div>
 </section></div>;
}

function DeleteDialog({items,disabled,onConfirm,onKeep}:{items:AssetItem[];disabled:boolean;onConfirm:()=>void;onKeep:()=>void}){
 const safe=useConfirmation(onKeep),d=assetText.del;
 const kept=items.filter(i=>i.undoKeep),go=items.filter(i=>!i.undoKeep),linked=go.filter(i=>i.fact?.where==='linked'),inside=go.filter(i=>i.fact?.where!=='linked');
 const bytes=inside.reduce((sum,i)=>sum+(i.fact?.bytes||0),0),one=items.length===1;
 return <div className="modal-shade"><section className="dialog asset-dialog" role="dialog" aria-modal="true" aria-labelledby="asset-delete-title">
  <div className="eyebrow">{d.eyebrow}</div><h2 id="asset-delete-title">{one?d.headline(items[0].name):d.headlineMany(go.length)}</h2>
  <ul className="asset-file-list">{items.slice(0,8).map(i=><li key={i.ref} className={i.undoKeep?'kept':''}><span>{i.name}</span><span>{d.line('',i.fact?.bytes)}</span></li>)}{items.length>8&&<li><span>{d.more(items.length-8)}</span><span/></li>}</ul>
  {inside.length>0&&<p>{d.sentence(bytes)}</p>}
  {linked.length>0&&<p>{d.linked(linked.length)}</p>}
  {kept.length>0&&<p>{d.kept(kept.length)}</p>}
  <p className="muted">{d.history} {d.note}</p>
  <div className="actions"><button type="button" className="danger" disabled={disabled||!go.length} onClick={onConfirm}>{d.confirm(one?1:go.length)}</button><button type="button" ref={safe} onClick={onKeep}>{d.keep(one?1:items.length)}</button></div>
 </section></div>;
}
