// Place fixed overlays outside scrolling panels but inside the root that
// owns the tour's glass shade. A fullscreen element must own its overlays.
export function overlayHost(){
 const fullscreen=document.fullscreenElement;
 if(fullscreen instanceof HTMLElement&&!fullscreen.matches('iframe,video,canvas'))return fullscreen;
 return document.querySelector<HTMLElement>('main.studio,main.viewer')??document.body;
}
