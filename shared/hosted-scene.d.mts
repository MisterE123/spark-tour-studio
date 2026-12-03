export type HostedSceneStep='address'|'https'|'format'|'answer'|'cors'|'cancelled';
export type HostedSceneFailure={ok:false;step:HostedSceneStep;message:string};
export type HostedSceneAddress={ok:true;url:string;format:'sog'|'sog-lod'};
export type HostedSceneChecked=HostedSceneAddress&{note?:string};
export declare const HOSTED_SCENE_ACCEPTS:string;
export declare function isLoopbackHost(host:string):boolean;
export declare function parseHostedSceneAddress(input:unknown):HostedSceneAddress|HostedSceneFailure;
export declare function checkHostedScene(input:unknown,options?:{fetch?:typeof fetch;timeoutMs?:number;signal?:AbortSignal}):Promise<HostedSceneChecked|HostedSceneFailure>;