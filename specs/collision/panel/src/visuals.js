// Source of specs/collision/panel/visuals.html: an illustration of the collision
// area visuals as they are today ("Current", reproduced from
// src/collision-selection.ts and the Radix tint) and as proposed in README.md.
// Built into one offline file by build.mjs. This is a mockup, not Studio code.
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {TransformControls} from 'three/addons/controls/TransformControls.js';
import {LineSegments2} from 'three/addons/lines/LineSegments2.js';
import {LineSegmentsGeometry} from 'three/addons/lines/LineSegmentsGeometry.js';
import {LineMaterial} from 'three/addons/lines/LineMaterial.js';

// ---- the same shape data the Studio stores --------------------------------
// `turn` is a turn about the vertical, or three angles (YXZ order, as the Studio stores them) for a box tilted in any direction
const box=(id,operation,position,size,turn=0)=>({id,type:'box',operation,position,rotation:Array.isArray(turn)?turn:[0,turn,0],size});
const ball=(id,operation,position,radius)=>({id,type:'ball',operation,position,rotation:[0,0,0],size:[radius,radius,radius]});
const PRESETS={
 small:{label:'Room · 5 m',start:[0,1],volumes:[box('a1','add',[0,1.5,0],[5,3,5]),ball('r1','remove',[1.2,.8,-1],1),ball('a2','add',[2.6,1.2,1.8],1.6)],
  views:{outside:[[7,5,9],[0,1,0]],inside:[[-1.6,1.7,1.9],[1.4,.9,-1.2]],above:[[.6,17,.9],[.6,0,.6]]}},
 medium:{label:'Graveyard · 37 m',start:[0,4],volumes:[box('a1','add',[0,3.5,-2],[37,8,25],.5),box('r1','remove',[7,3,-9],[8,7,11],0),ball('a2','add',[-16,2,10],7),box('r2','remove',[-9,1.2,6],[4,3.2,5],[.42,.3,.24])],
  views:{outside:[[38,26,42],[0,1,-2]],inside:[[-3,1.7,6],[8,2,-8]],above:[[-2,62,.5],[-2,0,0]]}},
 large:{label:'Aerial · 188 m',start:[0,4],volumes:[ball('a1','add',[0,0,0],93),box('r1','remove',[40,10,35],[24,30,24],.2),box('a2','add',[-70,9,-70],[60,24,40],[.14,.7,-.1]),ball('r2','remove',[-30,0,-60],14)],
  views:{outside:[[190,150,210],[0,0,0]],inside:[[-3,1.7,6],[40,6,35]],above:[[-12,300,-11],[-12,0,-12]]}}
};
const GROUND=0;                 // ground level: the feet of the walking start
const ADD=0x6eedc5,REMOVE=0xf59c94,CASING=0x06140f,START=0xd9b67a;
const colourOf=volume=>volume.operation==='add'?ADD:REMOVE;

const quaternionOf=volume=>new THREE.Quaternion().setFromEuler(new THREE.Euler(...volume.rotation,'YXZ'));
const volumeMatrix=volume=>new THREE.Matrix4().compose(new THREE.Vector3(...volume.position),quaternionOf(volume),new THREE.Vector3(...(volume.type==='ball'?[volume.size[0],volume.size[0],volume.size[0]]:volume.size)));
/** rule 'order': later shapes override earlier ones (today). rule 'union': inside an area shape and in no left-out shape (proposed). */
function compileSelection(volumes,rule){
 const compiled=volumes.map(volume=>({m:volumeMatrix(volume).invert().elements,ball:volume.type==='ball',add:volume.operation==='add'}));
 return (x,y,z)=>{let selected=false,any=false,cut=false;
  for(const {m,ball,add} of compiled){const a=m[0]*x+m[4]*y+m[8]*z+m[12],b=m[1]*x+m[5]*y+m[9]*z+m[13],c=m[2]*x+m[6]*y+m[10]*z+m[14];
   if(ball?a*a+b*b+c*c<=1:Math.max(Math.abs(a),Math.abs(b),Math.abs(c))<=.5){selected=add;if(add)any=true;else cut=true;}}
  return rule==='order'?selected:any&&!cut;};
}
function resizeBoxWall(volume,axis,sign,point){
 const q=quaternionOf(volume),local=point.clone().sub(new THREE.Vector3(...volume.position)).applyQuaternion(q.clone().invert()),opposite=-sign*volume.size[axis]/2,size=[...volume.size];
 size[axis]=Math.max(.2,sign*(local.getComponent(axis)-opposite));
 const moving=opposite+sign*size[axis],shift=new THREE.Vector3();shift.setComponent(axis,(moving+opposite)/2);
 volume.size=size;volume.position=shift.applyQuaternion(q).add(new THREE.Vector3(...volume.position)).toArray();
}

// ---- state -----------------------------------------------------------------
const hash=new URLSearchParams(location.hash.slice(1));
const state={tool:hash.get('tool')||'translate',mode:hash.get('mode')||'proposed',area:hash.get('area')||'medium',view:hash.get('view')||'outside',outsideLook:hash.get('look')||'dim',selected:hash.get('sel')??'a1',hover:null,hoverHandle:null,volumes:[]};
state.volumes=hash.get('shapes')==='0'?[]:structuredClone(PRESETS[state.area].volumes);
if(hash.get('bare'))document.body.classList.add('bare');   // the scene alone, for the panel mockup's backdrop
const selectedVolume=()=>state.volumes.find(volume=>volume.id===state.selected);

