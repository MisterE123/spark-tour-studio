// Pure geometry for the collision area: ground outlines, frames, handles,
// names and new shapes. Everything is in world coordinates. Boxes may be
// turned in any direction. Drawing, the DOM and the runtime stay elsewhere.
import {Euler,Matrix4,Quaternion,Vector3} from 'three';
import {compileSelection,sceneMatrix,volumeMatrix} from './collision-selection.mjs';
import {selectionWorldBounds} from './voxel-generation.mjs';

const BOX_EDGES=[];
for(let a=0;a<8;a++)for(const bit of [1,2,4])if(!(a&bit))BOX_EDGES.push([a,a|bit]);

const tmp=new Vector3();

const clamp=(value,lo,hi)=>Math.min(hi,Math.max(lo,value));

const worldOf=(volume,transform)=>sceneMatrix(transform).multiply(volumeMatrix(volume));

const worldQuat=(volume,transform)=>new Quaternion().setFromEuler(new Euler(...transform.rotation,'YXZ'))
 .multiply(new Quaternion().setFromEuler(new Euler(...volume.rotation,'YXZ')));

const worldCentre=(volume,transform)=>new Vector3(...volume.position).applyMatrix4(sceneMatrix(transform));

const worldRadius=(volume,transform)=>volume.size[0]*transform.scale;

const corners=(volume,transform)=>{
 const m=worldOf(volume,transform);
 return Array.from({length:8},(_,i)=>new Vector3(i&1?.5:-.5,i&2?.5:-.5,i&4?.5:-.5).applyMatrix4(m));
};

const faceCorners=(axis,sign)=>{
 const bit=1<<axis,others=[0,1,2].filter(v=>v!==axis).map(v=>1<<v),base=sign>0?bit:0;
 return [base,base|others[0],base|others[0]|others[1],base|others[1]];
};

const cross=(a,b,level)=>a.clone().lerp(b,(level-a.y)/(b.y-a.y));

const metreLabel=value=>{
 const rounded=value<10?Math.round(value*10)/10:Math.round(value);
 return value<10?rounded.toFixed(1):String(rounded);
};

const cutLevel=(low,high,level)=>{
 const inset=Math.min(.01,(high-low)/4);
 return clamp(level,low+inset,high-inset);
};

function boxReach(volume,transform,level){
 const c=corners(volume,transform),ys=c.map(p=>p.y),low=Math.min(...ys),high=Math.max(...ys);
 if(level==null||low>level+1e-9||high<level-1e-9)return {corners:c,low,high,grounded:false,level};
 return {corners:c,low,high,grounded:true,level:cutLevel(low,high,level)};
}

/**
 * The walking-start view, whether its position is inside the area, and the
 * view the generator would start from (`viewpointSeed`), or `undefined`.
 */
export function walkingStart(scene,volumes){
 const views=scene.viewpoints||[];
 const view=views.find(item=>item.id===scene.walkStart);
 const selected=compileSelection(volumes);
 const inside=!!view&&selected(...view.position);
 // Same view order as viewpointSeed, without needing a capsule.
 const ordered=[view,views.find(item=>item.id===scene.entry),...views].filter(Boolean);
 const seedView=ordered.find(item=>selected(...item.position));
 return {view,inside,seedView};
}

/**
 * World height of the feet at the seed view (eye height minus the walking
 * capsule's height), or `null` when no view is inside the area.
 */
export function groundLevel(scene,volumes,capsule){
 const {seedView}=walkingStart(scene,volumes);
 if(!seedView)return null;
 const eye=new Vector3(...seedView.position).applyMatrix4(sceneMatrix(scene.transform));
 return eye.y-capsule.height;
}

/**
 * The closed polygon where a shape crosses `level`. When the shape does not
 * reach `level`, or `level` is `null`, the box's downward face or the ball's
 * level great circle, with `grounded:false`. A box whose lowest point is
 * exactly at `level` counts as grounded and is cut 1 cm higher.
 */
