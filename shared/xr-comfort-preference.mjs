export const xrComfortShieldLabel='VR movement comfort shield';
const preferenceKey='spark-tour-vr-comfort-shield';

export function loadXrComfortShield(){
 try{return globalThis.localStorage.getItem(preferenceKey)==='on';}
 catch{return false;}
}

export function saveXrComfortShield(enabled){
 try{globalThis.localStorage.setItem(preferenceKey,enabled?'on':'off');}
 catch{/* The live setting can still change when browser storage is unavailable. */}
}
