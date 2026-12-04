import React,{useState} from 'react';
import {Button,Field} from './ui';
import type {EditorBridge,Hosting,Project} from './model';
import type {SceneFilesHostCheck} from './publish-model';

type SceneHostBridge=EditorBridge & {checkPublishSceneFiles(project:Project,hosting:Hosting):Promise<SceneFilesHostCheck>};
const httpsAddress=(value:string)=>{
 try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password;}catch{return false;}
};
const sizeText=(n:number)=>n>=1024*1024?`${(n/1024/1024).toFixed(1)} MB`:`${Math.ceil(n/1024)} KB`;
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
 return <div className="modal-shade"><section className="dialog" role="dialog" aria-modal="true" aria-label="Host the scene files somewhere else">
   <div className="eyebrow">Scene files</div><h2>Host the scene files somewhere else</h2>
   <p>For large tours. Upload the scene files to your own storage, then tell Studio where they are. The rest of the tour still goes where you publish it.</p>
   <fieldset disabled={working} className="authoring-fields">
   <Field label="Web address of the folder that holds the scene files"><input value={asset} onChange={event=>clear(()=>setAsset(event.target.value))} placeholder="https://example.com/scene-files/"/></Field>
   <details><summary>Collision files or one scene somewhere different</summary>
     <Field label="Web address of the folder that holds the collision files"><input value={collision} onChange={event=>clear(()=>setCollision(event.target.value))}/></Field>
     {project.scenes.map(scene=><Field key={scene.id} label={scene.name+' · web address of this scene’s file'}><input value={overrides[scene.id]??''} onChange={event=>clear(()=>setOverrides(old=>({...old,[scene.id]:event.target.value})))}/></Field>)}
   </details>
   {invalid&&<p role="alert">The address must start with https:// and must not contain sign-in details.</p>}
   {error&&<p role="alert">{error}</p>}
   {check&&<p role={check.missing.length?'alert':'status'}>{check.missing.length?`Studio could not find ${check.missing.length} of ${check.found.length+check.missing.length} scene files there: ${check.missing.slice(0,8).join(', ')}${check.missing.length>8?', …':''}. Check the address, or upload them first.`:check.found.length?`Studio found all ${check.found.length} scene files there. They will not be sent with the tour${check.bytesSaved?' (saves '+sizeText(check.bytesSaved)+')':''}.`:'No scene files use those addresses.'}</p>}
   <div className="actions">
   <Button disabled={!urls.length||invalid||working} onClick={()=>void run()}>{working?'Checking…':'Check scene files'}</Button>
   <Button primary disabled={invalid||working||!!urls.length&&(!check||!!check.missing.length||!check.found.length)} onClick={()=>onApply(candidate)}>Done</Button>
   <Button onClick={()=>onApply({assetBaseUrl:'./',sceneUrls:{}})}>Put them back with the tour</Button>
   <Button onClick={onClose}>Cancel</Button>
   </div>
   </fieldset>
 </section></div>;
}
