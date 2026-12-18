import {Jump} from './workspace-history';
import React,{memo,useEffect,useReducer,useRef,useState,useSyncExternalStore} from 'react';
import {Vector3} from 'three';
import type {CollisionAuthoring,CollisionDetail,CollisionOptions,CollisionVolume,Project,TourScene,Vec3} from './model';
import {uid} from './model';
import {CollisionAuthoringSchema,COLLISION_DETAILS,orderMattered} from '../shared/collision-selection.mjs';
import {areaAcross,duplicateOffset,newShape,shapeName,walkingStart} from '../shared/collision-outline.mjs';
import {collisionStatus} from '../shared/collision-status.mjs';
import {automaticVoxelSize,selectionWorldBounds,viewpointSeed,voxelCapsule,voxelSizeLabel} from '../shared/voxel-generation.mjs';
import {TourRuntime} from './runtime';
import {CollisionJob} from './collision-job';
import {Button,Field,Vector} from './ui';
import {Icon,InspectorAction,InspectorHelp} from './icons';
import {CollisionPlan} from './collision-plan';
import './collision-editor.css';

type Tool='translate'|'rotate';
type Operation=CollisionVolume['operation'];
interface Props{scene:TourScene;runtime:TourRuntime|null;navigation:Project['navigation'];disabled:boolean;noProject:boolean;importing:boolean;onChange:(authoring:CollisionAuthoring)=>void;job:CollisionJob;onStatus:(text:string)=>void;onSelection:(id:string)=>void;initialSelection:string;showWire:boolean;setShowWire:(show:boolean)=>void;onOpenTab:(tab:'scene'|'views')=>void;onHint:(text:string)=>void}

const MAX_SHAPES=128;
// Scenes whose order notice has been shown in this session.
const orderNoticeShown=new Set<string>();

const glyphs={
 box:<><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/></>,
 ball:<><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12c2.2 2 14.8 2 17 0"/></>,
 look:<><path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4"/><circle cx="12" cy="12" r="3"/></>,
 warn:<><path d="M12 4l9 16H3z"/><path d="M12 10v4.5M12 17.3v.2"/></>,
 move:<path d="M12 3v18M3 12h18M12 3l-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5"/>,
 rotate:<><path d="M19 12a7 7 0 1 1-2.2-5.1"/><path d="M17.5 3v4.2h-4.2"/></>,
 plus:<path d="M12 5v14M5 12h14"/>
};
const Glyph=({name}:{name:keyof typeof glyphs})=><svg className="icon" viewBox="0 0 24 24" aria-hidden="true">{glyphs[name]}</svg>;
const metres=(value:number)=>value<10?String(Math.round(value*10)/10):String(Math.round(value));

/** The runtime's collision state, as the panel needs it, re-read when the runtime reports a change. */
function useRuntimeCollision(runtime:TourRuntime|null){
 const [,tick]=useReducer((n:number)=>n+1,0);
 useEffect(()=>{
  if(!runtime)return;
  const previous=runtime.onCollisionState;runtime.onCollisionState=(state,message)=>{previous(state,message);tick();};
  return()=>{runtime.onCollisionState=previous;};
 },[runtime]);
 return runtime?{state:runtime.collisionState,message:runtime.collisionMessage,info:runtime.collisionInfo}:{state:'none' as const,message:'',info:undefined};
}

/**
 * The job's progress and Cancel. Mounted once when this scene's job starts and subscribed to the job itself,
 * so a progress message changes text and the bar and nothing else: the Cancel button is one element for the whole job.
 */
const JobProgress=memo(function JobProgress({job}:{job:CollisionJob}){
 const state=useSyncExternalStore(job.subscribe,job.getSnapshot),progress=state.progress;
 return <div className="collision-progress progress" role="status"><span className="phase">{progress?.phase||''}{progress?.total?` · ${progress.completed} / ${progress.total}`:''}</span><progress max={progress?.total||undefined} value={progress?.total?progress.completed:undefined}/><div className="row"><button type="button" className="cancel" disabled={!state.cancellable} onClick={job.cancel}>{state.cancelling?'Cancelling…':'Cancel'}</button></div></div>;
});

