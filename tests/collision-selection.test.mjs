import test from 'node:test';
import {resizeBall} from '../shared/box-walls.mjs';
import assert from 'node:assert/strict';
import {Matrix4,Vector3,PerspectiveCamera,Scene,Group,Ray,Vector2} from 'three';
import {CollisionSelectionLayer,pickCollisionOutline} from '../src/collision-selection.ts';
import {compileSelection,orderMattered,selectionStatements,selectionTextureStatements,selectionTextureData,SELECTION_TEXTURE_WIDTH} from '../shared/collision-selection.mjs';

const shape=(id,type='box',operation='add',position=[0,0,0])=>({id,type,operation,position,rotation:[.1,.3,0],size:[4,4,4]});
function meshStub(){return {updates:0,volumes:[],setSelection(volumes){this.updates++;this.volumes=structuredClone(volumes);}};}

const permutations=items=>items.length?items.flatMap((item,i)=>permutations(items.filter((_,j)=>i!==j)).map(rest=>[item,...rest])):[[]];
test('rotated box and ball texture selection excludes left-out points in every order',()=>{
 const volumes=[shape('a'),{...shape('r','ball','remove',[1,0,0]),size:[1.25,1.25,1.25]},{...shape('b'),size:[.5,.5,.5]},shape('d','box','remove',[0,0,3])];
 const baseline=compileSelection(volumes);
 assert.equal(baseline(0,0,0),false);
 assert.equal(baseline(-1,0,0),true);
 assert.equal(compileSelection([volumes[1]])(8,0,0),false);
 assert.equal(compileSelection([])(0,0,0),false);
 let state=0x417;
 const unit=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
 const points=Array.from({length:450},()=>[8*unit()-4,6*unit()-3,8*unit()-4]);
 for(const order of permutations(volumes)){
  const data=selectionTextureData(order),selected=compileSelection(order);
  function fromTexture(point){
   let added=false,removed=false;
   order.forEach((_,index)=>{
    const offset=index*SELECTION_TEXTURE_WIDTH*4,p=new Vector3(...point).applyMatrix4(new Matrix4().fromArray(data,offset));
    const inside=data[offset+16]>.5?p.lengthSq()<=1.0000001:Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))<=.5000001;
    if(inside){if(data[offset+17]>.5)added=true;else removed=true;}
   });
   return added&&!removed;
  }
  for(const point of points){assert.equal(selected(...point),baseline(...point));assert.equal(fromTexture(point),selected(...point));}
  assert.equal(data.byteLength,10240);
 }
 assert.throws(()=>selectionTextureData(Array(129).fill(shape('a'))),/128/);
});

test('both generated GLSL paths combine independent add and remove flags',()=>{
 const volumes=[shape('a'),shape('r','ball','remove'),shape('b')];
 const literal=selectionStatements(volumes,'input','output').join('\n');
 assert.deepEqual([...literal.matchAll(/collision_in_(add|remove) = true/g)].map(m=>m[1]),['add','remove','add']);
 const texture=selectionTextureStatements('input','output','shapeTex','count').join('\n');
 assert.match(texture,/if \(collision_inside\) \{ if \(collision_flags.y > 0.5\) collision_in_add = true; else collision_in_remove = true; \}/);
 assert.match(literal,/if \(!collision_in_add \|\| collision_in_remove\)/);
 assert.match(texture,/if \(count > 0 && \(!collision_in_add \|\| collision_in_remove\)\)/);
 assert.deepEqual(selectionStatements([],'input','output'),['output = input;']);
 for(const glsl of [literal,texture]){
  assert.ok(glsl.includes('dot(collision_rgb, vec3(0.2126, 0.7152, 0.0722))'));
  assert.ok(glsl.includes('output.rgba.rgb = mix(vec3(collision_luma), collision_rgb, 0.2) * 0.5 + vec3(0.015, 0.03, 0.05)'));
  assert.doesNotMatch(glsl,/output\.rgba\.a\s*=/);
 }
});

