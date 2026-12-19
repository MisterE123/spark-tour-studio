import * as THREE from 'three';
import {glassVariables} from '../shared/appearance.mjs';
import {resolveBranding} from '../shared/branding.mjs';
import {HOME_PAD,HOME_WIDTH,HEADING_HEIGHT,DESCRIPTION_TOP,DESCRIPTION_LINE,DESCRIPTION_MAX_LINES,clampScroll,creditLine,describe,homeModel,maxScroll,pageOf,scrollThumb} from '../shared/xr-home.mjs';
import {scenePicture,sceneStereoPicture,sceneStereoPictureUrl} from '../shared/viewpoints.mjs';
import {fadeStereo,stereoCardMaterial,stereoCardTexture,stereoPictures} from './xr-stereo-card';
import type {Project} from './model';
import {releaseUI} from './spatial-ui';
import {tourThumbnailUrl} from './tour-navigation';
import {addSurface,button,loadThumbnail,rounded,text,type PanelSpace} from './wrist-panel';

/**
 * The VR home panel (specs/vr-home README section 5; plan T1 and T5). Sizes in metres at the distance it
 * is read from, so that lettering is set in milliradians: an em height of `mrad` thousandths of
 * the distance. The panel is one group of meshes, each control a mesh with `userData.action`; the group's
 * origin is the middle of the panel, so that a taller panel grows both ways from the eye line it was placed on.
 * The layout itself (the cards, the pages, the height) is `shared/xr-home.mjs`.
 */
export const HOME_PANEL={width:HOME_WIDTH,distance:1.6,drop:.225,padding:HOME_PAD,pixelsPerMetre:900};
/** What the legibility sample shows, in milliradians; for the Quest judgement of T1, only with ?diagnostics. */
export const HOME_SAMPLE_SIZES=[20,22,24,26];
const SAMPLE_SENTENCE='The lighthouse keeper left the lamp lit for the boats.';
/** The card under the pointer comes this far nearer, grows by this much, over this long. */
export const CARD_HOVER={lift:.03,grow:1.05,seconds:.12};
const EDGE='#aee1fb';

type HomeCard={x:number;y:number;w:number;h:number;imageHeight:number;hero:boolean;sceneId:string;index:number;number:number;name:string;here:boolean;tag:string};
export interface XRHomeActions{enter:()=>void;exit:()=>void;scene:(sceneId:string)=>void}
export interface XRHomeContext{diagnostics:boolean;base:string;/** the scene the visitor came from, once there is one */left?:string;/** whether the visitor has been in any scene */visited:boolean}

export class XRHome {
 readonly group=new THREE.Group();
 private key='';
 private scenesKey='';
 private actions:XRHomeActions={enter:()=>{},exit:()=>{},scene:()=>{}};
 private page=0;
 private hover?:THREE.Object3D;
 private tickedAt=0;
 private readonly edge:THREE.Mesh;
 private project:Project|null=null;
 /** What the panel says now, for the checks and for the record of the 2D title screen's parts (plan T5). */
 shown={brand:'',title:'',description:'',footer:'',studio:false,heading:null as null|{left:string;right:string},pager:'',descriptionLines:[] as string[],descriptionScrolls:false,descriptionScroll:0,descriptionVisible:0,descriptionSize:0,descriptionWidth:0};
 private desc:{lines:string[];scrolls:boolean;width:number}={lines:[],scrolls:false,width:0};
 private scroll=0;
 private scrollNow=0;
 private descText='';
 private descPaint?:()=>void;
 private thumb?:THREE.Mesh;
 private lastPainted=-1;
 private context:XRHomeContext={diagnostics:false,base:'',visited:false};
 /** Whether the panel has been shown since it was last hidden: the next sync after a hide is a new showing. */
 private shownSince=false;
 /** The scenes' stereo previews (issue #21): fetched for the cards on the page shown; a pair that failed in passing is asked for again when its page is shown again. */
 readonly stereoPictures=stereoPictures;
 constructor(){
  this.group.name='xr-home';this.group.renderOrder=1;this.group.visible=false;
  this.edge=new THREE.Mesh(new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial({map:edgeTexture(),transparent:true,depthTest:false,depthWrite:false,toneMapped:false}));
  this.edge.name='xr-home-card-edge';this.edge.renderOrder=120;this.edge.visible=false;
 }

