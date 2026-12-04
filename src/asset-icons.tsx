// The glyphs of the asset manager (issue #42). Kinds the editor's icon set has no glyph for (a picture, a video, a
// document) are drawn here, with the same paths as the design's mockup (specs/assets/src/build.mjs, marked "new").
import {Icon,type IconName} from './icons';
import {materialSymbols} from './material-symbols';
import type {AssetGroup} from '../shared/assets.mjs';

const extra={
 image:'M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h560q33 0 56.5 23.5T840-760v560q0 33-23.5 56.5T760-120H200Zm0-80h560v-560H200v560Zm40-80h480L570-480 450-320l-90-120-120 160Z',
 video:'M160-160q-33 0-56.5-23.5T80-240v-480q0-33 23.5-56.5T160-800h640q33 0 56.5 23.5T880-720v480q0 33-23.5 56.5T800-160H160Zm0-80h640v-480H160v480Zm240-80 240-160-240-160v320Z',
 doc:'M240-80q-33 0-56.5-23.5T160-160v-640q0-33 23.5-56.5T240-880h320l240 240v480q0 33-23.5 56.5T720-80H240Zm280-520v-200H240v640h480v-440H520ZM320-280h320v-80H320v80Zm0-160h320v-80H320v80Z',
};
export type AssetGlyphName=IconName|keyof typeof extra;

export function AssetGlyph({name,size=20,className=''}:{name:AssetGlyphName;size?:number;className?:string}){
 if(name in materialSymbols)return <Icon name={name as IconName} size={size} className={className}/>;
 return <svg className={`material-icon ${className}`} width={size} height={size} viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true" focusable="false"><path d={extra[name as keyof typeof extra]}/></svg>;
}

/** The icon of each group of the Assets tab (README 4.2). A custom HTML page uses `code`. */
export const groupGlyphs:Record<AssetGroup,AssetGlyphName>={scenes:'photo',objects:'view_in_ar',images:'image',sounds:'volume_up',videos:'video',docs:'doc',bgsplats:'panorama',old:'image_arrow_up'};
export const glyphFor=(group:AssetGroup,ref='')=>group==='docs'&&/\.html?(?:[?#]|$)/i.test(ref)?'code' as const
 :group==='scenes'&&/\.(?:voxel\.json|collision\.json|glb)(?:[?#]|$)/i.test(ref)?'directions_walk' as const:groupGlyphs[group];
