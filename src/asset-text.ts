// Every visible string and accessible name of the asset manager and the scene list (issue #42), from
// specs/assets/README.md section 8. `assetWording` is the table as written there (IDs A, R, X, S, D, F;
// tests/asset-wording.test.mjs compares it with the README); `assetText` cuts it into the pieces the
// components and checks use, so no component writes a sentence of its own.
// This file imports nothing, so the tests load it with Node's type stripping.

export const assetWording = {
  "A1": "Assets",
  "A2": "Asset",
  "A3": "Search assets",
  "A4": "All · Not used {n} · Missing {n}",
  "A5": "Scene files · Objects · Images · Sounds · Videos · Pages and documents · Background splats · Old scene files",
  "A6": "{group}, {n}, collapse / expand",
  "A7": "{size} · {n} places / 1 place / Not used",
  "A8": "On the web · {n} places",
  "A9": "Missing · Too large for GitHub",
  "A10": "{shown} of {total} assets",
  "A11": "Add files…",
  "A12": "Add pictures, sounds, videos, objects or pages. They wait here until you use them.",
  "A13": "Delete all not used…",
  "A14": "No asset has that name.",
  "A15": "More for {name}",
  "A16": "Object · Image · Sound · Video · Page · Document · Background splat · Scene files",
  "A17": "ASSET",
  "A18": "Select an asset in the list to see where it is used.",
  "A19": "Kind · Size · Where",
  "A20": "In the project folder / Linked from {folder} / On the web",
  "A21": "Used in {n} places. / Used in 1 place.",
  "A22": "Studio can't find this file. It was in {folder}. Every place that uses it shows nothing until you find it. · Find file…",
  "A23": "Not used. It stays in the project until you delete it.",
  "A24": "Not used. Undo can still bring it back, so it is kept until you close the project.",
  "A25": "{size} is more than GitHub accepts (100 MB per file). Publishing to GitHub stops at this file. Use a smaller file, or publish with Cloudflare.",
  "A26": "Over 25 MB: Cloudflare keeps it in its storage. Studio does this for you.",
  "A27": "Visitors can turn this object in the object inspector. The scene stays in memory while they do, so keep objects small.",
  "A28": "Used in",
  "A29": "Go to {place}",
  "A30": "{scene} › Bubble “{label}” · {scene} › View “{name}” · {scene} › View “{name}” › Sound · {scene} › Scene sound · {scene} › Background · {scene} › Scene picture · Tour settings › Cover image · Branding › Logo · Branding › Browser icon · Branding › Share image · {scene} › 3D preview for VR · {scene} › View “{name}” › 3D preview for VR",
  "A31": "Open in object inspector",
  "A32": "Replace… · Rename · Show in folder · Remove from tour… · Delete…",
  "A33": "Find file…",
  "A34": "Rename",
  "A35": "Replace…",
  "A36": "Show where it is used",
  "A37": "Show in folder",
  "A38": "Remove from tour…",
  "A39": "Delete…",
  "A40": "“{name}” replaced in {n} places. Undo puts the old file back. (The old file's row: “{file name} (old file)”)",
  "A41": "Renamed to “{name}”.",
  "A42": "Another {kind} is already called “{name}”.",
  "A43": "Give it a name.",
  "A44": "That is not {a kind}. Choose {a kind} file.",
  "A45": "That is the file it already uses.",
  "A46": "Found “{name}”. Every place that uses it shows it again.",
  "A47": "Added {n} files. They are under Not used until you use them.",
  "A48": "“{name}” removed from {n} places. The file is still in the project. Undo puts it back.",
  "A49": "Deleted {n} files ({size}) — they are in the Recycle Bin.",
  "A50": "No assets yet. Pictures, sounds, videos and objects you add to scenes, bubbles and branding appear here, with where each is used.",
  "A51": "{n} files are missing. · Show in Assets",
  "A52": "Streamed SOG · {n} detail levels · Single-file SOG · SOG folder · Collision",
  "A53": "{kind} · {size} · Used by {scene} / Used by {n} scenes",
  "A54": "Reading file sizes…",
  "A55": "Studio couldn't read the file sizes. · Try again",
  "A56": "{scene} / {scene} collision",
  "A57": "Go to scene",
  "A58": "Scene files keep the name of their file or folder.",
  "A59": "A scene needs its files. Use Replace scene files… to change them.",
  "A60": "A scene uses these files. Delete the scene in the Scenes tab first.",
  "A61": "Adding the chosen files to the project…",
  "A62": "Moving the files to the Recycle Bin…",
  "R1": "REMOVE FROM TOUR",
  "R2": "Remove “{name}” from the tour?",
  "R3": "It is used in {n} places. Each one loses it:",
  "R4": "{place}: the bubble keeps its story, with no object to turn.",
  "R5": "{place}: the image block is left empty.",
  "R6": "{place}: no sound plays.",
  "R7": "{place}: the background becomes the plain colour.",
  "R8": "{place}: Studio uses the start scene's picture instead. / the scene uses its starting view's picture.",
  "R9": "{place}: not shown.",
  "R10": "The file stays in the project and is listed under Not used. Undo puts it back everywhere.",
  "R11": "Remove from tour · Keep it",
  "R12": "{place}: the bubble goes back to its blocks. / the link is removed; its text stays.",
  "R13": "{place}: VR cards show the scene's flat picture.",
  "R14": "{place}: VR cards show the view's flat picture.",
  "X1": "DELETE FILES",
  "X2": "Delete “{name}”? / Delete {n} files that are not used?",
  "X3": "{name} · {size} (one line each; at most 8, then \"and {n} more\")",
  "X4": "Files in the project folder go to the Recycle Bin ({size}).",
  "X5": "{n} of them are in other folders on this computer. Studio only takes them off this list and leaves the files where they are.",
  "X6": "{n} of them can still come back with Undo, so they are kept until you close the project.",
  "X7": "Versions saved in Tour history keep their own copies.",
  "X8": "Delete {n} files / Delete file · Keep them / Keep it",
  "X9": "You can't undo this in Studio. You can restore the files from the Recycle Bin.",
  "S1": "Start",
  "S2": "{n} views · {n} bubbles",
  "S3": "Scene files missing · Replacing scene files · {percent}% · On the web",
  "S4": "{number}. {name}{, start scene}{, scene files missing}",
  "S5": "Drag to change the order visitors see. Right-click for more.",
  "S6": "Clear the search to change the order.",
  "S7": "Rename · Set as start scene · Duplicate · Move up · Move down · Replace scene files… · Show in folder · Delete scene…",
  "S8": "Find scene files… (first)",
  "S9": "This is the start scene · Already first · Already last · Already replacing · This scene loads from the internet",
  "S10": "Moved “{name}” to {n} of {total}.",
  "S11": "“{name}” is now the start scene. Visitors begin here.",
  "S12": "Another scene is already called “{name}”.",
  "S13": "Give the scene a name.",
  "S14": "Duplicated “{name}”. The copy uses the same scene files.",
  "S15": "No scenes yet. Add the first one with New scene.",
  "S19": "The start scene is chosen in the scene list: right-click a scene, then Set as start scene.",
  "S20": "Order, start scene, duplicate and delete are in the scene list: right-click a scene or use its … button.",
  "S16": "Scene files: {name} · {kind} · {size} · {where} · Replace scene files…",
  "S17": "{name}, {n} of {total}",
  "S18": "Picked up {name}, {n} of {total}. / {name}, over {n}. / Dropped {name} at {n} of {total}. / Cancelled; {name} is back at {n}.",
  "D1": "DELETE SCENE",
  "D2": "Delete “{name}”?",
  "D3": "Its {n} views and {n} bubbles go with it.",
  "D4": "It is the start scene: visitors will begin at “{next}” instead.",
  "D5": "It is the only scene, so the tour will have none until you add one.",
  "D6": "{n} bubbles in other scenes lead here and will be removed: {scene} › “{label}”, …",
  "D7": "Its replacement, still running, stops.",
  "D8": "Its files stay in the project folder, under Assets › Not used, until you delete them. Undo brings the scene back.",
  "D9": "Delete scene · Keep scene",
  "D10": "“{name}” deleted. Undo brings it back.",
  "F1": "Object · Image · Cover image · Scene picture · Logo · Browser icon · Share image · 360° panorama · Background splat · Sound · Video · Link · 3D preview for VR",
  "F2": "No {kind} chosen",
  "F3": "{size} · also used in {n} other places",
  "F4": "Choose…",
  "F5": "Remove from here",
  "F6": "Find {a kind}",
  "F7": "{name} · {size} · Not used / {n} places",
  "F8": "Add a new {kind} file… · Convert from PLY… · Use a web address…",
  "F9": "Drop a file here to use it",
  "F10": "Show in Assets",
  "F11": "Captured from the starting view. · None yet. Cards in VR show the flat thumbnail. · Custom image. · Captured from this view.",
  "F12": "This is not a side-by-side pair. Use one picture with the left eye’s view in its left half and the right eye’s view in its right half.",
  "F13": "No 3D preview: nothing in this view is near enough to measure. The card will be flat.",
  "F14": "Making the 3D preview…",
  "F15": "Taking the starting screenshot…",
} as const;

