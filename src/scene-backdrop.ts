/** The longest side of the picture, and its share of the canvas per side. */
export const BACKDROP_MAX_SIDE=512,BACKDROP_SCALE=.25;

/** The picture's size for a canvas: a quarter per side, no more than 512 on the long side, at least 1. */
export function backdropSize(width:number,height:number){
 const scale=Math.min(BACKDROP_SCALE,BACKDROP_MAX_SIDE/Math.max(width,height,1));
 return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
}

/**
 * One small, still picture of the tour, shown in the canvas's place while the object inspector
 * borrows the canvas and the tour is not drawn (#41). The tour's canvas keeps no drawing buffer, so
 * the caller draws a frame and the picture is copied from it in the same task. A 2D canvas holds
 * it: there is no texture, bitmap or address to release, only this element and its pixels.
 */
export class SceneBackdrop {
 private picture?:HTMLCanvasElement;
 private timer=0;
 get element(){return this.picture;}
 /** Copies the source canvas, just drawn by `draw`, into a new picture. Any failure leaves no picture. */
 capture(source:HTMLCanvasElement,draw:()=>void){
  this.release();
  if(!source.width||!source.height)return false;
  const size=backdropSize(source.width,source.height),picture=document.createElement('canvas');
  try{
   picture.width=size.width;picture.height=size.height;
   const context=picture.getContext('2d',{alpha:false});
   if(!context)throw Error('No 2D context.');
   draw();
   context.imageSmoothingQuality='medium';
   context.drawImage(source,0,0,size.width,size.height);
  }catch{
   picture.width=picture.height=0;
   return false;
  }
  picture.className='scene-backdrop';
  picture.setAttribute('aria-hidden','true');
  this.picture=picture;
  return true;
 }
 /** Puts the picture where the canvas is, in the same task as the canvas leaves, so no frame shows the empty stage. */
 showAt(canvas:HTMLCanvasElement){
  const picture=this.picture;
  if(!picture||picture.isConnected||!canvas.parentElement)return;
  canvas.before(picture);
 }
 /** Releases the picture once the tour has drawn again, or after `wait` ms in any case. */
 releaseAfter(wait:number){
  if(!this.picture||this.timer)return;
  this.timer=window.setTimeout(()=>this.release(),wait);
 }
 release(){
  window.clearTimeout(this.timer);this.timer=0;
  const picture=this.picture;
  if(!picture)return;
  this.picture=undefined;
  picture.remove();
  // Zero size drops the pixels now instead of at the next collection.
  picture.width=picture.height=0;
 }
}