/** A warning's sentence with the place that fixes it as a link. */
function Warning({text,link,onOpenTab}:{text:string;link?:'scene'|'views';onOpenTab:Props['onOpenTab']}){
 const phrase=link==='scene'?'Scene → Navigation & starts':link==='views'?'the View tab':'',at=phrase?text.indexOf(phrase):-1;
 return <p className="note warn break" role="alert"><Glyph name="warn"/><span>{at<0?text:<>{text.slice(0,at)}<button type="button" className="link" onClick={()=>onOpenTab(link==='scene'?'scene':'views')}>{phrase}</button>{text.slice(at+phrase.length)}</>}</span></p>;
}

/** A copy of `volume`, a quarter of its width to the right of the view, for Duplicate. */
export function duplicateShape(volume:CollisionVolume,transform:TourScene['transform'],runtime:TourRuntime|null,id:string):CollisionVolume{
 const right=runtime?new Vector3().setFromMatrixColumn(runtime.camera.matrixWorld,0):new Vector3(1,0,0);
 return {...duplicateOffset(volume,transform,right),id} as CollisionVolume;
}

export function CollisionEditor({scene,runtime,navigation,disabled,noProject,importing,onChange,job,onStatus,onSelection,initialSelection,showWire,setShowWire,onOpenTab,onHint}:Props){
 const authoring=CollisionAuthoringSchema.parse(scene.collisionAuthoring||{}) as CollisionAuthoring;
 // A project saved with the whole scene as one box shows that box as its one walkable-area shape.
 const volumes:CollisionVolume[]=authoring.scope==='entire'?(authoring.bounds?[authoring.bounds]:[]):authoring.volumes;
 const [faces,setFaces]=useState(true);
 const [selected,setSelected]=useState(()=>volumes.some(volume=>volume.id===initialSelection)?initialSelection:volumes[0]?.id||''),[tool,setTool]=useState<Tool>('translate'),[placing,setPlacing]=useState<{type:'box'|'ball';operation:Operation}|null>(null),[walking,setWalking]=useState(false),[canStand,setCanStand]=useState<boolean|undefined>(undefined);
 const state=useSyncExternalStore(job.subscribe,job.getSnapshot),working=state.working,mine=state.sceneId===scene.id,runningHere=working&&mine;
 const collision=useRuntimeCollision(runtime);
 const locked=disabled||working,live=useRef({scene,onChange,onStatus,locked});live.current={scene,onChange,onStatus,locked};
 const volume=volumes.find(v=>v.id===selected);
 const adds=volumes.filter(v=>v.operation==='add'),lefts=volumes.filter(v=>v.operation==='remove');
 const full=volumes.length>=MAX_SHAPES;
 useEffect(()=>{onSelection(working?'':volume?.id||'');},[onSelection,volume?.id,working]);

 /** Change the authoring; the first change to a whole-scene project turns its box into an ordinary shape. */
 const edit=(fn:(a:CollisionAuthoring,resolve:(id:string)=>string)=>void)=>{
  if(live.current.locked)return;
  const next=CollisionAuthoringSchema.parse(live.current.scene.collisionAuthoring||{}) as CollisionAuthoring;
  let from='',to='';
  if(next.scope==='entire'){from=next.bounds?.id||'';to=uid();next.volumes=next.bounds?[{...next.bounds,id:to}]:[];delete next.bounds;next.scope='selected';}
  fn(next,id=>id===from?to:id);
  live.current.onChange(next);
  if(to)setSelected(current=>current===from?to:current);
 };
 const patch=(changes:Partial<CollisionVolume>)=>edit((a,resolve)=>{const v=a.volumes.find(v=>v.id===resolve(selected));if(v)Object.assign(v,changes);});
 const addShape=(shape:CollisionVolume)=>{
  if(live.current.locked)return;
  if(live.current.scene.collisionAuthoring?.scope!=='entire'&&(live.current.scene.collisionAuthoring?.volumes.length||0)>=MAX_SHAPES){live.current.onStatus('The area can have 128 shapes. Delete one before adding another.');return;}
  edit(a=>{a.volumes.push(shape);});setSelected(shape.id);
 };

 // Placing a shape: the click lands on the scene, where the runtime reports it.
 const cancelPlacing=()=>{runtime?.cancelCollisionShapePick();setPlacing(null);};
 const startPlacing=(type:'box'|'ball',operation:Operation)=>{if(!runtime||live.current.locked)return;if(full){onStatus('The area can have 128 shapes. Delete one before adding another.');return;}runtime.pickCollisionShape(type,operation);setPlacing({type,operation});};
 useEffect(()=>{
  onHint(placing?`Click the ground where the ${placing.type} should go · Esc cancels`:'');
  return()=>onHint('');
 },[placing?.type,onHint]);
 useEffect(()=>()=>{runtime?.cancelCollisionShapePick();runtime?.clearCollisionSelection();},[runtime]);
 useEffect(()=>{if(working){runtime?.cancelCollisionShapePick();setPlacing(null);}},[runtime,working]);
 useEffect(()=>{
  if(!runtime)return;
  runtime.onCollisionSelect=id=>setSelected(id);
  runtime.onCollisionPickCancel=()=>setPlacing(null);
  runtime.onCollisionVolume=changed=>edit((a,resolve)=>{const index=a.volumes.findIndex(v=>v.id===resolve(changed.id));if(index!==-1)a.volumes[index]={...changed,id:a.volumes[index].id};});
  runtime.onCollisionPlace=(point:Vec3,type:'ball'|'box',operation:Operation,distance?:number)=>{
   const current=live.current.scene,world=runtime.content.localToWorld(new Vector3(...point)),reach=typeof distance==='number'?distance:runtime.camera.getWorldPosition(new Vector3()).distanceTo(world);
   addShape(newShape(type,operation,point,reach,current.transform,uid()) as CollisionVolume);setPlacing(null);
  };
  return()=>{runtime.onCollisionSelect=()=>{};runtime.onCollisionVolume=()=>{};runtime.onCollisionPlace=()=>{};runtime.onCollisionPickCancel=()=>{};};
 },[runtime]);
 useEffect(()=>{
  if(!runtime)return;
  runtime.collisionSelection.boxHandles=faces;
  return ()=>{runtime.collisionSelection.boxHandles=true;};
 },[runtime,faces]);
 // The scene shows the area, with handles on the selected shape.
 useEffect(()=>{runtime?.setCollisionSelection(scene.id,locked?[]:volumes,locked?'':selected,volume?.type==='ball'?'translate':tool);},[runtime,scene.id,JSON.stringify(volumes),selected,tool,locked]);
 useEffect(()=>{if(!volumes.some(v=>v.id===selected))setSelected(volumes[0]?.id||'');},[JSON.stringify(volumes),selected]);
 const hover=(id:string)=>(runtime as unknown as {setCollisionHover?:(id:string)=>void}|null)?.setCollisionHover?.(id);
 useEffect(()=>()=>hover(''),[runtime]);

 // Walking: can a visitor stand at the walking start? Asked when collision is ready and when the start or its view changes.
 const startKey=JSON.stringify([scene.walkStart,scene.entry,scene.viewpoints.map(v=>[v.id,v.position]),scene.transform]);
 useEffect(()=>{setCanStand(collision.state==='ready'&&runtime?runtime.canStandAtWalkingStart():undefined);},[runtime,collision.state,collision.info,startKey]);
 useEffect(()=>{
  if(!runtime)return;
  const previous=runtime.onMode;runtime.onMode=mode=>{previous(mode);if(mode!=='explore')setWalking(false);};
  return()=>{runtime.onMode=previous;};
 },[runtime]);
 useEffect(()=>()=>{if(runtime?.mode==='explore')runtime.stopWalkTest();},[runtime]);
 const toggleWalking=async()=>{
  if(!runtime)return;
  if(walking){runtime.stopWalkTest();setWalking(false);return;}
  setWalking(await runtime.walkTest());
 };

 const status=collisionStatus({scene,navigation,collisionState:collision.state,collisionMessage:collision.message,collisionInfo:collision.info,job:state,canStand});
 // Whatever the shapes are now, however few: the generator's own check is for the button.
 const shapes=volumes;
 const across=adds.length?areaAcross(adds,scene.transform):0;
 let automatic:number|undefined;try{automatic=automaticVoxelSize(selectionWorldBounds(shapes,scene.transform));}catch{}
 const optionValue=(changes:Partial<CollisionOptions>)=>edit(a=>{Object.assign(a.options,changes);});
 const defaults=authoring.options.detail==='auto'&&authoring.options.sceneType==='open'&&Math.abs(authoring.options.opacityCutoff-.1)<1e-9;
 const [optionsOpen,setOptionsOpen]=useState(!defaults),[numbersOpen,setNumbersOpen]=useState(false);
 const optionsSummary=`${authoring.options.detail==='auto'?'Automatic detail':voxelSizeLabel(authoring.options.detail)+' detail'} · ${authoring.options.sceneType==='room'?'Room scene':'Open scene'}${Math.abs(authoring.options.opacityCutoff-.1)<1e-9?'':` · ${Math.round(authoring.options.opacityCutoff*100)}% opacity`}`;

 const hasArea=adds.length>0,measuring=runningHere&&state.kind==='estimate';
 const everGenerated=!!scene.collider,inUse=collision.state==='ready';
 const nothingToDo=status.state==='ready'&&!working;
 const reason=!hasArea?'Add a walkable area first.':noProject?'Open or create a project first.':importing?'Wait for the imports to finish.':'';
 const walkView=hasArea?walkingStart(scene,shapes):undefined;
 let seedView:{viewpoint?:string}|null=null;if(hasArea){try{seedView=viewpointSeed(scene,shapes,voxelCapsule({navigation},scene));}catch{}}
 const seedName=seedView?.viewpoint&&seedView.viewpoint!==walkView?.view?.id?scene.viewpoints.find(v=>v.id===seedView!.viewpoint)?.name:'';
 const orderIds:string[]=orderMattered(volumes);
 const [orderId]=useState(()=>{const first=orderIds[0]||'';if(first&&orderNoticeShown.has(scene.id))return '';if(first)orderNoticeShown.add(scene.id);return first;});
 const orderShape=volumes.find(v=>v.id===orderId);
 const failure=mine&&!working&&state.kind==='generate'&&state.seconds==null?state.result:'',measured=mine&&!working&&state.kind==='estimate'?state.result:'';
 const generate=()=>{if(!locked&&runtime&&hasArea&&!reason)job.start(scene.id);};
 const estimate=()=>{if(!locked&&runtime)job.start(scene.id,'estimate');};
 const remove=(id:string)=>{edit((a,resolve)=>{a.volumes=a.volumes.filter(v=>v.id!==resolve(id));});};
 const duplicate=(source:CollisionVolume)=>{if(full){onStatus('The area can have 128 shapes. Delete one before adding another.');return;}addShape(duplicateShape(source,scene.transform,runtime,uid()));};

 const dot=status.state==='ready'?'ready':status.state==='failed'?'bad':['running','running-other','loading'].includes(status.state)?'busy':status.state==='none'?'':'changed';
 const row=(v:CollisionVolume)=>{
  const on=v.id===selected;
  return <div className={'shape-row'+(on?' selected':'')} key={v.id} onMouseEnter={()=>hover(v.id)} onMouseLeave={()=>hover('')}>
   <button type="button" className="row-main" aria-pressed={on} onClick={()=>setSelected(v.id)} onFocus={()=>hover(v.id)} onBlur={()=>hover('')}><i className={'sw '+(v.type==='ball'?'ball ':'')+(v.operation==='remove'?'leave':'')}/><span className="name">{shapeName(v,scene.transform.scale)}</span></button>
   {on&&<span className="tools"><button type="button" className="icon-button" aria-label="Look at this shape" title="Look at this shape" disabled={!runtime} onClick={()=>runtime?.frameCollisionSelection()}><Glyph name="look"/></button><button type="button" className="icon-button" aria-label="Duplicate" title="Duplicate" disabled={locked} onClick={()=>duplicate(v)}><Icon name="content_copy" size={16}/></button><button type="button" className="icon-button" aria-label="Delete" title="Delete" disabled={locked} onClick={()=>remove(v.id)}><Icon name="delete" size={16}/></button></span>}
  </div>;
 };
 const head=(label:string,tip:string,operation:Operation,what:string)=><div className="group-head"><span className="eyebrow" title={tip}>{label}</span><button type="button" disabled={locked||!runtime||full} aria-label={`Add a box ${what}`} onClick={()=>startPlacing('box',operation)}><Glyph name="plus"/>Box</button><button type="button" disabled={locked||!runtime||full} aria-label={`Add a ball ${what}`} onClick={()=>startPlacing('ball',operation)}><Glyph name="plus"/>Ball</button></div>;
 const sw=(kind:Operation,type:string)=><i className={'sw '+(type==='ball'?'ball ':'')+(kind==='remove'?'leave':'')}/>;
 const hint=!volume?'':volume.type==='ball'?'Drag the arrows to move the ball, and the round handle to change its size.':tool==='rotate'?'Drag a ring to turn the box in any direction. The round handles still move its walls.':'Drag the arrows to move the box, and a round handle to move one wall.';
 const scale=scene.transform.scale;

 return <div className="collision-editor">
  <div className="eyebrow">COLLISION</div>
  <div className="c-status" role="status"><i className={'dot '+dot}/><div><strong>{status.title}</strong>{status.text&&<span>{status.text}</span>}</div></div>
  {status.warnings.map(warning=><Warning key={warning.id} text={warning.text} link={warning.link} onOpenTab={onOpenTab}/>)}

  <div className="step"><i>{hasArea?'✓':'1'}</i><h3>Area</h3>{hasArea&&<small>{metres(across)} m across</small>}</div>
  <div className="collision-plan-slot">{runtime&&volumes.length>0&&<CollisionPlan scene={scene} volumes={volumes} runtime={runtime} capsuleHeight={runtime.viewHeight+.1} selected={selected} disabled={locked} onSelect={setSelected}/>}</div>
  <fieldset disabled={locked}>
   {orderShape&&<p className="note warn break" role="status"><Glyph name="warn"/><span>Left-out shapes now always win. “{shapeName(orderShape,scale)}” used to fill part of a left-out shape back in. Check the outline before generating.</span></p>}
   {!volumes.length&&!placing&&<>
    <p className="muted">Visitors can walk and fly only inside the walkable area. Its edge becomes a wall.</p>
    <div className="start-buttons"><Button primary disabled={locked||!runtime||measuring} onClick={estimate}><Glyph name="look"/>Use the whole scene</Button><div className="pair"><button type="button" disabled={locked||!runtime} onClick={()=>startPlacing('box','add')}><Glyph name="box"/>Draw a box</button><button type="button" disabled={locked||!runtime} onClick={()=>startPlacing('ball','add')}><Glyph name="ball"/>Draw a ball</button></div></div>
    <p className="muted hint">The whole scene gets a box around all its splats, leaving out stray ones far away. You can adjust it afterwards.</p>
   </>}
   {!volumes.length&&placing&&<p className="muted">Visitors can walk and fly only inside the walkable area. Its edge becomes a wall.</p>}
   {placing&&<div className="placing" role="status">Click the ground where the {placing.type} should go.<div className="row"><button type="button" onClick={cancelPlacing}>Cancel</button><span className="muted">Esc also cancels</span></div></div>}
   {measuring&&<p className="muted" role="status">Measuring the scene…</p>}
   {measured&&<p className="muted break" role="status">{measured}</p>}
   {!!volumes.length&&<>
    {head('WALKABLE AREA','Visitors may go where these shapes are.','add','to the walkable area')}
    <div className="shape-list" role="group" aria-label="Walkable area">{adds.map(row)}</div>
    {head('LEFT OUT','Splats inside a left-out shape are ignored. A wide one closes the ground off. A small one clears something that is in the way.','remove','to leave out')}
    <div className="shape-list" role="group" aria-label="Left out">{lefts.length?lefts.map(row):<p className="muted empty-group">Nothing is left out.</p>}</div>
    {full&&<p className="muted">The area can have 128 shapes. Delete one before adding another.</p>}
   </>}
   {volume&&<div className="shape-edit">
    <div className="cap">{sw(volume.operation,volume.type)}{shapeName(volume,scale)}</div>
    <div className="segmented" role="group" aria-label="Use this shape as"><button type="button" aria-pressed={volume.operation==='add'} onClick={()=>patch({operation:'add'})}>{sw('add',volume.type)}Walkable area</button><button type="button" aria-pressed={volume.operation==='remove'} onClick={()=>patch({operation:'remove'})}>{sw('remove',volume.type)}Left out</button></div>
    <div className="shape-tools">{volume.type==='box'?<><div className="segmented" role="group" aria-label="Handles in the scene"><button type="button" aria-pressed={tool==='translate'} onClick={()=>setTool('translate')}><Glyph name="move"/>Move</button><button type="button" aria-pressed={tool==='rotate'} onClick={()=>setTool('rotate')}><Glyph name="rotate"/>Rotate</button></div>
     <InspectorAction icon={faces?'visibility':'visibility_off'} label="Show face handles" caption="Faces" aria-pressed={faces}
      hint={faces?'Hide the six resize handles to reach the center gizmo.':'Show resize handles at the center of each face.'} onClick={()=>setFaces(v=>!v)}/>
    </>:<span>Move & resize</span>}
     <InspectorHelp label="Shape controls help" hint={volume.type==='box'&&!faces?'Drag the center arrows to move the entire box or choose Rotate to turn it. Show face handles to resize individual walls.':hint}/>
    </div>
    <details open={numbersOpen} onToggle={e=>setNumbersOpen((e.currentTarget as HTMLDetailsElement).open)}><summary>Exact numbers</summary>
     <Vector label="Position" value={volume.position} onChange={position=>patch({position})}/>
     {volume.type==='box'&&<Vector label="Rotation · degrees" value={volume.rotation.map(x=>Number((x*180/Math.PI).toFixed(4))) as Vec3} onChange={rotation=>patch({rotation:rotation.map(x=>x*Math.PI/180) as Vec3})}/>}
     {volume.type==='ball'?<Field label="Radius · meters"><input type="number" min="0.01" step="0.1" value={Number((volume.size[0]*scale).toFixed(4))} onChange={e=>{const n=Math.max(.01,Number(e.target.value))/scale;patch({size:[n,n,n]});}}/></Field>:<Vector label="Size · meters" value={volume.size.map(x=>Number((x*scale).toFixed(4))) as Vec3} onChange={size=>patch({size:size.map(x=>Math.max(.01,x)/scale) as Vec3})}/>}
    </details>
   </div>}
  </fieldset>

  <div className={'step'+(inUse?' done':'')}><i>{inUse?'✓':'2'}</i><h3>Generate</h3></div>
  {failure&&<p className="note bad break collision-result" role="status"><Glyph name="warn"/><span>{failure}</span></p>}
  {runningHere&&state.kind==='generate'?<JobProgress job={job}/>:<>
   <Button primary={!nothingToDo} disabled={locked||!runtime||!!reason} onClick={generate}>{everGenerated?'Generate again':'Generate collision'}</Button>
   {reason?<p className="muted hint">{reason}</p>:hasArea&&<>
    <p className="muted hint">{authoring.options.detail==='auto'?`Automatic detail: ${automatic?voxelSizeLabel(automatic):'5 cm'} voxels for an area ${metres(across)} m across.`:`Detail: ${voxelSizeLabel(authoring.options.detail)} voxels.`}</p>
    {seedName?<p className="muted hint">Collision will be worked out from “{seedName}”, the first view inside the walkable area.</p>:!seedView&&<p className="muted hint">Collision will be worked out from the middle of the first walkable-area shape.</p>}
    {nothingToDo&&<p className="muted hint">Nothing has changed since this collision was generated.</p>}
   </>}
  </>}
  {working&&!mine&&<p className="muted hint">Generating collision for {state.sceneName}</p>}
  <fieldset disabled={locked}><details open={optionsOpen} onToggle={e=>setOptionsOpen((e.currentTarget as HTMLDetailsElement).open)}><summary><Icon name="tune" size={16}/>Options<small>{optionsSummary}</small></summary>
   <Field label="Detail" help="Automatic uses 5 cm voxels up to 75 m across. Larger areas use larger voxels to keep downloads small."><select aria-label="Collision detail" value={String(authoring.options.detail)} onChange={e=>optionValue({detail:(e.target.value==='auto'?'auto':Number(e.target.value)) as CollisionDetail})}><option value="auto">Automatic{automatic?' · '+voxelSizeLabel(automatic):''}</option>{COLLISION_DETAILS.map((v:number)=><option key={v} value={v}>{voxelSizeLabel(v)}</option>)}</select></Field>
   <Field label="Scene type" help={authoring.options.sceneType==='room'?'Everything reachable from outside the room becomes solid.':'Everything below the ground becomes solid. Places without ground become walls.'}><select aria-label="Scene type" value={authoring.options.sceneType} onChange={e=>optionValue({sceneType:e.target.value as CollisionOptions['sceneType']})}><option value="open">Open (outdoor)</option><option value="room">Room (enclosed)</option></select></Field>
   {authoring.options.sceneType==='room'&&<p className="muted">Include the walls, floor and ceiling in the selection.</p>}
   <Field label={`Opacity threshold · ${Math.round(authoring.options.opacityCutoff*100)}%`} help="Sets how opaque splats must be to block movement. Lower this if visitors pass through thin surfaces."><input aria-label="Collision opacity threshold" type="range" min="0.01" max="0.95" step="0.01" value={authoring.options.opacityCutoff} onChange={e=>optionValue({opacityCutoff:Number(e.target.value)})}/></Field>
  </details></fieldset>

  <div className="inspector-row"><div className="step"><i>3</i><h3>Check</h3></div><div className="actions">
   <Jump icon="directions_walk" label="Edit walking start" caption="Start" to={{tab:'views',id:scene.walkStart}}/>
   <Jump icon="settings" label="Scene walking settings" caption="Walk settings" to={{tab:'scene',section:'navigation'}}/>
  </div></div>
  {status.state==='none'||status.state==='loading'||status.state==='running'||status.state==='running-other'?<p className="muted">After generating, look at the collision here and try walking.</p>:null}
  {['stale','old','failed'].includes(status.state)&&<p className="muted">Nothing to check until collision is generated again.</p>}
  {status.state==='changed'||status.state==='changed-settings'?<p className="muted">These show the earlier collision.</p>:null}
  {['ready','changed','changed-settings'].includes(status.state)&&<>
   <label className="check"><input type="checkbox" checked={showWire} onChange={e=>setShowWire(e.target.checked)}/>Show collision</label>
   {showWire&&<div className="legend"><span><i style={{background:'#6dffac'}}/>floor</span><span><i style={{background:'#6cc9ff'}}/>walls</span><span><i style={{background:'#ffa860'}}/>undersides</span><span>near the camera</span></div>}
   <button type="button" className="wide" disabled={!runtime||(locked&&!walking)} onClick={()=>void toggleWalking()}><Icon name="directions_walk" size={16}/>{walking?'Stop walking':'Walk from the walking start'}</button>
  </>}
  <details><summary>If something is wrong</summary><dl className="help"><dt>You walk through something solid</dt><dd>Lower the opacity threshold in Options and generate again.</dd><dt>Something that is not there blocks the way</dt><dd>Put a small left-out shape around it and generate again.</dd><dt>Part of the area cannot be reached</dt><dd>It is not connected to the walking start, or the way in is narrower than a visitor.</dd></dl></details>
 </div>;
}
