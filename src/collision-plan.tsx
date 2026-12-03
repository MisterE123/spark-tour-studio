import React,{useEffect,useId,useMemo,useRef,useState} from 'react';
import {Vector3} from 'three';
import type {CollisionVolume,TourScene} from './model';
import type {TourRuntime} from './runtime';
import {floorOutline,groundLevel,walkingStart} from '../shared/collision-outline.mjs';
import {sceneMatrix} from '../shared/collision-selection.mjs';
import {fitCollisionPlan,footprintArea,pickCollisionPlanShape,PLAN_WIDTH,PLAN_HEIGHT} from '../shared/collision-plan.mjs';
import './collision-plan.css';

interface Props{
 scene:TourScene;volumes:readonly CollisionVolume[];runtime:Pick<TourRuntime,'camera'|'frameCollisionArea'|'setCollisionHover'>|null;
 capsuleHeight:number;selected:string;hovered?:string;disabled?:boolean;
 onSelect:(id:string)=>void;onHover?:(id:string)=>void;
}
type Marker={x:number;z:number;angle:number|null};

export function CollisionPlan({scene,volumes,runtime,capsuleHeight,selected,hovered,disabled,onSelect,onHover}:Props){
 const id=useId(),svg=useRef<SVGSVGElement>(null),lastHover=useRef('');
 const [hover,setHover]=useState(''),[camera,setCamera]=useState<Marker|null>(null);
 const {fit,shapes,start}=useMemo(()=>{
  const level=groundLevel(scene,volumes,{height:capsuleHeight});
  const shapes=volumes.map(volume=>{
   const {points}=floorOutline(volume,scene.transform,level);
   return {id:volume.id,operation:volume.operation,points,area:footprintArea(points)};
  });
  const fit=fitCollisionPlan(shapes);
  const {view,inside}=walkingStart(scene,volumes);
  const start=view&&fit?{...fit.project(new Vector3(...view.position).applyMatrix4(sceneMatrix(scene.transform))),inside}:null;
  return {fit,shapes,start};
 },[scene,volumes,capsuleHeight]);
 const paths=useMemo(()=>fit?shapes.map(shape=>({...shape,polygon:shape.points.map(point=>{
  const p=fit.project(point);
  return p.x+','+p.y;
 }).join(' ')})):[],[fit,shapes]);
 useEffect(()=>{
  if(!runtime){setCamera(null);return;}
  const pos=new Vector3(),dir=new Vector3();
  const update=()=>{
   runtime.camera.getWorldPosition(pos);
   runtime.camera.getWorldDirection(dir);
   const point={x:pos.x,z:pos.z};
   const angle=Math.hypot(dir.x,dir.z)>1e-4?Math.atan2(dir.z,dir.x)*180/Math.PI:null;
   setCamera(old=>old&&old.angle===angle&&Math.hypot(old.x-point.x,old.z-point.z)<.001?old:{...point,angle});
  };
  update();
  const timer=window.setInterval(update,250);
  return ()=>window.clearInterval(timer);
 },[runtime]);
 const callbacks=useRef({runtime,onHover});callbacks.current={runtime,onHover};
 useEffect(()=>()=>{if(lastHover.current){callbacks.current.runtime?.setCollisionHover('');callbacks.current.onHover?.('');lastHover.current='';}},[]);
 const changeHover=(shape:string)=>{
  if(lastHover.current===shape)return;
  lastHover.current=shape;
  setHover(shape);runtime?.setCollisionHover(shape);onHover?.(shape);
 };
 useEffect(()=>{if(disabled)changeHover('');},[disabled]);
 if(!fit)return null;
 // Convert SVG pixels back to world X/Z, even when the panel becomes narrower.
 const pick=(event:React.MouseEvent<SVGSVGElement>)=>{
  const element=svg.current,matrix=element?.getScreenCTM();
  if(!element||!matrix)return '';
  const pointer=element.createSVGPoint();pointer.x=event.clientX;pointer.y=event.clientY;
  const point=pointer.matrixTransform(matrix.inverse()),origin=fit.project({x:0,z:0});
  return pickCollisionPlanShape(shapes,(point.x-origin.x)/fit.scale,(point.y-origin.y)/fit.scale);
 };
 const scaleEnd=10+fit.metres*fit.scale;
 const activeHover=hovered??hover;
 const projectedCamera=camera?fit.project(camera):null;
 const cameraOnPlan=projectedCamera?{
  x:Math.max(6,Math.min(PLAN_WIDTH-6,projectedCamera.x)),
  y:Math.max(6,Math.min(PLAN_HEIGHT-24,projectedCamera.y)),
  outside:projectedCamera.x<6||projectedCamera.x>PLAN_WIDTH-6||projectedCamera.y<6||projectedCamera.y>PLAN_HEIGHT-24,
  angle:camera?.angle??null
 }:null;
 const outlineOrder=[...paths.filter(({id})=>id!==selected),...paths.filter(({id})=>id===selected)];
 return <div className="collision-plan">
  <svg ref={svg} viewBox={`0 0 ${PLAN_WIDTH} ${PLAN_HEIGHT}`} aria-label="Collision area seen from above" role="img"
   onPointerMove={disabled?undefined:e=>changeHover(pick(e))} onPointerLeave={()=>changeHover('')}
   onClick={disabled?undefined:e=>{const shape=pick(e);if(shape)onSelect(shape);}}>
   <defs><clipPath id={id}>{paths.filter(s=>s.operation==='add').map(s=><polygon key={s.id} points={s.polygon}/>)}</clipPath></defs>
   <g clipPath={`url(#${id})`} pointerEvents="none">
    <rect width={PLAN_WIDTH} height={PLAN_HEIGHT} fill="#6eedc5" opacity=".22"/>
    {paths.filter(s=>s.operation==='remove').map(s=><polygon key={s.id} points={s.polygon} fill="#0c1512"/>)}
   </g>
   {outlineOrder.map(s=>{
    const active=s.id===selected,hot=s.id===activeHover,colour=s.operation==='add'?'#6eedc5':'#f59c94';
    return <g key={s.id} data-shape-id={s.id} pointerEvents="none">
     <polygon points={s.polygon} fill={hot?colour:'none'} fillOpacity={hot?.15:0} stroke="#06140f" strokeOpacity=".85" strokeWidth={active?5:3.5}/>
     {active&&<polygon points={s.polygon} fill="none" stroke="#fff" strokeWidth="3.2"/>}
     <polygon points={s.polygon} fill="none" stroke={colour} strokeWidth={hot?2.4:1.5}/>
    </g>;
   })}
   {start&&<circle cx={start.x} cy={start.y} r="4.2" fill={start.inside?'#d9b67a':'#ffd08a'} stroke="#06140f" strokeWidth="1.5" pointerEvents="none"><title>{start.inside?'Walking start':'Walking start outside the area'}</title></circle>}
   {cameraOnPlan&&<g data-testid="collision-plan-camera" transform={`translate(${cameraOnPlan.x} ${cameraOnPlan.y})`} pointerEvents="none">
    <title>{cameraOnPlan.outside?'Camera outside the plan':'Camera'}</title>
    {cameraOnPlan.angle!==null&&<path d="M0 0L13 -7A15 15 0 0 1 13 7Z" transform={`rotate(${cameraOnPlan.angle})`} fill="#fff" opacity=".45"/>}
    <circle r="3" fill={cameraOnPlan.outside?'#13221c':'#fff'} stroke={cameraOnPlan.outside?'#fff':'#06140f'} strokeWidth="1.2"/>
   </g>}
   <g fill="#fff" fontSize="10" pointerEvents="none">
    <path d={`M10 114H${scaleEnd}M10 111V117M${scaleEnd} 111V117`} stroke="#fff" strokeWidth="1.25"/>
    <text x={scaleEnd+4} y="117">{Number(fit.metres.toPrecision(3))} m</text>
   </g>
  </svg>
  <button type="button" className="collision-plan-above" title="Look at the whole area from above"
   disabled={disabled||!runtime} onClick={()=>runtime?.frameCollisionArea({above:true})}>From above</button>
 </div>;
}
