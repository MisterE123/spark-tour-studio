// What the desktop (desktop/main.cjs, preload.cjs) answers, in the shapes of publish-model.ts that the publish panel reads.
// Pure functions with type-only imports, so tests/editor-publish-map.test.mjs runs them under Node without Electron.
import type {PublishDestinationId, PublishFolderCheck, PublishNameCheck, PublishProgress, PublishStatus, PublishStep, PublishedVersion} from './publish-model';

export type DesktopStep = 'checking' | 'building' | 'uploading' | 'confirming' | 'waiting' | 'finished';
// The run controller's event: a step, a line of text for logs, and, from Cloudflare, a structured part:
// stage ('storage' | 'site' | 'online'), files sent of total, and the seconds Cloudflare asked Studio to wait.
export interface DesktopProgress {step: DesktopStep; text?: string; canStop?: boolean; stage?: 'storage' | 'site' | 'online'; sent?: number; total?: number; waitSeconds?: number}
export interface DesktopProblem {code: string; values?: Record<string, unknown>; technical?: string}
export interface DesktopCheck {
  availability?: 'free' | 'empty' | 'this-tour'; private?: boolean; git?: PublishFolderCheck['tracked']; problems?: DesktopProblem[];
  // Cloudflare (desktop/publish-methods/cloudflare.cjs checkSetup) answers in the panel's own shape.
  state?: PublishNameCheck['state']; address?: string; account?: string; needsAccountAddress?: boolean; studioTour?: boolean;
}
export interface DesktopVersion {id: string; publishedAt: string; fingerprint?: string; source?: PublishedVersion['source']; newest?: boolean; live?: boolean; title?: string}
export type DesktopVersions = {kept: boolean; versions?: DesktopVersion[]} | DesktopVersion[];
export interface DesktopEstimate {bytes: number; files: number; largeFiles?: {path: string; bytes: number}[]}
export interface DesktopStorage {count: number; bytes: number; files?: {path: string; bytes: number}[]}

// The steps each destination goes through, in order (README 5.2 step 6 for Cloudflare, K4).
export const publishSteps: Record<PublishDestinationId, PublishStep[]> = {
  local: ['checking', 'building', 'writing', 'verifying'],
  github: ['checking', 'building', 'sending', 'verifying', 'waiting-for-web-page'],
  cloudflare: ['checking', 'building', 'sending-scene-files', 'sending', 'waiting-for-web-page', 'verifying'],
};

/** One desktop progress event as the panel's PublishProgress, or null for an event it does not show. Reads fields, never the text. */
export function progressFrom(destination: PublishDestinationId, event: DesktopProgress): PublishProgress | null {
  let step: PublishStep;
  if (event?.step === 'checking' || event?.step === 'building') step = event.step;
  else if (event?.step === 'uploading') step = destination === 'local' ? 'writing' : event.stage === 'storage' ? 'sending-scene-files' : 'sending';
  else if (event?.step === 'confirming') step = event.stage === 'online' ? 'waiting-for-web-page' : 'verifying';
  // GitHub's web page (main's P): waiting for GitHub to show it.
  else if (event?.step === 'waiting') step = 'waiting-for-web-page';
  else if (event?.step === 'finished') step = 'verifying';
  else return null;
  const list = publishSteps[destination];
  const progress: PublishProgress = {step, index: list.indexOf(step) + 1, of: list.length};
  if (typeof event.canStop === 'boolean') progress.canStop = event.canStop;
  if (Number.isFinite(event.sent) && Number.isFinite(event.total)) { progress.sentFiles = event.sent; progress.totalFiles = event.total; }
  if (Number.isFinite(event.waitSeconds) && event.waitSeconds! > 0) progress.waitSeconds = event.waitSeconds;
  return progress;
}

/** The desktop's {kept, versions} (one shape for every destination) as the panel's list, or {kept: false}. */
export function versionsFrom(found: DesktopVersions | null | undefined): PublishedVersion[] | {kept: false} {
  if (!found) return {kept: false};
  const list = Array.isArray(found) ? found : found.kept === false ? null : found.versions ?? [];
  if (!list) return {kept: false};
  return list.filter(v => v && typeof v.id === 'string' && v.id).map((v, index) => ({
    id: v.id, publishedAt: String(v.publishedAt ?? ''), newest: index === 0,
    // A version Studio published carries the project's fingerprint; Studio cannot tell which project version it was.
    source: v.source && typeof v.source === 'object' && 'kind' in v.source ? v.source : v.fingerprint ? {kind: 'studio'} : {kind: 'outside-studio'},
  }));
}

/** The desktop's setup check as the panel's check for that destination. Cloudflare problems reject: the panel keeps its last check. */
export function setupCheckFrom(destination: PublishDestinationId, checked: DesktopCheck): PublishFolderCheck | PublishNameCheck {
  const fail = checked.problems?.[0];
  if (destination === 'local') {
    const state = checked.availability === 'this-tour' ? 'this-tour' : checked.availability === 'empty' ? 'empty' : fail?.code === 'file-in-the-way' ? 'other-files' : /inside the project/i.test(fail?.technical ?? '') ? 'inside-project' : 'not-writable';
    return {state, tracked: checked.git ?? 'plain'};
  }
  if (destination === 'cloudflare') {
    if (!checked.state) throw Object.assign(new Error(fail?.technical || 'The name could not be checked.'), {code: fail?.code ?? 'no-answer'});
    const out: PublishNameCheck = {state: checked.state};
    if (checked.address) out.address = checked.address;
    if (checked.account) out.account = checked.account;
    if (checked.needsAccountAddress) out.needsAccountAddress = true;
    if (checked.studioTour) out.studioTour = true;
    return out;
  }
  const state = checked.availability === 'this-tour' ? 'holds-this-tour' : checked.availability ? 'free' : fail?.code === 'file-in-the-way' ? 'holds-something-else' : 'not-allowed';
  return {state, private: checked.private};
}

/**
 * The tour's size for the Cloudflare guide and name screen (README 5.5 K41, 5.2 step 5 K3a/K3b): the estimate before
 * publishing, with the files over 25 MB; a preflight's storage summary, when there is one, says what would be stored.
 * The record's size (the last published version) wins when there is no estimate.
 */
export function sizeFrom(estimate: DesktopEstimate | null | undefined, storage?: DesktopStorage | null, recorded?: PublishStatus['size']): PublishStatus['size'] | undefined {
  if (!estimate && !recorded) return undefined;
  const base = estimate ? {bytes: estimate.bytes, hostedFiles: 0, hostedBytes: 0, files: estimate.files} : {...recorded!};
  const large = storage ? {largeFiles: storage.count, largeBytes: storage.bytes}
    : estimate?.largeFiles ? {largeFiles: estimate.largeFiles.length, largeBytes: estimate.largeFiles.reduce((sum, file) => sum + file.bytes, 0)} : {};
  return {...base, ...large};
}
