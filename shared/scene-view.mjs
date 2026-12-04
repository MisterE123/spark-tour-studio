// The first view of a scene, chosen from the scene's own bounds (issue #43).
//
// A scene's coordinates are used as they are: +Y is up and an unrotated
// camera looks along -Z, the same convention as the generic starting view
// [0,1.7,3]. The camera keeps that heading, stands back from the centre of the
// bounds far enough that every corner of the box is inside its field of view,
// and only tilts down when the scene is much wider than it is tall, so a flat
// scene is not seen edge-on. Nothing here reads a splat: the bounds come from
// metadata (a streamed SOG's tree bound and leaf boxes, or a single file's
// position range).

/** The camera every new scene used to get, and still gets when there are no bounds. */
export const DEFAULT_START_VIEW=Object.freeze({position:Object.freeze([0,1.7,3]),rotation:Object.freeze([0,0,0])});
/** The runtime camera's vertical field of view, in degrees. */
export const VIEW_FOV_DEGREES=65;
/** At most this share of splats, at either end of an axis, may fall outside the framed box. */
export const OUTLIER_SHARE=.01;
const MAX_PITCH=Math.PI/6;

const vector=value=>Array.isArray(value)&&value.length===3&&value.every(Number.isFinite);
/** `{min,max}` with three finite, ordered numbers each, or undefined. */
export function validBounds(bounds){
 if(!bounds||!vector(bounds.min)||!vector(bounds.max)||bounds.min.some((value,axis)=>value>bounds.max[axis]))return undefined;
 if([...bounds.min,...bounds.max].some(value=>Math.abs(value)>1e7))return undefined;
 return {min:[...bounds.min],max:[...bounds.max]};
}

/**
 * The box holding all but `share` of the splats at each end of each axis,
 * from leaf boxes that each hold `weight` splats. A leaf is only left out
 * whole, so the result always holds every leaf that is not an outlier, and
 * never reaches past `whole` (the full bound) when that is given.
 */
export function robustBounds(leaves,whole,share=OUTLIER_SHARE){
 const full=validBounds(whole);
 const boxes=(leaves||[]).filter(leaf=>validBounds(leaf)&&Number.isFinite(leaf.weight)&&leaf.weight>0);
 if(boxes.length<2)return full;
 const total=boxes.reduce((sum,leaf)=>sum+leaf.weight,0),limit=total*share,min=[0,0,0],max=[0,0,0];
 for(let axis=0;axis<3;axis++){
  const trimmed=(ordered,side)=>{let dropped=0;for(const leaf of ordered){if(dropped+leaf.weight>limit)return leaf[side][axis];dropped+=leaf.weight;}return ordered.at(-1)[side][axis];};
  min[axis]=trimmed([...boxes].sort((a,b)=>a.min[axis]-b.min[axis]),'min');
  max[axis]=trimmed([...boxes].sort((a,b)=>b.max[axis]-a.max[axis]),'max');
  if(full){min[axis]=Math.max(min[axis],full.min[axis]);max[axis]=Math.min(max[axis],full.max[axis]);}
  if(min[axis]>max[axis])return full;
 }
 return {min,max};
}

/** A streamed SOG's lod-meta.json: its leaf boxes weighted by their finest splat count, inside `tree.bound`. */
export function lodMetaBounds(meta){
 const whole=validBounds(meta?.tree?.bound);if(!whole)return undefined;
 const leaves=[],stack=[meta.tree];let visited=0;
 while(stack.length&&visited++<2_000_000){
  const node=stack.pop();if(!node||typeof node!=='object')continue;
  if(Array.isArray(node.children))for(const child of node.children)stack.push(child);
  if(!node.lods||typeof node.lods!=='object'||!validBounds(node.bound))continue;
  let weight=0;for(const range of Object.values(node.lods))if(range&&Number.isFinite(range.count))weight=Math.max(weight,range.count);
  if(weight>0)leaves.push({min:node.bound.min,max:node.bound.max,weight});
 }
 return robustBounds(leaves,whole);
}

/** A single SOG's meta.json: the position range its means are quantised in, stored as sign(v)·log(|v|+1). */
export function sogMetaBounds(meta){
 const unlog=value=>Math.sign(value)*Math.expm1(Math.abs(value));
 const mins=meta?.means?.mins,maxs=meta?.means?.maxs;
 if(!vector(mins)||!vector(maxs))return undefined;
 return validBounds({min:mins.map(unlog),max:maxs.map(unlog)});
}

