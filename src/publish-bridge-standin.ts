import type {
  CloudflareLeftover,
  CloudflareCheckLiveResult, CloudflareConnectionState, CloudflareTours,
  FindPublishFolderResult, FoundPublishedTour, PublishBridge, PublishDestination, PublishDestinationId, PublishFolderCheck,
  PublishMovePlan, PublishNameCheck, PublishProblem, PublishProgress, PublishRequest, PublishSetupCheckByDestination,
  PublishedVersion, PublishSetupByDestination, PublishStatus, SceneFilesHostCheck,
} from './publish-model';
import {cloudflareWording as publishWordingCloudflare, publishWording} from './publish-wording';

const ids = ['local', 'github', 'cloudflare'] as const;
const demos = {
  local: publishWording.C3,
  github: publishWording.C4,
  cloudflare: publishWording.C5,
};
const sampleDate = '2026-12-03T14:10:00Z';
const defaultFolder = 'C:/Tour preview/Harbour tour to share';
const demoRepo = 'https://github.com/tour-author/harbour-tour';
const demoPages = 'https://tour-author.github.io/harbour-tour/';
const demoCloud = 'https://harbour-tour.example';
// Cloudflare fixtures: invented names only (README 13 rule: no real account, domain or tour name).
export const standInCloudflare = {
  account: {id: '0123456789abcdef0123456789abcdef', name: 'Tern Studio'},
  subdomain: 'tern-studio',
  tokenLink: 'https://dash.cloudflare.com/?to=/:account/api-tokens&permissionGroupKeys=%5B%5D&name=3DGS%20Perspectives%20Studio',
};
const cfAddress = (name: string) => 'https://' + name + '.' + standInCloudflare.subdomain + '.workers.dev/';
const emptyFolder = {state: 'empty', tracked: 'plain'} as const;
const freeName = {state: 'free', webPage: {available: true}} as const;

export interface PublishStandInOptions {
  current?: PublishDestinationId | null;
  cloudflareAvailable?: boolean;
  statuses?: Partial<Record<PublishDestinationId, Partial<Omit<PublishStatus, 'current' | 'destinations'>>>>;
  folderCheck?: PublishFolderCheck;
  githubName?: PublishNameCheck;
  cloudflareName?: PublishNameCheck;
  findFolder?: FindPublishFolderResult;
  foundTour?: FoundPublishedTour;
  /** What successive "Find it" calls refuse with before they find foundTour (issue #45), as the desktop's refusals: code, words, Technical details. */
  attachErrors?: {code: string; message: string; technical?: string}[];
  /** The GitHub status once signIn() has run (issue #45: the panel moves on by itself after a sign-in). */
  afterSignIn?: Partial<Omit<PublishStatus, 'current' | 'destinations'>>;
  /** Issue #48: what the place answers when the panel asks after a status shown from the record only (check: 'checking'). */
  afterCheck?: Partial<Omit<PublishStatus, 'current' | 'destinations'>>;
  movePlan?: PublishMovePlan;
  sceneFiles?: SceneFilesHostCheck;
  versions?: Partial<Record<PublishDestinationId, PublishedVersion[]>>;
  publishProblem?: PublishProblem;
  cloudflare?: {
    /** What getCloudflareConnection answers first. Default: not connected. */
    connection?: CloudflareConnectionState;
    /** What successive connectCloudflare calls answer. Default: connected, notice not yet acknowledged. */
    connectResults?: CloudflareConnectionState[];
    tours?: CloudflareTours;
    checkLive?: CloudflareCheckLiveResult;
    /** Pause a Cloudflare publish at this step until releasePublish() or Stop; with a wait Cloudflare asked for (K19). */
    pauseAt?: PublishProgress['step'];
    waitSeconds?: number;
    /** What checkCloudflareLeftovers finds for the notes in statuses.cloudflare.unfinished. */
    leftovers?: CloudflareLeftover[];
    /** Versions deleteEarlierVersions leaves as not Studio's. */
    deleteSkips?: string[];
    /** Own address (CF12): domains on Cloudflare in the account, hostnames used by something else, a token without
     * refusal from Cloudflare (403) for this token, and how many status reads an attached address stays not ready (K25; default 0). */
    own?: {zones?: string[]; inUse?: string[]; refused?: boolean; pendingReads?: number; failRemove?: boolean;
      /** A new name: own addresses that do not move at first, an old site that no longer carries the marks, or no answer. */
      stuck?: string[]; oldRefused?: boolean; oldFails?: boolean;
      /** A noted, unfinished new name (statuses.cloudflare.renaming): whether Check again finds the new site showing the tour. */
      renameShows?: boolean};
  };
}