// ---- renderer, camera, stand-in scene ---------------------------------------
const canvas=document.getElementById('view'),renderer=new THREE.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true});
renderer.setPixelRatio(Math.min(2,devicePixelRatio));renderer.setClearColor(0x0b151d);
const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(65,1,.05,20000);
const orbit=new OrbitControls(camera,canvas);orbit.enableDamping=false;orbit.zoomSpeed=1.4;
const MAX=16,tint={uInv:{value:Array.from({length:MAX},()=>new THREE.Matrix4())},uFlags:{value:Array.from({length:MAX},()=>new THREE.Vector2())},uCount:{value:0},uTint:{value:0},uRule:{value:0}};
const standInMaterial=(ground,colour=0xffffff)=>new THREE.ShaderMaterial({uniforms:{...tint,uGround:{value:ground?1:0},uColour:{value:new THREE.Color(colour)}},
 vertexShader:`varying vec3 vWorld;varying vec3 vNormal;void main(){vec4 world=modelMatrix*vec4(position,1.0);vWorld=world.xyz;vNormal=normalize(mat3(modelMatrix)*normal);gl_Position=projectionMatrix*viewMatrix*world;}`,
 fragmentShader:`
 uniform mat4 uInv[${MAX}];uniform vec2 uFlags[${MAX}];uniform int uCount;uniform int uTint;uniform int uRule;uniform float uGround;uniform vec3 uColour;varying vec3 vWorld;varying vec3 vNormal;
 float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
 bool inArea(vec3 p){bool selected=false;bool any=false;bool cut=false;
  for(int i=0;i<${MAX};i++){if(i>=uCount)break;vec3 q=(uInv[i]*vec4(p,1.0)).xyz;
   bool inside=uFlags[i].x>0.5?dot(q,q)<=1.0:max(max(abs(q.x),abs(q.y)),abs(q.z))<=0.5;
   if(inside){selected=uFlags[i].y>0.5;if(selected)any=true;else cut=true;}}
  return uRule==0?selected:(any&&!cut);}
 void main(){
  vec3 rgb=uColour*(0.62+0.38*max(dot(vNormal,normalize(vec3(0.4,0.8,0.45))),0.0));
  if(uGround>0.5){float x=vWorld.x,z=vWorld.z;float n=hash(floor(vWorld.xz*2.0))*0.07;
   bool path=abs(x)<1.6||abs(z+3.0)<1.6;bool paved=abs(x)<9.0&&abs(z)<9.0&&mod(floor(x/3.0)+floor(z/3.0),2.0)<0.5;
   rgb=path?vec3(0.86,0.84,0.78)+n:paved?vec3(0.72,0.70,0.66)+n:vec3(0.16,0.30,0.13)+n;}
  if(uCount>0&&uTint>0){bool inside=inArea(vWorld);
   if(uTint==1&&inside)rgb=mix(rgb,vec3(0.20,0.92,0.72),0.65);            // today: selected splats go green
   if(uTint==3&&inside)rgb=mix(rgb,vec3(0.20,0.92,0.72),0.25);            // alternative: a lighter green
   if(uTint==2&&!inside){float l=dot(rgb,vec3(0.2126,0.7152,0.0722));rgb=mix(vec3(l),rgb,0.2)*0.5+vec3(0.015,0.03,0.05);}   // proposed: the rest recedes
  }
  gl_FragColor=vec4(rgb,1.0);   // colours are display values, as the fixture scene's are
 }`});
{
 const ground=new THREE.Mesh(new THREE.PlaneGeometry(200,200).rotateX(-Math.PI/2),standInMaterial(true));scene.add(ground);
 const block=(x,z,w,h,d,colour)=>{const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),standInMaterial(false,colour));mesh.position.set(x,h/2,z);scene.add(mesh);};
 block(7,-9,6,5,9,0xccbd9e);block(-8,6,3,2.4,3,0x403833);
 for(let i=0;i<14;i++)block(-10+(i%7)*2.2,-2+Math.floor(i/7)*3,.7,1.1,.2,0x9e9e99);
 for(const [x,z] of [[40,35],[-55,20],[-30,-60],[70,-40],[15,75]])block(x,z,10,7,10,0x8c8073);
}
const overlay=new THREE.Group();scene.add(overlay);
const gizmoProxy=new THREE.Object3D();scene.add(gizmoProxy);
const gizmo=new TransformControls(camera,canvas);scene.add(gizmo.getHelper());
gizmo.addEventListener('dragging-changed',event=>{orbit.enabled=!event.value;});
gizmo.addEventListener('objectChange',()=>{const volume=selectedVolume();if(!volume)return;if(gizmo.mode==='rotate'){const euler=new THREE.Euler().setFromQuaternion(gizmoProxy.quaternion,'YXZ');volume.rotation=[euler.x,euler.y,euler.z];}else volume.position=gizmoProxy.position.toArray();rebuild(false,false);});

