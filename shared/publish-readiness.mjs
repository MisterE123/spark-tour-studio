// Warnings before publishing (issue #44): what each scene's public card and Walk will actually get.
// Pure: the desktop reads the files (desktop/publish-readiness.cjs) and passes what it found as `files`.
import {collisionReference} from './project.mjs';
import {scenePicture} from './viewpoints.mjs';
import {isOutdatedCapture} from './stereo-preview.mjs';

const remote = ref => /^[a-z][a-z0-9+.-]*:/i.test(String(ref || '')) && !/^data:/i.test(String(ref || ''));
const isData = ref => /^data:/i.test(String(ref || ''));

/** The kind of image the first bytes are, or '' when they are not one a browser shows. */
export function imageKind(bytes) {
 const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
 const at = (offset, ...values) => values.every((value, index) => b[offset + index] === value);
 if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png';
 if (at(0, 0xff, 0xd8, 0xff)) return 'jpeg';
 if (at(0, 0x47, 0x49, 0x46, 0x38)) return 'gif';
 if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'webp';
 if (at(4, 0x66, 0x74, 0x79, 0x70) && /^(avif|avis|mif1|heic)$/.test(String.fromCharCode(...b.slice(8, 12)))) return 'avif';
 const head = new TextDecoder().decode(b.slice(0, 512)).replace(/^﻿/, '').trimStart();
 if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head)) return 'svg';
 return '';
}

/** Whether a data: address holds an image a browser can show. */
export function dataImageReadable(ref) {
 const match = /^data:(image\/[a-z0-9.+-]+)?(;[^,]*)?,(.*)$/is.exec(String(ref || ''));
 if (!match || !match[1]) return false;
 try {
  const body = match[3];
  const bytes = /;base64/i.test(match[2] || '')
   ? Uint8Array.from(atob(body.slice(0, 1024).replace(/\s+/g, '').replace(/=+$/, '').slice(0, 680)), c => c.charCodeAt(0))
   : new TextEncoder().encode(decodeURIComponent(body.slice(0, 1024)));
  return !!imageKind(bytes);
 } catch { return false; }
}

/**
 * One line per scene that needs attention.
 * @param {object} project the tour
 * @param {object} hosting the hosting settings used for publishing
 * @param {Record<string,'missing'|'moved'|'unreadable'>} files what the desktop found wrong with a local file, by reference
 * @returns {{sceneId:string,sceneName:string,topic:'picture'|'stereo'|'collision',reason:string,fallback?:'other'|'none',reference?:string,viewpointId?:string,viewpointName?:string}[]} (a stereo line with viewpointId is a view's preview)
 */