const round=value=>Math.round(value*1e4)/1e4||0;
/**
 * A pose `{position,rotation}` in scene coordinates that shows the whole box,
 * or undefined without usable bounds. `aspect` is width over height; the
 * default of 1 keeps the scene in view in landscape and square windows alike.
 */
export function viewForBounds(bounds,{fov=VIEW_FOV_DEGREES,aspect=1,margin=1.15}={}){
 const box=validBounds(bounds);if(!box)return undefined;
 const size=[0,1,2].map(axis=>box.max[axis]-box.min[axis]),largest=Math.max(...size);
 // A point-sized or flat box still gets a little depth, so the camera has a distance to keep.
 const floor=Math.max(largest*.005,.05),half=size.map(value=>Math.max(value/2,floor)),centre=[0,1,2].map(axis=>(box.min[axis]+box.max[axis])/2);
 // Level for a scene at least as tall as it is wide, up to 30° down for a flat one.
 const flatness=half[1]/Math.max(half[0],half[2]),pitch=MAX_PITCH*Math.min(1,Math.max(0,1-flatness));
 const forward=[0,-Math.sin(pitch),-Math.cos(pitch)],up=[0,Math.cos(pitch),-Math.sin(pitch)],right=[1,0,0];
 const tanV=Math.tan(fov*Math.PI/360)/margin,tanH=tanV*(Number.isFinite(aspect)&&aspect>0?aspect:1);
 const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
 let distance=0,nearest=0;
 for(const sx of [-1,1])for(const sy of [-1,1])for(const sz of [-1,1]){
  const corner=[sx*half[0],sy*half[1],sz*half[2]],depth=dot(corner,forward);
  // The camera stands `distance` behind the centre: this corner is `distance + depth` in front of it.
  distance=Math.max(distance,Math.abs(dot(corner,right))/tanH-depth,Math.abs(dot(corner,up))/tanV-depth);
  nearest=Math.max(nearest,-depth);
 }
 distance=Math.max(distance,nearest+floor);
 return {position:centre.map((value,axis)=>round(value-forward[axis]*distance)),rotation:[round(-pitch),0,0]};
}

/** The first viewpoint's pose for these bounds, or the generic starting view without them. */
export function startingView(bounds){
 return viewForBounds(bounds)||{position:[...DEFAULT_START_VIEW.position],rotation:[...DEFAULT_START_VIEW.rotation]};
}

const same=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((value,index)=>value===b[index]);
const AUTHORED=['type','orbit','slider','description','audio','extendedDescription','performance','vrScale','listed','autoAnimate','animationSpeed'];
/**
 * Whether the scene still has only the viewpoint a new scene is given, where
 * it was put, with nothing the author added to it. Its automatic picture does
 * not count: the editor takes that itself.
 */
export function hasUntouchedStartingView(scene){
 const views=scene?.viewpoints;
 if(!Array.isArray(views)||views.length!==1)return false;
 const [view]=views;
 return view.id==='start'&&view.name==='Starting view'&&scene.entry===view.id&&same(view.position,DEFAULT_START_VIEW.position)&&same(view.rotation,DEFAULT_START_VIEW.rotation)&&AUTHORED.every(key=>view[key]===undefined);
}

/**
 * Frame the scene's starting view from `bounds` when it is the untouched
 * generic one. Drops its picture so the editor takes a new one from the new
 * view. Returns whether the view moved; an authored view is never changed.
 */
export function frameStartingView(scene,bounds){
 const view=viewForBounds(bounds);
 if(!view||!hasUntouchedStartingView(scene))return false;
 const start=scene.viewpoints[0];
 start.position=view.position;start.rotation=view.rotation;delete start.thumbnail;
 return true;
}

/**
 * A replacement's files bring their own framed starting view in `imported`
 * (a new scene from the importer). Give it to `scene` only when `scene` still
 * has the untouched generic view and the importer did frame one.
 */
export function adoptFramedStartingView(scene,imported){
 const view=imported?.viewpoints?.[0];
 if(!view||!vector(view.position)||!vector(view.rotation)||hasUntouchedStartingView(imported)||!hasUntouchedStartingView(scene))return false;
 const start=scene.viewpoints[0];
 start.position=[...view.position];start.rotation=[...view.rotation];delete start.thumbnail;
 return true;
}
