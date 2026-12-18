// A short-lived editor drag owns its own lock. Visitor mouselook and the
// transform gizmos have separate pointer lifetimes and keep their own inputs.
type Drag={
 bounds?:HTMLElement;
 horizontal?:boolean;
 move:(dx:number,dy:number,event:MouseEvent)=>void;
 end?:(moved:boolean,cancelled:boolean,event?:PointerEvent)=>void;
};
let active:{owner:HTMLElement;cancel:()=>void}|undefined;
export const editorDragOwns=(element:Element)=>active?.owner===element;
export const cancelEditorDrag=()=>active?.cancel();

export function continuousDrag(start:PointerEvent,owner:HTMLElement,drag:Drag){
 if(active||document.pointerLockElement||!start.isPrimary)return;
 const id=start.pointerId,button=start.button;
 let x=start.clientX,y=start.clientY,moved=false,locked=false,done=false;
 const cursor=document.createElement('div');
 cursor.className='drag-cursor'+(drag.horizontal?' numeric':'');
 cursor.setAttribute('aria-hidden','true');
 const controller=new AbortController();
 const options={capture:true,signal:controller.signal};
 const finish=(cancelled:boolean,event?:PointerEvent)=>{
  if(done)return;
  done=true;
  controller.abort();
  cursor.remove();
  owner.removeAttribute('data-dragging');
  if(document.pointerLockElement===owner)document.exitPointerLock();
  if(owner.hasPointerCapture(id))owner.releasePointerCapture(id);
  active=undefined;
  drag.end?.(moved,cancelled,event);
 };
 const cancel=()=>finish(true);
 active={owner,cancel};
 const wrap=(v:number,low:number,width:number)=>low+((v-low)%width+width)%width;
 const display=()=>{
  if(document.pointerLockElement!==owner)return;
  const bounds=drag.bounds?.getBoundingClientRect();
  x=wrap(x,bounds?.left??0,Math.max(1,bounds?.width??innerWidth));
  y=wrap(y,bounds?.top??0,Math.max(1,bounds?.height??innerHeight));
  cursor.style.left=x+'px';cursor.style.top=(drag.horizontal?start.clientY:y)+'px';
  if(!cursor.isConnected)document.body.appendChild(cursor);
 };
 const begin=()=>{
  moved=true;
  owner.dataset.dragging='true';
  if(start.isTrusted){
   try{owner.setPointerCapture(id);}catch{/* UI automation or an already released pointer. */}
   // Pointer capture keeps the drag usable when a browser declines pointer lock.
   if(start.pointerType==='mouse'&&owner.requestPointerLock){
    try{
     const result=owner.requestPointerLock();
     result?.then(()=>{
      if(done&&document.pointerLockElement===owner&&!editorDragOwns(owner))document.exitPointerLock();
     }).catch(()=>{});
    }catch{/* Capture fallback. */}
   }
  }
 };
 window.addEventListener('pointermove',event=>{
  if(event.pointerId!==id)return;
  if(!owner.isConnected){cancel();return;}
  if(document.pointerLockElement===owner){event.stopPropagation();return;}
  const dx=event.clientX-x,dy=event.clientY-y;
  if(!moved){
   if((drag.horizontal?Math.abs(dx):Math.hypot(dx,dy))<4)return;
   begin();
  }
  x=event.clientX;y=event.clientY;
  event.preventDefault();event.stopPropagation();
  drag.move(dx,dy,event);
 },options);
 // Locked pointer coordinates stay fixed. Read relative movements exactly once.
 window.addEventListener('mousemove',event=>{
  if(document.pointerLockElement!==owner||!moved)return;
  if(!owner.isConnected){cancel();return;}
  const dx=event.movementX,dy=event.movementY;
  x+=dx;y+=dy;display();
  if(dx||dy)drag.move(dx,dy,event);
 },options);
 document.addEventListener('pointerlockchange',()=>{
  if(document.pointerLockElement===owner){locked=true;display();}
  else if(locked)cancel();
 },options);
 window.addEventListener('pointerup',event=>{
  if(event.pointerId===id&&event.button===button)finish(false,event);
 },options);
 // Releasing one button of a chord need not send pointerup.
 window.addEventListener('mouseup',event=>{if(event.button===button)finish(false);},options);
 window.addEventListener('pointercancel',event=>{if(event.pointerId===id)cancel();},options);
 window.addEventListener('keydown',event=>{
  if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();cancel();}
 },options);
 window.addEventListener('blur',cancel,{signal:controller.signal});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel();},options);
 return cancel;
}
