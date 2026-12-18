import {Jump} from './workspace-history';
import {ViewpointRadixPerformanceControls} from './radix-performance-editor';
import {ViewpointDetailsEditor} from './viewpoint-details-editor';
import React from 'react';import {ViewControlsEditor,ViewPosition} from './view-controls-editor';import {AudioEditor} from './audio-editor';
import type {Project,TourScene,Vec3,Viewpoint} from './model';
import {uid} from './model';
import type {TourRuntime} from './runtime';
import {Button,Field,Vector} from './ui';
import {Icon,IconButton,InspectorAction,InspectorHelp,InspectorSection} from './icons';
import {placeView,orderedViews} from '../shared/view-order.mjs';
import type {OrderView} from './view-order';
import {deleteViewpoint} from '../shared/authoring.mjs';
export function ViewpointEditor({scene,selected,onSelect,onOrder,change,runtime,project,base,documentKey,showList=true,readOnly=false,stereo}:{scene:TourScene;selected:string;onOrder:OrderView;onSelect:(id:string)=>void;change:(fn:(p:Project)=>void)=>void;runtime:TourRuntime|null;showList?:boolean;project:Project;base:string;documentKey?:string;readOnly?:boolean;/** the view's 3D preview for VR row (issue #21) */stereo?:(view:Viewpoint)=>React.ReactNode}){
 const edit=(fn:(s:TourScene)=>void)=>change(p=>{const s=p.scenes.find(s=>s.id===scene.id);if(s)fn(s);});
 const ordered=orderedViews(scene),index=ordered.findIndex(v=>v.id===selected),view=ordered[index];
 return <>{showList&&<><div className="eyebrow">VIEWPOINTS</div><h2>Curate the journey.</h2><p className="muted">Choose a camera style, shape its movement in 3D, and arrange smooth transitions through your tour.</p><Button primary disabled={readOnly||!runtime} onClick={()=>{if(!runtime||readOnly)return;const captured=runtime.capture();if(captured){captured.name=`Viewpoint ${scene.viewpoints.length+1}`;edit(s=>s.viewpoints.push(captured));onSelect(captured.id);}}}><Icon name="photo_camera"/>Capture current view</Button><div className="viewpoint-list">{ordered.map((v,i)=><button key={v.id} className={'viewpoint-card '+(selected===v.id?'selected':'')} onClick={()=>onSelect(v.id)}><div className="viewpoint-thumb" style={v.thumbnail?{backgroundImage:`url(${v.thumbnail})`}:undefined}><span>{i+1}</span></div><div><strong>{v.name}</strong><small>{v.listed===false&&<Icon name="visibility_off" size={14}/>} {v.id===scene.entry?'Starting view':v.id===scene.walkStart?'Walking start':'Saved viewpoint'}{v.listed===false?' · Unlisted':''}</small></div></button>)}</div></>}{view&&<section className="viewpoint-detail">
  <div className="actions">
   <IconButton className="primary" icon="photo" label="Go to view" hint="Move the camera to this saved viewpoint." disabled={!runtime} onClick={()=>runtime?.jump(view.id)}>Go to view</IconButton>
   <IconButton icon="photo_camera" label="Update from camera" hint="Replace this view’s saved pose with the current camera." disabled={readOnly||!runtime} onClick={()=>{if(!runtime||readOnly)return;const patch=runtime.updateViewFromCamera(view);if(patch)edit(s=>Object.assign(s.viewpoints.find(v=>v.id===view.id)!,patch));}}>Update from camera</IconButton>
  </div>
  <fieldset className="authoring-fields" disabled={readOnly}>
   <Field label="Viewpoint name"><input value={view.name} onChange={e=>edit(s=>{s.viewpoints.find(v=>v.id===view.id)!.name=e.target.value;})}/></Field>
   <div className="inspector-row view-visibility">
    <label className="check"><input aria-label="Listed viewpoint" type="checkbox" checked={view.listed!==false} onChange={e=>edit(s=>{s.viewpoints.find(v=>v.id===view.id)!.listed=e.target.checked;})}/>Listed in visitor views</label>
    <div className="actions" role="group" aria-label="Starting positions">
     <Jump icon="image_arrow_up" label="Open scene navigation" caption="Scene" hint="Edit visitor modes and both starting positions." to={{tab:'scene',section:'navigation'}}/>
     <InspectorAction icon="home" label="Set starting view" caption="Scene start" aria-pressed={scene.entry===view.id}
      hint={scene.entry===view.id?'This is the scene’s starting view.':'Use this view when visitors enter the scene.'}
      onClick={()=>{edit(s=>placeView(s,view.id,0));runtime?.jump(view.id);}} disabled={scene.entry===view.id}/>
     <InspectorAction icon="directions_walk" label="Set walking start" caption="Walk start" aria-pressed={scene.walkStart===view.id}
      hint={scene.walkStart===view.id?'Walk starts here.':'Start visitors here when they switch to Walk.'}
      onClick={()=>edit(s=>{s.walkStart=view.id;})} disabled={scene.walkStart===view.id}/>
    </div>
   </div>
   {view.listed===false&&<div className="inspector-row muted">Unlisted · arrival point for links
    <InspectorHelp label="Unlisted viewpoint help" hint="Links use this position and direction. Visitors can look around and keep walking or flying where allowed. List the view to show its description and use its camera controls."/>
   </div>}
   <InspectorSection title="Position & look direction" icon="open_with"><ViewPosition scale={scene.transform.scale} label="Position · meters" value={view.position} onChange={position=>edit(s=>{const v=s.viewpoints.find(v=>v.id===view.id)!;v.position=position;delete v.thumbnail;})}/><Vector label="Look direction · degrees" value={view.rotation.map(n=>Math.round(n*180/Math.PI*100)/100) as Vec3} onChange={r=>edit(s=>{const v=s.viewpoints.find(v=>v.id===view.id)!;v.rotation=r.map(n=>n*Math.PI/180) as Vec3;delete v.thumbnail;})}/></InspectorSection>
   <InspectorSection title="Camera movement" icon="photo" defaultOpen><ViewControlsEditor scale={scene.transform.scale} view={view} runtime={runtime} update={patch=>edit(s=>{const v=s.viewpoints.find(v=>v.id===view.id)!;Object.assign(v,patch);delete v.thumbnail;})}/></InspectorSection>
   <InspectorSection title="Description" icon="chat_info" defaultOpen><textarea aria-label="Description · shown below the view" placeholder="Shown below the view" value={view.description||''} onChange={e=>edit(s=>{s.viewpoints.find(v=>v.id===view.id)!.description=e.target.value;})}/></InspectorSection>
   <ViewpointDetailsEditor documentKey={documentKey} disabled={readOnly} view={view} project={project} sceneId={scene.id} base={base} update={patch=>edit(s=>Object.assign(s.viewpoints.find(v=>v.id===view.id)!,patch))}/>
   {stereo?.(view)}
   <AudioEditor label="Viewpoint audio" place={`view:${scene.id}:${view.id}:sound`} value={view.audio} onChange={audio=>edit(s=>{s.viewpoints.find(v=>v.id===view.id)!.audio=audio;})}/>
   <ViewpointRadixPerformanceControls project={project} scene={scene} view={view} onChange={performance=>edit(s=>{const v=s.viewpoints.find(v=>v.id===view.id)!;if(performance)v.performance=performance;else delete v.performance;})}/>
   <div className="actions view-order">
    <InspectorAction icon="arrow_upward" label="Move viewpoint earlier" caption="Earlier" disabled={index===0} onClick={()=>onOrder(view.id,index-1)}/>
    <InspectorAction icon="arrow_downward" label="Move viewpoint later" caption="Later" hint={index===0?"Set another starting view before moving this one.":undefined} disabled={index===0||index===ordered.length-1} onClick={()=>onOrder(view.id,index+1)}/>
    <InspectorAction icon="content_copy" label="Duplicate viewpoint" caption="Duplicate" onClick={()=>{const copy={...structuredClone(view),id:uid(),name:view.name+' copy'};delete copy.creationOrder;edit(s=>s.viewpoints.push(copy));onSelect(copy.id);}}/>
    <Button disabled={scene.viewpoints.length<2} onClick={()=>{if(confirm(`Delete “${view.name}”? Links to this viewpoint will be removed or use the scene’s starting view. You can undo this.`)){change(p=>deleteViewpoint(p,scene.id,view.id));onSelect(scene.viewpoints.find(v=>v.id!==view.id)?.id||'');}}}><Icon name="delete"/>Delete viewpoint</Button></div>
  </fieldset>
 </section>}</>;
}
