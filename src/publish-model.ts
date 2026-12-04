import type {Hosting, Project} from './model';

export type PublishDestinationId = 'local' | 'github' | 'cloudflare';
export type PublishState = 'never' | 'in-sync' | 'changes' | 'earlier-published' | 'problem'
  | 'folder-missing' | 'not-set-up-here' | 'updated-elsewhere' | 'sign-in-needed';
export type PublishWebPageState = 'off' | 'on' | 'behind' | 'refused' | 'failed';
export type PublishGitDetection = 'plain' | 'tracked' | 'inside-larger-repository' | 'tracked-no-git';
export type PublishConfirmation = 'replace-newer' | 'keep-hand-edits' | 'different-tour' | 'make-public' | 'keep-copy-destination';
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
}

export interface PublishDestination {
  name: string;
  sentence: string;
  available: boolean;
  needs: string[];
  limits: {maxBytes?: number; maxFileBytes?: number; maxFiles?: number; maxWebPageBytes?: number};
  standing?: {state: PublishState; date?: string};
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
  updatedAt?: string;
  account?: string;
  problem?: PublishProblem;
  size?: {bytes: number; hostedFiles: number; hostedBytes: number};
  copyOf?: {place: string};
}
export interface PublishLocalSetup { folder: string; includeHosted: boolean }
export interface PublishGithubSetup { name: string; private: boolean; webPage: boolean }
export interface PublishCloudflareSetup { name: string }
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
export type PublishFolderCheckState = 'empty' | 'this-tour' | 'other-files' | 'inside-project' | 'not-writable';
export interface PublishFolderCheck { state: PublishFolderCheckState; tracked: PublishGitDetection }
export interface PublishNameCheck {
  state: 'free' | 'holds-this-tour' | 'holds-something-else' | 'not-allowed';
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
    | {kind: 'put-back'; publishedAt: string};
  newest: boolean;
}
export type FindPublishFolderResult = {ok: true; folder: string; title: string; versions: number}
  | {ok: false; reason: 'cancelled' | 'unreadable' | 'inside-project' | 'other-files' | 'different-tour' | 'inside-larger-repository' | 'linked-worktree'; message?: string};
export interface FoundPublishedTour {
  title: string;
  publishedAt: string;
  versions: number;
  sameTour: boolean;
  private: boolean;
  webPage: PublishStatus['webPage'];
  bytes: number;
  hasProjectIdentity?: boolean;
}
export interface PublishMovePlan {from: string; to: string; neededBytes: number; freeBytes: number; ok: boolean; message?: string; reason?: 'other-files' | 'no-space' | 'inside-project' | 'inside-larger-repository'}
export interface SceneFilesHostValues {address: string; collisionAddress?: string; scenes?: Record<string, string>}
export interface SceneFilesHostCheck {found: string[]; missing: string[]; bytesSaved: number}
export interface PublishBridge {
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
  attachPublished(options: {address: string; folder: string; confirm: 'connect'}): Promise<PublishStatus>;
  planMovePublishFolder(): Promise<PublishMovePlan | null>;
  movePublishFolder(target: string): Promise<{from: string; to: string}>;
  openPublishFolder(which: 'current' | 'old'): Promise<void>;
  setSceneFilesHost(values: SceneFilesHostValues): Promise<SceneFilesHostCheck>;
  checkSceneFilesHost(values: SceneFilesHostValues): Promise<SceneFilesHostCheck>;
  showDestination(id: PublishDestinationId): Promise<PublishStatus>;
  forgetPublishing(destination: PublishDestinationId): Promise<PublishStatus>;
}
