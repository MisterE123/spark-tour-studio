// Every string the publish panel shows, cut out of the wording tables in publish-wording.ts (README section 6).
// The tables keep a whole screen in one entry, with its parts joined by " · ", " — " or " / ". The panel
// never writes a sentence of its own: it takes a part with `dot`, `dash` or `slash`, and tests/publish-panel-text.test.mjs
// checks that every part is found inside its entry.
import {byCount, countForms, fill, fillProblem, formatPublishDate, formatPublishSize, placeUnchanged, publishProblems, publishWording as w, sceneReadinessWording as ready} from './publish-wording';
import type {PublishDestinationId, PublishProblemCode, PublishState, PublishStep, PublishValue, SceneReadinessLine} from './publish-model';

export type Values = Record<string, PublishValue | null | undefined>;
export const dot = (text: string): string[] => text.split(' · ');
export const dash = (text: string): string[] => text.split(' — ');
export const slash = (text: string): string[] => text.split(' / ');
export {fill, formatPublishDate, formatPublishSize};

// The only words not in a table: the stop button of a running publish and the way out of a confirmation.
// README 5.6 names "Stop" and "Cancel" as buttons; the tables spell them out only inside longer entries.
export const stopLabel = 'Stop';
export const cancelLabel = dot(dash(w.G42)[2])[1];
export const notNowLabel = publishProblems['upload-interrupted'].buttons[1];

export const placeName: Record<PublishDestinationId, string> = {local: 'A folder on this computer', github: 'GitHub', cloudflare: 'Cloudflare'};

// Issue #48: before Studio has read what GitHub or Cloudflare has now and found the version this project last sent, it
// says when it last sent it, never "up to date": while it checks (a turning ring), or that it could not check (Try again).
const w9 = dash(w.W9);
export const unchecked = {
  headline: (date?: string) => fill(w9[0], {when: date ? formatPublishDate(date) : ''}).trim(),
  checking: (destination: string) => fill(slash(w9[1])[0], {destination}),
  failed: (destination: string) => fill(slash(w9[1])[1], {destination}),
  again: w9[2],
  // An earlier version put back, before Studio has read the place's current version (W10).
  putBack: (date?: string) => fill(w.W10, {when: date ? formatPublishDate(date) : ''}).trim(),
  // Read, with nothing to compare (W11): the record names no version, or the place has none online.
  nothing: (reason: 'no-record' | 'no-live', destination: string) => fill(slash(w.W11)[reason === 'no-live' ? 1 : 0], {destination}),
  publish: w.V10,
};

// Tiles
export const chooser = {title: w.C1, intro: w.C2, comingLater: w.C6, eachOwnSetup: w.C8, connect: w.C10};
export const folded = (name: string) => {const [line, change] = dot(w.C9); return {line: fill(line, {destination: name}), change};};
export function standing(state: PublishState, id: PublishDestinationId, date?: string, checked = id === 'local'): string {
  const [upToDate, notSent, notWritten, attention] = slash(w.C7);
  // Issue #48: GitHub and Cloudflare are "up to date" only when their own version was read and matched.
  if (state === 'in-sync' && !checked) return unchecked.headline(date);
  if (state === 'in-sync') return fill(dot(upToDate)[0] + ' · ' + dot(upToDate)[1], {date: date ? formatPublishDate(date) : ''}).replace(/ · $/, '');
  if (state === 'changes') return id === 'local' ? notWritten : notSent;
  return attention;
}
export const copyOf = (place: string) => {const [line, a, b] = dot(w.C11); return {line: fill(line, {place}), publishElsewhere: a, keep: b};};
const copyParts = dot(w.C11);
export const copyChoices = {publishElsewhere: copyParts[1], keepPublishing: copyParts[2]};

