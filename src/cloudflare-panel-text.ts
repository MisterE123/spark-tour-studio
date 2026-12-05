// Every string the Cloudflare part of the publish panel shows, cut out of cloudflareWording (the K rows of
// specs/publishing/cloudflare/README.md section 6), cloudflareLines, cloudflareProblems and the shared
// problem table. Like publish-panel-text.ts it never writes a sentence of its own; tests/cloudflare-panel-text.test.mjs
// checks that every static string here is found in those tables.
import {
  byCount, cloudflareDashboardPages, cloudflareLines as l, cloudflareProblem, cloudflareProblemKey, cloudflareWording as k, fill, fillProblem, formatPublishDate, formatPublishSize, publishProblems, publishWording as w,
} from './publish-wording';
import type {CloudflareDashboardPage, CloudflarePermission, PublishProgress, PublishValue} from './publish-model';

const dot = (text: string): string[] => text.split(' · ');
const dash = (text: string): string[] => text.split(' — ');
const slash = (text: string): string[] => text.split(' / ');
const when = (date?: string) => date ? formatPublishDate(date) : '';
const count = (n: number) => n.toLocaleString('en-GB');
export {formatPublishSize};

export const tile = {name: dash(k.C5)[0], sentence: dash(k.C5)[1], experimental: l.experimental};

// Connect (K1, K7 to K14, README 15 items 2 and 9)
const k10 = k.K10, k10cut = k10.indexOf('Create one free ↗'), k12 = k.K12;
const k14 = dot(k.K14);
export const connect = {
  intro: k.K1, reach: l.reach, openPage: k.K7, field: k.K8, button: k.K9,
  noAccount: k10.slice(0, k10cut).trim(), createFree: 'Create one free ↗', afterCreate: k10.slice(k10cut + 'Create one free ↗'.length).replace(/^, /, '').trim(),
  refused: k.K11,
  lacks: (allows: string[]) => k12.replace('{publish websites / use storage / see your account / add your own addresses}', allows.join(', ')),
  missing: (permissions: CloudflarePermission[]) => fill(l.missing, {permission: permissions.map(p => p.label + ': ' + p.role).join(', ')}),
  whichAccount: k.K13, pasteAgain: l.pasteAgain,
  connected: (account: string) => fill(k14[0], {account}), otherAccount: k14[1],
  wrongAccount: (account: string) => fill(l.wrongAccount, {account}), encryption: l.encryptionUnavailable, wait: l.connectWait,
  noExpiry: l.noExpiry,
};
export const noAnswer = cloudflareProblem('no-answer');
export const unexpected = {headline: publishProblems.unexpected.headline, sentence: fill(publishProblems.unexpected.sentence, {'place unchanged': l.placeUnchanged}), button: publishProblems.unexpected.buttons[0]};

// The notice (K50)
const k50 = dash(k.K50);
export const notice = {title: k50[0], body: k50[1], licence: k50[2], accept: dot(k50[3])[0], cancel: dot(k50[3])[1]};

