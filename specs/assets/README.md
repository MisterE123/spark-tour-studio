# Assets and scenes: an asset manager, and managing scenes from the list

Status: design, December 2026, for the owner's review. Nothing here is
implemented. GitHub issue #42. The implementation plan is `plan.md`.

Everything sits beside this file and opens offline:

- `mockup.html`: the editor at 1280 × 800 with the scene list, the new
  Assets tab and the Asset inspector. Everything in the frame can be clicked:
  scenes can really be dragged into a new order, every row has a right-click
  menu and a "…" button, names can be changed in place, Remove and Delete
  ask first, "Used in" jumps to the bubble, Replace swaps the file, and
  Undo/Redo work. The yellow bar at the top is not part of the design: it
  chooses the state (section 7) and where the tour is published.
- `src/`: the mockup's sources. `node specs/assets/src/build.mjs` writes
  `mockup.html` from them with the editor's own icon paths;
  `node specs/assets/src/shots.mjs` renders `shots/` at 1280 × 800, checks
  for console errors, text cut off and overlap, and clicks through drag,
  menus, rename, remove, jump and undo.
- `shots/`: renderings of each state, named `{state}.png`.
- `current/`: the editor as it is on `main` at de4018c, with an invented
  tour: the scene list and the Scene inspector, the bottom of the Scene
  inspector (Move up · Move down · Delete scene), an object bubble's file
  fields, and Tour settings.

Every name in the mockup is invented (a harbour heritage walk); the pictures
are drawn by the script.

## Summary

The owner, after testing object-inspector bubbles: *"With object inspector
scenes, assets are different than scenes. So we should have an asset manager
as well as a scene manager. Also, certain scene and asset management should
be able to be done on the scene/asset list. For scenes, drag and drop the
order, and right-click to manage (delete, rename, etc.). For assets,
right-clicking."*

Today a file a tour uses is only visible inside the field that chose it.
There are eleven separate file fields across five panels, each with its own
"Choose…", "Clear" and a text box for a "URL or project path"; to reuse an
object in a second bubble an author copies a path out of "Reuse this SOG"
and pastes it into the other bubble. Nothing lists what the tour uses, what
is missing, what is no longer used, or how big anything is. Scenes are
reordered with two arrow buttons above the list or Move up/Move down at the
bottom of a long inspector, the start scene is a drop-down in Tour settings,
and deleting is at the bottom of the inspector.

The design, in one line per part:

1. **An Assets tab in the Tour browser**, beside Scenes, Views and Bubbles:
   one list of every file the tour uses that is not a scene, grouped by kind
   (Objects, Images, Sounds, Videos, Pages and documents, Background
   splats), each row with a picture or icon, name, size, how many places use
   it and a state (Not used, Missing, Too large for GitHub).
2. **An Asset tab in the inspector** shows the selected asset: a preview,
   what and where it is, every place it is used with a link that jumps
   there, and Replace, Rename, Show in folder, Remove/Delete.
3. **One context menu pattern** for scenes and assets: right-click, the
   Menu key or Shift+F10, or a "…" button on the row. Every item has a
   keyboard shortcut or is reachable from the menu by keyboard.
4. **Scenes**: drag to reorder (Alt+↑/↓ from the keyboard); the menu has
   Rename, Set as start scene, Duplicate, Move up/down, Replace scene
   files…, Show in folder, Delete scene…. The start scene is marked in the
   list. Scene numbers in the list are the numbers visitors see on the
   scene cards.
5. **Replace keeps every use**: the tour points every place at the new file;
   the old file stays, listed as Not used. Undo puts the old one back.
6. **Remove takes an asset out of every place it is used**, after a
   confirmation that names each place and what happens there; the file
   stays, listed as Not used. Undo puts it back everywhere.
7. **Files are deleted only on purpose**: "Delete…" on a not-used asset, or
   "Delete all not used…", moves files inside the project folder to the
   Recycle Bin, never touches files linked from other folders, and keeps any
   file that Undo can still bring back.
8. **Every file field becomes one "asset field"**: picture, name, and
   "Choose…", which lists the tour's assets of that kind plus "Add a new
   file…" (and "Use a web address…" where a web file is allowed). It replaces
   ImagePicker, the audio source box, the Object SOG box with its two
   buttons and "Reuse this SOG", and the background splat chooser.
9. **What goes**: the scene Sort drop-down and the ↑/↓ buttons, Move up,
   Move down and Delete scene at the bottom of the Scene inspector, Relink
   SOGS, the Splat source / URL box, Tour settings' Starting scene drop-down,
   "Reuse this SOG", and every "URL or project path" text box. No new
   setting.

## 1. What exists today

Line numbers are not stable in this repository (a component is often one
line); identifiers are given instead.

### 1.1 The scene list (`src/object-browser.tsx`, `src/editor.tsx`)

- `ObjectBrowser` is the left panel, "Tour browser", with three tabs:
  Scenes, Views, Bubbles (`browser-tabs`). It is mounted in `Editor` inside
  `aside.scene-sidebar`, with `browser-add` (New scene / Capture view /
  Place bubble) and `sidebar-footer` (Tour settings, Import queue) as
  children.
- Scenes tab: a search box, a sort `<select aria-label="Sort scenes">`
  (Tour order / Name), and `scene-order-controls`: "Scene 2 of 7" with ↑ and
  ↓ buttons that move the *selected* scene (`onReorderScene` →
  `reorder(p.scenes,id,±1)` in `shared/authoring.mjs`). Rows are
  `button.object-row`: thumbnail (`sceneThumbnail`) or the `image_arrow_up`
  icon, the name, "n views · n bubbles". No context menu, no drag, no "…".
  A click selects the scene and opens the Scene inspector.
- Scene inspector (`tab==='scene'`): Name; Frame performance; **Source
  asset** (`Splat source / URL` text box, `Relink SOGS`, `Replace splat…`
  which opens `plyOpen` with `plyReplaceId`); Background
  (`BackgroundEditor`); Scene thumbnail (`ImagePicker` when custom);
  Splat transform; Navigation & starts; detail; Bubble overrides; Scene
  audio (`AudioEditor`); then **Move up · Move down · Delete scene**
  (`current/scene-inspector-bottom.png`). Move up there swaps in place;
  Move down calls `reorder`.
- Delete: `setDeleteSceneId` opens a dialog: "Delete “{name}”? The scene and
  bubbles linking to it will be removed from this tour. Source assets stay
  on disk. Undo restores the scene and its links." → `deleteScene` (removes
  the scene, scene-link bubbles to it, description links to it, prunes its
  content pages; if it was the start, the first remaining scene becomes the
  start).
- Duplicate: Edit › Duplicate selected → `duplicateScene` copies the scene
  record with new ids for views and bubbles. **It shares the same splat,
  collision and media references; no file is copied.** It is not offered on
  the list.
- Start scene: Tour settings › `Starting scene` `<select>` (`p.startScene`).
  The list does not show which scene is the start.
- New scene: `NewSceneDialog` (`src/new-scene-dialog.tsx`) and the empty
  state's Add .sog / Add SOGS scenes / Import PLY scenes.
