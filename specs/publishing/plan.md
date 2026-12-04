# Publishing redesign: implementation plan

Tasks for the design in `specs/publishing/README.md` (section numbers below refer to it). Each task is sized for one worker and can be posted as it stands. Read the README's sections 5 to 7 and open `specs/publishing/mockup.html` before starting any of them.

The design has three destinations: **A folder on this computer** ("Local"), **GitHub** (public or private; the web page, GitHub Pages, as an optional switch), and **Cloudflare**. This plan builds the first two. **Cloudflare is a separate, later set of tasks under issue #2**, outlined at the end; nothing here waits for it, and the contract in task A is what lets it be added without changing the panel.

## Order and risk

```
A  Contract, wording, stand-in bridge ─────────────┬────────────────▶ G  Publish panel
B  Publishing record v2 and folder lookup [HIGH] ──┤
C  Fingerprint, version file, status    [MEDIUM] ──┼─▶ D  GitHub destination and one-step publish [HIGH] ─┬─▶ P  The web page switch [HIGH]
                                                   │                                                      ├─▶ E  Re-link, find, move [HIGH]
                                                   │                                                      └─▶ F  Versions, put back, GitHub ahead, hand edits [HIGH]
                                                   └─▶ L  A folder on this computer [HIGH]
G + D + P + L + E + F ─▶ H  Editor integration [MEDIUM] ─▶ I  Tour history split [LOW] ─▶ J  Remove old surfaces, checks, docs [LOW] ─▶ K  Release gate

Later, under issue #2:  CF1 ─▶ CF2 ─▶ CF3 ─▶ CF4   (Cloudflare; needs A, B, C, D's shared parts, F)
```

- A, B and C have no dependencies and can start together.
- G needs only A; it is built against the stand-in bridge and switched to the real one as D, P, L, E and F land.
- **The owner's own path** (GitHub, private, web page off; README 2.8) runs through A, B, C, D and G. If the work has to be staged, those five come first. A project published on that path today must open in the new panel with nothing to redo (task B's migration; task K step 13).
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
- Studio's part ends at the folder or at GitHub. No task adds instructions for, a stored address of, or a request to the author's own server or site.
- Keep test tours, credentials and build outputs out of Git.

## Publishing speed: write only what changed (owner's note, 3 December)

Today a publish to a folder copies every file. This plan must end that, and
any other processing of files that did not change. It is part of the
acceptance of the tasks that write files, not a task at the end.

- **Audit first (start of task D).** Time one publish of a real tour as it is
  today, stage by stage: validate, build the viewer, copy scene data, Git add
  and commit, push. List every step that reads or writes a file that did not
  change. Put the numbers in the pull request and repeat the measurement at
  the end.
- **Tasks L and D.** Before any copy, compare each file with what is already
  in the destination: size and modification time first, a content hash only
  where those differ or cannot be trusted. Skip what matches. Scene data
  (SOGS folders, `.sog` archives, collision pairs) is never rewritten while
  its source is unchanged. The same rule holds in a Git-tracked folder, so Git
  sees only the changed files.
- **Task C.** The fingerprint does not read every scene file each time: a
  file's size, time and stored hash are reused while they still match.
- **Target.** A publish after changing one bubble's text touches the
  configuration and nothing else, and takes seconds.
- **Task K** gains two steps: publishing again with no change makes no new
  version and copies nothing; publishing after a one-line change copies only
  that.

---

## A. Contract, wording and stand-in bridge

**Risk:** low. **Depends on:** nothing.

**Objective.** Fix the interface between the panel and the main process, and put every string in one place, so the UI and main-process tasks can proceed independently, and so a third destination can be added later as a module.

**Files in scope.**
- New `src/publish-model.ts`: types.
- New `src/publish-wording.ts`: every string in README section 6, keyed by the IDs there (`C3`, `G23`, `L11`, problem codes), with a `fill(text, values)` helper for `{…}` values and helpers for dates ("today at 14:10", "2 Dec 2026, 14:10") and sizes.
- New `src/publish-bridge-standin.ts`: an in-memory implementation of the bridge that can be put into any state of README 5.6, used by task G's check and by nothing in production.
- New `tests/publish-wording.test.mjs`.

**The contract** (names may be adjusted; the shape may not, without updating the README):

| Call | Returns |
| --- | --- |
| `getPublishStatus(project, hosting, {online})` | `PublishStatus`: `current` (`local`, `github`, `cloudflare` or none), `destinations` (for each of the three: name, sentence, `available`, what it needs, limits, and, if used, a short standing for its tile), and for the current one: `state` (one of `never`, `in-sync`, `changes`, `earlier-published`, `problem`, `folder-missing`, `not-set-up-here`, `updated-elsewhere`, `sign-in-needed`), `links` (the rows to show: kind `folder`, `repository` or `web`, the address, the button), `folder`, `tracked` (what Git detection found, for a local folder), `private`, `webPage` (`off`, `on`, `behind`, `refused`, `failed`, with its address), `last`, `account`, `problem`, `size`, `copyOf`. `online:false` must not touch the network |
| `checkPublishSetup(destination, values)` | For GitHub: the name is `free` / `holds-this-tour` (title, date, private or public) / `holds-something-else` / `not-allowed`; whether the web page switch is available, or the reason it is not. For a local folder: `empty` / `this-tour` / `other-files` / `inside-project` / `not-writable`, and what Git found (`plain`, `tracked`, `inside-larger-repository`, `tracked-no-git`) |
| `publishNow(project, hosting, {destination, setup, confirm})` | Final `PublishStatus`. `setup` for GitHub: `{name, private, webPage}`; for a local folder: `{folder, includeHosted}`. `confirm` lists the confirmations already given: `replace-newer`, `keep-hand-edits`, `different-tour`, `make-public`. Without a needed one the call returns a `problem` that names it and changes nothing |
| `stopPublish()` | — |
| `onPublishProgress(fn)` | Events `{step, index, of, sentBytes, totalBytes}` with step IDs, never free text |
| `listPublishedVersions()` | `{id, publishedAt, source, newest}`, or `{kept:false}` where versions are not kept |
| `putBack(id)` | Final `PublishStatus` |
| `setWebPage(on, {confirm})` | Turns GitHub's web page on or off; final `PublishStatus` |
| `findPublishFolder()` | Opens the folder picker and validates; `{ok, folder, title, versions}` or `{ok:false, reason}`. Records nothing |
| `usePublishFolder(folder)` | Records it; `PublishStatus` |
| `attachPublished({address, folder, confirm})` | `{found:{title, publishedAt, versions, sameTour, private, webPage, bytes}}` when called without `confirm:'connect'`; otherwise downloads and returns `PublishStatus` |
| `planMovePublishFolder()` / `movePublishFolder(target)` | `{from, to, neededBytes, freeBytes, ok, reason}` / `{from, to}` |
| `openPublishFolder(which)` | — |
| `setSceneFilesHost(values)` / `checkSceneFilesHost(values)` | Found and missing scene files, bytes saved |
| `showDestination(id)` | Makes another destination the one shown; forgets nothing |
| `forgetPublishing(destination)` | `PublishStatus` |

