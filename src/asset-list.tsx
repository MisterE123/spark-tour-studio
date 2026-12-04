// The Assets tab of the Tour browser (issue #42, specs/assets/README.md 4.1-4.3, 8.1, 9): search, the All / Not used /
// Missing chips, "Reading file sizes…" until the disk first answers, the groups (Scene files first) with sticky
// headings that collapse, and one row per asset with its picture or icon, name,
// size, uses and the Missing / Too large for GitHub pills. Each row has the row menu (right-click, Menu key,
// Shift+F10, long press, "…"), F2 renames in place and Delete asks to remove or delete. One tab stop for the list.
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Icon} from './icons';
import {LoadingRing} from './loading-line';
import {useRowMenu,RowMoreButton,rowRoleProps,type RowMenuEntry} from './row-menu';
import {assetText,assetGroups,formatSize,type AssetGroupId} from './asset-text';
import {AssetGlyph,glyphFor} from './asset-icons';
import {byName,kindText,type AssetItem} from './asset-inventory';
import {resolveContentResource} from '../shared/rich-text.mjs';
import './asset-manager.css';

export type AssetFilter='all'|'unused'|'missing';
export interface AssetView {filter:AssetFilter;query:string;collapsed:Partial<Record<AssetGroupId,boolean>>}
export const initialAssetView=():AssetView=>({filter:'all',query:'',collapsed:{}});

/** The chips' counts (README 4.3: a chip with 0 is hidden). Old scene files count as Not used, never as All; the scenes' own files count as All, never as Not used. */
export function assetCounts(items:readonly AssetItem[]){
 return {total:items.filter(i=>i.group!=='old').length,unused:items.filter(i=>!i.places.length).length,missing:items.filter(i=>i.missing).length};
}
/** The rows a view shows, in list order: by group, then by name. A chip whose count fell to 0 shows All, as does any chip before the disk has answered (`loaded`). */
export function visibleAssets(items:readonly AssetItem[],view:AssetView,loaded=true):AssetItem[]{
 const counts=assetCounts(items),filter=effectiveFilter(view.filter,counts,loaded),q=view.query.trim().toLocaleLowerCase();
 return items.filter(item=>{
  if(filter==='unused'&&item.places.length)return false;
  if(filter==='missing'&&!item.missing)return false;
  if(filter==='all'&&item.group==='old')return false;
  return !q||item.name.toLocaleLowerCase().includes(q);
 }).sort((a,b)=>assetGroups.indexOf(a.group)-assetGroups.indexOf(b.group)||byName(a,b));
}
export function effectiveFilter(filter:AssetFilter,counts:ReturnType<typeof assetCounts>,loaded=true):AssetFilter{
 if(!loaded)return 'all';
 return filter==='unused'&&!counts.unused||filter==='missing'&&!counts.missing?'all':filter;
}

/** A7/A8: the detail line's text (without the pills). `loaded`: the disk has answered, else the size shows "…". */
export function assetDetail(item:AssetItem,loaded:boolean){
 const n=item.places.length;
 if(item.scene){
  const size=item.web?assetText.web:item.fact||loaded?formatSize(item.fact?.bytes):'…';
  return assetText.sceneFiles.detail(kindText(item),size,item.scene.usedBy);
 }
 if(item.web)return assetText.webDetail(n);
 if(!item.fact&&!loaded)return ['…',assetText.uses(n)].join(' · ');
 return assetText.detail(item.fact?.bytes,n);
}
/** The row's accessible name: name, kind, detail and state (README 4.3: the row shows the kind only through its group). */
export function assetRowName(item:AssetItem,loaded:boolean){
 const kind=item.scene?'':assetText.groupKinds[item.group];
 return [item.name,kind,assetDetail(item,loaded).replace(/ · /g,', '),item.missing?assetText.pills.missing:'',item.tooLarge?assetText.pills.tooLarge:''].filter(Boolean).join(', ');
}

export function AssetThumb({item,base,className='thumb'}:{item:AssetItem;base:string;className?:string}){
 const [broken,setBroken]=useState(false);
 useEffect(()=>setBroken(false),[item.ref]);
 if(item.missing)return <span className={className+' icon'}><AssetGlyph name="error" size={18}/></span>;
 let src='';
 if(item.group==='images'&&!broken){try{src=resolveContentResource(item.ref,base);}catch{}}
 else if(item.scene?.picture&&!broken){try{src=new URL(item.scene.picture,base).href;}catch{}}
 return src?<img className={className} src={src} alt="" loading="lazy" onError={()=>setBroken(true)}/>:<span className={className+' icon'}><AssetGlyph name={glyphFor(item.group,item.ref)} size={18}/></span>;
}

