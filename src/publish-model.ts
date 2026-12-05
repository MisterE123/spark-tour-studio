import type {Hosting, Project} from './model';

export type PublishDestinationId = 'local' | 'github' | 'cloudflare';
export type PublishState = 'never' | 'in-sync' | 'changes' | 'earlier-published' | 'problem'
  | 'folder-missing' | 'not-set-up-here' | 'updated-elsewhere' | 'sign-in-needed';
export type PublishWebPageState = 'off' | 'on' | 'behind' | 'refused' | 'failed';
export type PublishGitDetection = 'plain' | 'tracked' | 'inside-larger-repository' | 'tracked-no-git';
export type PublishConfirmation = 'replace-newer' | 'keep-hand-edits' | 'different-tour' | 'make-public' | 'publish-as-new' | 'keep-copy-destination'
  /** Cloudflare, issue #51: publish this tour again under the new name in setup, as a new site (Change the name…). */
  | 'new-name';
export type PublishStep = 'checking' | 'building' | 'writing' | 'sending' | 'verifying'
  | 'waiting-for-web-page' | 'sending-scene-files' | 'downloading';
export type PublishValue = string | number;
export type PublishProblemCode = keyof typeof import('./publish-wording').publishProblems;
export interface PublishProblem {
  code: PublishProblemCode;
  values: Record<string, PublishValue>;
  technical?: string;
  confirmation?: PublishConfirmation;
}
export interface PublishProgress {
  step: PublishStep;
  index: number;
  of: number;
  canStop?: boolean;
  sentBytes?: number;
  totalBytes?: number;
  /** Cloudflare: files sent of those asked for, and a wait Cloudflare asked for, in seconds (K4, K19). */
  sentFiles?: number;
  totalFiles?: number;
  waitSeconds?: number;
  /** Why: 'rate' Cloudflare asked Studio to slow down (429); 'retry' a request got no answer and is tried again. */
  waitReason?: 'rate' | 'retry' | 'storage';
  /** Large files storage already holds: not sent, not counted in sentFiles of totalFiles. */
  presentFiles?: number;
}