test('old order warning finds only later adds that may touch an earlier remove',()=>{
 const a=shape('a'),r=shape('r','ball','remove',[2,0,0]),b=shape('b','box','add',[1,0,0]),far=shape('far','box','add',[40,0,0]);
 assert.deepEqual(orderMattered([a,b,r]),[]);
 assert.deepEqual(orderMattered([a,r,b]),['b']);
 assert.deepEqual(orderMattered([a,r,far]),[]);
 const tangent={...b,position:[2+4+Math.sqrt(12),0,0]};
 assert.deepEqual(orderMattered([r,tangent]),['b']);
});

test('moving, resizing and choosing shapes retain geometry and the tint target',()=>{
 const layer=new CollisionSelectionLayer(),mesh=meshStub(),box=shape('a'),ball=shape('b','ball'),object=layer.rebuild([box,ball],mesh,'a',true),wall=layer.wallHandles()[0];let disposed=0;wall.children[0].children[0].geometry.addEventListener('dispose',()=>disposed++);
 assert.equal(mesh.updates,1);assert.deepEqual(mesh.volumes,[box,ball]);
 for(let step=0;step<50;step++){object.position.x=.05*step;layer.preview(object);}
 assert.ok(mesh.updates>=50);assert.equal(mesh.volumes[0].id,box.id);assert.equal(mesh.volumes[0].position[0],2.45);
 layer.rebuild([{...box,position:[3,0,0]},ball],mesh,'a',true);assert.equal(layer.shapes.children[0],object);assert.equal(object.children.length,0,'no legacy surface mesh is retained');assert.equal(layer.wallHandles()[0],wall);assert.deepEqual(mesh.volumes[0].position,[3,0,0]);
 const updates=mesh.updates;layer.rebuild([{...box,position:[3,0,0]},ball],mesh,'b',false);assert.equal(mesh.updates,updates);assert.equal(disposed,1);
 layer.rebuild([ball],mesh,'b');assert.equal(disposed,1);assert.deepEqual(mesh.volumes,[ball]);layer.clear();assert.deepEqual(mesh.volumes,[]);assert.equal(layer.shapes.children.length,0);
});

test('selected boxes expose six face handles by default and retain usable screen size',()=>{
 const layer=new CollisionSelectionLayer(),box=shape('box');layer.rebuild([box],undefined,'box');assert.equal(layer.wallHandles().length,6);
 const camera=new PerspectiveCamera(65,1,.05,1000);camera.position.set(0,0,10);layer.sizeHandles(camera,800);const handle=layer.wallHandles()[0],near=handle.children[0].scale.x;
 camera.position.set(0,0,100);layer.sizeHandles(camera,800);assert.ok(handle.children[0].scale.x>near*5);
 for(const face of layer.wallHandles()){const patch=layer.patch(face);assert.deepEqual(patch.size,box.size);}
 layer.rebuild([{...box,type:'ball'}],undefined,'box');assert.equal(layer.wallHandles().length,1);assert.equal(layer.wallHandles()[0].userData.collisionFace.ball,true);layer.clear();
});

test('face handles render in the overlay and follow transformed scene coordinates',()=>{
 const layer=new CollisionSelectionLayer(),content=new Group(),overlay=new Scene();content.position.set(3,5,-2);content.rotation.set(Math.PI,.3,0);content.scale.setScalar(2);content.add(layer.group);layer.mountHandles(overlay);
 const box=shape('overlay-box');layer.rebuild([box],undefined,box.id);layer.syncHandles();
 assert.equal(layer.wallHandles()[0].parent.parent,overlay);
 const face=layer.wallHandles()[0],expected=content.localToWorld(face.position.clone());assert.ok(face.getWorldPosition(new Vector3()).distanceTo(expected)<1e-8);
 content.position.x+=4;layer.syncHandles();assert.ok(face.getWorldPosition(new Vector3()).distanceTo(expected.add(new Vector3(4,0,0)))<1e-8);
 assert.equal(face.children.length,1);assert.equal(face.children[0].children.length,3);for(const part of face.children[0].children){assert.equal(part.material.depthTest,false);assert.equal(part.material.transparent,true);}
 layer.clear();assert.equal(overlay.children[0].children.length,0);
});


