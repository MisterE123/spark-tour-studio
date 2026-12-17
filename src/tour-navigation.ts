import type {IconName} from './material-symbols';
import type {Mode, TourScene} from './model';

// Visitor controls share this vocabulary across the browser and headset.
export const modeOrder: readonly Mode[] = ['jumps', 'explore', 'fly'];
export function orderedModes(available: readonly Mode[] = []): Mode[] {
  return modeOrder.filter(mode => available.includes(mode));
}
/** Unlisted destinations are positions. Keep the visitor walking or flying if
 * possible. A fixed position with free look is the last allowed fallback. */
export function markerModes(available: readonly Mode[], current: Mode, preferred?: Mode): Mode[] {
  const keep = current !== 'jumps' && available.includes(current) ? current : preferred;
  const order: Mode[] = keep === 'fly' ? ['fly', 'explore', 'jumps'] : ['explore', 'fly', 'jumps'];
  return order.filter(mode => available.includes(mode));
}

/** A visitor returning to Viewpoints must never be sent back to a door marker. */
export function returnView(scene: TourScene, remembered?: string, editing = false) {
  const views = editing ? scene.viewpoints : scene.viewpoints.filter(view => view.listed !== false);
  return views.find(view => view.id === remembered) ?? views.find(view => view.id === scene.entry) ?? views[0];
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