export function floorOutline(volume,transform,level){
 if(volume.type==='ball'){
  const centre=worldCentre(volume,transform),r=worldRadius(volume,transform);
  const reaches=level!=null&&Math.abs(level-centre.y)<r-1e-12;
  const radius=reaches?Math.sqrt(Math.max(0,r*r-(level-centre.y)**2)):r;
  const y=reaches?level:centre.y;
  const count=Math.max(48,Math.min(192,Math.round(radius*6)));
  const mid=new Vector3(centre.x,y,centre.z);
  const points=Array.from({length:count},(_,i)=>new Vector3(
   mid.x+Math.cos(i/count*Math.PI*2)*radius,y,mid.z+Math.sin(i/count*Math.PI*2)*radius
  ));
  return {points,centre:mid,grounded:reaches};
 }
 const reach=boxReach(volume,transform,level);
 let points;
 if(reach.grounded){
  const hits=[];
  for(const [a,b] of BOX_EDGES){
   const p=reach.corners[a],q=reach.corners[b];
   if((p.y-reach.level)*(q.y-reach.level)<0)hits.push(cross(p,q,reach.level));
  }
  points=hits;
 }else{
  let best=[1,-1],lowest=Infinity;
  const q=worldQuat(volume,transform);
  for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){
   const n=new Vector3().setComponent(axis,sign).applyQuaternion(q);
   if(n.y<lowest){lowest=n.y;best=[axis,sign];}
  }
  points=faceCorners(...best).map(i=>reach.corners[i].clone());
 }
 const centre=points.reduce((sum,p)=>sum.add(p.clone()),new Vector3()).divideScalar(Math.max(points.length,1));
 if(reach.grounded)points.sort((p,q)=>Math.atan2(p.z-centre.z,p.x-centre.x)-Math.atan2(q.z-centre.z,q.x-centre.x));
 return {points,centre,grounded:reach.grounded};
}

/**
 * Split an outline into the parts that are the edge of the area and the parts
 * that change nothing. `inArea` takes world coordinates. Each side is cut into
 * pieces no longer than `size / 90`. A piece is `edge` when `inArea` differs
 * `0.002 × size` either side of its middle (never less than 2 cm).
 */
export function classifyOutline(outline,inArea,size){
 const edge=[],inner=[],step=size/90,epsilon=Math.max(.02,size*.002);
 for(let i=0;i<outline.points.length;i++){
  const a=outline.points[i],b=outline.points[(i+1)%outline.points.length],length=a.distanceTo(b);
  if(length<1e-9)continue;
  const pieces=Math.max(1,Math.ceil(length/step));
  const out=new Vector3(b.z-a.z,0,a.x-b.x);
  if(out.lengthSq()<1e-16)continue;
  out.normalize();
  if(out.dot(tmp.subVectors(a,outline.centre))<0)out.negate();
  for(let k=0;k<pieces;k++){
   const p=a.clone().lerp(b,k/pieces),q=a.clone().lerp(b,(k+1)/pieces),m=p.clone().lerp(q,.5);
   const isEdge=inArea(m.x+out.x*epsilon,m.y,m.z+out.z*epsilon)!==inArea(m.x-out.x*epsilon,m.y,m.z-out.z*epsilon);
   (isEdge?edge:inner).push([p,q]);
  }
 }
 return {edge,inner};
}

function clipAbove(a,b,level){
 if(a.y<level&&b.y<level)return null;
 if(a.y>=level&&b.y>=level)return [a.clone(),b.clone()];
 const cut=cross(a,b,level);
 return a.y<level?[cut,b.clone()]:[a.clone(),cut];
}

/**
 * A box's 12 edges, or a ball's two upright great circles, each cut off below
 * `level` when the shape is grounded.
 */
