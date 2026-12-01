export const xrComfortShieldLabel='VR movement comfort shield';
export const stationaryDetailLabel='Stationary detail';
const comfortKey='spark-tour-vr-comfort-shield';
const detailKey='spark-tour-stationary-detail';

function loadDefaultOn(key){
 try{return globalThis.localStorage.getItem(key)!=='off';}
 catch{return true;}
}

function save(key,enabled){
 try{globalThis.localStorage.setItem(key,enabled?'on':'off');}
 catch{/* The live setting can still change when browser storage is unavailable. */}
}

export function loadXrComfortShield(){return loadDefaultOn(comfortKey);}
export function saveXrComfortShield(enabled){save(comfortKey,enabled);}
export function loadStationaryDetail(){return loadDefaultOn(detailKey);}
export function saveStationaryDetail(enabled){save(detailKey,enabled);}