 /** Em height in canvas pixels of lettering that is `mrad` milliradians at the reading distance. */
 static px(mrad:number){return mrad/1000*HOME_PANEL.distance*HOME_PANEL.pixelsPerMetre;}

 get model(){return this.build_model();}
 get pageNumber(){return this.page;}
 /** Whether a ray on this object is on the cards: a card or one of the pager's buttons. The stick pages instead of turning there. */
 static onCards(object?:THREE.Object3D){return !!(object&&(object.userData.card||object.userData.pager));}
 /** Move by whole pages, stopping at the ends. Returns whether the page changed. */
 turnPage(delta:number){
  const model=this.build_model(),next=Math.min(model.pageCount-1,Math.max(0,this.page+delta));
  if(next===this.page)return false;
  this.page=next;this.rebuild();return true;
 }

  /** The whole description at 20 mrad across the panel. When it is longer than the panel is allowed to grow it scrolls in a window of DESCRIPTION_MAX_LINES lines. Nothing is ever cut (issue #29). */
 private layoutDescription(text:string){
  if(text!==this.descText){this.descText=text;this.scroll=0;this.scrollNow=0;}
  const ppm=HOME_PANEL.pixelsPerMetre,size=XRHome.px(20),width=Math.round(HOME_PANEL.width*ppm)-2*Math.round(HOME_PANEL.padding*ppm);
  const ctx=document.createElement('canvas').getContext('2d')!;ctx.font=`500 ${size}px system-ui, sans-serif`;
  this.desc=describe(text,(value:string)=>ctx.measureText(value).width,width,width-Math.round(.2*ppm));
  this.scroll=clampScroll(this.scroll,this.desc.lines.length);this.scrollNow=clampScroll(this.scrollNow,this.desc.lines.length);
 }
 /** Scroll the description toward a place, in lines; the window follows smoothly. False when it does not scroll or is already there. */
 scrollTo(lines:number){
  const next=clampScroll(lines,this.desc.lines.length);
  if(!this.desc.scrolls||next===this.scroll)return false;
  const edge=(value:number)=>value<=0?0:value>=maxScroll(this.desc.lines.length)?2:1,crossed=edge(next)!==edge(this.scroll);
  this.scroll=next;if(crossed)this.rebuild();return true;
 }
 /** The thumbstick while the ray is on the description: `velocity` is lines a second, down positive. */
 scrollWith(velocity:number,dt:number){return this.scrollTo(this.scroll+velocity*dt);}
 /** Back and More: nearly a window at a time. */
 scrollBy(windows:number){return this.scrollTo(this.scroll+windows*(DESCRIPTION_MAX_LINES-1));}
 get scrollPosition(){return this.scrollNow;}
 get scrolls(){return this.desc.scrolls;}
 static onDescription(object?:THREE.Object3D){return !!(object&&(object.userData.description||object.userData.descriptionControl));}

 private build_model(){
  const scenes=this.project?.scenes??[];
  const lines=this.desc.scrolls?DESCRIPTION_MAX_LINES:this.desc.lines.length;
  return homeModel({descriptionLines:lines,scenes:scenes.map(scene=>({id:scene.id,name:scene.name})),page:this.page,startSceneId:this.project?.startScene,leftSceneId:this.context.left,visited:this.context.visited});
 }

 /** Build the panel for this tour, again only when what it shows changed. Returns whether it is built. */
 sync(project:Project|null,actions:XRHomeActions,context:XRHomeContext){
  this.actions=actions;this.context=context;this.project=project;
  if(!project){this.clear();this.key='';this.scenesKey='';return false;}
  const scenes=JSON.stringify([project.scenes.map(scene=>[scene.id,scene.name]),project.startScene,context.left,context.visited]);
  if(scenes!==this.scenesKey){this.scenesKey=scenes;this.page=pageOf(project.scenes.map(scene=>scene.id),context.left,project.startScene);}
  const brand=resolveBranding(project),glassShade=project.appearance?.glassShade,glassTint=project.appearance?.glassTint;
  const key=JSON.stringify([brand.name,brand.footer,brand.showStudioCredit,project.title,project.description,glassShade,glassTint,context.diagnostics,context.base,project.cover,project.scenes.map(scene=>scenePicture(scene)),project.scenes.map(scene=>sceneStereoPicture(scene)),scenes,this.page]);
  // A new showing: the panel was hidden (the visitor left the home, or a session began) since it was last shown.
  const again=this.shownSince&&!this.group.visible;if(again)this.shownSince=false;
  if(key===this.key&&this.group.children.length){if(again)this.retryStereo();return true;}
  this.key=key;this.rebuild();
  return true;
 }