export function sceneReadiness(project, hosting = {}, files = {}) {
 const lines = [];
 for (const scene of project?.scenes || []) {
  const line = (topic, reason, more = {}) => lines.push({sceneId: scene.id, sceneName: scene.name, topic, reason, ...more});
  // The picture: what scenePicture gives visitors, then what it falls back to when that cannot be shown.
  const picture = pictureState(scene, files);
  if (picture.reason) line('picture', picture.reason, {fallback: picture.fallback, ...(picture.reference ? {reference: picture.reference} : {})});
  // The stereo preview (issue #21): only VR cards use it, and they show the flat picture without it. No preview is not a warning.
  // One captured by the first build ('outdated') is not shown either; opening the scene in Studio captures it again.
  const stereo = typeof scene.stereoThumbnail === 'string' ? scene.stereoThumbnail : '', stereoIssue = stereoState(stereo, files);
  if (stereoIssue) line('stereo', stereoIssue, isData(stereo) ? {} : {reference: stereo});
  // A view's stereo preview: the same, on the view's VR cards.
  for (const view of scene.viewpoints || []) {
   const ref = view.stereoThumbnail || '', issue = stereoState(ref, files);
   if (issue) line('stereo', issue, {viewpointId: view.id, viewpointName: view.name, ...(isData(ref) ? {} : {reference: ref})});
  }
  // Collision: only a scene with Walk loses anything.
  if (!scene.modes?.includes('explore')) continue;
  const collider = collisionReference(scene.collider || '', hosting);
  if (!collider) { line('collision', 'none'); continue; }
  if (remote(collider)) continue;
  if (files[collider]) { line('collision', files[collider] === 'unreadable' ? 'unreadable' : 'missing', {reference: collider}); continue; }
  if (!/\.voxel\.json(?:[?#]|$)/i.test(collider)) line('collision', 'old-kind', {reference: collider});
 }
 return lines;
}

// What is wrong with a picture visitors would get, or '' when it can be shown. A remote address is not checked here.
// A view's picture that is a file path is never carried into the export (only data: pictures are): an old form.
function pictureProblem(scene, ref, files) {
 const custom = ref === scene.thumbnail && (scene.thumbnailMode === 'custom' || !scene.thumbnailMode);
 if (isData(ref)) return dataImageReadable(ref) ? '' : 'unreadable';
 if (remote(ref)) return '';
 if (!custom) return 'moved';
 return files[ref] || '';
}
// What is wrong with a stereo preview, or ''. It is a file Studio saved into media/ (never a view's picture), so a
// missing file is 'missing' or 'moved' as the desktop found it. A remote address is not checked here.
function stereoProblem(ref, files) {
 if (isData(ref)) return dataImageReadable(ref) ? '' : 'unreadable';
 if (remote(ref)) return '';
 return files[ref] || '';
}
// stereoProblem, else 'outdated' for a pair captured by the first build (isOutdatedCapture), else ''. Never blocking.
function stereoState(ref, files) {
 if (!ref) return '';
 return stereoProblem(ref, files) || (isOutdatedCapture(ref) ? 'outdated' : '');
}
// The scene with every picture that cannot be shown left out, in the order scenePicture tries them, and the first problem.
function shownPicture(scene, files) {
 const copy = structuredClone(scene);
 let first = null;
 for (let guard = 0; guard <= (copy.viewpoints?.length || 0) + 1; guard++) {
  const ref = scenePicture(copy);
  if (!ref) break;
  const problem = pictureProblem(copy, ref, files);
  if (!problem) return {scene: copy, picture: ref, first};
  first ??= {reason: problem, reference: isData(ref) ? '' : ref};
  if (ref === copy.thumbnail) copy.thumbnail = '';
  for (const view of copy.viewpoints || []) if (view.thumbnail === ref) delete view.thumbnail;
 }
 return {scene: copy, picture: '', first};
}
function pictureState(scene, files) {
 if (!scenePicture(scene)) return {reason: 'none', fallback: 'none'};
 const shown = shownPicture(scene, files);
 if (!shown.first) return {};
 return {reason: shown.first.reason, fallback: shown.picture ? 'other' : 'none', ...(shown.first.reference ? {reference: shown.first.reference} : {})};
}

/**
 * The tour as it is published with these warnings: a scene picture that cannot be shown is left out (its card shows
 * the next picture, or none), a stereo preview that cannot be shown is left out (VR cards show the flat picture), and a collision file that is missing, unreadable or of an older kind the viewer does not
 * walk on is left out, with Walk, which needs it.
 * The project passed in is not changed.
 */
export function publishedWithout(project, hosting = {}, files = {}) {
 const copy = structuredClone(project);
 copy.scenes = copy.scenes.map(scene => {
  const next = shownPicture(scene, files).scene;
  // A stereo preview that cannot be shown is left out: VR cards show the flat picture.
  if (next.stereoThumbnail !== undefined && (!next.stereoThumbnail || stereoProblem(next.stereoThumbnail, files))) delete next.stereoThumbnail;
  for (const view of next.viewpoints || []) if (view.stereoThumbnail !== undefined && (!view.stereoThumbnail || stereoProblem(view.stereoThumbnail, files))) delete view.stereoThumbnail;
  const collider = collisionReference(scene.collider || '', hosting);
  if (collider && files[collider]) next.collider = '';
  // An older collision (GLB or paged .collision.json) is not walked on by the viewer: it is not shipped as if it worked.
  else if (collider && !remote(collider) && !/\.voxel\.json(?:[?#]|$)/i.test(collider)) next.collider = '';
  // Walk without collision is off for visitors anyway; the published copy says so, so the tour still validates.
  if (!next.collider && next.modes?.includes('explore')) {
   next.modes = next.modes.filter(mode => mode !== 'explore');
   if (!next.modes.length) next.modes = ['jumps'];
  }
  return next;
 });
 return copy;
}