export interface PublishDestination {
  name: string;
  sentence: string;
  available: boolean;
  needs: string[];
  limits: {maxBytes?: number; maxFileBytes?: number; maxFiles?: number; maxWebPageBytes?: number};
  /** checked: the place's own version was read and matched (issue #48); a folder is read every time. */
  standing?: {state: PublishState; date?: string; checked?: boolean};
}
export interface PublishLink {
  kind: 'folder' | 'repository' | 'web';
  address: string;
  button: 'open-folder' | 'copy-address' | 'copy-link';
}
export interface PublishStatus {
  current: PublishDestinationId | null;
  destinations: Record<PublishDestinationId, PublishDestination>;
  state: PublishState;
  links: PublishLink[];
  folder?: string;
  includeHosted?: boolean;
  tracked?: PublishGitDetection;
  private?: boolean;
  webPage?: {state: PublishWebPageState; address?: string};
  last?: {id: string; publishedAt: string};
  remoteHead?: string;
  /** Issue #48: GitHub's newest version was changed outside Studio: the files GitHub names, and how many. */
  outside?: {files: string[]; count: number};
  updatedAt?: string;
  /** Issue #48 (GitHub, Cloudflare): 'checking' while Studio has only its own record of what it sent; 'failed' when it asked
   * and could not find out what is there now. Absent once the place's own version was read and matched. */
  /** no-record: the record names no version to compare (W11); no-live: the place has no version online (W11). */
  check?: 'checking' | 'failed' | 'no-record' | 'no-live';
  account?: string;
  problem?: PublishProblem;
  /** Cloudflare: bytes and files are at the web address; storageBytes is what the version keeps in Cloudflare's storage. */
  size?: {bytes: number; hostedFiles: number; hostedBytes: number; files?: number; largeFiles?: number; largeBytes?: number; storageBytes?: number};
  copyOf?: {place: string};
  /** Cloudflare: unfinished publishes from this project noted in its record (no account name), until removed, gone or forgotten. */
  unfinished?: {name: string; bucket?: string}[];
  /** Scenes set as hosted somewhere else (README 5.16): how many load from there and are not sent, how many are still sent because their files were not found there, and the files the published tour loads from the internet. */
  sceneFiles?: {total: number; fromAddress: number; notFound: number; hostedFiles: number};
  /** Cloudflare (CF12): the own addresses Cloudflare lists for the tour's Worker, the one shown as the link first; ready is
   * whether it serves the tour yet (K25), absent when not checked. From the project's record when not online. */
  ownAddresses?: {hostname: string; ready?: boolean}[];
  /** Cloudflare: the tour's workers.dev address, which keeps working beside an own address. */
  workersAddress?: string;
  /** Cloudflare, after "Change the name…" (issue #51): the old site of this tour until it is removed or kept, and the
   * own addresses still on it. */
  previousSite?: {name: string; address: string; ownAddresses: string[]};
  /** Cloudflare: a new name noted and not finished (K69): the record still points at the old site. */
  renaming?: {name: string; address: string};
}
export interface PublishLocalSetup { folder: string; includeHosted: boolean }
export interface PublishGithubSetup { name: string; private: boolean; webPage: boolean }
export interface PublishCloudflareSetup { name: string; accountAddress?: string }
export interface PublishSetupByDestination {
  local: PublishLocalSetup;
  github: PublishGithubSetup;
  cloudflare: PublishCloudflareSetup;
}
export type PublishRequest = {
  [D in PublishDestinationId]: {
    destination: D;
    setup: PublishSetupByDestination[D];
    confirm: PublishConfirmation[];
    remoteHead?: string;
  };
}[PublishDestinationId];
export type PublishFolderCheckState = 'empty' | 'this-tour' | 'other-files' | 'inside-project' | 'not-writable' | 'unfinished-other' | 'different-tour';
export interface PublishFolderCheck { state: PublishFolderCheckState; tracked: PublishGitDetection }
export interface PublishNameCheck {
  state: 'free' | 'holds-this-tour' | 'holds-something-else' | 'not-allowed';
  /** Cloudflare (desktop/publish-methods/cloudflare.cjs checkSetup): the link, and whether the account needs its address name first (K16). */
  address?: string;
  account?: string;
  needsAccountAddress?: boolean;
  studioTour?: boolean;
  title?: string;
  date?: string;
  private?: boolean;
  webPage?: {available: boolean; reason?: string};
}
export interface PublishSetupCheckByDestination {
  local: PublishFolderCheck;
  github: PublishNameCheck;
  cloudflare: PublishNameCheck;
}
export interface PublishedVersion {
  id: string;
  publishedAt: string;
  source: {kind: 'project-version'; name: string}
    | {kind: 'unsaved-edits' | 'outside-studio'}
    /** Published by Studio from a project the desktop cannot name (Cloudflare and local folder lists): no source line. */
    | {kind: 'studio'}
    | {kind: 'put-back'; publishedAt: string};
  newest: boolean;
  /** The version online now, where the destination says (Cloudflare): after a put back it is not the newest. */
  live?: boolean;
}
export type FindPublishFolderResult = {ok: true; folder: string; title: string; versions: number}
  | {ok: false; reason: 'cancelled' | 'unreadable' | 'inside-project' | 'other-files' | 'different-tour' | 'inside-larger-repository' | 'linked-worktree'; message?: string;
    /** Issue #46: the folder the refusal is about, and what Studio found there. `empty` and `unfinished-this-tour` are not
     * refusals for a folder on this computer: the panel takes the folder as the one to publish to. */
    folder?: string; why?: 'empty' | 'unfinished-this-tour' | 'unfinished-other' | 'other-files' | 'different-tour'};
export interface FoundPublishedTour {
  title: string;
  publishedAt: string;
  versions: number;
  sameTour: boolean;
  private: boolean;
  webPage: PublishStatus['webPage'];
  bytes: number;
  hasProjectIdentity?: boolean;
  /** Issue #47: how the open project relates to the tour found: this tour, an empty new project, or another tour. */
  relation?: 'same' | 'empty' | 'different';
  /** The open project's title, to name both tours when they differ. */
  projectTitle?: string;
}
/** What to do with a tour found: connect this project to it, put it into this empty project and open it, put it in a
 * new project folder and open it, or (explicitly) connect this other project to it. */