/** The shortcut or note column of README 8.3 (the asset menu). */
export const assetMenuNotes = {
  "A33": "first, only when Missing",
  "A34": "F2",
  "A35": "",
  "A36": "opens the Asset tab at Used in",
  "A37": "disabled for web: \"This file is on the web\"",
  "A38": "Delete; only when in use",
  "A39": "Delete; only when not used; disabled when Undo can bring it back: \"Undo can still bring this back. It can be deleted after you close the project.\"",
  "A57": "scene files only, with Find scene files… (S8), Replace scene files… and Show in folder",
} as const;

type Id = keyof typeof assetWording;
type Value = string | number;

const w = assetWording;
const dot = ' · ';
/** Part `i` of an entry split on " · " (or another separator). */
const part = (id: Id, i: number, sep = dot): string => {
  const parts = w[id].split(sep);
  if (i >= parts.length) throw new Error(`${id} has no part ${i}`);
  return parts[i];
};
const slash = (id: Id, i: number) => part(id, i, ' / ');

/** Fills `{key}` with its value; an array value fills repeated keys in order (D3's two `{n}`). */
export function fillAsset(text: string, values: Readonly<Record<string, Value | readonly Value[]>>): string {
  const used: Record<string, number> = {};
  return text.replace(/\{([^{}]+)\}/g, (whole, key: string) => {
    if (!(key in values)) return whole;
    const value = values[key];
    if (Array.isArray(value)) { const i = used[key] = (used[key] ?? -1) + 1; return String(value[Math.min(i, value.length - 1)]); }
    return String(value);
  });
}