// ---- helpers ---------------------------------------------------------------
const resolution=new THREE.Vector2(1,1);
const lineMaterials=new Set();
function fatMaterial({colour,width,opacity=1,dashed=false,dash=1,fade=false,order=0}){
 const material=new LineMaterial({color:colour,linewidth:width,transparent:true,opacity,depthTest:false,depthWrite:false,dashed,dashSize:dash,gapSize:dash,resolution});
 if(fade){
  // nearer parts of a shape's frame are stronger than farther parts
  material.uniforms.fadeNear={value:0};material.uniforms.fadeFar={value:1};material.uniforms.fadeMin={value:.3};
  material.vertexShader=material.vertexShader.replace('void main() {','uniform float fadeNear;uniform float fadeFar;varying float vFade;\nvoid main() {')
   .replace('vec4 end = modelViewMatrix * vec4( instanceEnd, 1.0 );','vec4 end = modelViewMatrix * vec4( instanceEnd, 1.0 );\n vFade = clamp( ( - ( ( position.y < 0.5 ) ? start.z : end.z ) - fadeNear ) / max( fadeFar - fadeNear, 0.001 ), 0.0, 1.0 );');
  material.fragmentShader=material.fragmentShader.replace('void main() {','uniform float fadeMin;varying float vFade;\nvoid main() {').replace('gl_FragColor = vec4( diffuseColor.rgb, alpha );','gl_FragColor = vec4( diffuseColor.rgb, alpha * mix( 1.0, fadeMin, vFade ) );');
 }
 material.userData.order=order;lineMaterials.add(material);return material;
}
function fatLines(points,material,order){
 if(!points.length)return null;
 const geometry=new LineSegmentsGeometry();geometry.setPositions(points);
 const line=new LineSegments2(geometry,material);if(material.dashed)line.computeLineDistances();line.renderOrder=order;line.frustumCulled=false;return line;
}
function discTexture(){
 const size=64,c=document.createElement('canvas');c.width=c.height=size;const g=c.getContext('2d');
 g.beginPath();g.arc(32,32,26,0,Math.PI*2);g.fillStyle='#ffffff';g.fill();g.lineWidth=6;g.strokeStyle='#0b1614';g.stroke();
 g.strokeStyle=g.fillStyle='#0b1614';g.lineWidth=5;g.lineCap='round';
 g.beginPath();g.arc(32,32,7,0,Math.PI*2);g.fill();
 const texture=new THREE.CanvasTexture(c);texture.colorSpace=THREE.SRGBColorSpace;return texture;
}
const disc=discTexture();
const corners=volume=>{const m=volumeMatrix(volume);return Array.from({length:8},(_,i)=>new THREE.Vector3(i&1?.5:-.5,i&2?.5:-.5,i&4?.5:-.5).applyMatrix4(m));};
const BOX_EDGES=[];for(let a=0;a<8;a++)for(const bit of [1,2,4])if(!(a&bit))BOX_EDGES.push([a,a|bit]);
const faceCorners=(axis,sign)=>{const bit=1<<axis,others=[0,1,2].filter(v=>v!==axis).map(v=>1<<v),base=sign>0?bit:0;return [base,base|others[0],base|others[0]|others[1],base|others[1]];};
const cross=(a,b,level)=>a.clone().lerp(b,(level-a.y)/(b.y-a.y));
/** The height a box's outline is drawn at: ground level, kept just inside the box. */
const levelOf=volume=>{const ys=corners(volume).map(p=>p.y),low=Math.min(...ys),high=Math.max(...ys),inset=Math.min(.01,(high-low)/4);return THREE.MathUtils.clamp(GROUND,low+inset,high-inset);};

