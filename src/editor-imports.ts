import {createContext,useContext} from 'react';
import type {ImportJob} from './model';
import {createStatusLog} from '../shared/status-log.mjs';
export type StatusLog=ReturnType<typeof createStatusLog>;

// A queue snapshot also repeats jobs that did not emit a status update.
// Record changed lines per job, and keep the log for as long as it is listed.
export function createImportStatusLogs(){
 const jobs=new Map<string,{log:StatusLog;message?:string}>();
 return {
  update(next:ImportJob[]){
   const visible=new Set(next.map(job=>job.id));
   for(const id of jobs.keys())if(!visible.has(id))jobs.delete(id);
   for(const job of next){
    let entry=jobs.get(job.id);
    if(!entry){entry={log:createStatusLog()};jobs.set(job.id,entry);}
    const message=job.error||job.progress;
    if(message!==entry.message){entry.log.append(message);entry.message=message;}
   }
  },
  get(id:string){return jobs.get(id)?.log;}
 };
}
export {createEditorOperations} from '../shared/editor-operations.mjs';

export interface EditorImportTarget {sceneId?:string;viewpointId?:string;pageId?:string;bubbleId?:string}
/** `label`: what the status bar says while `read` runs (specs/state-audit.md). */
export type EditorImportTransaction=<T>(read:()=>Promise<T>,apply:(value:NonNullable<T>)=>void,target?:EditorImportTarget,label?:string)=>Promise<boolean>;

// Components can also be rendered independently of Studio. In that case there
// is no project operation lock to acquire, and their original behavior remains.
const directImport:EditorImportTransaction=async(read,apply)=>{const value=await read();if(value==null)return false;apply(value);return true;};
export const EditorImportContext=createContext<EditorImportTransaction>(directImport);
export const EditorImportTargetContext=createContext<EditorImportTarget|undefined>(undefined);
export function useEditorImport(){
 const transaction=useContext(EditorImportContext),target=useContext(EditorImportTargetContext);
 return <T,>(read:()=>Promise<T>,apply:(value:NonNullable<T>)=>void)=>transaction(read,apply,target);
}