// A folder on this computer
const l1 = dot(w.L1), l7 = dot(w.L7), l9 = dot(w.L9), l13 = dot(w.L13), l19 = dot(w.L19);
export const local = {
  folderLabel: l1[0], change: l1[1], folderErrors: slash(w.L2), tracked: w.L3, inside: w.L4, noGit: w.L5, note: w.L8,
  // L6, without its size when Studio does not know it (the editor counts the files, not their size).
  hosted: (n: number, bytes: number) => fill(bytes > 0 ? byCount(w.L6, n) : byCount(w.L6, n).replace(/ \(about \{size\} more\)$/, ''), {n, size: formatPublishSize(bytes)}),
  publish: l7[0], about: (bytes: number) => fill(l7[1], {size: formatPublishSize(bytes)}),
  steps: l9, stopNote: w.L10, syncedHeadline: w.L11, synced: (date?: string) => fill(w.L12, {when: date ? formatPublishDate(date) : ''}),
  openFolder: l13[1], launch: w.L14, changesHeadline: w.L15, changes: (date?: string) => fill(w.L16, {date: date ? formatPublishDate(date) : ''}),
  missingHeadline: w.L17, missing: (folder: string) => fill(w.L18, {folder}), missingButtons: l19, lost: w.L20, unfinished: dash(w.L21),
};
// L2: one sentence for each refusal of a folder, chosen by the check's state.
const l2 = slash(w.L2);
export const folderError = (state?: string): string => state === 'other-files' ? l2[0] : state === 'inside-project' ? l2[1] : state === 'not-writable' ? l2[2] : state === 'unfinished-other' ? l2[3] : state === 'different-tour' ? l2[4] : '';
const g1 = dot(w.G1), g2 = dot(w.G2), g3 = dot(w.G3), g11 = dot(w.G11), g12 = dot(w.G12), g18 = dot(w.G18), g20 = dot(w.G20), g25 = dot(w.G25), g26 = dot(w.G26);
const describeChoice = (parts: string[]) => {const rest = parts.slice(1).join(' · '), cut = rest.indexOf('. ');return {label: parts[0], description: cut < 0 ? '' : rest.slice(cut + 2)};};
export const github = {
  signInNote: g1[0], signIn: g1[1], afterSignIn: (bytes: number) => fill(g1[2], {size: formatPublishSize(bytes)}),
  code: {intro: g2[0], copy: g2[1], again: g2[2], cancel: g2[3], waiting: g2[4]},
  signedIn: (account: string) => fill(g3[0], {account}), otherAccount: g3[1],
  nameLabel: w.G4, free: (place: string) => fill(w.G5, {place}), accountPage: w.G8, nameRule: w.G9,
  taken: (place: string, title: string, date: string, isPrivate: boolean) => {
    const [line, connect, other] = dot(w.G6);
    const sentence = fill(line.split(' It is ')[0], {place, title, date: formatPublishDate(date)}) + ' It is ' + (isPrivate ? 'private' : 'public') + '.';
    return {sentence, connect, other};
  },
  somethingElse: (place: string) => fill(w.G7, {place}),
  whoLabel: w.G10, anyone: describeChoice(g11), onlyYou: describeChoice(g12),
  webLabel: w.G13, webHint: w.G14, visitors: (address: string) => fill(w.G15, {'web page address': address}), privateWebNote: w.G16,
  webUnavailable: slash(w.G17), publish: g18[0], about: (bytes: number) => fill(g18[1], {size: formatPublishSize(bytes)}), firstNote: w.G19,
  steps: g20, stopNote: w.G22,
  syncedHeadline: w.G23, synced: (date?: string) => fill(w.G24, {when: date ? formatPublishDate(date) : ''}),
  addressRow: {copy: g25[1]}, openOnGithub: g26[0], visibility: (isPrivate: boolean) => (isPrivate ? 'Private' : 'Public'),
  accessNote: g26[1].split('. ').slice(1).join('. '),
  webRow: {copy: dash(dot(w.G27).join(' · '))[0].split(' · ')[1], note: dash(w.G27)[1]}, openTour: dot(w.G28)[0].replace(/ \(web page on\)$/, ''),
  changesHeadline: w.G29, changes: (date?: string) => fill(w.G30, {date: date ? formatPublishDate(date) : ''}), publishChanges: w.G31,
  offline: (when: string) => fill(w.G32, {when}),
  refused: {headline: publishProblems['web-page-refused'].headline, sentence: publishProblems['web-page-refused'].sentence, buttons: publishProblems['web-page-refused'].buttons},
};
export const makePublic = (address: string) => {const [title, body, buttons] = dash(w.G39); const [yes, no] = dot(buttons); return {title, body: fill(body, {'web page address': address}), yes, no};};
export const webOn = (address: string, isPrivate: boolean) => {const [title, body, buttons] = dash(w.G41); const [yes, no] = dot(buttons); const cut = body.indexOf(' (private:');
  return {title, body: fill(cut < 0 ? body : body.slice(0, cut), {'web page address': address}), privateNote: isPrivate && cut >= 0 ? body.slice(cut + 11, -1).trim() : '', yes, no};};
export const webOff = (address: string) => {const [title, body, buttons] = dash(w.G42); const [yes, no] = dot(buttons); return {title: title, body: fill(body, {'web page address': address}), yes, no};};
export const stopPublishing = (place: string) => {const [title, body, buttons, remove] = dash(w.G45); const [yes, no] = dot(buttons); return {title, body, yes, no, remove: fill(remove, {place})};};