interface RowProps {
 item:AssetItem;base:string;selected:boolean;focusable:boolean;loaded:boolean;renaming:boolean;
 menu:()=>RowMenuEntry[];onSelect:(ref:string)=>void;onKey:(e:React.KeyboardEvent<HTMLElement>,item:AssetItem)=>void;
 rename:(ref:string,name:string)=>string;endRename:(focusRow:boolean)=>void;
}
function AssetRow({item,base,selected,focusable,loaded,renaming,menu,onSelect,onKey,rename,endRename}:RowProps){
 const rowMenu=useRowMenu(menu,{label:item.name,onOpen:()=>{if(!selected)onSelect(item.ref);}});
 const detail=assetDetail(item,loaded);
 return <div className={'object-row asset-row'+(item.scene?' scene-file':'')+(selected?' selected':'')+(renaming?' renaming':'')} {...rowRoleProps(renaming,selected)} aria-label={assetRowName(item,loaded)}
  tabIndex={focusable?0:-1} data-asset-ref={item.ref} title={item.name} {...rowMenu.rowProps}
  onKeyDown={e=>{if(e.target!==e.currentTarget&&!(e.target as HTMLElement).classList.contains('row-more'))return;if(rowMenu.handleKey(e))return;onKey(e,item);}}
  onClick={()=>{if(!renaming)onSelect(item.ref);}}>
  <AssetThumb item={item} base={base}/>
  <span className="row-text">{renaming?<RenameField item={item} rename={rename} end={endRename}/>:<><strong>{item.name}</strong><small className="line2">{item.missing&&<span className="pill missing">{assetText.pills.missing}</span>}{item.tooLarge&&<span className="pill large">{assetText.pills.tooLarge}</span>}<span>{detail}</span></small></>}</span>
  {!renaming&&<RowMoreButton menu={rowMenu} label={assetText.more(item.name)} tabIndex={selected||focusable?0:-1}/>}
  {rowMenu.popup}
 </div>;
}

function RenameField({item,rename,end}:{item:AssetItem;rename:(ref:string,name:string)=>string;end:(focusRow:boolean)=>void}){
 const [value,setValue]=useState(item.name),[error,setError]=useState(''),input=useRef<HTMLInputElement>(null),done=useRef(false);
 useLayoutEffect(()=>{input.current?.focus();input.current?.select();},[]);
 const commit=(focusRow:boolean)=>{if(done.current)return true;const problem=rename(item.ref,value);if(problem){setError(problem);return false;}done.current=true;end(focusRow);return true;};
 return <><input ref={input} className="rename-input" aria-label={assetText.menu.rename} aria-invalid={error?true:undefined} value={value} maxLength={200}
  onChange={e=>{setValue(e.target.value);setError('');}}
  onKeyDown={e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();commit(true);}else if(e.key==='Escape'){e.preventDefault();done.current=true;end(true);}}}
  onBlur={()=>{if(!done.current&&!commit(false)){done.current=true;end(false);}}}
  onClick={e=>e.stopPropagation()}/>{error&&<span className="rename-error" role="alert">{error}</span>}</>;
}

