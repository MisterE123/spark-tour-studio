# Publishing redesign: implementation plan

Tasks for the design in `specs/publishing/README.md` (section numbers below refer to it). Each task is sized for one worker and can be posted as it stands. Read the README's sections 5 to 7 and open `specs/publishing/mockup.html` before starting any of them.

## Order and risk

```
A  Contract, wording, stand-in bridge ───────────────┬──────────────▶ G  Publish panel
B  Publishing record v2 and folder lookup   [HIGH] ──┤
C  Fingerprint, site record, status       [MEDIUM] ──┼─▶ D  Methods and one-step publish [HIGH] ─┬─▶ E  Re-link, find, move [HIGH]
                                                     │                                           └─▶ F  Versions, put back, online ahead, hand edits [HIGH]
G + D + E + F ─▶ H  Editor integration [MEDIUM] ─▶ I  Tour history split [LOW] ─▶ J  Remove old surfaces, checks, docs [LOW] ─▶ K  Release gate
```

- A, B and C have no dependencies and can start together.
- G needs only A; it is built against the stand-in bridge and switched to the real one as D, E and F land.
- **HIGH** = changes stored state or main-process file handling. These tasks list tests that must exist and pass before merge. Each of them must leave today's `tests/publishing.test.mjs`, `tests/git.test.mjs` and `tests/git-batches.test.mjs` passing, or change a test only together with a note in the pull request saying which behaviour changed and where the README specifies it.
- Nothing is removed from the UI until J. Until then the new panel can sit behind `?publish=new` (or an equivalent switch that does not ship as a setting), so every intermediate merge leaves a working Studio.

## For every task

- Source lines in this repository are very long. Search by identifier; do not reformat lines you are not changing.
- Checks to run before handing over, in addition to the task's own:
  - `npx tsc --noEmit`
  - `npx vite build`
  - `node --test tests/*.test.mjs`
- Electron checks run on Linux under `xvfb-run -a` with `--enable-unsafe-webgpu --enable-unsafe-swiftshader --use-webgpu-adapter=swiftshader --ignore-gpu-blocklist` (see `specs/publishing/current/capture.mjs` for a launch that works with a stand-in for GitHub and no `gh.exe`), and directly on Windows.
- Every string a person reads comes from the wording tables (README section 6). If a string is missing, add it to the table in the same pull request.
- Never force-push, never delete a folder, never write to a path that came from another computer's record.
- Keep test tours, credentials and build outputs out of Git.

---

## A. Contract, wording and stand-in bridge

**Risk:** low. **Depends on:** nothing.

**Objective.** Fix the interface between the panel and the main process, and put every string in one place, so the UI and main-process tasks can proceed independently.

**Files in scope.**
- New `src/publish-model.ts`: types.
- New `src/publish-wording.ts`: every string in README section 6, keyed by the IDs there (`F1`, `S5`, problem codes), with a `fill(text, values)` helper for `{…}` values and helpers for dates ("today at 14:10", "2 Dec 2026, 14:10") and sizes.
- New `src/publish-bridge-standin.ts`: an in-memory implementation of the bridge that can be put into any state of README 5.5, used by task G's check and by nothing in production.
- New `tests/publish-wording.test.mjs`.

**The contract** (names may be adjusted; the shape may not, without updating the README):

| Call | Returns |
| --- | --- |
| `getPublishStatus(project, hosting, {online})` | `PublishStatus`: `state` (one of `never`, `in-sync`, `changes`, `earlier-online`, `problem`, `folder-missing`, `not-set-up-here`, `updated-elsewhere`, `sign-in-needed`), `method`, `address`, `folder`, `last`, `live` (`live` / `pending` / `older` / `unknown` / `unreachable`), `online`, `account`, `problem`, `size`, `methods` (name, description, limits, whether it fits), `copyOf`. `online:false` must not touch the network |
| `checkPublishSetup(method, values)` | `free` / `holds-this-tour` / `holds-another-tour` (title, date) / `holds-something-else` / `not-allowed`, plus the resulting address |
| `publishNow(project, hosting, {method, setup, confirm})` | Final `PublishStatus`. `confirm` lists the confirmations already given: `replace-online`, `keep-hand-edits`, `different-tour`. Without a needed one the call returns a `problem` that names it and changes nothing |
| `stopPublish()` | — |
| `onPublishProgress(fn)` | Events `{step, index, of, sentBytes, totalBytes}` with step IDs, never free text |
| `listPublishedVersions()` | `{id, publishedAt, source, online}` |
| `putBackOnline(id)` | Final `PublishStatus` |
| `findPublishFolder()` | Opens the folder picker and validates; `{ok, folder, title, versions}` or `{ok:false, reason}`. Records nothing |
| `usePublishFolder(folder)` | Records it; `PublishStatus` |
| `attachPublished({address, folder, confirm})` | `{found:{title, publishedAt, versions, sameTour, bytes}}` when called without `confirm:'connect'`; otherwise downloads and returns `PublishStatus` |
| `planMovePublishFolder()` / `movePublishFolder(target)` | `{from, to, neededBytes, freeBytes, ok, reason}` / `{from, to}` |
| `openPublishFolder(which)` | — |
| `setSceneFilesHost(values)` / `checkSceneFilesHost(values)` | Found and missing scene files, bytes saved |
| `forgetPublishing()` / `switchPublishPlace(index)` | `PublishStatus` |
| `exportOfflineCopy(project, hosting)` | Folder path or `null` |