// Guided setup (K41 to K48)
const k41 = slash(k.K41), k42 = dash(k.K42), k43 = dash(k.K43), k46 = dash(k.K46), k48 = dash(k.K48);
const answer = (part: string) => {const [label, note] = dot(part.replace(/ ·$/, '')); return {label: label.trim(), note: (note ?? '').trim()};};
export const guide = {
  facts: (bytes: number, files: number | undefined) => fill(files === undefined ? k41[0].replace(', {files} files', '') : k41[0], {size: formatPublishSize(bytes), files: files === undefined ? '' : count(files)}),
  noneLarge: k41[1], large: (n: number, bytes: number) => fill(n === 1 ? k41[3] : k41[2], {n, size: formatPublishSize(bytes)}),
  where: k42[0],
  whereAnswers: slash(k42[1]).map(answer),
  example: (address: string) => ({example: address}),
  elsewhere: k.K44,
  paidTitle: k43[0], paidSentence: (files: number) => fill(k43[1], {files: count(files)}),
  paidAnswers: slash(k43[2]).map(answer), keepFree: k.K45,
  recommended: (setup: string) => fill(k46[0], {setup}),
  cost: (cost: string) => fill(slash(k46[2])[0], {cost}),
  todo: (which: 'nothing' | 'storage' | 'paid') => {
    const line = slash(k46[2]).slice(1).join(' / ');
    const [head, rest] = [line.slice(0, line.indexOf('{')), line.slice(line.indexOf('}') + 1)];
    const choice = line.slice(line.indexOf('{') + 1, line.indexOf('}')).split(' / ')[which === 'nothing' ? 0 : which === 'storage' ? 1 : 2];
    return head + choice + rest;
  },
  use: dot(k46[3])[0], compare: dot(k46[3])[1], paidPath: k.K47, separate: (count: number) => fill(byCount(dash(l.separateAccount)[0], count), {count}), anyway: dash(l.separateAccount)[1],
  staysWhereItIs: l.staysWhereItIs,
};
const card = (line: string) => {const [setup, why, cost] = dash(line); return {setup, why, cost};};
export const cards = {free: card(l.cardFree), storage: card(l.cardStorage), paid: card(l.cardPaid), own: {suffix: dash(l.cardOwn)[0], why: dash(l.cardOwn)[1]}};
const row = (line: string) => {const [where, month, todo] = dot(line); return {where, month, todo};};
export const compare = {
  title: k48[0], columns: dot(k48[1]), fast: slash(k48[2])[0], region: slash(k48[2])[1], notFaster: slash(k48[2])[2],
  whyNot: k48[3], whyNotAnswer: l.whyNotStorage, choose: k48[4],
  rows: {free: row(l.rowFree), storage: row(l.rowStorage), paid: row(l.rowPaid), own: row(l.rowOwn), elsewhere: row(l.rowElsewhere)},
};

// Name and publish (K2, K3a, K3b, K15 to K17)
const k2 = dash(k.K2), k15 = slash(k.K15), k16 = dash(k.K16), k16lines = slash(k16[1]);
const held = dot(k15[1]);
export const setup = {
  nameLabel: k2[0], link: (address: string) => fill(k2[1], {address}),
  free: (address: string) => fill(k15[0], {address}),
  holdsThis: (address: string, title: string, date: string) => fill(held[0], {address, title, date: when(date)}), connectThat: held[1], orOther: held[2],
  somethingElse: k15[2], rule: k15[3],
  accountLabel: k16[0], accountNote: k16lines[0], accountFree: (name: string) => fill(k16lines[1], {name}), accountTaken: k16lines[2],
  allWeb: k.K3a, someLarge: (n: number, bytes: number) => fill(byCount(k.K3b, n), {n, size: formatPublishSize(bytes)}), public: k.K17,
};