export type AttachChoice = 'connect' | 'open-here' | 'open-new' | 'connect-anyway';
export interface PublishMovePlan {from: string; to: string; neededBytes: number; freeBytes: number; ok: boolean; message?: string; reason?: 'other-files' | 'no-space' | 'inside-project' | 'inside-larger-repository'}
export interface SceneFilesHostValues {address: string; collisionAddress?: string; scenes?: Record<string, string>}
export interface SceneFilesHostCheck {found: string[]; missing: string[]; bytesSaved: number; scenes?: {found: number; total: number}}
/** A scene whose public card picture or Walk visitors will not get (issue #44; shared/publish-readiness.mjs). */
export interface SceneReadinessLine {sceneId: string; sceneName: string; topic: 'picture' | 'stereo' | 'collision'; reason: 'missing' | 'moved' | 'unreadable' | 'none' | 'old-kind' | 'outdated'; fallback?: 'other' | 'none'; reference?: string; /** a view's stereo preview */ viewpointId?: string; viewpointName?: string}
export interface PublishBridge extends CloudflareBridge {
  /** The warnings shown before a publish; without it the panel publishes straight away. */
  checkReadiness?(project: Project, hosting: Hosting): Promise<{lines: SceneReadinessLine[]}>;
  getPublishStatus(project: Project, hosting: Hosting, options: {online: boolean}): Promise<PublishStatus>;
  checkPublishSetup<D extends PublishDestinationId>(destination: D, values: PublishSetupByDestination[D]): Promise<PublishSetupCheckByDestination[D]>;
  publishNow(project: Project, hosting: Hosting, request: PublishRequest): Promise<PublishStatus>;
  stopPublish(): Promise<void>;
  onPublishProgress(callback: (progress: PublishProgress) => void): () => void;
  listPublishedVersions(): Promise<PublishedVersion[] | {kept: false}>;
  putBack(id: string): Promise<PublishStatus>;
  setWebPage(on: boolean, options: {confirm: PublishConfirmation[]}): Promise<PublishStatus>;
  findPublishFolder(): Promise<FindPublishFolderResult>;
  usePublishFolder(folder: string): Promise<PublishStatus>;
  attachPublished(options: {address: string; folder: string; confirm?: never}): Promise<{found: FoundPublishedTour}>;
  attachPublished(options: {address: string; folder: string; confirm: AttachChoice}): Promise<PublishStatus>;
  planMovePublishFolder(): Promise<PublishMovePlan | null>;
  movePublishFolder(target: string): Promise<{from: string; to: string}>;
  openPublishFolder(which: 'current' | 'old'): Promise<void>;
  setSceneFilesHost(values: SceneFilesHostValues): Promise<SceneFilesHostCheck>;
  checkSceneFilesHost(values: SceneFilesHostValues): Promise<SceneFilesHostCheck>;
  showDestination(id: PublishDestinationId): Promise<PublishStatus>;
  forgetPublishing(destination: PublishDestinationId): Promise<PublishStatus>;
}

// The Cloudflare connection (plan CF2; README 2.4, 5.2, 5.3, 5.7), as preload.cjs exposes it on
// window.studio. Optional: a bridge without Cloudflare leaves these out. No call returns the token.
export interface CloudflareAccount {id: string; name: string | null}
export interface CloudflarePermission {label: string; role: string; allows: string}
export type CloudflareConnectionState =
  | {state: 'connected'; account: CloudflareAccount; kind: 'account' | 'user'; expiresOn: string | null; expiry: 'set' | 'none'; noticeAcknowledged: boolean; storageOn?: boolean}
  | {state: 'connect'; reason: 'no-token' | 'expired' | 'refused' | 'unreadable' | 'disconnected'; account?: CloudflareAccount; canStore: boolean}
  | {state: 'refused'; reason: 'not-a-token' | 'global-key' | 'invalid' | 'expired' | 'revoked'}
  | {state: 'lacks'; account: CloudflareAccount | null; kind: 'account' | 'user' | null; lacks: (CloudflarePermission & {id: string})[]}
  | {state: 'choose-account'; accounts: CloudflareAccount[]}
  | {state: 'wrong-account'; account: CloudflareAccount | null; accounts: CloudflareAccount[]; expectedAccountId: string}
  | {state: 'encryption-unavailable'}
  | {state: 'no-answer'; technical: string}
  | {state: 'rate-limited'; retryAfter?: number; technical: string}
  | {state: 'unexpected'; technical: string};
export type CloudflareDashboardPage = 'api-tokens' | 'r2' | 'workers-overview' | 'workers-plans' | 'billing'
  | 'billable-usage' | 'subscriptions' | 'worker' | 'worker-settings' | 'add-domain';