/** One call the stand-in received. A pasted token is never recorded: only that one was given. */
export interface StandInCall {call: string; args: unknown[]}

// In-memory fixture only. No Electron bridge, local or remote I/O, timers, or retained author data.
export function createPublishStandIn(options: PublishStandInOptions = {}): PublishBridge {
  let current = options.current ?? null;
  const config = structuredClone(options);
  const statuses = Object.fromEntries(ids.map(id => [id, {
    state: 'never',
    links: [],
    size: {bytes: 400e6, hostedFiles: 0, hostedBytes: 0},
    ...(id === 'local' ? {folder: defaultFolder, tracked: 'plain'} : {account: 'tour-author'}),
    ...(id === 'github' ? {private: true, webPage: {state: 'off'}} : {}),
    ...config.statuses?.[id],
  }])) as Record<PublishDestinationId, Omit<PublishStatus, 'current' | 'destinations'>>;
  const versions = config.versions ?? {};
  const callbacks = new Set<(progress: PublishProgress) => void>();
  let running = false;
  let stopped = false;
  let versionSequence = 0;
  const calls: StandInCall[] = [];
  const log = (call: string, ...args: unknown[]) => { calls.push({call, args: structuredClone(args)}); };
  const cf = config.cloudflare ?? {};
  const connectedState = (): CloudflareConnectionState => ({state: 'connected', account: {...standInCloudflare.account}, kind: 'account',
    expiresOn: '2026-12-10T14:10:00Z', expiry: 'set', noticeAcknowledged: false, storageOn: true});
  let connection: CloudflareConnectionState = cf.connection ?? {state: 'connect', reason: 'no-token', canStore: true};
  const connectResults = [...(cf.connectResults ?? [])];
  let tours: CloudflareTours = cf.tours ?? {state: 'tours', account: {...standInCloudflare.account}, workers: {count: 0, mine: 0, limit: 100}, tours: []};
  let leftovers: CloudflareLeftover[] = structuredClone(cf.leftovers ?? []);
  let release: (() => void) | null = null;
  let ownPending = 0;
  const takenOwn = new Map<string, string[]>();
  const own = cf.own ?? {};
  const hostOf = (typed: string) => {
    const text = typed.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/$/, '');
    return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(text) && !text.endsWith('.workers.dev') ? text : '';
  };

  function snapshot(): PublishStatus {
    const describe = (id: PublishDestinationId): PublishDestination => {
      const [name, sentence] = demos[id].split(' — ');
      const {state, last} = statuses[id];
      return {
        name, sentence,
        available: id !== 'cloudflare' || config.cloudflareAvailable === true,
        needs: [],
        limits: id === 'github' ? {maxFileBytes: 100e6, maxWebPageBytes: 1e9} : {},
        ...(state === 'never' ? {} : {standing: {state, date: last?.publishedAt, checked: !statuses[id].check}}),
      };
    };
    const destinations = {local: describe('local'), github: describe('github'), cloudflare: describe('cloudflare')};
    const status = current ? statuses[current] : {state: 'never' as const, links: []};
    return structuredClone({current, destinations, ...status});
  }

  function requireCurrent(): PublishDestinationId {
    if (!current) throw new Error('No publishing destination selected');
    return current;
  }

  function refusing(id: PublishDestinationId, problem: PublishProblem): PublishStatus {
    return {...snapshot(), ...structuredClone(statuses[id]), current: id, state: 'problem', problem: structuredClone(problem)};
  }

  function finish(id: PublishDestinationId, request: PublishRequest): void {
    const entry = statuses[id];
    entry.state = 'in-sync';
    delete entry.problem;
    entry.last = {id: 'fixture-' + ++versionSequence, publishedAt: sampleDate};
    const version: PublishedVersion = {...entry.last, source: {kind: 'unsaved-edits'}, newest: true};
    if (request.destination === 'local') {
      entry.folder = request.setup.folder;
      if (config.folderCheck) entry.tracked = config.folderCheck.tracked;
      entry.links = [{kind: 'folder', address: request.setup.folder, button: 'open-folder'}];
    } else if (request.destination === 'github') {
      const account = entry.account ?? 'tour-author';
      const name = request.setup.name;
      entry.private = request.setup.private;
      entry.webPage = request.setup.webPage ? {state: 'on', address: 'https://' + account + '.github.io/' + name + '/'} : {state: 'off'};
      entry.links = [{kind: 'repository', address: 'https://github.com/' + account + '/' + name + '.git', button: 'copy-address'}];
      if (entry.webPage.address) entry.links.push({kind: 'web', address: entry.webPage.address, button: 'copy-link'});
    } else if (request.confirm?.includes('new-name') && entry.links.some(link => link.kind === 'web')) {
      // Issue #51: the same tour under a new name. Own addresses move unless told to stick; the old site is noted.
      const oldAddress = entry.workersAddress ?? entry.links.find(link => link.kind === 'web')!.address;
      const owned = entry.ownAddresses ?? [], stuck = cf.own?.stuck ?? [];
      const moved = owned.filter(item => !stuck.includes(item.hostname));
      delete entry.renaming;
      entry.previousSite = {name: /^https:\/\/([a-z0-9-]+)\./.exec(oldAddress)?.[1] ?? '', address: oldAddress, ownAddresses: owned.filter(item => stuck.includes(item.hostname)).map(item => item.hostname)};
      entry.workersAddress = cfAddress(request.setup.name);
      entry.ownAddresses = moved;
      entry.links = [{kind: 'web', address: moved[0] ? 'https://' + moved[0].hostname + '/' : cfAddress(request.setup.name), button: 'copy-link'}];
    } else {
      entry.links = [{kind: 'web', address: cfAddress(request.setup.name), button: 'copy-link'}];
    }
    if (id !== 'local' || entry.tracked === 'tracked') {
      versions[id] = [version, ...(versions[id] ?? []).map(item => ({...item, newest: false}))];
    }
  }

  const attachErrors = [...(config.attachErrors ?? [])];
  const bridge: PublishBridge & {calls: StandInCall[]; releasePublish(): void; signedIn(): void} = {
    calls,
    releasePublish() { release?.(); release = null; },
    signedIn() { if (config.afterSignIn) Object.assign(statuses.github, structuredClone(config.afterSignIn)); },
    async getPublishStatus() {
      // Own address (K25): ready after the given number of reads.
      const owned = statuses.cloudflare.ownAddresses;
      if (owned?.[0]?.ready === false) { if (ownPending > 0) ownPending--; else owned[0].ready = true; }
      const shown = snapshot();
      // The first answer is from the record only; the next one is the place's own (issue #48).
      if (current && shown.check === 'checking' && config.afterCheck) { const now = statuses[current]; delete now.check; Object.assign(now, structuredClone(config.afterCheck)); }
      return shown;
    },
    async checkPublishSetup<D extends PublishDestinationId>(id: D, values: PublishSetupByDestination[D]) {
      const name = id === 'cloudflare' ? (values as PublishSetupByDestination['cloudflare']).name : '';
      const match: PublishSetupCheckByDestination = {
        local: config.folderCheck ?? emptyFolder,
        github: config.githubName ?? freeName,
        cloudflare: {state: /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name) ? 'free' : 'not-allowed', address: cfAddress(name),
          account: standInCloudflare.account.name, needsAccountAddress: false, ...config.cloudflareName},
      };
      return structuredClone(match[id]);
    },
    async publishNow(_project, _hosting, request) {
      const id = request.destination;
      log('publishNow', request);
      if (running || (id === 'cloudflare' && !config.cloudflareAvailable)) {
        return refusing(id, {code: 'unexpected', values: {}});
      }
      if (config.publishProblem?.confirmation && !request.confirm.includes(config.publishProblem.confirmation)) {
        return refusing(id, config.publishProblem);
      }
      current = id;
      const steps: PublishProgress['step'][] = id === 'local'
        ? ['checking', 'building', 'writing']
        : id === 'cloudflare'
          ? ['checking', 'building', 'sending', 'waiting-for-web-page', 'verifying']
          : ['checking', 'building', 'sending', 'verifying', ...(request.destination === 'github' && request.setup.webPage ? ['waiting-for-web-page' as const] : [])];
      running = true;
      stopped = false;
      try {
        for (const [index, step] of steps.entries()) {
          const bytes = step === 'sending' ? {sentBytes: 1e6, totalBytes: 400e6, ...(id === 'cloudflare' ? {sentFiles: 1240, totalFiles: 6480} : {})} : step === 'writing' ? {sentBytes: 1.2e9, totalBytes: 3.4e9} : {};
          const wait = id === 'cloudflare' && cf.pauseAt === step && cf.waitSeconds ? {waitSeconds: cf.waitSeconds} : {};
          // The last part of a publish can't be stopped (the place may already have changed): Cloudflare's putting it online, every check at the end.
          const final = step === 'verifying' || id === 'cloudflare' && step === 'waiting-for-web-page' ? {canStop: false} : {};
          for (const cb of callbacks) cb({step, index: index + 1, of: steps.length, ...bytes, ...wait, ...final});
          await Promise.resolve();
          if (id === 'cloudflare' && cf.pauseAt === step && !stopped) await new Promise<void>(resolve => { release = resolve; });
          if (stopped) {
            const failure = {code: 'upload-stopped', values: {sent: '0 MB', total: '400 MB'}} as const;
            statuses[id].state = 'problem';
            statuses[id].problem = failure;
            return snapshot();
          }
        }
        if (config.publishProblem && !config.publishProblem.confirmation) {
          statuses[id].state = 'problem';
          statuses[id].problem = config.publishProblem;
        } else finish(id, request);
        return snapshot();
      } finally {
        running = false;
      }
    },
    async stopPublish() { if (running) { stopped = true; release?.(); } },
    onPublishProgress(callback) {
      callbacks.add(callback);
      return () => { callbacks.delete(callback); };
    },
    async listPublishedVersions() {
      return !current || (current === 'local' && statuses.local.tracked !== 'tracked')
        ? {kept: false} : structuredClone(versions[current] ?? []);
    },
    async putBack(id) {
      const destination = requireCurrent();
      const entries = versions[destination] ?? [];
      const old = entries.find(version => version.id === id);
      if (!old) return refusing(destination, {code: 'unexpected', values: {}});
      if (destination === 'cloudflare') {
        // On Cloudflare a put back selects a version; the list does not change (README 3.6).
        statuses.cloudflare.last = {id: old.id, publishedAt: old.publishedAt};
        statuses.cloudflare.state = old.newest ? 'in-sync' : 'earlier-published';
        return snapshot();
      }
      const version: PublishedVersion = {id: 'fixture-' + ++versionSequence, publishedAt: sampleDate,
        source: {kind: 'put-back', publishedAt: old.publishedAt}, newest: true};
      versions[destination] = [version, ...entries.map(entry => ({...entry, newest: false}))];
      statuses[destination].last = {id: version.id, publishedAt: version.publishedAt};
      statuses[destination].state = 'earlier-published';
      return snapshot();
    },
    async setWebPage(on) {
      current = 'github';
      const entry = statuses.github;
      entry.webPage = on ? {state: 'on', address: demoPages} : {state: 'off'};
      entry.links = entry.links.filter(link => link.kind !== 'web');
      if (on) entry.links.push({kind: 'web', address: demoPages, button: 'copy-link'});
      return snapshot();
    },
    async findPublishFolder() {
      return structuredClone(config.findFolder ?? {ok: true, folder: defaultFolder, title: 'Harbour tour', versions: 3});
    },
    async usePublishFolder(folder) {
      const entry = statuses[requireCurrent()];
      entry.folder = folder;
      entry.state = 'changes';
      return snapshot();
    },
    attachPublished: (async (values: {address: string; folder: string; confirm?: 'connect' | 'open-here' | 'open-new' | 'connect-anyway'}) => {
      const found = config.foundTour ?? {title: 'Harbour tour', publishedAt: sampleDate, versions: 3,
        sameTour: true, private: true, webPage: {state: 'off'}, bytes: 400e6} satisfies FoundPublishedTour;
      if (!values.confirm) {
        log('attachPublished', values.address);
        const refusal = attachErrors.shift();
        if (refusal) throw Object.assign(Error(refusal.message), {code: refusal.code, technical: refusal.technical ?? ''});
        return {found: structuredClone(found)};
      }
      if (current === 'cloudflare') { statuses.cloudflare.links = [{kind: 'web', address: values.address, button: 'copy-link'}]; statuses.cloudflare.state = 'changes'; return snapshot(); }
      current = 'github';
      const entry = statuses.github;
      entry.private = found.private;
      entry.folder = values.folder;
      entry.webPage = structuredClone(found.webPage);
      entry.links = [{kind: 'repository', address: values.address || demoRepo, button: 'copy-address'}];
      if (entry.webPage?.address) entry.links.push({kind: 'web', address: entry.webPage.address, button: 'copy-link'});
      log('attachPublished:' + values.confirm, values.address);
      // Opening the downloaded tour (issue #47) makes it the project: it matches what is published.
      entry.state = values.confirm === 'open-here' || values.confirm === 'open-new' ? 'in-sync' : 'changes';
      return snapshot();
    }) as PublishBridge['attachPublished'],
    async planMovePublishFolder() {
      return structuredClone(config.movePlan ?? {from: statuses[requireCurrent()].folder ?? defaultFolder,
        to: 'D:/Tour preview/Harbour tour', neededBytes: 400e6, freeBytes: 2e9, ok: true});
    },
    async movePublishFolder(target) {
      const entry = statuses[requireCurrent()];
      const from = entry.folder ?? defaultFolder;
      entry.folder = target;
      return {from, to: target};
    },
    async openPublishFolder() {},
    async setSceneFilesHost() { return structuredClone(config.sceneFiles ?? {found: [], missing: [], bytesSaved: 0}); },
    async checkSceneFilesHost() { return structuredClone(config.sceneFiles ?? {found: [], missing: [], bytesSaved: 0}); },
    async showDestination(id) {
      if (id !== 'cloudflare' || config.cloudflareAvailable) current = id;
      return snapshot();
    },
    // ---- Cloudflare (CF9, CF10): the connection, the notice, the dashboard links and the tour list ----
    async connectCloudflare(token, options) {
      log('connectCloudflare', typeof token === 'string' && token.length > 0 ? '[a token was given]' : '[empty]', options ?? {});
      const result = connectResults.length ? connectResults.shift()! : connectedState();
      if (result.state === 'connected') connection = structuredClone(result);
      return structuredClone(result);
    },
    async getCloudflareConnection() { log('getCloudflareConnection'); return structuredClone(connection); },
    async checkCloudflareConnection() { log('checkCloudflareConnection'); return structuredClone(connection); },
    async acknowledgeCloudflareNotice() {
      log('acknowledgeCloudflareNotice');
      if (connection.state !== 'connected') return {acknowledged: false, reason: 'not-connected'};
      connection = {...connection, noticeAcknowledged: true};
      return {acknowledged: true};
    },
    async disconnectCloudflare() { log('disconnectCloudflare'); connection = {state: 'connect', reason: 'disconnected', canStore: true}; return structuredClone(connection); },
    async getCloudflareTokenHelp() {
      return {link: standInCloudflare.tokenLink, userLink: standInCloudflare.tokenLink.replace('?to=/:account/api-tokens&', 'profile/api-tokens?'),
        instructions: ['Under Token expiration, choose 7 days before you create the token.'],
        permissions: [{label: 'Workers', role: 'Admin', allows: 'publish websites'}, {label: 'Workers R2 Storage', role: 'Edit', allows: 'use storage'}, {label: 'Account Settings', role: 'Read', allows: 'see your account'}]};
    },
    async openCloudflareTokenPage(form) { log('openCloudflareTokenPage', form ?? 'account'); return true as const; },
    async getCloudflareDashboardLinks(page, options) {
      return {generic: 'https://dash.cloudflare.com/?to=/:account/' + page + (options?.worker ? '/' + options.worker : ''), account: null};
    },
    async openCloudflareDashboard(page, options) { log('openCloudflareDashboard', page, options ?? {}); return true as const; },
    async getCloudflareNotice() {
      const [title, body, licenceLink, buttons] = publishWordingCloudflare.K50.split(' — ');
      const [accept, cancel] = buttons.split(' · ');
      return {id: 'K50' as const, title, body, licenceLink, accept, cancel, version: 'stand-in',
        acknowledged: connection.state === 'connected' && connection.noticeAcknowledged};
    },
    async openLicence() { log('openLicence'); return true as const; },
    async checkPublishedAgain() {
      log('checkPublishedAgain');
      const entry = statuses.cloudflare;
      if (entry.renaming) {
        if (!own.renameShows) return {state: 'problem' as const};
        const oldAddress = entry.workersAddress ?? entry.links.find(link => link.kind === 'web')!.address;
        entry.previousSite = {name: /^https:\/\/([a-z0-9-]+)\./.exec(oldAddress)?.[1] ?? '', address: oldAddress, ownAddresses: []};
        entry.workersAddress = entry.renaming.address;
        entry.links = [{kind: 'web', address: entry.renaming.address, button: 'copy-link'}];
        delete entry.renaming;
        return {state: 'in-sync' as const};
      }
      const result = cf.checkLive ?? {state: 'in-sync' as const};
      if (result.state === 'in-sync') { statuses.cloudflare.state = 'in-sync'; delete statuses.cloudflare.problem; }
      return structuredClone(result);
    },
    async deleteEarlierVersions() {
      log('deleteEarlierVersions');
      const before = versions.cloudflare ?? [];
      const skipped = cf.deleteSkips ?? [];
      versions.cloudflare = before.filter(version => version.newest || skipped.includes(version.id));
      return {deleted: before.filter(version => !version.newest && !skipped.includes(version.id)).map(version => version.id), skipped};
    },
    async getCloudflareVersionShape() {
      log('getCloudflareVersionShape');
      return JSON.stringify({listEntry: {id: 'v-stand-in', keys: {id: 'string', metadata: {author_email: 'string'}, number: 'number'}, message: null}});
    },
    async listCloudflareTours() {
      log('listCloudflareTours');
      return connection.state === 'connected' ? structuredClone(tours) : structuredClone(connection);
    },
    async checkCloudflareLeftovers(options) {
      log('checkCloudflareLeftovers', options ?? {});
      return {items: structuredClone(leftovers)};
    },
    async removeCloudflareLeftovers(options) {
      log('removeCloudflareLeftovers', options ?? {});
      const renaming = statuses.cloudflare.renaming;
      if (renaming) { delete statuses.cloudflare.renaming; return {items: [{kind: 'worker' as const, name: renaming.name, state: 'removed' as const}]}; }
      leftovers = leftovers.map(item => item.state === 'removable' ? {...item, state: 'removed' as const} : item);
      const done = new Set(leftovers.filter(item => item.state === 'removed' || item.state === 'gone').map(item => item.name));
      const left = (statuses.cloudflare.unfinished ?? []).filter(u => !(done.has(u.name) && (!u.bucket || done.has(u.bucket))));
      statuses.cloudflare.unfinished = left.length ? left : undefined;
      return {items: structuredClone(leftovers)};
    },
    async dismissCloudflareLeftover(name) {
      log('dismissCloudflareLeftover', name);
      const before = statuses.cloudflare.unfinished ?? [];
      const left = before.filter(u => u.name !== name && u.bucket !== name);
      statuses.cloudflare.unfinished = left.length ? left : undefined;
      leftovers = leftovers.filter(item => !before.some(u => (u.name === name || u.bucket === name) && (item.name === u.name || item.name === u.bucket)));
      return {dismissed: before.length - left.length};
    },
    async changeCloudflareTour(name, how, options) {
      log('changeCloudflareTour', name, how, options ?? {});
      if (connection.state !== 'connected') return structuredClone(connection);
      const tour = tours.tours.find(item => item.name === name);
      if (!tour) return {done: false, reason: 'not-studio'};
      if (how === 'delete' && options?.confirmName !== name) return {done: false, reason: 'confirm'};
      if (how === 'take-down') { takenOwn.set(name, tour.ownAddresses ?? []); delete tour.ownAddresses; tour.online = false; }
      else if (how === 'online') {
        tour.online = true;
        const back = takenOwn.get(name) ?? [], notAttached = back.filter(hostname => (own.inUse ?? []).includes(hostname)), attached = back.filter(hostname => !notAttached.includes(hostname));
        if (attached.length) tour.ownAddresses = attached;
        takenOwn.delete(name);
        return {done: true, how, ...(attached.length ? {ownAddresses: attached} : {}), ...(notAttached.length ? {notAttached} : {})};
      }
      else if (how === 'delete-versions') tour.earlierVersions = 0;
      else tours = {...tours, workers: {...tours.workers, count: tours.workers.count - 1, mine: tours.workers.mine - 1}, tours: tours.tours.filter(item => item !== tour)};
      return {done: true, how};
    },
    // ---- Own address (CF12) ----
    async setCloudflareOwnAddress(options) {
      log('setCloudflareOwnAddress', options);
      const hostname = hostOf(options.address), entry = statuses.cloudflare;
      if (!hostname) return {state: 'not-valid' as const};
      const domain = hostname.split('.').length > 2 ? hostname.split('.').slice(1).join('.') : hostname;
      if (!(own.zones ?? ['example.com']).some(zone => hostname === zone || hostname.endsWith('.' + zone))) return {state: 'not-in-account' as const, hostname, domain};
      if (own.refused) return {state: 'not-allowed' as const, hostname, domain, technical: 'PUT /accounts/:account/workers/domains -> 403 [10000]: Authentication error'};
      if ((own.inUse ?? []).includes(hostname)) return {state: 'in-use' as const, hostname, domain};
      const before = entry.ownAddresses ?? [];
      entry.workersAddress = entry.workersAddress ?? entry.links.find(link => link.kind === 'web')?.address;
      const keep = before.filter(item => item.hostname !== hostname && item.hostname !== options.replace);
      ownPending = own.pendingReads ?? 0;
      entry.ownAddresses = [{hostname, ready: !own.pendingReads ? true : false}, ...keep];
      entry.links = [...entry.links.filter(link => link.kind !== 'web'), {kind: 'web', address: 'https://' + hostname + '/', button: 'copy-link'}];
      return {state: 'attached' as const, hostname, address: 'https://' + hostname + '/', ready: !own.pendingReads};
    },
    async removeCloudflareOwnAddress(options) {
      log('removeCloudflareOwnAddress', options);
      const entry = statuses.cloudflare, hostname = hostOf(options.address);
      if (own.failRemove) throw new Error('No answer.');
      entry.ownAddresses = (entry.ownAddresses ?? []).filter(item => item.hostname !== hostname);
      const next = entry.ownAddresses[0];
      entry.links = [...entry.links.filter(link => link.kind !== 'web'), {kind: 'web', address: next ? 'https://' + next.hostname + '/' : entry.workersAddress ?? '', button: 'copy-link'}];
      return {state: 'removed' as const, hostname, address: entry.workersAddress ?? ''};
    },
    async changeCloudflareOldSite(how) {
      log('changeCloudflareOldSite', how);
      const entry = statuses.cloudflare, previous = entry.previousSite;
      if (!previous) return {state: how === 'remove' ? 'removed' as const : 'kept' as const};
      if (previous.ownAddresses.length) {
        own.stuck = [];
        entry.ownAddresses = [...(entry.ownAddresses ?? []), ...previous.ownAddresses.map(hostname => ({hostname, ready: true}))];
        entry.links = [{kind: 'web', address: 'https://' + entry.ownAddresses[0].hostname + '/', button: 'copy-link'}];
        previous.ownAddresses = [];
      }
      if (how === 'move') return {state: 'moved' as const};
      if (how === 'keep') { delete entry.previousSite; return {state: 'kept' as const}; }
      if (own.oldFails) { own.oldFails = false; throw new Error('No answer.'); }
      delete entry.previousSite;
      if (own.oldRefused) return {state: 'refused' as const, address: previous.address};
      return {state: 'removed' as const, name: previous.name};
    },
    async forgetPublishing(id) {
      statuses[id] = {state: 'never', links: []};
      delete versions[id];
      if (current === id) current = null;
      return snapshot();
    },
  };
  return bridge;
}
