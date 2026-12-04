import React from 'react';
import type {AudioTrack} from './model';
import {InspectorSection} from './icons';
import {AssetField} from './asset-field';
import {assetText} from './asset-text';

// The sound itself is an asset field (issue #42): Choose… lists the tour's sounds, ✕ removes the sound from here.
export function AudioEditor({value,onChange,label,place,disabled=false}:{value?:AudioTrack;onChange:(v:AudioTrack|undefined)=>void;label:string;place:string;disabled?:boolean}){
 const track=value||{source:'',loop:false,volume:1};
 return <InspectorSection title={label} icon="volume_up" defaultOpen={!!value} className="audio-editor">
  <AssetField label={assetText.field.labels.sound} groups={['sounds']} place={place} web disabled={disabled} value={track.source} onChange={source=>onChange({...track,source})} onClear={()=>onChange(undefined)}/>
  <label className="check"><input type="checkbox" checked={track.loop} onChange={e=>onChange({...track,loop:e.target.checked})}/>Loop audio</label>
  <label className="field"><span>Volume · {Math.round(track.volume*100)}%</span><input aria-label={`${label} volume`} type="range" min="0" max="1" step="0.05" value={track.volume} onChange={e=>onChange({...track,volume:Number(e.target.value)})}/></label>
 </InspectorSection>;
}
