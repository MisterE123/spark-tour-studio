import {useId,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {StatusLog} from './editor-imports';
import './status-log.css';

export interface StatusHistorySelection {title:string;log:StatusLog;opener:HTMLButtonElement}
export function StatusLogDialog({history,onClose}:{history:StatusHistorySelection;onClose:()=>void}){
 const {title,log,opener}=history,id=useId(),dialog=useRef<HTMLDialogElement>(null),body=useRef<HTMLPreElement>(null),close=useRef<HTMLButtonElement>(null),follow=useRef(true);
 const [copyStatus,setCopyStatus]=useState('');
 const revision=useSyncExternalStore(log.subscribe,log.version),text=log.read();
 useLayoutEffect(()=>{
  const window=dialog.current;if(!window)return;
  window.showModal();close.current?.focus({preventScroll:true});
  return()=>{window.close();if(opener.isConnected)opener.focus({preventScroll:true});};
 },[opener]);
 useLayoutEffect(()=>{const view=body.current;if(view&&follow.current)view.scrollTop=view.scrollHeight;},[revision]);
 const copy=async()=>{try{await navigator.clipboard.writeText(log.read());setCopyStatus('Copied.');}catch{setCopyStatus('Could not copy. You can select and copy the log manually.');}};
 return <dialog ref={dialog} className="status-history-dialog dialog" aria-labelledby={id} onCancel={event=>{event.preventDefault();onClose();}}>
  <h2 id={id}>{title} log</h2>
  <pre ref={body} className="status-history-content" tabIndex={0} aria-label="Log entries" onScroll={event=>{const view=event.currentTarget;follow.current=view.scrollHeight-view.clientHeight-view.scrollTop<4;}}>{text||'No messages yet.'}</pre>
  <div className="actions"><button type="button" onClick={()=>void copy()} disabled={!text}>Copy log</button><button type="button" ref={close} onClick={onClose}>Close</button><small role="status">{copyStatus}</small></div>
 </dialog>;
}
