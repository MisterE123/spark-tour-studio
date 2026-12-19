// The row menu pattern of the scene list and the Assets tab (issue #42, specs/assets/README.md 5.3, 8.3 and 9):
// right-click, the Menu key, Shift+F10, a long press on touch, or the row's "…" button opens the same menu. The
// popup is the editor's own menu (`.editor-menu-popup`, `MenuItem`, `arrowFocus` from editor-menus.tsx) in a
// portal, placed at the pointer or under the button and kept inside the window. The items are the caller's.
import React,{useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {overlayHost} from './overlay-host';
import {Icon} from './icons';
import {MenuItem,arrowFocus,type MenuAction} from './editor-menus';
import './row-menu.css';

/** A menu item (with `danger` for Delete…, and `reason`: why it is disabled), or a separator line. */
export type RowMenuItem=MenuAction&{danger?:boolean;reason?:string};
export type RowMenuEntry=RowMenuItem|{separator:true};
/** A touch held this long without moving opens the menu (README 9). */
export const LONG_PRESS_MS=500;
const LONG_PRESS_SLOP=8;
const EDGE=8;

type Anchor={kind:'point';x:number;y:number}|{kind:'below';rect:DOMRect;align:'start'|'end'};
type OpenState={anchor:Anchor;returnTo:HTMLElement|null;from:HTMLElement|null};
type RowProps={
 'data-row-menu':'';
 onContextMenu:(e:React.MouseEvent<HTMLElement>)=>void;
 onKeyDown:(e:React.KeyboardEvent<HTMLElement>)=>void;
 onPointerDown:(e:React.PointerEvent<HTMLElement>)=>void;
 onPointerMove:(e:React.PointerEvent<HTMLElement>)=>void;
 onPointerUp:(e:React.PointerEvent<HTMLElement>)=>void;
 onPointerCancel:(e:React.PointerEvent<HTMLElement>)=>void;
 onClickCapture:(e:React.MouseEvent<HTMLElement>)=>void;
};
export interface RowMenu{
 open:boolean;
 /** Spread on the row. A row with keys of its own calls `handleKey` first instead of using `onKeyDown`. */
 rowProps:RowProps;
 /** Opens the menu for ContextMenu or Shift+F10 and returns true; false for any other key. */
 handleKey:(e:React.KeyboardEvent<HTMLElement>)=>boolean;
 openAt:(x:number,y:number,returnTo?:HTMLElement|null)=>void;
 openUnder:(element:HTMLElement,returnTo?:HTMLElement|null)=>void;
 /** Closes; `returnFocus` puts focus back on the row or "…" button that opened it. */
 close:(returnFocus?:boolean)=>void;
 /** Props for `RowMoreButton` (given through its `menu` prop). */
 toggleFrom:(button:HTMLElement)=>void;
 /** Render it anywhere (a portal outside the list); null while closed. */
 popup:React.ReactNode;
}

const isSeparator=(entry:RowMenuEntry):entry is {separator:true}=>'separator' in entry;
const menuAction=({danger,reason,...action}:RowMenuItem):MenuAction=>action;
const rowOf=(element:HTMLElement)=>element.closest<HTMLElement>('[data-row-menu]')??element;

/**
 * The menu of one row. `items` is read when the menu renders, so a function lets them follow the row's state.
 * `label` names the menu for screen readers (the row's name); `onOpen` runs as it opens (a row selects itself).
 */
export function useRowMenu(items:RowMenuEntry[]|(()=>RowMenuEntry[]),{label,onOpen}:{label:string;onOpen?:()=>void}):RowMenu{
 const [state,setState]=useState<OpenState|null>(null);
 const popupRef=useRef<HTMLDivElement>(null);
 const openedAt=useRef(-Infinity);
 const press=useRef<{id:number;x:number;y:number;timer:number;row:HTMLElement}|null>(null);
 const swallowClick=useRef(false);
 const onOpenRef=useRef(onOpen);onOpenRef.current=onOpen;

 const show=useCallback((anchor:Anchor,returnTo:HTMLElement|null,from:HTMLElement|null=null)=>{
  openedAt.current=performance.now();
  onOpenRef.current?.();
  setState({anchor,returnTo,from});
 },[]);
 const current=useRef<OpenState|null>(null);current.current=state;
 const close=useCallback((returnFocus=false)=>{
  const open=current.current;current.current=null;
  setState(null);
  // Synchronously, so an item's action (rename, a dialog) can move focus on after it.
  if(open&&returnFocus&&open.returnTo?.isConnected)open.returnTo.focus();
 },[]);
 const openAt=useCallback((x:number,y:number,returnTo:HTMLElement|null=null)=>show({kind:'point',x,y},returnTo),[show]);
 const openUnder=useCallback((element:HTMLElement,returnTo:HTMLElement|null=element)=>show({kind:'below',rect:element.getBoundingClientRect(),align:'end'},returnTo,element),[show]);
 const toggleFrom=useCallback((button:HTMLElement)=>{if(state)close(true);else openUnder(button,button);},[state,close,openUnder]);

 /** From the keyboard: under the row's "…" button when it shows, else under the row's start. */
 const openFromKeyboard=useCallback((target:HTMLElement)=>{
  const row=rowOf(target),more=row.querySelector<HTMLElement>('.row-more');
  const returnTo=target.closest<HTMLElement>('.row-more')??row;
  if(more&&more.getClientRects().length)show({kind:'below',rect:more.getBoundingClientRect(),align:'end'},returnTo,more);
  else{const r=row.getBoundingClientRect();show({kind:'below',rect:new DOMRect(r.left+12,r.top,0,r.height),align:'start'},returnTo);}
 },[show]);
 const handleKey=useCallback((e:React.KeyboardEvent<HTMLElement>)=>{
  if(e.key!=='ContextMenu'&&!(e.key==='F10'&&e.shiftKey))return false;
  if((e.target as HTMLElement).closest('input,textarea,select,[contenteditable="true"]'))return false;
  e.preventDefault();e.stopPropagation();
  openFromKeyboard(e.target as HTMLElement);
  return true;
 },[openFromKeyboard]);

 const cancelPress=useCallback(()=>{if(press.current){window.clearTimeout(press.current.timer);press.current=null;}},[]);
 const rowProps:RowProps={
  'data-row-menu':'',
  onContextMenu:e=>{
   if((e.target as HTMLElement).closest('input,textarea,[contenteditable="true"]'))return;
   e.preventDefault();
   // The Menu key, Shift+F10 and a long press also fire contextmenu after the menu opened: keep the first.
   if(current.current&&performance.now()-openedAt.current<1000)return;
   const row=rowOf(e.currentTarget);
   // A contextmenu from the keyboard has no pointer position: place it as the keys do.
   if(e.clientX===0&&e.clientY===0&&e.button!==2)openFromKeyboard(e.target as HTMLElement);
   else openAt(e.clientX,e.clientY,row);
  },
  onKeyDown:e=>{handleKey(e);},
  onPointerDown:e=>{
   if(e.pointerType==='mouse'||e.button!==0)return;
   cancelPress();
   const row=rowOf(e.currentTarget),x=e.clientX,y=e.clientY;
   press.current={id:e.pointerId,x,y,row,timer:window.setTimeout(()=>{press.current=null;swallowClick.current=true;openAt(x,y,row);},LONG_PRESS_MS)};
  },
  onPointerMove:e=>{const p=press.current;if(p&&p.id===e.pointerId&&Math.hypot(e.clientX-p.x,e.clientY-p.y)>LONG_PRESS_SLOP)cancelPress();},
  onPointerUp:cancelPress,
  onPointerCancel:cancelPress,
  onClickCapture:e=>{if(swallowClick.current){swallowClick.current=false;e.preventDefault();e.stopPropagation();}},
 };
 useEffect(()=>cancelPress,[cancelPress]);

 // Place it once it has a size, keep it inside the window, then focus the first enabled item.
 useLayoutEffect(()=>{
  const el=popupRef.current;if(!state||!el)return;
  const width=el.offsetWidth,height=el.offsetHeight,vw=window.innerWidth,vh=window.innerHeight;
  let left:number,top:number;
  if(state.anchor.kind==='point'){
   const {x,y}=state.anchor;
   left=x+width>vw-EDGE?x-width:x;
   top=y+height>vh-EDGE?y-height:y;
  }else{
   const {rect,align}=state.anchor;
   left=align==='end'?rect.right-width:rect.left;
   top=rect.bottom+4;
   if(top+height>vh-EDGE)top=rect.top-height-4;
  }
  left=Math.max(EDGE,Math.min(left,vw-EDGE-width));
  top=Math.max(EDGE,Math.min(top,vh-EDGE-height));
  el.style.left=`${Math.round(left)}px`;el.style.top=`${Math.round(top)}px`;el.style.visibility='visible';
  el.querySelector<HTMLButtonElement>(':scope > button:not(:disabled)')?.focus();
 },[state]);

 // Close on a press outside, on scrolling the page under it, on resizing and when the window loses focus.
 useEffect(()=>{
  if(!state)return;
  const inside=(target:EventTarget|null)=>target instanceof Node&&(popupRef.current?.contains(target)||state.from?.contains(target));
  const pointer=(e:PointerEvent)=>{if(!inside(e.target))close(false);};
  const scroll=(e:Event)=>{if(!inside(e.target))close(false);};
  const away=()=>close(false);
  document.addEventListener('pointerdown',pointer,true);
  document.addEventListener('scroll',scroll,true);
  window.addEventListener('resize',away);
  window.addEventListener('blur',away);
  return ()=>{document.removeEventListener('pointerdown',pointer,true);document.removeEventListener('scroll',scroll,true);window.removeEventListener('resize',away);window.removeEventListener('blur',away);};
 },[state,close]);

 // What a row menu adds to the editor's `MenuItem`: the reason a disabled item is disabled (tooltip and
 // `aria-description`) and the danger colour. The buttons stay direct children of the popup, as `arrowFocus` needs.
 const entries=state?(typeof items==='function'?items():items):[];
 useLayoutEffect(()=>{
  const el=popupRef.current;if(!state||!el)return;
  const buttons=el.querySelectorAll<HTMLButtonElement>(':scope > button');
  entries.filter((entry):entry is RowMenuItem=>!isSeparator(entry)).forEach((item,i)=>{
   const button=buttons[i];if(!button)return;
   button.classList.toggle('menu-danger',!!item.danger);
   if(item.disabled&&item.reason){button.title=item.reason;button.setAttribute('aria-description',item.reason);}
   else button.removeAttribute('aria-description');
  });
 });

 let popup:React.ReactNode=null;
 if(state){
  const done=()=>close(true);
  popup=createPortal(<div ref={popupRef} className="editor-menu-popup row-menu-popup" role="menu" aria-label={label}
   onContextMenu={e=>e.preventDefault()}
   onKeyDown={e=>{
    if(e.key==='Escape'||e.key==='Tab'){e.preventDefault();e.stopPropagation();close(true);return;}
    arrowFocus(e);
   }}>
   {entries.map((entry,i)=>isSeparator(entry)
    ?<div key={i} className="row-menu-separator" role="separator"/>
    :<MenuItem key={i} action={menuAction(entry)} close={done}/>)}
  </div>,overlayHost());
 }
 return {open:!!state,rowProps,handleKey,openAt,openUnder,close,toggleFrom,popup};
}

/**
 * The role of a list row, the same in the Scenes and Assets lists. An `option`'s children are presentational in
 * ARIA, so a screen reader may not reach the rename field inside it: while renaming, the row is a `group` named as
 * the option was, and the field is its child. The "…" button stays for pointer and Tab users; the option names the
 * keys that open the same menu, so the menu does not depend on a button inside the option.
 */
export function rowRoleProps(renaming:boolean,selected:boolean){
 return renaming?{role:'group'} as const:{role:'option','aria-selected':selected,'aria-keyshortcuts':'Shift+F10'} as const;
}

/**
 * The row's "…" button: 32 × 32, at the row's right. It shows on the hovered, focused and selected row and while
 * its menu is open, and always on touch screens (row-menu.css). `label` is "More for {name}" (A15).
 */
export function RowMoreButton({menu,label,tabIndex}:{menu:RowMenu;label:string;tabIndex?:number}){
 return <button type="button" className="row-more" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={menu.open} tabIndex={tabIndex}
  onPointerDown={e=>e.stopPropagation()}
  onClick={e=>{e.stopPropagation();menu.toggleFrom(e.currentTarget);}}
  onKeyDown={e=>{if(e.key==='Enter'||e.key===' '||e.key==='ArrowDown'){e.preventDefault();e.stopPropagation();if(!menu.open)menu.openUnder(e.currentTarget);}else if(menu.handleKey(e))return;}}>
  <Icon name="more_horiz" size={20}/>
 </button>;
}