A `problem` is `{code, values, technical}` with `code` from README 6.5. `technical` is the raw message with credentials redacted and without Electron's `Error invoking remote method …:` prefix.

**Acceptance criteria.**
- Every ID in README section 6 has an entry; every entry is used by an ID in the README (a test compares the two).
- No string in `publish-wording.ts` outside the `Technical details` group contains: repository, branch, remote, push, commit, fetch, merge, clone, untracked, asset, splat, URL (a test checks this).
- The stand-in can be set to each state in README 5.5 and each problem code in 6.5.
- No production file imports the stand-in.

**Checks.** `node --test tests/publish-wording.test.mjs`; the common checks.

---

## B. Publishing record version 2 and folder lookup

**Risk: HIGH** (stored state). **Depends on:** nothing.

**Objective.** Store what the tour is published to with the project and where this computer keeps the website folder with the computer (README section 7), read today's files without loss, and find the website folder by its publishing ID (README 5.6, "How Studio finds the folder").

**Files in scope.**
- New `desktop/publish-record.cjs`: `readRecord(projectRoot)` (accepts version 1, version 2, missing, malformed), `writeRecord(projectRoot, record)` (atomic; writes version 2 plus the version 1 fields listed in README 7.3), `migrate(v1)`, `readFolders(userData)` / `rememberFolder(userData, siteId, folder)` (atomic), `findFolder({projectRoot, record, userData, git})` implementing the lookup order, `isCopy({projectRoot, record})`.
- `desktop/site-publish.cjs`: `preferences()` and `savePreferences` delegate to the new module. `destinationState` is reused for folder validation, not changed.
- `desktop/main.cjs`: `site:preferences`, `site:folder-state`, `site:open-folder`, `site:prepare`, `site:status` read through the new module. The `publicationFolders` allow-list stays: a folder may be used only if it came from the picker this session, from this computer's record, or from lookup rule 2.
- `desktop/git.cjs` (`ignoreBlock`), `desktop/git-network.cjs` (`privatePath`), `desktop/server.cjs` (`privateStateFile`): confirm nothing needs adding; the file name does not change.
- New `tests/publish-record.test.mjs`.

**Out of scope.** Any UI. Writing `siteId` into the website folder (task C). Save As behaviour in `project:save` stays as it is; `isCopy` only detects.

**Acceptance criteria.**
- A version 1 file from each of today's three modes migrates as the table in README 7.3 says, including `portable:true` → `target.includeHosted`, and any `branch` value is kept.
- A version 2 file written by the new code is read by today's `preferences()` (run the function from commit `284a45b` in the test) with the same mode, destination, repository, branch and last result.
- A malformed, empty or hostile file (wrong types, `javascript:` address, credentials in `last.error`, a relative or NUL-containing path) yields "never published" and never throws; today's test for this still passes.
- Lookup: rule 1 wins when its folder exists and carries the ID; a folder that exists but carries another tour's ID is not used; rule 2 adopts and remembers; a version 1 folder without an ID is adopted only when the path is exactly the recorded one and, if a repository is recorded, the folder's GitHub remote matches it; nothing is ever created by a lookup.
- A path recorded in the project by another computer is read with `fs` only (exists, is a directory, carries the ID); no directory is created at it and nothing is written under it.
- Two profiles (two `userData` folders) using one project folder each keep their own website folder; neither write disturbs the other.
- `isCopy` is true only when `publishedFrom` differs from the current project folder **and** still exists with the same `siteId` in its record.
- The record file is still excluded from: project history (`git status --ignored`), HTTP serving, export, and upload audit.