A `problem` is `{code, values, technical}` with `code` from README 6.5. `technical` is the raw message with credentials redacted and without Electron's `Error invoking remote method …:` prefix.

**Acceptance criteria.**
- Every ID in README section 6 has an entry; every entry is used by an ID in the README (a test compares the two).
- No string outside the `Technical details` group contains: branch, remote, push, commit, fetch, merge, clone, untracked, asset, splat, URL; "repository" appears only in the address strings and "Git" only in the strings README 6 allows (a test checks this). No string contains `git clone`, `git pull`, `crontab`, `webhook`, `deploy key` or `ssh`.
- The stand-in can be set to each state in README 5.6 for each destination, each row of the web page table in 5.9, each Git-detection result in 5.8, and each problem code in 6.5. It can also present a third destination as available, to prove the panel needs no change for it.
- No production file imports the stand-in.

**Checks.** `node --test tests/publish-wording.test.mjs`; the common checks.

---

## B. Publishing record version 2 and folder lookup

**Risk: HIGH** (stored state). **Depends on:** nothing.

**Objective.** Store what the tour is published to with the project, one entry per destination, and where this computer keeps the folders with the computer (README section 7); read today's files without loss; find GitHub's website folder by its publishing ID (README 5.11, "How Studio finds the folder").

**Files in scope.**
- New `desktop/publish-record.cjs`: `readRecord(projectRoot)` (accepts version 1, version 2, missing, malformed), `writeRecord(projectRoot, record)` (atomic; writes version 2 plus the version 1 fields listed in README 7.3 for the destination shown), `migrate(v1)`, `readFolders(userData)` / `rememberFolder(userData, siteId, folder)` (atomic), `findFolder({projectRoot, place, userData, git})` implementing the lookup order, `isCopy({projectRoot, record})`.
- `desktop/site-publish.cjs`: `preferences()` and `savePreferences` delegate to the new module. `destinationState` is reused for folder validation, not changed.
- `desktop/main.cjs`: `site:preferences`, `site:folder-state`, `site:open-folder`, `site:prepare`, `site:status` read through the new module. The `publicationFolders` allow-list stays: a folder may be used only if it came from the picker this session, from this computer's record, or from lookup rule 2.
- `desktop/git.cjs` (`ignoreBlock`), `desktop/git-network.cjs` (`privatePath`), `desktop/server.cjs` (`privateStateFile`): confirm nothing needs adding; the file name does not change.
- New `tests/publish-record.test.mjs`.

**Out of scope.** Any UI. Writing `siteId` into a folder (task C). Save As behaviour in `project:save` stays as it is; `isCopy` only detects.

**Acceptance criteria.**
- Migration, exactly as the two tables in README 7.3: `mode:"github"` → `places.github` with `webPage` on; `mode:"local"` + `pushToGithub` → `places.github` with `webPage` off; `mode:"local"` → `places.local` with that folder; `mode:"folder"` or nothing → no places. `repository`, any `branch` value, and `portable` (as `includeHosted`) are kept.
- A version 2 file written by the new code is read by today's `preferences()` (run the function from commit `284a45b` in the test) with the same mode, destination, repository, branch and last result, for each of the three migrated shapes; and as "local Git folder + push" for a new GitHub tour with the web page on and branch `main` (README 7.3's stated limit).
- Each destination's entry is independent: writing `places.local` leaves `places.github` byte-for-byte the same, and the other way round.
- A malformed, empty or hostile file (wrong types, `javascript:` address, credentials in `last.error`, a relative or NUL-containing path) yields "never published" and never throws; today's test for this still passes.
- Lookup: rule 1 wins when its folder exists and carries the ID; a folder that exists but carries another tour's ID is not used; rule 2 adopts and remembers; a version 1 folder without an ID is adopted only when the path is exactly the recorded one and, if a repository is recorded, the folder's GitHub remote matches it; nothing is ever created by a lookup.
- A path recorded in the project by another computer is read with `fs` only (exists, is a directory, carries the ID); no directory is created at it and nothing is written under it.
- Two profiles (two `userData` folders) using one project folder each keep their own website folder; neither write disturbs the other.
- `isCopy` is true only when `publishedFrom` differs from the current project folder **and** still exists with the same `siteId` in its record.
- The record file is still excluded from: project history (`git status --ignored`), HTTP serving, export, and upload audit.

**Tests that must exist before merge** (`tests/publish-record.test.mjs`): the migration matrix (the three modes × with/without `last` × `portable`); downgrade read; independence of entries; malformed inputs; each lookup rule and its refusal case; two-profile case; `isCopy` true and false; atomic write leaves the old file intact when the write is interrupted (kill between temp write and rename); privacy (four places).

**Checks.** `node --test tests/publish-record.test.mjs tests/publishing.test.mjs tests/git.test.mjs`; `node specs/publishing/current/behaviour-probe.mjs` and `node specs/publishing/current/server-probe.mjs` give the same results as before; the common checks.

---

## C. Fingerprint, version file and status

**Risk: MEDIUM** (adds fields to a file inside published sites; otherwise read-only). **Depends on:** nothing; meets B at `getPublishStatus`.

**Objective.** Let Studio say whether the project and the place it is published to agree (README 5.7), and make a folder identify itself.

