import type {
  FindPublishFolderResult, FoundPublishedTour, PublishBridge, PublishDestination, PublishDestinationId, PublishFolderCheck,
  PublishMovePlan, PublishNameCheck, PublishProblem, PublishProgress, PublishRequest, PublishSetupCheckByDestination,
  PublishedVersion, PublishSetupByDestination, PublishStatus, SceneFilesHostCheck,
} from './publish-model';
import {publishWording} from './publish-wording';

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
  movePlan?: PublishMovePlan;
  sceneFiles?: SceneFilesHostCheck;
  versions?: Partial<Record<PublishDestinationId, PublishedVersion[]>>;
  publishProblem?: PublishProblem;
}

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

  function snapshot(): PublishStatus {
    const describe = (id: PublishDestinationId): PublishDestination => {
      const [name, sentence] = demos[id].split(' — ');
      const {state, last} = statuses[id];
      return {
        name, sentence,
        available: id !== 'cloudflare' || config.cloudflareAvailable === true,
        needs: [],
        limits: id === 'github' ? {maxFileBytes: 100e6, maxWebPageBytes: 1e9} : {},
        ...(state === 'never' ? {} : {standing: {state, date: last?.publishedAt}}),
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
    } else {
      entry.links = [{kind: 'web', address: demoCloud, button: 'copy-link'}];
    }
    if (id !== 'local' || entry.tracked === 'tracked') {
      versions[id] = [version, ...(versions[id] ?? []).map(item => ({...item, newest: false}))];
    }
  }

  return {
    async getPublishStatus() { return snapshot(); },
    async checkPublishSetup<D extends PublishDestinationId>(id: D, _values: PublishSetupByDestination[D]) {
      const match: PublishSetupCheckByDestination = {
        local: config.folderCheck ?? emptyFolder,
        github: config.githubName ?? freeName,
        cloudflare: config.cloudflareName ?? freeName,
      };
      return structuredClone(match[id]);
    },
    async publishNow(_project, _hosting, request) {
      const id = request.destination;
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
          ? ['checking', 'building', 'sending-scene-files', 'sending', 'verifying']
          : ['checking', 'building', 'sending', 'verifying', ...(request.destination === 'github' && request.setup.webPage ? ['waiting-for-web-page' as const] : [])];
      running = true;
      stopped = false;
      try {
        for (const [index, step] of steps.entries()) {
          const bytes = step === 'sending' ? {sentBytes: 1e6, totalBytes: 400e6} : {};
          for (const cb of callbacks) cb({step, index: index + 1, of: steps.length, ...bytes});
          await Promise.resolve();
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
    async stopPublish() { if (running) stopped = true; },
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
    attachPublished: (async (values: {address: string; folder: string; confirm?: 'connect'}) => {
      const found = config.foundTour ?? {title: 'Harbour tour', publishedAt: sampleDate, versions: 3,
        sameTour: true, private: true, webPage: {state: 'off'}, bytes: 400e6} satisfies FoundPublishedTour;
      if (values.confirm !== 'connect') return {found: structuredClone(found)};
      current = 'github';
      const entry = statuses.github;
      entry.private = found.private;
      entry.folder = values.folder;
      entry.webPage = structuredClone(found.webPage);
      entry.links = [{kind: 'repository', address: values.address || demoRepo, button: 'copy-address'}];
      if (entry.webPage?.address) entry.links.push({kind: 'web', address: entry.webPage.address, button: 'copy-link'});
      entry.state = 'changes';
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
    async forgetPublishing(id) {
      statuses[id] = {state: 'never', links: []};
      delete versions[id];
      if (current === id) current = null;
      return snapshot();
    },
  };
}