**Tests that must exist before merge** (`tests/publish-record.test.mjs`): the migration matrix (3 modes × with/without `last` × `portable`); downgrade read; malformed inputs; each lookup rule and its refusal case; two-profile case; `isCopy` true and false; atomic write leaves the old file intact when the write is interrupted (kill between temp write and rename); privacy (four places).

**Checks.** `node --test tests/publish-record.test.mjs tests/publishing.test.mjs tests/git.test.mjs`; `node specs/publishing/current/behaviour-probe.mjs` gives the same eight results as before; the common checks.

---

## C. Fingerprint, site record and status

**Risk: MEDIUM** (adds fields to a file inside published sites; otherwise read-only). **Depends on:** nothing; meets B at `getPublishStatus`.

**Objective.** Let Studio say whether the project, the last publish and the live tour agree (README 5.7), and make a website folder identify itself.

**Files in scope.**
- `desktop/tour-files.cjs`: `fingerprint({projectRoot, project, hosting, sources})` = hash of the tour and hosting data and the sorted list of used local files by path and size; `changedSince(time)` = any used file modified after `time`. Built on `collectTourFiles`.
- `desktop/site-publish.cjs`: `config/site-publication.json` gains `siteId`, `revision` (random per publish), `publishedAt`, `title`, `source.fingerprint`. `format` and `version` do not change. `siteManifest` keeps accepting files without the new fields.
- New `desktop/publish-status.cjs`: `status({…})` returning the `PublishStatus` of task A from the record (B), the folder lookup (B), the fingerprint, and, only when asked, the live check (fetch `<address>config/site-publication.json`, 10 s limit, HTTPS only, no credentials sent, size-capped, parsed defensively) and the method's `status`.
- `desktop/main.cjs`: `publish:status` handler; `desktop/preload.cjs`: bridge method.
- New `tests/publish-status.test.mjs`; additions to `tests/publishing.test.mjs`.

**Acceptance criteria.**
- The fingerprint is the same on two computers for the same tour and files (no paths outside the project, no times in it).
- Editing the tour, adding, removing or resizing a used file changes it. Touching a file without changing it makes `changedSince` true and the fingerprint equal; the state is then `changes`.
- With no network, `status` returns the last known state with `live:'unreachable'` within the time limit and without throwing.
- The live check accepts only a response that parses as a site record of the right format; an HTML fallback page, a redirect to another host, or an oversized body gives `unknown`.
- A site published by the new code is accepted by today's `destinationState` and `siteManifest` (run them from `284a45b`).
- The added fields contain no folder path, computer name or account name (a test greps a published site).

**Tests that must exist before merge.** Fingerprint stability and sensitivity; each `state` value from fixtures (never, in sync, changes, earlier online, folder missing, not set up here, updated elsewhere, sign-in needed); live check against a local HTTP server returning: the right record, an older one, HTML, 404, a slow response, a redirect; old-reader compatibility; no private data in the site record.

**Checks.** `node --test tests/publish-status.test.mjs tests/publishing.test.mjs`; the common checks.

---

## D. Methods and one-step publish

**Risk: HIGH** (main-process file handling; uploads). **Depends on:** B, C.

**Objective.** One call that checks, builds, uploads and verifies (README 5.3, 5.4), behind the method contract of README 5.8, reporting problems by code and progress by step, and stoppable.

**Files in scope.**
- New `desktop/publish-methods/index.cjs` (registry), `github-pages.cjs`, `folder.cjs`: today's logic from `desktop/site-publish.cjs` (`prepare`, `publish`), `desktop/github.cjs` and `desktop/git-batches.cjs` arranged behind `describe`, `checkSetup`, `status`, `preflight`, `upload`, `verify`. `versions`, `rollback` and `attach` are declared here and implemented in E and F.
- New `desktop/publish-run.cjs`: the orchestrator. Takes the tour snapshot at the moment of the call; chooses the folder (README 5.3) on first publish; runs preflight → `exportTour` into staging → commit → update the folder → upload → verify; writes the record (B) and the site record (C); maps every thrown error to a problem code (README 6.5) with the redacted raw text as `technical`.
- `desktop/git.cjs` (`runGit`), `desktop/github.cjs` (`runGh`): accept an abort signal for Stop (`runGh` already takes one).
- `desktop/main.cjs`, `desktop/preload.cjs`: `publish:now`, `publish:stop`, `publish:check-setup`, progress events.
- `desktop/site-publish.cjs`: `prepare`/`publish` stay exported and working until task J.
- Tests: new `tests/publish-run.test.mjs`; existing publishing tests keep passing.