// L9's "{done} of {total} files", "{done} of 1 file" for one (as publish-panel-text's filesOf).
const filesOf = (done: number, total: number) => fill(byCount(dot(w.L9)[4], total === 1 ? 1 : 2), {done: count(done), total: count(total)});
// Publishing (K4, K18, K19)
const k4 = dot(k.K4);
export const steps = {checking: k4[0], building: k4[1], storage: k4[2], sending: k4[4], online: k4[6], verifying: k4[7]};
export function stepLabel(progress: PublishProgress): string {
  const step = progress.step;
  const of = (label: string) => progress.sentFiles !== undefined && progress.totalFiles ? label + ' · ' + fill(k4[3], {sent: count(progress.sentFiles), total: count(progress.totalFiles)}) : label;
  // A long read of the tour's files (checking it, reading every file the first time, the check at the end): L9's count.
  const read = (label: string) => progress.sentFiles !== undefined && progress.totalFiles ? label + ' · ' + filesOf(progress.sentFiles, progress.totalFiles) : label;
  if (step === 'checking') return read(steps.checking);
  if (step === 'building') return read(steps.building);
  if (step === 'sending-scene-files') {
    const present = progress.presentFiles ?? 0;
    if (!present) return of(steps.storage);
    if (!progress.totalFiles) return steps.storage + ' · ' + fill(byCount(l.allStored, present), {n: count(present)});
    return of(steps.storage) + ' · ' + fill(l.alreadyStored, {n: count(present)});
  }
  if (step === 'sending' || step === 'writing') return of(steps.sending);
  if (step === 'waiting-for-web-page') return steps.online;
  return read(steps.verifying);
}
export const stopNote = k.K18;
// "1 second", not "1 seconds": K19 and the two lines below give their form for one after " / ".
const inSeconds = (text: string, n: number) => fill(byCount(text, n === 0 ? 2 : n), {n});
export const slowDown = (seconds: number) => inSeconds(k.K19, seconds);
// Not Cloudflare asking to slow down: a request got no answer and is tried again by itself.
export const retryWait = (seconds: number) => inSeconds(l.retryWait, seconds);
// Storage was only just switched on: Cloudflare is not ready to take files yet.
export const storageReady = (seconds: number) => inSeconds(l.storageReady, seconds);
// Leftovers of an unfinished publish from this project (desktop/cloudflare/leftovers.cjs).
const leftoverReasons: Record<string, string> = {older: l.leftoversOlder, 'holds-files': l.leftoversHoldsFiles, 'not-ours': l.leftoversNotOurs, 'other-versions': l.leftoversOtherVersions};
export const versionShape = {copy: l.copyVersionShape, copied: l.versionShapeCopied};
export const deleteOutcome = (deleted: number, skipped: number) => [
  deleted === 1 ? l.deletedVersion : deleted > 1 ? fill(l.deletedVersions, {n: deleted}) : l.nothingDeleted,
  skipped === 1 ? l.skippedVersion : skipped > 1 ? fill(l.skippedVersions, {n: skipped}) : '',
].filter(Boolean).join(' ');
export const leftovers = {
  note: (names: string[]) => fill(l.leftoversNote, {names: names.join(', ')}),
  check: l.leftoversCheck, checking: l.leftoversChecking, remove: l.leftoversRemove, dismiss: l.leftoversDismiss, notDone: l.leftoversNotDone, tag: l.leftoverTag,
  line: (item: {name: string; state: string; reason?: string}) => item.state === 'removable' ? fill(l.leftoversRemovable, {name: item.name})
    : item.state === 'removed' ? fill(l.leftoversRemoved, {name: item.name})
      : item.state === 'gone' ? fill(l.leftoversGone, {name: item.name})
        : fill(l.leftoversKept, {name: item.name, reason: leftoverReasons[item.reason ?? ''] ?? l.leftoversNoAnswer}),
};

// After publishing (K5, K20 to K24, K37)
const k5 = dash(k.K5), k22 = dash(k.K22), k23 = dash(k.K23), k24 = dash(k.K24), k21 = dash(k.K21);
export const synced = {headline: k5[0], sentence: (date?: string) => fill(k5[1], {when: when(date)}), copy: dot(k5[2])[1], open: dot(k5[2])[2]};
export const switching = {headline: k21[0], sentence: k21[1]};
export const changes = {headline: dash(l.changes)[0], sentence: (date?: string) => fill(dash(l.changes)[1], {date: when(date)}), publish: w.G31};
// README 5.3: "M32 to M38 of the main design, with 'online' for 'on GitHub'"; V8 to V10 likewise.
const online = (text: string) => text.replace('The tour on GitHub', 'The tour online').replace('the newest version on GitHub', 'the tour online').replace('The newest version on GitHub', 'The tour online');
export const elsewhere = {
  headline: online(w.M32), sentence: (date: string) => fill(w.M33, {date: when(date)}), buttons: dot(w.M34), note: w.M35,
  confirm: (date: string) => ({title: fill(w.M36, {date: when(date)}), body: online(fill(w.M37, {date: when(date)})).replace('newest version on GitHub', 'version online'), buttons: dot(w.M38)}),
};
export const earlier = {sentence: (date?: string) => online(fill(w.V9, {date: when(date)})), publishMine: w.V10, restoreNote: w.V11.replace('what is on GitHub', 'what is online')};
export const versions = {note: k.K20, earlierHeadline: l.earlierOnline};
export const putBack = (date: string) => ({title: fill(k22[0], {date: when(date)}), body: fill(k22[1], {date: when(date)}), yes: dot(k22[2])[0], no: dot(k22[2])[1]});
export const notHere = {headline: k23[0], sentence: k23[1], connect: dot(k23[2])[0], elsewhere: dot(k23[2])[1]};
export const signIn = {headline: k24[0], sentence: (date?: string) => fill(k24[1], {date: when(date)}), connect: k24[2]};