/** Where a shape meets ground level: a closed polygon, or its own base when it does not reach the ground. */
function floorOutline(volume){
 const centre=new THREE.Vector3(...volume.position);
 if(volume.type==='ball'){
  const r=volume.size[0],d=GROUND-centre.y,grounded=Math.abs(d)<r,radius=grounded?Math.sqrt(r*r-d*d):r,y=grounded?GROUND:centre.y,count=Math.max(48,Math.min(192,Math.round(radius*6)));
  return {grounded,y,points:Array.from({length:count},(_,i)=>new THREE.Vector3(centre.x+Math.cos(i/count*Math.PI*2)*radius,y,centre.z+Math.sin(i/count*Math.PI*2)*radius)),centre:new THREE.Vector3(centre.x,y,centre.z)};
 }
 const c=corners(volume),hits=[],low=Math.min(...c.map(p=>p.y)),high=Math.max(...c.map(p=>p.y)),level=levelOf(volume);
 for(const [a,b] of BOX_EDGES)if((c[a].y-level)*(c[b].y-level)<0)hits.push(cross(c[a],c[b],level));
 let points=hits,grounded=hits.length>=3&&low<=GROUND+1e-6&&high>=GROUND-1e-6;
 if(!grounded){let best=[1,-1],low=Infinity;const q=quaternionOf(volume);for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){const n=new THREE.Vector3().setComponent(axis,sign).applyQuaternion(q);if(n.y<low){low=n.y;best=[axis,sign];}}points=faceCorners(...best).map(i=>c[i].clone());}
 const middle=points.reduce((sum,p)=>sum.add(p),new THREE.Vector3()).divideScalar(points.length);
 if(grounded)points.sort((p,q)=>Math.atan2(p.z-middle.z,p.x-middle.x)-Math.atan2(q.z-middle.z,q.x-middle.x));
 return {grounded,y:middle.y,points,centre:middle};
}
/** Splits an outline into the parts that are the edge of the area and the parts that change nothing. */
function classify(outline,inArea,scale){
 const edge=[],inner=[],edgePairs=[],step=Math.max(scale/90,.04),e=Math.max(.02,scale*.002);
 for(let i=0;i<outline.points.length;i++){
  const a=outline.points[i],b=outline.points[(i+1)%outline.points.length],length=a.distanceTo(b),pieces=Math.max(1,Math.ceil(length/step));
  const out=new THREE.Vector3(b.z-a.z,0,a.x-b.x).normalize();if(out.dot(a.clone().sub(outline.centre))<0)out.negate();
  for(let k=0;k<pieces;k++){
   const p=a.clone().lerp(b,k/pieces),q=a.clone().lerp(b,(k+1)/pieces),m=p.clone().lerp(q,.5),y=m.y+.01;
   const real=inArea(m.x+out.x*e,y,m.z+out.z*e)!==inArea(m.x-out.x*e,y,m.z-out.z*e);
   (real?edge:inner).push(p.x,p.y,p.z,q.x,q.y,q.z);if(real)edgePairs.push([p,q]);
  }
 }
 return {edge,inner,edgePairs};
}
function curtain(pairs,colour,height,strength){
 if(!pairs.length)return null;
 const position=[],rgba=[],c=new THREE.Color(colour);
 // two bands, so the curtain is strongest at the ground and nearly gone at knee height
 const band=(p,q,y0,y1,a0,a1)=>{position.push(p.x,p.y+y0,p.z,q.x,q.y+y0,q.z,q.x,q.y+y1,q.z,p.x,p.y+y0,p.z,q.x,q.y+y1,q.z,p.x,p.y+y1,p.z);for(const alpha of [a0,a0,a1,a0,a1,a1])rgba.push(c.r,c.g,c.b,alpha);};
 for(const [p,q] of pairs){band(p,q,0,height*.3,strength,strength*.3);band(p,q,height*.3,height,strength*.3,0);}
 const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(position,3));geometry.setAttribute('color',new THREE.Float32BufferAttribute(rgba,4));
 const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,side:THREE.DoubleSide,depthTest:false,depthWrite:false}));mesh.renderOrder=20;mesh.frustumCulled=false;return mesh;
}
/** The part of a shape's frame above ground level. */
function framePoints(volume,grounded){
 const level=volume.type==='box'?levelOf(volume):GROUND,out=[],keep=(a,b)=>{if(!grounded){out.push(a.x,a.y,a.z,b.x,b.y,b.z);return;}if(a.y<=level&&b.y<=level)return;if(a.y<level)a=cross(a,b,level);else if(b.y<level)b=cross(a,b,level);out.push(a.x,a.y,a.z,b.x,b.y,b.z);};
 if(volume.type==='box'){const c=corners(volume);for(const [a,b] of BOX_EDGES)keep(c[a],c[b]);return out;}
 const centre=new THREE.Vector3(...volume.position),r=volume.size[0],n=96;
 for(const plane of [0,1])for(let i=0;i<n;i++){const point=k=>{const angle=k/n*Math.PI*2,h=Math.cos(angle)*r;return new THREE.Vector3(centre.x+(plane?0:h),centre.y+Math.sin(angle)*r,centre.z+(plane?h:0));};keep(point(i),point(i+1));}
 return out;
}
const boundingRadius=volume=>volume.type==='ball'?volume.size[0]:Math.hypot(...volume.size)/2;
// a box is named by its two longest sides, which stays true however it is turned
const describe=volume=>{if(volume.type==='ball')return `Ball · ${Math.round(volume.size[0]*2)} m across`;const [a,b]=[...volume.size].sort((p,q)=>q-p);return `Box · ${Math.round(a)} × ${Math.round(b)} m`;};