 private rebuild(){
  const project=this.project;if(!project)return;
  this.clear();
  this.layoutDescription(project.description||'');
  const brand=resolveBranding(project),credit=creditLine(brand),model=this.build_model();
  this.shown={brand:brand.name,title:project.title||'',description:project.description||'',footer:credit.footer,studio:credit.studio,heading:model.headingText,pager:model.pagerText,descriptionLines:this.desc.lines,descriptionScrolls:this.desc.scrolls,descriptionScroll:this.scrollNow,descriptionVisible:this.desc.scrolls?DESCRIPTION_MAX_LINES:this.desc.lines.length,descriptionSize:XRHome.px(20),descriptionWidth:this.desc.width};
  this.build({brand:brand.name,title:project.title||'',description:project.description||'',glassShade:project.appearance?.glassShade,glassTint:project.appearance?.glassTint,diagnostics:this.context.diagnostics,credit,studioCredit:'made with 3DGS Perspectives Studio'});
 }

 private clear(){this.hover=undefined;this.edge.visible=false;this.edge.removeFromParent();for(const child of [...this.group.children])releaseUI(child);}

 private cardPreview(sceneId:string,index:number){
  const project=this.project!,scene=project.scenes.find(item=>item.id===sceneId);
  const own=scenePicture(scene);
  // a starting scene without a preview of its own shows the tour's cover
  const reference=own||(sceneId===project.startScene?project.cover||'':'');
  return tourThumbnailUrl(reference,this.context.base);
 }

 private build(content:{brand:string;title:string;description:string;glassShade?:number;glassTint?:string;diagnostics:boolean;credit:{footer:string;studio:boolean};studioCredit:string}){
  const ppm=HOME_PANEL.pixelsPerMetre,px=(metres:number)=>Math.round(metres*ppm);
  const model=this.build_model(),P=XRHome.px;
  const W=px(HOME_PANEL.width),H=px(model.height),pad=px(HOME_PANEL.padding);
  const space:PanelSpace={width:W,height:H,pixelsPerUnit:ppm,radius:px(.012)};
  const enter={w:px(.38),h:px(.11)},exit={w:px(.26),h:px(.10)},pagerButton={w:px(.11),h:px(.10)};
  const copyWidth=W-pad*2-enter.w-px(.04);
  const footerY=px(model.footerTop);
  const pagerRight=pad+(model.pager?pagerButton.w*2+px(.16):0);
  addSurface(this.group,{x:0,y:0,w:W,h:H},ctx=>{
   rounded(ctx,W,H,34,'rgba(0,0,0,.66)');
   rounded(ctx,W,H,34,glassVariables(content)['--glass-strong']);
   const sheen=ctx.createLinearGradient(0,0,W,H);
   sheen.addColorStop(0,'rgba(255,255,255,.09)');sheen.addColorStop(1,'rgba(255,255,255,.012)');
   rounded(ctx,W,H,34,sheen,'rgba(255,255,255,.36)');
   let y=pad;
   if(content.brand){text(ctx,content.brand.toUpperCase(),pad,y+P(20)/2,copyWidth,P(20),'#ccced1',650);y+=P(20)*1.5;}
   text(ctx,content.title,pad,y+P(44)/2+px(.004),copyWidth,P(44),'#f5f5f5',700);y+=P(44)*1.3;
   if(model.headingText){
    const rowY=px(model.headerBottom)+px(HEADING_HEIGHT)/2;
    text(ctx,model.headingText.left,pad,rowY,W/2,P(22),'#f5f5f5',650);
    text(ctx,model.headingText.right,W-pad,rowY,W/3,P(22),'#ccced1',500,'right');
   }
   if(model.pager)text(ctx,model.pagerText,pad+pagerButton.w+px(.08),footerY+pagerButton.h/2,px(.14),P(22),'#f5f5f5',650,'center');
   const lines=[content.credit.footer,content.credit.studio?content.studioCredit:''].filter(Boolean);
   const size=P(20),creditWidth=W-pad-exit.w-px(.04)-pagerRight;
   lines.forEach((line,index)=>text(ctx,line,pagerRight,footerY+pagerButton.h/2+(index-(lines.length-1)/2)*size*1.25,creditWidth,size,'#a1a3a7',500));
  },undefined,true,space);
  button(this.group,{x:W-pad-enter.w,y:pad,w:enter.w,h:enter.h},{label:'Enter tour',action:()=>this.actions.enter(),active:true},'horizontal',{...space,labelSize:P(26)});
  this.addDescription(space,px,enter.h);
  for(const card of model.cards as HomeCard[])this.addCard(card,space,px);
  if(model.pager){
   const pagerSpace={...space,labelSize:P(26)};
   button(this.group,{x:pad,y:footerY,w:pagerButton.w,h:pagerButton.h},{label:'\u2039',accessibleLabel:'Previous page',action:model.canPrevious?()=>{this.turnPage(-1);}:undefined},'icon',pagerSpace);
   button(this.group,{x:pad+pagerButton.w+px(.16),y:footerY,w:pagerButton.w,h:pagerButton.h},{label:'\u203a',accessibleLabel:'Next page',action:model.canNext?()=>{this.turnPage(1);}:undefined},'icon',pagerSpace);
   for(const child of this.group.children)if(child.userData.label==='Previous page'||child.userData.label==='Next page')child.userData.pager=true;
  }
  button(this.group,{x:W-pad-exit.w,y:footerY,w:exit.w,h:exit.h},{label:'Exit VR',action:()=>this.actions.exit()},'horizontal',{...space,labelSize:P(24)});
  if(content.diagnostics)this.legibilitySample(model.height);
 }