// Details (K6, K30, K38, K40)
const k6 = dash(k.K6), keyed = (text: string) => text.slice(0, text.indexOf(': '));
const k30 = dash(k.K30), k38 = dash(k.K38), k40 = dash(k.K40);
export const details = {
  publishedWith: keyed(k6[0]), account: keyed(k6[1]), disconnect: dot(k6[1])[1], address: keyed(k6[2]), size: keyed(k6[3]),
  sizeLine: (bytes: number, files: number | undefined, limit: number) => files === undefined ? formatPublishSize(bytes) : fill(slash(k6[3].slice(k6[3].indexOf(': ') + 2))[0], {size: formatPublishSize(bytes), count: count(files), limit: count(limit)}),
  about: k6[5].replace(/ \(K50\)$/, ''), tours: dot(k6[6])[0], elsewhere: dot(k6[6])[1], stop: dot(k6[6])[2],
  technical: w.D4, worker: (name: string) => fill(k40[0], {name}), accountId: k40[1], versionId: k40[2], openInCloudflare: k40[4],
};
// Own address (K6, K12, K25 to K28, K57 to K62; README 5.3 and 6.4)
const k25 = dash(k.K25), k28 = dash(k.K28), k57 = dash(k.K57), k59 = slash(k.K59), k6address = k6[2].slice(k6[2].indexOf(': ') + 2), k6own = slash(k6address);
export const ownAddress = {
  use: dot(k6own[0])[1], change: dot(k6own[1])[1], remove: dot(k6own[1])[2],
  title: k28[0], sentence: k28[1], field: k28[2], yes: dot(k28[3])[0], no: dot(k28[3])[1],
  pendingHeadline: k25[0], pending: (hostname: string, address: string) => fill(k25[1], {hostname, address}), checkAgain: k25[2],
  notInAccount: (domain: string) => fill(k.K26, {domain}).replace(' Add the domain in Cloudflare ↗, or leave this empty and keep the link you have.', ''),
  notInAccountAdd: 'Add the domain in Cloudflare ↗', notInAccountOr: ', or leave this empty and keep the link you have.',
  inUse: (hostname: string) => fill(k.K27, {hostname}),
  notValid: k.K62,
  connectAgain: dot(dash(k.K32)[2])[0], openTokenPage: k.K7,
  adding: (hostname: string) => fill(k59[0], {hostname}), removing: (hostname: string) => fill(k59[1], {hostname}), checking: (hostname: string) => fill(k59[2], {hostname}),
  confirmRemove: (hostname: string, address: string) => ({title: fill(k57[0], {hostname}), body: fill(k57[1], {hostname, address}), certificate: fill(k57[2], {hostname}), yes: dot(k57[3])[0], no: dot(k57[3])[1]}),
  notRemoved: (hostname: string, old: string) => fill(k.K58, {hostname, 'old hostname': old}),
  certificateStays: (hostname: string) => fill(k.K60, {hostname}),
  notAttached: (address: string, hostname: string) => fill(k.K61, {address, hostname}),
};
// A new name (K63 to K68; README 6.5, 16.6). The name field reuses `setup` (K2, K15).
const k64 = dash(k.K64), k65 = dash(k.K65), k66 = slash(k.K66), k67 = dash(k.K67), k68 = dash(k.K68), k68lines = slash(k68[0]);
export const newName = {
  open: k.K63, title: k64[0], sentence: k64[1],
  oldLink: (oldAddress: string) => fill(k64[2], {'old address': oldAddress}),
  // One own address, or several (listed with commas); none: only an own address survives a new name.
  ownMoves: (own: string[]) => own.length === 1 ? fill(slash(k64[3])[0], {'own address': own[0]}) : fill(slash(k64[3])[1], {'own addresses': own.join(', ')}), onlyOwn: slash(k64[3])[2],
  sentAgain: (bytes: number) => fill(k64[4], {size: formatPublishSize(bytes)}),
  yes: dot(k64[5])[0], no: dot(k64[5])[1],
  oldHeadline: k65[0], oldSentence: (oldAddress: string) => fill(k65[1], {'old address': oldAddress}),
  removeMeans: slash(k65[2])[0], keepMeans: slash(k65[2])[1], remove: dot(k65[3])[0], keep: dot(k65[3])[1],
  removing: k66[0], moving: k66[1], keeping: k66[2],
  left: (hostname: string, oldAddress: string) => fill(k67[0], {hostname, 'old address': oldAddress}), moveNow: k67[1],
  unfinishedHeadline: dash(k.K69)[0], unfinished: (newAddress: string, oldAddress: string) => fill(dash(k.K69)[1], {'new address': newAddress, 'old address': oldAddress}),
  finish: dot(dash(k.K69)[2])[0], checkAgain: dot(dash(k.K69)[2])[1], drop: dot(dash(k.K69)[2])[2],
  oldStays: (oldAddress: string) => fill(k.K70, {'old address': oldAddress}),
  removed: k68lines[0], refused: (oldAddress: string) => fill(k68lines[1], {'old address': oldAddress}), notRemoved: (oldAddress: string) => fill(k68lines[2], {'old address': oldAddress}), tryAgain: k68[1],
};
export const stopPublishing = {title: k30[0], body: k30[1], yes: dot(k30[2])[0], no: dot(k30[2])[1], remove: k30[3]};
const k38cut = k38[1].indexOf('To stop the token');
export const disconnect = {title: k38[0], body: k38[1].slice(0, k38cut).trim(), deleteNote: k38[1].slice(k38cut), yes: dot(k38[2])[0], no: dot(k38[2])[1]};

