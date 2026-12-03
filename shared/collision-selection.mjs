import {z} from 'zod';import {Matrix4,Quaternion,Euler,Vector3} from 'three';
const finite=z.number().finite(),vec=z.tuple([finite,finite,finite]);
export const CollisionVolumeSchema=z.object({id:z.string().regex(/^[\w-]+$/),type:z.enum(['ball','box']),operation:z.enum(['add','remove']),position:vec,rotation:vec,size:z.tuple([finite.positive(),finite.positive(),finite.positive()])});
// Voxel collision options. Detail is the voxel edge in tour metres; 'auto'
// is resolved from the size of the authored area when collision is generated
// (automaticVoxelSize in voxel-generation.mjs). Scene type picks how space
// outside the scanned surfaces is closed: 'open' fills every column up to its
// ground, 'room' fills whatever the outside of the grid can reach.
export const COLLISION_DETAILS=[.05,.1,.2,.5];
const RETIRED_OPTION_KEYS=['pageSize','surface','smoothing','wallHeight','extrudeUp','ignoreTransparent'];
// Projects saved before voxel collision carry the paged-tile and GLB options.
// Their detail was chosen for a slower generator and their opacity cutoff
// filtered single splats, where the voxel cutoff is the accumulated opacity of
// a voxel, so neither value carries over: such an object reads as the defaults.
function migrateCollisionOptions(value){
 if(!value||typeof value!=='object'||Array.isArray(value))return value;
 return RETIRED_OPTION_KEYS.some(key=>key in value)||value.detail===1?{}:value;
}
export const CollisionOptionsSchema=z.preprocess(migrateCollisionOptions,z.object({detail:z.union([z.literal('auto'),z.literal(.05),z.literal(.1),z.literal(.2),z.literal(.5)]).default('auto'),sceneType:z.enum(['open','room']).default('open'),opacityCutoff:finite.min(.01).max(.95).default(.1)}));
// The retired `format` key (paged or GLB) of older projects is dropped on parse.
export const CollisionAuthoringSchema=z.object({scope:z.enum(['selected','entire']).default('selected'),bounds:CollisionVolumeSchema.refine(v=>v.type==='box'&&v.operation==='add','Whole-scene bounds must be an additive box.').optional(),volumes:z.array(CollisionVolumeSchema).max(128).default([]),options:CollisionOptionsSchema.prefault({})});
export const sceneMatrix=t=>new Matrix4().compose(new Vector3(...t.position),new Quaternion().setFromEuler(new Euler(...t.rotation,'YXZ')),new Vector3(t.scale,t.scale,t.scale));
export function volumeMatrix(volume){const scale=volume.type==='ball'?[volume.size[0],volume.size[0],volume.size[0]]:volume.size;return new Matrix4().compose(new Vector3(...volume.position),new Quaternion().setFromEuler(new Euler(...volume.rotation,'YXZ')),new Vector3(...scale));}
export function compileSelection(volumes){const compiled=volumes.map(volume=>({inverse:volumeMatrix(volume).invert().elements,ball:volume.type==='ball',add:volume.operation==='add'}));return (x,y,z)=>{let inAdd=false,inRemove=false;for(const {inverse:m,ball,add} of compiled){const a=m[0]*x+m[4]*y+m[8]*z+m[12],b=m[1]*x+m[5]*y+m[9]*z+m[13],c=m[2]*x+m[6]*y+m[10]*z+m[14];if(ball?a*a+b*b+c*c<=1+1e-7:Math.max(Math.abs(a),Math.abs(b),Math.abs(c))<=.5+1e-7){if(add)inAdd=true;else inRemove=true;}}return inAdd&&!inRemove;};}
// Find old add-after-remove combinations that may select different space now.
// Circumscribed spheres keep this conservative even for tilted boxes.
export function orderMattered(volumes){
 const removed=[],ids=[];
 for(const volume of volumes){
  const radius=volume.type==='ball'?volume.size[0]:Math.hypot(...volume.size)/2;
  if(volume.operation==='remove'){removed.push({volume,radius});continue;}
  if(removed.some(other=>Math.hypot(...volume.position.map((value,i)=>value-other.volume.position[i]))<=(radius+other.radius)*(1+3e-7)))ids.push(volume.id);
 }
 return ids;
}
const dimOutside=(input,output,condition)=>`if (${condition}) { vec3 collision_rgb = ${input}.rgba.rgb; float collision_luma = dot(collision_rgb, vec3(0.2126, 0.7152, 0.0722)); ${output}.rgba.rgb = mix(vec3(collision_luma), collision_rgb, 0.2) * 0.5 + vec3(0.015, 0.03, 0.05); }`;
export function selectionStatements(volumes,input,output){if(!volumes.length)return [`${output} = ${input};`];const float=value=>Number(value).toExponential(9),lines=[`${output} = ${input};`,`bool collision_in_add = false;`,`bool collision_in_remove = false;`];for(let i=0;i<volumes.length;i++){const volume=volumes[i],m=volumeMatrix(volume).invert().elements,point=`collision_point_${i}`;lines.push(`vec3 ${point} = (mat4(${m.map(float).join(',')}) * vec4(${input}.center, 1.0)).xyz;`,`if (${volume.type==='ball'?`dot(${point}, ${point}) <= 1.0000001`:`max(max(abs(${point}.x),abs(${point}.y)),abs(${point}.z)) <= 0.5000001`}) collision_in_${volume.operation==='add'?'add':'remove'} = true;`);}lines.push(dimOutside(input,output,"!collision_in_add || collision_in_remove"));return lines;}
// One texture row per authored volume: four inverse-matrix columns and flags.
// Keeping shape data out of shader source avoids compilation while dragging.
export const SELECTION_TEXTURE_WIDTH=5,SELECTION_TEXTURE_HEIGHT=128;
export function selectionTextureData(volumes){
 if(volumes.length>SELECTION_TEXTURE_HEIGHT)throw Error('Selection exceeds 128 shapes.');
 const data=new Float32Array(SELECTION_TEXTURE_WIDTH*SELECTION_TEXTURE_HEIGHT*4);
 volumes.forEach((volume,index)=>{const offset=index*SELECTION_TEXTURE_WIDTH*4;data.set(volumeMatrix(volume).invert().elements,offset);data[offset+16]=volume.type==='ball'?1:0;data[offset+17]=volume.operation==='add'?1:0;});return data;
}
export function selectionTextureStatements(input,output,texture,count){return [
 `${output} = ${input};`,`bool collision_in_add = false;`,`bool collision_in_remove = false;`,
 `for (int collision_index = 0; collision_index < ${count}; ++collision_index) {`,
 `  mat4 collision_inverse = mat4(texelFetch(${texture}, ivec2(0,collision_index),0), texelFetch(${texture}, ivec2(1,collision_index),0), texelFetch(${texture}, ivec2(2,collision_index),0), texelFetch(${texture}, ivec2(3,collision_index),0));`,
 `  vec3 collision_point = (collision_inverse * vec4(${input}.center,1.0)).xyz;`,
 `  vec2 collision_flags = texelFetch(${texture},ivec2(4,collision_index),0).xy;`,
 `  bool collision_inside = collision_flags.x > 0.5 ? dot(collision_point,collision_point) <= 1.0000001 : max(max(abs(collision_point.x),abs(collision_point.y)),abs(collision_point.z)) <= 0.5000001;`,
 `  if (collision_inside) { if (collision_flags.y > 0.5) collision_in_add = true; else collision_in_remove = true; }`,`}`,
 dimOutside(input,output,`${count} > 0 && (!collision_in_add || collision_in_remove)`)
 ];}