// ---- overlay ---------------------------------------------------------------
let handles=[],faded=[],outlines=[],currentSurfaces=[],frozenFocus=null;
function clearOverlay(){
 overlay.traverse(object=>{object.geometry?.dispose();object.material?.dispose();});
 overlay.clear();handles=[];faded=[];outlines=[];currentSurfaces=[];lineMaterials.clear();
}
function rebuild(moveGizmo=true,list=true){
 clearOverlay();
 const proposed=state.mode==='proposed',rule=proposed?'union':'order';
 state.volumes.slice(0,MAX).forEach((volume,i)=>{tint.uInv.value[i].copy(volumeMatrix(volume)).invert();tint.uFlags.value[i].set(volume.type==='ball'?1:0,volume.operation==='add'?1:0);});
 tint.uCount.value=Math.min(MAX,state.volumes.length);tint.uRule.value=proposed?1:0;tint.uTint.value=!proposed?1:state.outsideLook==='dim'?2:state.outsideLook==='green'?3:0;
 (proposed?buildProposed:buildCurrent)(rule);
 const volume=selectedVolume();
 if(volume){
  // Move: arrows along the world's axes. Rotate (boxes only): three rings about the box's own axes, any direction.
  const rotate=state.tool==='rotate'&&volume.type==='box';
  if(!gizmo.dragging){gizmoProxy.position.set(...volume.position);gizmoProxy.quaternion.copy(rotate?quaternionOf(volume):new THREE.Quaternion());}
  gizmo.attach(gizmoProxy);gizmo.setMode(rotate?'rotate':'translate');gizmo.setSpace(rotate?'local':'world');gizmo.setSize(proposed?.7:1);
 }else gizmo.detach();
 if(list)renderList();
}
// Today's look, from CollisionSelectionLayer.rebuild: a 3.5 % surface, every edge of the shape as a
// one-pixel line drawn over everything, cube handles in axis colours on the selected box's walls.
function buildCurrent(){
 for(const volume of state.volumes){
  const group=new THREE.Group(),geometry=volume.type==='ball'?new THREE.SphereGeometry(1,24,16):new THREE.BoxGeometry(1,1,1),colour=colourOf(volume);
  const surface=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({color:colour,transparent:true,opacity:.035,depthWrite:false,depthTest:false,side:THREE.DoubleSide}));
  const outline=new THREE.LineSegments(new THREE.EdgesGeometry(geometry,1),new THREE.LineBasicMaterial({color:colour,transparent:true,depthTest:false,opacity:volume.id===state.selected?1:.45}));
  surface.renderOrder=480;outline.renderOrder=481;surface.userData.volume=volume;group.add(surface,outline);volumeMatrix(volume).decompose(group.position,group.quaternion,group.scale);overlay.add(group);currentSurfaces.push(surface);
 }
 const volume=selectedVolume();
 if(volume?.type==='box')for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){
  const cube=new THREE.BoxGeometry(.12,.12,.12),node=new THREE.Mesh(cube,new THREE.MeshBasicMaterial({color:[0xf59c94,0x6eedc5,0x8dbfc9][axis],depthTest:false,depthWrite:false,transparent:true}));
  node.add(new THREE.LineSegments(new THREE.EdgesGeometry(cube),new THREE.LineBasicMaterial({color:0xffffff,transparent:true,depthTest:false})));node.children[0].renderOrder=503;node.renderOrder=502;
  node.position.copy(new THREE.Vector3().setComponent(axis,sign*volume.size[axis]/2).applyQuaternion(quaternionOf(volume)).add(new THREE.Vector3(...volume.position)));node.quaternion.copy(quaternionOf(volume));
  overlay.add(node);handles.push({object:node,kind:'wall',axis,sign,volume,cube:true});
 }
}
function buildProposed(rule){
 const inArea=compileSelection(state.volumes,rule),focus=frozenFocus||focusPoint();
 for(const volume of state.volumes){
  const selected=volume.id===state.selected,hovered=volume.id===state.hover&&!selected,colour=colourOf(volume),outline=floorOutline(volume),scale=boundingRadius(volume)*2,{edge,inner,edgePairs}=classify(outline,inArea,scale);
  outlines.push({volume,outline});
  const add=object=>{if(object)overlay.add(object);return object;};
  // the wall a visitor meets: a waist-high fence that fades upward, then the cased line on the ground
  if(outline.grounded)add(curtain(edgePairs,colour,1.2,selected?.32:hovered?.28:.2));
  add(fatLines(edge,fatMaterial({colour:CASING,width:selected?8:hovered?6.5:5.5,opacity:.72}),30));
  if(selected)add(fatLines(edge,fatMaterial({colour:0xffffff,width:5}),31));
  add(fatLines(edge,fatMaterial({colour,width:selected?2.25:hovered?3.25:2.5}),32));
  add(fatLines(inner,fatMaterial({colour:CASING,width:3,opacity:.45,dashed:true,dash:scale/70}),28));
  add(fatLines(inner,fatMaterial({colour,width:selected?1.75:1.25,opacity:selected?.95:hovered?.8:.55,dashed:true,dash:scale/70}),29));
  // the frame above ground: no faces, nearer lines stronger
  const frame=framePoints(volume,outline.grounded);
  if(selected){const casing=fatMaterial({colour:CASING,width:4.5,opacity:.5,fade:true});add(fatLines(frame,casing,33));faded.push({volume,material:casing});}
  const core=fatMaterial({colour,width:selected?2:hovered?1.5:1,opacity:selected?1:hovered?.85:.55,fade:true});add(fatLines(frame,core,34));faded.push({volume,material:core});
  if(hovered&&outline.grounded){const shape=new THREE.Shape(outline.points.map(p=>new THREE.Vector2(p.x,-p.z))),fill=new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI/2),new THREE.MeshBasicMaterial({color:colour,transparent:true,opacity:.12,depthTest:false,depthWrite:false,side:THREE.DoubleSide}));fill.position.y=GROUND+.01;fill.renderOrder=19;overlay.add(fill);}
  if(selected)buildHandles(volume,outline,focus);
 }
 // the walking start: collision is worked out from here
 const [sx,sz]=PRESETS[state.area].start,post=[sx,GROUND,sz,sx,GROUND+1.7,sz],ring=[];
 for(let i=0;i<32;i++){const a=i/32*Math.PI*2,b=(i+1)/32*Math.PI*2;ring.push(sx+Math.cos(a)*.35,GROUND+.02,sz+Math.sin(a)*.35,sx+Math.cos(b)*.35,GROUND+.02,sz+Math.sin(b)*.35);}
 for(const [width,colour,opacity,order] of [[4,CASING,.7,35],[1.75,START,1,36]])overlay.add(fatLines([...post,...ring],fatMaterial({colour,width,opacity}),order));
}
function buildHandles(volume,outline,focus){
 const sprite=(kind,position,data)=>{const object=new THREE.Sprite(new THREE.SpriteMaterial({map:disc,depthTest:false,depthWrite:false,sizeAttenuation:false,transparent:true}));object.position.copy(position);object.renderOrder=60;overlay.add(object);handles.push({object,kind,volume,...data});};
 const centre=new THREE.Vector3(...volume.position);
 if(volume.type==='ball'){
  const direction=new THREE.Vector3(focus.x-outline.centre.x,0,focus.z-outline.centre.z);if(direction.length()<.01)direction.set(camera.position.x-centre.x,0,camera.position.z-centre.z);direction.normalize();
  const radius=outline.points[0].distanceTo(outline.centre);sprite('radius',outline.centre.clone().addScaledVector(direction,radius),{});return;
 }
 const c=corners(volume),m=volumeMatrix(volume),inverse=m.clone().invert(),local=focus.clone().setY(centre.y).applyMatrix4(inverse),level=levelOf(volume);
 for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){
  const face=faceCorners(axis,sign).map(i=>c[i]),hits=[];
  for(let i=0;i<4;i++){const a=face[i],b=face[(i+1)%4];if(outline.grounded&&(a.y-level)*(b.y-level)<0)hits.push(cross(a,b,level));}
  let position;
  if(hits.length===2){const [a,b]=hits,ab=b.clone().sub(a),t=THREE.MathUtils.clamp(focus.clone().sub(a).dot(ab)/ab.lengthSq(),.1,.9);position=a.clone().addScaledVector(ab,t);}   // slides along its wall to stay near what you look at
  else{const p=new THREE.Vector3(THREE.MathUtils.clamp(local.x,-.4,.4),THREE.MathUtils.clamp(local.y,-.4,.4),THREE.MathUtils.clamp(local.z,-.4,.4));p.setComponent(axis,sign*.5);position=p.applyMatrix4(m);}
  sprite('wall',position,{axis,sign,normal:new THREE.Vector3().setComponent(axis,sign).applyQuaternion(quaternionOf(volume))});
 }
}
function wallFill(handle){
 const c=corners(handle.volume),face=faceCorners(handle.axis,handle.sign).map(i=>c[i]),geometry=new THREE.BufferGeometry().setFromPoints([face[0],face[1],face[2],face[0],face[2],face[3]]);
 const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({color:colourOf(handle.volume),transparent:true,opacity:.16,depthTest:false,depthWrite:false,side:THREE.DoubleSide}));mesh.renderOrder=25;mesh.name='wall-fill';return mesh;
}
function focusPoint(){
 const direction=camera.getWorldDirection(new THREE.Vector3()),below=new THREE.Vector3(camera.position.x,GROUND,camera.position.z);
 if(direction.y>-.02)return below;
 const t=(GROUND-camera.position.y)/direction.y;return t>2000?below:camera.position.clone().addScaledVector(direction,t);
}