 /** The description: one mesh for the window (its picture is repainted as it scrolls), and when it scrolls a track and thumb and the Back and More buttons. The stick scrolls it while the ray is on it. */
 private addDescription(space:PanelSpace,px:(metres:number)=>number,enterH:number){
  const lines=this.desc.lines;this.descPaint=undefined;this.thumb=undefined;if(!lines.length)return;
  const P=XRHome.px,size=P(20),lineH=px(DESCRIPTION_LINE),top=px(DESCRIPTION_TOP),pad=px(HOME_PAD),width=this.desc.width,rows=this.desc.scrolls?DESCRIPTION_MAX_LINES:lines.length;
  const surface=addSurface(this.group,{x:pad,y:top,w:width,h:lineH*rows},()=>{},undefined,false,space);
  surface.mesh.name='xr-home-description';surface.mesh.userData.description=true;surface.mesh.position.z=.02;
  this.descPaint=()=>{
   const ctx=surface.ctx,from=this.scrollNow;
   ctx.clearRect(0,0,width,lineH*rows);
   const first=Math.max(0,Math.floor(from)),last=Math.min(lines.length-1,Math.ceil(from+rows));
   for(let index=first;index<=last;index++)text(ctx,lines[index],0,lineH*(index-from+.5),width,size,'#ccced1',500);
   surface.map.needsUpdate=true;this.lastPainted=from;
  };
  this.descPaint();void enterH;
  if(!this.desc.scrolls)return;
  // the scroll bar: a track the height of the window, and a thumb that follows the position
  const ppm=space.pixelsPerUnit,barW=px(.012),barX=pad+width+px(.014),viewH=lineH*rows;
  const bar=(name:string,colour:string,opacity:number)=>{const mesh=new THREE.Mesh(new THREE.PlaneGeometry(barW/ppm,1),new THREE.MeshBasicMaterial({color:colour,transparent:true,opacity,depthTest:false,depthWrite:false,toneMapped:false}));mesh.name=name;mesh.renderOrder=105;mesh.userData.description=true;mesh.position.x=(barX+barW/2-space.width/2)/ppm;this.group.add(mesh);return mesh;};
  const track=bar('xr-home-scroll-track','#ffffff',.18);track.scale.y=viewH/ppm;track.position.set(track.position.x,(space.height/2-top-viewH/2)/ppm,.03);
  this.thumb=bar('xr-home-scroll-thumb','#aee1fb',.9);this.thumb.userData.trackTop=(space.height/2-top)/ppm;this.thumb.userData.trackHeight=viewH/ppm;this.thumb.position.z=.035;
  this.placeThumb();
  const colW=px(.17),colX=space.width-pad-colW,h=px(.10),block=lineH*DESCRIPTION_MAX_LINES,controlSpace={...space,labelSize:P(24)};
  const end=maxScroll(lines.length);
  button(this.group,{x:colX,y:top,w:colW,h},{label:'Back',accessibleLabel:'Back',action:this.scroll>0?()=>{this.scrollBy(-1);}:undefined},'horizontal',controlSpace);
  button(this.group,{x:colX,y:top+block-h,w:colW,h},{label:'More',accessibleLabel:'More',action:this.scroll<end?()=>{this.scrollBy(1);}:undefined},'horizontal',controlSpace);
  for(const child of this.group.children)if(child.userData.label==='Back'||child.userData.label==='More')child.userData.descriptionControl=true;
 }
 private placeThumb(){
  const thumb=this.thumb;if(!thumb)return;
  const {start,size}=scrollThumb(this.scrollNow,this.desc.lines.length),top=thumb.userData.trackTop as number,height=thumb.userData.trackHeight as number;
  thumb.scale.y=size*height;thumb.position.y=top-start*height-size*height/2;
 }
 /** Follow the target smoothly; repaint the window and move the thumb only while it moves. */
 private tickDescription(dt:number){
  if(!this.desc.scrolls||!this.descPaint)return;
  const gap=this.scroll-this.scrollNow;
  if(Math.abs(gap)>.002)this.scrollNow+=gap*(1-Math.exp(-dt/.07));else this.scrollNow=this.scroll;
  this.shown.descriptionScroll=this.scrollNow;
  if(Math.abs(this.scrollNow-this.lastPainted)>.004){this.descPaint();this.placeThumb();}
 }

