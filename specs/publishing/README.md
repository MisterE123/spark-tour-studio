# Publishing: current state and redesign

Design for GitHub issue #11 ("Urgent: Redesign publishing UI/workflow"). It leaves a place for issue #2 (Cloudflare Pages + R2) without designing it. No application source changes are part of this document.

| File | What it is |
| --- | --- |
| `mockup.html` | Clickable mockup of the redesigned panel in every state, for all three destinations. Open it in a browser; no network, no build. |
| `redesign/*.jpg` | One picture per mockup state, written by `render-mockup.mjs`. |
| `render-mockup.mjs` | Renders and checks the mockup in headless Chromium. |
| `current/*.png` | Screenshots of today's publishing surfaces, taken from the real Studio by `current/capture.mjs`. |
| `current/controls.json` | What a person can act on in each of today's states, counted from the running app. |
| `current/behaviour-probe.mjs` | Runs today's publisher against a stand-in for GitHub to show what it does when the folder is missing, moved or new. |
| `current/server-probe.mjs` | Runs today's publisher on the GitHub-without-Pages path, and confirms that a clone of the repository can keep following it. |
| `plan.md` | Implementation tasks, in dependency order. |

**Revision 3.** After the owner's review the design is built on the three first-party destinations he named: **Local** (here "A folder on this computer"), **GitHub** (public or private; GitHub Pages as an optional switch), and **Cloudflare** (named and specified now, built later under issue #2). Studio's part ends at the folder or at GitHub: the design contains no instructions for, and no checks of, whatever fetches the tour from there. 2.8 and 2.9 say what today's code does on the owner's own path and where it differs from this model.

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

Today, putting a tour on GitHub Pages for the first time takes thirteen actions across a dialog that shows 22 controls and scrolls to nearly twice its height; updating it takes three clicks and two waits every time; and when the website folder is gone the panel looks normal until it prints `ENOENT: no such file or directory, realpath …`. The path the owner himself uses, a Git-kept website sent to a GitHub repository with no web page, is a checkbox under an option named after Git.

The redesign is one **Publish** panel that opens on a sentence saying where the tour stands, with one main button under it. It offers the three first-party destinations the owner asked for:

