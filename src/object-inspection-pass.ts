import * as THREE from 'three';
import {assetUrl,objectSogReference} from '../shared/project.mjs';
import type {Page} from './model';
import {ObjectInspection,type ObjectInspectionStatus} from './object-inspector';
import type {SplatAssetGroup,SplatBackend} from './rendering/backend';

/** Owns the object's splat order. The tour's resident collection, camera and GPU
 * context survive the entire inspection, including a failed or cancelled load. */
export class ObjectInspectionPass {
 readonly controls=new ObjectInspection();
 readonly scene=new THREE.Scene();
 private readonly camera=new THREE.PerspectiveCamera(42,1,.025,50);
 private readonly listeners=new Set<()=>void>();
 private pass?:SplatBackend;
 private asset?:SplatAssetGroup;
 private page?:Page;
 private base='';
 private phase:ObjectInspectionStatus='loading';
 private dirty=true;
 private readyToFrame=false;
 private anchored=false;
 private revision=-1;
 error='';

 constructor(private readonly main:SplatBackend,private readonly refreshReader:()=>void){
  this.scene.background=new THREE.Color('#151b20');
 }
 get active(){return this.page!==undefined;}
 readonly getStatus=()=>this.phase;
 readonly subscribe=(fn:()=>void)=>{this.listeners.add(fn);return()=>{this.listeners.delete(fn);};};
 private notify(){for(const listener of this.listeners)listener();this.refreshReader();}
 readonly invalidate=()=>{this.dirty=true;};

 open(page:Page,base:string){
  if(this.page?.id===page.id&&this.page.objectSog===page.objectSog&&this.base===base)return;
  this.close();
  this.page=page;this.base=base;
  this.controls.reset();this.revision=-1;this.anchored=false;
  this.load();
 }
 retry(){if(this.active&&this.phase==='error')this.load();}
 private load(){
  this.asset?.dispose();this.asset=undefined;
  this.phase='loading';this.error='';this.readyToFrame=false;this.dirty=true;
  try{
   const reference=objectSogReference(this.page?.objectSog);
   if(!reference)throw Error('Choose a single .sog file for this object in Studio.');
   this.pass??=this.main.createInspectionPass(this.invalidate);
   this.scene.add(this.pass.node);
   const asset=this.asset=this.pass.createAsset(assetUrl(reference,this.base),{surfacePicking:false,requireArchive:true});
   this.scene.add(asset);
   void asset.initialized.then(meta=>{
    if(this.asset!==asset)return;
    if(meta.lod||!this.controls.setBounds(meta.bounds))throw Error('The object needs a single SOG with finite bounds.');
    this.readyToFrame=true;this.dirty=true;
   }).catch(error=>{if(this.asset===asset)this.fail(error);});
  }catch(error){this.fail(error);return;}
  this.notify();
 }
 private fail(error:unknown){
  this.error=error instanceof Error?error.message:String(error);this.phase='error';this.dirty=true;this.notify();
 }
 /** Desktop can leave a settled view on the canvas until the orbit, size, or
  * worker order changes. In XR both eyes must draw from every tracked pose. */
 render(time:number,width:number,height:number,xr?:{camera:THREE.PerspectiveCamera;head:THREE.Vector3;rotation:THREE.Quaternion;unit:number}){
  const asset=this.asset,pass=this.pass;
  const changed=this.controls.revision!==this.revision;
  if(!xr&&!this.dirty&&!changed&&(this.phase!=='loading'||!this.readyToFrame))return;
  this.dirty=false;
  if(xr&&!this.anchored){this.controls.placeXR(xr.head,xr.rotation,xr.unit);this.anchored=true;}
  if(asset&&this.readyToFrame){
   if(xr)this.controls.applyXR(asset);
   else this.controls.applyDesktop(this.camera,asset,width,height);
   if(changed)pass?.invalidateOrder();
  }
  this.revision=this.controls.revision;
  this.scene.updateMatrixWorld(true);
  const camera=xr?.camera??this.camera;
  pass?.update(camera,time);
  const renderer=this.main.renderer;
  renderer.autoClear=true;
  renderer.render(this.scene,camera);
  pass?.markRendered();
  if(this.phase==='loading'&&asset&&this.readyToFrame&&pass?.hasPresented(asset)){
   this.phase='ready';this.notify();
  }
 }
 close(){
  this.page=undefined;this.readyToFrame=false;
  this.asset?.dispose();this.asset=undefined;
  this.pass?.dispose();this.pass=undefined;
 }
}