 /** One card: the preview (or a numbered placeholder), a tag, the name; a single mesh so that a page is six draw calls. */
 private addCard(card:HomeCard,space:PanelSpace,px:(metres:number)=>number){
  const P=XRHome.px,w=px(card.w),h=px(card.h),imageH=px(card.imageHeight),url=this.cardPreview(card.sceneId,card.index);
  const overlay=(ctx:CanvasRenderingContext2D)=>{
   if(!card.tag)return;
   const size=P(20),label=(card.here?'\u2713 ':'')+card.tag;
   ctx.font=`650 ${size}px system-ui, sans-serif`;
   const chipW=Math.ceil(ctx.measureText(label).width)+px(.024),chipH=Math.round(size*1.7),x=px(.012),y=px(.012);
   ctx.save();ctx.translate(x,y);rounded(ctx,chipW,chipH,chipH/2,card.here?EDGE:'rgba(126,196,234,.92)');ctx.restore();
   text(ctx,label,x+chipW/2,y+chipH/2,chipW,size,'#06141d',700,'center');
  };
  const paint=(ctx:CanvasRenderingContext2D)=>{
   rounded(ctx,w,h,px(.012),'rgba(10,16,22,.92)');
   const gradient=ctx.createLinearGradient(0,0,w,imageH);gradient.addColorStop(0,'#2b3d50');gradient.addColorStop(1,'#151e29');
   ctx.save();ctx.beginPath();ctx.roundRect(0,0,w,imageH,px(.012));ctx.clip();ctx.fillStyle=gradient;ctx.fillRect(0,0,w,imageH);ctx.restore();
   if(!url)text(ctx,String(card.number),w/2,imageH/2,w,imageH*.55,'rgba(255,255,255,.14)',700,'center');
   text(ctx,card.name,px(.014),imageH+(h-imageH)/2,w-px(.028),P(24),'#f5f5f5',650);
   overlay(ctx);
   ctx.beginPath();ctx.roundRect(1,1,w-2,h-2,px(.012));ctx.lineWidth=card.here?5:2;ctx.strokeStyle=card.here?EDGE:'rgba(255,255,255,.22)';ctx.stroke();
  };
  const surface=addSurface(this.group,{x:px(card.x),y:px(card.y),w,h},paint,{label:card.name,action:()=>this.actions.scene(card.sceneId)},false,space);
  surface.mesh.position.z=0;surface.mesh.userData.card=true;surface.mesh.userData.sceneId=card.sceneId;surface.mesh.userData.baseZ=0;
  if(url)loadThumbnail(url,{x:0,y:0,w,h:imageH},surface.ctx,surface.map,()=>overlay(surface.ctx));
  // The stereo preview (README section 6): the flat card at once, the pair when it has arrived, each eye its half.
  const scene=this.project?.scenes.find(item=>item.id===card.sceneId),stereo=sceneStereoPictureUrl(scene,this.context.base);
  if(!stereo)return;
  const mesh=surface.mesh,load=()=>{
   mesh.userData.stereoPending=true;
   void this.stereoPictures.get(stereo).then(image=>{
    mesh.userData.stereoPending=false;
    if(!image||!mesh.parent||mesh.userData.stereo)return;
    const pair=stereoCardTexture(image,{w,h,imageH,radius:8},paint,overlay),flat=mesh.material as THREE.MeshBasicMaterial;
    (mesh as THREE.Mesh).material=stereoCardMaterial(surface.map,pair.map,pair.width);mesh.userData.stereo=stereo;
    flat.map=null;flat.dispose();
   });
  };
  mesh.userData.loadStereo=load;load();
 }
 /** The page is shown again: a card still flat asks for its pair again (StereoPictures answers a missing file from memory and fetches only what failed in passing). */
 private retryStereo(){for(const child of this.group.children)if(child.userData.loadStereo&&!child.userData.stereo&&!child.userData.stereoPending)(child.userData.loadStereo as ()=>void)();}
 /** The same sentence at four sizes under the panel, each labelled with its size, for judging legibility in the headset. */
 private legibilitySample(panelHeight:number){
  const ppm=HOME_PANEL.pixelsPerMetre,w=Math.round(1.0*ppm),step=Math.round(.062*ppm),h=step*HOME_SAMPLE_SIZES.length+Math.round(.03*ppm);
  const space:PanelSpace={width:w,height:h,pixelsPerUnit:ppm};
  const mesh=addSurface(this.group,{x:0,y:0,w,h},ctx=>{
   rounded(ctx,w,h,24,'rgba(0,0,0,.66)','rgba(255,255,255,.3)');
   HOME_SAMPLE_SIZES.forEach((mrad,index)=>{
    const y=Math.round(.015*ppm)+step*index+step/2;
    text(ctx,mrad+' mrad',Math.round(.03*ppm),y,Math.round(.2*ppm),XRHome.px(20),'#aee1fb',650);
    text(ctx,SAMPLE_SENTENCE,Math.round(.2*ppm),y,w-Math.round(.23*ppm),XRHome.px(mrad),'#f5f5f5',500);
   });
  },undefined,false,space).mesh;
  mesh.name='xr-home-legibility-sample';
  mesh.position.set(0,-(panelHeight/2+.03+h/ppm/2),.02);
 }

