import React,{useId,useState} from 'react';
import type {Project,TourBranding} from './model';
import {STUDIO_CREDIT,brandingUrlIssue} from '../shared/branding.mjs';
import {rememberColor} from '../shared/project-colors.mjs';
import {ProjectColor} from './project-color';
import {Field} from './ui';
import {AssetField} from './asset-field';
import {assetText} from './asset-text';
import {InspectorSection,InspectorHelp} from './icons';

function BrandUrlField({label,value,placeholder,onChange}:{label:string;value:string;placeholder:string;onChange:(value:string)=>void}){
 const id=useId(),[blurred,setBlurred]=useState(false),issue=blurred?brandingUrlIssue(value):'';
 return <Field label={label}><input type="text" inputMode="url" autoCapitalize="none" spellCheck={false} value={value} placeholder={placeholder} aria-invalid={issue?true:undefined} aria-describedby={issue?id:undefined} onBlur={()=>setBlurred(true)} onChange={event=>onChange(event.target.value)}/>{issue&&<small id={id} className="muted">{issue}</small>}</Field>;
}

export function BrandEditor({project,base,disabled,change}:{project:Project;base:string;disabled?:boolean;change:(fn:(project:Project)=>void)=>void}){
 const brand=project.branding||{},set=(patch:Partial<TourBranding>)=>change(project=>{project.branding={...project.branding,...patch};});
 return <InspectorSection section="branding" title="Tour branding" icon="photo" defaultOpen>
  <div className="settings-pair"><Field label="Brand name" help="Your organization in the exported tour. The tour keeps its own title and description."><input value={brand.name||''} placeholder="Author or organization" onChange={event=>set({name:event.target.value})}/></Field>
  <BrandUrlField label="Brand website" value={brand.website||''} placeholder="example.com or https://…" onChange={website=>set({website})}/></div>
  <AssetField label={assetText.field.labels.logo} groups={['images']} place="branding:logo" web disabled={disabled} value={brand.logo||''} onChange={logo=>set({logo})}/>
  <AssetField label={assetText.field.labels.favicon} groups={['images']} place="branding:favicon" web disabled={disabled} value={brand.favicon||''} onChange={favicon=>set({favicon})}/>
  <small className="muted">Browser tab icon · PNG, SVG or ICO</small>
  <Field label="Footer text"><textarea value={brand.footer||''} placeholder="Copyright, credits or a short note" onChange={event=>set({footer:event.target.value})}/></Field>
  <div className="inspector-row"><label className="check"><input aria-label="Show studio credit" type="checkbox" checked={brand.showStudioCredit!==false} onChange={event=>set({showStudioCredit:event.target.checked})}/>Show “{STUDIO_CREDIT}” link</label>
   <InspectorHelp label="Studio credit help" hint="This optional credit helps others find the studio."/></div>
  <InspectorSection title="Browser & link previews" icon="ios_share">
   <Field label="Browser tab title"><input value={brand.tabTitle||''} placeholder={project.title} onChange={event=>set({tabTitle:event.target.value})}/></Field>
   <Field label="Search description"><textarea value={brand.metaDescription||''} placeholder={project.description} onChange={event=>set({metaDescription:event.target.value})}/></Field>
   <AssetField label={assetText.field.labels.socialImage} groups={['images']} place="branding:socialImage" web disabled={disabled} value={brand.socialImage||''} onChange={socialImage=>set({socialImage})}/>
   <p className="muted">Used when sharing a link. Leave empty to use the tour cover.</p>
   <BrandUrlField label="Public tour URL" value={brand.publicUrl||''} placeholder="your-site.example/tour/" onChange={publicUrl=>set({publicUrl})}/>
   <label className="check"><input aria-label="Use custom browser theme color" type="checkbox" checked={!!brand.themeColor} onChange={event=>{if(event.target.checked)set({themeColor:'#252a2d'});else change(project=>{const next={...project.branding};delete next.themeColor;project.branding=next;});}}/>Use custom browser theme color</label>
   {brand.themeColor&&<ProjectColor project={project} label="Browser theme color" value={brand.themeColor} onChange={themeColor=>change(p=>{
    p.branding={...p.branding,themeColor};rememberColor(p,themeColor);
   })}/>}
  </InspectorSection>
 </InspectorSection>;
}
