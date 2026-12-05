// What the desktop (desktop/main.cjs, preload.cjs) answers, in the shapes of publish-model.ts that the publish panel reads.
// Pure functions with type-only imports, so tests/editor-publish-map.test.mjs and tests/publish-setup-map.test.mjs run them
// under Node without Electron. They read codes and fields only, never the wording, so a reworded sentence can't change which
// sentence the panel shows (specs/publishing/README.md, L2 and G5–G8).
import type {PublishDestinationId, PublishFolderCheck, PublishFolderCheckState, PublishGitDetection, PublishNameCheck, PublishProgress, PublishStatus, PublishStep, PublishedVersion} from './publish-model';

export type DesktopStep = 'checking' | 'building' | 'uploading' | 'confirming' | 'waiting' | 'finished';
// The run controller's event: a step, a line of text for logs, and, from Cloudflare, a structured part:
// stage ('storage' | 'site' | 'online'), files sent of total, and the seconds Cloudflare asked Studio to wait.
export interface DesktopProgress {step: DesktopStep; text?: string; canStop?: boolean; stage?: 'storage' | 'site' | 'online'; sent?: number; total?: number; accepted?: number; acceptedBytes?: number; sentBytes?: number; totalBytes?: number; files?: number; present?: number; presentBytes?: number; waitSeconds?: number; paced?: boolean; checked?: number; toCheck?: number; waitReason?: 'rate' | 'retry' | 'storage'; waitWhy?: string}
export interface DesktopProblem {code: string; values?: Record<string, unknown>; technical?: string}
export interface DesktopSetupProblem {code: string; refusal?: string; technical?: string; values?: Record<string, unknown>}
export interface DesktopSetupCheck {
  availability?: 'free' | 'empty' | 'this-tour'; private?: boolean; git?: PublishGitDetection; problems?: DesktopSetupProblem[];
  // Cloudflare (desktop/publish-methods/cloudflare.cjs checkSetup) answers in the panel's own shape.
  state?: PublishNameCheck['state']; address?: string; account?: string; needsAccountAddress?: boolean; studioTour?: boolean;
  // GitHub, a name that holds this tour (issue #38): the title and time its version file gives, for G6.
  title?: string; publishedAt?: string;
}
export type DesktopCheck = DesktopSetupCheck;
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
  // `finished` is the end of the run, not a stage: the result follows at once, and showing it as "Checking …" would step
  // back from the web page wait (GitHub) or from Putting it online (Cloudflare).
  else return null;
  const list = publishSteps[destination];
  const progress: PublishProgress = {step, index: list.indexOf(step) + 1, of: list.length};
  if (typeof event.canStop === 'boolean') progress.canStop = event.canStop;
  if (Number.isFinite(event.sent) && Number.isFinite(event.total)) { progress.sentFiles = event.sent; progress.totalFiles = event.total; }
  // A long read of the tour's files (checking, building, the check at the end): "{done} of {total} files".
  if (Number.isFinite(event.checked) && Number.isFinite(event.toCheck) && event.toCheck! > 0) { progress.sentFiles = event.checked; progress.totalFiles = event.toCheck; }
  // GitHub's sending stage counts bytes (issue #47): the panel shows "{sent} of {total}" from these.
  if (destination === 'github' && step === 'sending' && Number.isFinite(event.sentBytes) && Number.isFinite(event.totalBytes) && event.totalBytes! > 0) { progress.sentBytes = event.sentBytes; progress.totalBytes = event.totalBytes; }
  if (Number.isFinite(event.present) && event.present! > 0) progress.presentFiles = event.present;
  // A folder on this computer, and GitHub: bytes written or sent of the whole, so a long write is seen to move (issue #46).
  if (destination !== 'cloudflare' && Number.isFinite(event.sentBytes) && Number.isFinite(event.totalBytes) && event.totalBytes! > 0) { progress.sentBytes = event.sentBytes; progress.totalBytes = event.totalBytes; }
  if (Number.isFinite(event.waitSeconds) && event.waitSeconds! > 0) { progress.waitSeconds = event.waitSeconds; progress.waitReason = event.waitReason === 'retry' || event.waitReason === 'storage' ? event.waitReason : 'rate'; }
  return progress;
}

