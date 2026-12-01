import {useRef,useState} from 'react';
import {useEditorImport} from './editor-imports';
import {Button,Field} from './ui';

export function ObjectSogField({value,onChange,canChoose,onConvert}:{value:string;onChange:(value:string)=>void;canChoose:boolean;onConvert:()=>void}){
 const importFile=useEditorImport();
 const [error,setError]=useState('');
 async function choose(){
  setError('');
  try{await importFile(()=>window.studio!.importAsset('sog-object'),onChange);}
  catch(cause){setError(cause instanceof Error?cause.message:String(cause));}
 }
 return <section className="object-sog-field">
  <Field label="Object SOG"><input aria-label="Object SOG" value={value} placeholder="Project path or HTTPS .sog URL" onChange={event=>onChange(event.target.value)}/></Field>
  <div className="actions"><Button disabled={!canChoose} onClick={()=>void choose()}>Choose .sog file…</Button><Button disabled={!canChoose} onClick={onConvert}>Convert object PLY…</Button></div>
  <p className="muted">Visitors can turn the object and read its story. The surrounding scene pauses and stays in memory, so choose an object small enough to fit alongside it on your visitors’ devices.</p>
  {error&&<p role="alert">{error}</p>}
 </section>;
}

export function SogResultPath({source}:{source:string}){
 const input=useRef<HTMLInputElement>(null),[message,setMessage]=useState('');
 const copy=async()=>{
  try{await navigator.clipboard.writeText(source);setMessage('Path copied.');}
  catch{input.current?.focus();input.current?.select();setMessage('Path selected. Press Ctrl+C to copy.');}
 };
 return <details>
  <summary>Reuse this SOG</summary>
  <Field label="Project path"><input ref={input} value={source} readOnly onFocus={e=>e.currentTarget.select()}/></Field>
  <div className="actions"><Button onClick={()=>void copy()}>Copy project path</Button><small role="status">{message}</small></div>
  <p className="muted">Paste this path into another bubble’s Object SOG field in this project.</p>
 </details>;
}
