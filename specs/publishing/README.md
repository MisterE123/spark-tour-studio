# Publishing: current state and redesign

Design for GitHub issue #11 ("Urgent: Redesign publishing UI/workflow"). It leaves a place for issue #2 (Cloudflare Pages + R2) without designing it. No application source changes are part of this document.

| File | What it is |
| --- | --- |
| `mockup.html` | Clickable mockup of the redesigned panel in every state. Open it in a browser; no network, no build. |
| `redesign/*.jpg` | One picture per mockup state, written by `render-mockup.mjs`. |
| `render-mockup.mjs` | Renders and checks the mockup in headless Chromium. |
| `current/*.png` | Screenshots of today's publishing surfaces, taken from the real Studio by `current/capture.mjs`. |
| `current/controls.json` | What a person can act on in each of today's states, counted from the running app. |
| `current/behaviour-probe.mjs` | Runs today's publisher against a stand-in for GitHub to show what it does when the folder is missing, moved or new. |
| `plan.md` | Implementation tasks, in dependency order. |

All statements about today's behaviour were checked against commit `284a45b` (`claude/voxel`). "Probe" means `current/behaviour-probe.mjs`; "capture" means `current/capture.mjs`. Both ran on Linux with a local bare repository standing in for GitHub, the same substitution `tests/publishing.test.mjs` and `scripts/github-editor-check.mjs` make. Section 8 lists what that leaves unverified.

## Contents