// Cloudflare, specified for when it is built
const k4 = dot(w.K4);
// Cloudflare's own panel (cloudflare-panel.tsx) shows its setup; these are what the shared panel still uses.
export const cloudflare = {steps: k4, synced: dash(w.K5)};

// Earlier versions
export const versions = {
  heading: (count: number) => fill(w.V1, {count}), newest: w.V3, putBack: w.V4, note: w.V5,
  source: (source: {kind: string; name?: string; publishedAt?: string}): string => {
    const lines = slash(dash(w.V2)[1]);
    if (source.kind === 'project-version') return fill(lines[0], {name: source.name ?? ''});
    if (source.kind === 'unsaved-edits') return lines[1];
    if (source.kind === 'outside-studio') return lines[2];
    if (source.kind === 'studio') return '';
    return fill(lines[3], {date: source.publishedAt ? formatPublishDate(source.publishedAt) : ''});
  },
  confirm: (destination: PublishDestinationId, date: string) => {const [title, body, buttons] = dash(destination === 'local' ? w.V7 : w.V6); const [yes, no] = dot(buttons); return {title: fill(title, {date: formatPublishDate(date)}), body: fill(body, {date: formatPublishDate(date)}), yes, no};},
  earlierHeadline: (destination: PublishDestinationId) => slash(w.V8)[destination === 'local' ? 1 : 0], earlier: (date?: string) => fill(w.V9, {date: date ? formatPublishDate(date) : ''}), publishMine: w.V10, restoreNote: w.V11, noNew: w.V12,
};
// States that need a person to act
export const missing = {headline: w.M1, sentence: (folder: string) => fill(w.M2, {folder}), buttons: dot(w.M3)};
export const found = {headline: w.M7, sentence: (title: string, date: string) => fill(w.M8, {title, date: formatPublishDate(date)}), place: dot(w.M9), buttons: dot(w.M10), errors: slash(w.M11)};
export const notHere = {headline: w.M12, sentence: w.M13, buttons: dot(w.M14), where: (folder: string, bytes: number) => fill(w.M15, {folder, size: formatPublishSize(bytes)}).split(' Use a different place…')[0]};
export const connect = {headline: w.M19, sentence: w.M20, find: dot(w.M21), hint: w.M22, notAddress: w.M23, notFound: w.M24, found: (title: string) => fill(w.M25, {title}), matches: w.M26, buttons: dot(w.M28), size: (bytes: number) => fill(w.M29, {size: formatPublishSize(bytes)}),
  // Issue #47: the open project against the tour found: another tour (named both), or an empty project the tour is put into.
  different: (project: string, title: string) => fill(w.M30, {project, title}), differentButtons: dot(w.M31),
  empty: (title: string) => fill(w.M50, {title}), emptyButtons: dot(w.M51),
  opened: (title: string, folder: string, website: string) => fill(w.M52, {title, folder, website}),
  // Issue #48: an empty place and a place with something else in it are told apart.
  nothingYet: (place: string) => fill(w.M56, {place}), somethingElse: (place: string) => fill(w.M57, {place})};