| Destination | In one sentence |
| --- | --- |
| **A folder on this computer** ("Local") | The complete tour in a folder, with a launcher that runs it on any Windows PC without internet. Hand it over, or upload it to a host yourself. |
| **GitHub** | The tour's website is kept on GitHub with every version. Publishing sends only what changed, and anything that can read from GitHub, your own server for example, can pick up those changes. GitHub can also serve it as a web page. |
| **Cloudflare** (named now, built later under issue #2) | For large tours. The big scene files go to Cloudflare's storage and the tour to a Cloudflare web address. Studio sets both up and keeps them in step. |

| | Today | Redesign |
| --- | --- | --- |
| First publish to GitHub | 13 actions, 22 controls on screen, 1.85 screens tall | Choose GitHub, sign in, **Publish**. Three tiles, then at most 9 controls, no scrolling |
| The owner's path (GitHub, no web page) | "Publish to a local Git folder" + a checkbox; a new repository starts public | What GitHub is when left as it starts: private, web page off. The repository's address with **Copy address** |
| GitHub Pages | A separate option with its own branch rules | One switch inside GitHub: **GitHub also serves it as a web page**, offered when GitHub can |
| Update | Prepare website → read review → Publish locally & push → Check publication | **Publish changes** |
| Is it current? | Not shown | The panel's headline, and a dot on the top-bar button |
| Undo a bad publish | Not possible in Studio | **Earlier versions → Put back** |
| Website folder missing or moved | Normal-looking panel, then a raw file-system error | A state of its own with **Download it again** and **I moved it. Find it…** |
| New computer | Works only if you know to pick an empty folder and retype the repository | **Set up this computer** |
| GitHub changed from elsewhere | "Fetch and merge them in the published folder" | **Publish my version…** / **Leave it as it is** |
| A copy to hand over or run offline | The Export dialog, a new empty folder every time | **A folder on this computer**, updated in place |

The changes that matter most:

1. **Three destinations, said plainly**, each with what it gives in one sentence. The owner's own path is simply GitHub as it starts.
2. **Status first, one button.** Two facts, the project and the place it is published to: "On GitHub and up to date", "You have changes that are not on GitHub", or what is wrong, with the single action that fits. Studio's part ends at the folder or at GitHub.
3. **Publish in one step.** Prepare, review, publish and "Check publication" become one progress list. Studio creates the repository, picks the branch and decides what to send.
4. **The website folder stops being a question.** For GitHub it sits next to the project, is remembered per computer, is found again by an ID stored inside it, and has Move, Find and Download again as checked operations.
5. **Earlier versions with Put back.** Every publish is kept; undo sends the old version as the newest one, like any update.
6. **Three surfaces become one.** The Export dialog, the Delivery tab and the Publish & sync tab collapse into the panel. Tour history becomes its own dialog.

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

### 2.8 The path the owner uses: a Git folder sent to GitHub, without Pages

Reached today by choosing **Publish to a local Git folder** and ticking **Push published versions to GitHub**. On screen it is described as "Keep website versions; optionally sync them to GitHub." and, once ticked, "Sync this website repository in resumable batches for versioning and server updates. GitHub Pages stays unchanged; its 1 GB limit does not apply." The words "server updates" in that sentence are the only hint in the panel of what the path is for.

What the code does on this path (`mode:'local'`, `pushToGithub:true`), confirmed by `current/server-probe.mjs` (a private stand-in repository, and a shallow clone standing in for the server):

| Question | Today | Evidence |
| --- | --- | --- |
| Is GitHub Pages involved? | No. Pages is neither read nor switched on | `prepare` calls `client.pages` and `publish` calls `enablePages` only `if(mode==='github')` (`desktop/site-publish.cjs`). Probe: the only GitHub call is `repository`. Test "Git-only publication bypasses Pages limits and permissions…" |
| Private or public? | Either. An existing repository is used as it is, and the review says "private repository" or "public repository". A repository created from the panel is **public unless changed**: the **Repository visibility** select starts at Public | `useState<'public'\|'private'>('public')` in `src/git-online.tsx`; `createRepository` in `desktop/github.cjs`; probe result 1 |
| Which branch? | `main` for a new folder; the folder's current branch for an existing one; any name can be typed | `branch=mode==='local'?'main':'gh-pages'`; `chooseMode` and `folderState` |
| What is sent? | The whole website, one version per publish, each built on the one before: `index.html`, `assets/`, `config/tour.json`, `config/hosting.json`, `config/site-publication.json`, scene files with their companions, media, colliders, `pages/`, `performance/`, `licenses/`, `README.txt`, `.gitignore`, `.nojekyll` | Probe result 1, "files on GitHub" |
| What is not sent? | `Launch Tour.exe` (stays in the local folder), editor and private files, anything that looks like a credential. No force push | Probe result 1; `enumerate`, `auditUpload`, `privatePath` |
| Large files | No limit on the total (the 1 GB check is for Pages only). **Any single file over 100 MiB stops the publish.** No Git LFS. More than 256 MiB waiting to upload goes up in batches on a temporary branch that is removed afterwards, and an interrupted upload resumes | `if(mode==='github'&&estimateResult.overPagesLimit)`; `if(pushToGithub)for(const file of files)if(file.bytes>104857600)`; `desktop/git-batches.cjs` |
| What does the panel say afterwards? | "Saved locally · pushed to GitHub", a version ID, **Open GitHub repository ↗**, **Open website folder**, and the number of upload batches. No link to the tour: the result's address is empty | `result.status='uploaded'`; probe result 1 (`url: ""`) |
| What does **Check publication** do? | It is not shown on this path. Asked directly, `site:status` would answer `not-enabled`, because it only reads Pages | `result.repository&&result.mode==='github'` in `src/git-online.tsx`; `publicationStatus` in `desktop/github.cjs` |
| What is remembered? | Mode, folder, repository, branch, and the last result (status `uploaded`, version ID). Nothing about the server or the site's address | Probe result 1, "what the project remembers" |
| Can a server follow the repository? | Yes. A clone made with `--depth 1` updates with `git pull --ff-only` after every publish, including when older content is published again. Because Studio never rewrites history, a pull never needs a merge | Probe results 2 and 3 |
| Does the site say which version it is? | Only partly. `config/site-publication.json` is on the server and matches GitHub's, but it holds a hash of the tour data and no publish time or version number | Probe result 4 |
| What is said about the server? | Nothing in the panel. Help → Distribution instructions: "On your own server, clone that branch and pull updates, then serve it with HTTPS." | `src/editor-help.tsx` |

What is missing for this path:

1. It is not a choice in its own right. It is a checkbox under an option named after Git, and the option's own description ("Keep website versions") does not say what it is for.
2. Its benefit is never stated: every version kept on GitHub, only changes sent, anything that can read the repository can fetch the tour.
3. The repository's address is never shown to copy; there is only a link that opens it.
4. Public or private is a select inside a collapsed section, and a new repository starts public.
5. Nothing after the upload says whether GitHub is up to date with the project.
6. No way to put an earlier version back.
7. The version file the website carries has no time or version number.

### 2.9 Where today's code differs from the three-destination model

The owner's model: **Local** (Git tracking optional and detected; includes the launcher), **GitHub** (Git tracked; Pages optional where possible), **Cloudflare** (Git tracked; helps set up and maintain the remote files). Checked against the code:

**Local**

| Point | Today | Evidence |
| --- | --- | --- |
| The launcher | `launcher/Launch Tour.exe`, built by `npm run launcher` (`scripts/build-launcher.mjs`): `launcher/main.cjs` bundled into a Node single-executable; Windows only; unsigned. Run from inside a tour folder it serves that folder on this computer, opens the tour and a control page (`…/__launcher`) with **Stop tour server** and **Share on this network** (HTTPS on the local network with a self-signed certificate and a QR code) | `scripts/build-launcher.mjs`, `launcher/main.cjs`, `launcher/sharing.cjs`, `tests/sharing.test.mjs` |
| Which exports include it | Every folder Studio writes on this computer: the untracked export, and the local website folder of both tracked options. It never goes to GitHub (`*.exe` is in the site's `.gitignore`, and the file list skips it) | `exportTour` (`if(!websiteOnly)…copyFile(launcher…)`); `publisher()` always passes `launcher`; `enumerate` skips `Launch Tour.exe`; server probe result 1 |
| "Runs with no internet" | Only when the tour's hosted files were downloaded into the folder (Portable). The untracked export starts on Portable; the tracked options start on "retain hosted URLs" | `portable` in `src/editor.tsx` (`useState(true)`) and `preferences()` (`portable:false`) |
| **Git is detected, not asked** | **The code does the opposite today.** It asks (option 1 against option 2). The untracked export never looks at Git, even when the folder is inside a repository. The tracked option does not detect a repository: it **creates** one itself in an empty folder | `tour:export` → `exportTour`; `publish`: `if(!target.initialized)…['init','-b',review.branch]` |
| A folder inside a larger Git repository | **Refused today**: an empty folder inside another repository ("Choose a publishing folder outside an existing parent Git repository"), a linked worktree, and any non-empty folder that is not a tour website at the top of its own repository | `destinationState` (`desktop/site-publish.cjs` line 21) |
| What tracking does on a publish | One version per publish ("Publish {title}") on the folder's branch, built on the previous one; obsolete tour files removed, other files left; refuses when tracked files were edited by hand. No list of earlier versions and no put back | `prepare`/`publish`; README 2.4 |
| Updating a plain folder | **Not possible today.** The untracked export demands an empty folder every time and leaves no record | Probe result 8 |

**GitHub**

| Point | Today | Evidence |
| --- | --- | --- |
| One repository, Pages as a switch | **Two separate options with different branch rules.** With Pages the branch must not be `main` or `master` ("Choose a dedicated website branch, such as gh-pages") and starts as `gh-pages`; without Pages it starts as `main`. A project is one or the other | `prepare`: `if(mode==='github'&&['main','master'].includes(branch))`; `branch=mode==='local'?'main':'gh-pages'` |
| Switching Pages on for a repository that has none | The call exists (`enablePages(repository, branch)` accepts any branch); the `main` refusal above is Studio's own rule, not GitHub's | `desktop/github.cjs` |
| Switching Pages off | No code | — |
| "Only when Pages is possible" | Known before sending: over 1 GB (refused), no right to manage Pages (refused), Pages already serving something else from that repository (refused), an account home-page repository (refused). **Not knowable before asking GitHub**: whether the account's plan serves Pages from a private repository. Today the upload goes first and the answer comes back as "Pages setup needs attention: …" | `prepare`; `publish` (`result.status='setup-needed'`); the panel's own text "Pages from private repositories depends on your GitHub plan" |
| Public or private | Both work for creating, connecting and pushing (2.8) | — |

**Cloudflare**

| Point | Today | Evidence |
| --- | --- | --- |
| Any Cloudflare code | None | — |
| Remote files | Supported by hand: `config/hosting.json` (`assetBaseUrl`, per-scene `sceneUrls`, `collisionBaseUrl`) and, for object inspectors, an absolute address in each page's `objectSog`. The exporter leaves hosted files out and checks hosted collision files | `shared/project.mjs`, `exportTour`, `HOSTING.md` |
| Issue #2's research | Written for RAD/RADC files and paged collision tiles. Today's scene formats are a streamed SOGS folder (`lod-meta.json` or `meta.json`, its chunk manifests and WebP textures), a single `.sog` archive (up to 2 GB), and the voxel collision pair `scene.voxel.json` + `scene.voxel.bin`. These are fetched as whole files; byte ranges are needed only for RAD files kept by older tours | `HOSTING.md` "Splat and collision delivery"; `desktop/sogs.cjs`, `desktop/voxel-collision.cjs` |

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
| ![Choosing](redesign/never.jpg) | ![GitHub: name, who can see it, web page](redesign/gh-setup.jpg) |
| ![On GitHub and up to date](redesign/gh-synced.jpg) | ![Folder missing](redesign/foldermissing.jpg) |

### 5.1 Principles

1. **Say where the tour stands, then offer the one thing to do.** Every state has a headline, one supporting sentence, at most one main button.
2. **Ask only what Studio cannot work out.** Everything else has a starting answer.
3. **Studio's part ends where it publishes**: at the folder, or at GitHub. What reads from there, and how, is not Studio's concern. The panel gives the repository's address and says nothing about servers.
4. **Nothing is ever removed or overwritten without a version being kept.** Studio never force-pushes, never deletes a folder, never deletes anything on GitHub.
5. **Replace, do not add.** Each new piece takes the place of something listed in 5.14.
6. **Plain words.** Git terms appear only under Details → Technical details. "Repository" is used for the address on GitHub, because that is GitHub's name for what the author copies.

### 5.2 The three destinations

| | **A folder on this computer** | **GitHub** | **Cloudflare** |
| --- | --- | --- | --- |
| The owner's name | Local | Github | Cloudflare |
| Sentence on the tile | The complete tour in a folder, with a launcher that runs it on any Windows PC without internet. Hand it over, or upload it to a host yourself. | The tour's website is kept on GitHub with every version. Publishing sends only what changed, and anything that can read from GitHub, your own server for example, can pick up those changes. GitHub can also serve it as a web page. | For large tours. The big scene files go to Cloudflare's storage and the tour to a Cloudflare web address. Studio sets both up and keeps them in step. |
| Needs | Nothing | A GitHub account; Git on this computer | A Cloudflare account; Git on this computer |
| Versions kept | When the chosen folder is tracked by Git (detected, never asked) | Always | Always |
| Includes `Launch Tour.exe` | Yes | In the working folder on this computer only; never on GitHub (as today) | The same |
| Limits | None | 100 MB for one file. With the web page: 1 GB in total | To be confirmed when built (5.10) |
| Studio's part ends at | The folder | GitHub (and the web page, when the author switches it on) | The tour's Cloudflare address |
| Status | Built in this plan | Built in this plan | Named and specified here; built later under issue #2 |

The GitHub sentence states the benefit and stops there: every version kept, only changes sent, anything that reads a Git repository can pick up those changes. It does not say how.

### 5.3 Information architecture

| Place | Holds | Replaces |
| --- | --- | --- |
| Top bar **Publish** button (main button; dot = changes not published, tick = up to date) | Opens the panel | **Export tour** button |
| **Publish** panel | The three destinations; for the one shown: status, the main action, Earlier versions, Details | The Export dialog, the Publish & sync tab, the Delivery tab |
| File → **Publish tour…** | Opens the panel | File → Export tour; Tools → Publish tour |
| Tools → **Tour history** | Project versions; **Online backup of the project** | The History tab; "Project backup" in the publishing tab |
| Help → **Publishing help** | Shortened text | "Distribution instructions" |
| Removed | Tools → Hosting & delivery; Tour settings → Delivery tab; the Export dialog | — |

Inside the panel, the same for every destination:

- **Headline block**: icon, headline, one sentence.
- **Link row**: what this destination gives you to use. A folder: the folder, **Open folder**. GitHub: the repository's address, **Copy address**, with **Open on GitHub ↗** under it; and a second row with the web page's address when GitHub serves one. Cloudflare: the tour's link, **Copy link**.
- **Actions**: one main button, at most two others.
- **Earlier versions** (collapsed; only where versions are kept): each publish with its date and the project version it came from; **Put back**.
- **Details** (collapsed): Published with · account · who can see it · web page · folder on this computer (**Open folder**, **Move…**) · size · scene files (**Host them somewhere else…**) · **Publish somewhere else…** · **Stop publishing to …** · **Technical details**.

Before anything is published the panel shows the three tiles. Once a destination is chosen the tiles fold into one line, "Publishing with **GitHub** · Change".

### 5.4 What becomes automatic

| Was a control | Now |
| --- | --- |
| Tracked or untracked | Detected. A folder on this computer keeps versions when the folder is tracked by Git and says nothing otherwise. GitHub and Cloudflare always keep them |
| Local website folder (GitHub's working folder) | A folder next to the project, named `<project folder> website`. If that name is taken by something else, ` (2)`, ` (3)`. If the project's parent folder cannot be written, `Documents\3DGS Perspectives\<tour name> website`. Changeable under Details. (For **A folder on this computer** the folder is the destination itself, so it is the one field shown, filled in with `<project folder> to share`.) |
| Website branch | `main` for a new GitHub repository, with or without the web page. A tour that was published on another branch keeps it |
| Create repository; owner; name | Created on first publish from **Name on GitHub**. `name` goes to the signed-in account; `organisation/name` goes to an organisation |
| Repository visibility | Stays a choice (the owner's decision), as one control with a starting answer (5.9) |
| Website asset delivery | GitHub: local files are sent, hosted addresses kept. A folder on this computer: everything, including hosted files, with one tick box shown only when the tour has hosted files |
| Leave local splats out | Folded into **Scene files** (owner's decision, 4 December; 5.16): a scene set as hosted at an address, and found there by **Check scene files**, is not sent to any destination. Every other scene is sent as before |
| Prepare website → review → Publish | One step. The review's facts move to the progress list and Details |
| Check publication | Studio checks until GitHub has the version (and shows the web page, if on), and again whenever the panel opens |
| Refresh connection; Refresh | On opening the panel, on returning to the Studio window, after sign-in |
| Finding Git after installing it | Re-checked on returning to the Studio window |
| Continuing an interrupted upload | **Continue upload** picks up where it stopped; the batches are already resumable |

### 5.5 One flow per job

**Publish for the first time**

| | A folder on this computer | GitHub |
| --- | --- | --- |
| 1 | Press **Publish**, choose the tile | Press **Publish**, choose the tile |
| 2 | The folder is filled in. **Publish** | **Sign in to GitHub** (code, browser) |
| 3 | "The folder is up to date" | **Name on GitHub** is filled in; **Who can see it** starts on private; **GitHub also serves it as a web page** starts off. **Publish** |
| 4 | | "On GitHub and up to date", with the repository's address |

Decisions: for a folder, none that cannot be left as they are. For GitHub: who can see it, and whether GitHub serves a web page; left as they start, this is the owner's own path.

**Update**: the top bar button shows a dot. Open the panel: "You have changes that are not on GitHub" (or "… not in the folder"). **Publish changes**. No confirmation.

**See whether it is current**: open the panel, or look at the top-bar button (5.7).

**Undo a bad publish**: **Earlier versions** → **Put back** → confirm. The earlier version is sent as the newest one, like any update. Afterwards: "An earlier version is on GitHub", with **Publish my project** to go forward again.

**I moved the project, moved the folder, or changed computers** (GitHub; 5.11)

| What happened | What the author sees | To do |
| --- | --- | --- |
| Project folder moved, website folder not | Nothing. The website folder is remembered on this computer by the tour's publishing ID | — |
| Project and website folder moved together | Nothing. Studio looks next to the project and recognises the folder by its ID | — |
| Website folder moved somewhere else | "Studio can't find this tour's website folder" | **I moved it. Find it…** → **Use this folder** |
| Website folder deleted | The same state | **Download it again** |
| Project copied to another computer | "On GitHub, but not set up on this computer" | **Set up this computer** |
| Project restored from its GitHub backup, or an exported folder reopened (no publishing record) | The three tiles, with "Already published from another computer? Connect this project to it." | Paste the address on GitHub → **Connect** |
| Project copied with Save As while the original still exists | On the copy's first publish: "This project is a copy of one that publishes to …" | **Keep publishing there** / **Publish somewhere new** |
| Want the folder on another drive | Details → **Move…** | **Move** |

For **A folder on this computer** a missing folder has two ways on: **I moved it. Find it…**, or **Write it again there** [`local-missing`].

**Publish somewhere else**: Details → **Publish somewhere else…**, or **Change** on the folded line (5.12).

### 5.6 States

One headline and one main action per state, for each destination. Mockup state names are in brackets. Cloudflare's column is the specification for when it is built.

| State | A folder on this computer | GitHub | Cloudflare |
| --- | --- | --- | --- |
| Not published | Tile → the folder field. **Publish** [`local-setup`, `local-setup-hosted`] | Tile → **Sign in to GitHub** → name, who can see it, web page. **Publish** [`gh-signin`, `gh-code`, `gh-setup`, `gh-setup-big`] | Tile → **Sign in to Cloudflare** → name. **Publish** [`cf-setup`] |
| Publishing | "Publishing…": Checking the tour · Building the website · Writing the folder. **Stop** [`local-progress`] | Checking the tour · Building the website · Sending to GitHub · Checking GitHub has it (· Waiting for GitHub to show the web page). **Stop** [`gh-progress`] | Checking the tour · Building the website · Sending scene files to Cloudflare's storage · Sending the tour · Checking the live tour. **Stop** |
| Published and in sync | "The folder is up to date." — (no main button) [`local-synced`] | "On GitHub and up to date." — (with the web page on: **Open tour**) [`gh-synced`] | "Online and up to date." **Open tour** [`cf-synced`] |
| Local changes not yet published | "You have changes that are not in the folder." **Publish changes** [`local-changes`] | "You have changes that are not on GitHub." **Publish changes** [`gh-changes`] | "You have changes that are not online." **Publish changes** |
| An earlier version was put back | (tracked folder) "An earlier version is in the folder." **Publish my project** | "An earlier version is on GitHub." **Publish my project** [`gh-undo`, `gh-undone`] | "An earlier version is online." **Publish my project** |
| Failed: stopped or interrupted | "The folder was not finished." **Publish again** | "The upload did not finish. … GitHub has not changed." **Continue upload** [`failed-upload`] | "The upload did not finish. … The tour online has not changed." **Continue upload** |
| Failed: files missing | "2 files this tour needs are missing. Nothing was published." **Check again** [`failed-missing`], the same for all three | | |
| Failed: a limit | — (none) | "One file is too large for GitHub." **Host the scene files somewhere else…** [`failed-size`] | "This tour has too many files for Cloudflare." **Publish somewhere else…** |
| Failed: no permission, or the place is gone | "Studio can't write to the folder." **Use a different folder…** | "This GitHub account can't change the tour." **Sign in with a different account** | "This Cloudflare sign-in can't change the tour." **Sign in again** |
| Failed: not enough disk space | "Not enough free space." **Use a different folder…** | "Not enough free space." **Move the website folder…** | The same as GitHub |
| Folder changed by hand | (tracked folder) "The folder was changed outside Studio." **Keep a copy and publish**. (Plain folder: files Studio wrote are replaced; files it did not write are left) | "The website folder was changed outside Studio." **Keep a copy and publish** [`outside`] | The same as GitHub |
| A needed tool is missing | — (needs nothing) | "Publishing to GitHub needs Git for Windows." **Get Git for Windows ↗** [`nogit`] | The same |
| Folder missing or moved | "Studio can't find the folder." **Write it again there** · I moved it. Find it… [`local-missing`] | "Studio can't find this tour's website folder. … GitHub is not affected." **Download it again** · I moved it. Find it… [`foldermissing`, `found`] | The same as GitHub, downloading from Cloudflare |
| The place has changes this computer does not have | — | "The tour on GitHub was updated from somewhere else." **Publish my version…** → confirmation · Leave it as it is [`remoteahead`, `replace`] | "The tour online was updated from somewhere else." The same two |
| Credentials missing | — | "Sign in to GitHub to publish." **Sign in to GitHub** [`signedout`] | "Sign in to Cloudflare to publish." |
| Project opened on a new computer | "Studio can't find the folder" (the folder is on the other computer) | "On GitHub, but not set up on this computer." **Set up this computer** [`newcomputer`, `relink`] | "Online, but not set up on this computer." **Set up this computer** |
| No record, already published | — | "Connect to a tour that is already on GitHub." **Find it** → **Connect** [`connect`, `connect-found`] | "Connect to a tour that is already on Cloudflare." |

States only GitHub has, because of the web page switch:

| State | Shows | Main action | Other |
| --- | --- | --- | --- |
| Name already holds this tour [`gh-taken`] | "github.com/… already holds a tour published from Studio: 'Harbour tour', last sent … It is private." | **Connect to that tour** | Type a different name |
| Web page not showing it yet [`gh-pages-pending`] | "On GitHub. The web page is not showing it yet. … Studio keeps checking." | **Check again** | **Open tour**. Clears itself |
| GitHub will not serve a web page from private files [`gh-pages-refused`, `gh-public-confirm`] | "On GitHub, but GitHub will not serve it as a web page. … The tour is on GitHub and still private. Nothing is public." GitHub's own message | **Keep it private, without a web page** | **Make it public and serve the web page…** → confirmation |
| GitHub could not build the web page | "On GitHub, but GitHub could not build the web page." GitHub's message | **Publish again** | **Turn the web page off** |
| Turn the web page on or off later [`gh-pages-on`, `gh-pages-off`] | A confirmation that names the address and what stays | **Turn the web page on** / **off** | **Cancel** |

Transitions:

```
tiles ──choose──▶ setup ──Publish──▶ publishing ──▶ in sync ◀─────────────────┐
                                         │              │ edit or save         │
                                         ▼              ▼                      │
                                  failed (by cause)   changes ──Publish changes──▶ publishing
                                         │ fix / Continue / Try again               │
                                         └──────────────────────────────────────────┘
in sync / changes ──folder not found──▶ folder missing ──Download again / Find it / Write it again──▶ changes
in sync / changes ──GitHub's newest unknown here──▶ updated elsewhere ──Publish my version──▶ publishing
in sync ──Put back──▶ publishing ──▶ earlier version published ──Publish my project──▶ publishing
record present, no folder on this computer ──▶ not set up here ──Set up this computer──▶ changes
any ──sign-in lost──▶ sign-in needed ──Sign in──▶ (state before)
in sync (GitHub) ──turn web page on──▶ web page not showing yet ──▶ in sync   or ──GitHub refuses──▶ keep private / make public
```

### 5.7 How "up to date" is decided

Two facts, for every destination: what is in the project, and what is in the place Studio publishes to.

| Fact | How Studio knows |
| --- | --- |
| **This project** | A fingerprint recorded at each publish: a hash of the tour and hosting data plus the list of every local file the tour uses, by path and size. Recomputed from the editor's current tour (unsaved edits count). Different, or any used file modified after the publish time: "changes". This errs towards "changes"; publishing then finds nothing new and makes no version (today's `tree===…` check in `prepare`) |
| **The place** | **A folder on this computer**: the record Studio keeps inside the folder. **GitHub**: GitHub's newest version against the one Studio last sent; equal is the finished state, "On GitHub and up to date". When the author has switched the web page on, Studio also watches the thing it switched on: it reads `config/site-publication.json` from the web page's GitHub address and compares the version number with the one just sent. **Cloudflare**: the same file read from the tour's Cloudflare address |

Nothing beyond that place is checked. Studio does not ask for, store or contact the author's own site, and has no opinion on what fetches from GitHub.

Signed out or offline, the panel shows the last known state and "Studio can't check GitHub right now."

### 5.8 A folder on this computer

Mockup group "A folder on this computer".

**What it is.** Today's export with the launcher: the whole website plus `Launch Tour.exe`, which serves the folder on that PC, opens the tour, and can share it on the local network (2.9). It absorbs the Export dialog and a folder kept for uploading by hand. The folder is updated in place on every publish; files Studio did not write are left alone.

**The one field.** **Folder**, filled in with `<project folder> to share` next to the project, with **Change…**. The folder must be empty, or the folder this tour was published to before.

**Hosted files.** When the tour loads files from the internet, one tick box appears, ticked: "Also download the {n} scene files this tour loads from the internet, so the folder works offline (about {size} more)". It takes the place of the Export dialog's Asset delivery choice and keeps its default. A tour with no hosted files never sees it.

**Git is detected, never asked.** When the folder is chosen Studio looks, and the panel says what it found:

| The chosen folder | What Studio does | What the panel says |
| --- | --- | --- |
| A plain folder | Writes and updates the files. Keeps a small record inside the folder so it can update it next time | Nothing about Git or versions |
| The top of a Git repository (for example an empty folder where the author ran `git init`, or a folder published with today's "local Git folder" option) | On each publish: updates the files, then saves one version on the folder's current branch, named "Publish {title}", containing exactly the tour's files. Never sends it anywhere. **Earlier versions** lists them; **Put back** saves the earlier content as a new version. Files changed by hand are saved as a version first, after a confirmation. `Launch Tour.exe` is written to the folder but, as today, not into versions | "This folder is tracked by Git. Studio will save a version in it each time you publish, and you can put an earlier one back." |
| A folder inside a larger Git repository | Writes and updates the files; does not save versions (decision D11) | "This folder is part of a larger folder tracked by Git. Studio will update the files here and leave saving versions to you." |
| Tracked by Git, but Git is not installed on this computer | Writes and updates the files | "This folder is tracked by Git, but Git is not installed on this computer, so Studio will only update the files." |

Studio never turns a plain folder into a Git folder by itself. This is a change from today, where the tracked option creates the repository (2.9); the folders it created keep working, as the second row.

**States**: 5.6. Finished: "The folder is up to date. Written today at 14:10. It has the same tour you have here.", the folder with **Open folder**, and "To view the tour on a Windows PC without internet, run Launch Tour.exe in the folder."

### 5.9 GitHub

Mockup group "GitHub". The website is a Git repository on this computer, sent to a repository on GitHub. The repository is the product: anything that can read it can fetch the tour from it. Studio's part ends there.

**First setup** [`gh-signin`, `gh-code`, `gh-setup`]: sign in; then three things, each with a starting answer.

| Control | Starts as | Notes |
| --- | --- | --- |
| **Name on GitHub** | The tour title in address form | Checked as it is typed: "github.com/… is free. Studio will create it." / "… already holds a tour published from Studio … It is private." → **Connect to that tour** / "… already has something else. Choose another name." |
| **Who can see it on GitHub** | **Only you and people you give access** (private) | The other answer: **Anyone** (public): "Anyone can see and download the tour's files." Both work for creating, connecting and publishing. Nothing here needs the public to read it, so private is the safe start; today a repository created from the panel starts public (2.8) |
| **GitHub also serves it as a web page** | Off | Under it, off: "Leave this off if you already have another way to serve the tour." On: "Visitors open it at https://{account}.github.io/{name}/" |

Left as they start, this is exactly the owner's path: a private repository, no web page.

**The web page switch** is GitHub Pages, described as what it does. It is offered only when GitHub can serve the tour, and it never promises what GitHub may not give:

| Situation | The switch |
| --- | --- |
| Public repository, tour up to 1 GB | Available |
| Tour over 1 GB | Shown switched off with the reason: "Not available for this tour: GitHub serves web pages up to 1 GB, and this tour is 1.4 GB." Publishing to GitHub still works [`gh-setup-big`] |
| Private repository | Available, with the note: "The files stay private, but the web page is open to anyone with the link. GitHub offers a web page from private files on some plans only; Studio asks GitHub when you publish." Studio cannot know the answer in advance (2.9). If GitHub refuses, the tour is already on GitHub, still private, nothing is public, and the panel offers **Keep it private, without a web page** or **Make it public and serve the web page…** [`gh-pages-refused`] |
| The account may not manage the repository's web page, or the repository already serves a different website | Shown switched off with the reason |
| The repository is the account's own home page (`{account}.github.io`) | Refused as a name, as today |

When the author ticks the switch and has not yet chosen who can see it, **Anyone** is selected with it, because that works on every plan; choosing private again is one click and brings the note above. The current rule on plans is GitHub's to state: see [Creating a GitHub Pages site](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site).

The switch can be turned on or off later from Details [`gh-pages-on`, `gh-pages-off`]. Turning it off removes nothing from GitHub. A new repository uses the branch `main` whether or not the web page is on; today's refusal of `main` for Pages (2.9) is dropped for repositories Studio manages. A tour already published on `gh-pages` stays there.

**Finished** [`gh-synced`]: "On GitHub and up to date. Sent today at 14:10. GitHub has the same tour you have here." Then:

- the repository's address, `https://github.com/{owner}/{name}.git`, with **Copy address**. This is the one thing a person needs to point a server, or anything else, at it;
- under it, **Open on GitHub ↗**, whether it is private or public, and one sentence of benefit: "Your own server or another tool with GitHub access can read the tour at this address.";
- when the web page is on, a second row with its address and **Copy link**, "GitHub also serves it as a web page at this address.", and **Open tour** as the main button.

Without the web page there is no "Open tour" and no web address: today's panel has none on this path either (2.8), and the redesign does not add one.

**Updating, undoing, another computer, moving the folder**: 5.5, 5.6 and 5.11. A private repository behaves the same throughout; re-linking needs the signed-in account to have access to it, and says so if it has not.

**Details**: Published with (GitHub · {owner}/{name} ↗) · GitHub account (**Sign out**) · Who can see it on GitHub (**Change on GitHub ↗**) · Web page (Off · **Have GitHub serve it as a web page…** / GitHub serves it at … · **Turn off…**) · Website folder on this computer (**Open folder**, **Move…**) · Size · Scene files. Technical details: the repository's address in both forms (https and git@), the branch, the version ID, Git.

### 5.10 Cloudflare (specified now, built later under issue #2)

Mockup group "Cloudflare (outline, built later)". The tile is shown now with "Coming later" and cannot be chosen.

**What it is.** The tour's website is kept as a Git repository on this computer, as with GitHub, so versions and Put back work the same. Studio puts the large scene files in Cloudflare's object storage (R2) and the rest of the tour at a Cloudflare web address (Pages), and keeps the two in step on every publish. Issue #2's research recommends exactly this split and notes that Cloudflare now points new static sites towards Workers Static Assets; which of the two serves the site is settled when the destination is built.

**What goes where**, restated for today's formats (the research was written for RAD/RADC files and paged collision tiles):

| Goes to Cloudflare's storage | Stays with the tour at the web address |
| --- | --- |
| Each scene's splat, whole: a streamed SOGS folder (`lod-meta.json` or `meta.json`, every chunk manifest, every WebP texture, with relative paths and encoded names kept), or its single `.sog` archive. Background splats the same way | The viewer, `index.html`, `config/`, generated pages, images, audio, `licenses/`, a `404.html` so a missing file answers 404 and not the viewer |
| Each scene's voxel collision pair, together: `scene.voxel.json` and `scene.voxel.bin` | |
| Object-inspector `.sog` archives larger than the web address accepts for one file | Smaller object-inspector archives |

The published `config/hosting.json` (and, for moved object archives, the published `config/tour.json`) points at a storage folder that is new for each version. The project's own files are not changed.

**What it needs from the author**: a Cloudflare sign-in with permission for storage and for the web address; a **Name in the web address**. Optionally, later, an address of their own for the storage (the research advises against relying on Cloudflare's test address for real traffic). Nothing else.

**"Set up", in steps** (first publish): create the storage bucket; allow the tour's web address to read from it (GET and HEAD from that origin; expose the headers the viewer reads); make it readable by the public; create the web address; add `404.html`.

**"Maintain", in steps** (every publish): work out which storage files are new or changed; send those to a new versioned folder; write the published hosting configuration to point there; send the tour to the web address; verify; keep the storage folders of the newest few versions and remove older ones.

**What is verified**, from the tour's real web address: the version file shows the new version; one scene file, one texture and one collision file load from the storage with the right content types and are readable from that origin; a missing file answers 404; `.js` and `.mjs` come with a script type. For tours that still use RAD files: a byte-range request answers 206 with the right `Content-Range`.

**What can be undone**: **Put back** redeploys an earlier version of the tour, whose configuration points at that version's storage folder, which is why those folders are kept. Stopping publishing removes nothing on Cloudflare.

**What it must check before sending**: Cloudflare's limit for one file at the web address and its limit on the number of files (the research gives 25 MiB and 20,000 with the command-line upload); whether Cloudflare charges for the storage and use ("Cloudflare may charge for storage and use beyond its free allowance" is shown before the first publish).

**Why the panel does not change**: it uses the same tile, the same setup card (sign in, one name, one line saying what goes where), the same progress list with its own step names, the same finished state with a link row, the same Earlier versions and Details, and the same contract (5.13). 5.6 already has its column.

### 5.11 The website folder as a first-class thing (GitHub, and later Cloudflare)

This is the working folder Studio keeps for a GitHub destination. (For **A folder on this computer** the folder is the destination itself; 5.8.)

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
| It is a website folder made by Studio (its own Git folder at its top level, with a tour publishing record) | "That folder has other files in it. Choose an empty folder, or the folder this tour was published to before." |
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

**Re-link a published tour** (one operation behind **Set up this computer**, **Download it again** and **Connect**)

1. Work out where the tour is: from the project's publishing record, or from the pasted address (`https://github.com/owner/name`, `owner/name`, or the web page's `https://owner.github.io/name/`).
2. Sign in if needed. Check that this account may open and upload there. Private and public repositories are handled the same way; an account without access gets the `no-permission` problem.
3. Read the tour's publishing record from GitHub. Refuse if the repository holds something that is not a tour from Studio: "… has something else in it."
4. Compare IDs. Same as the project's: continue without a question. The project has none: show title, last published date and number of versions, then **Connect**. Different: "This is a different tour ('Museum'). If you connect, publishing from this project will replace it. Its versions are kept." with **Back** as the main button and **Connect anyway** beside it.
5. Choose the folder: the one next to the project. If it already holds this tour, adopt it and skip the download. Otherwise it must be empty or not exist. Show the download size (from GitHub) before starting.
6. Download the published branch into the folder. Only reads from GitHub.
7. Record the link in the project and the folder for this computer.

Nothing on GitHub changes. The first publish afterwards adds a version on top of the history there, as today's code already does (2.6).

**What is never overwritten without a confirmation**

| Thing | Rule |
| --- | --- |
| A version on GitHub that this computer did not publish | Confirmation "Publish your version over the one from …?"; the other version stays in Earlier versions |
| Files in the website folder changed by hand | Confirmation; they are first saved as a version |
| A file in the website folder that Studio did not put there, where the tour needs to write | Never overwritten. "The website folder has a file Studio did not put there, in a spot the tour needs: … Move or rename it, then publish again." |
| A different tour in the chosen repository | Never by accident: the name check and Connect both name the other tour first |
| Any folder | Never deleted by Studio |
| History on GitHub | Never rewritten; no force push |

### 5.12 Switching destination

Each of the three destinations keeps its own setup in the project's publishing record: its folder, its repository, its last publish. Choosing another one forgets nothing.

- **Change** on the folded line, or Details → **Publish somewhere else…**, shows the three tiles again, each with where it stands: "Up to date · 28 Nov", "Changes not sent", or nothing if never used [`switch`]. "Each place keeps its own setup. Publishing to one does not change the others."
- The panel shows one destination at a time, and opens on the one used last. The top-bar dot and tick describe that one.
- A project can therefore be on GitHub and also be written to a folder for handing over, which the Export dialog used to cover.
- Publishing to one never touches the others: a folder on this computer and GitHub's working folder are different folders.
- Changing *within* a destination (a different folder; a different repository) is under Details: **Use a different folder…**, or **Stop publishing to GitHub…** followed by setting it up again or **Connect**. Nothing is deleted on GitHub or on disk.

### 5.13 The destination contract

A destination is a module the panel talks to through one interface. Adding Cloudflare means adding a module, not changing the panel.

| A destination must provide | Purpose | A folder on this computer | GitHub | Cloudflare (later) |
| --- | --- | --- | --- | --- |
| `describe()` | Name, sentence, whether it is available yet, what it needs (account, Git), limits, what its link row shows | Nothing needed; no limits; the folder | Account and Git; 100 MiB a file; the repository's address | Account and Git; Cloudflare's limits; the tour's link |
| `setup` fields (0 to 3), `options` (0 to 2 switches, each with `available` and a reason), and `checkSetup(values)` | The few things only the author knows, checked as they are typed | Folder → empty / this tour's / something else; what Git found there. Option: download hosted files (only when the tour has any) | Name → free / holds this tour / holds something else; who can see it. Option: web page (available, or the reason it is not) | Name → free / taken |
| `status(record)` | Without changing anything: reachable, signed in, the newest version in the place, ahead or not | The folder's record | Sign-in state, GitHub's newest version | Sign-in state, the newest deployment |
| `preflight(tour, record)` | Everything knowable before building: requirements, missing files, limits, permission. Problems by code (6.5) | Folder checks | Size of each file, permission | File size and count, permission |
| `upload(site, record, progress, signal)` | Send the built site; report bytes; resumable; stops on `signal` | Update the folder | Batched upload | Storage files, then the tour |
| `verify(record)` | Is the new version where this destination promises it? done / pending / failed, with the service's message | The folder holds it | GitHub's newest version is the one sent; with the web page on, the web page shows it | The live tour shows it; storage files load |
| `versions(record)`, `rollback(record, version)` | List earlier versions; put one back as the newest. May answer "no versions kept" | When the folder is tracked by Git | Always | Always |
| `attach(address)` | Re-link an existing published tour on this computer (5.11) | Find the folder | From the repository's or web page's address | From the tour's link |
| `forget(record)` | Stop publishing; changes nothing in the place | | | |

Shared by all destinations and not theirs to reimplement: building the site (`exportTour`), keeping the website folder as a Git repository where versions are kept, the fingerprint, the publishing record, the progress list, the wording, the confirmations.

### 5.14 Every control removed, and why that is safe

| Removed | Why it is safe |
| --- | --- |
| The three option tiles **Export an untracked folder** / **Publish to a local Git folder** / **Publish locally and push to GitHub Pages** | Replaced by the three destinations. The first two are **A folder on this computer** (tracking detected instead of asked); the second with "Push published versions to GitHub" and the third are **GitHub** (web page off or on). 7.3 maps every existing project |
| **Export tour** dialog and its **Asset delivery** select | **A folder on this computer** is that export, and it updates in place instead of demanding an empty folder each time. The select becomes one tick box shown only when the tour has hosted files, starting on the dialog's default |
| **Omit local splats; I will upload them separately**, and the slim **File → Export tour** dialog kept for it after J | In an untracked export this produced a site whose scenes did not load until `config/hosting.json` was edited by hand. The supported way is to give the address in **Scene files** and check it; then exactly the scenes found there are left out of every publish (5.16). The `tour:export` handler stays only for the Electron checks' export helper (`scripts/export-tour-portable.mjs`) and no longer takes `omitSplats` |
| **Publishing options** button | The panel is the top-bar button now |
| **Local website folder** + **Choose website folder…** in GitHub's main flow | Automatic place; **Open folder**, **Move…** and Find stay under Details and in the missing-folder state. Existing folders are kept where they are |
| **Website branch** | No visitor ever sees it. New repositories use `main`; a tour published on another branch keeps it from its record, and re-linking reads it from GitHub |
| **Push published versions to GitHub** checkbox | It is the GitHub destination itself |
| **Website asset delivery** select (in the publishing tab) | "Download hosted assets too" made the *website* carry copies of files that are already online. Tours that had it on keep doing so (7.3); it is not offered for a new GitHub destination. A folder on this computer is the way to get everything in one place |
| **Leave local splats out; use configured HTTPS asset URLs** | No effect when accepted (2.6) |
| **Refresh connection**, panel **Refresh** | Automatic (5.4) |
| **Sign out** in the main flow | Details → GitHub account → **Sign out** |
| **New repository** ▸ owner, name, **Create … repository** | One field, **Name on GitHub**; created on Publish. Organisation: type `organisation/name` |
| **Repository visibility** select inside that collapsed section | Kept as a choice and made visible: **Who can see it on GitHub**, two answers, on the setup screen |
| **GitHub repository** text field | Filled by the name field, or by Connect for an existing one. Shown, with **Copy address**, as the link row |
| **Prepare website**, the review, **Publish locally & push to GitHub**, **Discard prepared website** | One **Publish** / **Publish changes**. The review's facts are in the progress list and Details. Who can see it is chosen on the setup screen. The checks the review existed for (wrong folder, wrong branch, another site) are now refusals or named confirmations |
| **Check publication** | Automatic; **Check again** appears only while the web page has not caught up |
| **GitHub Pages settings ↗** in the normal state | Shown only when GitHub needs a setting changed |
| **Project backup · push saved authoring versions** in the publishing tab | Moves to Tour history as **Online backup of the project** |
| Tour settings → **Delivery** tab; Tools → Hosting & delivery | **Splat asset base URL**, **Collision asset base URL** and the per-scene overrides become Details → Scene files → **Host them somewhere else…**: one address, checked on the spot, with the two rarer fields behind one collapsed row [`scenefiles`]. The values still live in `config/hosting.json`, so existing projects and published sites are unchanged. **Validate project** stays in the Tools menu. The size is in the panel. "Project folder" moves to the Tour tab. Cloudflare will fill these in by itself |
| **Hosting size** section in Tour history | The size is in the Publish panel |
| In Tour history: **Repository & remote setup** (New GitHub / GitLab repository links, Remote name, Repository URL, Add / Edit / Update remote, the `git push` line, second author fields, Choose git.exe…) | **Online backup of the project** does the job for GitHub. Remotes that already exist keep working and are offered when there is more than one. Name on versions and turning history off move to that dialog's Details. See decision D5 |

### 5.15 Tour history, and window sizes

Tour history becomes its own dialog with one title. It keeps Save version, the version list, Compare and Restore. It gains **Online backup of the project** (today's "Project backup") and a Details row for the name on versions and turning history off. Its own redesign is out of scope here; the mockup state "Tour history (what moves here)" shows where things land.

The tallest states are Earlier versions open with a confirmation (756 px) and GitHub's setup screen (about 650 px). At the Studio's minimum window (1050 × 700) the panel is limited to 88% of the height and scrolls inside itself, as today's dialogs do; `render-mockup.mjs` checks that the last line can be reached.

### 5.16 Scene files hosted somewhere else (owner's decision, 4 December)

An author may host some scenes' files somewhere else and keep others with the tour. Where they are hosted is `config/hosting.json`, as before: one address for the whole tour (`assetBaseUrl`, which every scene without an address of its own and every Gaussian splat background follows), an address per scene (`sceneUrls`), and one for collision files (`collisionBaseUrl`). A scene can have its files in the project and be hosted at the same time; that is the case this section is about.

**The rule.** A scene's local files are left out of a publish, for every destination, when the scene is set as hosted at an address **and** Studio's **Check scene files** found every one of its files there (the scene file and its companions). Nothing else changes what is sent: a scene that is not set as hosted, or whose check failed or never ran, is published exactly as a scene without hosting. There is no tick box; setting the address and checking it is the instruction.

- Studio keeps what each check found in the private record (`sceneFiles`, 7.1): a file group that was found is kept with its address; a check that does not find it at that same address removes it. Changing the address makes the scene unchecked until it is checked there.
- When a publish runs (and for its size, its "up to date" fingerprint and the status), Studio works out the hosting the published tour uses (`publishedHosting`, `desktop/publish-scene-host.cjs`): a scene with its own address that was not found there gets its own project path as its address; when anything that follows the tour's one address was not found there, the published `assetBaseUrl` goes back to `./` and each scene that was found keeps the address as its own. A background has no address of its own, so it is then published with the tour. Collision files are hosted all together or not at all. The published `config/hosting.json` therefore never points at a file that was not found.
- **Also download** for a folder on this computer (L6) still wins for that publish: the folder gets every file, as before.
- Size, the GitHub 1 GB check, the write-only-what-changed reuse, Cloudflare's 25 MiB split and its storage summary are all worked out from that published hosting, so they count only what is written.
- A tour that sent a scene's files before and now leaves them out: the next publish removes them from the published place by each destination's normal update (a folder on this computer: only files Studio put there; GitHub: one ordinary version; Cloudflare: the new version no longer lists them).
- Where the files come from: Studio keeps them in the project folder, mostly in its `imports` folder; the Scene files screen says so (D15). Studio does not copy them anywhere for the author.
- Projects that set an address before this rule have no check recorded, so their scenes are sent until the author checks them once; the panel says so (D17) and the dot shows changes.

---

## 6. Wording

Rules: sentence case; a button says what happens; no "branch", "remote", "push", "commit", "fetch", "merge", "clone", "untracked", "asset", "splat", "URL" outside Technical details; "repository" only for the address on GitHub; "Git" only where a folder tracked by Git is detected and where Git for Windows must be installed. Nothing anywhere tells the author how a server should fetch the tour. Dates as `2 Dec 2026, 14:10`; "today at 14:10" on the same day. Sizes in MB or GB with at most one decimal. `{…}` marks a value; `{place}` is `{owner}/{name}` on GitHub.

### 6.1 Entry points and choosing

| ID | Where | Text |
| --- | --- | --- |
| E1 | Top bar main button | Publish |
| E2 | Its tooltip, changes | Changes not published yet |
| E3 | Its tooltip, in sync | Published and up to date |
| E4 | File menu | Publish tour… |
| E5 | Tools menu | Tour history |
| E6 | Help menu | Publishing help |
| E7 | Panel eyebrow | PUBLISH TOUR |
| E8 | Panel close button (label) | Close |
| C1 | Headline | Publish this tour |
| C2 | Sentence | Choose where it goes. You can use more than one. |
| C3 | Tile 1 | **A folder on this computer** — The complete tour in a folder, with a launcher that runs it on any Windows PC without internet. Hand it over, or upload it to a host yourself. |
| C4 | Tile 2 | **GitHub** — The tour's website is kept on GitHub with every version. Publishing sends only what changed, and anything that can read from GitHub, your own server for example, can pick up those changes. GitHub can also serve it as a web page. |
| C5 | Tile 3 | **Cloudflare** — For large tours. The big scene files go to Cloudflare's storage and the tour to a Cloudflare web address. Studio sets both up and keeps them in step. |
| C6 | Tile 3 tag, until built | Coming later |
| C7 | Tile tags once used | Up to date · {date} / Changes not sent / Changes not written / Needs attention |
| C8 | Under the tiles, once one is used | Each place keeps its own setup. Publishing to one does not change the others. |
| C9 | Chooser folded | Publishing with **{destination}** · Change |
| C10 | Footer | Already published from another computer? Connect this project to it. |
| C11 | Copy of a published project | This project is a copy of one that publishes to {place}. Publishing from here would replace that tour. · Publish somewhere new · Keep publishing there |

### 6.2 A folder on this computer

| ID | Where | Text |
| --- | --- | --- |
| L1 | Field | Folder · **Change…** |
| L2 | Folder not usable | That folder has other files in it. Choose an empty folder, or the folder this tour was published to before. / The folder can't be inside the project folder, or the other way round. Choose a different place. / Studio can't write to that folder. / That folder holds an unfinished publish that this project did not start. Choose an empty folder, or the folder this tour was published to before. / That folder holds a tour website this project did not publish. Choose an empty folder, or the folder this tour was published to before. |
| L3 | Folder tracked by Git | This folder is tracked by Git. Studio will save a version in it each time you publish, and you can put an earlier one back. |
| L4 | Folder inside a larger Git repository | This folder is part of a larger folder tracked by Git. Studio will update the files here and leave saving versions to you. |
| L5 | Tracked, but Git not installed | This folder is tracked by Git, but Git is not installed on this computer, so Studio will only update the files. |
| L6 | Tick box, only when the tour has hosted files | Also download the {n} scene files this tour loads from the internet, so the folder works offline (about {size} more) / Also download the scene file this tour loads from the internet, so the folder works offline (about {size} more) |
| L7 | Main button | Publish · About {size} |
| L8 | Under it | The folder gets the whole tour and Launch Tour.exe, which runs it on a Windows PC without internet. |
| L9 | Steps | Checking the tour · Building the website · Writing the folder · Checking the folder · {done} of {total} files / {done} of 1 file · {sent} of {total} |
| L10 | Beside Stop | Stopping is safe. Studio finishes or undoes the file it is writing. |
| L11 | Finished, headline | The folder is up to date |
| L12 | Its sentence | Written {when}. It has the same tour you have here. |
| L13 | Link row | {folder} · Open folder |
| L14 | Under it | To view the tour on a Windows PC without internet, run Launch Tour.exe in the folder. |
| L15 | Changes, headline | You have changes that are not in the folder |
| L16 | Its sentence | The folder has the version from {date}. |
| L17 | Missing, headline | Studio can't find the folder |
| L18 | Its sentence | It was at {folder}. |
| L19 | Buttons | Write it again there · I moved it. Find it… · Use a different folder… |
| L20 | Missing, tracked folder | Its earlier versions were kept only in that folder. If it is gone, they are gone with it. |
| L21 | Interrupted | The folder was not finished — Some files were written before it stopped. Publish again to finish it. |
| L22 | Details rows | Published with: A folder on this computer · Folder (Open folder · Use a different folder…) · Versions: Kept in the folder by Git / Not kept. A folder tracked by Git keeps them. · Size: {size} · includes Launch Tour.exe |
| L23 | A page loads from the internet | "{page}" loads something from the internet ({file}), so the folder would not work offline. Bundle that file with the page, or untick the download box, then publish again. |

### 6.3 GitHub

| ID | Where | Text |
| --- | --- | --- |
| G1 | Before sign-in | First, sign in to GitHub. Your browser opens for this; Studio never sees your password. · Sign in to GitHub · Then check the name and publish. About {size}. |
| G2 | Code | Enter this code on the GitHub page that just opened: · Copy code · Open the page again · Cancel · Waiting for you to finish in the browser… |
| G3 | Signed in | Signed in to GitHub as **{account}** · Use a different account |
| G4 | Field | Name on GitHub |
| G5 | Name is free | github.com/{place} is free. Studio will create it. |
| G6 | Name holds a Studio tour | github.com/{place} already holds a tour published from Studio: "{title}", last sent {date}. It is private / public. · Connect to that tour · or type a different name |
| G7 | Name holds something else | github.com/{place} already has something else. Choose another name. |
| G8 | Name is the account's own page | That name is your GitHub account's own page. Choose another name. |
| G9 | Name not allowed | Use letters, numbers, hyphens and full stops. |
| G10 | Choice | Who can see it on GitHub |
| G11 | Answer 1 | **Anyone** · public. Anyone can see and download the tour's files. |
| G12 | Answer 2 (starts here) | **Only you and people you give access** · private. |
| G13 | Switch | GitHub also serves it as a web page |
| G14 | Under it, off | Leave this off if you already have another way to serve the tour. |
| G15 | Under it, on | Visitors open it at {web page address} |
| G16 | Under it, on and private | The files stay private, but the web page is open to anyone with the link. GitHub offers a web page from private files on some plans only; Studio asks GitHub when you publish. |
| G17 | Under it, not available | Not available for this tour: GitHub serves web pages up to 1 GB, and this tour is {size}. / Not available: this GitHub account may not change the web page of {place}. / Not available: {place} already serves a different website. |
| G18 | Main button | Publish · About {size} |
| G19 | Under it | The first publish sends everything. After that, only what changed. |
| G20 | Steps | Checking the tour · Building the website · Sending to GitHub · {sent} of {total} · Checking GitHub has it · Waiting for GitHub to show the web page |
| G21 | Upload done | Sent to GitHub · {total} |
| G22 | Beside Stop | Stopping is safe. GitHub does not change until everything has been sent. |
| G23 | Finished, headline | On GitHub and up to date |
| G24 | Its sentence | Sent {when}. GitHub has the same tour you have here. |
| G25 | Link row | {repository address} · Copy address |
| G26 | Under it | Open on GitHub ↗ · Private / Public. Your own server or another tool with GitHub access can read the tour at this address. |
| G27 | Second link row, web page on | {web page address} · Copy link — GitHub also serves it as a web page at this address. |
| G28 | Buttons | Open tour (web page on) · Nothing new to publish. |
| G29 | Changes, headline | You have changes that are not on GitHub |
| G30 | Its sentence | GitHub has the version from {date}. |
| G31 | Main button | Publish changes |
| G32 | Cannot check | Studio can't check GitHub right now. Showing what it knew {when}. |
| G33 | Web page behind, headline | On GitHub. The web page is not showing it yet |
| G34 | Its sentence | GitHub has the new version and normally updates the web page within a minute or two. Studio keeps checking. |
| G35 | GitHub refuses a web page from private files, headline | On GitHub, but GitHub will not serve it as a web page |
| G36 | Its sentence | GitHub does not offer a web page from private files on this account's plan. The tour is on GitHub and still private. Nothing is public. |
| G37 | GitHub's own words | GitHub says: {message} |
| G38 | Buttons | Keep it private, without a web page · Make it public and serve the web page… |
| G39 | Confirmation | Make it public on GitHub? — Anyone will be able to open the tour at {web page address} and download its files from GitHub, including earlier versions. — Make it public and serve the web page · Cancel |
| G40 | Web page could not be built | On GitHub, but GitHub could not build the web page — {GitHub's message} — Publish again · Turn the web page off |
| G41 | Turn on later | Have GitHub serve it as a web page? — Visitors will be able to open the tour at {web page address} (private: The files on GitHub are private. The web page would still be open to anyone with the link, and GitHub offers this on some plans only; Studio asks GitHub now.) — Turn the web page on · Cancel |
| G42 | Turn off later | Stop GitHub serving it as a web page? — {web page address} stops working once GitHub has taken it down, usually within a few minutes; until then it may still show the tour. The tour stays on GitHub with every version. — Turn the web page off · Cancel |
| G43 | Details rows | Published with: GitHub · {place} ↗ — GitHub account: {account} · Sign out — Who can see it on GitHub: Only you and people you give access (private) / Anyone (public) · Change on GitHub ↗ — Web page: Off · Have GitHub serve it as a web page… / GitHub serves it at {address} · Turn off… — Website folder on this computer · Open folder · Move… — Size: {size} (web page on: of 1 GB that GitHub serves as a web page) |
| G44 | Technical details | Repository: {https address} · {git@ address} — Branch — Version ID — Git (**Choose another…**) — Hosted files are copied into the tour (**Stop copying**) |
| G45 | Stop publishing | Stop publishing to GitHub from this project? — The tour stays on GitHub, and the website folder stays on this computer. Studio just forgets the link. You can connect again later. — Stop publishing · Cancel — To remove the tour from GitHub, delete it there: {place} ↗ |

### 6.4 Earlier versions

| ID | Where | Text |
| --- | --- | --- |
| V1 | Section | Earlier versions ({count}) |
| V2 | Version row | {date} — Project version "{name}" / Edits not saved as a project version / Changes made outside Studio / Put back from {date} |
| V3 | Badge | Newest |
| V4 | Row button | Put back |
| V5 | Under the list | Putting a version back does not change your project. Nothing is deleted from this list. |
| V6 | Confirmation, GitHub | Put the version from {date} back? — GitHub's newest version will be the tour as it was on {date}. Your project is not changed, and today's version stays in this list. — Put it back · Cancel |
| V7 | Confirmation, folder | Put the version from {date} back? — The folder will hold the tour as it was on {date}. Your project is not changed, and today's version stays in this list. — Put it back · Cancel |
| V8 | After, headline | An earlier version is on GitHub / An earlier version is in the folder |
| V9 | After, sentence | The newest version on GitHub is now the one from {date}. Your project has newer changes. |
| V10 | After, main button | Publish my project |
| V11 | After, hint | To make your project match what is on GitHub, restore it from Tools → Tour history. |
| V12 | Nothing had changed | Nothing had changed, so no new version was made. |
| V13 | Put back or delete earlier versions while a publish runs | Wait until publishing has finished. |

### 6.5 Problems, by cause

Each problem has a code, so the same wording is used whichever destination reports it. "{place unchanged}" is "GitHub has not changed." for GitHub, "The tour online has not changed." for Cloudflare, and is left out for a folder. The technical text is kept under **What went wrong**, without Electron's `Error invoking remote method` prefix.

| Code | Headline | Sentence | Buttons |
| --- | --- | --- | --- |
| `upload-interrupted` | The upload did not finish | {sent} of {total} were sent before the connection dropped. {place unchanged} / {sent} of {total} was sent before the connection dropped. {place unchanged} | Continue upload · Not now |
| `upload-stopped` | The upload was stopped | {sent} of {total} were sent. {place unchanged} / {sent} of {total} was sent. {place unchanged} | Continue upload · Not now |
| `files-missing` | {count} files this tour needs are missing / 1 file this tour needs is missing | Nothing was published. Put the files back, or choose them again in the scene, then try again. / Nothing was published. Put the file back, or choose it again in the scene, then try again. | Check again |
| `file-too-large` | One file is too large for GitHub | GitHub accepts files up to 100 MB. Nothing was sent. (The files, scene name first, with sizes) | Host the scene files somewhere else… · Publish somewhere else… |
| `web-page-behind` | On GitHub. The web page is not showing it yet | GitHub has the new version and normally updates the web page within a minute or two. Studio keeps checking. | Check again · Open tour |
| `service-says` | (line inside a problem) | GitHub says: {message} | |
| `web-page-refused` | On GitHub, but GitHub will not serve it as a web page | GitHub does not offer a web page from private files on this account's plan. The tour is on GitHub and still private. Nothing is public. | Keep it private, without a web page · Make it public and serve the web page… |
| `web-page-failed` | On GitHub, but GitHub could not build the web page | GitHub has the new version, but reported a problem building the web page, which still shows the version from {date}. | Publish again · Turn the web page off |
| `no-permission` | This GitHub account can't change the tour | {account} is not allowed to open or upload to {place}. Sign in with the account that owns it, or ask its owner to add you. | Sign in with a different account · Publish somewhere else… |
| `place-gone` | Studio can't find the tour on GitHub any more | {place} was deleted or renamed, or this account can no longer open it. | Connect to it at its new address · Publish somewhere else… |
| `published-missing` | The tour is no longer on GitHub | {place} is still there, but the tour Studio sent is not in it. It may have been deleted on GitHub. Publishing puts this project's tour there again. | Publish my project · Check again |
| `folder-changed` | The website folder was changed outside Studio | Publishing replaces the changed files. Studio first keeps them as an earlier version, so you can get them back. | Keep a copy and publish · Open website folder · Cancel |
| `file-in-the-way` | A file is in the way | The website folder has a file Studio did not put there, in a spot the tour needs: {file}. Move or rename it, then publish again. | Open website folder · Try again |
| `folder-moved-during` | The website folder changed while Studio was publishing | Nothing was uploaded. Publish again. | Publish again |
| `looks-private` | Studio stopped before uploading | {file} looks like it contains a password or key. Nothing was uploaded. Take it out of the tour, then publish again. | Check again |
| `private-in-history` | Studio stopped before uploading | These files are private and are in the website folder's earlier versions: {files}. Nothing was uploaded. Removing them needs a separate tool; see Technical details. | Open website folder |
| `no-space` | Not enough free space | There is not enough free space on {drive} to build the website (about {size} needed). | Move the website folder… · Try again |
| `website-inside-git` | The project folder is inside a folder Git already tracks | Studio puts the website folder next to the project folder, and that place is inside {folder}, which Git already tracks. Nothing was created on GitHub. Move the project folder out of {folder}, then try again. | Try again |
| `git-missing` | Publishing to GitHub needs Git for Windows | A free tool Studio uses to send tours to GitHub and keep earlier versions. Install it with the default choices, then come back here. | Get Git for Windows ↗ · Check again |
| `git-missing` links | | Already installed somewhere unusual? Choose git.exe… · A folder on this computer needs nothing installed. Choose that instead | |
| `git-old` | Git on this computer is too old | Studio needs Git 2.30 or newer. Install the current Git for Windows, then come back here. | Get Git for Windows ↗ · Check again |
| `no-github-support` | This copy of Studio can't sign in to GitHub | It was built without the GitHub sign-in tool. Install Studio from its release page. | |
| `sign-in-needed` | Sign in to GitHub to publish | Studio is not signed in to GitHub on this computer. Your browser opens for this; Studio never sees your password. | Sign in to GitHub |
| `sign-in-permission` | Signed in as {account}, but without permission to publish | This sign-in does not let Studio change files on GitHub. It needs the "{permission}" permission. Sign in again and allow it when GitHub asks. | Sign in again · Publish somewhere else… |
| `sign-in-other-host` | Signed in to {host}, not to github.com | Studio publishes to github.com. Sign in to github.com; the sign-in to {host} stays as it is. | Sign in to github.com |
| `sign-in-unreachable` | Studio can't reach GitHub | Studio could not check the GitHub sign-in. Check your internet connection, then check again. Nothing has changed. | Check again |
| `sign-in-check-failed` | Studio could not check the GitHub sign-in | The GitHub sign-in tool gave an answer Studio did not expect. Its own message is in Technical details. | Check again · Sign in again |
| `published-by-earlier` | Published by an earlier version of Studio | {place} was published by an earlier version of Studio, and this version can't connect to it. Open the tour's project, publish it again from there, then connect to it here. |  |
| `no-answer` | GitHub did not answer | Check your internet connection, then try again. GitHub has not changed. | Try again |
| `took-too-long` | That took too long and was stopped | Nothing was changed. Try again. | Try again |
| `sign-in-cancelled` | (line) | Sign-in was cancelled. | |
| `sign-in-failed` | (line) | Sign-in did not finish. Try again. | |
| `unexpected` | Something went wrong | Studio did not expect this. {place unchanged} | Try again |
| Section | | What went wrong | |

### 6.6 Moved, missing, new computer (GitHub)

| ID | Where | Text |
| --- | --- | --- |
| M1 | Folder missing, headline | Studio can't find this tour's website folder |
| M2 | Sentence | It was at {folder}. GitHub is not affected. |
| M3 | Buttons | Download it again · I moved it. Find it… |
| M4 | Hint | Download it again gets the tour and its earlier versions from GitHub (about {size}) and puts them at {folder}. Use a different place… |
| M7 | Found, headline | Found it |
| M8 | Found, sentence | This is the website folder for "{title}", last published {date}. |
| M9 | Found, facts | New place · Earlier versions: {count}, all present |
| M10 | Found, buttons | Use this folder · Back |
| M11 | Refusals | Studio can't open that folder. / The website folder can't be inside the project folder, or the other way round. Choose a different place. / That folder has other files in it. Choose an empty folder, or the folder this tour was published to before. / That folder is the website for a different tour ("{title}"). / That folder is inside another folder that Git already tracks. Choose a different place. / That folder is a linked Git worktree, which Studio can't publish into. Choose a different place. / That folder is empty. Choose the folder this tour was published to before. |
| M12 | New computer, headline | On GitHub, but not set up on this computer |
| M13 | Sentence | This tour was published from another computer. To publish from here, Studio signs in to GitHub and makes a website folder on this computer. |
| M14 | Buttons | Set up this computer · Publish somewhere else… |
| M15 | Hint | The folder will be {folder} (about {size}, earlier versions included). Use a different place… Nothing on GitHub changes until you publish. |
| M16 | Downloading, headline | Getting the published tour… |
| M17 | Sentence | This only downloads. Nothing on GitHub changes. |
| M18 | Steps | Signed in as {account} · Found "{title}" on GitHub · Downloading · {done} of {total} · Checking the folder |
| M19 | Connect, headline | Connect to a tour that is already on GitHub |
| M20 | Sentence | Use this when the tour was published before, from another computer or another copy of the project. |
| M21 | Field and button | Address on GitHub · Find it |
| M22 | Hint | Paste the repository's address, or the web page's address if GitHub serves one. |
| M23 | Not a GitHub address | That is not an address on GitHub. Paste the repository's address. |
| M24 | Nothing there | Studio did not find a tour published from Studio at that address, or this account can't open it. |
| M25 | Found, headline | Found "{title}" |
| M26 | Found, same tour | It matches this project. |
| M27 | Found, facts | On GitHub: {place} · private / public · Last published · Earlier versions · Web page: Off / {address} · Website folder (**Change…**) |
| M28 | Buttons | Connect · Back |
| M29 | Hint | Connecting downloads the published tour (about {size}). Nothing on GitHub changes until you publish. |
| M30 | Found, different tour | This project ("{project}") is a different tour from "{title}". Studio puts "{title}" in a new project folder next to this one and opens it there. Connecting this project instead makes publishing from it replace "{title}" on GitHub; its versions are kept. |
| M31 | Buttons for M30 | Open the downloaded tour · Connect this project anyway · Back |
| M32 | Updated elsewhere, headline | The tour on GitHub was updated from somewhere else |
| M33 | Sentence | A newer version was sent on {date}, not from this computer. Your project here does not include those changes. |
| M34 | Buttons | Publish my version… · Leave it as it is |
| M35 | Hint | To carry on from the other version, open the project on the computer it was published from. |
| M36 | Confirmation title | Publish your version over the one from {date}? |
| M37 | Confirmation text | This project's tour becomes the newest version on GitHub. The version from {date} is kept in Earlier versions and can be put back. |
| M38 | Confirmation buttons | Publish my version · Cancel |
| M39 | Sign-in needed, headline | Sign in to GitHub to publish |
| M40 | Sentence | Last published from here on {date}. Studio can't check GitHub until you sign in. |
| M41 | Move, headline | Move the website folder |
| M42 | Sentence | Studio copies the folder with its earlier versions, checks the copy, then uses the new place. |
| M43 | Facts | From · To (**Choose…**) · Space needed: {size} · {free} free on {drive} |
| M44 | Check passed | The new place is empty and is not inside the project folder. |
| M45 | Check failed | The new place has files in it. Choose an empty folder. / There is not enough room on {drive}. / (M11 lines 2 and 5) |
| M46 | Buttons | Move · Cancel |
| M47 | Hint | The old folder is left where it is. You can delete it yourself afterwards. |
| M48 | After | The website folder is now at {new}. The old folder is still at {old}. Show old folder |
| M49 | Move failed | The move did not finish, so Studio is still using {old}. Nothing was lost. |
| M50 | Found, empty project | This project is empty. Studio puts "{title}" in this project's folder and opens it here. |
| M51 | Buttons for M50 | Download and open · Back |
| M52 | After opening the downloaded tour | Studio downloaded "{title}" from GitHub and opened it. The project is at {folder}. Its website folder is at {website}. |
| M53 | Changed outside Studio, headline | The tour on GitHub was changed outside Studio |
| M54 | Sentence | {files} changed on GitHub, not through Studio. Publishing from here puts this project's tour back over them; files that are not part of the tour stay. The changed version is kept in Earlier versions. |
| M55 | More files | {files} and {count} more |
| M56 | Nothing there yet | Nothing is published at {place} yet. Publish the tour there from its project first. |
| M57 | Something else there | {place} has something else in it, not a tour published from Studio. |

### 6.7 Scene files, Tour history, Cloudflare

| ID | Where | Text |
| --- | --- | --- |
| D1 | Section | Details |
| D2 | Common rows | Scene files: Included with the tour · Host them somewhere else… / Loaded from {address} · Change… |
| D3 | Common buttons | Publish somewhere else… |
| D4 | Sub-section | Technical details |
| D5 | Scene files, headline | Host the scene files somewhere else |
| D6 | Sentence | For large tours. Upload the scene files to your own storage, then tell Studio where they are. The rest of the tour still goes where you publish it. |
| D7 | Field | Web address of the folder that holds the scene files |
| D8 | Found | Studio found all {count} scene files there. They will not be sent with the tour (saves {size}). / Studio found the scene file there. It will not be sent with the tour (saves {size}). |
| D9 | Not found | Studio could not find {count} of {total} scene files there: {names}. Check the address, or upload them first. / Studio could not find 1 of {total} scene files there: {names}. Check the address, or upload it first. / Studio could not find the scene file there: {names}. Check the address, or upload it first. |
| D10 | Not https | The address must start with https:// |
| D11 | Collapsed row | Collision files or one scene somewhere different |
| D12 | Fields in it | Web address of the folder that holds the collision files · {scene} · web address of this scene's file |
| D13 | Buttons | Done · Put them back with the tour |
| D14 | Some found | {found} of {total} scenes are there. They will load from that address and are not sent with the tour (saves {size}). The other scenes are still sent with the tour. / 1 of {total} scenes is there. It will load from that address and is not sent with the tour (saves {size}). / The other scene is still sent with the tour. |
| D15 | Where the files are | The scene files are in the project folder, in its imports folder. Upload that folder as it is into the folder at the address, so every file keeps its place. |
| D16 | Panel, before publishing | {n} of {total} scenes load from where you host them and are not sent with the tour. / 1 of {total} scenes loads from where you host it and is not sent with the tour. / The scene loads from where you host it and is not sent with the tour. |
| D17 | Panel, before publishing | {n} of {total} scenes set to load from where you host them are still sent with the tour, because Studio has not found their files there. Check them in Scene files. / 1 of {total} scenes is set to load from where you host it, but is still sent with the tour, because Studio has not found its files there. Check it in Scene files. / The scene set to load from where you host it is still sent with the tour, because Studio has not found its files there. Check it in Scene files. |
| H1 | Tour history, eyebrow and title | TOUR HISTORY · Saved versions of this project |
| H2 | Save row and list | Name for this version · What changed? · Save version · Compare · Restore… |
| H3 | Backup card | **Online backup of the project** — Keeps the editable project and its saved versions on GitHub, separately from the published tour. Backed up {date} to {place} ↗ · Back up now |
| H4 | Details | Name on versions · History: On · Turn off… |
| K1 | Cloudflare, before sign-in | First, sign in to Cloudflare. Your browser opens for this; Studio never sees your password. |
| K2 | Field | Name in the web address — Your link will be {address} |
| K3 | What goes where | Studio will put the {n} scene files and their collision files ({size}) in Cloudflare's storage, and the rest of the tour ({size}) at the web address. Cloudflare may charge for storage and use beyond its free allowance. |
| K4 | Steps | Checking the tour · Building the website · Sending scene files to Cloudflare's storage · Sending the tour · Checking the live tour |
| K5 | Finished | Online and up to date — Published {when}. Cloudflare is showing the same tour you have here. — {address} · Copy link · Open tour |
| K6 | Details rows | Published with: Cloudflare · {name} — Scene files: In Cloudflare's storage · {size} · this version and the {n} before it — The tour: {size} at {address} — Website folder on this computer |

---


### Scenes not ready for visitors (issue #44)

Shown when Publish is pressed, for every destination, before anything is sent: one line per scene whose card picture or Walk visitors will not get (the lines are in `sceneReadinessWording`, src/publish-wording.ts). A warning only: Publish anyway sends the same request with the same settings, and the published copy leaves out what cannot be shown. Each line has Show scene. A scene or view whose 3D preview for VR was captured by an earlier Studio (specs/vr-home README section 6) has a line too: its VR cards show the flat picture until the Studio captures it again when the scene is opened (or the view shown) there.

| ID | Where | Text |
|---|---|---|
| W1 | Headline | Some scenes are not ready for visitors |
| W2 | Sentence | You can publish anyway. Your settings stay as they are, and the published tour leaves out what cannot be shown. |
| W3 | Buttons | Publish anyway · Back |
| W4 | Each line | Show scene |
| W5 | While the panel reads the tour and where it is published (a turning ring beside it) | Checking this tour and where it is published. A large tour can take a minute. |
| W6 | While Studio reads its saved Cloudflare connection (a turning ring beside it) | Checking the Cloudflare connection. |
| W7 | Headline of the publishing view before its first stage reports | Getting ready to publish |
| W8 | Beside a turning ring under W7 | Checking the tour and the place it goes to. Nothing has been sent yet. |
| W9 | Instead of "up to date" until Studio has read what is there now and found the version this project last sent (GitHub, Cloudflare; issue #48): while it checks, with a turning ring / when it could not check | Last sent {when} — Checking what {destination} has now. / Studio could not check {destination} just now. — Try again |
| W10 | Instead of "An earlier version is on GitHub / online" until Studio has read the place's current version (issue #48 rule, with W9's checking and could-not-check lines) | Earlier version put back {when} |
| W11 | Instead of "could not check" when there is nothing to compare: the record names no version (an old record, or a tour connected from its link) / the place has no version online | Studio has no note of which version this project last sent, so it cannot compare it with what {destination} has now. Publishing again lets it check from then on. / {destination} has no version of this tour online. Publishing puts this project's tour there. |
| W12 | Under a Stop that is not available, in place of the stopping note (folder / GitHub / Cloudflare): the last part of a publish, when the place may already have changed | Stop is not available now: the folder may already have the new version. / Stop is not available now: GitHub may already have the new version. / Stop is not available now: Cloudflare may already be showing the new version. |
| W13 | Under Stop while GitHub builds the web page | The files are already on GitHub. Stopping only stops waiting for the web page. |
| W14 | When preparing a move of the website folder failed / when the choice for a copied project could not be saved | Studio could not prepare that move. Nothing was moved. / Studio could not save that choice. No publication was changed. |

## 7. What is stored where

### 7.1 The rule

**What the tour is published to travels with the project. Where this computer keeps its working copy stays on this computer.** Each destination has its own entry, so using one never disturbs another.

| Where | File | Holds | Why there |
| --- | --- | --- | --- |
| Project, private | `.spark-tour-publish.json`, version 2 | `current` (the destination shown last) and `places`, with one entry per destination used: **`local`**: `siteId`, the folder as last used (`folder`), `includeHosted`, `last`. **`github`**: `siteId`, `repository`, `branch`, `private` (as last seen), `webPage` (on or off) and its address, `includeHosted` (migrated tours only), `last`. **`cloudflare`** (later): `siteId`, the name, the storage, `last`. Each `last` is {`revision`, `commit`, `publishedAt`, `fingerprint`, `status`, `bytes`}. Also `publishedFrom` (the project folder at the last publish, only to tell a copy from a move), and `sceneFiles`: the scene, background and collision files **Check scene files** found, each as {`key`, `address`} (5.16) | A copied or moved project knows where it is published. Same privacy as today: ignored by project history, never exported, never served, never uploaded |
| This computer | `<userData>/publish-folders.json` | `{ "<siteId>": { "folder": "…", "usedAt": "…" } }` for GitHub's (and Cloudflare's) working folder, and for a local folder as this computer last found it | Two computers working on one project each keep their own folders without overwriting each other's. No path from one computer is created or written on another |
| The folder itself (a local folder, or GitHub's working folder) | `config/site-publication.json`, format unchanged, with added `siteId`, `revision`, `publishedAt`, `title`, `source.fingerprint` | Lets Studio recognise the folder wherever it is, update a plain folder in place, and tell which version a place holds | The folder identifies itself |
| GitHub's working folder | Its Git repository: every version, the link to GitHub, a half-finished upload | As today | — |
| Project | `config/hosting.json` | Unchanged: where scene and collision files load from | It is tour data |
| This computer | `<userData>/git-settings.json`, `<userData>/site-staging/` | Unchanged | — |
| This Windows user | GitHub CLI credential store | Unchanged | — |

**An unfinished first publish (issue #46).** Before a first publish writes to a folder, or makes or sends to a GitHub repository, the project records what it is about to write: `local.pending` {`siteId`, `folder`, `at`} and `github.pending` {`siteId`, `repository`, `at`} (Cloudflare's `pending` is in 3.x). The entry goes when a publish of that place finishes. Publishing again from the same project to the same place accepts a folder whose version file carries that ID, with or without `PUBLISH_INCOMPLETE.txt` (or with only that note, before the version file was written), and a repository whose version file carries it, so L21's "Publish again to finish it" is always true there. A folder with an unfinished publish that the project's record does not name (another tour's, or one whose record is gone) is refused with L2's fourth sentence; a folder with other files keeps the first. A folder update writes its version file first, listing the old version's files and the new one's, so an interrupted update is finished the same way and nothing Studio did not write is ever taken. The folder write reports the bytes written (L9), inside large files too; it has no deadline.

The added fields in `config/site-publication.json` are part of the published website, as the file is today. They hold a random ID, a random revision, a time, the tour title (already in `config/tour.json`) and a hash. No folder path, computer name or account name. Whether the repository is private or public is not stored as a setting: it is read from GitHub, and `private` in the record is only the last answer, for showing while offline.

### 7.2 A moved project keeps working, or asks one question

| Case | Outcome |
| --- | --- |
| Project folder moved or renamed | Works. GitHub's working folder is found by rule 1 of 5.11; a local folder by its recorded path |
| Project and its folders moved together | Works. Found next to the project by rule 2 |
| Studio profile reset | Works if the folder is next to the project or at the old recorded path; otherwise "folder missing" with Find or Download again |
| Project copied to another computer | GitHub: one question, **Set up this computer**. A local folder: "Studio can't find the folder", **Write it again there** |
| Project restored from its GitHub backup | One question: the address on GitHub |
| Save As copy, original still present | One question on first publish from the copy: somewhere new, or keep publishing there |

### 7.3 Migration from the current version

Each of today's configurations maps onto one destination. On first opening a project that has a version 1 `.spark-tour-publish.json`, the new panel opens directly on that destination, with nothing to set up again:

| Published today with | Becomes | What the author sees the first time |
| --- | --- | --- |
| **Publish locally and push to GitHub Pages** (`mode: "github"`) | **GitHub**, web page on. Repository, branch (`gh-pages` or whatever it was) and folder kept; who can see it read from GitHub | "You have changes that are not on GitHub" with both rows: the repository's address and the web page's. One **Publish changes** records the new version details; it makes no version if nothing changed, and the panel then says "On GitHub and up to date" |
| **Publish to a local Git folder** + **Push published versions to GitHub** (`mode: "local"`, `pushToGithub: true`): the owner's path | **GitHub**, web page off. Repository, branch (`main` or whatever it was) and folder kept; who can see it read from GitHub | The same, with the repository's address only, **Copy address**, and "Private" or "Public" under it. Nothing changes on GitHub or for anything that fetches from it |
| **Publish to a local Git folder**, not pushed (`mode: "local"`) | **A folder on this computer**, with that folder; Studio detects that it is tracked by Git | "You have changes that are not in the folder", "This folder is tracked by Git…" under Details, and **Earlier versions** listing the versions already there |
| **Export an untracked folder** (`mode: "folder"`; today's code never records these) | Nothing recorded | The three tiles. Folders exported before cannot be updated in place (they carry no record); choose **A folder on this computer** with an empty folder |
| Never published | — | The three tiles |

Field by field:

| Version 1 | Version 2 |
| --- | --- |
| `destination` | Looked at by rule 2 of 5.11. If the folder is there and is a tour website whose GitHub remote matches the recorded repository (or, with no repository, whose path is exactly this one), it is adopted: a `siteId` is created, written to the project record and the computer record at once, and written into `config/site-publication.json` by the next publish. Until that publish the folder is recognised by path |
| `repository`, `branch` | Kept as they are, in `places.github` |
| `mode`, `pushToGithub` | Decide the destination and `webPage`, as in the table above |
| `portable: true` | GitHub: kept as `includeHosted: true` and still honoured; shown under Technical details as "Hosted files are copied into the tour" with **Stop copying**; not offered for new tours. A folder on this computer: the tick box of 5.8, ticked |
| `omitSplats` | Dropped. No effect when it was accepted (2.6) |
| `last` | `last.commit`, `last.status`, and the web page's address from `last.url`; `revision` and `fingerprint` are empty until the next publish, which is why the first headline is "You have changes…" |

For one release the file is written in both shapes: version 2 plus the version 1 fields for the destination shown (`mode`, `destination`, `repository`, `branch`, `pushToGithub`, `portable`, `omitSplats`, `last.status`, `last.url`, `last.commit`), so opening the project in the previous Studio still works. `preferences()` already ignores fields it does not know. One limit: a new GitHub tour with the web page on uses the branch `main`, which the previous Studio's Pages option refuses; such a project opens there as "local Git folder + push", which still publishes correctly.

Website folders need no migration: the format name and version stay the same, and `siteManifest` reads only `format`, `version` and `files`.

Projects that used the Delivery tab keep their `config/hosting.json` values; they appear under Details → Scene files.

---

## 8. Risks and what was not verified

### 8.1 Risks in the design

| Risk | Why it matters | Mitigation |
| --- | --- | --- |
| Git still has to be installed | The largest hurdle left for a first-time publisher on Windows; the redesign only explains it better | Out of scope here. Shipping a minimal Git with Studio would remove the state entirely; worth its own issue |
| GitHub's website folder next to the project doubles the disk use on that drive | A 2 GB tour needs about 4 GB more (files plus history) | The first-publish and Move screens show the space needed; Move is one click |
| Downloading the whole published history on a new computer | Slow for large tours with many versions | The size is shown first; Stop is safe. A lighter download (history without old file contents) is possible later but changes the upload audit, so it is not in the plan |
| The fingerprint misses a file replaced by another of exactly the same size and an older date | The panel would say "up to date" wrongly | Modified time is checked too; publishing is never blocked by this, only the headline |
| The fingerprint may say "changes" when nothing changed (files touched, project copied) | An unnecessary publish | That publish makes no version and corrects the state |
| Removing the review step | A publish goes out without a second look | Public exposure is stated on the first-publish screen; wrong-destination cases are refusals or named confirmations; every publish can be put back. Decision D3 |
| Removing the branch field; one branch whether or not the web page is on | An author with an unusual setup cannot express it; the previous Studio refuses `main` for Pages | Existing tours keep their branch; Connect reads it from GitHub; the facts are visible under Technical details; 7.3 says what the previous Studio does with such a project |
| "Keep a copy and publish" commits hand edits into the website history | Those edits become part of the history on GitHub (not of the newest version) | It is confirmed, and listed by file first |
| Publishing over a version from another computer | The other author's work stops being the newest version | Named confirmation; the version is kept and can be put back |
| Save As detection relies on the original project folder still existing | A copy made on another drive and then moved back is treated as a move | The first-publish name check still names the tour that is there |
| Concurrent work: `claude/settings-cut` also edits `src/editor.tsx` and `desktop/main.cjs` | Merge conflicts in the same very long lines | Plan task H is last among the editor changes and small; do it after that branch lands |
| Files over 100 MB still stop a publish to GitHub | GitHub has no total limit here but keeps its per-file limit, and a single `.sog` scene can be far larger | Found before sending, with the file named and the two ways out; Cloudflare is the destination meant for this |
| Updating a plain folder in place is new code | Today only Git updates a folder in place; a mistake could remove a file | It only ever removes files listed in the folder's own record from the previous publish; plan task D2 has the tests |
| Studio no longer makes a local folder a Git folder by itself | Someone who relied on "Publish to a local Git folder" to start versions gets none in a new plain folder | Existing folders keep their versions (they are detected). For a new one, GitHub is the destination that keeps versions; decision D11 covers folders inside a larger repository |
| A web page from a private repository | Whether GitHub allows it depends on the plan and cannot be known beforehand | Studio says so before publishing, promises nothing, and if GitHub refuses leaves the tour private with two clear ways on |
| Each destination keeping its own setup | The top-bar dot describes only the destination shown last; another may be behind | The tiles show where each stands whenever the chooser is open |
| Cloudflare is specified, not built | Its limits, costs and sign-in are Cloudflare's and may change before it is built | 5.10 states what must be re-checked then; nothing else in the design depends on it |
| Two shapes of the record for one release | A bug could make them disagree | Version 2 is the only one read by the new code; version 1 fields are derived from it at write time and tested |

### 8.2 What was not verified

- **Real GitHub.** Sign-in, repository creation (public and private), Pages enabling, build status, permissions and limits were exercised only through the stand-ins the existing tests use. Reading `config/site-publication.json` from the web page's address was not tried against GitHub Pages' caching. Serving Pages from `main`, and switching Pages off, were not tried.
- **GitHub's rule for a web page from a private repository.** The design relies only on what today's panel already says ("depends on your GitHub plan") and on asking GitHub at publish time. GitHub's page on creating a Pages site was located but its current wording on plans was not read into this document.
- **Windows.** The capture and the probe ran on Linux. Drive letters, different drives for Move, long paths, junctions, antivirus locks on a folder being renamed, and `shell.openPath` on a missing folder were read from code, not run.
- **Open website folder with a missing folder** shows nothing: from code (`site:open-folder` does not read `shell.openPath`'s result), not observed.
- **Real sizes and timings.** The fixture tour is a few megabytes. Nothing here measures a multi-gigabyte publish, the staging copy of history, or the download on a new computer.
- **Git not installed** and **GitHub tool missing** states were read from code; the machine has Git.
- **The mockup is static.** It shows wording, layout and transitions. It does not prove that every state can be detected as described; the plan's tests do that.
- **The launcher's network sharing** (surface G) was mapped from code and its test, not run; the redesign does not change it.
- **A server following the repository.** `git clone --depth 1` and `git pull --ff-only` were run against the stand-in repository over `file://` (`current/server-probe.mjs`) to confirm that anything reading the repository can keep following it. No real server was involved, and the design gives no server instructions.
- **Cloudflare.** Nothing was tried. 5.10 restates issue #2's research for today's formats; its limits and recommendations were not re-checked against Cloudflare's current documentation.
- **A folder inside a larger Git repository, and a folder tracked by Git on a computer without Git** (5.8) were reasoned from the code's checks, not run.

---

## 9. Decisions for the owner

Already decided by the owner, and built into this revision: the three destinations (Local, GitHub, Cloudflare); public or private on GitHub, both working end to end; nothing about how a server fetches from GitHub.

Still open. The mockup shows the recommended option in each case.

| # | Decision | Options | Recommendation |
| --- | --- | --- | --- |
| D1 | Where GitHub's website folder goes by default | (a) Next to the project, `<project folder> website`. (b) `Documents\3DGS Perspectives\…`. (c) Ask every time, as today | **(a)**. Same drive as the project, easy to find, and found again automatically when both move together |
| D2 | How GitHub starts | (a) Private, web page off: the owner's path, and nothing public until the author asks. (b) Public, web page on: a link straight away for a first-timer | **(a)**. One tick turns the web page on, and public is then chosen with it |
| D3 | Review before an update | (a) **Publish changes** goes straight ahead; confirmations only where something would be hidden or replaced. (b) Always show a review first | **(a)**. Every publish can be put back |
| D4 | One branch for GitHub | (a) New repositories use `main` whether or not the web page is on; existing tours keep theirs. (b) Keep a separate `gh-pages` branch whenever the web page is on, as today | **(a)**. A switch that moves the tour to another branch would not be a switch. It drops Studio's own refusal of `main` for Pages (2.9) |
| D5 | Hand-entered Git remotes in Tour history (GitLab, SSH, the `git push` line) | (a) Remove from the UI; existing remotes keep working; GitHub backup is one button. (b) Keep them under a Technical details row | **(a)**. People who use GitLab or SSH have a Git client |
| D6 | Names on the tiles | (a) **A folder on this computer** / **GitHub** / **Cloudflare**. (b) **Local** / **GitHub** / **Cloudflare**, the owner's own words | **(a)**. "Local" is clear to the owner; "A folder on this computer" needs no explaining to someone who has not seen the app |
| D11 | A local folder that sits inside a larger Git repository | (a) Update the files and leave saving versions to the author, saying so. (b) Save a version of just the tour's files into that repository on each publish. (c) Refuse the folder, as today | **(a)** for the first build. (b) writes into a repository that holds other work, with its own branches and rules, and needs different version code from the top-of-repository case |
| D12 | A plain local folder | (a) Updated in place on every publish (new code, plan task D2). (b) An empty folder every time, as today's export | **(a)**. It is what makes "Local" a destination and not a one-off copy |
