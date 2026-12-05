// The Asset tab of the inspector (issue #42, specs/assets/README.md 4.4, 8.2): the selected asset's preview, what and
// where it is, its state with what to do, every place that uses it (each a button that jumps there), and Replace…,
// Rename, Show in folder, Remove from tour… or Delete…. A scene's own files offer the scene's actions instead
// (Replace scene files…, Find scene files…, Go to scene); Rename and Delete are off, with their reasons.
import {LoadingRing} from './loading-line';
import React from 'react';
import {Icon} from './icons';
import type {Project} from './model';
import {assetText,formatSize} from './asset-text';
import {AssetGlyph,glyphFor} from './asset-icons';
import {CLOUDFLARE_STORAGE_LIMIT,kindText,placeGlyph,placeText,shortFolder,type AssetItem} from './asset-inventory';
import type {AssetPlace} from '../shared/assets.mjs';
import {resolveContentResource} from '../shared/rich-text.mjs';

export interface AssetActions {
 replace:(item:AssetItem)=>void;rename:(item:AssetItem)=>void;reveal:(item:AssetItem)=>void;find:(item:AssetItem)=>void;
 remove:(item:AssetItem)=>void;del:(item:AssetItem)=>void;jump:(place:AssetPlace)=>void;openObject:(item:AssetItem)=>void;
 findScene:(item:AssetItem)=>void;replaceScene:(item:AssetItem)=>void;goToScene:(item:AssetItem)=>void;
 replaceSceneOff:(item:AssetItem)=>boolean;replacingScene:(item:AssetItem)=>boolean;
}
/** "Studio can't find this file.": the first sentence of A22, the reason Show in folder is off for a missing file. */
export const cantFind=assetText.inspector.missing('').split('. ')[0]+'.';

function Preview({item,base}:{item:AssetItem;base:string}){
 let src='';try{if(!item.missing)src=item.scene?(item.scene.picture?new URL(item.scene.picture,base).href:''):resolveContentResource(item.ref,base);}catch{}
 if(item.scene&&src)return <div className="asset-preview"><img src={src} alt=""/></div>;
 if(item.missing||!src)return <div className="asset-preview"><AssetGlyph name={item.missing?'error':glyphFor(item.group,item.ref)} size={56} className="big-icon"/></div>;
 if(item.group==='images')return <div className="asset-preview"><img src={src} alt=""/></div>;
 if(item.group==='sounds')return <div className="asset-preview sound"><AssetGlyph name="volume_up" size={56} className="big-icon"/><audio controls preload="none" src={src} aria-label={item.name}/></div>;
 if(item.group==='videos')return <div className="asset-preview"><video controls preload="metadata" src={src} aria-label={item.name}/></div>;
 return <div className="asset-preview"><AssetGlyph name={glyphFor(item.group,item.ref)} size={56} className="big-icon"/></div>;
}

export function AssetInspector({item,project,base,publishTo,locked,busy,actions,reading=false}:{item?:AssetItem;project:Project;base:string;publishTo?:string|null;locked:boolean;busy:boolean;actions:AssetActions;reading?:boolean}){
 if(!item)return <><div className="eyebrow">{assetText.inspector.eyebrow}</div><p className="muted">{assetText.inspector.none}</p></>;
 const t=assetText.inspector,n=item.places.length,bytes=item.fact?.bytes;
 const where=item.web?t.where.web:item.fact?.where==='linked'?t.where.linked(shortFolder(item.fact.folder||'')):item.fact?t.where.project:'';
 // Not known yet (specs/state-audit.md): a ring and A54 while the disk is read; afterwards the row is left out, never "…".
 const waiting=reading?<><LoadingRing small/>{assetText.reading.line}</>:null;
 const folder=item.fact?.folder||'';
 let note:React.ReactNode=null;
 if(item.missing)note=<div className="asset-state missing" role="status">{t.missing(folder)}<div className="actions"><button type="button" disabled={busy} onClick={()=>actions.find(item)}><Icon name="folder_open" size={16}/>{t.findFile}</button></div></div>;
 else if(item.tooLarge&&bytes)note=<div className="asset-state large">{t.tooLarge(bytes)}</div>;
 else if(!n)note=<div className="asset-state">{item.undoKeep?t.undoKeeps:t.notUsed}</div>;
 if(item.scene)return <SceneFilesInspector item={item} project={project} publishTo={publishTo} busy={busy} actions={actions} base={base} where={where} note={note} waiting={waiting}/>;
 const object=item.group==='objects';
 return <div className="asset-inspector">
  <div className="eyebrow">{t.eyebrow}</div><h2 title={item.name}>{item.name}</h2>
  <div className="asset-preview-wrap"><Preview item={item} base={base}/>{object&&!item.missing&&<button type="button" className="preview-action" onClick={()=>actions.openObject(item)}>{t.openObject}</button>}</div>
  <dl className="asset-facts">
   <dt>{t.labels.kind}</dt><dd>{kindText(item)}</dd>
   {!item.web&&!item.missing&&(formatSize(bytes)||waiting)&&<><dt>{t.labels.size}</dt><dd>{formatSize(bytes)||waiting}</dd></>}
   {(where||waiting)&&<><dt>{t.labels.where}</dt><dd title={item.fact?.where==='linked'?folder:undefined}>{where||waiting}</dd></>}
  </dl>
  {note}
  {!item.missing&&n>0&&<p className="muted asset-used-count">{t.used(n)}</p>}
  {publishTo==='cloudflare'&&(item.fact?.largest??bytes??0)>CLOUDFLARE_STORAGE_LIMIT&&<p className="muted">{t.cloudflare}</p>}
  {object&&<p className="muted">{t.object}</p>}
  {n>0&&<><h3 className="asset-used-heading" id="asset-used-in">{t.usedIn}</h3><div className="asset-used-in" role="list" aria-labelledby="asset-used-in">
   {item.places.map(place=>{const text=placeText(project,place);return <div role="listitem" key={place.key}><button type="button" aria-label={t.goTo(text)} title={text} onClick={()=>actions.jump(place)}><AssetGlyph name={placeGlyph(project,place)} size={16}/><span>{text}</span><Icon name="chevron_right" size={16}/></button></div>;})}
  </div></>}
  <hr className="asset-rule"/>
  <div className="actions asset-actions">
   {item.group!=='old'&&<button type="button" disabled={locked||busy} onClick={()=>actions.replace(item)}><Icon name="refresh" size={16}/>{t.buttons.replace}</button>}
   <button type="button" disabled={locked} onClick={()=>actions.rename(item)}><Icon name="edit" size={16}/>{t.buttons.rename}</button>
   <button type="button" disabled={item.web||item.missing||busy} title={item.web?assetText.menu.reasons.web:item.missing?cantFind:undefined} onClick={()=>actions.reveal(item)}><Icon name="folder_open" size={16}/>{t.buttons.reveal}</button>
   {n?<button type="button" className="danger" disabled={locked} onClick={()=>actions.remove(item)}><Icon name="delete" size={16}/>{t.buttons.remove}</button>
    :<button type="button" className="danger" disabled={locked||busy||item.undoKeep||item.web} title={item.undoKeep?assetText.menu.reasons.undo:undefined} aria-description={item.undoKeep?assetText.menu.reasons.undo:undefined} onClick={()=>actions.del(item)}><Icon name="delete" size={16}/>{t.buttons.delete}</button>}
  </div>
 </div>;
}