export function AssetList({items,view,setView,selected,renaming,base,loaded,reading=false,failed=false,retry,menuFor,onSelect,onDelete,onRename,rename,endRename,empty}:{
 items:readonly AssetItem[];view:AssetView;setView:(update:(view:AssetView)=>AssetView)=>void;selected:string;renaming:string;base:string;loaded:boolean;
 /** README 4.3: the first read of sizes for the open project is running, or it failed (`retry` asks again). */
 reading?:boolean;failed?:boolean;retry?:()=>void;
 menuFor:(item:AssetItem)=>RowMenuEntry[];onSelect:(ref:string)=>void;onDelete:(item:AssetItem)=>void;onRename:(ref:string)=>void;
 rename:(ref:string,name:string)=>string;endRename:(focusRow:boolean)=>void;empty:boolean;
}){
 const list=useRef<HTMLDivElement>(null);
 const counts=assetCounts(items),filter=effectiveFilter(view.filter,counts,loaded),shown=visibleAssets(items,view,loaded);
 const open=shown.filter(item=>!view.collapsed[item.group]);
 const focusRef=open.some(item=>item.ref===selected)?selected:open[0]?.ref;
 const focusRow=(ref:string)=>window.requestAnimationFrame(()=>list.current?.querySelector<HTMLElement>(`[data-asset-ref="${CSS.escape(ref)}"]`)?.focus());
 // A row selected elsewhere (Show in Assets) is scrolled into view; not one chosen in the list, whose row menu would
 // close on that scroll (a row reached from the keyboard is kept in view by its focus).
 const chosenHere=useRef('');
 const choose=(ref:string)=>{chosenHere.current=ref;onSelect(ref);};
 useEffect(()=>{if(selected&&chosenHere.current!==selected)list.current?.querySelector(`[data-asset-ref="${CSS.escape(selected)}"]`)?.scrollIntoView({block:'nearest'});chosenHere.current='';},[selected]);
 const onKey=(e:React.KeyboardEvent<HTMLElement>,item:AssetItem)=>{
  const i=open.findIndex(x=>x.ref===item.ref);
  const go=(j:number)=>{const next=open[Math.max(0,Math.min(open.length-1,j))];if(next){choose(next.ref);focusRow(next.ref);}};
  if(e.key==='ArrowDown'&&!e.altKey){e.preventDefault();go(i+1);}
  else if(e.key==='ArrowUp'&&!e.altKey){e.preventDefault();go(i-1);}
  else if(e.key==='Home'){e.preventDefault();go(0);}
  else if(e.key==='End'){e.preventDefault();go(open.length-1);}
  else if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(item.ref);}
  else if(e.key==='F2'){e.preventDefault();onRename(item.ref);}
  else if(e.key==='Delete'){e.preventDefault();onDelete(item);}
 };
 const groups=assetGroups.map(group=>({group,rows:shown.filter(item=>item.group===group)})).filter(g=>g.rows.length);
 // Until the disk answers, Not used and Missing show "…" and cannot be chosen: no number looks final.
 const chips:[typeof filter,string,number][]=loaded
  ?[['all',assetText.chips.all,1],['unused',assetText.chips.notUsed(counts.unused),counts.unused],['missing',assetText.chips.missing(counts.missing),counts.missing]]
  :[['all',assetText.chips.all,1],['unused',assetText.reading.notUsed,1],['missing',assetText.reading.missing,1]];
 return <div className="asset-browser">
  <label className="browser-search"><Icon name="search"/><input aria-label={assetText.search} type="search" placeholder={assetText.search} value={view.query} onChange={e=>{const query=e.target.value;setView(v=>({...v,query}));}}/></label>
  {!empty&&<div className="asset-chips">{chips.filter(([, ,n])=>n>0).map(([value,label])=><button key={value} type="button" className={filter===value?'active':''} aria-pressed={filter===value} disabled={!loaded&&value!=='all'} onClick={()=>setView(v=>({...v,filter:value}))}>{label}</button>)}</div>}
  <p className="asset-reading" aria-live="polite">{reading&&<><LoadingRing small/>{assetText.reading.line}</>}{failed&&<>{assetText.reading.failed} <button type="button" className="link-button" onClick={retry}>{assetText.reading.retry}</button></>}</p>
  <div className="object-list asset-list" role="listbox" aria-label={assetText.tab} aria-busy={reading||undefined} ref={list}>
   {groups.map(({group,rows})=>{const expanded=!view.collapsed[group];return <React.Fragment key={group}>
    <button type="button" className="asset-group-head" aria-expanded={expanded} aria-label={assetText.groupToggle(group,rows.length,expanded)} onClick={()=>setView(v=>({...v,collapsed:{...v.collapsed,[group]:expanded}}))}><Icon name="expand_more" size={14}/>{assetText.groups[group]}<span className="count">{rows.length}</span></button>
    {expanded&&rows.map(item=><AssetRow key={item.ref} item={item} base={base} selected={item.ref===selected} focusable={item.ref===focusRef} loaded={loaded} renaming={item.ref===renaming}
     menu={()=>menuFor(item)} onSelect={choose} onKey={onKey} rename={rename} endRename={endRename}/>)}
   </React.Fragment>;})}
   {!groups.length&&<p className="list-empty">{empty?assetText.messages.empty:assetText.noMatch}</p>}
  </div>
  {/* No count over an empty list: "0 of 0 assets" says nothing the empty sentence does not. */}
  {!empty&&<small className={'browser-count'+(reading?' reading':'')} aria-busy={reading||undefined}>{assetText.count(shown.length,counts.total)}</small>}
 </div>;
}

/** The Assets tab's content, given by the editor to the Tour browser (src/object-browser.tsx), which shows it for its fourth tab. */
export const AssetsTabContent=React.createContext<React.ReactNode>(null);