// ---- pointer ---------------------------------------------------------------
const ray=new THREE.Raycaster(),pointer=new THREE.Vector2();let drag=null,down=null;
const toScreen=point=>{const p=point.clone().project(camera);return p.z>1?null:new THREE.Vector2((p.x+1)/2*canvas.clientWidth,(1-p.y)/2*canvas.clientHeight);};
const setRay=event=>{const r=canvas.getBoundingClientRect();pointer.set((event.clientX-r.left)/r.width*2-1,-(event.clientY-r.top)/r.height*2+1);ray.setFromCamera(pointer,camera);return new THREE.Vector2(event.clientX-r.left,event.clientY-r.top);};
function handleAt(screen){let best=null,distance=state.mode==='proposed'?16:14;for(const handle of handles){const p=toScreen(handle.object.position);if(!p)continue;const d=p.distanceTo(screen);if(d<distance){best=handle;distance=d;}}return best;}
function groundHit(level=GROUND){const {origin,direction}=ray.ray;if(Math.abs(direction.y)<1e-5)return null;const t=(level-origin.y)/direction.y;return t>0?origin.clone().addScaledVector(direction,t):null;}
function shapeAt(screen){
 if(state.mode==='current'){const hit=ray.intersectObjects(currentSurfaces,false)[0];return hit?hit.object.userData.volume.id:null;}   // today: the nearest surface wins, so a large shape swallows the click
 let best=null,distance=10;
 for(const {volume,outline} of outlines)for(let i=0;i<outline.points.length;i++){const a=toScreen(outline.points[i]),b=toScreen(outline.points[(i+1)%outline.points.length]);if(!a||!b)continue;const ab=b.clone().sub(a),t=THREE.MathUtils.clamp(screen.clone().sub(a).dot(ab)/Math.max(1e-6,ab.lengthSq()),0,1),d=a.clone().addScaledVector(ab,t).distanceTo(screen);if(d<distance){distance=d;best=volume.id;}}
 if(best)return best;
 const hit=groundHit();if(!hit)return null;
 const inside=state.volumes.filter(volume=>compileSelection([{...volume,operation:'add'}],'union')(hit.x,GROUND+.01,hit.z));   // otherwise the smallest shape under the pointer
 return inside.sort((a,b)=>boundingRadius(a)-boundingRadius(b))[0]?.id??null;
}
canvas.addEventListener('pointerdown',event=>{
 if(event.button!==0||gizmo.axis)return;const screen=setRay(event),handle=handleAt(screen);down=screen;
 if(!handle)return;
 event.stopImmediatePropagation();const volume=handle.volume;frozenFocus=focusPoint();orbit.enabled=false;canvas.setPointerCapture(event.pointerId);
 drag={handle,start:handle.object.position.clone()};
},{capture:true});
canvas.addEventListener('pointermove',event=>{
 const screen=setRay(event);
 if(drag){
  const {handle}=drag,volume=handle.volume;
  if(handle.kind==='wall'){const n=handle.normal||new THREE.Vector3().setComponent(handle.axis,handle.sign).applyQuaternion(quaternionOf(volume)),w=drag.start.clone().sub(ray.ray.origin),b=n.dot(ray.ray.direction),d=n.dot(w),e=ray.ray.direction.dot(w),denominator=1-b*b;if(Math.abs(denominator)>1e-5)resizeBoxWall(volume,handle.axis,handle.sign,drag.start.clone().addScaledVector(n,(b*e-d)/denominator));}
  else if(handle.kind==='radius'){const hit=groundHit(drag.start.y);if(hit){const r=Math.max(.3,hit.distanceTo(new THREE.Vector3(...volume.position)));volume.size=[r,r,r];}}
  state.hoverHandle={kind:handle.kind,axis:handle.axis,sign:handle.sign};rebuild(true,false);return;
 }
 if(event.buttons)return;
 const handle=handleAt(screen),key=handle?{kind:handle.kind,axis:handle.axis,sign:handle.sign}:null,hover=handle||state.mode==='current'?null:shapeAt(screen);
 if(JSON.stringify(key)!==JSON.stringify(state.hoverHandle)||hover!==state.hover){state.hoverHandle=key;state.hover=hover;rebuild(false,false);}
 canvas.style.cursor=handle?'grab':hover?'pointer':'';
});
canvas.addEventListener('pointerup',event=>{
 const screen=setRay(event);
 if(drag){drag=null;frozenFocus=null;orbit.enabled=true;state.hoverHandle=null;rebuild();return;}
 if(down&&down.distanceTo(screen)<4&&!gizmo.dragging){const id=shapeAt(screen);if(id&&id!==state.selected){state.selected=id;rebuild();}}
});