 /** The controller's target is tinted as in the wrist menu; the card under it comes forward with an edge. */
 highlight(object?:THREE.Object3D){
  this.hover=object?.userData.card?object:undefined;
  for(const child of this.group.children)if(child instanceof THREE.Mesh&&child.userData.action&&!child.userData.card)(child.material as THREE.MeshBasicMaterial).color.set(child===object?'#bfdaed':'#ffffff');
  this.edge.removeFromParent();
  if(this.hover){const mesh=this.hover as THREE.Mesh,geometry=mesh.geometry as THREE.PlaneGeometry;this.edge.scale.set(geometry.parameters.width+.006,geometry.parameters.height+.006,1);this.edge.position.set(0,0,.002);mesh.add(this.edge);this.edge.visible=true;}else this.edge.visible=false;
 }

 /** Animate the cards toward their hover state; call once a frame with the clock in milliseconds. */
 tick(now:number){
  if(this.group.visible)this.shownSince=true;
  const dt=this.tickedAt?Math.min(.1,Math.max(0,(now-this.tickedAt)/1000)):0;this.tickedAt=now;
  const step=dt/CARD_HOVER.seconds;
  this.tickDescription(dt);
  for(const child of this.group.children){
   if(!child.userData.card)continue;
   const on=child===this.hover,z=on?CARD_HOVER.lift:child.userData.baseZ,scale=on?CARD_HOVER.grow:1;
   const move=(value:number,target:number,rate:number)=>Math.abs(target-value)<=rate?target:value+Math.sign(target-value)*rate;
   child.position.z=move(child.position.z,z,CARD_HOVER.lift*step);
   child.scale.setScalar(move(child.scale.x,scale,(CARD_HOVER.grow-1)*step));
   fadeStereo(child,now);
  }
 }

 dispose(){this.clear();(this.edge.material as THREE.MeshBasicMaterial).map?.dispose();this.edge.geometry.dispose();(this.edge.material as THREE.Material).dispose();}
}

function edgeTexture(){
 const size=256,canvas=document.createElement('canvas');canvas.width=canvas.height=size;
 const ctx=canvas.getContext('2d')!;
 ctx.beginPath();ctx.roundRect(5,5,size-10,size-10,18);ctx.lineWidth=8;ctx.strokeStyle=EDGE;ctx.stroke();
 const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;return map;
}