/** A scene's own files (README 4.2): what and where, Missing with Find scene files…, the scenes using them, and the scene's actions. */
function SceneFilesInspector({item,project,publishTo,busy,actions,base,where,note,waiting}:{item:AssetItem;project:Project;publishTo?:string|null;busy:boolean;actions:AssetActions;base:string;where:string;note:React.ReactNode;waiting:React.ReactNode}){
 const t=assetText.inspector,r=assetText.sceneFiles.reasons,bytes=item.fact?.bytes,folder=item.fact?.folder||'';
 const missing=item.missing?<div className="asset-state missing" role="status">{t.missing(folder)}<div className="actions"><button type="button" disabled={busy} onClick={()=>actions.findScene(item)}><Icon name="folder_open" size={16}/>{assetText.scenes.menu.findFiles}</button></div></div>:note;
 return <div className="asset-inspector">
  <div className="eyebrow">{t.eyebrow}</div><h2 title={item.name}>{item.name}</h2>
  <div className="asset-preview-wrap"><Preview item={item} base={base}/></div>
  <dl className="asset-facts">
   <dt>{t.labels.kind}</dt><dd>{kindText(item)}</dd>
   {!item.web&&!item.missing&&(formatSize(bytes)||waiting)&&<><dt>{t.labels.size}</dt><dd>{formatSize(bytes)||waiting}</dd></>}
   {(where||waiting)&&<><dt>{t.labels.where}</dt><dd title={item.web?item.ref:item.fact?.where==='linked'?folder:undefined}>{where||waiting}{item.web&&<span className="asset-address">{item.ref}</span>}</dd></>}
  </dl>
  {missing}
  {publishTo==='cloudflare'&&(item.fact?.largest??bytes??0)>CLOUDFLARE_STORAGE_LIMIT&&<p className="muted">{t.cloudflare}</p>}
  <h3 className="asset-used-heading" id="asset-used-in">{t.usedIn}</h3><div className="asset-used-in" role="list" aria-labelledby="asset-used-in">
   {item.places.map(place=>{const text=placeText(project,place);return <div role="listitem" key={place.key}><button type="button" aria-label={t.goTo(text)} title={text} onClick={()=>actions.jump(place)}><AssetGlyph name={placeGlyph(project,place)} size={16}/><span>{text}</span><Icon name="chevron_right" size={16}/></button></div>;})}
  </div>
  <hr className="asset-rule"/>
  <div className="actions asset-actions">
   <button type="button" disabled={actions.replaceSceneOff(item)} title={actions.replacingScene(item)?assetText.scenes.reasons.replacing:undefined} onClick={()=>actions.replaceScene(item)}><Icon name="refresh" size={16}/>{assetText.scenes.replaceFiles}</button>
   <button type="button" disabled={item.web||item.missing||busy} title={item.web?assetText.menu.reasons.web:item.missing?cantFind:undefined} onClick={()=>actions.reveal(item)}><Icon name="folder_open" size={16}/>{t.buttons.reveal}</button>
   <button type="button" onClick={()=>actions.goToScene(item)}><Icon name="chevron_right" size={16}/>{assetText.sceneFiles.goTo}</button>
   <button type="button" disabled title={r.rename} aria-description={r.rename}><Icon name="edit" size={16}/>{t.buttons.rename}</button>
   <button type="button" className="danger" disabled title={r.delete} aria-description={r.delete}><Icon name="delete" size={16}/>{t.buttons.delete}</button>
  </div>
  <p className="muted asset-scene-note">{r.delete}</p>
 </div>;
}