export function frameSegments(volume,transform,level){
 const grounded=volume.type==='ball'
  ?level!=null&&Math.abs(level-worldCentre(volume,transform).y)<worldRadius(volume,transform)-1e-12
  :boxReach(volume,transform,level).grounded;
 const out=[],keep=(a,b)=>{
  if(!grounded||level==null){out.push([a.clone(),b.clone()]);return;}
  const clipped=clipAbove(a,b,level);if(clipped)out.push(clipped);
 };
 if(volume.type==='box'){
  const c=corners(volume,transform);
  for(const [a,b] of BOX_EDGES)keep(c[a],c[b]);
  return out;
 }
 const centre=worldCentre(volume,transform),r=worldRadius(volume,transform),n=96;
 for(const plane of [0,1])for(let i=0;i<n;i++){
  const point=k=>{
   const angle=k/n*Math.PI*2,h=Math.cos(angle)*r;
   return new Vector3(centre.x+(plane?0:h),centre.y+Math.sin(angle)*r,centre.z+(plane?h:0));
  };
  keep(point(i),point(i+1));
 }
 return out;
}

/**
 * Handle positions. A box returns six `{axis, sign, position, normal}`. A wall
 * that crosses `level` has its handle on its own ground segment, at the point
 * nearest `focus`, a tenth of the segment's length from its ends. A wall that
 * does not has it on the wall at the point nearest `focus`, kept within the
 * middle 80 % of the wall. A ball returns one `{position}` on its outline
 * towards `focus`.
 */
export function handlePlacement(volume,transform,level,focus){
 const look=focus instanceof Vector3?focus:new Vector3(...focus);
 if(volume.type==='ball'){
  const outline=floorOutline(volume,transform,level);
  const direction=new Vector3(look.x-outline.centre.x,0,look.z-outline.centre.z);
  if(direction.lengthSq()<1e-8)direction.set(1,0,0);
  direction.normalize();
  const radius=outline.points[0].distanceTo(outline.centre);
  return [{position:outline.centre.clone().addScaledVector(direction,radius)}];
 }
 const reach=boxReach(volume,transform,level),c=reach.corners,m=worldOf(volume,transform),inverse=m.clone().invert();
 const handles=[];
 for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){
  const face=faceCorners(axis,sign).map(i=>c[i]),hits=[];
  if(reach.grounded)for(let i=0;i<4;i++){
   const a=face[i],b=face[(i+1)%4];
   if((a.y-reach.level)*(b.y-reach.level)<0)hits.push(cross(a,b,reach.level));
  }
  let position;
  if(hits.length>=2){
   // Nearest point on the wall's ground segments, kept a tenth in from the ends.
   let best=null,bestDist=Infinity;
   for(let i=0;i<hits.length;i++)for(let j=i+1;j<hits.length;j++){
    const a=hits[i],b=hits[j],ab=b.clone().sub(a),lenSq=ab.lengthSq();
    if(lenSq<1e-16)continue;
    const t=clamp(look.clone().sub(a).dot(ab)/lenSq,.1,.9);
    const p=a.clone().addScaledVector(ab,t),d=p.distanceToSquared(look);
    if(d<bestDist){bestDist=d;best=p;}
  }
   position=best;
  }
  if(!position){
   // Nearest point on the wall, in the middle 80 % of both face axes.
   const local=look.clone().applyMatrix4(inverse);
   const u=(axis+1)%3,v=(axis+2)%3;
   local.setComponent(u,clamp(local.getComponent(u),-.4,.4));
   local.setComponent(v,clamp(local.getComponent(v),-.4,.4));
   local.setComponent(axis,sign*.5);
   position=local.applyMatrix4(m);
  }
  const normal=new Vector3().setComponent(axis,sign).applyQuaternion(worldQuat(volume,transform)).normalize();
  handles.push({axis,sign,position,normal});
 }
 return handles;
}

/**
 * `Box · 37 × 25 m` from the box's two longest sides in world metres
 * (rounded; one decimal under 10 m), or `Ball · 14 m across`.
 */
