export type AssetGroup='scenes'|'objects'|'images'|'sounds'|'videos'|'docs'|'bgsplats'|'old';
/** What kind of place uses an asset; `node` says which rich-text part (an image, or a link mark). */
export type AssetPlaceKind='branding'|'cover'|'background-splat'|'background-panorama'|'scene-picture'|'scene-stereo'|'view-stereo'|'scene-sound'|'view-sound'|'view-text'|'object'|'html'|'block'|'block-text'|'scene-splat'|'scene-collision';
export type AssetPlace={
 /** Stable: `branding:{logo|favicon|socialImage}`, `cover`, `scene:{scene}:{background|picture|stereo|sound}`,
  * `view:{scene}:{view}:sound`, `view:{scene}:{view}:text:{n}`, `page:{page}:{object|html}`, `page:{page}:block:{i}`,
  * `page:{page}:block:{i}:text:{n}`; a scene's own files (the Assets tab's Scene files): `scene:{scene}:source|collider`. */
 key:string;
 kind:AssetPlaceKind;
 /** The field that holds the reference: `logo`, `cover`, `thumbnail`, `stereoThumbnail`, `background.source`, `audio.source`, `objectSog`, `html`, `url`, `richText`, `extendedDescription.richText`. */
 field:string;
 sceneId?:string;
 /** For page places: the first bubble that opens the page (absent when only a link reaches it). */
 bubbleId?:string;
 pageId?:string;
 viewpointId?:string;
 blockIndex?:number;
 blockType?:'image'|'link'|'embed';
 node?:'image'|'link';
};
export type AssetEntry={ref:string;group:AssetGroup;web:boolean;places:AssetPlace[]};
export type SceneFile={sceneId:string;ref:string;field:'source'|'collider';web:boolean};
type HostingLike={assetBaseUrl?:string;collisionBaseUrl?:string;sceneUrls?:Record<string,string>};
// Structural, so both src/model.ts's Project and plain test fixtures fit.
type ProjectLike={assetNames?:Record<string,string>;scenes:any[];pages:any[];cover:string;branding?:any};

export declare const ASSET_GROUPS:readonly AssetGroup[];
export declare const PLAIN_BACKGROUND:{type:'solid';color:string};
export declare function assetGroup(ref:string,kind?:AssetPlaceKind|''):AssetGroup;
export declare function assetPlaces(project:ProjectLike,hosting?:HostingLike):AssetEntry[];
export declare function sceneFiles(project:ProjectLike,hosting?:HostingLike):SceneFile[];
export declare function replaceReference(project:ProjectLike,hosting:HostingLike|undefined,oldRef:string,newRef:string):number;
export declare function removeReference(project:ProjectLike,ref:string,hosting?:HostingLike):AssetPlace[];
export declare function defaultAssetName(ref:string):string;
export declare function assetName(project:ProjectLike,ref:string):string;
export declare function setAssetName(project:ProjectLike,ref:string,name:string):string;
export declare function listedNames(project:ProjectLike,items:readonly {ref:string;group:AssetGroup}[]):Map<string,string>;
export declare function nameClash(project:ProjectLike,ref:string,name:string,items?:readonly {ref:string;group:AssetGroup}[]):string;