- Replace: Tools › Replace scene splat, the inspector's Replace splat…, and
  `SceneUnavailable`'s button all open the same dialog: Use an existing SOG
  scene (Choose .sog & replace / Choose SOGS & replace), Use a scene on the
  web (`HostedSceneForm`), or convert a PLY; the job carries
  `replaceSceneId` and `expectedSource` and `applySceneImport` swaps
  `scene.source` when it finishes. "The old source stays active until import
  succeeds."
- Order meaning: `project.scenes` order is the order of the visitor's scene
  cards and their numbers (`src/scene-picker.tsx`: `number = index + 1`), of
  the title page's list, and of the headset's scene list.

### 1.2 Every kind of file a tour references, and where it is chosen

From `allReferences` in `shared/project.mjs`, `collectTourFiles` in
`desktop/tour-files.cjs`, and the editor:

| What | Stored in | Chosen today by | How the file arrives |
| --- | --- | --- | --- |
| Scene splat (`.sog`, SOG folder `meta.json`/`lod-meta.json`, retained `.rad`) | `scene.source`, or `hosting.sceneUrls[id]` | New scene, Replace splat…, `Splat source / URL` box, Relink SOGS | `.sog`/SOGS: **linked**, not copied: registered as `imports/{uuid}/{file}` in `.sources.json`, pointing at the original folder. PLY: converted into `assets/sogs/{uuid}/` (single file) or `assets/converted/{uuid}/` |
| Scene collision | `scene.collider` | Collision tab (generated) | `colliders/{uuid}/…voxel.json` + `.bin` beside it; older paged `…collision.json` |
| Object for an inspector bubble (single-file `.sog`) | `page.objectSog` | `ObjectSogField`: text box "Object SOG", Choose .sog file…, Convert object PLY…; `SogResultPath` "Reuse this SOG" › Copy project path | `.sog`: linked (`imports/…`, `importAsset('sog-object')`). PLY: queued conversion into `assets/sogs/…` |
| Background splat | `scene.background.source` (`type:'splat'`) | `BackgroundEditor` → `importAsset('sogs')` | linked |
| Background panorama | `scene.background.source` (`type:'panorama'`) | `ImagePicker` "360° panorama" | copied |
| Tour cover | `project.cover` | Tour settings › `ImagePicker` "Cover image" | copied |
| Scene picture | `scene.thumbnail` when `thumbnailMode` is custom | Scene inspector › Scene thumbnail › `ImagePicker` | copied |
| Brand logo, browser icon, share image | `branding.logo/favicon/socialImage` | `BrandEditor` › three `ImagePicker`s | copied |
| Bubble image block | `page.blocks[i].url` (`type:'image'`) | `ImagePicker` | copied |
| Images in rich text (bubbles, view descriptions) | inside `richText` | `RichTextEditor` `importImage` | copied (`importImageFile`) |
| Link / embed blocks (PDF, video, local page) | `page.blocks[i].url` | a plain text box "URL or asset path" | typed by hand |
| Custom HTML page | `page.html` | Advanced content › Import HTML | linked; its whole folder is published |
| Scene sound | `scene.audio.source` | `AudioEditor` "Audio URL or project path", Choose audio file… | linked (`importAsset('audio')`) |
| View sound | `viewpoint.audio.source` | `AudioEditor` in the View inspector | linked |
| View pictures | `viewpoint.thumbnail` | captured automatically | **inline image data in the tour file, not a file**: not an asset |

"Copied" means `asset:image-file` / `importAsset('image')` copies the
picture into `media/{uuid}.{ext}` inside the project, so its name on disk
is a random id. "Linked" means `asset:import` records the file's own folder
in `.sources.json` under a new `imports/{uuid}` prefix and leaves the file
where it is (`registerSource` in `desktop/main.cjs`); the local server and
publishing resolve `imports/{uuid}/…` to that folder (`sourcePath` in
`desktop/export.cjs`). Turning on Tour history copies linked files into the
project and drops their prefixes (`prepareTour` in `desktop/git.cjs`).

### 1.3 The project folder

| Path | What |
| --- | --- |
| `config/tour.json`, `config/hosting.json` | the tour and where scenes are served from |
| `.sources.json` | linked folders: `imports/{uuid}` → `{dir, kind}` (private, not published, not in history) |
| `media/` | copied pictures |
| `assets/sogs/`, `assets/converted/` | PLY conversions (scenes and objects) |
| `colliders/` | generated collision |
| `imports/{uuid}/…` | only a name: the files are in the linked folder, unless Tour history copied them here |
| `conversion-logs/`, `collision-logs/`, `autosave.json`, `.spark-tour-*` | Studio's own; never assets |

### 1.4 Validation, "missing", "unused"