// Issue #48: changed outside Studio, with the files GitHub names (the first three, then how many more).
export const outside = {headline: w.M53, sentence: (files: string[], count: number) => {
  const shown = files.slice(0, 3).map(name => '"' + name + '"').join(', ');
  return fill(w.M54, {files: count > 3 ? fill(w.M55, {files: shown, count: count - 3}) : shown});
}};
export const ahead = {headline: w.M32, sentence: (date: string) => fill(w.M33, {date: formatPublishDate(date)}), buttons: dot(w.M34), note: w.M35, confirm: (date: string) => ({title: fill(w.M36, {date: formatPublishDate(date)}), body: fill(w.M37, {date: formatPublishDate(date)}), buttons: dot(w.M38)})};
export const signInNeeded = {headline: w.M39, sentence: (date?: string) => fill(w.M40, {date: date ? formatPublishDate(date) : ''})};
export const moved = {headline: w.M41, sentence: w.M42, plan: dot(w.M43), ok: w.M44, notEmpty: slash(w.M45), buttons: dot(w.M46), note: w.M47, done: (to: string, from: string) => fill(w.M48, {new: to, old: from}), failed: (old: string) => fill(w.M49, {old})};
const keyed = (text: string): [string, string] => {const cut = text.indexOf(': '); return cut < 0 ? [text, ''] : [text.slice(0, cut), text.slice(cut + 2)];};
const lDetail = dot(w.L22), gDetail = dash(w.G43);
export const details = {
  title: w.D1, elsewhere: w.D3, technical: w.D4, whatWent: w.problemDetails, publishedWith: keyed(lDetail[0])[0],
  local: {
    folder: dot(w.L1)[0], open: dot(w.L13)[1], other: dot(w.L19)[2],
    versions: keyed(lDetail[3])[0], kept: slash(keyed(lDetail[3])[1])[0], notKept: slash(keyed(lDetail[3])[1])[1],
    size: keyed(lDetail[4])[0], launch: lDetail[5],
  },
  github: {
    account: keyed(dot(gDetail[1])[0])[0], signOut: dot(gDetail[1])[1],
    who: keyed(dot(gDetail[2])[0])[0], whoChange: dot(gDetail[2])[1],
    whoPrivate: slash(keyed(dot(gDetail[2])[0])[1])[0].replace(/ \(private\)$/, ''), whoPublic: slash(keyed(dot(gDetail[2])[0])[1])[1].replace(/ \(public\)$/, ''),
    web: keyed(dot(gDetail[3])[0])[0], webOff: slash(keyed(dot(gDetail[3])[0])[1])[0], haveServe: slash(dot(gDetail[3])[1])[0], turnOff: dot(gDetail[3])[2],
    servedAt: (address: string) => fill(slash(dot(gDetail[3])[1])[1] ?? '', {address}),
    folder: dot(gDetail[4])[0], open: dot(gDetail[4])[1], move: dot(gDetail[4])[2],
    size: keyed(gDetail[5])[0],
  },
  cloudflare: {scene: keyed(dash(w.K6)[1])[0], tour: keyed(dash(w.K6)[2])[0], folder: dash(w.K6)[3]},
};
// "{n} of {total} …": the second form for one of several, the third for the only one.
const ofTotal = (text: string, n: number, total: number) => {const forms = countForms(text); return total === 1 && n === 1 && forms[2] ? forms[2] : n === 1 && forms[1] ? forms[1] : forms[0];};
// Scene files hosted somewhere else (README 5.16, 6.7 D5 to D17): the Scene files screen and the lines before publishing.
export const sceneFiles = {
  headline: w.D5, sentence: w.D6, address: w.D7, notHttps: w.D10, other: w.D11, done: dot(w.D13)[0], putBack: dot(w.D13)[1], where: w.D15,
  // D8, D9, D14, D16, D17 give their forms for one after " / " (countForms): "1 of 3 scenes loads", "The scene loads".
  allFound: (count: number, bytes: number) => fill(byCount(w.D8, count), {count, size: formatPublishSize(bytes)}).replace(/ \(saves 0 (?:bytes|MB)\)/, ''),
  notFound: (count: number, total: number, names: string) => fill(ofTotal(w.D9, count, total), {count, total, names}),
  someFound: (found: number, total: number, bytes: number) => {
    const [many, one, otherOne] = countForms(w.D14), cut = many.indexOf(' The other scenes');
    const rest = found >= total ? '' : total - found === 1 ? otherOne : many.slice(cut + 1);
    return fill([found === 1 ? one : many.slice(0, cut), rest].filter(Boolean).join(' '), {found, total, size: formatPublishSize(bytes)}).replace(/ \(saves 0 (?:bytes|MB)\)/, '');
  },
  fromAddress: (n: number, total: number) => fill(ofTotal(w.D16, n, total), {n, total}),
  stillSent: (n: number, total: number) => fill(ofTotal(w.D17, n, total), {n, total}),
};
// A problem from the status
// {place unchanged} is the destination's (README main 6.5); a value the desktop did not give never shows as a placeholder.
// GitHub not reached is one problem wherever it shows (status, Connect, setup, versions, the web page switch):
// no-answer's headline, sentence and Try again. The sign-in check that could not reach GitHub says the same.
export const reachCodes: readonly string[] = ['no-answer', 'sign-in-unreachable'];
export function problemText(code: PublishProblemCode, values: Record<string, PublishValue>, destination: PublishDestinationId = 'github') {
  if (code === 'sign-in-unreachable') code = 'no-answer';
  const entry = publishProblems[code];
  const shown = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, typeof value === 'number' ? value.toLocaleString('en-GB') : value]));
  return {...fillProblem(code, entry, {'place unchanged': placeUnchanged[destination], ...shown}), buttons: [...entry.buttons] as string[]};
}
/** "{done} of {total} files" (L9), "{done} of 1 file" for one file. */
export const filesOf = (done: number, total: number): string => fill(byCount(local.steps[4], total === 1 ? 1 : 2), {done: done.toLocaleString('en-GB'), total: total.toLocaleString('en-GB')});
// sent/total: bytes; files: {done, total} files (a folder on this computer, issue #46: building and writing both count).
export function stepLabel(destination: PublishDestinationId, step: PublishStep, sent?: number, total?: number, files?: {done?: number; total?: number}): string {
  const parts = destination === 'local' ? local.steps : destination === 'cloudflare' ? cloudflare.steps : github.steps;
  const index: Record<PublishDestinationId, Partial<Record<PublishStep, number>>> = {
    local: {checking: 0, building: 1, writing: 2, verifying: 3},
    github: {checking: 0, building: 1, sending: 2, verifying: 4, 'waiting-for-web-page': 5},
    cloudflare: {checking: 0, building: 1, 'sending-scene-files': 2, sending: 3, verifying: 4},
  };
  const label = parts[index[destination][step] ?? 0] ?? '';
  // A long read of the tour's files: checking it, building (Cloudflare reads every file the first time) and the check
  // at the end each say how many files of how many (README 5.2), for every destination.
  if ((step === 'checking' || step === 'verifying' || step === 'building' && destination !== 'local') && files?.done !== undefined && files.total) return label + ' · ' + filesOf(files.done, files.total);
  if (destination === 'local' && (step === 'building' || step === 'writing')) {
    const count = files?.done !== undefined && files.total ? filesOf(files.done, files.total) : '';
    const size = step === 'writing' && sent !== undefined && total ? fill(local.steps[5], {sent: formatPublishSize(sent), total: formatPublishSize(total)}) : '';
    return [label, count, size].filter(Boolean).join(' · ');
  }
  return step === 'sending' && destination === 'github' && sent !== undefined && total ? label + ' · ' + fill(github.steps[3], {sent: formatPublishSize(sent), total: formatPublishSize(total)}) : label;
}
export const closeLabel = w.E8;export const wordingTitle = w.E1;