// Problems: Cloudflare's wording, the shared table otherwise, with {place unchanged} filled in. K31 for storage-off.
const k31 = dash(k.K31);
export function problem(code: string, values: Record<string, PublishValue>) {
  const shown = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, typeof value === 'number' ? count(value) : key === 'date' && typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value) ? when(value) : value]));
  const filled = {'place unchanged': l.placeUnchanged, ...shown} as Record<string, PublishValue>;
  const entry = code === 'storage-off' ? {headline: k31[0], sentence: byCount(k31[1], Number(values.n)) + ' ' + k31[3], buttons: dot(k31[2])} : cloudflareProblem(code, values);
  const allows = (value: string) => value.replace('{publish websites / use storage}', String(values.allows ?? slash('publish websites / use storage')[0]));
  // A value the desktop did not give never shows as a placeholder (publish-wording fillProblem).
  const words = fillProblem(cloudflareProblemKey(code, values), {headline: allows(entry.headline), sentence: allows(entry.sentence)}, filled);
  // "(The files, scene name first, with sizes)" marks where the panel lists them (README main 6.5); it is not read out.
  if (code === 'place-gone' && values.taken === 'yes' && typeof values.name === 'string' && values.name) {
    return {headline: fill(l.placeTakenHeadline, {name: values.name}), sentence: fill(l.placeTaken, {name: values.name}), buttons: [...entry.buttons] as string[]};
  }
  return {headline: words.headline, sentence: words.sentence.replace(/ \(The files, scene name first, with sizes\)$/, ''), buttons: [...entry.buttons] as string[]};
}