// ---- frame loop --------------------------------------------------------------
let lastFocus=new THREE.Vector3(1e9,0,0),lastCamera=new THREE.Vector3(1e9,0,0);
function frame(){
 const width=canvas.clientWidth,height=canvas.clientHeight;
 if(canvas.width!==Math.round(width*renderer.getPixelRatio())||canvas.height!==Math.round(height*renderer.getPixelRatio())){renderer.setSize(width,height,false);camera.aspect=width/height;camera.updateProjectionMatrix();}
 resolution.set(width,height);for(const material of lineMaterials)material.resolution.set(width,height);orbit.update();camera.updateMatrixWorld();
 const proposed=state.mode==='proposed',unit=2*Math.tan(camera.fov*Math.PI/360)/height;   // world size of one pixel at distance 1
 if(proposed&&!drag&&!gizmo.dragging){const focus=focusPoint();if(focus.distanceTo(lastFocus)>Math.max(.05,camera.position.distanceTo(focus)*.01)||camera.position.distanceTo(lastCamera)>Math.max(.05,camera.position.distanceTo(focus)*.01)){lastFocus.copy(focus);lastCamera.copy(camera.position);rebuild(false,false);}}
 for(const {volume,material} of faded){const distance=camera.position.distanceTo(new THREE.Vector3(...volume.position)),radius=boundingRadius(volume);material.uniforms.fadeNear.value=Math.max(0,distance-radius);material.uniforms.fadeFar.value=distance+radius;}
 const nearest=Math.min(...handles.map(handle=>handle.object.position.distanceTo(camera.position)));
 for(const handle of handles){
  const distance=handle.object.position.distanceTo(camera.position),hot=state.hoverHandle&&state.hoverHandle.kind===handle.kind&&state.hoverHandle.axis===handle.axis&&state.hoverHandle.sign===handle.sign;
  if(handle.cube){handle.object.scale.setScalar(unit*distance*18/.12);continue;}                                   // today: 18 px cubes
  const pixels=THREE.MathUtils.clamp(18*nearest/distance,12,22)*(hot?1.3:1);handle.object.scale.setScalar(pixels*unit);                 // proposed: 12 to 22 px, nearer ones larger
 }
 const fill=overlay.getObjectByName('wall-fill');if(fill){overlay.remove(fill);fill.geometry.dispose();fill.material.dispose();}
 if(proposed&&state.hoverHandle?.kind==='wall'){const handle=handles.find(h=>h.kind==='wall'&&h.axis===state.hoverHandle.axis&&h.sign===state.hoverHandle.sign);if(handle)overlay.add(wallFill(handle));}
 // handles that would crowd a shape that is small on screen are left out: only the move arrows remain
 const volume=selectedVolume();
 if(proposed&&volume){const centre=toScreen(new THREE.Vector3(...volume.position)),edge=camera.position.distanceTo(new THREE.Vector3(...volume.position)),small=boundingRadius(volume)*2/(unit*Math.max(edge,.01))<180;for(const handle of handles)handle.object.visible=!small||!centre;}
 renderer.render(scene,camera);requestAnimationFrame(frame);
}