// Before publishing (issue #44): one line per scene.
export const readiness = {headline: w.W1, sentence: w.W2, buttons: dot(w.W3), show: w.W4,
  line(line: SceneReadinessLine): string {
    const values = {reference: line.reference ?? ''};
    if (line.topic === 'collision') return fill(ready.collision[line.reason as keyof typeof ready.collision] ?? ready.collision.none, values).replace('  ', ' ');
    if (line.topic === 'stereo') return (line.viewpointName !== undefined ? fill(ready.stereoView, {name: line.viewpointName}) + ' ' : '') + fill(line.reason === 'outdated' && line.viewpointName !== undefined ? ready.stereo.outdatedView : ready.stereo[line.reason as keyof typeof ready.stereo] ?? ready.stereo.unreadable, values);
    const own = fill(ready.picture[line.reason as keyof typeof ready.picture] ?? ready.picture.none, values).replace(' file  is', ' file is');
    return own + ' ' + ready.fallback[line.fallback ?? 'none'];
  }};

/** Shown with a turning ring while the panel reads where the tour is published. A large tour takes a while. */
export const checkingTour = 'Checking this tour and where it is published. A large tour can take a minute.';
/** Shown with a turning ring while Studio reads its saved Cloudflare connection. */
export const checkingConnection = 'Checking the Cloudflare connection.';

/** The publishing view before its first stage reports. */
// Stop when it can't be used says why, on screen (W12), in place of the note that stopping is safe; W13 while GitHub
// builds the web page, where Stop only stops the waiting.
export const cannotStop = (destination: PublishDestinationId) => slash(w.W12)[destination === 'local' ? 0 : destination === 'github' ? 1 : 2];
export const stopWaitingNote = w.W13;
// Lines the panel used to write itself (item 6): each now from a table.
export const panelLines = {
  cannotOpen: slash(w.M11)[0],
  movedFrom: (to: string, from: string) => fill(w.M48, {new: to, old: from}).replace(/ Show old folder$/, ''), showOld: 'Show old folder',
  moveFailed: (old: string) => fill(w.M49, {old}),
  movePrepare: slash(w.W14)[0], choiceNotSaved: slash(w.W14)[1],
  space: (needed: number, free: number) => {const parts = dot(w.M43); return [fill(parts[2], {size: formatPublishSize(needed)}), fill(parts[3].replace(' on {drive}', ''), {free: formatPublishSize(free)})].join(' · ');},
  lastPublished: (date: string) => dot(w.M27)[2] + ' ' + formatPublishDate(date),
};
export const gettingReady = 'Getting ready to publish';
export const gettingReadyNote = 'Checking the tour and the place it goes to. Nothing has been sent yet.';
