import {InspectorSection} from './icons';
import {solidBackgroundColors} from '../shared/background.mjs';
import React from 'react';
import {ProjectColor} from './project-color';
import type {Project,SceneBackground} from './model';import {emptyTransform} from './model';import {Field,TransformForm} from './ui';
import {AssetField} from './asset-field';
import {assetText} from './asset-text';
import {PLAIN_BACKGROUND} from '../shared/assets.mjs';
// The panorama and the background splat are asset fields (issue #42); ✕ leaves the plain colour, as Remove from tour does.
export function BackgroundEditor({project,value,place,disabled,onChange}:{project:Project;value?:SceneBackground;place:string;disabled:boolean;onChange:(value:SceneBackground,color?:string)=>void}){const type=value?.type||'solid',colors=solidBackgroundColors(value);const plain=()=>onChange({...PLAIN_BACKGROUND});
 return <InspectorSection title="Background" icon="panorama"><Field label="Background type"><select aria-label="Background type" value={type} disabled={disabled} onChange={e=>{const type=e.target.value;onChange(type==='solid'?{type:'solid',color:'#0b151d'}:type==='panorama'?{type:'panorama',source:'',yawDegrees:0}:{type:'splat',source:'',transform:emptyTransform()});}}><option value="solid">Solid color</option><option value="panorama">Equirectangular panorama</option><option value="splat">Gaussian splat</option></select></Field>{type==='solid'?<>
  <ProjectColor project={project} label="Top hemisphere color" disabled={disabled} value={colors.top} onChange={color=>onChange({type:'solid',color,topColor:color,bottomColor:colors.bottom},color)}/>
  <ProjectColor project={project} label="Bottom hemisphere color" disabled={disabled} value={colors.bottom} onChange={color=>onChange({type:'solid',color:colors.top,topColor:colors.top,bottomColor:color},color)}/>
  <p className="muted">Colors blend softly at the horizon.</p></>:value?.type==='panorama'?<><AssetField label={assetText.field.labels.panorama} groups={['images']} place={place} web disabled={disabled} value={value.source} onChange={source=>onChange({...value,source})} onClear={plain}/><Field label="Panorama rotation · degrees"><input aria-label="Panorama rotation" type="number" min="-360" max="360" step="1" value={value.yawDegrees} onChange={e=>onChange({...value,yawDegrees:Math.max(-360,Math.min(360,Number(e.target.value)))})}/></Field></>:value?.type==='splat'?<><AssetField label={assetText.field.labels.backgroundSplat} groups={['bgsplats']} place={place} disabled={disabled} value={value.source} onChange={source=>onChange({...value,source,transform:value.transform||emptyTransform()})} onClear={plain}/><InspectorSection title="Background splat alignment" icon="open_with"><TransformForm value={value.transform} onChange={transform=>onChange({...value,transform})}/></InspectorSection></>:null}</InspectorSection>;
}
