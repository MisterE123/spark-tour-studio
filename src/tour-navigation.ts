import type {IconName} from './material-symbols';
import type {Mode} from './model';

// Visitor controls share this vocabulary across the browser and headset.
export const modeOrder: readonly Mode[] = ['jumps', 'explore', 'fly'];
export function orderedModes(available: readonly Mode[] = []): Mode[] {
  return modeOrder.filter(mode => available.includes(mode));
}
export const modeName: Record<Mode, string> = {jumps: 'Viewpoints', fly: 'Free fly', explore: 'Walk'};
export const modeIcon: Record<Mode, IconName> = {jumps: 'photo', fly: 'drone', explore: 'directions_walk'};
export const tourSections = {
  move: 'Movement',
  scenes: 'Scenes',
  views: 'Viewpoints',
  options: 'Settings',
} as const;

/** Captured viewpoints carry embedded image URLs; custom scene covers can be project paths. */
export function tourThumbnailUrl(reference:string|undefined,base:string):string {
 if(!reference)return '';
 try{return new URL(reference,base).href;}catch{return '';}
}