/** "{n} places" with 1 → "1 place" (the README writes the plural; the singular follows English). */
function count(text: string, n: number, plural: string, singular: string): string {
  return fillAsset(n === 1 ? text.replace(`{n} ${plural}`, `1 ${singular}`) : text, {n});
}

const sizeFormat = new Intl.NumberFormat('en-GB', {maximumFractionDigits: 1, useGrouping: false});
/**
 * A size in KB, MB or GB with at most one decimal ("38.4 MB"), in the decimal units publishing uses
 * (`formatPublishSize` in src/publish-wording.ts, which has no KB). Empty for an unknown size.
 */
export function formatSize(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes >= 1e9) return sizeFormat.format(bytes / 1e9) + ' GB';
  if (bytes >= 1e6) {
    const mb = sizeFormat.format(bytes / 1e6);
    return mb === '1000' ? '1 GB' : mb + ' MB';
  }
  if (bytes === 0) return '0 KB';
  const kb = Math.max(1, Math.round(bytes / 1e3));
  return kb >= 1000 ? '1 MB' : kb + ' KB';
}

/** The groups of the Assets tab, in their order (README 4.2). The same ids as `AssetGroup` in shared/assets.mjs. */
export const assetGroups = ['scenes', 'objects', 'images', 'sounds', 'videos', 'docs', 'bgsplats', 'old'] as const;
export type AssetGroupId = typeof assetGroups[number];

