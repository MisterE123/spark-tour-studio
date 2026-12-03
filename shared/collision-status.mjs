// What the Collision panel says about a scene's collision: one status and the
// warnings under it. Pure: the panel passes in what it can see (the scene, the
// project's navigation settings, the runtime's state, the job's snapshot) and
// shows what comes back. Wording is README section 5 of specs/collision/panel.
import {CollisionAuthoringSchema} from './collision-selection.mjs';
import {OLD_COLLISION_MESSAGE} from './voxel-collision-load.mjs';
import {LARGE_VOXEL_FILE_BYTES,bytesLabel,collisionChanges,collisionFacts,largeFileWarning,selectionVolumes,voxelSizeLabel} from './voxel-generation.mjs';
import {walkingStart} from './collision-outline.mjs';

const WHERE_TO_TURN_OFF='turn Walk off in Scene → Navigation & starts.';

/** The shapes of the area as the next generation would read them, or none. */
function areaShapes(scene){
 let authoring;try{authoring=CollisionAuthoringSchema.parse(scene.collisionAuthoring||{});}catch{return [];}
 try{return selectionVolumes(authoring);}catch{return authoring.scope==='entire'?(authoring.bounds?[authoring.bounds]:[]):authoring.volumes;}
}

/**
 * @param {object} input
 * @param {object} input.scene Modes, walking start, views, authoring, transform.
 * @param {object} [input.navigation] The project's navigation settings.
 * @param {'none'|'loading'|'ready'|'stale'|'failed'} input.collisionState The runtime's.
 * @param {string} [input.collisionMessage] The runtime's.
 * @param {{voxelSize:number,bytes:{json:number,bin:number},studio?:object}} [input.collisionInfo] The runtime's `collisionInfo`.
 * @param {{working?:boolean,sceneId?:string,sceneName?:string,warnings?:string[],seconds?:number|null}} [input.job] The generation job's snapshot.
 * @param {boolean} [input.canStand] Whether there is somewhere to stand at the walking start; undefined when not known.
 * @returns {{state:string,title:string,text:string,warnings:{id:string,text:string,link?:'scene'|'views'}[]}}
 */
export function collisionStatus({scene,navigation,collisionState,collisionMessage='',collisionInfo,job,canStand}){
 const status=statusOf({scene,navigation,collisionState,collisionMessage,collisionInfo,job});
 return {...status,warnings:warningsOf({scene,collisionState,collisionMessage,collisionInfo,job,canStand})};
}

function statusOf({scene,navigation,collisionState,collisionMessage,collisionInfo,job}){
 if(job?.working){
  if(job.sceneId===scene.id)return {state:'running',title:'Generating collision…',text:'You can keep working in other scenes.'};
  return {state:'running-other',title:`Generating collision for ${job.sceneName||'another scene'}`,text:''};
 }
 switch(collisionState){
  case 'loading':return {state:'loading',title:'Loading collision…',text:''};
  case 'failed':return {state:'failed',title:'Collision could not be loaded',text:collisionMessage};
  case 'stale':return {state:'stale',title:'Collision is not in use',text:collisionMessage};
  case 'ready':break;
  default:
   if(collisionMessage===OLD_COLLISION_MESSAGE)return {state:'old',title:'Collision is not in use',text:OLD_COLLISION_MESSAGE};
   return {state:'none',title:'No collision yet',text:'Mark where visitors may go, then generate.'};
 }
 const facts=collisionInfo?collisionFacts(collisionInfo):'';
 const changes=collisionChanges(collisionInfo?.studio,scene,navigation);
 if(changes.area)return {state:'changed',title:'The area changed since collision was generated',text:`Visitors get the earlier collision (${facts}) until you generate again.`};
 if(changes.settings)return {state:'changed-settings',title:'The settings changed since collision was generated',text:`Visitors get the earlier collision (${facts}) until you generate again.`};
 // The time is known only to the run that made it, in this session.
 const automatic=collisionInfo?.studio?.options?.detail==='auto',seconds=job?.sceneId===scene.id?job?.seconds:null;
 const size=collisionInfo?`${voxelSizeLabel(collisionInfo.voxelSize)} voxels${automatic?' (automatic)':''} · ${bytesLabel((collisionInfo.bytes?.json||0)+(collisionInfo.bytes?.bin||0))}`:'';
 return {state:'ready',title:'Collision is ready',text:seconds!=null?`${size} · ${Math.max(1,Math.round(seconds))} s`:size};
}

function warningsOf({scene,collisionState,collisionMessage,collisionInfo,job,canStand}){
 const warnings=[],modes=scene.modes||[],walk=modes.includes('explore'),fly=modes.includes('fly');
 const volumes=areaShapes(scene),hasShapes=volumes.length>0,inUse=collisionState==='ready';
 const start=hasShapes||walk?walkingStart(scene,volumes):undefined;
 if(walk&&!inUse&&collisionState!=='loading'){
  const again=collisionState==='stale'||collisionState==='failed'||collisionMessage===OLD_COLLISION_MESSAGE;
  warnings.push({id:'walk-needs-collision',text:`Walk is on for visitors, but they cannot walk until collision is generated${again?' again':''}. Generate it below, or ${WHERE_TO_TURN_OFF}`,link:'scene'});
 }
 const name=start?.view?.name;
 if(walk&&hasShapes&&start.view&&!start.inside)warnings.push({id:'walking-start-outside',text:`The walking start “${name}” is outside the walkable area, so visitors cannot start walking there. Extend the area, or choose another walking start in Scene → Navigation & starts.`,link:'scene'});
 if(walk&&inUse&&start?.view&&start.inside&&canStand===false)warnings.push({id:'nowhere-to-stand',text:`Visitors cannot stand at the walking start “${name}”: the collision has no floor there, or too little headroom. Move that view, or choose another walking start in Scene → Navigation & starts.`,link:'scene'});
 if((walk||fly)&&hasShapes&&!start.seedView)warnings.push({id:'no-view-inside',text:'No view is inside the walkable area, so visitors have nowhere to start walking or flying. Extend the area, or add a view inside it in the View tab.',link:'views'});
 // The generator's own sentences. The large-file one is worked out again from the file after reopening.
 const own=job?.sceneId===scene.id?[...(job.warnings||[])]:[];
 if(collisionInfo&&collisionInfo.bytes?.bin>LARGE_VOXEL_FILE_BYTES){const large=largeFileWarning(collisionInfo.bytes.bin);if(!own.includes(large))own.unshift(large);}
 own.forEach((text,index)=>warnings.push({id:`generator-${index}`,text}));
 return warnings;
}