1. [Summary](#1-summary)
2. [Current state](#2-current-state)
3. [Answers to the owner's questions](#3-answers-to-the-owners-questions)
4. [Problems](#4-problems)
5. [Redesign](#5-redesign)
6. [Wording](#6-wording)
7. [What is stored where](#7-what-is-stored-where)
8. [Risks and what was not verified](#8-risks-and-what-was-not-verified)
9. [Decisions for the owner](#9-decisions-for-the-owner)

---

## 1. Summary

Today, putting a tour on GitHub Pages for the first time takes thirteen actions across a dialog that shows 22 controls and scrolls to nearly twice its height; updating it takes three clicks and two waits every time; and when the website folder is gone the panel looks normal until it prints `ENOENT: no such file or directory, realpath …`.

The redesign is one **Publish** panel that opens on a sentence saying where the tour stands, with one main button under it.

| | Today | Redesign |
| --- | --- | --- |
| First publish to GitHub Pages | 13 actions, 22 controls on screen, 1.85 screens tall | Sign in, then **Publish**. 6 to 8 controls, no scrolling |
| Update | Prepare website → read review → Publish locally & push → Check publication | **Publish changes** |
| Is the online tour current? | Not shown. "Check publication" reports GitHub's build only | The panel's headline, and a dot on the top-bar button |
| Undo a bad publish | Not possible in Studio | **Earlier versions → Put back online** |
| Website folder missing or moved | Normal-looking panel, then a raw file-system error | A state of its own with **Download it again** and **I moved it. Find it…** |
| New computer | Works only if you know to pick an empty folder and retype the repository | **Set up this computer** |
| Online copy changed elsewhere | "Fetch and merge them in the published folder" | **Publish my version…** / **Leave it as it is** |

The five changes that matter most:

1. **Status first, one button.** The panel opens on "Online and up to date", "You have changes that are not online", or what is wrong, with the single action that fits.
2. **The website folder stops being a question.** Studio puts it next to the project, remembers it per computer, finds it again by an ID stored inside it, and offers Move, Find and Download again as checked operations.
3. **Publish in one step.** Prepare, review, publish and "Check publication" become one progress list. Studio creates the online place, picks the branch, decides what to upload and watches until the tour is live.
4. **Earlier versions with Put back online.** Every publish is kept; undo adds the old version as the newest one.
5. **Three surfaces become one.** The Export dialog, the Delivery tab and the Publish & sync tab collapse into the panel and one menu item (File → Export offline copy…). Tour history becomes its own dialog.

---

## 2. Current state

### 2.1 Surfaces and how a person reaches them

| # | Surface | Reached from | Code |
| --- | --- | --- | --- |
| A | **Export tour** dialog ("A folder. Every destination.") | Top bar **Export tour** (primary button); File → Export tour | `src/editor.tsx` line 255 (`exportOpen&&…`), button at line 209, menu at line 186 |
| B | **Share this tour** dialog, tab **Publish & sync** | Tools → Publish tour; **Publishing options** in dialog A | `src/git-panel.tsx` (`GitPanel`, `initialPublish`), `src/git-online.tsx` (`GitOnline`); mounted at `src/editor.tsx` line 218 |
| C | **Tour history** dialog, tab **History** (same dialog as B) | Tools → Tour version history | `src/git-panel.tsx` |
| D | Tour settings → **Delivery** tab ("Ready for anywhere.") | Tools → Hosting & delivery | `src/editor.tsx` line 205 (`tab==='hosting'`) |
| E | **Distribute your tour** help | Help → Distribution instructions | `src/editor-help.tsx` (`topic==='distribution'`) |
| F | **Validate project** | Tools → Validate project; a button in D | `asset:validate` in `desktop/main.cjs` |
| G | Launcher control tab, **Share on this network** | `Launch Tour.exe` inside an exported folder; not in Studio | `launcher/main.cjs`, `launcher/sharing.cjs`, `tests/sharing.test.mjs` |

Pictures: `current/01-editor-tools-menu.png` (entry points), `02-export-dialog.png` (A), `03`–`11` (B), `12`–`13` (C), `14-delivery-tab.png` (D), `15`–`17` (failure states).

![Today's panel with GitHub Pages chosen, as it appears in the window](current/05b-publish-github-as-seen.png)

### 2.2 Controls

"Stored" says where a value is kept after the dialog closes. "Session" means React state that is lost when the dialog closes.

**A. Export tour dialog** (`src/editor.tsx`)

| Control | What it does | Stored | On error |
| --- | --- | --- | --- |
| **Asset delivery**: Portable · include all assets (default) / Referenced · keep remote URLs | Portable downloads hosted assets into the folder and rewrites hosting to `./`; Referenced copies local files and keeps URLs (`exportTour` in `desktop/export.cjs`) | Session (`portable`, starts `true`) | — |
| **Omit local splats; I will upload them separately** (Referenced only) | Skips local scene and background splats | Session (`omit`) | — |
| Estimated website size | `HostingSize` → `tour:estimate` → `estimateWebsite` in `desktop/tour-files.cjs` | — | "Website size could not be estimated: …" |
| **Choose folder & export** | Folder picker, then `tour:export` → `exportTour` into an **empty** folder, with `Launch Tour.exe` | Nothing. No record that an export happened | Status line under the buttons. A failed export leaves `EXPORT_INCOMPLETE.txt` in the folder |
| **Publishing options** | Closes A, opens B | — | — |
| **Cancel** | Closes | — | — |

**B. Share this tour → Publish & sync** (`src/git-online.tsx`)

| Control | Shown when | What it does | Stored | On error |
| --- | --- | --- | --- | --- |
| Tabs **History** / **Publish & sync** | Always | Switch between C and B | — | — |
| Refresh (icon, "Refresh tour history") | Always | Re-reads the project's Git state. Does not refresh anything about publishing | — | Notice line |
| **Export an untracked folder** / **Publish to a local Git folder** / **Publish locally and push to GitHub Pages** | Always | Sets `mode` to `folder` / `local` / `github`; also changes the branch default | `.spark-tour-publish.json` `mode`, only after a successful publish | — |
| **Local website folder** (read-only box) + **Choose website folder…** | local, github | Folder picker (`site:folder`), then `site:folder-state` reads the folder's branch, branches and GitHub remote | `.spark-tour-publish.json` `destination`, absolute path, only after a successful publish | Rejected folders: see 2.5 |
| **Website branch** (text with suggestions) | local, github | Branch to commit to. `gh-pages` for Pages, `main` for local | `.spark-tour-publish.json` `branch` | "Choose a valid website branch.", "Choose a dedicated website branch, such as gh-pages." |
| **Push published versions to GitHub** | local | Uploads the website history to a repository without Pages | `pushToGithub` | — |
| **Website asset delivery**: Include local assets · retain hosted URLs / Download hosted assets too | Always | Same as A's Referenced / Portable | `portable` | — |
| **Leave local splats out; use configured HTTPS asset URLs** | Not portable | For local and github modes this only adds a check that every splat already has an HTTPS address; see 2.6 | `omitSplats` | "Set HTTPS asset-host URLs for every splat before leaving local splats out." |
| Estimated website size | Always | As in A | — | As in A |
| **Get Git for Windows**, **Choose git.exe…** | Git not found | Opens gitforwindows.org; file picker | `<userData>/git-settings.json` `executable` | — |
| **Refresh connection** | GitHub in use | Re-reads sign-in state | — | Notice line |
| **Sign in to GitHub** / **Sign out** | GitHub in use | `gh auth login --web` device flow; `gh auth logout` | GitHub CLI's credential store for the Windows user, outside the project | "Sign-in did not complete." or GitHub's text |
| **Copy sign-in code**, **Open sign-in page**, **Cancel sign-in** | During sign-in | — | — | — |
| **New repository** ▸ **Repository owner**, **New repository name**, **Repository visibility**, **Create public/private repository** | GitHub in use; collapsed | Creates the repository and fills the next field | Session until publish | GitHub's text |
| **GitHub repository** (text) | GitHub in use | `owner/name` or URL | `repository` | "Enter a GitHub repository as owner/name." |
| **Choose folder & export** | folder | As in A | Nothing | Notice line |
| **Prepare website** | local, github | Exports to a staging folder, checks it, builds the commit (`publisher().prepare` in `desktop/site-publish.cjs`) | Staging under `<userData>/site-staging/publish-*` | Notice line; staging removed |
| Review: Local folder, Website branch, GitHub, Website, Website files, Project version | After Prepare | Read-only facts | — | — |
| **Publish locally & push to GitHub** / **Publish locally** | After Prepare | `publisher().publish`: updates the folder, pushes, enables Pages | `.spark-tour-publish.json` (all fields and `last`) | Result card: "Saved locally · upload interrupted", "Pages setup needs attention", … |
| **Discard prepared website** | After Prepare | Removes staging | — | — |
| **Open website folder** | After publish | `site:open-folder` → `shell.openPath` | — | Nothing is shown if the folder is gone (the result of `shell.openPath` is not read) |
| **Check publication** | github, after publish | `site:status` → Pages build status | `last` updated | Notice line |
| **Open tour website ↗**, **GitHub Pages settings ↗**, **Open GitHub repository ↗** | After publish | Links | — | — |
| **Project backup · push saved authoring versions** ▸ **Push destination**, **Push saved versions** | GitHub in use; collapsed | Pushes the *project's* history (`history:push`) | Project `.git` | Notice line |

**C. Tour history → History** (`src/git-panel.tsx`)

| Control | What it does | Stored |
| --- | --- | --- |
| **Version author name**, **Version author email**, **Enable tour history** | `git init`, sets author, writes ignore rules | Project `.git`; `.spark-tour-history.json` `{enabled}` |
| **Version name**, **Save version** | Copies referenced files into the project and commits (`saveVersion` in `desktop/git.cjs`) | Project `.git`; `config/version-control.json` |
| Version list, **Review changes**, **Restore selected version…** → **Restore version** / **Keep current tour** | Compare and restore as a new commit | Project `.git` |
| **Repository & remote setup** ▸ **New GitHub repository ↗**, **New GitLab repository ↗**, **Remote name**, **Repository URL**, **Add remote** / **Edit remote** / **Update remote** / **Cancel editing**, a `git push -u 'origin' 'main'` line to copy, author fields again, **Save author**, **Choose git.exe…**, **Disable tour history** | Hand-managed Git remotes | Project `.git/config`; `<userData>/git-settings.json` |
| **Hosting size** ▸ | The same estimate a fourth time | — |

**D. Tour settings → Delivery** (`src/editor.tsx`)

| Control | What it does | Stored |
| --- | --- | --- |
| **Splat asset base URL** | `hosting.assetBaseUrl`; `./` or an HTTPS address ending in `/` | `config/hosting.json` in the project; copied into every export and website |
| **Collision asset base URL** | `hosting.collisionBaseUrl` | Same |
| **{scene} · URL override**, one per scene | `hosting.sceneUrls[id]` | Same |
| **Validate project** | Same as Tools → Validate project | — |
| Estimated website size | Same estimate | — |
| Project folder: … | Read-only path | — |

### 2.3 What is stored where today

| Where | File | Holds | Travels with the project? |
| --- | --- | --- | --- |
| Project | `config/tour.json`, `config/hosting.json` | The tour; where splat and collision files load from | Yes, and into every export |
| Project, private | `.spark-tour-publish.json` | `mode`, `destination` (absolute path of the website folder), `repository`, `branch`, `pushToGithub`, `portable`, `omitSplats`, `last` {status, url, commit, error, batches}. Read through `preferences()` (`desktop/site-publish.cjs` line 4); written only by `savePreferences` at the end of `publish` (line 59; this includes a publish whose upload failed after the folder was updated) and by `site:status` | With a folder copy or Save As (`project:save` copies the whole folder, `desktop/main.cjs` line 106). **Not** through the project's Git history or its GitHub backup: it is in the ignore list (`ignoreBlock`, `desktop/git.cjs` line 6). Never exported or served (`privateStateFile` in `desktop/server.cjs`, `privatePath` in `desktop/git-network.cjs`) |
| Project, private | `.spark-tour-history.json` | `{enabled}` for project history | As above |
| Project | `.git`, `config/version-control.json` | Project history and its file list | `.git` with a folder copy; the manifest with history |
| Website folder | The site, `.git` (website history, GitHub remote, upstream, resumable upload state in `.git/spark-tour-uploads/`), `config/site-publication.json` (format `spark-tour-site`, managed file list, source commit and snapshot hash, Studio version), `Launch Tour.exe` (ignored by Git) | Everything about the published site | It is a separate folder; nothing moves it with the project |
| This computer | `<userData>/git-settings.json` | Path of `git.exe` when chosen by hand | No |
| This computer | `<userData>/site-staging/publish-*` | Staging for a prepared website | No |
| This Windows user | GitHub CLI credential store | GitHub sign-in | No |
| Main process memory | `publicationFolders` (`desktop/main.cjs` line 122) | Folders picked this session; `site:prepare` and `site:folder-state` refuse any other path except the saved one | No |

### 2.4 Main-process flow for a tracked publish

`site:prepare` (`desktop/main.cjs` line 134) → `publisher().prepare` (`desktop/site-publish.cjs` line 61):

1. Check Git, mode and branch name; `destinationState` (line 21) validates the folder.
2. With GitHub: check sign-in, push permission, Pages permission and Pages source.
3. `estimateWebsite`: missing files, 1 GB Pages limit.
4. `exportTour` into `<userData>/site-staging/publish-*/site`, then re-inventory the result.
5. Start a Git repository in staging, fetch the website folder's history into it, fetch the online branch, refuse if the online branch is ahead or holds another site.
6. Build the commit on top of the previous one; `auditUpload` (private files, credentials, 100 MiB files).
7. Return the review.

`site:publish` (line 135) → `publisher().publish` (line 95): re-validate the folder, fetch the commit from staging into the folder, switch branch if needed, update the working files, copy the launcher, push in resumable batches (`desktop/git-batches.cjs`), enable Pages, write `.spark-tour-publish.json`, remove staging. No force push anywhere.

### 2.5 Errors a person can meet today

Every error reaches the screen as `String(error)` through `run` in `src/git-panel.tsx` (line 10), in a line at the bottom edge of the dialog, prefixed by Electron: `Error: Error invoking remote method 'site:prepare': Error: …` (capture, `current/controls.json`).

| Cause | Text today (`desktop/site-publish.cjs` unless noted) |
| --- | --- |
| Folder has other files | Choose an empty folder or a Git-tracked tour website. |
| Folder inside the project | Choose a publishing folder separate from the authoring project. |
| Empty folder inside another repository | Choose a publishing folder outside an existing parent Git repository. |
| Folder gone | ENOENT: no such file or directory, realpath '…' |
| Website files edited by hand | The published folder has local edits. Commit or undo them with your Git client before publishing again. |
| Online copy is ahead | The website has newer remote versions. Fetch and merge them in the published folder before publishing. |
| Online branch holds something else | This branch contains another site. Choose a different website branch. |
| Unrelated file in the way | Publishing would overwrite an unrelated file: … |
| Over 1 GB for Pages | This tour is too large for GitHub Pages (1 GB). Choose local publishing or use a separate asset host. |
| File over 100 MiB | GitHub cannot accept this website file above 100 MiB: … |
| Missing files | Relink missing assets before publishing: … |
| No permission | You need permission to push to this GitHub repository. / … to manage GitHub Pages in this repository. |
| Pages set up differently | This repository already publishes Pages from a different source. … |
| Editing during prepare | The tour changed during preparation. Prepare the website again. / The local website changed. Prepare it again. |
| Upload interrupted | Saved locally · upload interrupted … Prepare and publish again to resume the upload. |
| Export into a used folder | Choose an empty export folder. (`desktop/export.cjs` line 42) |

### 2.6 Two findings that the redesign relies on

**"Leave local splats out" changes nothing in tracked publishing when it is allowed.** `exportTour` copies a splat only when its resolved address is not remote (`if(!omitSplats&&!remote(ref))`, `desktop/export.cjs`). `prepare` accepts `omitSplats` only when every splat already resolves to HTTPS. So with the box ticked and accepted, nothing local would have been copied anyway; the box only turns a mixed setup into an error. Leaving hosted files out is already automatic.

**The publisher already continues an online history from an empty folder.** In `prepare`, when the local folder has no history but the online branch does, the new commit is built on the online head (`if(!base){base=remoteBase;oldFiles=remoteFiles;}`), and `publish` brings the whole history into the new folder. Probe result 4 confirms it: three versions online, three in the new folder, no force push.

### 2.7 Tests and checks that cover publishing today

- `tests/publishing.test.mjs` (16 tests): preferences parsing, sign-in, GitHub client, push audit, Pages review and update, preflight limits, changed project and conflicting remote, privacy of preferences, local history, protection of other folders and files, branches, Git-only upload, resumable upload.
- `tests/git.test.mjs` (7), `tests/git-batches.test.mjs` (1): project history, remotes, size estimate, privacy.
- `tests/sharing.test.mjs`: the launcher's network sharing.
- `scripts/github-editor-check.mjs`, `scripts/git-editor-check.mjs`: the dialogs driven through Electron. Windows only as written (`channel:'msedge'`). They select controls by today's labels.
- `scripts/remote-rad-export-check.mjs`: export with hosted splats.
- Baseline on this machine: the four test files above pass, 26 passed and 1 skipped.

Not covered anywhere: a missing or moved website folder, a new empty folder against an existing online repository, a project copied to another computer.

---

## 3. Answers to the owner's questions

**Can the Git/export folder path be changed after the first publish?**
Yes, but it does not look like it. **Choose website folder…** stays enabled and accepts an empty folder or an existing tour website; the path box beside it is read-only (`readOnly value={destination}`, `src/git-online.tsx` line 26), so the path cannot be typed, pasted or cleared, and nothing says the button also *changes* the folder. The new choice is saved only when the next publish succeeds. There is no Move: choosing an empty folder starts the local history again unless a GitHub repository is attached, in which case the history is downloaded from GitHub (probe results 4 and 7). The untracked export has no stored path at all and refuses a folder it wrote before (probe result 8).

**Where is it stored?**
As an absolute path in `destination` inside `.spark-tour-publish.json` in the project folder (2.3). The link to GitHub is stored twice: `repository` in that file and the remote in the website folder's `.git/config`.

**What happens if the folder is moved or deleted, or the project is copied to a computer where the path does not exist?**
The panel opens looking normal, with the stale path in the read-only box (`current/15-folder-missing-on-open.png`); the failed folder check is swallowed (`try{…getPublicationFolderState…}catch{}` in `src/git-online.tsx` line 13). **Prepare website** is enabled and answers:

> Error: Error invoking remote method 'site:prepare': Error: ENOENT: no such file or directory, realpath '…/Harbour tour website'

(`current/16-folder-missing-after-prepare.png`, probe result 2). **Open website folder** does nothing visible. **Check publication** still works because it only needs the repository name.

If only the *project* moves, nothing breaks: the path is absolute and the website folder is elsewhere. If the project arrives on another computer by folder copy, the file comes along with the dead path. If it arrives through its GitHub backup, the file is not there (it is ignored by Git) and the panel starts as if the tour had never been published.

**Can an existing online GitHub repository be re-linked from a fresh machine and updated without losing its history?**
Yes, and it works well, but only for someone who already knows the recipe: choose the same publishing option, choose an **empty** folder, type the same `owner/name`, keep the same branch, then Prepare and Publish. Studio then builds on the online history and downloads all of it into the new folder (probe result 4; 2.6). Nothing in the UI says so; the folder box asks for "an empty folder or an existing published website" with no hint that an empty folder reconnects.

**What recovery exists today?**

| Situation | Recovery today |
| --- | --- |
| Folder moved | Choose website folder… and pick it in its new place. Works (probe result 3). Not signposted |
| Folder deleted, tour on GitHub | Choose an empty folder; the history comes back from GitHub. Works. Not signposted |
| Folder deleted, local only | Choose an empty folder; earlier versions are gone |
| New computer | As "deleted", after signing in again |
| Online copy is ahead (published from another computer) | None in Studio. "Fetch and merge them in the published folder" needs a Git client (`current/17-remote-ahead-after-prepare.png`, probe result 5) |
| Website files edited by hand | None in Studio. "Commit or undo them with your Git client" |
| A bad publish | None in Studio. Restore an older *project* version, if one was saved at the right moment, and publish again |

---

## 4. Problems

### 4.1 Clutter

Counts are of what a person can act on, from the running app (`current/controls.json`), at the default 1550 × 1000 window.

| State of today's panel | Buttons | Tabs | Option tiles | Fields | Checkboxes | Links | Collapsed sections | Total | Words | Height in screens |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Untracked folder (the default) | 3 | 2 | 3 | 1 | 1 | 0 | 0 | 10 | 102 | 1 |
| Local Git folder | 4 | 2 | 3 | 3 | 2 | 0 | 0 | 14 | 126 | 1 |
| GitHub Pages, before publishing | 7 | 2 | 3 | 7 | 1 | 0 | 2 | **22** | 173 | 1.85 |
| GitHub Pages, review | 9 | 2 | 3 | 7 | 1 | 1 | 2 | **25** | 244 | 2.45 |
| GitHub Pages, published | 9 | 2 | 3 | 7 | 1 | 2 | 2 | **26** | 194 | 2.31 |

The GitHub Pages rows are counted with **New repository** open, as a first-time publisher must open it; with it closed the first of them is 18. The Export dialog adds 4 controls before this panel is reached from the top bar, Tour history adds 8 to 20 in the other tab, and the Delivery tab 8.

A first-time publisher to GitHub Pages faces these decisions, most of which have one right answer:

1. Which of three options (the default is the one that does *not* put the tour online).
2. Where the website folder goes.
3. The branch name.
4. Asset delivery.
5. Whether to leave local splats out.
6. Repository owner.
7. Repository name.
8. Public or private.
9. Whether to create a repository or type one.
10. Whether the review is right.

Other clutter: the size estimate appears in four places (A, B, C, D); author name and email appear twice in C; **Choose git.exe…** appears three times; the published state keeps every setup control on screen; the panel's own Refresh button refreshes project history, not publishing.

### 4.2 Flow

The order a person must act in, against where the panel puts things:

| Must happen | Where it is |
| --- | --- |
| 1. Choose GitHub Pages | Top |
| 2. Sign in | Second card, below folder, branch and delivery, which are asked first |
| 3. Create the repository | Inside a collapsed section in the second card |
| 4. (Repository field fills in) | Third card |
| 5. Choose the folder | Back up in the first card |
| 6. Prepare website | Fourth card, below the fold. Disabled with no reason given until folder, branch, sign-in and repository are all present |
| 7. Read the review, publish | Appears under the button; the panel scrolls it into view |
| 8. Check publication, repeatedly | In the result card. Nothing checks by itself |

The path a first-timer takes, counted: Export tour → Publishing options → choose Pages → Choose website folder… → pick a folder → Sign in → enter the code in the browser → open New repository → check three fields → Create → scroll → Prepare website → Publish locally & push → Check publication. Thirteen actions.

An update repeats Prepare website → wait → read the review → Publish → wait → Check publication, although nothing about the destination has changed.

Other flow problems:

- The top bar's main button is **Export tour**, whose default makes an offline copy. Putting the tour online is a secondary button inside that dialog, or a Tools menu item.
- Publishing and project history are tabs of one dialog with two titles ("Share this tour" / "Tour history"), but they are different jobs. The project backup sits in the publishing tab; the size estimate sits in the history tab.
- Where splat files are hosted is in a third place (Tour settings → Delivery), yet it decides what publishing uploads.
- Messages appear in a strip at the bottom edge, away from the button that caused them (`current/16-folder-missing-after-prepare.png`).
- The option chosen in dialog A (Portable or Referenced) is not carried into B, which has its own copy of the same control with the other default.

### 4.3 Dead ends

| Dead end | Evidence |
| --- | --- |
| Website folder missing: no state for it, raw error | Probe 2; `current/15`, `current/16` |
| Online copy ahead: needs a Git client | Probe 5; `current/17` |
| Website files edited by hand: needs a Git client | `destinationState`, "The published folder has local edits." |
| Updating an untracked export: must be a new empty folder each time | Probe 8 |
| A bad publish: no way back | No code path |
| "Is my tour current?": no way to tell | `last` records the last result only |
| Git not installed: both tracked options stop at a notice | `current/04`, notice in `GitOnline` |
| Prepare website disabled without a reason | The button's `disabled` condition in `src/git-online.tsx` needs a folder, a branch, and (with GitHub) a sign-in and a repository; nothing on screen says which is missing |

### 4.4 States that cannot be recovered without help

- **Local-only website folder deleted**: its earlier versions are gone. Nothing warns that the only copy of the history is in that folder.
- **Save As keeps the publishing link** (`project:save` copies `.spark-tour-publish.json`). A copy made to start a second tour publishes over the first one's website with no warning.
- **The project restored from its GitHub backup** has no record of where it was published.

### 4.5 Wording that assumes Git knowledge

On screen today: "untracked folder", "local Git folder", "push", "Website branch", "gh-pages", "repository", "remote", "Remote name", "origin", "Push destination", "authoring versions", "Git commits", "Fetch and merge", "Commit or undo them with your Git client", "linked worktree", "Detached HEAD", `git push -u 'origin' 'main'`, "LFS", "asset delivery", "retain hosted URLs", "splat asset base URL", "URL override", "resumable batches", "Pages", "Pages source".

---

## 5. Redesign

Open `mockup.html` and use the list on the left; every state below is in it. The panel is 600 px wide (today's ordinary dialogs are 580 px; today's publishing dialog is 1060 px). Colours, type, spacing and surfaces are copied from `src/style.css`, `src/git-online.css` and `src/icons.css`; the icons are the ones already in `src/material-symbols.ts`.

| | |
| --- | --- |
| ![Changes not online](redesign/changes.jpg) | ![Folder missing](redesign/foldermissing.jpg) |
| ![First time, signed in](redesign/ready.jpg) | ![Earlier versions](redesign/undo.jpg) |

### 5.1 Principles

1. **Say where the tour stands, then offer the one thing to do.** Every state has a headline, one supporting sentence, at most one main button.
2. **Ask only what Studio cannot work out.** The first publish asks who you are on GitHub and lets you check the name in the link. Everything else has one right answer.
3. **Nothing online is ever removed or overwritten without a version being kept.** Studio never force-pushes, never deletes a folder, never deletes an online tour.
4. **Replace, do not add.** Each new piece takes the place of something listed in 5.9.
5. **Plain words.** Git terms appear only under Details → Technical details.

### 5.2 Information architecture

| Place | Holds | Replaces |
| --- | --- | --- |
| Top bar **Publish** button (main button; dot = changes not online, tick = up to date) | Opens the panel | **Export tour** button |
| **Publish** panel | Status, the main action, Earlier versions, Details | Dialog B, dialog A's **Publishing options**, tab D |
| File → **Export offline copy…** | Folder picker, then a complete copy with the Windows launcher. No dialog | Dialog A; the "Export an untracked folder" option |
| Tools → **Publish tour** | Opens the panel | Same item |
| Tools → **Tour history** | Project versions; **Online backup of the project** | Tab C; "Project backup" in B |
| Help → **Publishing help** | Shortened text | "Distribution instructions" |
| Removed | Tools → Hosting & delivery; Tour settings → Delivery tab | — |

Inside the panel:

- **Headline block**: icon, headline, one sentence.
- **Link row** (once a web address exists): the address, **Copy link**.
- **Actions**: one main button, at most two others.
- **Earlier versions** (collapsed): each publish with its date and the project version it came from; **Put back online**.
- **Details** (collapsed): Published with · GitHub account · Website folder on this computer (**Open folder**, **Move…**) · Size · Scene files (**Host them somewhere else…**) · **Publish somewhere else…** · **Stop publishing from this project…** · **Technical details** (repository, branch, version ID, Git).

### 5.3 What becomes automatic

| Was a control | Now |
| --- | --- |
| Local website folder | A folder next to the project, named `<project folder> website`. If that name is taken by something else, ` (2)`, ` (3)`. If the project's parent folder cannot be written, `Documents\3DGS Perspectives\<tour name> website`. Changeable under Details |
| Website branch | `gh-pages` for GitHub Pages, `main` for a website folder. A tour that was published on another branch keeps it |
| Create repository; owner; name | Created on first publish from **Name in the web address**. `name` goes to the signed-in account; `organisation/name` goes to an organisation |
| Repository visibility | Public for GitHub Pages (decision D4). Private for a GitHub copy of a website folder |
| Website asset delivery | Publishing always includes local files and keeps hosted addresses. Export offline copy always includes everything |
| Leave local splats out | A scene file with a web address is not uploaded. Already how the exporter behaves (2.6) |
| Prepare website → review → Publish | One step. The review's facts move to the progress list and Details |
| Check publication | Studio checks until the tour is live, and again whenever the panel opens |
| Refresh connection; Refresh | On opening the panel, on returning to the Studio window, after sign-in |
| Finding Git after installing it | Re-checked on returning to the Studio window |
| Continuing an interrupted upload | **Continue upload** picks up where it stopped; the batches are already resumable |

### 5.4 One flow per job

**Put this tour online for the first time**

1. Press **Publish** in the top bar. The panel shows "Put this tour online" with **GitHub Pages** chosen and the size ("About 412 MB").
2. **Sign in to GitHub**. The code appears; the browser opens. Studio notices when it is done.
3. Check **Name in the web address** (filled in from the tour title). Under it: "Your link will be https://…", checked against GitHub as it is typed.
4. **Publish**. Progress list: Checking the tour → Building the website → Uploading → Waiting for GitHub to put it online → Checking the live tour.
5. "Online and up to date", with the link.

Decisions: one that may be accepted as it stands (the name). Actions: three and a sign-in.

If the size is over a method's limit, its tile says so before anything starts ("Too large for this: 1.4 GB of 1 GB.") and the other method is chosen instead. (The tile variant is specified in 6.2 but not drawn in the mockup; the mockup shows the same problem as a failure state.)

**Update what is online**

1. The top bar button shows a dot. Open the panel: "You have changes that are not online. Visitors still see the version from 28 Nov 2026, 09:32."
2. **Publish changes**. Same progress list. No confirmation.

**See whether what is online matches my project**

Open the panel, or look at the top-bar button. Studio compares the project with what it last published (5.7) and reads the live tour's publishing record from its address. The answer is the headline: "Online and up to date", "You have changes that are not online", "An earlier version is online", "The tour online was updated from somewhere else", or "Uploaded, but not showing yet".

**Undo a bad publish**

1. **Earlier versions** → **Put back online** on the version wanted.
2. Confirm: "Visitors will see the tour as it was on … Your project is not changed, and today's version stays in this list."
3. Afterwards: "An earlier version is online", with **Publish my project** to go forward again, and a pointer to Tools → Tour history to take the project back as well.

**I moved the project, moved the folder, or changed computers**

| What happened | What the author sees | To do |
| --- | --- | --- |
| Project folder moved, website folder not | Nothing. The website folder is remembered on this computer by the tour's publishing ID, not by where the project is | — |
| Project and website folder moved together | Nothing. Studio looks next to the project and recognises the folder by its ID | — |
| Website folder moved somewhere else | "Studio can't find this tour's website folder" | **I moved it. Find it…** → choose it → "Found it" → **Use this folder** |
| Website folder deleted | The same state | **Download it again** (GitHub methods) |
| Project copied to another computer | "Online, but not set up on this computer" | **Set up this computer** |
| Project restored from its GitHub backup, or an exported folder reopened (no publishing record) | "Put this tour online", with "Already online? Connect this project to it." | Paste the tour's link → "Found 'Harbour tour'" → **Connect** |
| Project copied with Save As while the original still exists | On the copy's first publish: "This project is a copy of one that publishes to …" | **Keep publishing there** / **Publish somewhere new** |
| Want the folder on another drive | Details → **Move…** | Choose the place → **Move** |

**Publish somewhere else**

Details → **Publish somewhere else…** shows the first-time chooser again with "The tour stays online at … until you remove it there. Studio will stop updating it." A project publishes to one place at a time (decision D6). Places used before are listed under the chooser with **Switch back**.

### 5.5 States

For each: what the panel shows, the main action, and the way out. Mockup state names are in brackets; rows without a name are not drawn and use the same layout as their neighbours.

| State | Shows | Main action | Other actions and recovery |
| --- | --- | --- | --- |
| Never published [`never`, `code`, `ready`, `never-own`] | "Put this tour online"; the two methods; the chosen method's few fields | **Sign in to GitHub**, then **Publish** (or **Create website folder**) | "Already online? Connect this project to it." · "Need a copy to hand over …? Use File → Export offline copy." |
| Name already used [`taken`] | "… already has a tour published from Studio: 'Harbour tour', last updated …" | **Connect to that tour** | Type a different name. If the address holds something that is not a tour: "… already has something else. Choose another name." and no button |
| Publishing [`progress`] | "Publishing…"; five steps with ticks, the upload with size and bar | — | **Stop**. Safe at every step: nothing online changes until the upload has finished |
| Published and in sync [`synced`] | "Online and up to date. Published today at 14:10. Visitors see the same tour you have here." Link | **Open tour** | "Nothing new to publish." Earlier versions, Details |
| Local changes not yet published [`changes`] | "You have changes that are not online. Visitors still see the version from …" Link | **Publish changes** | **Open tour** |
| An earlier version was put back [`undone`] | "An earlier version is online. … Your project has newer changes that are not online." | **Publish my project** | Tools → Tour history to take the project back |
| Failed: upload interrupted or stopped [`failed-upload`] | "The upload did not finish. 212 of 412 MB were sent … The tour online has not changed." | **Continue upload** | **Not now** returns to "changes". "What went wrong" holds the technical text |
| Failed: files missing [`failed-missing`] | "2 files this tour needs are missing. Nothing was published." The files, scene name first | **Check again** | Put the files back or choose them again in the scene |
| Failed: too large for the method [`failed-size`] | "This tour is too large for GitHub Pages. It is 1.4 GB. GitHub Pages allows 1 GB in total and 100 MB for one file." The largest files | **Publish somewhere else…** | **Host the scene files somewhere else…** |
| Failed: uploaded but not live [`failed-pages`] | "Uploaded, but not showing yet. … Studio keeps checking." GitHub's own message when there is one | **GitHub settings for this tour ↗** | **Check again**. Clears itself when the live check passes |
| Failed: GitHub could not build the site | "GitHub could not put the new version online." GitHub's message | **Publish again** | **GitHub settings for this tour ↗** |
| Failed: no permission, or the online place is gone | "Your GitHub account (name) is not allowed to change …" / "Studio can't find … on GitHub any more." | **Sign in with a different account** | **Publish somewhere else…** |
| Failed: not enough disk space | "There is not enough free space on D: to build the website (about 830 MB needed)." | **Move the website folder…** | Free space and **Try again** |
| Website folder changed by hand [`outside`] | "The website folder was changed outside Studio. Publishing replaces the changed files. Studio first keeps them as an earlier version, so you can get them back." The files | **Keep a copy and publish** | **Open website folder**, **Cancel** |
| Git not installed [`nogit`] | "Publishing needs Git for Windows. A free tool Studio uses to upload tours and keep earlier versions." | **Get Git for Windows ↗** | **Check again**; "Already installed somewhere unusual? Choose git.exe…" |
| Destination folder missing or moved [`foldermissing`, `found`] | "Studio can't find this tour's website folder. It was at … The tour online is not affected." | **Download it again** | **I moved it. Find it…** · "Use a different place…". For a folder-only tour with no GitHub copy the main action is **Find it…** and the other is **Start a new website folder**, with "Earlier versions were kept only in the old folder." |
| Remote has changes this machine does not have [`remoteahead`, `replace`] | "The tour online was updated from somewhere else. A newer version was published on 1 Dec 2026 at 18:20, not from this computer. Your project here does not include those changes." | **Publish my version…** → confirmation → publish | **Leave it as it is**. The other version stays in Earlier versions either way |
| Credentials missing [`signedout`] | "Sign in to GitHub to publish. Last published from here on … Studio can't check for changes until you sign in." | **Sign in to GitHub** | **Open tour** still works |
| Project opened on a new computer [`newcomputer`, `relink`] | "Online, but not set up on this computer." The folder it will use and the download size | **Set up this computer** | **Publish somewhere else…** · "Use a different place…". Nothing online changes until the next publish |
| No publishing record, tour already online [`connect`, `connect-found`] | "Connect to a tour that is already online"; one field for the link; then what was found | **Find it**, then **Connect** | **Back** |

Transitions:

```
never ──Sign in──▶ ready ──Publish──▶ publishing ──▶ in sync ◀──────────────┐
                                          │              │ edit or save      │
                                          ▼              ▼                   │
                                   failed (by cause)   changes ──Publish changes──▶ publishing
                                          │ fix / Continue / Try again              │
                                          └────────────────────────────────────────┘
in sync / changes ──folder not found──▶ folder missing ──Download again / Find it──▶ changes
in sync / changes ──online head unknown here──▶ updated elsewhere ──Publish my version──▶ publishing
in sync ──Put back online──▶ publishing ──▶ earlier version online ──Publish my project──▶ publishing
record present, no folder on this computer ──▶ new computer ──Set up this computer──▶ changes
any ──sign-in lost──▶ sign-in needed ──Sign in──▶ (state before)
```

### 5.6 The website folder as a first-class thing

**How Studio finds the folder.** Each published tour gets a random publishing ID when it is first published. The ID is written into the website folder's `config/site-publication.json` and into the project's publishing record. On opening the panel, and before every operation, Studio looks in this order and takes the first folder that exists and carries this tour's ID:

1. The folder this computer last used for this ID (kept in the Studio profile on this computer).
2. The path recorded by an older Studio version in the project (`destination`), then the folder next to the project named `<project folder> website`.
3. Nothing found: "folder missing" if this computer has used a folder for this tour before; otherwise "not set up on this computer".

A folder found by rule 2 is adopted silently and remembered. A path recorded on one computer is never created or written on another; it is only looked at.

**Find a moved folder** (**I moved it. Find it…**; also **Use a different place…** when the chosen place already holds this tour)

| Checked | Refused with |
| --- | --- |
| The folder exists and can be read | "Studio can't open that folder." |
| It is not inside the project folder, and the project is not inside it | "The website folder can't be inside the project folder, or the other way round. Choose a different place." |
| It is a website folder made by Studio (its own Git folder at its top level, with a tour publishing record) | "That folder has other files in it. Choose the folder Studio made for this tour, or an empty folder." |
| Its publishing ID is this tour's | "That folder is the website for a different tour ('Museum')." |
| It is not a linked Git worktree | "That folder is a linked Git worktree, which Studio can't publish into. Choose a different place." |

Nothing is copied or changed. On success the panel shows "Found it" with the place and the number of earlier versions present, and **Use this folder** records it.

**Move the folder** (Details → **Move…**)

1. Validate before the **Move** button is enabled: the source resolves and has no publish in progress; the new place is empty or does not exist; it is not inside the project or the other way round; it is not inside a folder Git already tracks; the drive has room for the folder plus a tenth. The panel shows From, To, Space needed and the free space.
2. Copy: on the same drive, rename the folder. Otherwise write `MOVE_INCOMPLETE.txt` in the new place, copy everything including the Git folder, then remove that file.
3. Verify: the newest version ID is the same in both; the number of versions is the same; the working files are identical by path and size; Git reports no changed files in the copy.
4. Switch: record the new place for this computer (one atomic write).
5. The old folder is left untouched. The panel says where it still is, with **Show old folder**. Studio never deletes it.

If any step fails, the record still points at the old folder. A new place that still contains `MOVE_INCOMPLETE.txt` and was created by this run is removed; nothing else is.

**Re-link an online tour** (one operation behind **Set up this computer**, **Download it again** and **Connect**)

1. Work out where the tour is: from the project's publishing record, or from the pasted link (`https://owner.github.io/name/`, `https://github.com/owner/name`, or `owner/name`). A custom domain cannot be traced back to GitHub; the panel asks for the GitHub address instead.
2. Sign in if needed. Check that this account may upload there (and, for GitHub Pages, manage Pages).
3. Read the online tour's publishing record. Refuse if the address holds something that is not a tour from Studio: "… has something else in it."
4. Compare IDs. Same as the project's: continue without a question. The project has none: show title, last published date and number of versions, then **Connect**. Different: "This is a different tour ('Museum'). If you connect, publishing from this project will replace it. Its versions are kept." with **Back** as the main button and **Connect anyway** beside it.
5. Choose the folder: the one next to the project. If it already holds this tour, adopt it and skip the download. Otherwise it must be empty or not exist. Show the download size (from GitHub) before starting.
6. Download the published branch into the folder. Only reads from GitHub.
7. Record the link in the project and the folder for this computer.

Nothing online changes. The first publish afterwards adds a version on top of the online history, as today's code already does (2.6).

**What is never overwritten without a confirmation**

| Thing | Rule |
| --- | --- |
| A version online that this computer did not publish | Confirmation "Publish your version over the one from …?"; the other version stays in Earlier versions |
| Files in the website folder changed by hand | Confirmation; they are first saved as a version |
| A file in the website folder that Studio did not put there, where the tour needs to write | Never overwritten. "The website folder has a file Studio did not put there, in a spot the tour needs: … Move or rename it, then publish again." |
| A different tour at the chosen address | Never by accident: the name check and Connect both name the other tour first |
| Any folder | Never deleted by Studio |
| Online history | Never rewritten; no force push |

### 5.7 How "up to date" is decided

At each publish Studio records a fingerprint: a hash of the tour and hosting data plus the list of every local file the tour uses, by path and size. It is stored in the project's publishing record and, without anything machine-specific, in the website's `config/site-publication.json`.

- **Project against last publish**: recompute from the editor's current tour (unsaved edits count). Different, or any used file modified after the publish time: "changes not online". This errs towards "changes"; publishing then simply finds nothing new and makes no version (today's `tree===…` check in `prepare`).
- **Last publish against the live tour**: fetch `config/site-publication.json` from the tour's address and compare its revision with the recorded one. Same: live. Older: "Uploaded, but not showing yet". Unknown here: "updated from somewhere else". This works for any method that has an address, with no sign-in.
- **This computer against GitHub** (GitHub methods, signed in): the online newest version ID against the folder's.

Offline, the panel shows the last known state and "Studio can't check the live tour right now."

### 5.8 Methods

Today's three options are two destinations and one copy:

| Today | Becomes |
| --- | --- |
| Publish locally and push to GitHub Pages | Method **GitHub Pages** |
| Publish to a local Git folder (with or without "Push published versions to GitHub") | Method **My own web host**: Studio keeps a website folder; an optional address lets Studio check what is online; Details has **Copy on GitHub** for a server that pulls updates |
| Export an untracked folder | Not a method. File → **Export offline copy…** |

A method is a module the panel talks to through one contract. The panel's shape (headline, link row, actions, Earlier versions, Details) does not change when a method is added; the method supplies its name, one line of description, its limits, and at most three setup fields.

| A method must provide | Purpose | GitHub Pages today |
| --- | --- | --- |
| `describe()` | Name, description, limits (total size, largest file), whether it needs sign-in, whether it has a web address | 1 GB, 100 MiB, yes, yes |
| `setup` fields (0 to 3) and `checkSetup(values)` | The few things only the author knows; a live check with a plain result | Name in the web address → free / holds this tour / holds something else |
| `status(record)` | Without changing anything: reachable, signed in, online newest version, ahead or not | `gh` auth state, `ls-remote` |
| `preflight(tour, record)` | Everything that can be known before building: requirements, missing files, limits, permission. Returns problems by code (6.5) | `estimateWebsite`, permissions, Pages source |
| `upload(site, record, progress, signal)` | Send the built site; report bytes; resumable; stops on `signal` | Batched push |
| `verify(record)` | Is the new version what visitors get? live / pending / failed, with the service's message | Live publishing record, Pages build |
| `versions(record)` and `rollback(record, version)` | List earlier versions; put one back as the newest | Website history; a new version with the old content |
| `attach(address)` | Re-link an existing online tour on this computer | 5.6 |
| `forget(record)` | Stop publishing; changes nothing online | — |

Shared by all methods and not theirs to reimplement: building the site (`exportTour`), the fingerprint, the publishing record, the progress list, the wording, the confirmations.

**The place for Cloudflare Pages + R2 (issue #2).** A third tile in the same chooser (the mockup's checkbox on the left shows it). Its `preflight` would split files over Pages' per-file limit to R2 and fail on the file count; `upload` would send R2 objects first, then the Pages deployment; `verify` would read the live publishing record from the Pages address and make a range request to the R2 host from that origin; `rollback` would redeploy an earlier deployment against its versioned R2 prefix. Its setup is an account sign-in and a name, the same shape as GitHub Pages. The "Host the scene files somewhere else" screen (5.9) is the manual form of what that method will do by itself; when the method exists, that screen is not shown for it.

### 5.9 Every control removed, and why that is safe

| Removed | Why it is safe |
| --- | --- |
| **Export tour** dialog and its **Asset delivery** select | Its two jobs go to the two places built for them: an offline copy is always complete (today's default, Portable); hosting it yourself is the My own web host method, which also updates in place instead of demanding an empty folder each time |
| **Omit local splats; I will upload them separately** | In an untracked export this produced a site whose scenes did not load until `config/hosting.json` was edited by hand. The supported way is to give the address in Studio first; then the files are left out automatically |
| **Publishing options** button | The panel is the top-bar button now |
| Option tile **Export an untracked folder** | File → Export offline copy… |
| **Local website folder** + **Choose website folder…** in the main flow | Automatic place; **Open folder**, **Move…** and Find stay under Details and in the missing-folder state. Existing folders are kept where they are |
| **Website branch** | No visitor ever sees it. New tours use `gh-pages` / `main`; a tour published on another branch keeps it from its record, and re-linking reads it from GitHub |
| **Push published versions to GitHub** checkbox in the main flow | Details → **Copy on GitHub** for the My own web host method; existing tours keep their setting |
| **Website asset delivery** select (in B) | "Download hosted assets too" made the *website* carry copies of files that are already online. Tours that had it on keep doing so (7.3); it cannot be switched on for a new tour. An offline copy is the way to get everything in one folder |
| **Leave local splats out; use configured HTTPS asset URLs** | No effect when accepted (2.6) |
| **Refresh connection**, panel **Refresh** | Automatic (5.3) |
| **Sign out** in the main flow | Details → GitHub account → **Sign out** |
| **New repository** ▸ owner, name, visibility, **Create … repository** | One field, **Name in the web address**; created on Publish. Organisation: type `organisation/name`. Private: see decision D4 |
| **GitHub repository** text field | Filled by the name field, or by Connect for an existing tour. Shown read-only under Details |
| **Prepare website**, the review, **Publish locally & push to GitHub**, **Discard prepared website** | One **Publish** / **Publish changes**. The review's facts are in the progress list and Details. Public exposure is stated on the first-publish screen. The checks the review existed for (wrong folder, wrong branch, another site) are now refusals or named confirmations |
| **Check publication** | Automatic; **Check again** appears only in the "not showing yet" state |
| **GitHub Pages settings ↗** in the normal state | Shown only when GitHub needs a setting changed |
| **Project backup · push saved authoring versions** in the publishing tab | Moves to Tour history as **Online backup of the project** |
| Tour settings → **Delivery** tab; Tools → Hosting & delivery | **Splat asset base URL**, **Collision asset base URL** and the per-scene overrides become Details → Scene files → **Host them somewhere else…**: one address, checked on the spot, with the two rarer fields behind one collapsed row. The values still live in `config/hosting.json`, so existing projects and exported sites are unchanged. **Validate project** stays in the Tools menu. The size is in the panel. "Project folder" moves to the Tour tab |
| **Hosting size** section in Tour history | The size is in the Publish panel |
| In Tour history: **Repository & remote setup** (New GitHub / GitLab repository links, Remote name, Repository URL, Add / Edit / Update remote, the `git push` line, second author fields, Choose git.exe…) | **Online backup of the project** does the job for GitHub. Remotes that already exist keep working and are offered when there is more than one. Name on versions and turning history off move to that dialog's Details. See decision D5 |

### 5.10 Tour history (only what moves)

Tour history becomes its own dialog with one title. It keeps Save version, the version list, Compare and Restore. It gains **Online backup of the project** (today's "Project backup") and a Details row for the name on versions and turning history off. Its own redesign is out of scope here; the mockup state "Tour history (what moves here)" shows where things land.

### 5.11 Window sizes

The tallest states are 643 px (first time, own web host) and 756 px (Earlier versions open with a confirmation). At the Studio's minimum window (1050 × 700) the panel is limited to 88% of the height and scrolls inside itself, as today's dialogs do; `render-mockup.mjs` checks that the last line can be reached.

---

## 6. Wording

Rules: sentence case; a button says what happens; no "repository", "branch", "remote", "push", "commit", "fetch", "merge", "clone", "untracked", "asset", "splat", "URL" outside Technical details; "GitHub Pages" only as the name of the method. Dates as `2 Dec 2026, 14:10`; "today at 14:10" on the same day. Sizes in MB or GB with at most one decimal. `{…}` marks a value.

### 6.1 Entry points

| ID | Where | Text |
| --- | --- | --- |
| E1 | Top bar main button | Publish |
| E2 | Its tooltip, changes not online | Changes not online yet |
| E3 | Its tooltip, in sync | Online and up to date |
| E4 | File menu | Export offline copy… |
| E5 | Tools menu | Publish tour |
| E6 | Tools menu | Tour history |
| E7 | Help menu | Publishing help |
| E8 | Panel eyebrow | PUBLISH TOUR |
| E9 | Panel close button (label) | Close |

### 6.2 First time

| ID | Where | Text |
| --- | --- | --- |
| F1 | Headline | Put this tour online |
| F2 | Sentence | Choose where it goes. You can change this later. |
| F3 | Method 1 | **GitHub Pages** — Free. Studio uploads the tour and gives you a link. For tours up to 1 GB. |
| F4 | Method 2 | **My own web host** — Studio keeps a website folder ready on this computer. You upload it to your host. |
| F5 | Method over its limit | Too large for this: {size} of {limit}. |
| F6 | Before sign-in | First, sign in to GitHub. Your browser opens for this; Studio never sees your password. |
| F7 | Button | Sign in to GitHub |
| F8 | Beside it | Then check the link and publish. About {size}. |
| F9 | Code | Enter this code on the GitHub page that just opened: |
| F10 | Buttons | Copy code · Open the page again · Cancel |
| F11 | Waiting | Waiting for you to finish in the browser… |
| F12 | Signed in | Signed in to GitHub as **{account}** · Use a different account |
| F13 | Field | Name in the web address |
| F14 | Name is free | Your link will be {address} |
| F15 | Name holds this or another Studio tour | {address} already has a tour published from Studio: "{title}", last updated {date}. |
| F16 | Button for F15 | Connect to that tour |
| F17 | Beside it | or type a different name |
| F18 | Name holds something else | {address} already has something else. Choose another name. |
| F19 | Name is the account's home page | That name is your GitHub account's own page. Choose another name. |
| F20 | Name not allowed | Use letters, numbers, hyphens and full stops. |
| F21 | Main button | Publish |
| F22 | Beside it | About {size} |
| F23 | Under it | Anyone with the link will be able to see this tour and download its files. |
| F24 | Own host field 1 | Website folder on this computer · **Change…** |
| F25 | Own host field 2 | Web address where you will upload it (optional) |
| F26 | Its hint | With an address, Studio can tell you whether what is online matches your project. |
| F27 | Own host main button | Create website folder |
| F28 | Footer 1 | Already online? Connect this project to it. |
| F29 | Footer 2 | Need a copy to hand over or run without the internet? Use File → Export offline copy. |
| F30 | Copy of a published project | This project is a copy of one that publishes to {address}. Publishing from here would replace that tour. |
| F31 | Buttons for F30 | Publish somewhere new · Keep publishing there |

### 6.3 Publishing

| ID | Where | Text |
| --- | --- | --- |
| P1 | Headline | Publishing… |
| P2 | Sentence | Keep Studio open until this finishes. |
| P3 | Steps | Checking the tour · Building the website · Uploading · {sent} of {total} · Waiting for GitHub to put it online · Checking the live tour |
| P4 | Upload done | Uploaded · {total} |
| P5 | Own host steps | Checking the tour · Building the website · Updating the website folder |
| P6 | Button | Stop |
| P7 | Beside it | Stopping is safe. The tour online does not change until the upload has finished. |
| P8 | After the upload has finished | Finishing… |
| P9 | Nothing had changed | Nothing had changed, so no new version was made. |

### 6.4 Everyday states

| ID | Where | Text |
| --- | --- | --- |
| S1 | In sync, headline | Online and up to date |
| S2 | In sync, sentence | Published {when}. Visitors see the same tour you have here. |
| S3 | Buttons | Open tour · Copy link |
| S4 | Beside Open tour | Nothing new to publish. |
| S5 | Changes, headline | You have changes that are not online |
| S6 | Changes, sentence | Visitors still see the version from {date}. |
| S7 | Main button | Publish changes |
| S8 | Cannot check | Studio can't check the live tour right now. Showing what it knew {when}. |
| S9 | Own host in sync, headline | The website folder is up to date |
| S10 | Own host in sync, sentence | Updated {when}. Upload the folder to your host to put the changes online. |
| S11 | Own host, address behind | {address} still shows the version from {date}. |
| S12 | Own host, address current | {address} shows this version. |
| S13 | Own host buttons | Open website folder · Check the address again · Update website folder |
| S14 | Section | Earlier versions ({count}) |
| S15 | Version row | {date} — Project version "{name}" / Edits not saved as a project version / Changes made outside Studio / Put back from {date} |
| S16 | Badge | Online now |
| S17 | Row button | Put back online |
| S18 | Under the list | Putting a version back online does not change your project. Nothing is deleted from this list. |
| S19 | Confirmation title | Put the version from {date} back online? |
| S20 | Confirmation text | Visitors will see the tour as it was on {date}. Your project is not changed, and today's version stays in this list. |
| S21 | Confirmation buttons | Put it back online · Cancel |
| S22 | After, headline | An earlier version is online |
| S23 | After, sentence | Visitors see the version from {date}. Your project has newer changes that are not online. |
| S24 | After, main button | Publish my project |
| S25 | After, hint | To make your project match what is online, restore it from Tools → Tour history. |

### 6.5 Problems, by cause

Each problem has a code, so the same wording is used whichever method reports it. The technical text is kept under **What went wrong**, without Electron's `Error invoking remote method` prefix.

| Code | Headline | Sentence | Buttons |
| --- | --- | --- | --- |
| `upload-interrupted` | The upload did not finish | {sent} of {total} were sent before the connection dropped. The tour online has not changed. | Continue upload · Not now |
| `upload-stopped` | The upload was stopped | {sent} of {total} were sent. The tour online has not changed. | Continue upload · Not now |
| `files-missing` | {count} files this tour needs are missing | Nothing was published. Put the files back, or choose them again in the scene, then try again. | Check again |
| `too-large` | This tour is too large for {method} | It is {size}. {method} allows {limit} in total and {file limit} for one file. Nothing was published. | Publish somewhere else… · Host the scene files somewhere else… |
| `not-live-yet` | Uploaded, but not showing yet | GitHub has the new version but has not put it online. This normally takes a minute or two. Studio keeps checking. | (when GitHub gives a reason) GitHub settings for this tour ↗ · Check again |
| `service-says` | (line inside `not-live-yet`) | GitHub says: {message} | |
| `build-failed` | GitHub could not put the new version online | The upload arrived, but GitHub reported a problem building the site. Visitors still see the version from {date}. | Publish again · GitHub settings for this tour ↗ |
| `no-permission` | This GitHub account can't change the tour | {account} is not allowed to upload to {place}. Sign in with the account that owns it, or ask its owner to add you. | Sign in with a different account · Publish somewhere else… |
| `no-site-permission` | This GitHub account can't switch the website on | {account} can upload to {place} but is not allowed to turn its website on. Ask the owner to do that, or to make you an admin. | GitHub settings for this tour ↗ |
| `place-gone` | Studio can't find the tour on GitHub any more | {place} was deleted or renamed. | Connect to it at its new address · Publish somewhere else… |
| `shows-other-site` | {place} already shows a different website | Choose another name, or change what it shows in GitHub settings. | GitHub settings for this tour ↗ |
| `folder-changed` | The website folder was changed outside Studio | Publishing replaces the changed files. Studio first keeps them as an earlier version, so you can get them back. | Keep a copy and publish · Open website folder · Cancel |
| `file-in-the-way` | A file is in the way | The website folder has a file Studio did not put there, in a spot the tour needs: {file}. Move or rename it, then publish again. | Open website folder · Try again |
| `folder-moved-during` | The website folder changed while Studio was publishing | Nothing was uploaded. Publish again. | Publish again |
| `looks-private` | Studio stopped before uploading | {file} looks like it contains a password or key. Nothing was uploaded. Take it out of the tour, then publish again. | Check again |
| `private-in-history` | Studio stopped before uploading | These files are private and are in the website folder's earlier versions: {files}. Nothing was uploaded. Removing them needs a Git tool; see Technical details. | Open website folder |
| `no-space` | Not enough free space | There is not enough free space on {drive} to build the website (about {size} needed). | Move the website folder… · Try again |
| `git-missing` | Publishing needs Git for Windows | A free tool Studio uses to upload tours and keep earlier versions. Install it with the default choices, then come back here. | Get Git for Windows ↗ · Check again |
| `git-missing` link | | Already installed somewhere unusual? Choose git.exe… | |
| `git-old` | Git on this computer is too old | Studio needs Git 2.30 or newer. Install the current Git for Windows, then come back here. | Get Git for Windows ↗ · Check again |
| `no-github-support` | This copy of Studio can't sign in to GitHub | It was built without the GitHub sign-in tool. Install Studio from its release page. | |
| `no-answer` | GitHub did not answer | Check your internet connection, then try again. The tour online has not changed. | Try again |
| `took-too-long` | That took too long and was stopped | Nothing online changed. Try again. | Try again |
| `sign-in-cancelled` | (line) | Sign-in was cancelled. | |
| `sign-in-failed` | (line) | Sign-in did not finish. Try again. | |
| `unexpected` | Something went wrong | Studio did not expect this. The tour online has not changed. | Try again |
| Section | | What went wrong | |

### 6.6 Moved, missing, new computer

| ID | Where | Text |
| --- | --- | --- |
| M1 | Folder missing, headline | Studio can't find this tour's website folder |
| M2 | Sentence | It was at {folder}. The tour online is not affected. |
| M3 | Buttons | Download it again · I moved it. Find it… |
| M4 | Hint | Download it again gets the published tour and its earlier versions from GitHub (about {size}) and puts them at {folder}. Use a different place… |
| M5 | Folder-only tour, sentence | It was at {folder}. Earlier versions were kept only in that folder. |
| M6 | Folder-only tour, buttons | Find it… · Start a new website folder |
| M7 | Found, headline | Found it |
| M8 | Found, sentence | This is the website folder for "{title}", last published {date}. |
| M9 | Found, facts | New place · Earlier versions: {count}, all present |
| M10 | Found, buttons | Use this folder · Back |
| M11 | Refusals | Studio can't open that folder. / The website folder can't be inside the project folder, or the other way round. Choose a different place. / That folder has other files in it. Choose the folder Studio made for this tour, or an empty folder. / That folder is the website for a different tour ("{title}"). / That folder is inside another folder that Git already tracks. Choose a different place. / That folder is a linked Git worktree, which Studio can't publish into. Choose a different place. |
| M12 | New computer, headline | Online, but not set up on this computer |
| M13 | Sentence | This tour was published from another computer. To update it from here, Studio signs in to GitHub and makes a website folder on this computer. |
| M14 | Buttons | Set up this computer · Publish somewhere else… |
| M15 | Hint | The folder will be {folder} (about {size}, earlier versions included). Use a different place… Nothing online changes until you publish. |
| M16 | Downloading, headline | Getting the published tour… |
| M17 | Sentence | This only downloads. Nothing online changes. |
| M18 | Steps | Signed in as {account} · Found "{title}" at the address · Downloading · {done} of {total} · Checking the folder |
| M19 | Connect, headline | Connect to a tour that is already online |
| M20 | Sentence | Use this when the tour was published before, from another computer or another copy of the project. |
| M21 | Field and button | Web address of the tour · Find it |
| M22 | Hint | Paste the link visitors use, or the tour's address on GitHub. |
| M23 | Custom address | Studio can't tell where that address is hosted. Paste the tour's address on GitHub instead. |
| M24 | Nothing there | Studio did not find a tour published from Studio at that address. |
| M25 | Found, headline | Found "{title}" |
| M26 | Found, same tour | It matches this project. |
| M27 | Found, facts | Address · Last published · Earlier versions · Website folder (**Change…**) |
| M28 | Buttons | Connect · Back |
| M29 | Hint | Connecting downloads the published tour (about {size}). Nothing online changes until you publish. |
| M30 | Found, different tour | This is a different tour. If you connect, publishing from this project will replace it. Its versions are kept. |
| M31 | Buttons for M30 | Back · Connect anyway |
| M32 | Updated elsewhere, headline | The tour online was updated from somewhere else |
| M33 | Sentence | A newer version was published on {date}, not from this computer. Your project here does not include those changes. |
| M34 | Buttons | Publish my version… · Leave it as it is |
| M35 | Hint | To carry on from the other version, open the project on the computer it was published from. |
| M36 | Confirmation title | Publish your version over the one from {date}? |
| M37 | Confirmation text | Visitors will see this project's tour. The version from {date} is kept in Earlier versions and can be put back. |
| M38 | Confirmation buttons | Publish my version · Cancel |
| M39 | Sign-in needed, headline | Sign in to GitHub to publish |
| M40 | Sentence | Last published from here on {date}. Studio can't check for changes until you sign in. |
| M41 | Move, headline | Move the website folder |
| M42 | Sentence | Studio copies the folder with its earlier versions, checks the copy, then uses the new place. |
| M43 | Facts | From · To (**Choose…**) · Space needed: {size} · {free} free on {drive} |
| M44 | Check passed | The new place is empty and is not inside the project folder. |
| M45 | Check failed | The new place has files in it. Choose an empty folder. / There is not enough room on {drive}. / (M11 lines 2 and 5) |
| M46 | Buttons | Move · Cancel |
| M47 | Hint | The old folder is left where it is. You can delete it yourself afterwards. |
| M48 | After | The website folder is now at {new}. The old folder is still at {old}. Show old folder |
| M49 | Move failed | The move did not finish, so Studio is still using {old}. Nothing was lost. |

### 6.7 Details and other places

| ID | Where | Text |
| --- | --- | --- |
| D1 | Section | Details |
| D2 | Rows | Published with · GitHub account · Website folder on this computer · Size · Scene files · Web address · Copy on GitHub |
| D3 | Row actions | Sign out · Open folder · Move… · Host them somewhere else… · Change… · Turn on… / Turn off… |
| D4 | Size | {size} of {limit} allowed |
| D5 | Scene files, default | Included with the tour |
| D6 | Scene files, hosted | Loaded from {address} |
| D7 | Copy on GitHub, explanation | Lets a web server download updates from GitHub. |
| D8 | Buttons | Publish somewhere else… · Stop publishing from this project… |
| D9 | Sub-section | Technical details |
| D10 | Technical rows | Repository · Branch · Version ID · Git (**Choose another…**) · Hosted files are copied into the tour (**Stop copying**) |
| D11 | Somewhere else, headline | Publish somewhere else |
| D12 | Sentence | The tour stays online at {address} until you remove it there. Studio will stop updating it. |
| D13 | Footer | Used before: {address} · Switch back |
| D14 | Stop, title | Stop publishing from this project? |
| D15 | Stop, text | The tour stays online at {address}, and the website folder stays on this computer. Studio just forgets the link. You can connect again later. |
| D16 | Stop, buttons | Stop publishing · Cancel |
| D17 | Stop, hint | To take the tour offline, delete it on GitHub: {place} ↗ |
| D18 | Scene files, headline | Host the scene files somewhere else |
| D19 | Sentence | For large tours. Upload the scene files to your own storage, then tell Studio where they are. The tour itself still goes to {method}. |
| D20 | Field | Web address of the folder that holds the scene files |
| D21 | Found | Studio found all {count} scene files there. They will not be uploaded with the tour (saves {size}). |
| D22 | Not found | Studio could not find {count} of {total} scene files there: {names}. Check the address, or upload them first. |
| D23 | Not https | The address must start with https:// |
| D24 | Collapsed row | Collision files or one scene somewhere different |
| D25 | Fields in it | Web address of the folder that holds the collision files · {scene} · web address of this scene's file |
| D26 | Buttons | Done · Put them back with the tour |
| D27 | Export offline copy, folder picker title | Choose an empty folder for the offline copy |
| D28 | While exporting | Saving an offline copy… {step} |
| D29 | Done | Offline copy saved to {folder} · Open folder |
| D30 | Folder not empty | Choose an empty folder for the copy. |
| D31 | Page loads from the internet | "{page}" loads something from the internet ({file}), so the copy would not work offline. Bundle that file with the page, then export again. |
| D32 | Tour history, eyebrow and title | TOUR HISTORY · Saved versions of this project |
| D32a | Tour history, save row and list | Name for this version · What changed? · Save version · Compare · Restore… |
| D33 | Tour history, backup card | **Online backup of the project** — Keeps the editable project and its saved versions on GitHub, separately from the published tour. Backed up {date} to {place} ↗ · Back up now |
| D34 | Tour history, details | Name on versions · History: On · Turn off… |

---

## 7. What is stored where

### 7.1 The rule

**What the tour is published to travels with the project. Where this computer keeps its working copy stays on this computer.**

| Where | File | Holds | Why there |
| --- | --- | --- | --- |
| Project, private | `.spark-tour-publish.json`, version 2 | `siteId`; `method`; `address`; `target` (for GitHub: `repository`, `branch`; for a folder: `branch`, `copyToGithub`, `repository`); `last` {`revision`, `commit`, `publishedAt`, `fingerprint`, `status`, `bytes`}; `publishedFrom` (project folder at the last publish, only to tell a copy from a move); `previous` (up to five earlier places) | A copied or moved project knows where it is published. Same privacy as today: ignored by project history, never exported, never served, never uploaded |
| This computer | `<userData>/publish-folders.json` | `{ "<siteId>": { "folder": "…", "usedAt": "…" } }` | Two computers working on one project each keep their own folder without overwriting each other's. No path from one computer is used on another |
| Website folder | `config/site-publication.json`, format unchanged, with added `siteId`, `revision`, `publishedAt`, `title`, `source.fingerprint` | Lets Studio recognise the folder wherever it is, and lets the live tour say which version it is | The folder identifies itself; the live check needs no sign-in |
| Project | `config/hosting.json` | Unchanged: where scene and collision files load from | It is tour data |
| This computer | `<userData>/git-settings.json`, `<userData>/site-staging/` | Unchanged | — |
| This Windows user | GitHub CLI credential store | Unchanged | — |

The added fields in `config/site-publication.json` are public, as the file is today. They hold a random ID, a random revision, a time, the tour title (already public in `config/tour.json`) and a hash. No folder path, computer name or account name.

### 7.2 A moved project keeps working, or asks one question

| Case | Outcome |
| --- | --- |
| Project folder moved or renamed | Works. Folder found by rule 1 of 5.6 |
| Project and website folder moved together | Works. Folder found by rule 2 |
| Studio profile reset | Works if the folder is next to the project or at the old recorded path; otherwise "folder missing" with Find or Download again |
| Project copied to another computer | One question: **Set up this computer** |
| Project restored from its GitHub backup | One question: the tour's link |
| Save As copy, original still present | One question on first publish from the copy: somewhere new, or keep publishing there |

### 7.3 Migration from the current version

On first opening a project that has a version 1 `.spark-tour-publish.json`:

| Version 1 | Version 2 |
| --- | --- |
| `mode: "github"` | `method: "github-pages"`, `target.repository`, `target.branch`, `address` = `last.url` or `https://owner.github.io/name/` |
| `mode: "local"`, `pushToGithub: true` | `method: "folder"`, `target.copyToGithub: true`, `target.repository`, `target.branch` |
| `mode: "local"` | `method: "folder"`, `target.branch` |
| `mode: "folder"` | Never published (version 1 never recorded an untracked export) |
| `destination` | Looked at by rule 2 of 5.6. If the folder is there and is a tour website whose GitHub remote matches the recorded repository (or, with no repository, whose path is exactly this one), it is adopted: a `siteId` is created, written to the project record and the computer record at once, and written into `config/site-publication.json` by the next publish. Until that publish, the folder is recognised by path |
| `branch` | Kept as is, whatever it is |
| `portable: true` | Kept as `target.includeHosted: true` and still honoured. Shown under Technical details as "Hosted files are copied into the tour" with **Stop copying**. Not offered for new tours |
| `omitSplats` | Dropped. No effect when it was accepted (2.6) |
| `last` | `last.commit`, `last.status`; `revision` and `fingerprint` are empty until the next publish, so the panel says "You have changes that are not online" once. That publish makes no new version if nothing changed |

For one release the file is written in both shapes: the version 2 fields plus the version 1 fields (`mode`, `destination`, `repository`, `branch`, `pushToGithub`, `portable`, `omitSplats`, `last.status`, `last.url`, `last.commit`), so opening the project in the previous Studio still works. `preferences()` already ignores fields it does not know.

Website folders need no migration: the format name and version stay the same, and `siteManifest` reads only `format`, `version` and `files`.

Projects that used the Delivery tab keep their `config/hosting.json` values; they appear under Details → Scene files.

---

## 8. Risks and what was not verified

### 8.1 Risks in the design

| Risk | Why it matters | Mitigation |
| --- | --- | --- |
| Git still has to be installed | The largest hurdle left for a first-time publisher on Windows; the redesign only explains it better | Out of scope here. Shipping a minimal Git with Studio would remove the state entirely; worth its own issue |
| Website folder next to the project doubles the disk use on that drive | A 2 GB tour needs about 4 GB more (files plus history) | The first-publish and Move screens show the space needed; Move is one click |
| Downloading the whole published history on a new computer | Slow for large tours with many versions | The size is shown first; Stop is safe. A lighter download (history without old file contents) is possible later but changes the upload audit, so it is not in the plan |
| The fingerprint misses a file replaced by another of exactly the same size and an older date | The panel would say "up to date" wrongly | Modified time is checked too; publishing is never blocked by this, only the headline |
| The fingerprint may say "changes" when nothing changed (files touched, project copied) | An unnecessary publish | That publish makes no version and corrects the state |
| Removing the review step | A publish goes out without a second look | Public exposure is stated on the first-publish screen; wrong-destination cases are refusals or named confirmations; every publish can be put back. Decision D3 |
| Removing the branch and repository fields | An author with an unusual setup cannot express it | Existing tours keep their values; Connect reads them from GitHub; the facts are visible under Technical details |
| "Keep a copy and publish" commits hand edits into the website history | Those edits become part of the online history (not of the live tour) | It is confirmed, and listed by file first |
| Publishing over a version from another computer | The other author's work stops being what visitors see | Named confirmation; the version is kept and can be put back |
| Save As detection relies on the original project folder still existing | A copy made on another drive and then moved back is treated as a move | The first-publish name check still names the tour that is there |
| Concurrent work: `claude/settings-cut` also edits `src/editor.tsx` and `desktop/main.cjs` | Merge conflicts in the same very long lines | Plan task H is last among the editor changes and small; do it after that branch lands |
| Two shapes of the record for one release | A bug could make them disagree | Version 2 is the only one read by the new code; version 1 fields are derived from it at write time and tested |

### 8.2 What was not verified

- **Real GitHub.** Sign-in, repository creation, Pages enabling, build status, permissions and limits were exercised only through the stand-ins the existing tests use. The live-check idea (reading `config/site-publication.json` from the Pages address) was not tried against GitHub Pages' caching.
- **Windows.** The capture and the probe ran on Linux. Drive letters, different drives for Move, long paths, junctions, antivirus locks on a folder being renamed, and `shell.openPath` on a missing folder were read from code, not run.
- **Open website folder with a missing folder** shows nothing: from code (`site:open-folder` does not read `shell.openPath`'s result), not observed.
- **Real sizes and timings.** The fixture tour is a few megabytes. Nothing here measures a multi-gigabyte publish, the staging copy of history, or the download on a new computer.
- **Git not installed** and **GitHub tool missing** states were read from code; the machine has Git.
- **The mockup is static.** It shows wording, layout and transitions. It does not prove that every state can be detected as described; the plan's tests do that.
- **The launcher's network sharing** (surface G) was mapped from code and its test, not run; the redesign does not change it.

---

## 9. Decisions for the owner

The mockup shows the recommended option in each case.

| # | Decision | Options | Recommendation |
| --- | --- | --- | --- |
| D1 | Where the website folder goes by default | (a) Next to the project, `<project folder> website`. (b) `Documents\3DGS Perspectives\…`. (c) Ask every time, as today | **(a)**. Same drive as the project, easy to find, and found again automatically when both move together |
| D2 | The Export dialog | (a) Replace it with File → Export offline copy…, always complete, no options. (b) Keep it with its Referenced and Omit options | **(a)**. The other uses are what My own web host is for, and that one can update in place |
| D3 | Review before an update | (a) **Publish changes** goes straight ahead; confirmations only where something would be hidden or replaced. (b) Always show a review first | **(a)**. Every publish can be put back |
| D4 | Public or private on GitHub Pages | (a) New tours are public, no control; a private one is made on GitHub first and then connected. (b) Keep a Public/Private choice on first publish | **(a)**. Free GitHub Pages needs public, and the screen says plainly that anyone with the link can see and download the tour |
| D5 | Hand-entered Git remotes in Tour history (GitLab, SSH, the `git push` line) | (a) Remove from the UI; existing remotes keep working; GitHub backup is one button. (b) Keep them under a Technical details row | **(a)**. People who use GitLab or SSH have a Git client |
| D6 | Several places at once | (a) One place per project, with earlier places remembered for switching back. (b) Publish to several places side by side | **(a)**. Half the states; (b) can be added later without changing the record's shape |