export interface CloudflareNotice {
  id: 'K50'; title: string; body: string; licenceLink: string; accept: string; cancel: string;
  version: string; acknowledged: boolean;
}
export interface CloudflareTokenHelp {link: string; userLink: string; instructions: string[]; permissions: CloudflarePermission[]}
export interface CloudflareCheckLiveResult {
  state: 'in-sync' | 'problem' | 'sign-in-needed';
  links?: PublishLink[];
  problems?: {code: string; values: Record<string, PublishValue>; technical?: string}[];
}
export interface CloudflareBridge {
  connectCloudflare?(token: string, options?: {accountId?: string; expectedAccountId?: string}): Promise<CloudflareConnectionState>;
  getCloudflareConnection?(options?: {expectedAccountId?: string}): Promise<CloudflareConnectionState>;
  checkCloudflareConnection?(options?: {expectedAccountId?: string}): Promise<CloudflareConnectionState>;
  acknowledgeCloudflareNotice?(): Promise<{acknowledged: boolean; reason?: string}>;
  disconnectCloudflare?(): Promise<CloudflareConnectionState>;
  getCloudflareTokenHelp?(): Promise<CloudflareTokenHelp>;
  openCloudflareTokenPage?(form?: 'account' | 'user'): Promise<true>;
  getCloudflareDashboardLinks?(page: CloudflareDashboardPage, options?: {worker?: string}): Promise<{generic: string; account: string | null}>;
  openCloudflareDashboard?(page: CloudflareDashboardPage, options?: {worker?: string; form?: 'generic' | 'account'}): Promise<true>;
  getCloudflareNotice?(): Promise<CloudflareNotice>;
  openLicence?(): Promise<true>;
  checkPublishedAgain?(): Promise<CloudflareCheckLiveResult>;
  deleteEarlierVersions?(): Promise<unknown>;
  /** Your tours on Cloudflare (CF10; README 5.6): Workers carrying Studio's marks only. */
  listCloudflareTours?(): Promise<CloudflareTours | CloudflareConnectionState>;
  /** Take down, put online again, delete earlier versions, delete. `delete` needs the name typed (K54), checked again in the main process. */
  changeCloudflareTour?(name: string, how: CloudflareTourAction, options?: {confirmName?: string}): Promise<CloudflareTourResult>;
  /** What an unfinished publish from this project left (desktop/cloudflare/leftovers.cjs): checked, removed only on all evidence, or forgotten. */
  checkCloudflareLeftovers?(options?: {name?: string}): Promise<{items: CloudflareLeftover[]}>;
  removeCloudflareLeftovers?(options?: {name?: string}): Promise<{items: CloudflareLeftover[]}>;
  dismissCloudflareLeftover?(name: string): Promise<{dismissed: number}>;
  /** Technical details: how Cloudflare lists one version of this tour, redacted (keys and types, Studio's message). */
  getCloudflareVersionShape?(): Promise<string>;
  /** Own address (CF12): attaches the typed address; with `replace`, the own address it replaces is removed after. */
  setCloudflareOwnAddress?(options: {address: string; replace?: string}): Promise<CloudflareOwnAddressResult>;
  removeCloudflareOwnAddress?(options: {address: string}): Promise<CloudflareOwnAddressResult>;
  /** After a new name: move the own addresses still on the old site, keep both, or remove the old site (K65 to K68). */
  changeCloudflareOldSite?(how: 'move' | 'keep' | 'remove'): Promise<CloudflareOldSiteResult>;
}
export interface CloudflareLeftover { kind: 'bucket' | 'worker'; name: string; state: 'removable' | 'removed' | 'kept' | 'gone'; reason?: string }
export type CloudflareOwnAddressResult =
  | {state: 'attached'; hostname: string; address: string; ready: boolean; notRemoved?: string}
  | {state: 'removed'; hostname: string; address: string}
  | {state: 'not-valid'}
  | {state: 'in-use' | 'not-in-account' | 'not-allowed'; hostname: string; domain: string; technical?: string; lacks?: CloudflarePermission[]}
  | {state: 'no-answer' | 'unexpected'; technical?: string}
  | {state: 'sign-in-needed'};
export type CloudflareOldSiteResult =
  | {state: 'removed' | 'kept' | 'moved' | 'sign-in-needed'; name?: string}
  | {state: 'refused'; address: string}
  | {state: 'addresses-left' | 'not-removed'; previous?: {name: string; address: string; ownAddresses: string[]}};
export type CloudflareTourAction = 'take-down' | 'online' | 'delete-versions' | 'delete';
export interface CloudflareTour {
  name: string; title: string; address: string; online: boolean; publishedAt: string;
  earlierVersions: number; files?: number; bytes?: number;
  /** What the tour keeps in Cloudflare's storage (K49), when the list knows it. */
  storageBytes?: number;
  /** What only its earlier versions use in storage, deleted with them (K53), when the list knows it. */
  earlierStorageBytes?: number;
  /** Versions newer than the one online (an earlier one was put back): Delete earlier versions deletes them too. */
  newerVersions?: number;
  /** Own addresses Cloudflare lists for the tour's Worker (CF12): the first is the tour's link. */
  ownAddresses?: string[];
}
export interface CloudflareTours {
  state: 'tours'; account: CloudflareAccount; workers: {count: number; mine: number; limit: number}; tours: CloudflareTour[];
  /** Cloudflare's storage used on the account (K51), when the list knows it. */
  storage?: {bytes: number};
}
export type CloudflareTourResult = {done: true; how: CloudflareTourAction; ownAddresses?: string[]; notAttached?: string[]}
  | {done: false; reason: 'confirm' | 'not-studio' | 'not-found'}
  | CloudflareConnectionState;