export function shapeName(volume,scale){
 if(volume.type==='ball')return `Ball · ${metreLabel(volume.size[0]*2*scale)} m across`;
 const [a,b]=[...volume.size].map(side=>side*scale).sort((p,q)=>q-p);
 return `Box · ${metreLabel(a)} × ${metreLabel(b)} m`;
}

/** Widest horizontal side of `selectionWorldBounds`, in world metres. */
export function areaAcross(volumes,transform){
 const {min,max}=selectionWorldBounds(volumes,transform);
 return Math.max(max[0]-min[0],max[2]-min[2]);
}

/**
 * A shape standing on `point` (scene-local), reaching 1 m (world) below it,
 * `clamp(distance × 0.3, 2, 120)` world metres across. A box is
 * `max(4, 0.4 × width)` high and upright in the world. A ball has half that
 * width as radius and its centre on the ground.
 */
export function newShape(type,operation,point,distance,transform,id){
 const width=clamp(distance*.3,2,120),scale=transform.scale,scene=sceneMatrix(transform);
 const pointWorld=new Vector3(...point).applyMatrix4(scene);
 if(type==='ball'){
  const radius=width/2/scale;
  return {id,type:'ball',operation,position:[...point],rotation:[0,0,0],size:[radius,radius,radius]};
 }
 const height=Math.max(4,.4*width);
 const size=[width/scale,height/scale,width/scale];
 const rotation=new Euler().setFromQuaternion(
  new Quaternion().setFromEuler(new Euler(...transform.rotation,'YXZ')).invert(),
  'YXZ'
 );
 const centre=new Vector3(pointWorld.x,pointWorld.y-1+height/2,pointWorld.z).applyMatrix4(scene.clone().invert());
 return {id,type:'box',operation,position:centre.toArray(),rotation:[rotation.x,rotation.y,rotation.z],size};
}

/**
 * A copy moved a quarter of its largest side along `right` (world, levelled).
 */
export function duplicateOffset(volume,transform,right){
 const scale=transform.scale;
 const extent=(volume.type==='ball'?volume.size[0]*2:Math.max(...volume.size))*scale;
 const direction=right instanceof Vector3?right.clone():new Vector3(...right);
 direction.y=0;
 if(direction.lengthSq()<1e-16)direction.set(1,0,0);
 direction.normalize();
 const scene=sceneMatrix(transform);
 const world=worldCentre(volume,transform).addScaledVector(direction,extent/4);
 return {...volume,position:world.applyMatrix4(scene.invert()).toArray()};
}

/**
 * Where a camera has to stand to see every shape of the area, `volumes` in scene coordinates. The view
 * encloses the box round all shapes (left-out ones included) in a sphere, so a box tilted in any direction fits
 * too. `fov` is the camera's vertical field in radians; `direction` is the way it looks now (ignored when
 * `above` is true, which looks straight down). Returns world `{position, target, distance}`.
 */
export function frameArea(volumes,transform,{fov,aspect,direction,above=false,margin=1.1}){
 const {min,max}=selectionWorldBounds(volumes.map(volume=>({...volume,operation:'add'})),transform);
 const target=new Vector3((min[0]+max[0])/2,(min[1]+max[1])/2,(min[2]+max[2])/2);
 const radius=Math.hypot(max[0]-min[0],max[1]-min[1],max[2]-min[2])/2;
 const half=Math.min(fov/2,Math.atan(Math.tan(fov/2)*aspect));
 const distance=Math.max(radius*margin/Math.sin(half),1);
 const look=above?new Vector3(0,-1,0):(direction?(direction instanceof Vector3?direction.clone():new Vector3(...direction)):new Vector3());
 if(look.lengthSq()<1e-12)look.set(0,-.5,-1);
 look.normalize();
 return {position:target.clone().addScaledVector(look,-distance),target,distance};
}