const groupLabels = Object.fromEntries(assetGroups.map((group, i) => [group, part('A5', i)])) as Record<AssetGroupId, string>;
const kinds = {
  object: part('A16', 0), image: part('A16', 1), sound: part('A16', 2), video: part('A16', 3),
  page: part('A16', 4), document: part('A16', 5), backgroundSplat: part('A16', 6), sceneFiles: part('A16', 7),
};
/** The kind each group's assets have, as A16 names it. Pages and documents use "Document"; a custom HTML page is `kinds.page`. */
const groupKinds: Record<AssetGroupId, string> = {
  objects: kinds.object, images: kinds.image, sounds: kinds.sound, videos: kinds.video,
  docs: kinds.document, bgsplats: kinds.backgroundSplat, old: kinds.sceneFiles, scenes: kinds.sceneFiles,
};
/** "an object", "a sound": the kind in a sentence (A42, A44, F2, F6, F8 put the kind in lower case, as the mockup does). */
const lower = (kind: string) => kind.toLowerCase();
const withArticle = (kind: string) => (/^[aeiou]/i.test(kind) ? 'an ' : 'a ') + lower(kind);

const places = w.A30.split(dot);
const removeLines = {
  object: w.R4, imageBlock: w.R5, sound: w.R6, background: w.R7,
  cover: slash('R8', 0), scenePicture: '{place}: ' + slash('R8', 1), branding: w.R9,
  page: slash('R12', 0), link: '{place}: ' + slash('R12', 1), stereo: w.R13, viewStereo: w.R14,
};
export type RemoveLine = keyof typeof removeLines;
const s18 = (i: number) => slash('S18', i);
const x3 = /^(.*) \(one line each; at most 8, then "(.*)"\)$/.exec(w.X3)!;
const a40 = /^(.*) \(The old file's row: “(.*)”\)$/.exec(w.A40)!;
const fieldLabels = {
  object: part('F1', 0), image: part('F1', 1), cover: part('F1', 2), scenePicture: part('F1', 3), logo: part('F1', 4),
  favicon: part('F1', 5), socialImage: part('F1', 6), panorama: part('F1', 7), backgroundSplat: part('F1', 8),
  sound: part('F1', 9), video: part('F1', 10), link: part('F1', 11), stereo: part('F1', 12),
};

export const assetText = {
  // 8.1 Tabs, lists, chips
  tab: w.A1,
  inspectorTab: w.A2,
  search: w.A3,
  chips: {
    all: part('A4', 0),
    notUsed: (n: number) => fillAsset(part('A4', 1), {n}),
    missing: (n: number) => fillAsset(part('A4', 2), {n}),
  },
  groups: groupLabels,
  /** A6: the accessible name of a group heading button. */
  groupToggle: (group: AssetGroupId, n: number, expanded: boolean) =>
    fillAsset(w.A6, {group: groupLabels[group], n}).replace('collapse / expand', expanded ? 'collapse' : 'expand'),
  /** A7: the row's use count: "3 places", "1 place", "Not used". */
  uses: (n: number) => n > 0 ? count(slash('A7', 0).split(dot)[1], n, 'places', 'place') : slash('A7', 2),
  /** A7: "{size} · {uses}"; without the size while it is unknown. */
  detail: (bytes: number | null | undefined, n: number) => [formatSize(bytes), assetText.uses(n)].filter(Boolean).join(dot),
  /** A8 */
  web: part('A8', 0),
  webDetail: (n: number) => n > 0 ? part('A8', 0) + dot + assetText.uses(n) : part('A8', 0) + dot + slash('A7', 2),
  pills: {missing: part('A9', 0), tooLarge: part('A9', 1)},
  count: (shown: number, total: number) => fillAsset(w.A10, {shown, total}),
  /** A54/A55: the first read of sizes and missing files for an open project; the chips show "…" meanwhile. */
  reading: {
    line: w.A54,
    /** A61/A62: what the status bar says while files are copied in or moved to the Recycle Bin. */
    adding: w.A61,
    deleting: w.A62,
    failed: part('A55', 0),
    retry: part('A55', 1),
    notUsed: fillAsset(part('A4', 1), {n: '…'}),
    missing: fillAsset(part('A4', 2), {n: '…'}),
  },
  /** The Scene files group (A52, A53, A56, A57–A60). */
  sceneFiles: {
    streamed: (n: number) => part('A52', 0) + (n > 0 ? dot + count(part('A52', 1), n, 'detail levels', 'detail level') : ''),
    single: part('A52', 2),
    folder: part('A52', 3),
    collision: part('A52', 4),
    /** "Used by Harbour Gate", "Used by 2 scenes". */
    usedBy: (scene: string, n: number) => n > 1 ? fillAsset(slash('A53', 1), {n}) : fillAsset(slash('A53', 0).split(dot)[2], {scene}),
    /** A53: "{kind} · {size} · Used by {scene}"; without the size while it is unknown or on the web. */
    detail: (kind: string, size: string, usedBy: string) => [kind, size, usedBy].filter(Boolean).join(dot),
    name: (scene: string) => fillAsset(slash('A56', 0), {scene}),
    collisionName: (scene: string) => fillAsset(slash('A56', 1), {scene}),
    goTo: w.A57,
    reasons: {rename: w.A58, remove: w.A59, delete: w.A60},
  },
  add: w.A11,
  addTip: w.A12,
  deleteAllUnused: w.A13,
  noMatch: w.A14,
  more: (name: string) => fillAsset(w.A15, {name}),
  kinds,
  groupKinds,
  /** "an object", "an image", "a background splat". */
  aKind: (kind: string) => withArticle(kind),

  // 8.2 Asset inspector
  inspector: {
    eyebrow: w.A17,
    none: w.A18,
    labels: {kind: part('A19', 0), size: part('A19', 1), where: part('A19', 2)},
    where: {
      project: slash('A20', 0),
      linked: (folder: string) => fillAsset(slash('A20', 1), {folder}),
      web: slash('A20', 2),
    },
    used: (n: number) => n === 1 ? slash('A21', 1) : fillAsset(slash('A21', 0), {n}),
    missing: (folder: string) => fillAsset(part('A22', 0), {folder}),
    findFile: part('A22', 1),
    notUsed: w.A23,
    undoKeeps: w.A24,
    tooLarge: (bytes: number) => fillAsset(w.A25, {size: formatSize(bytes)}),
    cloudflare: w.A26,
    object: w.A27,
    usedIn: w.A28,
    goTo: (place: string) => fillAsset(w.A29, {place}),
    openObject: w.A31,
    buttons: {replace: part('A32', 0), rename: part('A32', 1), reveal: part('A32', 2), remove: part('A32', 3), delete: part('A32', 4)},
  },
  /** A30: where an asset is used. */
  places: {
    bubble: (scene: string, label: string) => fillAsset(places[0], {scene, label}),
    view: (scene: string, name: string) => fillAsset(places[1], {scene, name}),
    viewSound: (scene: string, name: string) => fillAsset(places[2], {scene, name}),
    sceneSound: (scene: string) => fillAsset(places[3], {scene}),
    background: (scene: string) => fillAsset(places[4], {scene}),
    scenePicture: (scene: string) => fillAsset(places[5], {scene}),
    cover: places[6],
    logo: places[7],
    favicon: places[8],
    socialImage: places[9],
    stereo: (scene: string) => fillAsset(places[10], {scene}),
    viewStereo: (scene: string, name: string) => fillAsset(places[11], {scene, name}),
  },

  // 8.3 Asset menu
  menu: {
    findFile: w.A33, rename: w.A34, replace: w.A35, showUses: w.A36, reveal: w.A37, remove: w.A38, delete: w.A39,
    shortcuts: {rename: assetMenuNotes.A34, remove: 'Delete', delete: 'Delete'},
    reasons: {
      web: /"(.*)"/.exec(assetMenuNotes.A37)![1],
      undo: /"(.*)"/.exec(assetMenuNotes.A39)![1],
    },
  },

  // 8.4 Asset messages
  messages: {
    replaced: (name: string, n: number) => count(fillAsset(a40[1], {name}), n, 'places', 'place'),
    oldFile: (fileName: string) => fillAsset(a40[2], {'file name': fileName}),
    renamed: (name: string) => fillAsset(w.A41, {name}),
    clash: (kind: string, name: string) => fillAsset(w.A42, {kind: lower(kind), name}),
    emptyName: w.A43,
    wrongKind: (kind: string) => fillAsset(w.A44, {'a kind': withArticle(kind)}),
    sameFile: w.A45,
    found: (name: string) => fillAsset(w.A46, {name}),
    added: (n: number) => count(w.A47, n, 'files', 'file'),
    removed: (name: string, n: number) => count(fillAsset(w.A48, {name}), n, 'places', 'place'),
    deleted: (n: number, bytes: number) => count(fillAsset(w.A49, {size: formatSize(bytes)}), n, 'files', 'file'),
    empty: w.A50,
    missing: (n: number) => n === 1 ? '1 file is missing.' : fillAsset(part('A51', 0), {n}),
    showInAssets: part('A51', 1),
  },

  // 8.5 Remove and delete confirmations
  remove: {
    eyebrow: w.R1,
    headline: (name: string) => fillAsset(w.R2, {name}),
    sentence: (n: number) => n === 1 ? 'It is used in 1 place. It loses it:' : fillAsset(w.R3, {n}),
    /** R4–R9, R12: one line per place. */
    line: (kind: RemoveLine, place: string) => fillAsset(removeLines[kind], {place}),
    footer: w.R10,
    confirm: part('R11', 0),
    keep: part('R11', 1),
  },
  del: {
    eyebrow: w.X1,
    headline: (name: string) => fillAsset(slash('X2', 0), {name}),
    headlineMany: (n: number) => fillAsset(slash('X2', 1), {n}),
    /** X3: one line per file; at most 8, then `more`. */
    line: (name: string, bytes: number | null | undefined) => [name, formatSize(bytes)].filter(Boolean).join(dot),
    more: (n: number) => fillAsset(x3[2], {n}),
    sentence: (bytes: number) => fillAsset(w.X4, {size: formatSize(bytes)}),
    linked: (n: number) => n === 1 ? 'It is in another folder on this computer. Studio only takes it off this list and leaves the file where it is.' : fillAsset(w.X5, {n}),
    kept: (n: number) => n === 1 ? 'One of them can still come back with Undo, so it is kept until you close the project.' : fillAsset(w.X6, {n}),
    history: w.X7,
    confirm: (n: number) => n === 1 ? slash('X8', 1).split(dot)[0] : fillAsset(slash('X8', 0), {n}),
    keep: (n: number) => n === 1 ? slash('X8', 2) : slash('X8', 1).split(dot)[1],
    note: w.X9,
  },

  // 8.6 Scenes
  scenes: {
    start: w.S1,
    detail: (views: number, bubbles: number) =>
      [count(part('S2', 0), views, 'views', 'view'), count(part('S2', 1), bubbles, 'bubbles', 'bubble')].join(dot),
    missing: part('S3', 0),
    /** S3: "Replacing scene files · 62%". */
    replacing: (percent: number) => part('S3', 1) + dot + fillAsset(part('S3', 2), {percent: Math.round(percent)}),
    web: part('S3', 3),
    /** S4: the row's accessible name. */
    rowName: (number: number, name: string, state: {start?: boolean; missing?: boolean} = {}) =>
      fillAsset(w.S4, {number, name, ', start scene': state.start ? ', start scene' : '', ', scene files missing': state.missing ? ', scene files missing' : ''}),
    tip: w.S5,
    tipFiltered: w.S6,
    menu: {
      rename: part('S7', 0), setStart: part('S7', 1), duplicate: part('S7', 2), moveUp: part('S7', 3), moveDown: part('S7', 4),
      replace: part('S7', 5), reveal: part('S7', 6), delete: part('S7', 7), findFiles: w.S8.replace(' (first)', ''),
    },
    shortcuts: {rename: 'F2', duplicate: 'Ctrl+D', moveUp: 'Alt+↑', moveDown: 'Alt+↓', delete: 'Delete'},
    reasons: {isStart: part('S9', 0), first: part('S9', 1), last: part('S9', 2), replacing: part('S9', 3), web: part('S9', 4)},
    moved: (name: string, n: number, total: number) => fillAsset(w.S10, {name, n, total}),
    started: (name: string) => fillAsset(w.S11, {name}),
    clash: (name: string) => fillAsset(w.S12, {name}),
    emptyName: w.S13,
    duplicated: (name: string) => fillAsset(w.S14, {name}),
    /** README 5.3: the duplicate's name before the author renames it. */
    copyName: (name: string) => `${name} copy`,
    empty: w.S15,
    startNote: w.S19,
    inspectorNote: w.S20,
    /** S16 */
    filesHeading: w.S16.split(':')[0],
    filesLine: (name: string, kind: string, bytes: number | null | undefined, where: string) =>
      [name, kind, formatSize(bytes), where].filter(Boolean).join(dot),
    replaceFiles: part('S16', 4),
    /** S17 */
    announceMove: (name: string, n: number, total: number) => fillAsset(w.S17, {name, n, total}),
    /** S18 */
    drag: {
      picked: (name: string, n: number, total: number) => fillAsset(s18(0), {name, n, total}),
      over: (name: string, n: number) => fillAsset(s18(1), {name, n}),
      dropped: (name: string, n: number, total: number) => fillAsset(s18(2), {name, n, total}),
      cancelled: (name: string, n: number) => fillAsset(s18(3), {name, n}),
    },
  },

  // 8.7 Delete scene
  deleteScene: {
    eyebrow: w.D1,
    headline: (name: string) => fillAsset(w.D2, {name}),
    sentence: (views: number, bubbles: number) =>
      fillAsset(w.D3.replace('{n} views', views === 1 ? '1 view' : '{n} views').replace('{n} bubbles', bubbles === 1 ? '1 bubble' : '{n} bubbles'),
        {n: [views, bubbles].filter(v => v !== 1)}),
    start: (next: string) => fillAsset(w.D4, {next}),
    only: w.D5,
    /** D6: `links` as "{scene} › “{label}”" each. */
    links: (links: readonly {scene: string; label: string}[]) => {
      const [head] = w.D6.split(': {scene}');
      const list = links.map(({scene, label}) => fillAsset('{scene} › “{label}”', {scene, label})).join(', ');
      const n = links.length;
      return (n === 1 ? '1 bubble in another scene leads here and will be removed' : fillAsset(head, {n})) + ': ' + list + '.';
    },
    replacing: w.D7,
    files: w.D8,
    confirm: part('D9', 0),
    keep: part('D9', 1),
    deleted: (name: string) => fillAsset(w.D10, {name}),
  },

  // 8.8 Asset field
  field: {
    labels: fieldLabels,
    empty: (kind: string) => fillAsset(w.F2, {kind: lower(kind)}),
    /** F3: "38.4 MB · also used in 2 other places"; the size alone when not shared. */
    detail: (bytes: number | null | undefined, others: number) => {
      const shared = others > 0 ? count(part('F3', 1), others, 'other places', 'other place') : '';
      return [formatSize(bytes), shared].filter(Boolean).join(dot);
    },
    choose: w.F4,
    clear: w.F5,
    find: (kind: string) => fillAsset(w.F6, {'a kind': withArticle(kind)}),
    /** F7 */
    row: (name: string, bytes: number | null | undefined, n: number) => [name, formatSize(bytes), n > 0 ? count(slash('F7', 1), n, 'places', 'place') : slash('F7', 0).split(dot)[2]].filter(Boolean).join(dot),
    addNew: (kind: string) => fillAsset(part('F8', 0), {kind: lower(kind)}),
    convert: part('F8', 1),
    webAddress: part('F8', 2),
    drop: w.F9,
    showInAssets: w.F10,
    /** F11–F14: the 3D preview for VR under Scene thumbnail (issue #21, specs/vr-home README sections 6 and 9). */
    stereo: {captured: part('F11', 0), none: part('F11', 1), custom: part('F11', 2), capturedView: part('F11', 3), refused: w.F12, noDepth: w.F13, making: w.F14, refreshing: w.F15},
  },
};
