// Recent projects and where the open project lives (issue #40): the welcome screen's list, the File > Open recent
// items, the Tour tab's "Open folder" button and the window title. The list itself is kept by the desktop side in
// Studio's own user data (desktop/recent-projects.cjs); this file only shows it.
import React,{useCallback,useEffect,useState} from 'react';
import {IconButton} from './icons';
import type {MenuAction} from './editor-menus';
import {windowTitle,type CheckedRecentProject} from '../shared/recent-projects.mjs';
import './recent-projects.css';

export const recentText={
 heading:'Recent projects',
 openRecent:'Open recent',
 openProjectFolder:'Open project folder',
 openFolder:'Open folder',
 projectFolder:'Project folder:',
 none:'No recent projects',
 missing:'Missing',
 missingNote:'This folder or its tour file is no longer there.',
 untitled:'Untitled tour',
 remove:(name:string)=>`Remove ${name} from this list (nothing is deleted from your computer)`,
 removeMissing:'Remove missing projects from this list',
};

const shownName=(item:CheckedRecentProject)=>item.name||recentText.untitled;

/** The list as the desktop last reported it; refreshed when `key` changes (a project opened, created or saved). */
export function useRecentProjects(key:unknown){
 const [entries,setEntries]=useState<CheckedRecentProject[]>([]);
 const refresh=useCallback(async()=>{try{const list=await window.studio?.listRecentProjects?.();setEntries(Array.isArray(list)?list:[]);}catch{/* The list is a convenience: keep the last one shown. */}},[]);
 const forget=useCallback(async(folder:string)=>{try{const list=await window.studio?.forgetRecentProject?.(folder);if(Array.isArray(list))setEntries(list);else await refresh();}catch{await refresh();}},[refresh]);
 useEffect(()=>{void refresh();},[key,refresh]);
 return {entries,refresh,forget};
}

/** The window title follows the tour's name and the project folder; Electron shows document.title in the title bar. */
export function useWindowTitle(name:string,path:string){
 useEffect(()=>{document.title=windowTitle({name,path});},[name,path]);
}

export function recentMenuItems(entries:CheckedRecentProject[],open:(folder:string)=>void,forget:(folder:string)=>void):MenuAction[]{
 if(!entries.length)return [{label:recentText.none,disabled:true,run:()=>{}}];
 const items:MenuAction[]=entries.map(item=>({label:shownName(item),detail:item.missing?`${recentText.missing} · ${item.path}`:item.path,disabled:item.missing,run:()=>open(item.path)}));
 if(entries.some(item=>item.missing))items.push({label:recentText.removeMissing,icon:'close',run:()=>{for(const item of entries)if(item.missing)forget(item.path);}});
 return items;
}

export function RecentProjectsList({entries,disabled,onOpen,onForget}:{entries:CheckedRecentProject[];disabled:boolean;onOpen:(folder:string)=>void;onForget:(folder:string)=>void}){
 if(!entries.length)return null;
 return <section className="recent-projects" aria-label={recentText.heading}><div className="eyebrow">{recentText.heading.toUpperCase()}</div><ul>{entries.map(item=><li key={item.path} className={item.missing?'missing':''}>
  <button className="recent-project-open" disabled={disabled||item.missing} onClick={()=>onOpen(item.path)} aria-label={`${shownName(item)}, ${item.path}${item.missing?', '+recentText.missing:''}`} title={item.missing?recentText.missingNote:item.path}>
   <span className="recent-project-name">{shownName(item)}{item.missing&&<span className="recent-project-missing">{recentText.missing}</span>}</span>
   <span className="recent-project-path">{item.path}</span>
  </button>
  <IconButton icon="close" className="recent-project-remove" label={recentText.remove(shownName(item))} disabled={disabled} onClick={()=>onForget(item.path)}/>
 </li>)}</ul></section>;
}

/** The Tour tab's line: the selectable path and a button that shows the folder in the file manager. */
export function ProjectFolderLine({path,onOpen}:{path:string;onOpen:()=>void}){
 return <p className="muted break project-folder-line">{recentText.projectFolder} <span className="project-folder-path">{path}</span> <button type="button" className="project-folder-open" onClick={onOpen}>{recentText.openFolder}</button></p>;
}