**Files in scope.**
- `desktop/tour-files.cjs`: `fingerprint({projectRoot, project, hosting, sources})` = hash of the tour and hosting data and the sorted list of used local files by path and size; `changedSince(time)` = any used file modified after `time`. Built on `collectTourFiles`.
- `desktop/site-publish.cjs`: `config/site-publication.json` gains `siteId`, `revision` (random per publish), `publishedAt`, `title`, `source.fingerprint`. `format` and `version` do not change. `siteManifest` keeps accepting files without the new fields.
- New `desktop/site-version.cjs`: `readSiteVersion(address, expected)` fetches `<address>config/site-publication.json` (10 s limit, HTTPS only, no credentials sent, no redirect to another host, size-capped, parsed defensively). **It is called only for an address Studio itself set up**: GitHub's web page address when the switch is on (and, later, the Cloudflare address). It refuses any other host.
- New `desktop/publish-status.cjs`: `status({…})` returning the `PublishStatus` of task A from the record (B), the folder lookup (B), the fingerprint and, only when asked, the destination's own `status`.
- `desktop/main.cjs`: `publish:status` handler; `desktop/preload.cjs`: bridge method.
- New `tests/publish-status.test.mjs`; additions to `tests/publishing.test.mjs`.

**Acceptance criteria.**
- The fingerprint is the same on two computers for the same tour and files (no paths outside the project, no times in it).
- Editing the tour, adding, removing or resizing a used file changes it. Touching a file without changing it makes `changedSince` true and the fingerprint equal; the state is then `changes`.
- With no network, `status` returns the last known state within the time limit and without throwing.
- `readSiteVersion` answers "shows it" only when the publishing ID and the version number both match; a file for another tour, an HTML fallback page, a redirect to another host, or an oversized body is "not showing it"; a call with a host that is not `*.github.io` for the recorded account (or the recorded Cloudflare address) is refused without a request being made.
- For GitHub with the web page off, and for a local folder, `status` makes **no** request to any web address other than GitHub's own API (assert on a recording network layer).
- A site published by the new code is accepted by today's `destinationState` and `siteManifest` (run them from `284a45b`).
- The added fields contain no folder path, computer name or account name (a test greps a published site).

**Tests that must exist before merge.** Fingerprint stability and sensitivity; each `state` value from fixtures; `readSiteVersion` against a local HTTP server returning the right file, an older one, another tour's, one written by today's Studio, HTML, 404, a slow response, a redirect to another host; the host restriction; old-reader compatibility; no private data in the version file.

**Checks.** `node --test tests/publish-status.test.mjs tests/publishing.test.mjs`; the common checks.

---

## D. GitHub destination and one-step publish

**Risk: HIGH** (main-process file handling; uploads). **Depends on:** B, C.