- `collectTourFiles` walks `allReferences` and returns `files` (path,
  source, bytes) and `missing` (`"{path}: {reason}"`). It is used by
  Tools › Validate project (`asset:validate`: "Missing or invalid asset:
  …"), by Tour history ("Relink missing assets before saving a version"),
  by `estimateWebsite` (which also lists `largeFiles` over 25 MiB and
  `oversizedFiles` over 100 MiB) and by publishing's fingerprint.
  Tests: `tests/export-compat.test.mjs` ("asset validation follows active
  content…"), `tests/voxel-collision-files.test.mjs`,
  `tests/content-references.test.mjs`.
- **There is no "unused" notion.** When the last reference to a file goes
  (Clear, Remove audio, delete a bubble, delete a scene, replace a splat,
  type a new path), nothing happens to the file: it stays in `media/`,
  `assets/` or its linked folder, and its `.sources.json` prefix stays. It
  is invisible from then on. Nothing ever deletes an author's file.
- Missing is only discovered by Validate project, by publishing, or by the
  scene failing to load (`SceneUnavailable`).

### 1.5 Undo, imports, the log

- `change(fn)` snapshots `project` (and `hosting`) before every edit; 100
  steps; `history('undo'|'redo')`. Locked while a dialog is open
  (`historyLocked`). File operations (copying, conversion,
  `.sources.json`) are not part of undo; the tour changes they cause are.
- The import queue (`desktop/import-queue.cjs`, `ImportJob`) runs scene and
  object conversions one at a time; finished jobs are applied with
  `applyQueuedImport`, which refuses if the scene was deleted or its source
  changed meanwhile ("The converted file is in the project."). Status
  sentences go to the status bar and the status history
  (`StatusLogDialog`, `createStatusLog`).

### 1.6 The visual language

`src/style.css` and `src/editor-workflow.css`: Inter/Segoe UI 13 px, white
text on dark glass over the scene (`--panel: rgba(0,0,0,.24)`,
`backdrop-filter: blur(20px) saturate(1.1)`, `--border:
rgba(255,255,255,.28)`, `--control: rgba(255,255,255,.08)`). Rows: 10 px
radius, selected `rgba(255,255,255,.15)` with a `rgba(255,255,255,.5)`
border; row name 11 px/500, detail 9 px muted. Browser tabs 11 px pills;
inspector tabs 11 px with a 2 px underline; inspector sections are 10 px
rounded boxes with a chevron. Menus (`src/editor-menus.tsx`,
`.editor-menu-popup`): `rgba(30,30,30,.92)`, 12 px radius, items 12 px with
a 20 px icon and a right-aligned `kbd`, `role="menu"`, arrow keys, Home,
End, Esc. Dialogs: `.modal-shade` + `.dialog` (17 px radius glass,
eyebrow, h2, `.actions`, `button.danger`). The new Recent projects list
(`src/recent-projects.tsx`) is the newest example of a list with states:
a red uppercase "MISSING" pill, a remove button per row, a wording object
(`recentText`) exported for checks, pure logic in `shared/*.mjs` with unit
tests, and an editor-in-a-browser check with a stand-in bridge
(`scripts/editor-panel-status-check.mjs`). This design follows all of it.

## 2. What is wrong

1. **Assets are invisible.** An object used by three bubbles, a logo, a
   sound shared by two scenes: none can be seen as a thing. The author
   cannot answer "what does this tour use, and how big is it?" except by
   publishing.
2. **Reuse means copying paths.** "Reuse this SOG › Copy project path" and
   eleven "URL or project path" boxes ask authors to handle internal paths
   like `imports/3f2c…/lens.sog`. Authors should not need to be sysadmins.
3. **Nothing says what is missing until it fails.** A linked object whose
   folder was moved breaks silently until Validate or Publish.
4. **Files pile up.** Every Clear, replace and re-import leaves a file
   behind, unseen, forever; scene files are gigabytes.
5. **Replacing a shared file means editing every place by hand.**
6. **Scene management is spread over three places** (arrows above the list,
   buttons at the bottom of the inspector, a drop-down in Tour settings)
   and the order — what visitors see — cannot be changed by moving the
   thing itself.

## 3. Principles

- Replace, do not add: each new control removes at least one old one
  (section 6 lists them). No new setting.
- One pattern everywhere: a row, a "…" button, a right-click menu with the
  same items, F2 to rename, Delete to delete. Scenes and assets behave the
  same where they can.
- The list shows facts; the inspector explains them. A row is one line of
  name and one line of detail; the Asset inspector says what each state
  means and what to do.
- **Nothing is lost silently.** Every change to the tour is undoable. A
  file is never deleted as a side effect: removing, replacing, deleting a
  scene all leave the files. Files are deleted only by an explicit Delete
  with a confirmation that names them, and go to the Recycle Bin.
- Plain words: "asset" is the owner's word for the tab and is already used
  in the editor ("Source asset"); every other sentence says picture, sound,
  object, file, folder. No paths unless the author asks where a file is.

## 4. The asset manager

### 4.1 Where it lives, and why

A fourth tab in the Tour browser: **Scenes · Views · Bubbles · Assets**
(the tabs fit at the panel's 235 px default: four 11 px labels). Selecting
an asset opens a fifth inspector tab, **Asset**, the way selecting a bubble
opens the Bubble tab.

Why there: the Tour browser is already "the list of things in the tour";
the owner asked for management *on the list*; the inspector is where a
selected thing is explained and edited. A separate window or dialog would
add a place; this adds a tab and removes eleven file boxes, the copy-a-path
workflow and the Relink button (section 6). The Assets tab is tour-wide,
like Scenes, so it shows no scene name under the tabs.

### 4.2 What an asset is, for the author

**An asset is a file the tour uses**, once, however many places use it.
A scene's own files (its splat and its collision) are listed too, in the
first group, Scene files, but they belong to the scene: they are changed
with "Replace scene files…" and go when the scene is deleted, never from
the Assets tab (owner's request after the first build: *"I don't know that
it knows to list ssogs or other scene files as assets"*). A SOG folder or a custom
HTML page with its folder counts as one asset (its size is the folder's).
Web addresses are assets too (kind as their extension says, size unknown,
never "missing": Studio does not fetch them to check).

Groups, in this order, each with its count, collapsible:

| Group | Contains | Icon / picture |
| --- | --- | --- |
| Scene files | each scene's splat (streamed SOG folder, SOG folder or single `.sog`) and its collision, "Used by {scene}"; a hosted scene's address (On the web) | the scene's picture / `directions_walk` |
| Objects | single-file `.sog` objects of inspector bubbles | `view_in_ar` |
| Images | cover, scene pictures, logo, browser icon, share image, panoramas, bubble images, rich-text images | the picture itself |
| Sounds | scene and view sounds, audio files linked in content | `volume_up` |
| Videos | `.mp4`/`.webm` linked or embedded in content | video glyph |
| Pages and documents | custom HTML pages, PDFs and other linked files | `code` / document glyph |
| Background splats | `.sog`/SOGS used as a scene background | `panorama` |
| Old scene files | **only under the "Not used" filter**: splats no longer used by any scene (after Replace or Delete scene) | `image_arrow_up` |

A Scene files row shows its name (the file or folder name; a folder Studio
named itself shows the scene's name, and a collision "{scene} collision"),
its kind (A52), its total size and "Used by {scene}". Its menu and the
inspector offer Find scene files… (when missing), Replace scene files…,
Show in folder and Go to scene; Rename, Remove from tour and Delete are
there but off, each with its one-line reason (A58–A60). Search, All,
Missing and the count include the group; Not used does not. "Too large for
GitHub" goes by the largest single file of a folder.

Old scene files appear only under Not used because that is the only time an
author needs to see them as files: to free the space. Scene files in use are
listed under Scene files.

### 4.3 What a row shows

```
[pic] Lighthouse lens                    [ … ]
      38.4 MB · 3 places
```

- Picture (images, 48 × 33, as scene rows) or the group's icon; a missing
  file shows the `error` icon instead of a stale picture.
- Name, one line, ellipsis; the full name is the tooltip and the accessible
  name (which also says the kind, since the row shows it only through its
  group).
- Detail: size · "{n} places" / "1 place" / "Not used". Size in KB, MB or GB
  with at most one decimal, as publishing does. A web asset says "On the
  web". The kind is the group heading, so the row does not repeat it.
- A state pill at the start of the detail line, only for the two states that
  need attention: **Missing** (red, as Recent projects) and **Too large for
  GitHub** (amber; only when the tour publishes to GitHub and the file is
  over 100 MB); the line wraps under a pill. "Not used" is plain text in the
  detail: it is a fact, not a problem. No pill for files over 25 MB on
  Cloudflare: Studio puts those in Cloudflare's storage automatically, so
  the inspector says so as a fact and the list stays quiet.
- The "…" button, at the right: shown on the hovered, focused and selected
  row and while its menu is open, and always on touch screens
  (`@media (hover:none)`), so names get the full width the rest of the time
  (the panel is 235 px by default).

Above the list: the search box ("Search assets"), and three filter chips:
**All · Not used {n} · Missing {n}** (a chip with 0 is hidden, not
disabled; All always shows). They replace the Sort drop-down this tab
would otherwise get: assets are listed by group, then by name.

Below the list: "{shown} of {total} assets" (as other tabs), then the
`browser-add` button **Add files…**, which imports one or more files of any
kind the tour can use; they arrive as Not used (and selected) until placed.
Under the Not used filter it becomes **Delete all not used…**.

Sizes, Missing and Linked are read by the desktop side when the tab or the
asset field's chooser opens and when the window regains focus (one `stat`
per file, folders summed once and cached by modification time, as
`createHashCache` does for hashes; a streamed SOG's lod-meta.json is read
for its level count). The rows show at once with their names; until the
first answer for an open project the list says "Reading file sizes…"
(polite live region), the count line is busy, the Not used and Missing
chips show "…" and cannot be chosen, and nothing can be deleted in bulk, so
no number looks final and no file looks missing. Later reads (focus, after
Add, Delete, Find) are quiet and keep the list. A failed first read says
so, with Try again (A55). The scene list's Missing pill waits the same way.

### 4.4 The Asset inspector

Eyebrow ASSET, then the name as `h2`, then:

1. **Preview**: the picture; a play button for sounds and videos; the
   object's icon with "Open in object inspector" for objects (opens the
   same inspector visitors get, on top of the editor) — the object viewer
   already exists; no new renderer.
2. **Facts**: Kind ("Object, single-file SOG"), Size, Where: "In the project
   folder" or "Linked from {folder}" (the folder, shortened in the middle,
   full on hover; this is the one place a path appears).
3. **State** sentence (A20–A27), with its action: Missing → **Find file…**;
   Too large for GitHub → the sentence only (the way out is Replace with a
   smaller file or Cloudflare, as the publish panel already says).
4. **Used in**: one row per place: an icon for the kind of place, scene
   name › place ("Lighthouse Gallery › Bubble “The lens”", "Tour settings ›
   Cover image", "Branding › Browser icon", "Harbour Gate › Scene sound",
   "Ropewalk Workshop › View “The long walk” › Sound"). Each row is a button
   that jumps (4.6).
5. **Actions**: Replace… · Rename · Show in folder · and Remove from tour…
   (in use) or Delete… (not used).

### 4.5 Actions

| Action | What happens | Undo |
| --- | --- | --- |
| **Add files…** | Opens the Windows file dialog for any kind Studio accepts; pictures are copied into `media/` as today, everything else linked as today. Each file becomes a Not used asset, named after its file (without the extension) | Nothing to undo (no tour change); it can be deleted |
| **Replace…** | File dialog limited to the same kind (an object takes a single-file `.sog`, or a PLY to convert, which queues as today). The new file is added like Add files, then **every reference to the old file is changed to the new one** in one undoable step. The name moves to the new file; the old file stays, listed Not used as "{its file name} (old file)". Status A40 | Undo points every place back at the old file |
| **Rename** | Inline in the row (and from the inspector's Rename, which focuses the row's field). Changes the name **shown in Studio** only; the file on disk keeps its name (4.8) | Yes |
| **Show in folder** | Opens Explorer at the file, selected (`shell.showItemInFolder`). For a linked file, that is its own folder | — |
| **Used in → a place** | Jumps there (4.6) | — |
| **Remove from tour…** | Only when in use. Confirmation lists each place and what happens there (wording R1–R12). Then every reference is cleared in one step; the file stays, Not used | Yes, everywhere at once |
| **Delete…** | Only when not used. Files inside the project folder go to the Recycle Bin; a linked file is only taken off the list (its `.sources.json` prefix removed) and is never touched | No (the Recycle Bin has it); the confirmation says so |
| **Delete all not used…** | Same, for every Not used asset shown, with the list and the total size; keeps any file that Undo can still bring back (4.7) | No; same |
| **Find file…** | Only when Missing. File dialog starting at the old folder; for a linked file the folder record is changed so the same reference finds it (no tour change: every place stays as it was); for a file in the project, the chosen file is copied to the missing path. If the chosen file's kind differs, Studio refuses | No tour change |

What Remove does in each kind of place (it reuses the existing "clear"
behaviour of each field; nothing new is invented):

| Place | After Remove |
| --- | --- |
| Object of an inspector bubble | the bubble stays, with its story, and no object (validation then reminds the author, as today when the field is empty) |
| Bubble image block | the block stays, empty, with its caption |
| Image in rich text | the image is taken out of the text; the text stays |
| Link or embed block | the block stays with its text, without the link |
| Custom HTML page | the bubble goes back to its blocks ("Use blocks instead") |
| Scene sound, view sound | the sound is removed (as Remove audio) |
| Background splat or panorama | the background becomes the plain colour |
| Scene picture | the scene uses its starting view's picture |
| Tour cover | the start scene's picture is used, as today when empty |
| Logo, browser icon, share image | not shown; the share image falls back to the cover, as today |

### 4.6 "Used in" jumps

A place button selects what it names and opens the inspector there:
scene places select the scene; a bubble opens the Bubbles tab with the
bubble selected and the Bubble tab scrolled to the asset field, which
flashes once; a view opens Views and the View tab; Tour settings and
Branding open Tour settings at that field. The browser stays on the tab
that the jump needs; "Back to assets" is not needed because the Assets tab
keeps its filter, search and selection (as the other tabs keep theirs).

### 4.7 Unused and missing files

- **Unused files are kept until the author deletes them.** Studio cannot
  know whether "not used now" means "not wanted": the author may be about
  to place it, or Undo may bring a use back. The "Not used" chip shows
  them; Delete and Delete all not used are the only ways a file leaves.
- What counts as Not used: a file Studio put in the project (`media/`,
  `assets/sogs/`, `assets/converted/`) or linked (`.sources.json`) that no
  part of the tour uses, plus assets added with Add files and not yet
  placed. Files the author put in the project folder by hand are not
  listed (Studio did not add them, so it does not offer to delete them).
  Collision folders whose scene is gone are listed under Old scene files
  with that scene's splat.
- **Undo-safe deletion**: a file referenced by any step in this session's
  Undo/Redo history, or by the recovery copy, is not deleted by Delete all
  not used; the confirmation says "{n} of them can still come back with
  Undo, so they are kept until you close the project." Single Delete on
  such a file is disabled with that reason as its tooltip.
- Files a saved Tour history version uses stay in that history (Git keeps
  them); deleting the working copy does not change a saved version.
- **Missing**: the row has the red pill; the inspector says where it was
  and offers Find file…. Validate project and publishing still report it,
  now with "Show in Assets". The Missing chip appears whenever there is
  one. A missing scene file appears on the scene row (5.4) and in Scene
  files.

### 4.8 Names

An asset's name is shown in Studio only: the list, the inspector, the
asset field, the confirmation. It defaults to the file name without its
extension (and for a picture copied into `media/{uuid}`, the original file
name, which `asset:image-file` records at import). Rename changes only the
name. Changing the file's name on disk is not offered because a linked
file belongs to the author's own folder, and because the published address
of the file would change, so visitors' browsers and Cloudflare would fetch
it again for nothing. The names are kept in the tour as an optional map from
reference to name (`project.assetNames`, task T1 of `plan.md`): an old
tour without it shows file names. Names must be unique within a group
(A42); two files with the same file name get "(2)" when first listed.

## 5. Managing scenes from the list

### 5.1 Rows

```
[pic¹] Harbour Gate                [ … ]
       START  9 views · 3 bubbles
```

- Number = position = the number on the visitor's scene card, shown as a
  small badge on the picture's corner (as on the visitor's card). Always
  "Tour order" (the Sort drop-down goes; search still filters, and while
  filtered the numbers stay the tour's numbers and dragging is off: "Clear
  the search to change the order" in the tooltip).
- **START** pill at the start of the detail line of the start scene
  (replaces Tour settings' drop-down).
- State in the detail line: "Scene files missing" (red pill **Missing**),
  "Replacing scene files · 62%" while a replace job runs, "On the web" for
  a hosted scene.
- The whole row is the drag handle (the pointer is a grab hand over it);
  there is no separate grip, which would cost the name 16 px.

### 5.2 Drag and drop

- Press on a row and move 4 px: the row lifts (a translucent copy follows
  the pointer), a 2 px white line shows where it will land, the list
  scrolls when the pointer nears its top or bottom. Release drops; Esc or
  releasing outside the list cancels. One undoable step. Status: "Moved
  “{name}” to {n} of {total}." Visitors see the new order the next time
  the tour is published.
- Keyboard: **Alt+↑ / Alt+↓** on a focused row moves it (also Move up /
  Move down in the menu). Focus stays on the moved row.
- Drag is off while the tour is read-only (preview, a dialog, Studio busy)
  — exactly where `authoringLocked` disables editing today.

### 5.3 The scene menu

Right-click on a row, the Menu key or Shift+F10 on a focused row, or the
"…" button. The menu opens at the pointer (right-click) or under the "…"
button; it uses `.editor-menu-popup` and its keyboard (↑ ↓ Home End,
Enter, Esc returns focus to the row).

| Item | Shortcut | What | Undo |
| --- | --- | --- | --- |
| Rename | F2 | Inline field in the row; Enter keeps, Esc cancels; the inspector's Name field stays for longer edits | Yes |
| Set as start scene | | Moves the START pill; disabled on the start scene ("This is the start scene") | Yes |
| Duplicate | Ctrl+D | `duplicateScene` as today, placed right after the original and selected; **shares the scene's files** (no copy); name "{name} copy" in rename mode at once | Yes |
| Move up / Move down | Alt+↑ / Alt+↓ | as drag | Yes |
| Replace scene files… | | today's replace dialog, unchanged (Use an existing SOG scene / Use a scene on the web / Convert a PLY); renamed from "Replace splat…" | Yes (the swap) |
| Show in folder | | Explorer at the scene's `.sog` or SOG folder; disabled for a web scene ("This scene loads from the internet") | — |
| Delete scene… | Delete | confirmation (5.5) | Yes |

Multi-select: **not offered.** Each action is about one scene, drag moves
one, and the only bulk job — clearing out old files — is Delete all not
used. It does not earn its place (decision 6).

### 5.4 Duplicate without duplicating gigabytes

A duplicate is a new scene record pointing at the same splat, collision,
background and sounds; views and bubbles are copied with new ids (exactly
today's `duplicateScene`). Bubble *content* (stories, objects) is shared
by reference too, as today. Nothing is copied on disk. If the author then
uses "Replace scene files…" on the copy, only the copy changes.

### 5.5 Delete scene

Confirmation (wording D1–D8): names the scene, how many views and bubbles
go with it, which bubbles in other scenes lead here and will be removed,
and, for the start scene, which scene becomes the start. **The scene's
files stay in the project folder**; they become Old scene files under
Assets › Not used, where they can be deleted. Undo brings the scene and its
links back.

Why the files stay: a scene's files are often gigabytes that took an hour
to convert; Undo must be able to bring the scene back whole; and another
scene (a duplicate) may share them. Deleting files is a separate, explicit
act with its own confirmation (4.7).

The only scene can be deleted: the editor shows "Add your first scene.",
as for a new project. Undo brings it back.

## 6. What this replaces

| Removed or simplified | Where | Replaced by |
| --- | --- | --- |
| Sort scenes drop-down (Tour order / Name) | Scenes tab | Always tour order; search still filters |
| "Scene n of m" with ↑ ↓ | Scenes tab | Drag, Alt+↑/↓, Move up/down in the menu; the number on each row |
| Move up · Move down · Delete scene | bottom of the Scene inspector | the scene menu |
| Starting scene drop-down | Tour settings | Set as start scene; START pill |
| Splat source / URL text box | Scene inspector › Source asset | A read-only "Scene files" line (name, kind, size, In the project folder / Linked from / On the web) with **Replace scene files…** |
| Relink SOGS | Scene inspector | Replace scene files… (and Find file… on a missing scene) |
| "Replace splat…" / Tools › "Replace scene splat" | inspector, Tools menu | renamed **Replace scene files…** (same dialog) |
| `ImagePicker` (drop zone, Choose image file…, Clear, "Image URL or project path") | cover, scene picture, logo, browser icon, share image, panorama, image blocks | **Asset field** (6.1) |
| `AudioEditor`'s "Audio URL or project path" and Choose audio file… / Remove audio | scene and view sound | Asset field; Loop and Volume stay |
| `ObjectSogField` (Object SOG box, Choose .sog file…, Convert object PLY…) and `SogResultPath` (Reuse this SOG, Copy project path) | object bubbles | Asset field; "Convert from PLY…" is an item in its chooser |
| Background splat chooser | `BackgroundEditor` | Asset field |
| "URL or asset path" box of link and embed blocks | bubble content | Asset field with "Use a web address…" |
| Validate project's "Missing or invalid asset: …" lines | Tools › Validate project | One line "{n} files are missing." with **Show in Assets** |

Kept: Edit › Duplicate selected and Delete selected (they act on the
selection, now also on an asset: Delete selected on an asset = Remove from
tour… or Delete…), the New scene dialog, the import queue, Validate
project, the Scene inspector's Name field.

### 6.1 The asset field

One component for every file choice:

```
Object                                 Choose…  ✕
┌───────────────────────────────────────────────┐
│ [icon] Lighthouse lens                        │
│        38.4 MB · also used in 2 other places  │
└───────────────────────────────────────────────┘
```

- The label line carries the actions (Choose…, and ✕ when something is
  chosen; Find file… first when it is missing), so the box below gets the
  full width of the inspector for the name.
- The box: picture or icon, the asset's name, size and "also used in {n}
  other places" when shared (so the author knows a Replace from the Assets
  tab would change those too). Click the name: "Show in Assets". Empty:
  F2 with F9 under it.
- **Choose…** opens a list (popover, same glass as menus) of the tour's
  assets of that kind, with a search box over 8 items, Not used ones
  marked, the current one ticked; then **Add a new {kind} file…**, and
  where it applies **Convert from PLY…** (objects) or **Use a web
  address…** (pictures, sounds, videos, links). Choosing is one undoable
  step.
- **✕** "Remove from here" clears this one place (the asset stays, maybe
  Not used now).
- Dropping a file on the field adds and chooses it (as ImagePicker's drop
  zone today).
- Missing: the field shows the red pill and "Find file…".

## 7. States and edge cases

| State | What the author sees |
| --- | --- |
| Empty project (no scenes) | Scenes: "No scenes yet. Add the first one with New scene." Assets: "No assets yet." + A50. Both tabs present |
| A project with scenes and no assets | Assets: A50 and Add files… |
| A missing file | Row: red MISSING pill. Inspector: A22 + Find file…. Chip "Missing 1". Fields that use it show the pill |
| A missing scene file | Scene row: MISSING pill, detail "Scene files missing"; the scene menu's first item becomes **Find scene files…**; the canvas shows `SceneUnavailable` as today |
| An asset used in several places | "3 places"; Used in lists all; Remove's confirmation lists all; Replace changes all |
| A file changed outside Studio | On window focus the size and picture refresh. No state, no question: the tour uses the file at that path, so the change is simply in the tour; publishing sends it next time (it already compares size and time) |
| A file renamed or moved outside Studio | Missing; Find file… |
| Removing the start scene | D4 names the new start (the first remaining scene); Undo restores both |
| Deleting the only scene | Allowed; D5; empty-project state; Undo restores |
| Very long names | One line with ellipsis in rows, two lines in the inspector heading, full in tooltips and accessible names; the rename field scrolls |
| Hundreds of assets | Groups collapse (remembered per project for the session); search; chips; the list scrolls with a sticky group heading. No paging. Rows are plain DOM (240 rows measured in the mockup: no delay) |
| Drag while an import runs | Allowed. A scene that arrives during a drag is appended at the end after the drop. A scene being replaced shows its progress and can be moved; Replace scene files… is disabled for it ("Already replacing") |
| Delete a scene whose files are being replaced | D7 adds "Its replacement stops."; the job is cancelled; the converted file, if any, is kept (as `applySceneImport` already says) |
| Undo of a scene delete | The scene comes back in its place, with its links and start status |
| Undo of Remove from tour | Every place gets the asset back at once |
| Undo after Delete all not used | Kept files (4.7) can come back; deleted ones were never referenced by the history, so Undo cannot need them |
| A rename that collides | The field stays open with A42/S12 under it; Enter does nothing until the name differs |
| An empty name | S13 / A43; Esc restores the old name |
| Replace with a file of another kind | The file dialog only offers the same kind; a wrong file found anyway is refused with A44 |
| Replace or Find file with the same file | Nothing changes; status A45 |
| A web asset | Kind from its extension; "On the web"; no size, never Missing; Show in folder disabled ("This file is on the web"); Replace may choose a file or another address |
| Linked file inside another project's folder | Shown as Linked from {folder}; nothing special |
| Tour history turned on | Linked files are copied into the project (today's behaviour); rows change from "Linked from" to "In the project folder"; nothing else |
| Preview mode or a dialog open | Rows still select and menus open, but every item that changes the tour is disabled (same rule as `authoringLocked`) |

## 8. Wording

Rules: sentence case; a button says what happens; numbers as digits; sizes
in KB, MB, GB with at most one decimal; `{…}` is a value; "asset" only in
the tab, the inspector tab, "Search assets", the count and "Show in
Assets"; otherwise picture, sound, object, video, page, file. All strings
live in one exported object (`assetText` in `src/asset-text.ts`, as
`recentText`), so checks can import them.

### 8.1 Tabs, lists, chips

| ID | Where | Text |
| --- | --- | --- |
| A1 | Browser tab | Assets |
| A2 | Inspector tab | Asset |
| A3 | Search placeholder and label | Search assets |
| A4 | Chips | All · Not used {n} · Missing {n} |
| A5 | Group headings | Scene files · Objects · Images · Sounds · Videos · Pages and documents · Background splats · Old scene files |
| A6 | Group heading button (accessible) | {group}, {n}, collapse / expand |
| A7 | Row detail | {size} · {n} places / 1 place / Not used |
| A8 | Row detail, web | On the web · {n} places |
| A9 | Pills | Missing · Too large for GitHub |
| A10 | Count | {shown} of {total} assets |
| A11 | Add button | Add files… |
| A12 | Its tooltip | Add pictures, sounds, videos, objects or pages. They wait here until you use them. |
| A13 | Bulk button (Not used filter) | Delete all not used… |
| A14 | No match | No asset has that name. |
| A15 | "…" button (accessible) | More for {name} |
| A16 | Kinds | Object · Image · Sound · Video · Page · Document · Background splat · Scene files |
| A52 | Kinds, scene files | Streamed SOG · {n} detail levels · Single-file SOG · SOG folder · Collision |
| A53 | Row detail, scene files | {kind} · {size} · Used by {scene} / Used by {n} scenes |
| A54 | Reading, under the chips | Reading file sizes… |
| A55 | Reading failed | Studio couldn't read the file sizes. · Try again |
| A56 | Scene file in a folder Studio named | {scene} / {scene} collision |

### 8.2 Asset inspector

| ID | Where | Text |
| --- | --- | --- |
| A17 | Eyebrow | ASSET |
| A18 | Nothing selected | Select an asset in the list to see where it is used. |
| A19 | Facts labels | Kind · Size · Where |
| A20 | Where | In the project folder / Linked from {folder} / On the web |
| A21 | State, in use | Used in {n} places. / Used in 1 place. |
| A22 | State, missing | Studio can't find this file. It was in {folder}. Every place that uses it shows nothing until you find it. · **Find file…** |
| A23 | State, not used | Not used. It stays in the project until you delete it. |
| A24 | State, not used, Undo can bring it back | Not used. Undo can still bring it back, so it is kept until you close the project. |
| A25 | State, too large for GitHub | {size} is more than GitHub accepts (100 MB per file). Publishing to GitHub stops at this file. Use a smaller file, or publish with Cloudflare. |
| A26 | Fact, Cloudflare, over 25 MB | Over 25 MB: Cloudflare keeps it in its storage. Studio does this for you. |
| A27 | Fact, object | Visitors can turn this object in the object inspector. The scene stays in memory while they do, so keep objects small. |
| A28 | Used in heading | Used in |
| A29 | Used in row (accessible) | Go to {place} |
| A30 | Places | {scene} › Bubble “{label}” · {scene} › View “{name}” · {scene} › View “{name}” › Sound · {scene} › Scene sound · {scene} › Background · {scene} › Scene picture · Tour settings › Cover image · Branding › Logo · Branding › Browser icon · Branding › Share image · {scene} › 3D preview for VR · {scene} › View “{name}” › 3D preview for VR |
| A31 | Preview button, object | Open in object inspector |
| A32 | Buttons | Replace… · Rename · Show in folder · Remove from tour… · Delete… |

### 8.3 Asset menu

| ID | Item | Shortcut / note |
| --- | --- | --- |
| A33 | Find file… | first, only when Missing |
| A34 | Rename | F2 |
| A35 | Replace… | |
| A36 | Show where it is used | opens the Asset tab at Used in |
| A37 | Show in folder | disabled for web: "This file is on the web" |
| A38 | Remove from tour… | Delete; only when in use |
| A39 | Delete… | Delete; only when not used; disabled when Undo can bring it back: "Undo can still bring this back. It can be deleted after you close the project." |
| A57 | Go to scene | scene files only, with Find scene files… (S8), Replace scene files… and Show in folder |

### 8.4 Asset messages

| ID | When | Text |
| --- | --- | --- |
| A40 | Replaced | “{name}” replaced in {n} places. Undo puts the old file back. (The old file's row: “{file name} (old file)”) |
| A41 | Renamed | Renamed to “{name}”. |
| A42 | Rename collides | Another {kind} is already called “{name}”. |
| A43 | Empty name | Give it a name. |
| A44 | Wrong kind | That is not {a kind}. Choose {a kind} file. |
| A45 | Same file | That is the file it already uses. |
| A46 | Found | Found “{name}”. Every place that uses it shows it again. |
| A47 | Added | Added {n} files. They are under Not used until you use them. |
| A48 | Removed | “{name}” removed from {n} places. The file is still in the project. Undo puts it back. |
| A49 | Deleted | Deleted {n} files ({size}) — they are in the Recycle Bin. |
| A50 | Empty list | No assets yet. Pictures, sounds, videos and objects you add to scenes, bubbles and branding appear here, with where each is used. |
| A51 | Missing, in Validate project | {n} files are missing. · Show in Assets |
| A58 | Scene files, Rename off | Scene files keep the name of their file or folder. |
| A59 | Scene files, Remove from tour off | A scene needs its files. Use Replace scene files… to change them. |
| A60 | Scene files, Delete off | A scene uses these files. Delete the scene in the Scenes tab first. |
| A61 | Adding, while the files are copied (status bar, with a turning ring) | Adding the chosen files to the project… |
| A62 | Deleting, while the files are moved (status bar, with a turning ring) | Moving the files to the Recycle Bin… |

### 8.5 Remove and delete confirmations

| ID | Where | Text |
| --- | --- | --- |
| R1 | Eyebrow | REMOVE FROM TOUR |
| R2 | Headline | Remove “{name}” from the tour? |
| R3 | Sentence | It is used in {n} places. Each one loses it: |
| R4 | Place line, object | {place}: the bubble keeps its story, with no object to turn. |
| R5 | Place line, image block | {place}: the image block is left empty. |
| R6 | Place line, sound | {place}: no sound plays. |
| R7 | Place line, background | {place}: the background becomes the plain colour. |
| R8 | Place line, cover / pictures | {place}: Studio uses the start scene's picture instead. / the scene uses its starting view's picture. |
| R9 | Place line, branding | {place}: not shown. |
| R10 | Footer | The file stays in the project and is listed under Not used. Undo puts it back everywhere. |
| R11 | Buttons | Remove from tour · Keep it |
| R12 | Place line, page / link | {place}: the bubble goes back to its blocks. / the link is removed; its text stays. |
| R13 | Place line, 3D preview for VR (issue #21) | {place}: VR cards show the scene's flat picture. |
| R14 | Place line, a view's 3D preview for VR (issue #21) | {place}: VR cards show the view's flat picture. |
| X1 | Eyebrow | DELETE FILES |
| X2 | Headline, one / many | Delete “{name}”? / Delete {n} files that are not used? |
| X3 | List | {name} · {size} (one line each; at most 8, then "and {n} more") |
| X4 | Sentence | Files in the project folder go to the Recycle Bin ({size}). |
| X5 | Linked | {n} of them are in other folders on this computer. Studio only takes them off this list and leaves the files where they are. |
| X6 | Kept | {n} of them can still come back with Undo, so they are kept until you close the project. |
| X7 | History | Versions saved in Tour history keep their own copies. |
| X8 | Buttons | Delete {n} files / Delete file · Keep them / Keep it |
| X9 | Note | You can't undo this in Studio. You can restore the files from the Recycle Bin. |

### 8.6 Scenes

| ID | Where | Text |
| --- | --- | --- |
| S1 | Start pill | Start |
| S2 | Row detail | {n} views · {n} bubbles |
| S3 | Row detail, states | Scene files missing · Replacing scene files · {percent}% · On the web |
| S4 | Row (accessible) | {number}. {name}{, start scene}{, scene files missing} |
| S5 | Row tooltip | Drag to change the order visitors see. Right-click for more. |
| S6 | Row tooltip, filtered | Clear the search to change the order. |
| S7 | Menu | Rename · Set as start scene · Duplicate · Move up · Move down · Replace scene files… · Show in folder · Delete scene… |
| S8 | Menu, missing files | Find scene files… (first) |
| S9 | Disabled reasons | This is the start scene · Already first · Already last · Already replacing · This scene loads from the internet |
| S10 | Moved | Moved “{name}” to {n} of {total}. |
| S11 | Start | “{name}” is now the start scene. Visitors begin here. |
| S12 | Rename collides | Another scene is already called “{name}”. |
| S13 | Empty name | Give the scene a name. |
| S14 | Duplicated | Duplicated “{name}”. The copy uses the same scene files. |
| S15 | Empty | No scenes yet. Add the first one with New scene. |
| S19 | Tour settings, where the drop-down was | The start scene is chosen in the scene list: right-click a scene, then Set as start scene. |
| S20 | Scene inspector, under its sections | Order, start scene, duplicate and delete are in the scene list: right-click a scene or use its … button. |
| S16 | Scene files line (inspector) | Scene files: {name} · {kind} · {size} · {where} · **Replace scene files…** |
| S17 | Announcement after Alt+↑/↓ | {name}, {n} of {total} |
| S18 | Drag announcement | Picked up {name}, {n} of {total}. / {name}, over {n}. / Dropped {name} at {n} of {total}. / Cancelled; {name} is back at {n}. |

### 8.7 Delete scene

| ID | Where | Text |
| --- | --- | --- |
| D1 | Eyebrow | DELETE SCENE |
| D2 | Headline | Delete “{name}”? |
| D3 | Sentence | Its {n} views and {n} bubbles go with it. |
| D4 | Start scene | It is the start scene: visitors will begin at “{next}” instead. |
| D5 | Only scene | It is the only scene, so the tour will have none until you add one. |
| D6 | Links | {n} bubbles in other scenes lead here and will be removed: {scene} › “{label}”, … |
| D7 | Replacing | Its replacement, still running, stops. |
| D8 | Files | Its files stay in the project folder, under Assets › Not used, until you delete them. Undo brings the scene back. |
| D9 | Buttons | Delete scene · Keep scene |
| D10 | Deleted | “{name}” deleted. Undo brings it back. |

### 8.8 Asset field

| ID | Where | Text |
| --- | --- | --- |
| F1 | Field labels | Object · Image · Cover image · Scene picture · Logo · Browser icon · Share image · 360° panorama · Background splat · Sound · Video · Link · 3D preview for VR |
| F2 | Empty | No {kind} chosen |
| F3 | Detail | {size} · also used in {n} other places |
| F4 | Button | Choose… |
| F5 | ✕ (accessible) | Remove from here |
| F6 | Chooser search | Find {a kind} |
| F7 | Chooser rows | {name} · {size} · Not used / {n} places |
| F8 | Chooser items | Add a new {kind} file… · Convert from PLY… · Use a web address… |
| F9 | Drop hint | Drop a file here to use it |
| F10 | Name link | Show in Assets |
| F11 | 3D preview for VR, status (issue #21; the field's Choose… and ✕ are the design's "Choose side-by-side image…" and "Clear") | Captured from the starting view. · None yet. Cards in VR show the flat thumbnail. · Custom image. · Captured from this view. |
| F12 | 3D preview for VR, a chosen picture refused | This is not a side-by-side pair. Use one picture with the left eye’s view in its left half and the right eye’s view in its right half. |
| F13 | 3D preview for VR, nothing to measure | No 3D preview: nothing in this view is near enough to measure. The card will be flat. |
| F14 | 3D preview for VR, while it is made and saved (a turning ring beside it) | Making the 3D preview… |
| F15 | 3D preview for VR, from Refresh starting screenshot until the new screenshot is taken and the 3D preview begins (a turning ring beside it) | Taking the starting screenshot… |

## 9. Accessibility

- **Everything a pointer does has a key.** Rows are in one tab stop per list
  (roving tabindex): ↑/↓ moves between rows, Home/End, Enter selects (opens
  the inspector), F2 renames, Delete opens the delete/remove confirmation,
  Alt+↑/↓ moves a scene, Menu key or Shift+F10 opens the row's menu, Ctrl+D
  duplicates a scene. The "…" button is a separate tab stop after the row
  only for the focused row (so Tab does not walk every "…").
- Selection follows focus in both lists (↑/↓ selects and opens the
  inspector), as the existing browser rows do on click.
- Focus order in the panel: tabs → search → chips (Assets) → list → "…" of
  the focused row → Add/New → footer. The inspector follows.
- Lists are `role="listbox"` with `option` rows carrying
  `aria-selected`, the number and the state in the accessible name (S4);
  group headings in Assets are buttons with `aria-expanded`.
- Menus use the existing `role="menu"`/`menuitem` pattern, open with focus
  on the first enabled item, close with Esc and return focus to the row or
  "…" button. Disabled items say why (title and `aria-description`).
- Drag has a live announcement (S18) in a polite `role="status"` region
  that the panel owns; Alt+↑/↓ announces S17. Every confirmation is a
  `role="dialog"` with `aria-modal`, focus on the safe button (Keep), Esc =
  Keep, focus returns to the row (or to the next row after a delete).
- Status sentences go to the status bar's `role="status"` as today.
- The drop line and the selected row do not rely on colour alone (a 2 px
  line; a border). Pills carry text. Contrast as the existing rows.
- Touch: the "…" button is 32 × 32 inside a 44 px row; a long press opens
  the menu; drag needs a 300 ms hold on touch so scrolling still works.

## 10. Publishing

Nothing here changes publishing's rules; assets only change what the tour
references, which is what publishing already follows.

- **Replace** adds a new file and points the tour at it. GitHub publishing
  compares files by path and content, so it sends the new file and the
  changed tour file; Cloudflare publishing likewise sends only files it has
  not sent before (its listing and `desktop/publish-file-reuse.cjs`'s
  local fingerprints), so it sends the new file and the tour file. Nothing
  else is re-sent. (Overwriting the file in place would also send only that
  file, but could not be undone; that is why Replace adds a file.)
- **Remove** and **Delete scene**: the file is no longer referenced, so
  `collectTourFiles` leaves it out; it is not sent again, and the next
  publish removes it from the website (GitHub: the file leaves the website
  folder; Cloudflare: it leaves the listing and its storage is freed under
  the existing rules of `specs/publishing/cloudflare/README.md`).
- **Delete** of a not-used file has no effect on publishing (it was already
  not sent).
- **Rename** changes no file and no address; it does not change the
  publish fingerprint except for the tour file. (`assetNames` is in the
  tour file, so a rename marks the tour as changed; publishing sends only
  `config/tour.json`.)
- The size limits shown (Too large for GitHub; the Cloudflare fact) use the
  same numbers as `estimateWebsite` (`oversizedFiles` > 100 MiB,
  `largeFiles` > 25 MiB) and only for the destination the tour publishes to
  (`readSavedPublishStatus`). They are information; the publish panel stays
  the place that stops a publish.

## 11. The mockup

`mockup.html`, one file, opens offline. The editor frame is 1280 × 800 and
the page scrolls below that. The yellow bar chooses:

- **State** (17, each also a `#hash` in the address, and each rendered in
  `shots/{state}.png`): the scene list (`scenes`), a scene's menu
  (`scene-menu`), renaming in the list (`scene-rename`), a drag frozen half
  way (`scene-drag`; `scene-drag-live` is the same taken during a real
  pointer drag), deleting the start scene (`scene-delete`), an object used
  in 3 places (`assets`), an asset's menu (`asset-menu`), Remove from tour
  (`asset-remove`), a missing file (`missing`), too large for GitHub
  (`large`), the Not used filter (`unused`), Delete all not used
  (`delete-all`), just after Replace (`replaced`), a rename that collides
  (`rename-collide`), choosing an object in a bubble's asset field
  (`choose`), 240 assets (`many`), an empty project (`empty`).
- **Publishes to**: GitHub · Cloudflare · Not published yet.

Everything else is live: drag scenes (pointer or Alt+↑/↓), right-click or
"…" on any row, F2, Delete, the chips and search, Used in → jumps to the
bubble with its asset field, Choose… in the field, Replace (a stand-in for
the Windows file dialog offers two invented files), Remove and Delete with
their confirmations, Undo and Redo in the toolbar and Ctrl+Z / Ctrl+Y.

## 12. Decisions for the owner

1. **Tab name: "Assets"** (your word, and the editor's "Source asset") —
   or "Files". *Recommended: Assets.*
2. **Rename changes the name shown in Studio, not the file on disk.**
   Renaming files would rename the author's own linked files and change
   published addresses. *Recommended: name only.*
3. **Deleting a scene keeps its files** (they move to Assets › Not used ›
   Old scene files). The alternative, asking "also delete its files?" in the
   same dialog, makes a gigabyte loss one click from an undoable action.
   *Recommended: keep.*
4. **Deleting files goes to the Recycle Bin, and never touches linked files
   outside the project folder.** *Recommended: yes.*
5. **Size warnings only for where the tour publishes**: "Too large for
   GitHub" (> 100 MB) only when it publishes to GitHub; no warning for
   Cloudflare's 25 MB (handled automatically). *Recommended: yes.*
6. **No multi-select** in either list. *Recommended: none.* (If wanted
   later: Ctrl/Shift-click and the same menu acting on the selection.)
7. **The scene list is always in tour order**; the Name sort goes.
   *Recommended: yes.*
8. **The Scene inspector keeps one "Scene files" line with Replace scene
   files…** besides the menu item, because that is where an author looks
   for a scene's files. Removing it too would leave the menu as the only
   way. *Recommended: keep the line.*

## 13. Not verified

- The mockup's drag is pointer events in Chrome; the real list must also
  be tried with a touch screen and with Narrator (Windows-only checks in
  `plan.md`).
- `shell.trashItem` on network drives and OneDrive folders (it can fail or
  delete permanently on some network shares): T2 must detect a failure and
  not fall back to a permanent delete; it reports "Studio couldn't move it
  to the Recycle Bin, so it was not deleted."
- Sizes of SOG folders with thousands of files on a slow drive: measured
  only on a local SSD-sized fixture; the list shows "…" for a size until it
  arrives.
- Whether authors put their own files into `media/` by hand expecting
  Studio to list them (section 4.7 says it does not).
