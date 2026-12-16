import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3,Group} from 'three';
import {ViewGeometry} from '../src/view-geometry.ts';
import {ViewNavigation,defaultViewControls,ViewControlsSchema} from '../shared/viewpoints.mjs';
import {viewFromCamera} from '../shared/view-authoring.mjs';

const base={id:'roof',name:'Roof',position:[1,2,3],rotation:[.3,.25,0]};
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,`${x} differs from ${y}`);
for(const scale of [.0001,1,1.5,539.52,10000]){
 test('view geometry in meters at scale '+scale,()=>{
  const scene=new Group(),geo=new ViewGeometry();
  scene.scale.setScalar(scale);scene.position.set(10,-1,2);scene.rotation.set(-Math.PI/2,.4,0,'YXZ');
  scene.add(geo.group);
  const frame=scene.quaternion.clone().invert();
  const view={...base,...defaultViewControls(base,'orbit',scale)};
  near(view.orbit.radius*scale,3);
  near(new Vector3(...base.position).distanceTo(new Vector3(...view.orbit.center))*scale,3);
  view.orbit.radius=1/scale;
  assert.equal(ViewControlsSchema.safeParse(view).success,true);
  geo.rebuild(view,frame,scale);
  const world=o=>o.getWorldPosition(new Vector3());
  const center=world(geo.primary()),radius=geo.handles().find(h=>h.name==='radius');
  near(world(radius).distanceTo(center),1);
  const nav=new ViewNavigation(view,frame,scale);
  const eye=scene.localToWorld(new Vector3(...nav.drag(120,30).position));
  near(eye.distanceTo(center),1);
  const updated=viewFromCamera(view,base,frame);
  near(new Vector3(...updated.orbit.center).distanceTo(new Vector3(...base.position))*scale,1);
  radius.position.copy(geo.primary().position);
  near(geo.patch(radius).orbit.radius*scale,.05);
  const slider={...base,...defaultViewControls(base,'slider',scale)};
  geo.rebuild(slider,frame,scale);
  const size=geo.handles().find(h=>h.name==='size');
  near(world(size).distanceTo(world(geo.primary())),Math.sqrt(5));
  const move=new ViewNavigation(slider,frame,scale);
  near(new Vector3(...move.drag(50,0).position).distanceTo(new Vector3(...base.position))*scale,.5);
  size.position.copy(geo.primary().position);
  for(const n of geo.patch(size).slider.bounds)near(n*scale,.05);
  geo.clear();
 });
}
test('stored radii remain positive and finite',()=>{
 for(const radius of [0,-1,NaN,Infinity])assert.equal(ViewControlsSchema.safeParse({orbit:{center:[0,0,0],radius}}).success,false);
});