**Behaviour to implement.**
- Automatic values: folder place and naming with ` (2)` fallbacks and the Documents fallback; branch (`gh-pages` / `main`, or the recorded one); repository creation on first publish when the name is free (public for GitHub Pages, private for a folder's GitHub copy); delivery always "include local files, keep hosted addresses" unless `target.includeHosted`.
- `omitSplats` is no longer a parameter of publishing (README 2.6 explains why behaviour is unchanged). `exportTour` keeps the parameter for now.
- Preflight returns **all** problems it can find at once (missing files, size limits with the largest files, permission, Git missing or too old), before anything is built.
- Verify: poll the live check (C) and the Pages build until live, failed, or 3 minutes; then return `not-live-yet` and keep the record so the panel can check again.
- Stop: at any step before the final upload completes, leaves the website folder at its previous version or at the new one with the upload resumable, never in between; removes staging; the online tour is unchanged. After the final upload completes, Stop is not offered.
- A publish that produces the same site as the last one makes no version and reports "nothing had changed".

**Acceptance criteria.**
- From a never-published project and an empty parent folder: one `publishNow` call with `{method:'github-pages', setup:{name}}` ends `in-sync`, with the folder next to the project, the record and computer record written, and the stand-in remote holding one version.
- A second call after an edit ends `in-sync` with two versions; with no edit, one version and "nothing had changed".
- Each row of today's error table (README 2.5) produces the problem code the README assigns it; no problem carries Electron's prefix; credentials are redacted in `technical`.
- Stop at each of the five steps meets the rule above (tested by aborting at injected points).
- An upload interrupted mid-batch resumes on the next call and uploads only what is missing (today's test for this still passes through the new path).
- Unrelated files in the website folder are still never overwritten; the launcher is still copied locally and never uploaded.

**Tests that must exist before merge.** First publish, update, no-change publish; preflight returning several problems together; each problem code from a provoked cause; Stop at each step with folder, staging and remote asserted; resume after interruption; folder naming when the default name is taken by an unrelated folder and by this tour's own folder; Documents fallback when the parent is read-only; `includeHosted` honoured for a migrated record; the previous Studio's `prepare`/`publish` can still publish into a folder the new code created.

**Checks.** `node --test tests/publish-run.test.mjs tests/publishing.test.mjs tests/git-batches.test.mjs`; `node specs/publishing/current/behaviour-probe.mjs`; the common checks.

---

## E. Re-link, find and move the website folder

**Risk: HIGH** (creates, copies and renames folders; downloads). **Depends on:** B, C, D.

**Objective.** Make "the folder moved", "the folder is gone", "new computer" and "put it on another drive" checked, safe operations (README 5.6).

**Files in scope.**
- New `desktop/publish-folder.cjs`: `checkFolder(folder, {record, projectRoot})` (the five checks and their refusal reasons), `planMove`, `move` (rename on the same drive; otherwise `MOVE_INCOMPLETE.txt`, copy, verify, switch), `attach` (the seven steps).
- `desktop/publish-methods/github-pages.cjs`, `folder.cjs`: `attach(address)`.
- `desktop/main.cjs`, `desktop/preload.cjs`: `publish:find-folder`, `publish:use-folder`, `publish:attach`, `publish:plan-move`, `publish:move`.
- New `tests/publish-folder.test.mjs`.

**Acceptance criteria.**
- Each refusal in README 6.6 (M11) is produced by its cause and nothing is written.
- Find: a folder moved by the user is accepted, recorded for this computer, and the next publish continues its history.
- Attach from a project record and an empty default place: downloads, records, and the next publish adds one version on top of the online history (the README's probe result 4 as a test). Attach when the default place already holds this tour: adopts it with no download.
- Attach to an address holding a different tour returns `sameTour:false` and does nothing until called with the confirmation.
- Attach to an address holding something that is not a tour from Studio is refused.
- Move across drives: the new folder has the same newest version ID, the same number of versions, identical working files by path and size, and no changed files; the computer record points to it; the old folder is byte-for-byte untouched.
- Move interrupted at any point (injected failure during copy, during verify, before the switch): the record still points to the old folder, which is untouched; a half-written new folder is removed only if it still contains `MOVE_INCOMPLETE.txt` and was created by this run.
- Move refuses: a non-empty target, a target inside the project (or containing it), a target inside a folder Git tracks, not enough free space.
- No operation in this task deletes or modifies the source folder, and none writes to GitHub.

**Tests that must exist before merge.** Every refusal; find after a rename; attach into empty, into "already this tour", into non-empty, to a different tour, to a non-tour; move on one drive and across two temp roots treated as different drives (inject the "same drive" decision); each interruption point; free-space refusal (inject the free-space reading); "never writes to GitHub" asserted by a remote whose refs are compared before and after.

**Checks.** `node --test tests/publish-folder.test.mjs tests/publishing.test.mjs`; the common checks.

---

## F. Earlier versions, put back online, online ahead, hand edits

**Risk: HIGH** (writes website history; uploads). **Depends on:** D.

**Objective.** Undo a bad publish, and replace today's two Git-client dead ends with choices inside Studio (README 5.4 "Undo", 5.5 rows "Remote has changes" and "Website folder changed by hand", 5.6 last table).

**Files in scope.**
- `desktop/publish-methods/*.cjs`: `versions(record)` (date, source project version from the site record, which one is online) and `rollback(record, id)` (a new version with the old content on top of the newest; uploaded and verified like a publish).
- `desktop/publish-run.cjs`:
  - Online ahead: when the online newest version is not known in the folder, return the status `updated-elsewhere` (README 6.6, M32 to M38) and change nothing, unless `confirm` includes `replace-online`; then fetch it, build the new version on top of it, and keep any local version that was never uploaded as a second parent.
  - Hand edits: when tracked website files are modified, return `folder-changed` with the file list unless `confirm` includes `keep-hand-edits`; then save them as a version named "Changes made outside Studio" and publish on top.
  - A file Studio did not put there, in the way of a tour file, is still refused (`file-in-the-way`).
- `desktop/main.cjs`, `desktop/preload.cjs`: `publish:versions`, `publish:put-back`.
- New `tests/publish-versions.test.mjs`.

**Acceptance criteria.**
- After three publishes, `putBackOnline(first)` yields four versions; the newest has the first one's content; the folder matches it; the project files are untouched; status is `earlier-online`.
- Nothing is ever removed from the online history; every upload is a fast-forward (assert with a remote that rejects non-fast-forward updates).
- Online ahead without confirmation changes nothing locally or online. With it, the online history afterwards contains the other computer's version and the new one, in that order.
- Online ahead when this folder also has a version that never uploaded: both earlier versions are reachable from the new one.
- Hand edits without confirmation change nothing. With it, the edits are recoverable from the list and the live content is the new publish.
- `file-in-the-way` is still refused with the file named.

**Tests that must exist before merge.** Put back (content, count, project untouched, status); put back twice; online ahead refused, confirmed, and with an un-uploaded local version; hand edits refused, confirmed, and restored from the list; file in the way; non-fast-forward-rejecting remote across all of the above.

**Checks.** `node --test tests/publish-versions.test.mjs tests/publishing.test.mjs`; the common checks.

---

## G. Publish panel

**Risk: MEDIUM** (UI only; stores nothing itself). **Depends on:** A. Uses D, E, F through the bridge as they land.

**Objective.** The panel of the mockup: status first, one main button, Earlier versions, Details.

**Files in scope.**
- New `src/publish-panel.tsx`, `src/publish-panel.css`. Reuse `Button`, `Field` (`src/ui.tsx`), `Icon`, `IconButton` (`src/icons.tsx`), existing icon names only, and the surface recipes named in the mockup's CSS comments. Width `min(600px, 95vw)`.
- New `scripts/publish-panel-check.mjs`: mounts the panel with the stand-in bridge in Electron (or Chromium), walks every state of README 5.5 and every problem code, and screenshots each to `test-output/`.

**Acceptance criteria.**
- For every state in README 5.5 the panel shows the headline, sentence and buttons the wording tables give, with exactly one main (`.primary`) button, or none where the table gives none.
- All text comes from `src/publish-wording.ts`.
- First time: with the stand-in, Sign in → code → signed in → name check → Publish → progress → "Online and up to date", with no other control needed. The name check runs as the name is typed (debounced) and shows free / holds a tour / holds something else.
- Messages appear beside what caused them, never in a strip at the dialog's edge.
- The panel re-reads status when it opens and when the Studio window regains focus; there is no Refresh button.
- Confirmations (put back, publish over a newer version, keep hand edits, stop publishing, different tour) appear inside the panel and name what will happen and what is kept.
- Keyboard: every control is reachable by Tab in reading order; Escape closes when nothing is running; the headline is announced when the state changes (`role="status"` or equivalent); focus moves to the headline after a state change.
- At a 1050 × 700 window the panel scrolls inside itself and the last line can be reached.
- Pictures from the check match `specs/publishing/redesign/*.jpg` in layout (compared by eye in the pull request; attach both).

**Checks.** `xvfb-run -a node scripts/publish-panel-check.mjs`; `node specs/publishing/render-mockup.mjs` still passes (the mockup is the reference and is not edited by this task unless the design changes, in which case update the README too); the common checks.

---

## H. Editor integration

**Risk: MEDIUM** (touches `src/editor.tsx` and `desktop/main.cjs`, which the `claude/settings-cut` branch also edits; start after that branch has merged or rebase onto it). **Depends on:** D, E, F, G.

**Objective.** One way in, and the two neighbouring surfaces folded into it (README 5.2).

**Files in scope.**
- `src/editor.tsx`: top-bar main button **Publish** with the dot/tick (status read without network on open and after Save); Tools → **Publish tour** opens the panel; File → **Export offline copy…**; the scene-files screen (README 6.7 D18–D26) reading and writing `hosting.assetBaseUrl`, `hosting.collisionBaseUrl`, `hosting.sceneUrls` through the existing `setHosting`/undo path; "Project folder" line moves to the Tour tab.
- `desktop/main.cjs`, `desktop/preload.cjs`: `tour:export-offline` (folder picker, `exportTour` with `portable:true`, progress, result path); `publish:check-scene-files` (HEAD or ranged GET per scene file at the given address, with a time limit).
- `src/publish-panel.tsx`: when status carries `copyOf` (task B's `isCopy`), ask the README's F30 question before the copy's first publish. `project:save` itself does not change; the record already holds `publishedFrom` from the last publish.
- New `scripts/publish-editor-check.mjs` (runs on Linux and Windows; follow `specs/publishing/current/capture.mjs` for the GitHub stand-in).

**Acceptance criteria.**
- The top-bar button opens the panel in the right state for: a never-published project, an in-sync one, one with changes, one whose folder was moved away.
- Export offline copy… from the File menu: picker → progress in the status line → "Offline copy saved to … · Open folder". The result is identical to today's Portable export of the same tour (compare file lists and `config/hosting.json`).
- The scene-files screen writes the same `config/hosting.json` the Delivery tab would for the same input; a project that had values set shows them; "Put them back with the tour" restores `./` and removes overrides; changes are undoable with Ctrl+Z like other hosting edits.
- With an address set and all files found there, the next publish does not upload those files and the published site loads them from that address (the existing `scripts/remote-rad-export-check.mjs` scenario through the new path).
- A Save As copy asks F30 on its first publish; a moved project does not.

**Checks.** `xvfb-run -a node scripts/publish-editor-check.mjs`; `node scripts/remote-rad-export-check.mjs`; the common checks.

---

## I. Tour history as its own dialog

**Risk: LOW.** **Depends on:** H.

**Objective.** Separate project history from publishing (README 5.10).

**Files in scope.** `src/git-panel.tsx` (drop the tabs and the publishing branch; one title; **Online backup of the project** card using `pushGitVersions`, the existing sign-in flow and, when the project has no GitHub remote yet, repository creation with `target:'project'`; Details row for the name on versions and turning history off), `src/editor.tsx` (menu label **Tour history**), `scripts/git-editor-check.mjs`.

**Acceptance criteria.**
- Tools → Tour history opens a dialog with no publishing controls and no "Hosting size".
- Save version, Compare and Restore behave as before (`tests/git.test.mjs` unchanged and passing).
- Back up now pushes the project's saved versions to its GitHub remote; with several remotes the existing ones are offered; with none, one is created after sign-in.
- Whether the Git remote form is removed or kept under a Technical details row follows the owner's answer to decision D5 (README section 9); the default in this plan is removed.

**Checks.** `xvfb-run -a node scripts/git-editor-check.mjs` (updated to the new labels); the common checks.

---

## J. Remove the old surfaces, update checks and documents

**Risk: LOW**, but it is the point of no return for the old UI. **Depends on:** H, I, and the owner's answers to decisions D2, D3, D4.

**Objective.** Leave one way to publish in the code and in the documents.

**Files in scope.**
- Remove: `src/git-online.tsx`, `src/git-online.css` rules no longer used, the Export dialog and the Delivery tab in `src/editor.tsx`, Tools → Hosting & delivery, `site:prepare` / `site:publish` / `site:discard` / `site:folder` / `site:folder-state` / `site:status` and their bridge methods, the `?publish=new` switch.
- `desktop/site-publish.cjs`: keep only what the methods import.
- `scripts/github-editor-check.mjs`: replaced by `scripts/publish-editor-check.mjs`; delete it.
- `src/editor-help.tsx` (**Publishing help**), `README.md` (sections "Optional tour Git history", "Export and hosting"), `HOSTING.md` (first paragraph and "Splat and collision delivery"), `MANUAL_TESTS.md`, `RELEASE_NOTES.md`.
- `tests/publishing.test.mjs`: tests of removed entry points move to the new modules' tests; no scenario is dropped (list the mapping in the pull request).

**Acceptance criteria.**
- `grep` finds none of these on-screen strings in `src/`: "untracked folder", "local Git folder", "Website branch", "Prepare website", "Check publication", "asset delivery", "Leave local splats out", "Publish & sync".
- No bridge method is unused; no IPC handler is unreachable.
- Every scenario named in today's `tests/publishing.test.mjs` test titles is still covered by a passing test.
- The documents describe only the new flow and use the wording tables' terms.

**Checks.** All tests; all three Electron checks from G, H and I; `npm run build`.

---

## K. Release gate

**Risk:** none to the code; this is the "test properly before handing over" step. **Depends on:** J.

**Objective.** Confirm on real services what the automated tests can only imitate (README 8.2).

Run on Windows with the packaged build, a real GitHub account, and a second computer (or a second Windows user with a separate Studio profile). Record each result in `TEST_RESULTS.md`.

1. **First publish.** New project, two scenes. Publish to GitHub Pages. Time from pressing Publish to "Online and up to date". Open the link in a desktop browser and in Quest Browser.
2. **Update.** Change a bubble; the top-bar dot appears after Save; Publish changes; the live tour shows the change; the panel says up to date.
3. **Put back.** Put the first version back online; confirm visitors see it; Publish my project; confirm visitors see the newest.
4. **Folder moved.** Close Studio, move the website folder to another drive, reopen: "can't find" → I moved it. Find it… → publish works and the online history is intact (check on GitHub).
5. **Folder deleted.** Delete the website folder: Download it again → publish works; Earlier versions lists all versions.
6. **Move.** Details → Move… to another drive; verify the old folder is untouched and the new one publishes.
7. **New computer.** Copy the project folder to the second computer: "not set up on this computer" → Set up this computer → publish. Back on the first computer: "updated from somewhere else" → Publish my version… → both versions in the list on both computers.
8. **Backup restore.** Restore the project from its GitHub backup into a new folder: Connect with the tour's link → publish.
9. **Save As.** Save As to a new folder with the original still present: first publish asks where; choose somewhere new; the original tour online is unchanged.
10. **Interrupted upload.** A tour over 300 MB; disable the network during upload: "did not finish" → enable → Continue upload completes without starting again (watch the sent figure).
11. **Stop.** Press Stop during Building and during Uploading; the live tour is unchanged each time; the next publish succeeds.
12. **Too large.** A tour over 1 GB: GitHub Pages is refused before upload with the largest files listed; My own web host works; hosting the scene files elsewhere brings it under the limit and the published tour loads them.
13. **Old project.** Open a project published with the current release (GitHub Pages; local Git folder; local Git folder with GitHub upload; one with a branch other than the default): each opens in the right state with no question and publishes onto its existing history. Then open the same project in the previous release and publish again.
14. **No Git.** On a machine without Git: the panel says what is needed; after installing, returning to Studio is enough.
15. **Signed out.** Sign out in Details; the panel keeps the last known state and offers sign-in.
16. **Export offline copy.** Export, copy to a machine without Studio, run `Launch Tour.exe`, share on the network, open on a Quest.

Pass = every step behaves as the README's state table says, with the wording in its tables, and no step needs a Git client or a file manager other than where the step itself says so.