**Objective.** One call that checks, builds, sends and confirms (README 5.4, 5.5), behind the destination contract of README 5.13, reporting problems by code and progress by step, and stoppable. In this task GitHub is the repository alone: public or private, web page off (the owner's path). Task P adds the web page.

**Files in scope.**
- New `desktop/publish-methods/index.cjs` (registry), `github.cjs`: today's logic from `desktop/site-publish.cjs` (`prepare`, `publish` with `mode:'local'` and `pushToGithub:true`), `desktop/github.cjs` and `desktop/git-batches.cjs` arranged behind `describe`, `checkSetup`, `status`, `preflight`, `upload`, `verify`. `versions`, `rollback` and `attach` are declared here and implemented in E and F.
- New `desktop/publish-run.cjs`: the orchestrator, shared by every destination. Takes the tour snapshot at the moment of the call; runs preflight → `exportTour` into staging → the destination's `upload` → `verify`; writes the record (B) and the version file (C); maps every thrown error to a problem code (README 6.5) with the redacted raw text as `technical`. The part that keeps a website folder as a Git repository and saves one version per publish is written so that task L (tracked local folder) and the later Cloudflare tasks reuse it.
- `desktop/git.cjs` (`runGit`), `desktop/github.cjs` (`runGh`): accept an abort signal for Stop (`runGh` already takes one).
- `desktop/main.cjs`, `desktop/preload.cjs`: `publish:now`, `publish:stop`, `publish:check-setup`, progress events.
- `desktop/site-publish.cjs`: `prepare`/`publish` stay exported and working until task J.
- Tests: new `tests/publish-run.test.mjs`; existing publishing tests keep passing.

**Behaviour to implement.**
- Automatic values: the working folder's place and naming with ` (2)` fallbacks and the Documents fallback (README 5.4); branch `main`, or the recorded one; delivery "send local files, keep hosted addresses" unless `includeHosted`.
- The repository is created on first publish when the name is free, **private or public as chosen, private when nothing is chosen**. An existing repository of either kind that holds this tour, or is empty, is used as it is; one that holds something else is refused by name.
- No GitHub Pages call of any kind is made in this task's path.
- `omitSplats` is no longer a parameter of publishing (README 2.6 explains why behaviour is unchanged). `exportTour` keeps the parameter for now.
- Preflight returns **all** problems it can find at once (missing files, any file over 100 MiB with its scene name, permission, Git missing or too old), before anything is built. There is no limit on the total size.
- Finished when GitHub's newest version is the one just sent.
- Stop: at any step before the final upload completes, leaves the website folder at its previous version or at the new one with the upload resumable, never in between; removes staging; GitHub is unchanged. After the final upload completes, Stop is not offered.
- A publish that produces the same site as the last one makes no version and reports "nothing had changed".

**Acceptance criteria.**
- From a never-published project and an empty parent folder: one `publishNow` call with `{destination:'github', setup:{name, private:true, webPage:false}}` ends `in-sync`, with the folder next to the project, the record and computer record written, the stand-in repository created private and holding one version on `main`, the status carrying the repository's address (https form) as its link, and no Pages call made (assert on the client).
- The same with `private:false` creates it public and otherwise behaves identically.
- Publishing into an existing repository works for both kinds: one already holding this tour (continues its history) and an empty one.
- A second call after an edit ends `in-sync` with two versions; with no edit, one version and "nothing had changed".
- A tour over 1 GB in total with no file over 100 MiB publishes. A tour with a 150 MiB file is refused before upload with the file and its scene named.
- A clone of the stand-in repository made with `--depth 1` updates with `git pull --ff-only` after a publish, a second publish, and a publish of older content (the README's server probe as a test). This protects the benefit the tile states; nothing in the product mentions the commands.
- Each row of today's error table (README 2.5) that applies to this path produces the problem code the README assigns it; no problem carries Electron's prefix; credentials are redacted in `technical`.
- Stop at each step meets the rule above (tested by aborting at injected points).
- An upload interrupted mid-batch resumes on the next call and sends only what is missing (today's test for this still passes through the new path).
- Unrelated files in the website folder are still never overwritten; the launcher is still copied into the working folder and never sent to GitHub.

**Tests that must exist before merge.** First publish private and public; into an existing repository of each kind; update; no-change publish; the size cases; preflight returning several problems together; each problem code from a provoked cause; Stop at each step with folder, staging and remote asserted; resume after interruption; folder naming when the default name is taken by an unrelated folder and by this tour's own folder; Documents fallback when the parent is read-only; `includeHosted` honoured for a migrated record; the clone-follows-it test; the previous Studio's `prepare`/`publish` can still publish into a folder the new code created.

**Checks.** `node --test tests/publish-run.test.mjs tests/publishing.test.mjs tests/git-batches.test.mjs`; `node specs/publishing/current/behaviour-probe.mjs` and `node specs/publishing/current/server-probe.mjs` give the same results as before; the common checks.

---

## P. The web page switch (GitHub Pages inside the GitHub destination)

**Risk: HIGH** (changes what is public; changes today's branch rule). **Depends on:** D. Follows the owner's answers to decisions D2 and D4; the defaults in this plan are "starts off" and "one branch".

**Objective.** GitHub Pages as one optional switch on the GitHub destination, offered only when GitHub can serve the tour, never promising what the account's plan may not give (README 5.9).

**Files in scope.**
- `desktop/publish-methods/github.cjs`: the `webPage` option: `available(values)` with its reason; switching on during a publish; `setWebPage(on)` afterwards; `verify` waits for the web page when it is on.
- `desktop/github.cjs`: `enablePages` used with the repository's branch (new repositories: `main`); new `disablePages`; reading GitHub's refusal so that "the plan does not allow a web page from a private repository" is told apart from other failures; changing a repository to public.
- `desktop/site-publish.cjs`: the refusal of `main`/`master` for Pages stays in the old `prepare` until task J and is not applied to the new path.
- `desktop/main.cjs`, `desktop/preload.cjs`: `publish:set-web-page`.
- New `tests/publish-web-page.test.mjs`.

**Behaviour to implement.**
- Availability, known before publishing: not available over 1 GB (with the size in the reason), when the account may not manage the repository's web page, when the repository already serves a different website, and for the account's own home-page repository. Available for a private repository, with the note of README 6.3 G16.
- When the author switches the web page on and has not chosen who can see it, public is chosen with it (this is the panel's rule, task G; the main process only receives the two values).
- Publish with the web page on: send to GitHub exactly as task D, then switch Pages on for that branch, then wait until the web page's address shows the new version (task C's `readSiteVersion`), up to 3 minutes; after that the state is "web page not showing it yet" and Studio keeps checking while the panel is open.
- If GitHub refuses a web page from a private repository: the publish to GitHub has already succeeded and stays; nothing is made public; the status carries `webPage:'refused'` with GitHub's own message. `publishNow` or `setWebPage(true)` with `confirm:['make-public']` makes the repository public and switches the web page on; without it, `setWebPage(false)` records the web page as off.
- `setWebPage(false)` on a tour that has it: GitHub stops serving the address; the repository and every version stay.
- A tour migrated from today's Pages option keeps its branch (`gh-pages` or other) and its web page.

**Acceptance criteria.**
- A new public tour published with the web page on: one repository, branch `main`, Pages serving `main`, status `in-sync` with two links (repository, web page).
- A new private tour with the web page on, against a stand-in that refuses: repository exists, private, one version; no visibility change was requested; status is `webPage:'refused'` with the message; then each of the two ways on ends where README 5.9 says, and "make public" happened only with the confirmation.
- Against a stand-in that allows it: private repository, web page on, status says the files are private and the web page is open.
- Turning the web page on later for the owner's kind of tour (private or public, no web page) and off again leaves the versions and the repository's address unchanged.
- Over 1 GB: the option reports not available with the size; publishing with `webPage:true` anyway is refused before anything is sent; publishing with it off works.
- A migrated `gh-pages` tour publishes to `gh-pages` and its web page keeps working.
- No promise is made in any string that GitHub will serve a private repository's web page (covered by task A's wording test; here: the refusal path is reached without any earlier error).

**Tests that must exist before merge.** The six criteria above; GitHub's other Pages failures (build failed, already serving another source) mapped to their problem codes; the web page staying behind then catching up; Stop while waiting for the web page leaves GitHub's version in place.

**Checks.** `node --test tests/publish-web-page.test.mjs tests/publish-run.test.mjs tests/publishing.test.mjs`; the common checks.

---

## L. A folder on this computer ("Local")

**Risk: HIGH** (a second way of writing a folder; changes when Studio uses Git). **Depends on:** B, C; shares the orchestrator and the "one version per publish" part with D. Follows the owner's answers to decisions D11 and D12; the defaults in this plan are "a folder inside a larger repository gets files only" and "a plain folder is updated in place".

**Objective.** The export with the launcher, as a destination that is updated in place; Git detected and never asked (README 5.8).

**Files in scope.**
- New `desktop/publish-methods/local.cjs`: `checkSetup` (folder checks and Git detection), `upload` (two writers, below), `versions`/`rollback` when tracked.
- `desktop/export.cjs`: nothing changes in what is exported; `exportTour` is called into staging with the launcher, with `portable` following `includeHosted`.
- `desktop/publish-run.cjs`: no Git and no sign-in requirement in preflight for this destination.
- New `tests/publish-local.test.mjs`.

**Behaviour to implement.**
- **Folder checks**: empty, or this tour's folder (its `config/site-publication.json` carries this tour's ID for this destination); not inside the project or the other way round; writable. Anything else is refused with README 6.2 L2.
- **Git detection**, read-only, at `checkSetup` and again before every publish: `plain` (no repository), `tracked` (the folder is the top of a regular Git repository and Git is installed), `inside-larger-repository`, `tracked-no-git`. Studio never runs `git init` here.
- **Plain writer** (`plain`, `inside-larger-repository`, `tracked-no-git`): update the folder from staging using the file list in the folder's `config/site-publication.json`: copy new and changed files, remove files that were in the previous list and are not in the new one, touch nothing else. Write through a `PUBLISH_INCOMPLETE.txt` marker removed at the end, as `exportTour` does with `EXPORT_INCOMPLETE.txt`. `Launch Tour.exe` is replaced on every publish.
- **Tracked writer** (`tracked`): the same file update, then one version on the folder's current branch named "Publish {title}", containing exactly the tour's files (not the launcher, as today). Never sends anything anywhere, never changes remotes. A folder made by today's "local Git folder" option is this case and continues its history. Hand-edited tracked files follow task F's rule (kept as a version first, after the confirmation).
- **Hosted files**: `includeHosted` true downloads them into the folder (today's Portable); the option exists only when the tour has hosted files.

**Acceptance criteria.**
- Plain folder, Git made unavailable (inject `git:null`): first publish and two updates leave the folder byte-for-byte equal to a fresh export of the same tour (launcher included) plus any unrelated files that were there; files dropped from the tour are gone; unrelated files are untouched; no `.git` folder appears.
- Plain folder with Git installed: the same, and still no `.git` folder appears.
- Tracked folder (an empty folder with `git init` run in it): three publishes give three versions on its branch; `listPublishedVersions` lists them; `putBack(first)` gives a fourth with the first's content; nothing was sent anywhere; the launcher is in the folder and not in any version.
- A folder published with today's "local Git folder" option is detected as tracked and its next publish continues the same history.
- An empty folder inside a larger repository: files are written, the outer repository's history and index are untouched (assert `git status` there shows only untracked files under the folder), and the status says versions are left to the author.
- An interrupted update (failure injected after some files were copied) leaves `PUBLISH_INCOMPLETE.txt`; the next publish completes and removes it; at no point is an unrelated file removed.
- A folder with other files in it, and a folder inside the project, are refused with nothing written.
- Publishing to a local folder and to GitHub from the same project leaves each other's folders and records untouched.

**Tests that must exist before merge.** The eight criteria; a file Studio did not put there at a path the tour now needs (refused, named); a read-only file in the folder (reported by name, folder left consistent); the plain and tracked writers producing the same working files for the same tour; `includeHosted` on and off against a local HTTP server standing in for a hosted file.

**Checks.** `node --test tests/publish-local.test.mjs tests/publish-run.test.mjs tests/publishing.test.mjs`; the common checks.

---

## E. Re-link, find and move the website folder (GitHub)

**Risk: HIGH** (creates, copies and renames folders; downloads). **Depends on:** B, C, D.

**Objective.** Make "the folder moved", "the folder is gone", "new computer" and "put it on another drive" checked, safe operations (README 5.11).

**Files in scope.**
- New `desktop/publish-folder.cjs`: `checkFolder(folder, {record, projectRoot})` (the five checks and their refusal reasons), `planMove`, `move` (rename on the same drive; otherwise `MOVE_INCOMPLETE.txt`, copy, verify, switch), `attach` (the seven steps).
- `desktop/publish-methods/github.cjs`: `attach(address)`, from the repository's address in any of its forms or from the web page's address. Private and public repositories alike.
- `desktop/publish-methods/local.cjs`: "I moved it. Find it…" (accept a folder carrying this tour's ID) and "Write it again there".
- `desktop/main.cjs`, `desktop/preload.cjs`: `publish:find-folder`, `publish:use-folder`, `publish:attach`, `publish:plan-move`, `publish:move`.
- New `tests/publish-folder.test.mjs`.

**Acceptance criteria.**
- Each refusal in README 6.6 (M11) is produced by its cause and nothing is written.
- Find: a folder moved by the user is accepted, recorded for this computer, and the next publish continues its history.
- Attach from a project record and an empty default place: downloads, records, and the next publish adds one version on top of the history on GitHub (the README's probe result 4 as a test). Attach when the default place already holds this tour: adopts it with no download.
- Attach works for a private repository the signed-in account can open, and answers `no-permission` for one it cannot, with nothing written.
- Attach reads whether the web page is on from GitHub and records it.
- Attach to a repository holding a different tour returns `sameTour:false` and does nothing until called with the confirmation. One holding something that is not a tour from Studio is refused.
- Move across drives: the new folder has the same newest version ID, the same number of versions, identical working files by path and size, and no changed files; the computer record points to it; the old folder is byte-for-byte untouched.
- Move interrupted at any point (injected failure during copy, during verification, before the switch): the record still points to the old folder, which is untouched; a half-written new folder is removed only if it still contains `MOVE_INCOMPLETE.txt` and was created by this run.
- Move refuses: a non-empty target, a target inside the project (or containing it), a target inside a folder Git tracks, not enough free space.
- No operation in this task deletes or modifies the source folder, and none writes to GitHub.

**Tests that must exist before merge.** Every refusal; find after a rename; attach into empty, into "already this tour", into non-empty, private with and without access, to a different tour, to a non-tour; move on one drive and across two temp roots treated as different drives (inject the "same drive" decision); each interruption point; free-space refusal (inject the free-space reading); "never writes to GitHub" asserted by a remote whose refs are compared before and after; the local folder's find and write-again.

**Checks.** `node --test tests/publish-folder.test.mjs tests/publishing.test.mjs`; the common checks.

---

## F. Earlier versions, put back, GitHub ahead, hand edits

**Risk: HIGH** (writes website history; uploads). **Depends on:** D.

**Objective.** Undo a bad publish, and replace today's two Git-client dead ends with choices inside Studio (README 5.5 "Undo", 5.6 rows "The place has changes this computer does not have" and "Folder changed by hand", 5.11 last table).

**Files in scope.**
- `desktop/publish-run.cjs` (the shared version-keeping part) and `desktop/publish-methods/github.cjs`: `versions(record)` (date, source project version from the version file, which one is newest) and `rollback(record, id)` (a new version with the old content on top of the newest; sent like any update).
- `desktop/publish-run.cjs`:
  - GitHub ahead: when GitHub's newest version is not known in the folder, return the status `updated-elsewhere` (README 6.6, M32 to M38) and change nothing, unless `confirm` includes `replace-newer`; then fetch it, build the new version on top of it, and keep any local version that was never sent as a second parent.
  - Hand edits: when tracked website files are modified, return `folder-changed` with the file list unless `confirm` includes `keep-hand-edits`; then save them as a version named "Changes made outside Studio" and publish on top.
  - A file Studio did not put there, in the way of a tour file, is still refused (`file-in-the-way`).
- `desktop/main.cjs`, `desktop/preload.cjs`: `publish:versions`, `publish:put-back`.
- New `tests/publish-versions.test.mjs`.

**Acceptance criteria.**
- After three publishes, `putBack(first)` yields four versions; the newest has the first one's content; the folder matches it; the project files are untouched; status is `earlier-published`.
- A put-back is sent like any update: a `--depth 1` clone of the stand-in repository follows it with `git pull --ff-only`.
- With the web page on, the web page shows the put-back version after it (stand-in), through the same waiting as a publish.
- Nothing is ever removed from the history on GitHub; every upload is a fast-forward (assert with a remote that rejects non-fast-forward updates).
- GitHub ahead without confirmation changes nothing locally or on GitHub. With it, the history afterwards contains the other computer's version and the new one, in that order.
- GitHub ahead when this folder also has a version that never uploaded: both earlier versions are reachable from the new one.
- Hand edits without confirmation change nothing. With it, the edits are recoverable from the list and the newest content is the new publish.
- `file-in-the-way` is still refused with the file named.
- All of the above behave the same for a private and a public repository.

**Tests that must exist before merge.** Put back (content, count, project untouched, status); put back twice; GitHub ahead refused, confirmed, and with an un-uploaded local version; hand edits refused, confirmed, and restored from the list; file in the way; non-fast-forward-rejecting remote across all of the above.

**Checks.** `node --test tests/publish-versions.test.mjs tests/publishing.test.mjs`; the common checks.

---

## G. Publish panel

**Risk: MEDIUM** (UI only; stores nothing itself). **Depends on:** A. Uses D, P, L, E, F through the bridge as they land.

**Objective.** The panel of the mockup: three destinations; for the one shown, status first, one main button, the link rows, Earlier versions, Details; the same shape for all three.

**Files in scope.**
- New `src/publish-panel.tsx`, `src/publish-panel.css`. Reuse `Button`, `Field` (`src/ui.tsx`), `Icon`, `IconButton` (`src/icons.tsx`), existing icon names only, and the surface recipes named in the mockup's CSS comments. Width `min(600px, 95vw)`.
- New `scripts/publish-panel-check.mjs`: mounts the panel with the stand-in bridge in Electron (or Chromium), walks every state of README 5.6 for each destination and every problem code, and screenshots each to `test-output/`.

**Acceptance criteria.**
- The chooser shows the three tiles with the names and sentences of README 5.2, built from `destinations` alone; a destination that is not available yet is shown with "Coming later" and cannot be chosen; with the stand-in presenting it as available it can be chosen and its setup card, progress and finished state render with no code specific to it. Once one is chosen the tiles fold to "Publishing with … · Change"; once any has been used the tiles carry each one's standing.
- For every state in README 5.6 and each destination, the panel shows the headline, sentence and buttons the wording tables give, with exactly one main (`.primary`) button, or none where the table gives none.
- All text comes from `src/publish-wording.ts`.
- **A folder on this computer**: one field, filled in; **Publish**. A plain folder shows nothing about Git or versions anywhere in the panel; a tracked one shows the line of README 6.2 L3, **Earlier versions**, and the Versions row in Details; the two other detection results show their lines. The hosted-files tick box appears only when the status says the tour has hosted files.
- **GitHub**: sign in → code → signed in → **Name on GitHub** (checked as typed, debounced) → **Who can see it on GitHub** (two answers, starting on private) → **GitHub also serves it as a web page** (starting off; shown switched off with its reason when not available). Ticking the web page when the author has not touched who can see it selects public; a choice the author made is never changed for them. With private and the web page both chosen, the note of G16 is shown before publishing.
- The finished state for GitHub shows the repository's address with **Copy address** (copies exactly the address and confirms for two seconds) and **Open on GitHub ↗**; a second row with the web page's address and **Open tour** only when the web page is on. With the web page off there is no "Open tour" and no web address anywhere in the panel.
- No state shows instructions for a server, and the panel has no field for the author's own site (the render check's rule, carried over).
- Messages appear beside what caused them, never in a strip at the dialog's edge.
- The panel re-reads status when it opens and when the Studio window regains focus; there is no Refresh button.
- Confirmations (put back, publish over a newer version, keep hand edits, make it public, turn the web page on or off, stop publishing, different tour) appear inside the panel and name what will happen and what is kept.
- Keyboard: every control is reachable by Tab in reading order; Escape closes when nothing is running; the headline is announced when the state changes (`role="status"` or equivalent); focus moves to the headline after a state change.
- At a 1050 × 700 window the panel scrolls inside itself and the last line can be reached.
- Pictures from the check match `specs/publishing/redesign/*.jpg` in layout (compared by eye in the pull request; attach both).

**Checks.** `xvfb-run -a node scripts/publish-panel-check.mjs`; `node specs/publishing/render-mockup.mjs` still passes (the mockup is the reference and is not edited by this task unless the design changes, in which case update the README too); the common checks.

---

## H. Editor integration

**Risk: MEDIUM** (touches `src/editor.tsx` and `desktop/main.cjs`, which the `claude/settings-cut` branch also edits; start after that branch has merged or rebase onto it). **Depends on:** D, P, L, E, F, G.

**Objective.** One way in, and the two neighbouring surfaces folded into it (README 5.3).

**Files in scope.**
- `src/editor.tsx`: top-bar main button **Publish** with the dot/tick for the destination shown last (status read without network on open and after Save); File → **Publish tour…** opens the panel; the scene-files screen (README 6.7 D5 to D13) reading and writing `hosting.assetBaseUrl`, `hosting.collisionBaseUrl`, `hosting.sceneUrls` through the existing `setHosting`/undo path; "Project folder" line moves to the Tour tab.
- `src/publish-panel.tsx`: when status carries `copyOf` (task B's `isCopy`), ask the README's C11 question before the copy's first publish. `project:save` itself does not change; the record already holds `publishedFrom` from the last publish.
- `desktop/main.cjs`, `desktop/preload.cjs`: `publish:check-scene-files` (HEAD or ranged GET per scene file at the address the author typed on that screen, with a time limit).
- New `scripts/publish-editor-check.mjs` (runs on Linux and Windows; follow `specs/publishing/current/capture.mjs` for the GitHub stand-in).

**Acceptance criteria.**
- The top-bar button opens the panel in the right state for: a never-published project (the three tiles), an in-sync one, one with changes, one whose GitHub folder was moved away, one that uses both a local folder and GitHub (opens on the one used last; **Change** shows both standings).
- A folder on this computer, published from the panel, is identical to today's export of the same tour with the same hosted-files choice (compare file lists and `config/hosting.json`), launcher included.
- The scene-files screen writes the same `config/hosting.json` the Delivery tab would for the same input; a project that had values set shows them; "Put them back with the tour" restores `./` and removes overrides; changes are undoable with Ctrl+Z like other hosting edits.
- With an address set and all files found there, the next publish does not send those files and the published site loads them from that address (the existing `scripts/remote-rad-export-check.mjs` scenario through the new path).
- A Save As copy asks C11 on its first publish; a moved project does not.

**Checks.** `xvfb-run -a node scripts/publish-editor-check.mjs`; `node scripts/remote-rad-export-check.mjs`; the common checks.

---

## I. Tour history as its own dialog

**Risk: LOW.** **Depends on:** H.

**Objective.** Separate project history from publishing (README 5.15).

**Files in scope.** `src/git-panel.tsx` (drop the tabs and the publishing branch; one title; **Online backup of the project** card using `pushGitVersions`, the existing sign-in flow and, when the project has no GitHub remote yet, repository creation with `target:'project'`; Details row for the name on versions and turning history off), `src/editor.tsx` (menu label **Tour history**), `scripts/git-editor-check.mjs`.

**Acceptance criteria.**
- Tools → Tour history opens a dialog with no publishing controls and no "Hosting size".
- Save version, Compare and Restore behave as before (`tests/git.test.mjs` unchanged and passing).
- Back up now pushes the project's saved versions to its GitHub remote; with several remotes the existing ones are offered; with none, one is created after sign-in.
- Whether the Git remote form is removed or kept under a Technical details row follows the owner's answer to decision D5 (README section 9); the default in this plan is removed.

**Checks.** `xvfb-run -a node scripts/git-editor-check.mjs` (updated to the new labels); the common checks.

---

## J. Remove the old surfaces, update checks and documents

**Risk: LOW**, but it is the point of no return for the old UI. **Depends on:** H, I, and the owner's answers to decisions D2, D3, D4, D11, D12.

**Objective.** Leave one way to publish in the code and in the documents.

**Files in scope.**
- Remove: `src/git-online.tsx`, `src/git-online.css` rules no longer used, the Export dialog and the Delivery tab in `src/editor.tsx`, File → Export tour, Tools → Publish tour, Tools → Hosting & delivery, `tour:export`, `site:prepare` / `site:publish` / `site:discard` / `site:folder` / `site:folder-state` / `site:status` and their bridge methods, the `?publish=new` switch.
- `desktop/site-publish.cjs`: keep only what the destinations import; the refusal of `main` for Pages goes with the old `prepare`.
- `scripts/github-editor-check.mjs`: replaced by `scripts/publish-editor-check.mjs`; delete it.
- `src/editor-help.tsx` (**Publishing help**), `README.md` (sections "Optional tour Git history", "Export and hosting"), `HOSTING.md` (first paragraph and "Splat and collision delivery"), `MANUAL_TESTS.md`, `RELEASE_NOTES.md`. Publishing help describes the three destinations and what each gives; like the panel, it does not say how a server should fetch from GitHub.
- `tests/publishing.test.mjs`: tests of removed entry points move to the new modules' tests; no scenario is dropped (list the mapping in the pull request).

**Acceptance criteria.**
- `grep` finds none of these on-screen strings in `src/`: "untracked folder", "local Git folder", "Website branch", "Prepare website", "Check publication", "asset delivery", "Leave local splats out", "Publish & sync", "Export tour".
- No bridge method is unused; no IPC handler is unreachable.
- Every scenario named in today's `tests/publishing.test.mjs` test titles is still covered by a passing test.
- The documents describe only the new flow and use the wording tables' terms.

**Checks.** All tests; all three Electron checks from G, H and I; `npm run build`.

---

### J, follow-up: scene files hosted somewhere else (owner's decision, 4 December)

"Omit local splats" is folded into Scene files (README 5.16): a scene set as hosted and found there by **Check scene files** is left out of every destination's publish; everything else is published as before. The check is remembered in the private record (`sceneFiles`); `desktop/publish-scene-host.cjs` (`publishedHosting`, `forPublishing`) gives the hosting a publish, its size, its fingerprint and the status use. The slim File → Export tour dialog is removed, and `omitSplats` with it from `exportTour`, `collectTourFiles`, `prepare` and the bridge. `tour:export` stays only for the Electron checks' export helper. Tests: `tests/publish-scene-host.test.mjs`, the "scene files" tests in `tests/publish-local.test.mjs` and `tests/publish-cloudflare.test.mjs`, the GitHub one in `tests/publish-run.test.mjs`; the panel check's scene-files states; the scene-hosting part of `scripts/publish-editor-check.mjs` (Windows).

---

## K. Release gate

**Risk:** none to the code; this is the "test properly before handing over" step. **Depends on:** J.

**Objective.** Confirm on real services what the automated tests can only imitate (README 8.2).

Run on Windows with the packaged build, a real GitHub account, and a second computer (or a second Windows user with a separate Studio profile). Record each result in `TEST_RESULTS.md`.

1. **GitHub, as the owner uses it.** New project, two scenes. Choose GitHub, sign in, leave private and the web page off, Publish. On GitHub: the repository exists, is private, has one version on `main`, and has no Pages site. The panel shows the repository's address; **Copy address** puts exactly that on the clipboard; **Open on GitHub ↗** opens it. Time from pressing Publish to "On GitHub and up to date".
2. **Update.** Change a bubble; the top-bar dot appears after Save; **Publish changes**; a second version is on GitHub; the upload is clearly shorter than the first.
3. **Something that reads the repository keeps following it.** On any machine with Git and access, clone the repository once, publish twice more and put a version back (step 5); after each, an ordinary update of that clone succeeds without a conflict and shows the published tour. (This checks the benefit on the tile; Studio is not involved in how the clone updates.)
4. **Public.** Repeat step 1 choosing **Anyone**: the repository is public; everything else behaves the same.
5. **Put back.** Put the first version back; GitHub's newest version has the first one's content; **Publish my project** returns to the newest.
6. **The web page, public.** On a public tour, turn the web page on from Details: the address appears as a second row, opens in a desktop browser and in Quest Browser, and the panel goes from "The web page is not showing it yet" to "On GitHub and up to date" by itself. Publish a change: the web page follows. Turn it off: the address stops working; the repository and its versions are untouched.
7. **The web page, private.** On an account whose plan does not serve Pages from private repositories: choose private with the web page on. The panel warned before publishing; after it, the tour is on GitHub, private, nothing is public, and the panel offers the two ways on. Try each (on separate tours). On an account whose plan does allow it: the web page works and the panel says the files are private and the web page is open. Record GitHub's exact refusal message so the mapping in task P can be checked against it.
8. **Too large for a web page.** A tour over 1 GB with no file over 100 MB: the switch is shown off with the reason; publishing to GitHub works. One with a 150 MB file is refused before upload with the file named.
9. **Folder moved.** Close Studio, move GitHub's website folder to another drive, reopen: "can't find" → I moved it. Find it… → publish works and the history on GitHub is intact.
10. **Folder deleted.** Delete the website folder: Download it again → publish works; Earlier versions lists all versions.
11. **Move.** Details → Move… to another drive; verify the old folder is untouched and the new one publishes.
12. **New computer.** Copy the project folder to the second computer: "not set up on this computer" → Set up this computer → publish (private repository included). Back on the first computer: "updated from somewhere else" → Publish my version… → both versions in the list on both computers.
13. **Projects from today's Studio.** Open one of each: published with GitHub Pages; with "local Git folder" + "Push published versions to GitHub" (the owner's own); with "local Git folder" alone; one with a branch other than the default. Each opens on the right destination with no question (README 7.3), publishes onto its existing history, and, for the owner's own, leaves the repository's address, branch and visibility exactly as they were. Then open the same project in the previous release and publish again.
14. **Backup restore.** Restore the project from its GitHub backup into a new folder: Connect with the repository's address → publish.
15. **Save As.** Save As to a new folder with the original still present: first publish asks where; choose somewhere new; the original repository is unchanged.
16. **Interrupted upload.** A tour over 300 MB; disable the network during upload: "did not finish" → enable → Continue upload completes without starting again (watch the sent figure).
17. **Stop.** Press Stop during Building and during Sending; GitHub is unchanged each time; the next publish succeeds.
18. **A folder on this computer, plain.** On a machine without Git and without signing in: choose the tile, Publish. Copy the folder to a machine without Studio, run `Launch Tour.exe`, share on the network, open on a Quest. Update the tour and publish again into the same folder; a file added to the folder by hand is still there.
19. **A folder on this computer, tracked.** Run `git init` in an empty folder, choose it: the panel says it is tracked; three publishes give three versions; Put back works; nothing was sent anywhere.
20. **Both at once.** A project on GitHub is also published to a local folder: each keeps its own state; **Change** shows both.
21. **No Git.** On a machine without Git: GitHub says what is needed, and after installing, returning to Studio is enough; a folder on this computer works throughout.
22. **Signed out.** Sign out in Details; the panel keeps the last known state and offers sign-in.

Pass = every step behaves as the README's state tables say, with the wording in its tables, and no step needs a Git client or a file manager other than where the step itself says so.

---

## Later, under issue #2: Cloudflare

Not part of this plan's build. Listed so that the tasks above leave the right seams, and so issue #2 can be scheduled from here. The specification is README 5.10; the panel, the wording keys (README 6.7, K1 to K6), the state table's Cloudflare column (README 5.6) and the contract (README 5.13) already have its place.

| Task | Objective | Notes |
| --- | --- | --- |
| **CF1. Manual recipe and smoke test** | Publish one real tour by hand the way 5.10 describes: scene files (streamed SOGS folders, `.sog` archives, voxel collision pairs) in R2 under a versioned folder, the rest on a Cloudflare web address, `config/hosting.json` pointing at the storage. Run the verification list of 5.10 from the real web address, on desktop and on a Quest | Issue #2's research asks for exactly this before any button. Re-check Cloudflare's current limits, prices and its guidance on Pages against Workers Static Assets. Output: a written recipe and the measured limits |
| **CF2. Sign-in and the two services** | A Cloudflare sign-in Studio can hold safely outside the project; creating and finding the storage bucket and the web address; setting who may read the storage | HIGH: credentials. Decide here whether the site is sent by direct upload from the Git-kept website folder or through a GitHub repository Cloudflare builds from |
| **CF3. The destination module** | `desktop/publish-methods/cloudflare.cjs` behind the contract: preflight (file size and count limits; what goes where), upload (changed storage files to a new versioned folder, then the tour), verify (5.10's list), versions and rollback (redeploy an earlier version against its storage folder; keep the newest few folders, remove older ones), attach | HIGH: uploads and deletion of old storage folders. Tests against stand-ins for both services, written first. Makes `available` true for the tile |
| **CF4. Release gate for Cloudflare** | The CF1 smoke test repeated through the panel, plus put back, a second computer, and an interrupted upload | — |

What the tasks above must leave ready for it: the registry and contract (A, D); the shared "website folder kept as a Git repository, one version per publish" part (D, F); `readSiteVersion` accepting a Cloudflare address from the record (C); the record's `places.cloudflare` entry (B); the panel rendering a destination it has no code for (G).
