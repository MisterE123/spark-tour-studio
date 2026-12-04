import test from 'node:test';
import assert from 'node:assert/strict';
import {PerspectiveCamera,Vector3,Euler} from 'three';
import {viewForBounds,startingView,robustBounds,lodMetaBounds,sogMetaBounds,hasUntouchedStartingView,frameStartingView,adoptFramedStartingView,DEFAULT_START_VIEW,VIEW_FOV_DEGREES} from '../shared/scene-view.mjs';
import {newScene} from '../shared/project.mjs';
import {applySceneImport} from '../shared/authoring.mjs';

// Every corner of the box projects inside the picture (with some room to spare) and in front of the camera.
function assertFramed(bounds,view,{aspect=1,room=.98}={}){
 const camera=new PerspectiveCamera(VIEW_FOV_DEGREES,aspect,.05,20000);
 camera.position.fromArray(view.position);camera.rotation.copy(new Euler(...view.rotation,'YXZ'));camera.updateMatrixWorld(true);
 for(const x of [bounds.min[0],bounds.max[0]])for(const y of [bounds.min[1],bounds.max[1]])for(const z of [bounds.min[2],bounds.max[2]]){
  const local=new Vector3(x,y,z).applyMatrix4(camera.matrixWorldInverse);assert.ok(local.z<-.05,`corner ${[x,y,z]} is in front of the camera`);
  const p=new Vector3(x,y,z).project(camera);assert.ok(Math.abs(p.x)<=room&&Math.abs(p.y)<=room,`corner ${[x,y,z]} is in view: ${p.x.toFixed(3)},${p.y.toFixed(3)}`);
 }
 const centre=new Vector3(...bounds.min).add(new Vector3(...bounds.max)).multiplyScalar(.5).project(camera);
 assert.ok(Math.abs(centre.x)<1e-3,'the centre is straight ahead horizontally');assert.ok(Math.abs(centre.y)<.05,'and vertically');
}
const distance=(view,bounds)=>new Vector3(...view.position).distanceTo(new Vector3(...bounds.min).add(new Vector3(...bounds.max)).multiplyScalar(.5));

test('a scene centred on the origin is framed from +Z, facing -Z, the whole box in view',()=>{
 const bounds={min:[-2,-1,-2],max:[2,1,2]},view=viewForBounds(bounds);
 assertFramed(bounds,view);assert.equal(view.position[0],0);assert.equal(view.rotation[1],0);assert.equal(view.rotation[2],0);assert.ok(view.position[2]>2);
 // Not needlessly far: the box fills a good part of the picture.
 assert.ok(distance(view,bounds)<10,'comfortably close');
});

test('the scene of issue #43, far below the origin, is framed around its own centre',()=>{
 const bounds={min:[-3.33,-26.52,-3.72],max:[3.62,-.17,4.15]},view=viewForBounds(bounds);
 assertFramed(bounds,view);
 assert.deepEqual(view.rotation,[0,0,0],'taller than wide: the view stays level');
 assert.ok(Math.abs(view.position[1]-(-26.52-.17)/2)<1e-3,'at the height of its centre');
 // The old generic view sees none of it.
 const old=new PerspectiveCamera(VIEW_FOV_DEGREES,1,.05,20000);old.position.fromArray(DEFAULT_START_VIEW.position);old.updateMatrixWorld(true);
 const centre=new Vector3(.145,-13.345,.215).project(old);assert.ok(Math.abs(centre.y)>1,'the old start looks over it');
});

test('an offset scene keeps the same heading and moves with its bounds',()=>{
 const a={min:[-1,0,-1],max:[1,2,1]},b={min:[999,-500,49],max:[1001,-498,51]},va=viewForBounds(a),vb=viewForBounds(b);
 assertFramed(b,vb);assert.deepEqual(va.rotation,vb.rotation);
 for(let axis=0;axis<3;axis++)assert.ok(Math.abs((vb.position[axis]-va.position[axis])-(b.min[axis]-a.min[axis]))<1e-3);
});

test('a very flat scene is looked down on, not seen edge-on, and wide windows are not needed',()=>{
 const bounds={min:[-50,0,-50],max:[50,.2,50]},view=viewForBounds(bounds);
 assertFramed(bounds,view);assert.ok(view.rotation[0]<-.4,'tilted down: '+view.rotation[0]);assert.ok(view.position[1]>10,'from above');
 assertFramed(bounds,viewForBounds(bounds,{aspect:9/16}),{aspect:9/16});
});

test('a very tall scene is framed level and whole',()=>{
 const bounds={min:[-.5,0,-.5],max:[.5,200,.5]},view=viewForBounds(bounds);
 assertFramed(bounds,view);assert.equal(view.rotation[0],0);assert.ok(Math.abs(view.position[1]-100)<1e-3);
});

test('a long, deep scene is still whole in view from its near end',()=>{
 const bounds={min:[-1,0,-100],max:[1,3,100]};assertFramed(bounds,viewForBounds(bounds));
});

test('a point-sized scene gets a short, finite distance; missing or broken bounds give the old default',()=>{
 const point={min:[5,5,5],max:[5,5,5]},view=viewForBounds(point);
 assert.ok(view.position.every(Number.isFinite));const d=distance(view,point);assert.ok(d>.05&&d<1,'close to the point: '+d);
 assertFramed(point,view);
 for(const bad of [undefined,null,{},{min:[0,0,0]},{min:[1,0,0],max:[0,1,1]},{min:[0,NaN,0],max:[1,1,1]},{min:[0,0,0],max:[Infinity,1,1]},{min:[0,0],max:[1,1]}]){
  assert.equal(viewForBounds(bad),undefined);assert.deepEqual(startingView(bad),{position:[0,1.7,3],rotation:[0,0,0]});
 }
 assert.deepEqual(startingView({min:[-1,-1,-1],max:[1,1,1]}),viewForBounds({min:[-1,-1,-1],max:[1,1,1]}));
});