/** The step the panel shows next: never one before the step already shown in this run (a late line from an earlier
 *  step, a check after the web page wait). Such an event is dropped, so its counts are not shown under a later step. */
export function forwardProgress(shown: PublishProgress | null, next: PublishProgress): PublishProgress {
  return shown && next.index < shown.index ? shown : next;
}

/** The desktop's {kept, versions} (one shape for every destination) as the panel's list, or {kept: false}. */
export function versionsFrom(found: DesktopVersions | null | undefined): PublishedVersion[] | {kept: false} {
  if (!found) return {kept: false};
  const list = Array.isArray(found) ? found : found.kept === false ? null : found.versions ?? [];
  if (!list) return {kept: false};
  return list.filter(v => v && typeof v.id === 'string' && v.id).map((v, index) => ({
    id: v.id, publishedAt: String(v.publishedAt ?? ''), newest: index === 0, ...(typeof v.live === 'boolean' ? {live: v.live} : {}),
    // A version Studio published carries the project's fingerprint; Studio cannot tell which project version it was.
    source: v.source && typeof v.source === 'object' && 'kind' in v.source ? v.source : v.fingerprint ? {kind: 'studio'} : {kind: 'outside-studio'},
  }));
}

// The local method's refusal codes (desktop/publish-methods/local.cjs), each with its own L2 sentence in the panel.
export const localRefusals = ['other-files', 'inside-project', 'not-writable', 'unfinished-other', 'different-tour'] as const satisfies readonly PublishFolderCheckState[];
const isRefusal = (value: unknown): value is typeof localRefusals[number] => (localRefusals as readonly unknown[]).includes(value);

export function localFolderState(checked: DesktopSetupCheck): PublishFolderCheckState {
  if (checked.availability === 'this-tour') return 'this-tour';
  if (checked.availability === 'empty') return 'empty';
  const fail = checked.problems?.[0];
  if (fail?.code === 'folder-not-usable' && isRefusal(fail.refusal)) return fail.refusal;
  if (fail?.code === 'file-in-the-way') return 'other-files';
  return 'not-writable';
}
export const localFolderCheck = (checked: DesktopSetupCheck): PublishFolderCheck => ({state: localFolderState(checked), tracked: checked.git ?? 'plain'});

export function githubNameState(checked: DesktopSetupCheck): PublishNameCheck['state'] {
  if (checked.availability === 'this-tour') return 'holds-this-tour';
  if (checked.availability) return 'free';
  return checked.problems?.[0]?.code === 'file-in-the-way' ? 'holds-something-else' : 'not-allowed';
}

/** The desktop's setup check as the panel's check for that destination. Cloudflare problems reject: the panel keeps its last check. */
export function setupCheckFrom(destination: PublishDestinationId, checked: DesktopSetupCheck): PublishFolderCheck | PublishNameCheck {
  if (destination === 'local') return localFolderCheck(checked);
  if (destination === 'cloudflare') {
    const fail = checked.problems?.[0];
    if (!checked.state) throw Object.assign(new Error(fail?.technical || 'The name could not be checked.'), {code: fail?.code ?? 'no-answer'});
    const out: PublishNameCheck = {state: checked.state};
    if (checked.address) out.address = checked.address;
    if (checked.account) out.account = checked.account;
    if (checked.needsAccountAddress) out.needsAccountAddress = true;
    if (checked.studioTour) out.studioTour = true;
    return out;
  }
  const out: PublishNameCheck = {state: githubNameState(checked), private: checked.private};
  if (out.state === 'holds-this-tour') {
    if (checked.title) out.title = checked.title;
    if (checked.publishedAt) out.date = checked.publishedAt;
  }
  return out;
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
