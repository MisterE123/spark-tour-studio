// Test harness only (scripts/row-menu-check.mjs): three invented rows with the row menu of src/row-menu.tsx, in a
// 235 px list at the window's bottom-right corner, so menus have to stay inside the window.
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {RowMoreButton,useRowMenu,type RowMenuEntry} from '../src/row-menu';
import {assetText} from '../src/asset-text';

const log:string[]=[];
(window as unknown as {harness:{log:string[]}}).harness={log};
const names=['Harbour Gate','Fish Market Hall','Lighthouse Gallery'];
const m=assetText.scenes.menu,k=assetText.scenes.shortcuts,r=assetText.scenes.reasons;

function Row({name,index,selected,select}:{name:string;index:number;selected:boolean;select:()=>void}){
 const items=():RowMenuEntry[]=>[
  {label:m.rename,icon:'edit',shortcut:k.rename,run:()=>log.push(`rename ${name}`)},
  {label:m.setStart,disabled:index===0,reason:r.isStart,run:()=>log.push(`start ${name}`)},
  {label:m.duplicate,icon:'content_copy',shortcut:k.duplicate,run:()=>log.push(`duplicate ${name}`)},
  {separator:true},
  {label:m.moveUp,icon:'arrow_upward',shortcut:k.moveUp,disabled:index===0,reason:r.first,run:()=>log.push(`up ${name}`)},
  {label:m.moveDown,icon:'arrow_downward',shortcut:k.moveDown,disabled:index===names.length-1,reason:r.last,run:()=>log.push(`down ${name}`)},
  {separator:true},
  {label:m.delete,icon:'delete',shortcut:k.delete,danger:true,run:()=>log.push(`delete ${name}`)},
 ];
 const menu=useRowMenu(items,{label:name,onOpen:select});
 return <div className={`object-row${selected?' selected':''}`} role="option" aria-selected={selected} aria-label={name} tabIndex={selected?0:-1} data-name={name}
  {...menu.rowProps} onClick={select}>
  <span><strong>{name}</strong><small>{assetText.scenes.detail(index+2,index)}</small></span>
  <RowMoreButton menu={menu} label={assetText.more(name)} tabIndex={selected?0:-1}/>
  {menu.popup}
 </div>;
}

function Harness(){
 const [selected,setSelected]=useState(0);
 return <div style={{position:'fixed',right:0,bottom:0,width:235,padding:6}}>
  <button id="before">Before the list</button>
  <div className="object-list" role="listbox" aria-label="Scenes">
   {names.map((name,i)=><Row key={name} name={name} index={i} selected={selected===i} select={()=>setSelected(i)}/>)}
  </div>
 </div>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><Harness/></React.StrictMode>);