// ---- page controls ---------------------------------------------------------
function setView(){const [position,target]=PRESETS[state.area].views[state.view];camera.position.set(...position);orbit.target.set(...target);orbit.update();}
// #cam=x,y,z,tx,ty,tz places the camera for a picture
const custom=hash.get('cam')?.split(',').map(Number);
function renderList(){
 const list=document.getElementById('shapes'),proposed=state.mode==='proposed';list.textContent='';
 const row=(volume,index)=>{const button=document.createElement('button');button.className='shape'+(volume.id===state.selected?' selected':'');button.innerHTML=`<i class="${volume.operation}"></i><span>${proposed?describe(volume):`${index+1}. ${volume.operation==='add'?'Add':'Remove'} ${volume.type}`}</span>`;button.onclick=()=>{state.selected=volume.id;rebuild();};button.onmouseenter=()=>{if(proposed&&state.hover!==volume.id){state.hover=volume.id;rebuild(false,false);}};button.onmouseleave=()=>{if(state.hover===volume.id){state.hover=null;rebuild(false,false);}};list.append(button);};
 const title=text=>{const h=document.createElement('h4');h.textContent=text;list.append(h);};
 if(proposed){title('Walkable area');state.volumes.forEach((volume,i)=>volume.operation==='add'&&row(volume,i));title('Left out');state.volumes.forEach((volume,i)=>volume.operation==='remove'&&row(volume,i));}
 else{title('Selection shapes, in order');state.volumes.forEach(row);}
 const volume=selectedVolume(),swap=document.getElementById('swap');swap.disabled=!volume;swap.textContent=!volume?'Switch':proposed?(volume.operation==='add'?'Make it left out':'Make it walkable area'):(volume.operation==='add'?'Set to Remove':'Set to Add');
 document.getElementById('tool').style.visibility=volume?.type==='box'?'':'hidden';
 document.getElementById('legend').innerHTML=LEGEND[state.mode];
 document.getElementById('look').style.display=proposed?'':'none';
 for(const group of document.querySelectorAll('[data-group]'))for(const button of group.querySelectorAll('button'))button.setAttribute('aria-pressed',String(state[group.dataset.group]===button.dataset.value));
}
const LEGEND={
 current:`<b>Today</b> (from <code>src/collision-selection.ts</code>)<br>Every shape: a 3.5 % see-through surface and all its edges as one-pixel lines drawn over everything; a ball shows its whole latitude and longitude grid. Splats inside the result turn 65 % green. The selected box has six 18 px cubes in axis colours (coral, green, blue-grey). A click picks the nearest surface.`,
 proposed:`<b>Proposed</b><br><span class="key edge"></span> edge of the area on the ground, with a waist-high fence &nbsp; <span class="key dash"></span> outline that changes nothing &nbsp; <span class="key start"></span> walking start<br>No faces: thin frame above ground, nearer lines stronger. The selected shape has a doubled outline and round handles that slide along a wall to stay near what you look at; the wall lights up under the pointer. Move and Rotate switch the gizmo; Rotate turns a box in any direction, and its ground line is where the tilted box really meets the ground. Outside the area the scene is dimmed instead of the inside turning green.`
};
for(const group of document.querySelectorAll('[data-group]'))group.addEventListener('click',event=>{
 const value=event.target.closest('button')?.dataset.value;if(!value)return;const key=group.dataset.group;state[key]=value;
 if(key==='area'){state.volumes=structuredClone(PRESETS[value].volumes);state.selected='a1';setView();}
 if(key==='view')setView();
 lastFocus.set(1e9,0,0);rebuild();
});
document.getElementById('swap').onclick=()=>{const volume=selectedVolume();if(volume){volume.operation=volume.operation==='add'?'remove':'add';rebuild();}};
document.getElementById('delete').onclick=()=>{state.volumes=state.volumes.filter(volume=>volume.id!==state.selected);state.selected=state.volumes[0]?.id??'';rebuild();};
for(const button of document.querySelectorAll('[data-new]'))button.onclick=()=>{
 const [operation,type]=button.dataset.new.split('-'),focus=focusPoint(),size=THREE.MathUtils.clamp(camera.position.distanceTo(focus)*.3,2,120),id='n'+Date.now();
 // a new shape is sized to the view and stands on the ground, a metre into it
 state.volumes.push(type==='ball'?ball(id,operation,[focus.x,GROUND,focus.z],size/2):box(id,operation,[focus.x,GROUND-1+Math.max(4,size*.4)/2,focus.z],[size,Math.max(4,size*.4),size]));state.selected=id;rebuild();
};
window.mock={state,rebuild,setView,camera,orbit};
setView();if(custom?.length===6){camera.position.set(...custom.slice(0,3));orbit.target.set(...custom.slice(3));orbit.update();}rebuild();requestAnimationFrame(frame);
