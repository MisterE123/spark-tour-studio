import {useCallback,useEffect,useState,type RefObject} from 'react';

// Full screen for the visitor viewer: the whole viewer element, so every panel,
// sheet and page inside it stays on screen. Safari before 16.4 has only the
// webkit-prefixed API; iPhone Safari has no element full screen at all (only
// video), so there the control is not shown.
type PrefixedDocument=Document&{webkitFullscreenEnabled?:boolean;webkitFullscreenElement?:Element|null;webkitExitFullscreen?:()=>Promise<void>|void};
type PrefixedElement=HTMLElement&{webkitRequestFullscreen?:()=>Promise<void>|void};

const doc=()=>document as PrefixedDocument;

/** The element shown full screen now, if any. */
export function fullScreenElement():Element|null{return doc().fullscreenElement??doc().webkitFullscreenElement??null;}

/** True where the browser lets this page show an element full screen. */
export function fullScreenAvailable(){
 if(typeof document==='undefined')return false;
 const d=doc(),probe=document.documentElement as PrefixedElement;
 const enabled=d.fullscreenEnabled??d.webkitFullscreenEnabled??false;
 return !!enabled&&(typeof probe.requestFullscreen==='function'||typeof probe.webkitRequestFullscreen==='function');
}

function request(element:PrefixedElement){
 if(typeof element.requestFullscreen==='function')return element.requestFullscreen({navigationUI:'hide'});
 return Promise.resolve(element.webkitRequestFullscreen?.());
}
function exit(){
 const d=doc();
 if(typeof d.exitFullscreen==='function')return d.exitFullscreen();
 return Promise.resolve(d.webkitExitFullscreen?.());
}

/**
 * A modal dialog opened before the viewer went full screen sits under the full
 * screen element in the top layer, so it would be hidden. Opening it again puts
 * it back on top, keeping its focus and scroll position.
 */
function raiseModalDialogs(root:Element){
 let open:HTMLDialogElement[]=[];
 try{open=[...root.querySelectorAll<HTMLDialogElement>('dialog:modal')];}catch{return;}
 for(const dialog of open){
  const focused=document.activeElement instanceof HTMLElement&&dialog.contains(document.activeElement)?document.activeElement:null;
  const scrolled=[dialog,...dialog.querySelectorAll<HTMLElement>('*')].filter(element=>element.scrollTop>0).map(element=>[element,element.scrollTop] as const);
  dialog.close();
  dialog.showModal();
  for(const [element,top] of scrolled)element.scrollTop=top;
  focused?.focus({preventScroll:true});
 }
}

/** Typing in these never toggles full screen. */
const typingTarget='input,textarea,select,[contenteditable]:not([contenteditable=false])';

/**
 * Full screen state of `root`, kept in step with `fullscreenchange`: the visitor
 * can also leave with Esc, a system gesture or the browser's own controls.
 * `keyboard` makes F toggle it when focus is not in a text field.
 */
export function useFullScreen(root:RefObject<HTMLElement|null>,{keyboard=true,blocked}:{keyboard?:boolean;blocked?:()=>boolean}={}){
 const [available]=useState(fullScreenAvailable);
 const [active,setActive]=useState(()=>!!root.current&&fullScreenElement()===root.current);
 useEffect(()=>{
  if(!available)return;
  const sync=()=>{
   const element=fullScreenElement(),mine=!!root.current&&element===root.current;
   setActive(mine);
   if(mine&&root.current)raiseModalDialogs(root.current);
  };
  sync();
  document.addEventListener('fullscreenchange',sync);
  document.addEventListener('webkitfullscreenchange',sync);
  return()=>{document.removeEventListener('fullscreenchange',sync);document.removeEventListener('webkitfullscreenchange',sync);};
 },[available,root]);
 const toggle=useCallback(()=>{
  const element=root.current;
  if(!available||!element)return;
  const done=fullScreenElement()===element?exit():request(element);
  // A refusal (no user gesture, a policy, a headset session) leaves things as they were.
  void Promise.resolve(done).catch(()=>{});
 },[available,root]);
 useEffect(()=>{
  if(!available||!keyboard)return;
  const key=(event:KeyboardEvent)=>{
   if(event.defaultPrevented||event.repeat||event.ctrlKey||event.metaKey||event.altKey||event.key.toLowerCase()!=='f')return;
   const target=event.target as Element|null;
   if(target?.closest?.(typingTarget)||blocked?.())return;
   event.preventDefault();
   toggle();
  };
  window.addEventListener('keydown',key);
  return()=>window.removeEventListener('keydown',key);
 },[available,keyboard,blocked,toggle]);
 return {available,active,toggle,label:active?'Exit full screen':'Full screen',icon:(active?'fullscreen_exit':'fullscreen') as 'fullscreen'|'fullscreen_exit'};
}