test('area uses batched overlap rims, dashes, and clipped tilted geometry',()=>{
 const layer=new CollisionSelectionLayer(),overlay=new Scene(),transform={position:[20,0,-30],rotation:[0,.3,0],scale:2};
 layer.mountHandles(overlay);
 const outer={...shape('outer'),position:[0,1,0],size:[14,4,10],rotation:[.42,.3,.24]};
 const inside={...shape('inside'),position:[1,1,0],size:[1,4,1]};
 const hole={...shape('hole','ball','remove',[-2,0,1]),size:[1,1,1]};
 const scene={transform,walkStart:'eye',viewpoints:[{id:'eye',position:[0,.85,1]}]};
 const capsule={height:1.7},volumes=[outer,inside,hole];
 layer.rebuild(volumes,undefined,outer.id);layer.syncArea(scene,capsule,false,true);
 const area=overlay.getObjectByName('collision-area-visuals');
 assert.ok(area.visible&&area.children.length<=14);
 const child=name=>area.getObjectByName(name);
 const coords=(name,key)=>{const attr=child(name).geometry.getAttribute(key);return Array.from({length:attr.count},(_,i)=>new Vector3().fromBufferAttribute(attr,i));};
 assert.ok(child('selectedCore')&&child('core')&&child('dashes'));
 assert.ok(coords('selectedFrame','instanceStart').every(p=>p.y>=-1e-5));
 assert.ok(coords('selectedFrame','instanceEnd').every(p=>p.y>=-1e-5));
 assert.ok(coords('selectedCore','instanceStart').every(p=>Math.abs(p.y)<1e-5));
 assert.ok(coords('selectedFence','position').every(p=>p.y>=-1e-5&&p.y<=1.2+1e-5));
 const marker=coords('start','instanceEnd');
 assert.equal(marker.length,49);assert.ok(Math.abs(marker.at(-1).y-1.7)<1e-5);
 const before=child('selectedCore');layer.syncArea(scene,capsule,false,true);
 assert.equal(child('selectedCore'),before,'an unchanged frame keeps the existing batch');
 layer.syncArea(scene,capsule,true,true);assert.equal(child('frame'),undefined);assert.equal(child('fence'),undefined);
 assert.ok(child('selectedFence')&&child('selectedFrame'));
 layer.syncArea(scene,capsule,true,false);assert.equal(area.visible,false);
 let remaining=area.children.length;
 for(const mesh of area.children)mesh.geometry.addEventListener('dispose',()=>remaining--);
 layer.clear();assert.equal(remaining,0);assert.equal(area.children.length,0);
});

test('picking prioritizes a nearby projected outline, then the smallest containing footprint',()=>{
 const shape=(x0,x1,z0,z1)=>[new Vector3(x0,0,z0),new Vector3(x1,0,z0),new Vector3(x1,0,z1),new Vector3(x0,0,z1)];
 const footprints=new Map([['big',shape(-8,8,-8,8)],['small',shape(1,2,-1,1)]]);
 const camera=new PerspectiveCamera(55,1,.05,1000);
 camera.position.set(0,10,12);camera.lookAt(0,0,0);camera.updateMatrixWorld();
 const pointer=(x,z)=>{
  const point=new Vector3(x,0,z),projected=point.clone().project(camera);
  return pickCollisionOutline(footprints,camera,new Ray(camera.position.clone(),point.sub(camera.position).normalize()),new Vector2(projected.x,projected.y),900,900);
 };
 assert.equal(pointer(2,0),'small','small boundary can be selected inside a larger shape');
 assert.equal(pointer(1.5,0),'small','smallest interior wins away from outlines');
 assert.equal(pointer(3,0),'big');
 assert.equal(pointer(10,0),undefined);
});
test('ball handle resize changes radius only',()=>{
 const ball={...shape('sphere','ball'),position:[3,-1,6],size:[1,1,1]};
 assert.deepEqual(resizeBall(ball,[3,2,10]),{...ball,size:[5,5,5]});
 assert.deepEqual(resizeBall(ball,ball.position),{...ball,size:[.005,.005,.005]});
 assert.deepEqual(resizeBall(ball,[2,-1,6],[1,0,0]),{...ball,size:[.005,.005,.005]});
});