test('a few far outliers do not decide the view; most splats do',()=>{
 const leaves=[];for(let i=0;i<100;i++)leaves.push({min:[i%10-5,0,Math.floor(i/10)-5],max:[i%10-4,2,Math.floor(i/10)-4],weight:1000});
 leaves.push({min:[400,300,-900],max:[401,301,-899],weight:50});
 const whole={min:[-5,0,-899],max:[401,301,5]},robust=robustBounds(leaves,whole);
 assert.deepEqual(robust,{min:[-5,0,-5],max:[5,2,5]});
 // Without enough weight to call them outliers they stay in.
 assert.deepEqual(robustBounds([leaves[0],{...leaves[100],weight:1000}],whole),{min:[-5,0,-899],max:[401,301,-4]});
 assert.deepEqual(robustBounds([],whole),whole);assert.equal(robustBounds([],undefined),undefined);
});

test('lod-meta.json gives the robust box of its leaves; a single SOG its decoded means range',()=>{
 const leaf=(min,max,count)=>({bound:{min,max},lods:{0:{file:0,offset:0,count},1:{file:1,offset:0,count:Math.ceil(count/4)}}});
 const meta={lodLevels:2,filenames:['a/meta.json','b/meta.json'],tree:{bound:{min:[-3.33,-26.52,-3.72],max:[3.62,-.17,4.15]},children:[leaf([-3.33,-3,-3.72],[3.62,-.17,4.15],100000),leaf([-1,-26.52,-1],[1,-25,1],200)]}};
 assert.deepEqual(lodMetaBounds(meta),{min:[-3.33,-3,-3.72],max:[3.62,-.17,4.15]});
 assert.equal(lodMetaBounds({tree:{}}),undefined);
 const log=v=>Math.sign(v)*Math.log1p(Math.abs(v)),b=sogMetaBounds({means:{mins:[-3,-26,-4].map(log),maxs:[3,-.5,4].map(log)}});
 [-3,-26,-4].forEach((v,i)=>assert.ok(Math.abs(b.min[i]-v)<1e-9));[3,-.5,4].forEach((v,i)=>assert.ok(Math.abs(b.max[i]-v)<1e-9));
 assert.equal(sogMetaBounds({means:{}}),undefined);
});

test('only the untouched generic starting view is ever framed',()=>{
 const bounds={min:[0,-20,0],max:[4,-1,4]};
 const fresh=newScene('a','A','a/lod-meta.json');fresh.viewpoints[0].thumbnail='data:image/jpeg;base64,AAAA';
 assert.ok(hasUntouchedStartingView(fresh));assert.ok(frameStartingView(fresh,bounds));
 assert.deepEqual(fresh.viewpoints[0].position,viewForBounds(bounds).position);assert.equal(fresh.viewpoints[0].thumbnail,undefined,'its picture is taken again from the new view');
 assert.ok(!frameStartingView(fresh,{min:[9,9,9],max:[10,10,10]}),'a framed view is not reframed');
 const missing=newScene('m','M','m.sog');assert.ok(!frameStartingView(missing,undefined));assert.deepEqual(missing.viewpoints[0].position,[0,1.7,3]);
 for(const edit of [s=>{s.viewpoints[0].position=[0,1.7,2];},s=>{s.viewpoints[0].rotation=[0,.1,0];},s=>{s.viewpoints[0].name='Gate';},s=>{s.viewpoints[0].description='Hello';},s=>{s.viewpoints[0].type='orbit';s.viewpoints[0].orbit={center:[0,1.7,0],radius:3};},s=>{s.viewpoints.push({id:'b',name:'B',position:[1,1,1],rotation:[0,0,0]});},s=>{s.entry='other';}]){
  const scene=newScene('e','E','e.sog');edit(scene);const before=structuredClone(scene);
  assert.ok(!hasUntouchedStartingView(scene));assert.ok(!frameStartingView(scene,bounds));assert.deepEqual(scene,before);
 }
});

test('replacing files frames the start only while it is the untouched default',()=>{
 const bounds={min:[0,-20,0],max:[4,-1,4]},imported=newScene('s','S','new/lod-meta.json');frameStartingView(imported,bounds);
 const job=scene=>({state:'completed',replaceSceneId:'s',expectedSource:'old.sog',name:'S',result:structuredClone(imported)});
 const project=scene=>({scenes:[scene],startScene:'s'});
 const untouched=newScene('s','S','old.sog');untouched.viewpoints[0].thumbnail='data:image/jpeg;base64,AAAA';let p=project(untouched);
 assert.equal(applySceneImport(p,job()).status,'replaced');assert.deepEqual(p.scenes[0].viewpoints[0].position,imported.viewpoints[0].position);assert.equal(p.scenes[0].viewpoints[0].thumbnail,undefined);
 const authored=newScene('s','S','old.sog');authored.viewpoints[0].position=[1,2,3];authored.viewpoints[0].thumbnail='data:image/jpeg;base64,AAAA';p=project(authored);
 assert.equal(applySceneImport(p,job()).status,'replaced');assert.deepEqual(p.scenes[0].viewpoints[0].position,[1,2,3]);assert.ok(p.scenes[0].viewpoints[0].thumbnail);
 // New files without bounds leave even an untouched view where it is.
 const plain=newScene('s','S','old.sog');p=project(plain);applySceneImport(p,{...job(),result:newScene('s','S','new.sog')});assert.deepEqual(p.scenes[0].viewpoints[0].position,[0,1.7,3]);
});
