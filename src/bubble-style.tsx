import React from 'react';
import type {BubbleStyle,Hotspot,Project,Pulse,TourScene} from './model';
import {bubbleType,resolveBubbleSettings} from '../shared/bubbles.mjs';
import {defaultPulse,glassBubbleStyle,pulseColor,resolveBubbleStyle} from '../shared/appearance.mjs';
import {rememberColor} from '../shared/project-colors.mjs';
import {Icon,InspectorHelp} from './icons';
import {ProjectColor} from './project-color';
import {Field} from './ui';

type Scope='glass'|'tour'|'scene'|'bubble';
type Props={
 project:Project;scene?:TourScene;hotspot?:Hotspot;scope:Scope;
 onChange:(value:BubbleStyle,chosenColor?:string)=>void;
};
const labels={
 glass:{label:'Tour glass',source:'Neutral',reset:'Reset'},
 tour:{label:'Tour bubble',source:'Tour glass',reset:'Use glass'},
 scene:{label:'Scene bubble',source:'Tour default',reset:'Use tour'},
 bubble:{label:'Bubble',source:'Scene default',reset:'Use scene'}
};

// Only the fields owned by this level are written. Changing the tint never
// copies a currently inherited pulse into the local override, or vice versa.
export function withBubbleStyle<T extends BubbleStyle>(target:T,style:BubbleStyle){
 const next={...target,...style};
 if(style.tint===undefined)delete next.tint;
 if(style.pulse===undefined)delete next.pulse;
 return next;
}

export function BubbleStyleEditor({project,scope,scene,hotspot,onChange}:Props){
 const glass=scope==='glass',defaults=glassBubbleStyle(project);
 const local:BubbleStyle=(glass?defaults:scope==='tour'?project.bubbles:scope==='scene'?scene?.bubbles:hotspot)??{};
 const parent:BubbleStyle=glass?{}:scope==='tour'?defaults:resolveBubbleStyle(project,scope==='bubble'?scene:undefined);
 const {label,source,reset}=labels[scope];
 const tint=local.tint??parent.tint,pulse=local.pulse===undefined?parent.pulse:local.pulse;
 const setTint=(color?:string)=>onChange({tint:color,pulse:local.pulse},color);
 const setPulse=(value?:Pulse|null,chosen?:string)=>onChange({tint:local.tint,pulse:value},chosen);
 const mode=local.pulse?'on':glass||local.pulse===null?'off':'inherit';
 const type=hotspot?bubbleType(hotspot,project):'page';
 const previewStyle={
  '--tint':tint??'#000000','--opacity':1-resolveBubbleSettings(project,scene).translucency,
  '--halo':pulseColor(tint,pulse),'--strength':pulse?.strength??0,'--period':(pulse?.period??1)+'s'
 } as React.CSSProperties;
 return <div className="bubble-style">
  <ProjectColor label={label+' tint'} caption={glass?'Glass tint':'Bubble tint'} value={tint??'#000000'} project={project}
   source={source} reset={local.tint?{label:reset,action:()=>setTint()}:undefined} onChange={setTint}
   help={glass?'Colors the interface glass and sets the starting tint for bubbles. Glass shade controls how dark the panels look.':
    `Choose a tint here or follow the ${source.toLowerCase()}. Bubble translucency controls how much color shows through the glass.`}/>
  <div className="pulse-line">
   <span className="bubble-sample" style={previewStyle} data-glow={pulse?'on':undefined} aria-hidden="true">
    <Icon name={type==='object'?'view_in_ar':type==='scene'?'image_arrow_up':type==='viewpoint'?'photo':'chat_info'} size={17}/>
   </span>
   <span>{glass?'Bubble pulse':'Pulse glow'}</span>
   <InspectorHelp label={label+' pulse glow help'} hint={glass?
    'Sets the starting glow for bubbles only. The interface stays still. Tour, scene and individual bubble settings can override it.':
    `Inherit the ${source.toLowerCase()}, turn the glow off here, or choose On to adjust its color, strength and cycle. Reduced motion keeps the halo steady.`}/>
   <select aria-label={label+' pulse glow'} value={mode} onChange={event=>{
    const next=event.target.value;
    setPulse(next==='on'?{...(parent.pulse??defaultPulse)}:next==='off'&&!glass?null:undefined);
   }}>
    {!glass&&<option value="inherit">{source} · {parent.pulse?'On':'Off'}</option>}
    <option value="off">Off</option><option value="on">On</option>
   </select>
  </div>
  {local.pulse&&<PulseControls label={label} project={project} pulse={local.pulse} tint={tint} onChange={setPulse}/>}
 </div>;
}

function PulseControls({label,project,pulse,tint,onChange}:{label:string;project:Project;pulse:Pulse;tint?:string;onChange:(pulse:Pulse,color?:string)=>void}){
 return <div className="pulse-controls">
  <ProjectColor label={label+' glow color'} caption="Glow color" project={project} value={pulseColor(tint,pulse)}
   help="Auto uses a bright version of the bubble tint, or white on very dark glass." source="Auto"
   reset={pulse.color?{label:'Auto',action:()=>onChange({strength:pulse.strength,period:pulse.period})}:undefined}
   onChange={color=>onChange({...pulse,color},color)}/>
  <div className="pulse-sliders">
   <Field label={`Strength · ${Math.round(pulse.strength*100)}%`}><input type="range" aria-label={label+' glow strength'} min=".1" max="1" step=".05" value={pulse.strength} onChange={e=>onChange({...pulse,strength:+e.target.value})}/></Field>
   <Field label={`Cycle · ${pulse.period.toFixed(1)} s`}><input type="range" aria-label={label+' glow cycle'} min="1" max="6" step=".1" value={pulse.period} onChange={e=>onChange({...pulse,period:+e.target.value})}/></Field>
  </div>
 </div>;
}

export function InterfaceGlass({project,change}:{project:Project;change:(fn:(project:Project)=>void)=>void}){
 const shade=project.appearance?.glassShade??.26;
 return <>
  <Field help="Darkens the editor, exported tour and VR panels. Bubble translucency has its own control." label={`Glass shade · ${Math.round(shade*100)}%`}>
   <input aria-label="Glass shade" type="range" min="0" max="1" step=".01" value={shade} onChange={e=>change(p=>{p.appearance={...p.appearance,glassShade:+e.target.value};})}/>
  </Field>
  <BubbleStyleEditor scope="glass" project={project} onChange={({tint,pulse},color)=>change(p=>{
   p.appearance??={glassShade:shade};
   if(tint)p.appearance.glassTint=tint;else delete p.appearance.glassTint;
   if(pulse)p.appearance.bubblePulse=pulse;else delete p.appearance.bubblePulse;
   rememberColor(p,color);
  })}/>
 </>;
}
