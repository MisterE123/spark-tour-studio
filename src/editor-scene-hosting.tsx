import React,{useState} from 'react';
import {Button,Field} from './ui';
import type {EditorBridge,Hosting,Project} from './model';
import type {SceneFilesHostCheck} from './publish-model';
import {sceneFiles as text} from './publish-panel-text';

type SceneHostBridge=EditorBridge & {checkPublishSceneFiles(project:Project,hosting:Hosting):Promise<SceneFilesHostCheck>};
const httpsAddress=(value:string)=>{
 try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password;}catch{return false;}
};
// README 5.16: a scene whose files the check finds at the address is left out of every publish; every other scene
// is published with the tour as before. So Done needs a check that found something, not one that found everything.
export function checkSentences(check:SceneFilesHostCheck):string[]{
 const total=check.found.length+check.missing.length,scenes=check.scenes;
 if(!total)return ['No scene files use those addresses.'];
 if(!check.missing.length)return [text.allFound(check.found.length,check.bytesSaved)];
 const lines=[text.notFound(check.missing.length,total,check.missing.slice(0,8).join(', ')+(check.missing.length>8?', …':''))];
 if(scenes&&scenes.found>0)lines.push(text.someFound(scenes.found,scenes.total,check.bytesSaved));
 return lines;
}
export function EditorSceneHosting({project,hosting,onApply,onClose}:{project:Project;hosting:Hosting;onApply:(hosting:Hosting)=>void;onClose:()=>void}){
 const [asset,setAsset]=useState(hosting.assetBaseUrl==='./'?'':hosting.assetBaseUrl);
 const [collision,setCollision]=useState(hosting.collisionBaseUrl==='./'?'':hosting.collisionBaseUrl??'');
 const [overrides,setOverrides]=useState(hosting.sceneUrls);
 const [working,setWorking]=useState(false),[check,setCheck]=useState<SceneFilesHostCheck|null>(null),[error,setError]=useState('');
 const trimmed=Object.fromEntries(Object.entries(overrides).map(([id,value])=>[id,value.trim()] as const).filter(([,value])=>value));
 const candidate:Hosting={assetBaseUrl:asset.trim()||'./',...(collision.trim()?{collisionBaseUrl:collision.trim()}:{}),sceneUrls:trimmed};
 const urls=[asset.trim(),collision.trim(),...Object.values(trimmed)].filter(Boolean);
 const invalid=urls.some(value=>!httpsAddress(value));
 const clear=(apply:()=>void)=>{apply();setCheck(null);setError('');};
 const run=async()=>{
  if(invalid||working)return;
  setWorking(true);setError('');setCheck(null);
  try{setCheck(await (window.studio as SceneHostBridge).checkPublishSceneFiles(project,candidate));}
  catch{setError('Studio could not check the scene files at that address.');}
  finally{setWorking(false);}
 };
 const lines=check?checkSentences(check):[];
 // Something is left out only for a group found whole: every file, or at least one whole scene.
 const usable=!!check&&(check.missing.length?(check.scenes?.found??0)>0:check.found.length>0);
 return <div className="modal-shade"><section className="dialog" role="dialog" aria-modal="true" aria-label={text.headline}>
   <div className="eyebrow">Scene files</div><h2>{text.headline}</h2>
   <p>{text.sentence}</p>
   <p className="muted">{text.where}</p>
   <fieldset disabled={working} className="authoring-fields">
   <Field label={text.address}><input value={asset} onChange={event=>clear(()=>setAsset(event.target.value))} placeholder="https://example.com/scene-files/"/></Field>
   <details><summary>{text.other}</summary>
     <Field label="Web address of the folder that holds the collision files"><input value={collision} onChange={event=>clear(()=>setCollision(event.target.value))}/></Field>
     {project.scenes.map(scene=><Field key={scene.id} label={scene.name+' · web address of this scene’s file'}><input value={overrides[scene.id]??''} onChange={event=>clear(()=>setOverrides(old=>({...old,[scene.id]:event.target.value})))}/></Field>)}
   </details>
   {invalid&&<p role="alert">The address must start with https:// and must not contain sign-in details.</p>}
   {error&&<p role="alert">{error}</p>}
   {check&&<div role={check.missing.length?'alert':'status'} className="scene-files-check">{lines.map(line=><p key={line}>{line}</p>)}</div>}
   <div className="actions">
   <Button disabled={!urls.length||invalid||working} onClick={()=>void run()}>{working?'Checking…':'Check scene files'}</Button>
   <Button primary disabled={invalid||working||!!urls.length&&!usable} onClick={()=>onApply(candidate)}>{text.done}</Button>
   <Button onClick={()=>onApply({assetBaseUrl:'./',sceneUrls:{}})}>{text.putBack}</Button>
   <Button onClick={onClose}>Cancel</Button>
   </div>
   </fieldset>
 </section></div>;
}