// Your tours on Cloudflare (K49, K51 to K56)
const k49 = dash(k.K49), k51 = dash(k.K51), k52 = dash(k.K52), k53 = dash(k.K53), k54 = dash(k.K54), k56 = dash(k.K56);
const k49actions = slash(k49[5]), k51rows = dot(k51[2]);
export const tours = {
  title: k51[0], account: (account: string) => fill(k51[1], {account}),
  workers: (n: number, limit: number, m: number) => fill(k51rows[0], {n, limit, m}),
  paid: (n: number) => fill(byCount(k51rows[2], n), {k: n}),
  estimated: (total: number) => fill(k51[3], {total}), assumptions: k51[4],
  charges: dot(k51[5])[0], stopPaying: dot(k51[5])[1], back: dot(k51[5])[2],
  rows: dot(l.accountRows),
  thisProject: dot(k49[0])[1], copy: dot(k49[1])[1], open: dot(k49[1])[2],
  size: (files: number, bytes?: number) => bytes === undefined ? fill(dot(k49[2])[0].replace('{size} at the web address, ', ''), {files: count(files)}) : fill(dot(k49[2])[0], {size: formatPublishSize(bytes), files: count(files)}),
  // K49's storage part and K51's storage row: only when the list says what the tour, or the account, keeps in storage.
  inStorage: (bytes: number) => fill(dot(k49[2])[1], {size: formatPublishSize(bytes)}),
  storageUsed: (bytes: number) => fill(k51rows[1], {size: formatPublishSize(bytes)}),
  storageLags: (bytes: number) => fill(l.storageLags, {size: formatPublishSize(bytes)}),
  versions: (n: number, date: string) => {const [kept, last] = dot(k49[3]); return fill(byCount(kept, n) + ' · ' + last, {n, date: when(date)});},
  cost: (cost: number) => fill(k49[4], {cost}),
  takeDown: dot(k49actions[0])[0], deleteVersions: dot(k49actions[0])[1], deleteAll: dot(k49actions[0])[2],
  takenDown: dot(k49actions[1])[0], online: dot(k49actions[1])[1],
  stopsCosting: l.stopsCosting, loading: l.loading, notDone: l.notDone,
};
export const takeDown = (title: string, address: string, own = '') => ({title: fill(k52[0], {title}), body: fill(own ? k52[1].replace('{address} stops working.', l.bothStop) : k52[1], {address, 'own address': own}), yes: dot(k52[2])[0], no: dot(k52[2])[1]});
// K53 always says what happens in storage: the size when it is known, that there is none, or that Studio cannot
// tell (undefined). `newer`: versions newer than the one online (an earlier version was put back): they are
// deleted too, and the title says "other" rather than "earlier"; the version online is never deleted.
export const deleteVersions = (n: number, title: string, storageBytes?: number, newer = 0) => {
  // K53 and its lines give their form for one version after " / " ("Delete the earlier version", "only it used").
  const one = (text: string) => byCount(text, n === 1 ? 1 : 2);
  const body = one(k53[1]).split(' ').filter(Boolean).join(' ');
  const storage = body.indexOf(' {size} of files in storage');
  const end = body.indexOf('This can\'t be undone.');
  const without = (line: string) => storage < 0 ? body : body.slice(0, storage) + ' ' + line + ' ' + body.slice(end);
  let shown = storageBytes ? fill(body, {size: formatPublishSize(storageBytes)}) : without(one(storageBytes === 0 ? l.deleteFreesNothing : l.deleteFreesUnknown));
  if (newer > 0) shown = shown.replace('The tour online stays as it is.', newer === 1 ? l.deleteOtherOnline : fill(l.deleteOthersOnline, {newer}));
  return {title: fill(one(newer > 0 ? l.deleteOthersTitle : k53[0]), {n, title}), body: shown, yes: dot(k53[2])[0], no: dot(k53[2])[1]};
};
export const deleteTour = (title: string, address: string, n: number, name: string, storageBytes?: number) => ({
  title: fill(k54[0], {title}),
  // K54 gives its form for one earlier version after " / "; none, or no storage figure, leaves that part out.
  body: (() => {
    const body = byCount(k54[1], n === 1 ? 1 : 2), versions = n === 1 ? 'its earlier version' : 'its {n} earlier versions';
    const whole = versions + ", and {size} of files in Cloudflare's storage", what = n && storageBytes ? ', ' + whole : n ? ' and ' + versions : storageBytes ? " and {size} of files in Cloudflare's storage" : '';
    return fill(body.replace(', ' + whole, what), {address, n, size: storageBytes ? formatPublishSize(storageBytes) : ''});
  })(),
  type: fill(k54[2], {name}), mismatch: l.typeMatch, yes: dot(k54[3])[0], no: dot(k54[3])[1],
});
export const onlyYou = {title: k56[0], plan: k56[1], domains: k56[2], storage: k56[3], billing: dot(k56[4])[0], done: dot(k56[4])[1], title2: l.stopPayingTitle};

// Links into the dashboard (README 15 item 6)
export const dashboardLabel = (page: CloudflareDashboardPage) => cloudflareDashboardPages[page].label;
export const openStorage = l.openStorage;
