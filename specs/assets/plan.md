# Assets and scenes: implementation plan

The design is `README.md` in this folder (issue #42). Read sections 4 to 8
first, and keep `mockup.html` open beside the code: it is the intended
result, state by state (the yellow bar), and its sources (`src/mockup.css`
"THE DESIGN" onwards, `src/mockup.js`) carry the sizes, the row layout and
the behaviour of drag, menus, rename, the confirmations and the asset field.
Port the values, not the code: the mockup redraws everything with HTML
strings where Studio uses React.

- Every visible string and accessible name: README section 8 (IDs A, R, X,
  S, D, F). They live in one object, `assetText` in `src/asset-text.ts`
  (T0), as `recentText` does for recent projects; components and checks
  import it.
- Every state: README section 7 and the mockup bar.
- Decisions (README section 12): every task builds the recommended answer.
  Decision 1 (the tab name) is one string in `assetText`; decisions 2 to 8
  change no task's shape.

## Base

`main` at de4018c. This folder is on branch `claude/design-assets`; copy
`specs/assets/` to the task branch or merge that branch, so the mockup is at
hand. Each task is a branch from `main`, or from the branch of the task it
needs while that has not merged.

## Working in this repository

- **Source lines are very long**: a component or a CSS block is often one
  line. Find code by identifier (`grep -o '.\{0,200\}name.\{0,200\}'`, or
  `node_modules/.bin/esbuild --loader=tsx --jsx=preserve < file` to read a
  file spread out), not by line number. **Do not reformat lines you do not
  change.** A diff that rewraps `editor.tsx` or `style.css` will not be
  reviewed.
- Checks after every task, from the repository root:
  - `npx tsc --noEmit`
  - `npx vite build`
  - `node --test tests/*.test.mjs` (`npm test`)
  - `SPARK_TEST_BROWSER_CHANNEL=chrome node scripts/editor-panel-status-check.mjs`
    (the editor in a browser with a stand-in bridge; it must keep passing)
  - plus the checks named in the task.
- Editor-in-a-browser checks follow `scripts/editor-panel-status-check.mjs`:
  Vite dev server, `window.studio` as a `Proxy` stand-in, an invented
  `blankProject()` with `newScene`, Playwright roles and names from
  `assetText`, `pageerror` collected and asserted empty.
- Windows-only Electron checks (Explorer, Recycle Bin, file dialogs) are
  named as such; they run on a Windows machine with the packaged or dev
  editor, and are recorded in `MANUAL_TESTS.md`.
- No new setting. The only new field in the tour file is the optional
  `assetNames` map (T1). No tour data in tests: invented names, as the
  mockup's harbour walk.

## Tasks

| Task | What | Needs | Ships alone? |
| --- | --- | --- | --- |
| T0 | `src/asset-text.ts`: every string of README 8 | | Yes (no visible change) |
| T1 | `shared/assets.mjs`: the asset inventory, places, replace/remove/rename as pure functions; `assetNames` in the schema | | Yes (no visible change) |
| T2 | Desktop: file facts, reveal, Recycle Bin, find file, add files, original names of copied pictures | T1 for the reference list | Yes (no visible change) |
| T3 | `src/row-menu.tsx`: the context menu and "…" pattern | T0 | Yes (no visible change) |
| T4 | Scene list: drag, keyboard, menu, rename in place, start pill, number badge; what it replaces | T0, T3 | **Yes: the first change the owner sees (scenes half of #42)** |
| T5 | Assets tab and Asset inspector | T0, T1, T2, T3 | Yes (assets half of #42) |
| T6 | The asset field, replacing every file picker | T0, T1, T2 | Yes, after T5 (its name link opens the Assets tab) |
| T7 | Validate project, Tools menu, Delete selected; documents, manual tests, after-captures | T4, T5, T6 | — |

```
T0 ─┬─► T3 ─┬─► T4 ───────────────┐
    │       │                     ├─► T7
T1 ─┼─► T2 ─┴─► T5 ─► T6 ─────────┘
    └─────────────► (T6 also needs T1, T2)
```

**T0, T1 and T2 can run at the same time** (new files only, plus disjoint
handlers in `desktop/main.cjs` and `desktop/preload.cjs` for T2).
**T3 starts after T0** (or beside it with T0's names agreed: the names
are in README 8). **T4 and T5 can run at the same time** once T3 is in:
they touch different identifiers (table below). T6 needs T5 only for "Show
in Assets"; it can be built beside T5 against `onShowAsset` and merged
after it.

### Which tasks touch the same files

| File | Tasks | Their parts (identifiers) |
| --- | --- | --- |
| `src/object-browser.tsx` | T4, T5 | T4: the `scope==="scenes"` branches (remove `browser-order` select and `scene-order-controls` for scenes; the scene `object-row`), new props `onSceneMenu`, `onMoveScene`, `onRenameScene`. T5: the tab list `["scenes","views","bubbles"]` → adds `"assets"` and mounts `<AssetList/>` from the new `src/asset-list.tsx` in place of the list when `scope==="assets"`. Nothing else |
| `src/editor.tsx` | T4, T5, T6, T7 | T4: `deleteSceneId` dialog (wording D1–D10), the Scene inspector's `Move up/Move down/Delete scene` `div.actions` (removed), the `Source asset` `InspectorSection` (becomes "Scene files", S16), Tour settings' `Starting scene` `Field` (removed, S19), the `ObjectBrowser` props. T5: `tab==='asset'` branch of `inspectorContent` and the inspector tab list `["scene","collision","views","bubble"]` (adds `asset`), the `browser-add` button for `assets`, `jump` (README 4.6). T6: the `ObjectSogField`, `ImagePicker` and `AudioEditor` call sites, `SogResultPath` (removed), the link/embed `Block URL` input. T7: `validate`, Tools menu `Replace scene splat` label, `removeSelected`/`canDelete` for assets |
| `src/style.css` | — | not touched: new CSS goes in new files (`src/row-menu.css`, `src/scene-list.css`, `src/asset-manager.css`, `src/asset-field.css`) |
| `shared/project.mjs` | T1 | `ProjectSchema`: optional `assetNames` only |
| `desktop/main.cjs`, `desktop/preload.cjs`, `src/model.ts` (`EditorBridge`) | T2 | new handlers `asset:facts`, `asset:reveal`, `asset:trash`, `asset:find`, `asset:add`; `asset:image-file` returns `{ref,name}` (callers updated in T6, and the old return kept working until then: accept both) |
| `src/image-picker.tsx`, `src/audio-editor.tsx`, `src/object-sog-field.tsx`, `src/background-editor.tsx`, `src/brand-editor.tsx` | T6 | the file-choosing parts only |

---

### T0. The wording

**Objective.** One exported object with every string of README section 8,
so components and checks agree.

**In scope.** New `src/asset-text.ts`: `assetText` with the IDs as keys or
grouped (`assetText.tab`, `assetText.pills.missing`, `assetText.remove.headline(name)`
…), functions for strings with values, and `formatSize(bytes)` reusing
`formatPublishSize` from `src/publish-wording.ts` if it gives "38.4 MB"
(else a local one with the same rule). New `tests/asset-wording.test.mjs`
(imports the `.ts` the way `tests/publish-wording.test.mjs` does): every ID
of README 8 present; no string contains "splat" outside `bgsplats`/old
scene files, "URL", "path" or "asset" outside A1, A2, A3, A10, A51, F10.

**Out of scope.** Using the strings (T3–T7).

**Acceptance.** The test passes; `tsc` passes.

**Owns.** `src/asset-text.ts`, `tests/asset-wording.test.mjs`.

---

### T1. The inventory and the tour edits, as pure functions

**Objective.** One place that knows every reference a tour makes, where each
is used, and how to replace, remove and name an asset, testable without
Electron.

**In scope.** New `shared/assets.mjs` (with `.d.mts`):
- `assetPlaces(project)` → for every local or web reference that is not a
  scene's own splat or collision: `{ref, group, places:[{key, kind, sceneId?, bubbleId?, pageId?, viewpointId?, blockIndex?, field}]}`,
  built from the same walk as `allReferences` (branding, cover, scene
  picture, background, scene and view sound, publication pages' object,
  blocks, rich text, custom HTML). `group` from the extension and the field
  (README 4.2 table). The place `key`s are stable strings (as the mockup's
  `bubble:{scene}:{bubble}`).
- `sceneFiles(project, hosting)` → `{sceneId, ref}` for splats and colliders
  (for Old scene files and the scene row's Missing).
- `replaceReference(project, hosting, oldRef, newRef)` → rewrites every
  place in one pass (fields, blocks, rich-text image nodes, `assetNames`
  moves to the new ref), returns the count.
- `removeReference(project, ref)` → clears each place as README 4.5's
  second table says (reuse what each field's Clear does today; object →
  `objectSog = ''`; custom HTML → `html = ''`; rich text → drop the image
  node), returns the places it changed.
- `setAssetName(project, ref, name)`, `assetName(project, ref)` (default:
  file name without extension; `media/{uuid}.x` → the recorded original
  name, else "Picture"), `nameClash(project, ref, name)`.
- `ProjectSchema` in `shared/project.mjs`: optional
  `assetNames: z.record(z.string().max(8192), z.string().max(200))`,
  dropped on parse when empty; `validateProject` unchanged.
- `tests/assets.test.mjs`: a fixture tour (invented) with an object used in
  three bubbles, a logo used as logo and browser icon, a missing-free
  inventory; `assetPlaces` finds every place `allReferences` finds and no
  more (assert set equality with `allReferences` minus scene files);
  `replaceReference` then `allReferences` contains the new ref and not the
  old; `removeReference` leaves each place in the documented state; names
  default and clash; an old tour without `assetNames` parses unchanged
  (round trip with `ProjectSchema`).

**Out of scope.** File system (T2), UI.

**Acceptance.** Tests pass; `tests/export-compat.test.mjs` and
`tests/content-references.test.mjs` unchanged and passing.

**Owns.** `shared/assets.mjs`, `shared/assets.d.mts`, `tests/assets.test.mjs`,
`assetNames` in `ProjectSchema`.

---

### T2. The desktop side: facts, reveal, Recycle Bin, find, add

**Objective.** What the list needs from the disk, cheaply, and the only
code that deletes a file.

**In scope.** New `desktop/asset-files.cjs`, handlers in `desktop/main.cjs`,
bridge methods in `desktop/preload.cjs` and `src/model.ts`:
- `asset:facts(project, hosting)` → per ref: `bytes` (folders summed;
  cached by path + mtime as `createHashCache` does), `missing`, `where`
  (`project` | `linked` with the folder | `web`), and the **not-used list**:
  files under `media/`, `assets/sogs/`, `assets/converted/`, `colliders/`
  and every `.sources.json` prefix that no reference uses (README 4.7).
  Reuse `sourcePath`, `localReference`, `sogFiles` (for SOG folders) and
  `collectTourFiles`'s rules; never read file contents.
- `asset:reveal(ref)` → `shell.showItemInFolder` on the resolved file;
  refuses web refs.
- `asset:trash(refs, keep)` → for each ref not in `keep` (the refs the
  renderer's undo/redo stacks and recovery still use) and not used by the
  current tour: inside the project folder `shell.trashItem`; a linked
  prefix is only removed from `.sources.json`, its folder untouched.
  **If `trashItem` fails, nothing is deleted for that file** and the error
  says so ("Studio couldn't move it to the Recycle Bin, so it was not
  deleted."). Refuses anything outside `media/`, `assets/`, `colliders/`,
  `imports/`. Returns `{deleted, kept, failed, bytes}`.
- `asset:find(ref)` → file dialog at the old folder, same kind only; linked:
  update the prefix's `dir` in `.sources.json` through `registerSource`'s
  rollback rules; in the project: copy the chosen file to the missing path.
  Returns the new facts. No tour change.
- `asset:add(kinds?)` → multi-select dialog of every kind Studio accepts;
  pictures copied as `asset:image-file` does, others linked as
  `asset:import`. Returns `[{ref, name}]`.
- `asset:image-file` and `importAsset('image')` also return the original
  file name (so T6 can store it in `assetNames`).
- `tests/asset-files.test.mjs`: temporary project folders (invented files):
  sizes, a SOG folder's sum, missing, linked, the not-used list (a `media/`
  file nobody uses is listed; a hand-made file elsewhere is not; Studio's
  own `conversion-logs/`, `autosave.json` never are), `trash` with an
  injected `trashItem` stand-in: kept refs survive, a failing trash deletes
  nothing, a linked prefix is forgotten and its folder untouched, a path
  outside the allowed folders is refused, a used ref is refused.

**Out of scope.** UI. Changing what publishing sends.

**Acceptance.** Tests pass. **Windows-only Electron check** (manual, record
in `MANUAL_TESTS.md`): Show in folder opens Explorer with the file selected
for a project file and for a linked file; Delete moves a `media/` file to
the Recycle Bin and it can be restored from there; on a OneDrive folder and
on a network share, a failure leaves the file and shows the sentence.

**Owns.** `desktop/asset-files.cjs`, the five handlers, their preload and
`EditorBridge` entries, `tests/asset-files.test.mjs`.

---

### T3. The row menu pattern

**Objective.** One component for "right-click, Menu key, Shift+F10 or the
… button opens this row's menu", reused by scenes and assets.

**In scope.** New `src/row-menu.tsx` and `src/row-menu.css`:
`useRowMenu(items)` returning the props for a row (`onContextMenu`,
`onKeyDown` for ContextMenu/Shift+F10) and a `RowMoreButton` (32 × 32
target, shown on hover/focus/selected/open and always under
`(hover:none)`); the popup reuses `.editor-menu-popup` styles and the
`MenuItem` look of `src/editor-menus.tsx` (export `MenuItem` and
`arrowFocus` from there rather than copying them; this is the only change
to `editor-menus.tsx`), positions at the pointer or under the button and
keeps inside the window, separators, a danger item, disabled items with
their reason as `title` and `aria-description`, Esc/Tab closes and returns
focus. Long press (500 ms, no movement) on touch opens it.

**Out of scope.** The items themselves (T4, T5).

**Acceptance.** Covered by T4's and T5's checks; a small harness in
`scripts/row-menu-check.mjs` (editor-in-a-browser style, a page with three
rows) checks right-click, Shift+F10, the Menu key, arrows, Home/End, Esc
returning focus, disabled reason, and that the menu stays inside a 1050 ×
700 window (the editor's minimum).

**Owns.** `src/row-menu.tsx`, `src/row-menu.css`, `scripts/row-menu-check.mjs`;
the `export` keywords on `MenuItem`/`arrowFocus`.

---

### T4. Scene list management

**Objective.** README section 5: scenes are ordered, renamed, started,
duplicated, replaced, revealed and deleted from the list; what that
replaces goes (README 6, the scene rows of the table).

**In scope.**
- New `src/scene-list.tsx` and `src/scene-list.css`, mounted by
  `ObjectBrowser` for `scope==="scenes"`: rows as README 5.1 and the mockup
  (number badge on the picture, START and Missing pills in the detail line,
  "Replacing scene files · n%" from the import queue, "On the web"),
  `role="listbox"`, roving focus, selection follows focus.
- Drag: pointer events, 4 px threshold, ghost row, drop line, autoscroll,
  Esc cancels, off while filtered or `authoringLocked`; Alt+↑/↓; live
  announcements S17/S18 in a polite status region owned by the list.
- Menu items (S7, S8, S9) through T3; F2, Delete, Ctrl+D on the focused row
  (Ctrl+D only while the list has focus, so the editor's other Ctrl keys
  are unchanged).
- Rename in place (S12, S13); the inspector's Name field stays.
- Set as start scene (`p.startScene`), Duplicate (`duplicateScene`, placed
  after the original, then rename mode), Move (`reorder`/a `moveScene(p,
  id, to)` added to `shared/authoring.mjs` with a test), Replace scene
  files… (`openPly(id)`, unchanged dialog, title renamed), Show in folder
  (`asset:reveal` from T2; if T2 is not merged yet, hide the item behind
  `window.studio.revealAsset` being present), Delete scene… (the existing
  dialog with D1–D10; D7 cancels the scene's queued replace through
  `importQueueAction('cancel', id)`).
- Remove: the scenes Sort `<select>`, `scene-order-controls`, the Scene
  inspector's Move up/Move down/Delete scene, Tour settings' Starting scene
  `Field` (S19 sentence in its place), the `Splat source / URL` input and
  `Relink SOGS` (the section becomes "Scene files", S16: name, kind, size
  from T2's facts when present, where, Replace scene files…; Find scene
  files… when missing).
- Check: new `scripts/scene-list-check.mjs` (editor in a browser, stand-in
  bridge, seven invented scenes): drag the sixth scene to second place with
  the mouse (order and S10 status; Undo restores); Alt+↑ moves the focused
  scene and keeps focus; right-click lists exactly S7's items with their
  shortcuts; F2 → typing an existing name shows S12 and keeps the field;
  Enter with a new name renames; Set as start scene moves the START pill
  and Tour settings has no Starting scene field; Duplicate places "{name}
  copy" after the original in rename mode and the copy shares the source
  (`project.scenes[i+1].source === project.scenes[i].source`); Delete on
  the start scene shows D4 with the next scene's name, deleting it makes
  that scene the start, Undo brings both back; a filtered list cannot be
  dragged; no `pageerror`.
- Update `scripts/editor-workflow-check.mjs`, `scripts/polish-check.mjs`
  and any script that used "Move scene up", "Sort scenes", "Starting
  scene", "Relink SOGS" or "Replace splat…" (grep them) to the new names.

**Out of scope.** Assets (T5), the asset fields inside the Scene inspector
(T6), the visitor viewer (it already follows `project.scenes` order).

**Acceptance.** The mockup's `scenes`, `scene-menu`, `scene-rename`,
`scene-drag`, `scene-delete` states, side by side with the editor at
1280 × 800, match in layout and wording. The check passes.
**Windows-only Electron check**: drag with a touch screen (long press 300 ms
then move), Narrator reads S4 for rows and S18 during a keyboard move;
Show in folder opens Explorer at the scene's file.

**Owns.** `src/scene-list.tsx/.css`, `scripts/scene-list-check.mjs`,
`moveScene` in `shared/authoring.mjs`, the `editor.tsx` and
`object-browser.tsx` parts listed in the file table.

---

### T5. The Assets tab and the Asset inspector

**Objective.** README section 4: the list of everything the tour uses, its
states and actions, and the Asset inspector with Used in.

**In scope.**
- New `src/asset-list.tsx`, `src/asset-inspector.tsx`,
  `src/asset-manager.css`. The list from T1's `assetPlaces` plus T2's
  `asset:facts` (fetched when the tab opens, on window focus, and after
  every add/trash/find; shown with "…" for sizes until they arrive).
  Groups with sticky headings and collapse (kept for the session), search,
  chips (hidden at 0), rows as README 4.3, "{shown} of {total} assets",
  Add files… / Delete all not used….
- Asset inspector (`tab==='asset'`): preview (picture; play for sounds and
  videos with an `<audio>`/`<video>` element; "Open in object inspector"
  using the existing object inspector view), facts, state sentence, Used in
  with jumps (README 4.6: set scene, bubble, view or open Tour settings, and
  flash the field: a `data-asset-place` attribute T6 puts on each field),
  Replace…, Rename, Show in folder, Remove from tour… / Delete….
- Menu items A33–A39 through T3; F2, Delete.
- Replace: T2's `asset:add` limited to the group's kind (PLY for objects
  queues a conversion with `objectTarget` for each place, as today), then
  one `change(p => replaceReference(...))`. Remove: R-dialog, then one
  `change(p => removeReference(...))`. Delete/Delete all: X-dialog, then
  `asset:trash(refs, keep)` where `keep` = every ref found by
  `allReferences` over each project snapshot in `undo.current`,
  `redo.current` and the recovery copy.
- Check: new `scripts/asset-manager-check.mjs` (editor in a browser; stand-in
  bridge answers `asset:facts` with sizes, one missing linked picture, one
  148 MB object, two not-used files, and records `trash` calls): groups and
  counts; chips; Lighthouse-lens-like object "3 places"; Used in jumps to
  the bubble and opens the Bubble tab; Remove names three places and leaves
  the object Not used, Undo restores all three; Replace changes all three
  refs and lists the old file as "(old file)"; Too large for GitHub only
  when the stand-in publish status says GitHub; Delete all not used sends
  only the refs not used by any undo step; 240 generated assets render in
  under 300 ms; no `pageerror`.

**Out of scope.** The asset fields (T6). Publishing.

**Acceptance.** The mockup's asset states match. The check passes.
**Windows-only Electron check**: with a real project, move a linked
object's folder in Explorer, return to Studio: Missing appears without
reopening; Find file… repairs it without a tour change (Save is not
needed: "Unsaved changes" does not appear).

**Owns.** `src/asset-list.tsx`, `src/asset-inspector.tsx`,
`src/asset-manager.css`, `scripts/asset-manager-check.mjs`, the
`editor.tsx`/`object-browser.tsx` parts listed in the file table.

---

### T6. The asset field

**Objective.** README 6.1: one component for every file choice, replacing
the per-field pickers.

**In scope.** New `src/asset-field.tsx` and `src/asset-field.css`:
label line with Choose… / ✕ / Find file…, the box (picture or icon, name,
size, "also used in n other places"), drop a file, the chooser popover (the
group's assets, search over 8, Not used marked, current ticked; Add a new
… file…, Convert from PLY… for objects (today's `openPly('', target)`), Use
a web address… for pictures, sounds, videos and links: a one-field form
that validates as today's inputs). Each field carries
`data-asset-place={key}` for T5's jumps. Then replace, at their call sites:
`ImagePicker` (cover, scene picture, 360° panorama, image blocks, logo,
browser icon, share image), `AudioEditor`'s source input and buttons (Loop
and Volume stay), `ObjectSogField` and `SogResultPath` (deleted), the
background splat chooser, and the link/embed `Block URL` input. Rich-text
images keep the editor's own insert button (it already imports), and the
pictures it inserts appear in Assets via T1.
- Check: extend `scripts/bubble-editor-check.mjs` (or new
  `scripts/asset-field-check.mjs`): choosing another object in a bubble
  changes only that bubble; ✕ clears only that place; a dropped picture is
  added and chosen; "Use a web address…" accepts `https://…/x.jpg` and
  refuses `javascript:`; the old "Reuse this SOG" and "Image URL or project
  path" texts are gone; no `pageerror`. Update
  `scripts/background-check.mjs`, `scripts/branding-check.mjs`,
  `scripts/audio-lifecycle-check.mjs` and any other script that typed into
  the removed inputs (grep for "URL or project path", "Object SOG",
  "Choose image file").

**Out of scope.** The Assets tab (T5).

**Acceptance.** The mockup's `choose` state matches; every old picker is
gone from the editor (grep `ImagePicker` finds only its file, which is
deleted, or nothing).

**Owns.** `src/asset-field.tsx/.css`, the call sites listed, the deletion
of `src/image-picker.tsx` and of `SogResultPath`.

---

### T7. The rest, and the records

**Objective.** Tie the pieces together and record them.

**In scope.** Tools › Validate project: missing files as A51 with "Show in
Assets" (opens the tab on the Missing chip). Tools › "Replace scene
splat" → "Replace scene files…". Edit › Delete selected and Duplicate
selected follow the Assets tab when it is active (Delete = Remove from
tour… or Delete…; Duplicate disabled for assets). `RELEASE_NOTES.md`,
`MANUAL_TESTS.md` (the Windows-only checks of T2, T4, T5 gathered in one
section), `README.md` (the user manual's scene and file sections),
after-captures of the editor in `specs/assets/after/` with the same
invented tour.

**Acceptance.** All checks of T0–T6 pass together on the merged branch;
the Windows-only checks are run on a Windows machine and their results
written in `MANUAL_TESTS.md`.

**Owns.** The menu entries named, the documents.
